import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { gitErrorCode, isRetryable, JobFailure } from "../src/domain/mining/jobFailure.ts";
import { forecast, paceOf } from "../src/domain/mining/miningForecast.ts";
import { callRemote, remoteLimits, slowTransferConfig } from "../src/infrastructure/mining/remoteGit.ts";

// Clone and fetch over a bad connection: a real Git against a real HTTP server that this test makes fail in each way.

const limits = { idleMs: 1000, totalMs: 60_000, waitsMs: [1, 1] };
const call = (over = {}) => ({ limits, checkCancel() {}, sleep: async () => {}, ...over });
const failing = (...texts) => { let calls = 0; return { run: async () => { const text = texts[Math.min(calls, texts.length - 1)]; calls++; if (text) throw new Error(text); }, calls: () => calls }; };

test("Git's words are read as a reason; a refused credential is never a network problem", () => {
  for (const [text, code] of [
    ["fatal: unable to access 'https://x/': Could not resolve host: x", "network"],
    ["error: RPC failed; curl 56 Recv failure: Connection was reset\nfatal: early EOF", "network"],
    ["fatal: unable to access 'https://x/': The requested URL returned error: 503", "network"],
    ["error: Unable to get pack file http://x/a.pack\nend of response with 736952 bytes missing\nerror: Unable to find 5388a8ac under http://x\nerror: fetch failed.", "network"],
    ["error: RPC failed; curl 18 end of response with 12 bytes missing", "network"],
    ["error: RPC failed; HTTP 403 curl 22 The requested URL returned error: 403", "auth"],
    ["fatal: unable to access 'https://x/': Operation too slow. Less than 1 bytes/sec transferred the last 120 seconds", "network"],
    ["remote: Invalid username or token.\nfatal: Authentication failed for 'https://x/'\nThe remote end hung up unexpectedly", "auth"],
    ["fatal: could not read Username for 'https://x': terminal prompts disabled", "auth"],
    ["fatal: unable to access 'https://x/': The requested URL returned error: 403", "auth"],
    ["remote: Repository not found.\nfatal: repository 'https://x/a/b.git/' not found", "not_found"],
    ["fatal: write error: No space left on device", "disk"],
    ["fatal: bad object HEAD", "other"],
  ]) assert.equal(gitErrorCode(text), code, text);
  assert.deepEqual(["network", "timeout", "stalled", "interrupted", "auth", "not_found", "disk", "memory", "other"].map(isRetryable), [true, true, true, true, false, false, false, false, false]);
});

test("only a passing network problem is tried again, and only a few times", async () => {
  const twice = failing("Connection reset", "early EOF", null), told = [];
  await callRemote(twice.run, call({ onRetry: async (n, of) => { told.push([n, of]); } }));
  assert.equal(twice.calls(), 3);
  assert.deepEqual(told, [[2, 3], [3, 3]]);
  const down = failing("Could not resolve host: x");
  await assert.rejects(callRemote(down.run, call()), e => e instanceof JobFailure && e.code === "network" && e.retryable && !/resolve/.test(e.message));
  assert.equal(down.calls(), 3);
  for (const [text, code] of [["Authentication failed", "auth"], ["repository 'x' not found", "not_found"], ["No space left on device", "disk"]]) {
    const refused = failing(text);
    await assert.rejects(callRemote(refused.run, call()), e => e.code === code && !e.retryable);
    assert.equal(refused.calls(), 1, text);
  }
  const odd = failing("bad object");
  await assert.rejects(callRemote(odd.run, call()), /bad object/);
  assert.equal(odd.calls(), 1);
});

test("a command that never ends is ended, and a stop reaches it at once", async () => {
  const hang = signal => new Promise((_, reject) => { signal.addEventListener("abort", () => reject(new Error("aborted"))); });
  let calls = 0;
  await assert.rejects(callRemote(s => { calls++; return hang(s); }, call({ limits: { ...limits, totalMs: 60 } })), e => e.code === "timeout" && e.retryable);
  assert.equal(calls, 1, "the whole time was used: not again");
  const stop = new Error("stopped by the user");
  let asked = 0;
  await assert.rejects(callRemote(hang, call({ checkCancel() { if (++asked > 1) throw stop; } })), e => e === stop);
});

test("the limits come from the settings, and a wrong value changes nothing", () => {
  assert.deepEqual(remoteLimits({}), { idleMs: 120_000, totalMs: 3_600_000, waitsMs: [2_000, 10_000] });
  assert.equal(remoteLimits({ MINING_GIT_IDLE_SECONDS: "30", MINING_GIT_TIMEOUT_MINUTES: "5" }).idleMs, 30_000);
  assert.equal(remoteLimits({ MINING_GIT_TIMEOUT_MINUTES: "5" }).totalMs, 300_000);
  assert.deepEqual(remoteLimits({ MINING_GIT_IDLE_SECONDS: "0", MINING_GIT_TIMEOUT_MINUTES: "soon" }), remoteLimits({}));
  assert.deepEqual(slowTransferConfig(limits), ["http.lowSpeedLimit=1", "http.lowSpeedTime=1"]);
});

test("the time a job takes is told only when it was measured", () => {
  const at = s => new Date(Date.UTC(2026, 0, 1, 0, 0, s));
  assert.equal(paceOf([]), null);
  assert.equal(paceOf([{ processed: 4, startedAt: at(0), finishedAt: at(8) }]), null, "too few commits");
  assert.equal(paceOf([{ processed: 10, startedAt: at(5), finishedAt: at(5) }, { processed: 10, startedAt: at(0) }]), null);
  assert.deepEqual(paceOf([{ processed: 10, startedAt: at(0), analysisStartedAt: at(20), finishedAt: at(40) }, { processed: 10, startedAt: at(0), finishedAt: at(10) }]), { secondsPerCommit: 1.5, commits: 20 });
  const roomy = { freeMemoryMb: 8000, freeDiskMb: 90_000, otherJobs: 0 };
  assert.deepEqual(forecast(100, null, roomy), { seconds: null, large: false, warnings: [] });
  assert.equal(forecast(600, { secondsPerCommit: 0.5, commits: 50 }, roomy).seconds, 300);
  assert.deepEqual(forecast(600, null, { freeMemoryMb: 200, freeDiskMb: 100, otherJobs: 2 }).warnings.map(w => w.code), ["many-commits", "low-disk", "low-memory", "queue"]);
  assert.deepEqual(forecast(10, null, { freeMemoryMb: null, freeDiskMb: null, otherJobs: 0 }).warnings, []);
  assert.deepEqual(forecast(0, { secondsPerCommit: 1, commits: 9 }, { freeMemoryMb: 1, freeDiskMb: 1, otherJobs: 1 }), { seconds: null, large: false, warnings: [] });
});

// ---- with a real Git, HTTP server and database ----

const here = path.dirname(fileURLToPath(import.meta.url)), startDir = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mining-remote-"));
const load = p => import(pathToFileURL(path.join(here, "../src", p)).href);
const COMMITS = 6;
let unavailable = null, M, MiningService, server, url, origin, git, answer, requests;
const need = t => { if (unavailable) t.skip(unavailable); return !unavailable; };

before(async () => {
  try { await mongoose.connect(process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017", { dbName: `archtime_test_remote_${randomUUID().slice(0, 8)}`, serverSelectionTimeoutMS: 1500 }); } catch (error) { unavailable = `MongoDB is not usable: ${error.message}`; return; }
  Object.assign(process.env, { ARCHTIME_ALLOW_LOCAL_REPOS: "true", MINING_BATCH_SIZE: "2" });
  process.chdir(tmp);
  M = { ...(await load("infrastructure/database/models/ProjectModel.ts")), ...(await load("infrastructure/database/models/MiningJobModel.ts")), ...(await load("infrastructure/database/models/SnapshotModel.ts")) };
  ({ MiningService } = await load("infrastructure/services/MiningService.ts"));
  origin = path.join(tmp, "origin");
  fs.mkdirSync(origin);
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io" };
  git = (...a) => execFileSync("git", ["-c", "core.autocrlf=false", ...a], { cwd: origin, env });
  git("init", "-q", "-b", "main");
  for (let i = 0; i < COMMITS; i++) commit(i);
  server = http.createServer((req, res) => {
    requests.push(`${req.headers["user-agent"]} ${req.url} ${req.headers.authorization ? "auth" : "-"}`);
    if (answer(req, res) === false) return;
    const file = path.join(origin, ".git", decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/demo\.git\//, ""));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "Content-Type": "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve => { server.listen(0, "127.0.0.1", resolve); });
  url = `http://127.0.0.1:${server.address().port}/demo.git`;
});
function commit(i) {
  fs.writeFileSync(path.join(origin, `m${i}.js`), i ? `import "./m${i - 1}.js";\n` : "export {};\n");
  git("add", "."); git("commit", "-q", "-m", `commit ${i}`); git("update-server-info");
}
test.beforeEach(() => { requests = []; answer = () => true; delete process.env.MINING_GIT_IDLE_SECONDS; });
after(async () => {
  if (!unavailable) { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); server.closeAllConnections(); server.close(); }
  process.chdir(startDir);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* On Windows the compiler tsx started from this folder keeps it until this process ends. */ }
});
const project = () => M.ProjectModel.create({ name: "demo", repoUrl: url, visibility: "public", userId: "6b0000000000000000000001" });
async function settled(jobId) {
  for (let i = 0; i < 1200; i++) {
    const job = await M.MiningJobModel.findById(jobId).lean();
    if (!["queued", "running"].includes(job.status)) return job;
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error("the job did not finish");
}
const say = (res, status) => { res.writeHead(status).end(); return false; };
const cache = id => path.join(tmp, "mining-cache", id);

test("a connection that fails once is tried again, and the job goes on", async t => {
  if (!need(t)) return;
  let left = 1;
  answer = (_req, res) => (left-- > 0 ? say(res, 503) : true);
  const p = await project(), job = await settled(await MiningService.startMiningJob(p.id, "u1"));
  assert.equal(job.status, "completed", job.error);
  assert.equal(job.processed, COMMITS);
  assert.ok(job.lastProgressAt && job.analysisStartedAt >= job.startedAt);
  assert.equal(fs.existsSync(`${cache(p.id)}.new`), false);
  const seen = await MiningService.overview(await M.ProjectModel.findById(p.id));
  assert.equal(seen.pace.commits, COMMITS);
  assert.ok(seen.pace.secondsPerCommit > 0 && seen.resources.freeMemoryMb > 0 && seen.resources.freeDiskMb > 0);
  assert.equal(seen.resources.otherJobs, 0);
});

test("with the host down the clone and what was mined stay, and the next run goes on from there", async t => {
  if (!need(t)) return;
  const p = await project();
  await settled(await MiningService.startMiningJob(p.id, "u1"));
  const mark = path.join(cache(p.id), ".git", "same-clone");
  fs.writeFileSync(mark, "");
  answer = (_req, res) => say(res, 503);
  const down = await settled(await MiningService.startScanJob(p.id, "u1"));
  assert.deepEqual([down.status, down.errorCode, down.retryable], ["failed", "network", true]);
  assert.doesNotMatch(down.error, /127\.0\.0\.1|mining-cache|fatal/);
  assert.ok(fs.existsSync(mark), "the clone was not thrown away");
  assert.equal(await M.SnapshotModel.countDocuments({ projectId: p.id }), COMMITS);
  assert.equal((await M.ProjectModel.findById(p.id)).status, "COMPLETED");
  answer = () => true;
  assert.equal((await settled(await MiningService.startScanJob(p.id, "u1"))).status, "completed");
  assert.ok(fs.existsSync(mark));
});

test("a refused access is asked once, never again, and leaves nothing behind", async t => {
  if (!need(t)) return;
  answer = (_req, res) => { res.setHeader("WWW-Authenticate", "Basic realm=x"); return say(res, 401); };
  const p = await project(), job = await settled(await MiningService.startScanJob(p.id, "u1"));
  assert.deepEqual([job.status, job.errorCode, job.retryable], ["failed", "auth", false]);
  assert.equal(requests.length, 1, "one request, no second try");
  assert.match(requests[0], / -$/, "nor with a credential kept on this machine");
  assert.equal(fs.existsSync(cache(p.id)), false);
  assert.equal(fs.existsSync(`${cache(p.id)}.new`), false);
  answer = (_req, res) => say(res, 404);
  const gone = await settled(await MiningService.startScanJob(p.id, "u1"));
  assert.deepEqual([gone.errorCode, gone.retryable], ["not_found", false]);
});

test("a clone that broke is made again, and kept until the new one is whole", async t => {
  if (!need(t)) return;
  const p = await project();
  await settled(await MiningService.startScanJob(p.id, "u1"));
  const config = path.join(cache(p.id), ".git", "config");
  fs.writeFileSync(config, "[broken");
  answer = (_req, res) => say(res, 404);
  assert.equal((await settled(await MiningService.startScanJob(p.id, "u1"))).status, "failed");
  assert.ok(fs.existsSync(config), "not removed before there is another");
  answer = () => true;
  const job = await settled(await MiningService.startScanJob(p.id, "u1"));
  assert.equal(job.status, "completed", job.error);
  assert.match(fs.readFileSync(config, "utf8"), /remote "origin"/);
});

test("a host that stops answering is given up on, and a stop does not wait for it", async t => {
  if (!need(t)) return;
  process.env.MINING_GIT_IDLE_SECONDS = "1";
  answer = () => false; // takes the request and never answers
  const p = await project();
  const job = await settled(await MiningService.startScanJob(p.id, "u1"));
  assert.deepEqual([job.status, job.errorCode, job.retryable], ["failed", "network", true]);
  process.env.MINING_GIT_IDLE_SECONDS = "60";
  const id = await MiningService.startScanJob(p.id, "u1"), began = Date.now();
  while (requests.length < 4 && Date.now() - began < 5000) await new Promise(r => setTimeout(r, 20));
  await MiningService.cancelJob(id);
  assert.equal((await settled(id)).status, "cancelled");
  assert.ok(Date.now() - began < 10_000);
  assert.equal(fs.existsSync(cache(p.id)), false);
});

test("a job that says nothing any more is ended, says so, and gives its place to the next", async t => {
  if (!need(t)) return;
  process.env.MINING_STALL_MINUTES = String(0.3 / 60);
  try {
    let killed = 0, asked = 0;
    MiningService.launch = () => {
      let end;
      const ended = new Promise(resolve => { end = resolve; });
      return { stop: () => { asked++; }, kill: () => { killed++; end({ code: null, signal: "SIGKILL" }); }, ended };
    };
    const p = await project();
    await M.SnapshotModel.create({ projectId: p.id, hash: "abc1234", version: "abc1234", title: "kept", author: "t", date: new Date(), nodes: [], edges: [] });
    const job = await settled(await MiningService.startMiningJob(p.id, "u1"));
    assert.deepEqual([job.status, job.errorCode, job.retryable], ["failed", "stalled", true], "not taken for a lack of memory");
    assert.deepEqual([asked, killed], [1, 1], "asked to stop first, then ended");
    assert.equal(await M.SnapshotModel.countDocuments({ projectId: p.id }), 1);
    MiningService.launch = null;
    assert.equal((await settled(await MiningService.startScanJob(p.id, "u1"))).status, "completed");
  } finally {
    delete process.env.MINING_STALL_MINUTES;
    MiningService.launch = null;
  }
});

test("a job that goes on slowly is left alone", async t => {
  if (!need(t)) return;
  process.env.MINING_STALL_MINUTES = String(0.4 / 60);
  try {
    MiningService.launch = jobId => {
      const ended = (async () => {
        for (let i = 0; i < 12; i++) { await M.MiningJobModel.updateOne({ _id: jobId }, { $set: { status: "running", lastProgressAt: new Date() } }); await new Promise(r => setTimeout(r, 100)); }
        await M.MiningJobModel.updateOne({ _id: jobId }, { $set: { status: "completed" } });
        return { code: 0, signal: null };
      })();
      return { stop: () => assert.fail("stopped"), kill: () => assert.fail("killed"), ended };
    };
    assert.equal((await settled(await MiningService.startScanJob((await project()).id, "u1"))).status, "completed");
  } finally {
    delete process.env.MINING_STALL_MINUTES;
    MiningService.launch = null;
  }
});
