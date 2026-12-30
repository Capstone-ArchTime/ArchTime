// Commits written early but pushed or merged late: the automatic check mines them, and still leaves alone the older commits
// nobody chose to mine. First the rule alone, then a real repository, real mining and a real database.
import "./setup-env.mjs";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { headsOf, lateCommits, selectNewCommits } from "../src/domain/mining/miningPlan.ts";

const day = n => new Date(Date.UTC(2026, 0, n));
const c = (hash, n, ...parents) => ({ hash, date: day(n), author: "a", ref: "main", message: hash, parents, trailers: [] });
const names = set => [...set].sort().join("");

test("late commits are the ones built on what was seen, not older than the oldest mined one", () => {
  const before = [c("a", 1), c("b", 5, "a"), c("d", 9, "b")];
  assert.deepEqual(headsOf(before), ["d"]);
  // e and f were written on days 6 and 7 on a branch from b, merged by m on day 10; g hangs on a, before everything mined.
  const now = [...before, c("e", 6, "b"), c("f", 7, "e"), c("m", 10, "d", "f"), c("g", 2, "a")];
  assert.deepEqual(headsOf(now).sort(), ["g", "m"]);
  const late = lateCommits(now, ["d"], day(5));
  assert.equal(names(late), "efm");
  const mined = { full: new Set(["d"]), short: new Set() };
  assert.deepEqual(selectNewCommits(now, mined, day(9), late).map(x => x.hash).sort(), ["e", "f", "m"], "b, left out on purpose, stays out");
  assert.equal(lateCommits(now, [], day(5)).size, 0, "no tip remembered: by date only");
  assert.equal(lateCommits(now, ["gone"], day(5)).size, 0, "a rewritten history is not mined whole");
});

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "late-commits-"));
const repo = path.join(tmp, "origin");
let h;
after(async () => {
  if (h && !h.unavailable) await h.stop();
  process.chdir(here);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 });
});

test("a branch pushed late is mined by the next automatic check; the gap left on purpose is not", async t => {
  process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true";
  h = await startWorkflowApp("late");
  if (h.unavailable) return t.skip(h.unavailable);
  const { MiningService } = await import("../src/infrastructure/services/MiningService.ts");
  const { MiningJobModel } = await import("../src/infrastructure/database/models/MiningJobModel.ts");
  const { SnapshotModel } = await import("../src/infrastructure/database/models/SnapshotModel.ts");
  const { ProjectModel } = await import("../src/infrastructure/database/models/ProjectModel.ts");
  const { CommitChangeModel } = await import("../src/infrastructure/database/models/CommitChangeModel.ts");
  MiningService.onHistoryChanged = async () => {};
  process.chdir(tmp); // the clones go to mining-cache/ in the working folder

  const git = (on, ...args) => {
    const date = day(on).toISOString();
    const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
    return execFileSync("git", ["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  };
  const commit = (on, message) => {
    fs.writeFileSync(path.join(repo, `${message}.ts`), `export const ${message} = 1;\n`);
    git(on, "add", "-A"); git(on, "commit", "-q", "-m", message);
  };
  fs.mkdirSync(repo);
  git(1, "init", "-q", "-b", "main");
  commit(1, "ancient"); commit(5, "first"); commit(6, "gap"); commit(9, "second");

  const owner = await h.user("owner"), projectId = await h.project(owner);
  await ProjectModel.updateOne({ _id: projectId }, { $set: { repoUrl: pathToFileURL(repo).href } });
  const finished = async jobId => {
    for (let i = 0; i < 1200; i++) {
      const job = await MiningJobModel.findById(jobId).lean();
      if (!job) return "nothing new"; // a check that finds nothing leaves no job
      if (!["queued", "running"].includes(job.status)) { assert.equal(job.status, "completed", job.error); return "mined"; }
      await new Promise(r => setTimeout(r, 50));
    }
    assert.fail("the job did not finish");
  };
  const watch = async () => finished(await MiningService.startWatchJob(projectId, owner.id));
  const mined = async () => {
    const short = new Map(git(20, "log", "--all", "--format=%h %s").split("\n").map(line => line.split(" ")));
    return (await SnapshotModel.find({ projectId }).lean()).map(s => short.get(git(20, "rev-parse", "--short", s.hash))).sort();
  };

  // The manager mines two single days and leaves "ancient" and "gap" out.
  for (const on of [5, 9]) await finished(await MiningService.startMiningJob(projectId, owner.id, { mode: "range", since: day(on), until: new Date(day(on + 1).getTime() - 1), force: false }));
  assert.deepEqual(await mined(), ["first", "second"]);
  assert.equal(await watch(), "nothing new");

  // Written on day 7, pushed after the check of day 9.
  git(7, "checkout", "-q", "-b", "feature", "HEAD~2");
  commit(7, "late");
  assert.equal(await watch(), "mined");
  assert.deepEqual(await mined(), ["first", "late", "second"]);
  assert.equal(await watch(), "nothing new");

  // A workspace mined before the tips were remembered: its first check takes them from the commits recorded by then.
  const forget = () => ProjectModel.updateOne({ _id: projectId }, { $unset: { watchedHeads: 1 } });
  await forget();
  commit(8, "legacy");
  assert.equal(await watch(), "mined");
  assert.deepEqual(await mined(), ["first", "late", "legacy", "second"], "the gap of day 6 is still left alone");

  // With a record missing nobody can tell a gap from a late commit: nothing is mined that was not asked for.
  await forget();
  await CommitChangeModel.deleteOne({ projectId, hash: git(20, "log", "--all", "--format=%H", "--grep=gap") });
  commit(8, "unsure");
  assert.equal(await watch(), "nothing new");
  assert.deepEqual(await mined(), ["first", "late", "legacy", "second"]);
  // From then on the tips are remembered again.
  commit(8, "sure");
  assert.equal(await watch(), "mined");
  assert.deepEqual(await mined(), ["first", "late", "legacy", "second", "sure"]);
});
