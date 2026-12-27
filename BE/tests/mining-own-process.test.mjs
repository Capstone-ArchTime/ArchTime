import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import v8 from "node:v8";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";

// A repository job runs in a process of its own (infrastructure/mining): whatever happens to that process, this one, the
// server, goes on, and the job is settled. Real processes, a real repository and a real MongoDB database; skipped when
// none is usable (CI starts one).
const here = path.dirname(fileURLToPath(import.meta.url));
const base = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const uri = `${base.replace(/\/+$/, "")}/archtime_test_process_${randomUUID().slice(0, 8)}`;
const COMMITS = 6;
Object.assign(process.env, { ARCHTIME_ALLOW_LOCAL_REPOS: "true", MINING_BATCH_SIZE: "2", MONGODB_URI: uri }); // the job's process inherits them
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mining-process-"));
const load = (p) => import(pathToFileURL(path.join(here, "../src", p)).href);
let unavailable = null, M, MiningService, mining, linked, changed;

const project = () => M.ProjectModel.create({ name: "demo", repoUrl: pathToFileURL(path.join(tmp, "origin")).href, visibility: "public", userId: "6b0000000000000000000001" });
async function settled(jobId) {
  for (let i = 0; i < 900; i++) {
    const job = await M.MiningJobModel.findById(jobId).lean();
    if (!["queued", "running"].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("the job did not finish");
}
const need = (t) => { if (unavailable) t.skip(unavailable); return !unavailable; };
/** Runs jobs with this process in place of the real one: what a job's process that dies looks like from outside. */
const dying = (code) => (jobId, listener) => {
  const child = fork(path.join(tmp, "dies.cjs"), [String(code)], { execArgv: [], stdio: "ignore" });
  return { stop: () => child.send({ type: "stop" }), ended: new Promise((r) => child.once("exit", (c, signal) => r({ code: c, signal }))) };
};

before(async () => {
  try { await mongoose.connect(uri, { serverSelectionTimeoutMS: 1500 }); } catch (error) { unavailable = `MongoDB is not usable: ${error.message}`; return; }
  // The clones (mining-cache/) lie in the working folder; from there the job's process finds the loader by its full address.
  process.chdir(tmp);
  process.execArgv.splice(0, process.execArgv.length, "--import", import.meta.resolve("tsx"));
  M = { ...(await load("infrastructure/database/models/ProjectModel.ts")), ...(await load("infrastructure/database/models/MiningJobModel.ts")), ...(await load("infrastructure/database/models/SnapshotModel.ts")) };
  ({ MiningService } = await load("infrastructure/services/MiningService.ts"));
  mining = await load("infrastructure/mining/miningProcess.ts");
  MiningService.onBatchSaved = async (projectId, commits) => { linked.push({ projectId, commits }); };
  MiningService.onHistoryChanged = async (projectId) => { changed.push(projectId); };
  fs.writeFileSync(path.join(tmp, "dies.cjs"), `const c = process.argv[2]; if (c === "stopped") process.on("message", () => process.exit(1)); else process.exit(Number(c));`);
  const repo = path.join(tmp, "origin"), env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io" };
  fs.mkdirSync(repo);
  const git = (...a) => execFileSync("git", ["-c", "core.autocrlf=false", ...a], { cwd: repo, env });
  git("init", "-q", "-b", "main");
  for (let i = 0; i < COMMITS; i++) { fs.writeFileSync(path.join(repo, `m${i}.js`), i ? `import "./m${i - 1}.js";\n` : "export {};\n"); git("add", "."); git("commit", "-q", "-m", `commit ${i}`); }
});
test.beforeEach(() => { linked = []; changed = []; if (MiningService) MiningService.launch = mining.forkMining; });
after(async () => {
  if (!unavailable) { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); }
  process.chdir(here);
  // Windows keeps the folder of a process that just died locked for a moment.
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 });
});

test("a job mines in its own process, and the server links each batch and hears about the new history", async (t) => {
  if (!need(t)) return;
  const p = await project();
  const job = await settled(await MiningService.startMiningJob(p.id, "u1"));
  assert.equal(job.status, "completed", job.error);
  assert.equal(await M.SnapshotModel.countDocuments({ projectId: p.id }), COMMITS);
  assert.equal((await M.ProjectModel.findById(p.id)).status, "COMPLETED");
  assert.deepEqual(linked.map((b) => b.commits.length), [2, 2, 2]);
  assert.equal(linked[0].projectId, p.id);
  assert.ok(linked[0].commits[0].date instanceof Date, "a date stays a date on its way here");
  for (let i = 0; i < 100 && !changed.length; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(changed, [p.id]);
});

test("a stop reaches the process: the job is cancelled and its saved batches are kept", async (t) => {
  if (!need(t)) return;
  const p = await project();
  let jobId;
  // Asked while the first batch waits for its links: the process is alive and has more to do.
  MiningService.onBatchSaved = async () => { linked.push(1); if (linked.length === 1) await MiningService.cancelJob(jobId); };
  jobId = await MiningService.startMiningJob(p.id, "u1");
  const job = await settled(jobId);
  MiningService.onBatchSaved = async (projectId, commits) => { linked.push({ projectId, commits }); };
  assert.equal(job.status, "cancelled", job.error);
  assert.equal(await M.SnapshotModel.countDocuments({ projectId: p.id }), 2);
  assert.equal((await M.ProjectModel.findById(p.id)).status, "PARTIAL");
});

test("a job whose process runs out of memory fails with the reason, and the next one can start", async (t) => {
  if (!need(t)) return;
  const p = await project();
  MiningService.launch = dying(134);
  const job = await settled(await MiningService.startMiningJob(p.id, "u1"));
  assert.equal(job.status, "failed");
  assert.match(job.error, /more memory than mining may use here, and nothing new could be mined/);
  assert.equal((await M.ProjectModel.findById(p.id)).status, "FAILED", "nothing was mined");
  MiningService.launch = dying(1);
  assert.match((await settled(await MiningService.startScanJob(p.id, "u1"))).error, /stopped unexpectedly/);
  MiningService.launch = mining.forkMining;
  assert.equal((await settled(await MiningService.startScanJob(p.id, "u1"))).status, "completed");
});

test("a job that saved commits before its process ran out of memory says that mining again goes on", async (t) => {
  if (!need(t)) return;
  const p = await project();
  MiningService.launch = (jobId, listener) => ({ stop() {}, ended: listener.batchSaved(p.id, []).then(() => ({ code: 134, signal: null })) });
  assert.match((await settled(await MiningService.startMiningJob(p.id, "u1"))).error, /mine again to go on/);
});

test("on a heap too small for a batch each commit is saved at once, with the same result", async (t) => {
  if (!need(t)) return;
  const facts = async (p) => (await M.SnapshotModel.find({ projectId: p.id }).sort({ date: 1, title: 1 }).lean()).map(({ hash, graphHash, baseHash, depAdded, depRemoved, archChanges }) => ({ hash, graphHash, baseHash, depAdded, depRemoved, archChanges }));
  MiningService.launch = null;
  const [roomy, tight] = [await project(), await project()], real = v8.getHeapStatistics;
  assert.equal((await settled(await MiningService.startMiningJob(roomy.id, "u1"))).status, "completed");
  assert.deepEqual(linked.map((b) => b.commits.length), [2, 2, 2]);
  linked = [];
  v8.getHeapStatistics = () => ({ ...real(), heap_size_limit: 1 });
  syncBuiltinESMExports();
  try {
    assert.equal((await settled(await MiningService.startMiningJob(tight.id, "u1"))).status, "completed");
  } finally { v8.getHeapStatistics = real; syncBuiltinESMExports(); }
  assert.deepEqual(linked.map((b) => b.commits.length), [1, 1, 1, 1, 1, 1]);
  assert.deepEqual(await facts(tight), await facts(roomy));
});

test("a real process with too small a heap ends alone", async (t) => {
  if (!need(t)) return;
  const p = await project();
  process.env.MINING_MEMORY_MB = "20"; // less than loading the code takes
  const job = await settled(await MiningService.startMiningJob(p.id, "u1")).finally(() => delete process.env.MINING_MEMORY_MB);
  assert.equal(job.status, "failed");
  assert.match(job.error, /more memory than mining may use/);
});

test("a process that is asked to stop and dies instead leaves a cancelled job", async (t) => {
  if (!need(t)) return;
  const p = await project();
  MiningService.launch = dying("stopped");
  const jobId = await MiningService.startMiningJob(p.id, "u1");
  await M.MiningJobModel.updateOne({ _id: jobId }, { $set: { status: "running" } });
  for (let i = 0; i < 100 && !MiningService.processes.has(jobId); i++) await new Promise((r) => setTimeout(r, 20));
  await MiningService.cancelJob(jobId);
  assert.equal((await settled(jobId)).status, "cancelled");
});

test("a process that cannot be started fails the job", async (t) => {
  if (!need(t)) return;
  const p = await project();
  MiningService.launch = () => ({ stop() {}, ended: Promise.resolve({ code: null, signal: null, error: new Error("no such file") }) });
  assert.match((await settled(await MiningService.startMiningJob(p.id, "u1"))).error, /stopped unexpectedly/);
  MiningService.launch = () => { throw new Error("no room for a process"); };
  assert.match((await settled(await MiningService.startMiningJob(p.id, "u1"))).error, /stopped unexpectedly/);
});

test("on a small machine one repository is read at a time, and other jobs do not wait for it", async (t) => {
  if (!need(t)) return;
  const real = process.constrainedMemory, open = [];
  process.constrainedMemory = () => 512 * 1024 * 1024;
  MiningService.conformanceRunner = async () => ({ checked: 0, skipped: 0, findings: 0 });
  MiningService.launch = (jobId) => { let end; const ended = new Promise((r) => { end = () => r({ code: 0, signal: null }); }); open.push({ jobId, end }); return { stop() {}, ended }; };
  try {
    const [a, b, c] = [await project(), await project(), await project()];
    const first = await MiningService.startScanJob(a.id, "u1"), second = await MiningService.startScanJob(b.id, "u1");
    const check = await MiningService.startConformanceJob(c.id, "u1");
    assert.equal((await settled(check)).status, "completed");
    assert.deepEqual(open.map((o) => o.jobId), [first], "the second scan waits");
    open[0].end();
    await settled(first);
    for (let i = 0; i < 100 && open.length < 2; i++) await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(open.map((o) => o.jobId), [first, second]);
    open[1].end();
    await settled(second);
  } finally { process.constrainedMemory = real; MiningService.conformanceRunner = null; }
});

test("a job's process gets the server's Node options without its debugger, and its own heap size when set", async (t) => {
  const { childArguments, outOfMemory } = await load("infrastructure/mining/miningProcess.ts");
  const server = ["--import", "tsx", "--inspect-brk=9229", "--max-old-space-size=300"];
  assert.deepEqual(childArguments(server, 0), ["--import", "tsx", "--max-old-space-size=300"]);
  assert.deepEqual(childArguments(server, 200), ["--import", "tsx", "--max-old-space-size=200"]);
  assert.deepEqual([{ code: 134, signal: null }, { code: null, signal: "SIGKILL" }, { code: null, signal: "SIGABRT" }, { code: 1, signal: null }].map(outOfMemory), [true, true, true, false]);
});
