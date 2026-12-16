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
import { commitsInWindow } from "../src/domain/onboarding/history.ts";
import { countHotspots } from "../src/domain/architecture/hotspots.ts";
import { fileDependencies } from "../src/domain/architecture/buildView.ts";
import { folderDepthFor, folderMapping } from "../src/domain/architecture/identify.ts";

// J1: the onboarding hotspots no longer need the clone. Reading the history (scan, mine, automatic check) records the
// files every commit changed; the guide counts changes from those records, with the same commits `git log` lists on the
// clone, and still shows the same hotspots once the clone is gone (as after a restart on the host).

// ── commitsInWindow, without a database ─────────────────────────────────────

const at = (day) => new Date(Date.UTC(2024, 0, day, 12));
//   a ← b ← c ← m (merge of c and e) ← f
//        ↖ d ← e
const records = [
  { hash: "a1", parents: [], date: at(1) },
  { hash: "b2", parents: ["a1"], date: at(2) },
  { hash: "c3", parents: ["b2"], date: at(3) },
  { hash: "d4", parents: ["b2"], date: at(4) },
  { hash: "e5", parents: ["d4"], date: at(5) },
  { hash: "m6", parents: ["c3", "e5"], date: at(6) },
  { hash: "f7", parents: ["m6"], date: at(7) },
];

test("commitsInWindow: every ancestor through every parent, no merge, newest first", () => {
  assert.deepEqual(commitsInWindow(records, "f7", at(0), at(30)), ["f7", "e5", "d4", "c3", "b2", "a1"]);
  assert.deepEqual(commitsInWindow(records, "c3", at(0), at(30)), ["c3", "b2", "a1"], "a commit of another branch is not an ancestor");
});

test("commitsInWindow: the window is inclusive at both ends, to the second", () => {
  assert.deepEqual(commitsInWindow(records, "f7", at(3), at(5)), ["e5", "d4", "c3"]);
  assert.deepEqual(commitsInWindow(records, "f7", new Date(at(3).getTime() + 999), new Date(at(5).getTime() + 999)), ["e5", "d4", "c3"], "milliseconds are ignored, as in git");
  assert.deepEqual(commitsInWindow(records, "f7", new Date(at(3).getTime() + 1000), at(5)), ["e5", "d4"]);
});

test("commitsInWindow: a short hash is enough when it names one commit; unknown or ambiguous is null", () => {
  assert.deepEqual(commitsInWindow(records, "f", at(0), at(30))?.length, 6);
  assert.equal(commitsInWindow(records, "zz", at(0), at(30)), null, "not recorded: the caller reads the clone");
  assert.equal(commitsInWindow([...records, { hash: "f8", parents: [], date: at(8) }], "f", at(0), at(30)), null);
});

test("commitsInWindow: a parent outside the recorded history ends the walk there", () => {
  assert.deepEqual(commitsInWindow([{ hash: "x1", parents: ["gone"], date: at(1) }], "x1", at(0), at(30)), ["x1"]);
});

// ── recorded at mining time, read without the clone, on a real MongoDB ──────

const here = path.dirname(fileURLToPath(import.meta.url));
const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_hotspots_${randomUUID().slice(0, 8)}`;
process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true"; // the remote is a local file:// repository
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hotspot-history-"));
const startDir = process.cwd();
let unavailable = null, models, MiningService, OnboardingGuideService, projectId, repo, git;
const userId = "6b0000000000000000000003";

async function settled(jobId) {
  for (let i = 0; i < 600; i++) {
    const job = await models.MiningJobModel.findById(jobId).lean();
    if (!["queued", "running"].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("the job did not finish");
}

/** One commit on the current branch, on a given day; `files` maps paths to content (null deletes). */
function commit(day, message, files) {
  for (const [file, content] of Object.entries(files)) {
    const full = path.join(repo, file);
    if (content === null) fs.rmSync(full);
    else { fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, content); }
  }
  git("add", "-A");
  const date = `2024-03-${String(day).padStart(2, "0")}T12:00:00Z`;
  git("commit", "-q", "-m", message, "--date", date, { GIT_COMMITTER_DATE: date });
}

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
    ...(await load("infrastructure/database/models/CommitChangeModel.ts")),
    ...(await load("infrastructure/database/models/SnapshotModel.ts")),
  };
  ({ MiningService } = await load("infrastructure/services/MiningService.ts"));
  ({ OnboardingGuideService } = await load("infrastructure/services/OnboardingGuideService.ts"));
  await models.CommitChangeModel.syncIndexes();

  // A history with a side branch merged back, a rename, a deletion and one file changed often.
  repo = path.join(tmp, "origin");
  fs.mkdirSync(repo);
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io" };
  git = (...a) => {
    const extra = typeof a.at(-1) === "object" ? a.pop() : {};
    return execFileSync("git", ["-c", "core.autocrlf=false", ...a], { cwd: repo, env: { ...env, ...extra }, encoding: "utf8" });
  };
  git("init", "-q", "-b", "main");
  commit(1, "root", { "src/api/routes.js": "import '../core/order.js';\n", "src/core/order.js": "export const o = 1;\n", "README.md": "x\n" });
  commit(3, "order v2", { "src/core/order.js": "export const o = 2;\n" });
  git("checkout", "-q", "-b", "side");
  commit(5, "side: payment", { "src/core/payment.js": "export const p = 1;\n" });
  commit(6, "side: order v3", { "src/core/order.js": "export const o = 3;\n" });
  git("checkout", "-q", "main");
  commit(7, "routes v2", { "src/api/routes.js": "import '../core/order.js';\nexport const r = 2;\n" });
  git("merge", "-q", "--no-ff", "side", "-m", "merge side", { GIT_COMMITTER_DATE: "2024-03-08T12:00:00Z", GIT_AUTHOR_DATE: "2024-03-08T12:00:00Z" });
  commit(9, "rename util", { "src/util.js": "export {};\n" });
  commit(10, "move util", { "src/util.js": null, "src/shared/util.js": "export {};\n" });
  commit(12, "order v4", { "src/core/order.js": "export const o = 4;\n" });

  const project = await models.ProjectModel.create({ name: "hotspots", repoUrl: pathToFileURL(repo).href, visibility: "public", userId, status: "PENDING" });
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

const allHashes = () => git("log", "--all", "--format=%H").trim().split("\n");

test("J1: a scan records the changed files of every commit, merges and unmined commits included, once", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const scan = await settled(await MiningService.startScanJob(projectId, userId));
  assert.equal(scan.status, "completed", scan.error);
  const rows = await models.CommitChangeModel.find({ projectId }).lean();
  assert.deepEqual(rows.map((r) => r.hash).sort(), allHashes().sort(), "every commit, though none was mined");

  const byMessage = (m) => rows.find((r) => r.hash === git("log", "--all", "--format=%H", `--grep=^${m}$`).trim());
  assert.deepEqual(byMessage("move util").files.sort(), ["src/shared/util.js", "src/util.js"], "a rename is a delete plus an add");
  assert.deepEqual(byMessage("merge side").files, [], "a merge lists no file");
  assert.equal(byMessage("merge side").parents.length, 2);
  assert.deepEqual(byMessage("root").files.sort(), ["README.md", "src/api/routes.js", "src/core/order.js"], "the first commit creates its files");
  assert.equal(new Date(byMessage("order v4").date).toISOString(), "2024-03-12T12:00:00.000Z", "the committer date");

  const again = await settled(await MiningService.startScanJob(projectId, userId));
  assert.equal(again.status, "completed", again.error);
  assert.equal(await models.CommitChangeModel.countDocuments({ projectId }), rows.length, "a second scan adds nothing");

  commit(14, "order v5", { "src/core/order.js": "export const o = 5;\n" });
  const fetch = await settled(await MiningService.startScanJob(projectId, userId));
  assert.equal(fetch.status, "completed", fetch.error);
  assert.equal(await models.CommitChangeModel.countDocuments({ projectId }), rows.length + 1, "the next fetch records only the new commit");
});

test("J1: the recorded history lists the same commits and files as git log on the clone", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const revs = allHashes();
  const windows = [[new Date("2024-03-01T00:00:00Z"), new Date("2024-03-31T00:00:00Z")], [new Date("2024-03-05T12:00:00Z"), new Date("2024-03-10T12:00:00Z")], [new Date("2024-03-06T12:00:01Z"), new Date("2024-03-12T11:59:59Z")]];
  let compared = 0;
  for (const rev of revs) {
    for (const [since, until] of windows) {
      const fromClone = await OnboardingGuideService.changesFromClone(projectId, rev, since, until);
      const fromHistory = await OnboardingGuideService.changesFromHistory(projectId, rev, since, until);
      const norm = (read) => read.changes.map((c) => `${c.hash} ${new Date(c.date).toISOString()} ${[...c.files].sort().join(",")}`).sort();
      assert.deepEqual(norm(fromHistory), norm(fromClone), `rev ${rev.slice(0, 7)}, ${since.toISOString()} to ${until.toISOString()}`);
      compared++;
    }
  }
  assert.equal(compared, revs.length * windows.length);
});

test("J1: with the clone gone, Where to start shows the same hotspots; without records it falls back to the clone", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const mine = await settled(await MiningService.startMiningJob(projectId, userId, { mode: "remaining", force: false }));
  assert.equal(mine.status, "completed", mine.error);
  const withClone = await OnboardingGuideService.get(projectId);
  assert.ok(withClone.hotspots, "hotspots are shown");
  assert.ok(withClone.hotspots.files.some((f) => f.file === "src/core/order.js"), "the file changed most is listed");

  const clone = MiningService.cloneDir(projectId);
  fs.rmSync(clone, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  assert.equal(fs.existsSync(clone), false);
  const withoutClone = await OnboardingGuideService.get(projectId);
  assert.equal(withoutClone.hotspotsUnavailable, undefined);
  assert.deepEqual(withoutClone.hotspots, withClone.hotspots, "the same hotspots, read from the records");

  // A history read before changed files were recorded: the clone is read, as before J1.
  const rescan = await settled(await MiningService.startScanJob(projectId, userId));
  assert.equal(rescan.status, "completed", rescan.error);
  await models.CommitChangeModel.deleteMany({ projectId });
  assert.deepEqual((await OnboardingGuideService.get(projectId)).hotspots, withClone.hotspots, "read from the clone");

  // Neither records nor a clone: nothing to count, said as before.
  fs.rmSync(clone, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  const neither = await OnboardingGuideService.get(projectId);
  assert.equal(neither.hotspots, null);
  assert.equal(neither.hotspotsUnavailable, "no-clone");

  // The next scan clones again and records the history: hotspots are back.
  const scan = await settled(await MiningService.startScanJob(projectId, userId));
  assert.equal(scan.status, "completed", scan.error);
  assert.deepEqual((await OnboardingGuideService.get(projectId)).hotspots, withClone.hotspots);
});

test("architecture page: the changed files of the window give the same hotspots as Where to start", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const guide = await OnboardingGuideService.get(projectId);
  assert.equal(guide.source, "folders");
  const read = await OnboardingGuideService.changes(projectId);
  assert.equal(read.unavailable, undefined);
  assert.equal(read.snapshot.id, guide.snapshot.id);
  assert.deepEqual(read.window, guide.hotspots.window);
  assert.equal(read.truncated, false);
  assert.equal(new Set(read.files).size, read.files.length, "each file is sent once");
  assert.ok(read.changes.every((ids) => ids.length && ids.every((i) => Number.isInteger(i) && i >= 0 && i < read.files.length)));
  assert.ok(!read.files.includes("README.md"), "only the snapshot's source files");

  // The page counts on the components it draws; here the same folder components as the guide.
  const snapshot = await models.SnapshotModel.findById(guide.snapshot.id).lean();
  const { files } = fileDependencies({ nodes: snapshot.nodes, edges: snapshot.edges });
  const components = folderMapping(files, folderDepthFor(files)).map((c) => ({ id: c.id, name: c.name, files: c.memberIds }));
  const counted = countHotspots(components, read.changes.map((ids) => ids.map((i) => read.files[i])));
  const { window, truncated, ...expected } = guide.hotspots;
  assert.deepEqual(counted, expected, "the same rule over the same commits");

  const week = await OnboardingGuideService.changes(projectId, guide.snapshot.id, { days: 7 });
  assert.equal(week.window.days, 7);
  assert.ok(week.changes.length < read.changes.length, "a shorter window has fewer commits");

  // Neither records nor a clone: nothing, and why.
  await models.CommitChangeModel.deleteMany({ projectId });
  fs.rmSync(MiningService.cloneDir(projectId), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  const none = await OnboardingGuideService.changes(projectId);
  assert.equal(none.unavailable, "no-clone");
  assert.deepEqual([none.files, none.changes], [[], []]);
  await assert.rejects(OnboardingGuideService.changes(projectId, "6b00000000000000000000ff"), /Snapshot not found/);

  const scan = await settled(await MiningService.startScanJob(projectId, userId));
  assert.equal(scan.status, "completed", scan.error);
  assert.deepEqual(await OnboardingGuideService.changes(projectId), read, "back after the next scan");
});

test("J1: deleting a workspace removes its recorded changes", async (t) => {
  if (unavailable) return t.skip(unavailable);
  assert.ok(await models.CommitChangeModel.countDocuments({ projectId }) > 0);
  await MiningService.purgeProject(projectId);
  assert.equal(await models.CommitChangeModel.countDocuments({ projectId }), 0);
});
