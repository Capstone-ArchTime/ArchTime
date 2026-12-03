import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";

// N-03 Reliability (BM04 §7): saved batches are kept after a cancel or a restart, threshold 100 %. The cancel half is
// checked in mining-service.test.mjs (FE-03-TC02); this file checks the restart half on a real MongoDB database:
// a separate Node process runs the mining worker and is killed with SIGKILL in the middle of a job, after its first
// batch was saved; this process then starts the back end's way (server.ts: MiningService.recoverInterruptedJobs) and
// mines what is left. Skipped when no MongoDB is usable; CI starts one. MONGODB_TEST_URI picks another server.

const here = path.dirname(fileURLToPath(import.meta.url));
const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_n03_${randomUUID().slice(0, 8)}`;
const COMMITS = 8, BATCH = 2;

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true"; // the remote is a local file:// repository
process.env.MINING_BATCH_SIZE = String(BATCH);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "n03-restart-"));
process.chdir(tmp); // the clone cache (mining-cache/) of both processes lives here, as on the server's disk

let unavailable = null, models, MiningService, projectId;
const userId = "6b0000000000000000000001";

/** Waits until the job leaves queued/running, and returns it. */
async function settled(jobId) {
  for (let i = 0; i < 600; i++) {
    const job = await models.MiningJobModel.findById(jobId).lean();
    if (!["queued", "running"].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("the job did not finish");
}

before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
  } catch (err) {
    unavailable = `MongoDB is not usable: ${err.message}`;
    return;
  }
  const load = (p) => import(pathToFileURL(path.join(here, "../src", p)).href);
  models = {
    ...(await load("infrastructure/database/models/ProjectModel.ts")),
    ...(await load("infrastructure/database/models/MiningJobModel.ts")),
    ...(await load("infrastructure/database/models/SnapshotModel.ts")),
  };
  ({ MiningService } = await load("infrastructure/services/MiningService.ts"));

  // A real repository: COMMITS commits, each adding a file that imports the previous one.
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
  const project = await models.ProjectModel.create({ name: "n03", repoUrl: pathToFileURL(repo).href, visibility: "public", userId, status: "PENDING" });
  projectId = String(project._id);

  const scan = await settled(await MiningService.startScanJob(projectId, userId));
  assert.equal(scan.status, "completed", scan.error);
});

after(async () => {
  if (!unavailable) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
  process.chdir(os.tmpdir());
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Runs the worker in another process until its first batch is saved, then kills it with SIGKILL. */
async function mineAndKill() {
  const loader = (spec) => import.meta.resolve(spec);
  const child = spawn(process.execPath, [
    "--import", loader("tsx"), "--import", pathToFileURL(path.join(here, "setup-env.mjs")).href,
    path.join(here, "n03-restart-child.mjs"), uri, dbName, projectId, userId,
  ], { cwd: tmp, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  child.stderr.on("data", (d) => { err += d; });
  const firstBatch = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no batch within 60 s\n${out}\n${err}`)), 60_000);
    child.stdout.on("data", (d) => {
      out += d;
      const m = /BATCH (\d+)/.exec(out);
      if (m) { clearTimeout(timer); resolve(Number(m[1])); }
    });
    child.on("exit", (code) => { clearTimeout(timer); reject(new Error(`the worker exited (${code}) before its first batch\n${out}\n${err}`)); });
  });
  child.removeAllListeners("exit");
  const exited = new Promise((resolve) => child.on("exit", resolve));
  child.kill("SIGKILL");
  await exited;
  return firstBatch;
}

test("N-03, SM-01 ANALYZING -> PARTIAL on restart: the back end killed in the middle of a mining job keeps every saved batch, and Mine remaining mines only the missing commits", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const { MiningJobModel, SnapshotModel, ProjectModel } = models;

  const saved = await mineAndKill();
  assert.equal(saved, BATCH);
  const killed = await MiningJobModel.findOne({ projectId, kind: "mine" }).lean();
  assert.equal(killed.status, "running", "the process died with the job running");
  const before = (await SnapshotModel.find({ projectId }).select("fullHash").lean()).map((s) => s.fullHash).sort();
  assert.equal(before.length, BATCH);

  // Until the server starts again the dead job still holds the workspace (one job per workspace, MSG04).
  await assert.rejects(MiningService.startMiningJob(projectId, userId), /already queued or running/);

  // The restart (server.ts): a job the dead process left active is closed as failed, with the reason.
  await MiningService.recoverInterruptedJobs();
  const closed = await MiningJobModel.findById(killed._id).lean();
  assert.equal(closed.status, "failed");
  assert.equal(closed.stage, "Interrupted by server restart");
  assert.match(closed.error, /mined commits are kept/);
  const after = (await SnapshotModel.find({ projectId }).select("fullHash").lean()).map((s) => s.fullHash).sort();
  assert.deepEqual(after, before, "100 % of the saved batches are kept (N-03)");
  assert.equal((await ProjectModel.findById(projectId).lean()).status, "PARTIAL");

  // Mine remaining after the restart: only the commits that were not saved, and the workspace is complete.
  const resumed = await settled(await MiningService.startMiningJob(projectId, userId));
  assert.equal(resumed.status, "completed", resumed.error);
  assert.equal(resumed.total, COMMITS - BATCH);
  const all = await SnapshotModel.find({ projectId }).select("fullHash").lean();
  assert.equal(all.length, COMMITS);
  assert.equal(new Set(all.map((s) => s.fullHash)).size, COMMITS, "no commit mined twice");
  assert.ok(before.every((h) => all.some((s) => s.fullHash === h)));
  assert.equal((await ProjectModel.findById(projectId).lean()).status, "COMPLETED");
});
