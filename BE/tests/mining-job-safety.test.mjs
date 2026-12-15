import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";

// Two safety rules of the mining queue, on a real MongoDB database and a real Git repository:
//  - one job per workspace, even when two requests arrive at the same moment (a click and the automatic check);
//  - mining commits again (force) never removes what was saved before its replacement is written, and keeps the
//    snapshot ids that mappings, versions and reviews point to.
// Skipped when no MongoDB is usable; CI starts one. MONGODB_TEST_URI picks another server.

const here = path.dirname(fileURLToPath(import.meta.url));
const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_jobsafety_${randomUUID().slice(0, 8)}`;
const COMMITS = 6, BATCH = 2;

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true"; // the remote is a local file:// repository
process.env.MINING_BATCH_SIZE = String(BATCH);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "job-safety-"));
const startDir = process.cwd();

let unavailable = null, models, MiningService, projectId;
const userId = "6b0000000000000000000002";

async function settled(jobId) {
  for (let i = 0; i < 600; i++) {
    const job = await models.MiningJobModel.findById(jobId).lean();
    if (!["queued", "running"].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("the job did not finish");
}
const snapshots = () => models.SnapshotModel.find({ projectId }).select("hash depAdded archChanges").lean();
const evidenceCount = () => models.EvidenceModel.countDocuments({ projectId });

before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
  } catch (err) {
    unavailable = `MongoDB is not usable: ${err.message}`;
    return;
  }
  process.chdir(tmp); // the clone cache (mining-cache/) lives here
  const load = (p) => import(pathToFileURL(path.join(here, "../src", p)).href);
  models = {
    ...(await load("infrastructure/database/models/ProjectModel.ts")),
    ...(await load("infrastructure/database/models/MiningJobModel.ts")),
    ...(await load("infrastructure/database/models/SnapshotModel.ts")),
    ...(await load("infrastructure/database/models/EvidenceModel.ts")),
  };
  ({ MiningService } = await load("infrastructure/services/MiningService.ts"));

  // COMMITS commits, each adding a file that imports the previous one: every commit after the first changes a dependency.
  const repo = path.join(tmp, "origin");
  fs.mkdirSync(repo);
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io" };
  const git = (...a) => execFileSync("git", ["-c", "core.autocrlf=false", ...a], { cwd: repo, env, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  for (let i = 0; i < COMMITS; i++) {
    fs.writeFileSync(path.join(repo, `m${i}.js`), i ? `import './m${i - 1}.js';\n` : "export {};\n");
    git("add", ".");
    const date = `2024-0${1 + Math.floor(i / 3)}-1${i % 3}T12:00:00Z`;
    execFileSync("git", ["-c", "core.autocrlf=false", "commit", "-q", "-m", `commit ${i}`, "--date", date], { cwd: repo, env: { ...env, GIT_COMMITTER_DATE: date } });
  }
  const project = await models.ProjectModel.create({ name: "job-safety", repoUrl: pathToFileURL(repo).href, visibility: "public", userId, status: "PENDING" });
  projectId = String(project._id);
});

after(async () => {
  if (!unavailable) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  process.chdir(startDir);
  try {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch { /* Windows may still hold a file of the clone; the folder is in the system temp folder */ }
});

test("GAP-03: two requests at the same moment start one job; the other is refused", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const results = await Promise.allSettled([
    MiningService.startScanJob(projectId, userId),
    MiningService.startScanJob(projectId, userId),
    MiningService.startWatchJob(projectId, userId),
  ]);
  const started = results.filter((r) => r.status === "fulfilled");
  const refused = results.filter((r) => r.status === "rejected");
  assert.equal(started.length, 1, "exactly one job is created");
  for (const r of refused) assert.match(r.reason.message, /already queued or running/);
  assert.equal(await models.MiningJobModel.countDocuments({ projectId }), 1, "one job in the database");

  const scan = await settled(started[0].value);
  assert.equal(scan.status, "completed", scan.error);
  // The workspace is free again once the job is over.
  const mine = await settled(await MiningService.startMiningJob(projectId, userId, { mode: "remaining", force: false }));
  assert.equal(mine.status, "completed", mine.error);
  assert.equal((await snapshots()).length, COMMITS);
});

test("GAP-02: mining again keeps every saved snapshot when the job fails part way", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const before = await snapshots();
  const evidence = await evidenceCount();
  assert.equal(before.length, COMMITS);
  assert.ok(evidence > 0, "the history has dependency changes");

  const original = models.SnapshotModel.bulkWrite;
  let calls = 0;
  models.SnapshotModel.bulkWrite = async function (...args) {
    if (++calls > 1) throw new Error("disk full (simulated)");
    return original.apply(this, args);
  };
  let job;
  try {
    job = await settled(await MiningService.startMiningJob(projectId, userId, { mode: "remaining", force: true }));
  } finally {
    models.SnapshotModel.bulkWrite = original;
  }
  assert.equal(job.status, "failed");
  assert.match(job.error, /disk full/);
  const afterFail = await snapshots();
  assert.equal(afterFail.length, COMMITS, "no commit lost its snapshot");
  assert.deepEqual(afterFail.map((s) => String(s._id)).sort(), before.map((s) => String(s._id)).sort(), "same snapshots, same ids");
  assert.equal(await evidenceCount(), evidence, "evidence of commits not analyzed again is kept, nothing is doubled");
});

test("GAP-02: mining again replaces each snapshot in place, keeps its id and rewrites its evidence once", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const before = await snapshots();
  const evidence = await evidenceCount();
  // Damage the saved numbers so the test can see they were written again.
  await models.SnapshotModel.updateMany({ projectId }, { $set: { depAdded: 999 } });

  const job = await settled(await MiningService.startMiningJob(projectId, userId, { mode: "remaining", force: true }));
  assert.equal(job.status, "completed", job.error);
  assert.equal(job.total, COMMITS, "every commit was analyzed again");
  const after = await snapshots();
  assert.equal(after.length, COMMITS, "no duplicate snapshots");
  assert.deepEqual(after.map((s) => String(s._id)).sort(), before.map((s) => String(s._id)).sort(), "the ids that mappings and reviews point to are kept");
  assert.ok(after.every((s) => s.depAdded !== 999), "every snapshot was written again");
  assert.deepEqual(after.map((s) => s.depAdded).sort(), before.map((s) => s.depAdded).sort(), "the same history gives the same numbers");
  assert.equal(await evidenceCount(), evidence, "evidence is rewritten, not doubled");
});
