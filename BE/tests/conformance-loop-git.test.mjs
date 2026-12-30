import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { NodemailerEmailService } from "../src/infrastructure/services/NodemailerEmailService.ts";

// The whole conformance loop on a real repository: git commits, real mining (clone, checkout, extraction), the check that
// follows it, decisions over HTTP, notifications. A finding is given to a developer, survives an unrelated commit and a
// fix that is only on a branch, is resolved by the merge, and is news again when the import comes back.

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true";
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "conformance-loop-"));
const mails = [];
NodemailerEmailService.prototype.sendNotification = async (to, mail) => { mails.push([to, mail.subject]); };

let h, unavailable = null, projectId, pm, dev, outsider, pmToken, devToken, MiningService, MiningJobModel, checked = [];
const repo = path.join(tmp, "origin");
let minute = 0;
const git = (...args) => {
  const date = new Date(Date.UTC(2026, 10, 2, 8, minute++)).toISOString();
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  return execFileSync("git", ["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
};
const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); fs.writeFileSync(path.join(repo, file), text); };
// The trailers follow the commit convention, so that only the forbidden import is news.
const CHANGES = "Task: T1\nArch-Change: Orders, Database", NONE = "Task: T1\nArch-Change: none";
const commit = (message, trailers = CHANGES) => { git("add", "-A"); git("commit", "-q", "-m", message, "-m", trailers); return git("rev-parse", "--short=7", "HEAD"); };
const BAD = 'import { client } from "../db/client";\nexport const order = client;\n', GOOD = "export const order = 1;\n";

/** Mines what is new, and waits for the check that follows. */
async function mine() {
  checked = [];
  const jobId = await MiningService.startMiningJob(projectId, pm.id);
  for (let i = 0; ; i++) {
    const job = await MiningJobModel.findById(jobId).lean();
    if (!["queued", "running"].includes(job.status)) { assert.equal(job.status, "completed", job.error); break; }
    assert.ok(i < 1200, "the job did not finish");
    await new Promise((r) => setTimeout(r, 50));
  }
  for (let i = 0; !checked.length && i < 200; i++) await new Promise((r) => setTimeout(r, 25));
  await Promise.all(checked);
}
const findings = async (status, token = pmToken) => {
  const res = await h.call(token, "GET", `/projects/${projectId}/conformance/findings${status ? `?status=${status}` : ""}`);
  assert.equal(res.status, 200, res.text);
  return res.body.data.findings.filter((f) => f.type === "forbidden-dependency");
};
const bell = async (token, kind) => (await h.call(token, "GET", "/notifications?limit=50")).body.data.items.filter((n) => n.kind === kind);
const decide = (id, body, token = pmToken) => h.call(token, "PUT", `/projects/${projectId}/conformance/findings/${id}/decision`, body);

before(async () => {
  h = await startWorkflowApp("loop");
  if (h.unavailable) { unavailable = h.unavailable; return; }
  ({ MiningService } = await import("../src/infrastructure/services/MiningService.ts"));
  ({ MiningJobModel } = await import("../src/infrastructure/database/models/MiningJobModel.ts"));
  const { ProjectModel } = await import("../src/infrastructure/database/models/ProjectModel.ts");
  const real = MiningService.onHistoryChanged;
  MiningService.onHistoryChanged = (id) => { const done = real(id); checked.push(done); return done; };
  process.chdir(tmp); // the clones go to mining-cache/ in the working folder
  [pm, dev, outsider] = [await h.user("pm"), await h.user("dev"), await h.user("outsider")];
  projectId = await h.project(pm, { members: [[dev, "developer-analyst"]] });
  await ProjectModel.updateOne({ _id: projectId }, { $set: { repoUrl: pathToFileURL(repo).href } });
  [pmToken, devToken] = [await h.tokenOf(pm), await h.tokenOf(dev)];

  fs.mkdirSync(repo);
  git("init", "-q", "-b", "main");
  write("src/orders/order.ts", GOOD);
  write("src/db/client.ts", "export const client = 1;\n");
  write("README.md", "one\n");
  commit("feat(orders): start");
});
after(async () => {
  if (!unavailable) await h.stop();
  process.chdir(here);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 });
});

test("fix requested -> unrelated commit -> fix on a branch -> resolved by the merge -> back again, on a real repository", async (t) => {
  if (unavailable) return t.skip(unavailable);
  await mine();
  const ws = (await h.call(pmToken, "GET", `/projects/${projectId}/workspace`)).body.data.workspace;
  const saved = await h.call(pmToken, "PUT", `/projects/${projectId}/workspace`, {
    expectedRevision: ws.revision,
    diagram: {
      revision: ws.revision, confirmedAt: null, dependencies: [],
      components: [
        { id: "orders", name: "Orders", kind: "Service", description: "Orders", pathPrefixes: ["src/orders/"] },
        { id: "db", name: "Database", kind: "Database", description: "Data", pathPrefixes: ["src/db/"] },
      ],
    },
    rules: [{ id: "r1", name: "Orders never reach the database", source: "orders", target: "db", constraint: "forbidden", severity: "error", rationale: "", enabled: true }],
    decisions: [],
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal((await h.call(pmToken, "POST", `/projects/${projectId}/diagram/confirm`)).status, 200);

  // 1. The violation: one open finding, told to the project manager.
  write("src/orders/order.ts", BAD);
  const bad = commit("feat(orders): save");
  await mine();
  let open = await findings("open");
  assert.deepEqual(open.map((f) => [f.snapshotHash, f.resolutionStatus, f.assigneeId, f.commitUrl]), [[bad, "open", null, null]], "no link: the repository is not on GitHub");
  assert.equal((await bell(pmToken, "conformance.findings")).length, 1);
  assert.equal(mails.length, 1);

  // 2. The project manager asks a developer; a member can not decide, an outsider can not be asked.
  assert.equal((await decide(open[0].id, { decision: "fix" }, devToken)).status, 403);
  assert.equal((await decide(open[0].id, { decision: "fix", assigneeId: outsider.id })).status, 400);
  assert.equal((await h.call(devToken, "GET", `/projects/${projectId}/conformance/assignees`)).status, 403);
  assert.deepEqual((await h.call(pmToken, "GET", `/projects/${projectId}/conformance/assignees`)).body.data.assignees.map((a) => a.name), ["dev", "pm"]);
  const asked = await decide(open[0].id, { decision: "fix", note: "Use the repository port.", assigneeId: dev.id });
  assert.equal(asked.status, 200, asked.text);
  assert.deepEqual([asked.body.data.finding.resolutionStatus, asked.body.data.finding.assigneeId, asked.body.data.finding.assigneeName], ["fix_requested", dev.id, "dev"]);
  const [request] = await bell(devToken, "conformance.fix-requested");
  assert.deepEqual([request.params.note, request.params.requestedByName, request.params.findingId], ["Use the repository port.", "pm", open[0].id]);

  // 3. An unrelated commit: still to be fixed, and nobody is told again.
  write("README.md", "two\n");
  const unrelated = commit("docs(readme): more", NONE);
  await mine();
  open = await findings("open", devToken);
  assert.deepEqual(open.map((f) => [f.snapshotHash, f.resolutionStatus, f.assigneeName]).sort(), [[bad, "fix_requested", "dev"], [unrelated, "fix_requested", "dev"]].sort());
  assert.equal(mails.length, 1);
  assert.equal((await bell(pmToken, "conformance.findings")).length, 1);

  // 4. The fix, on a branch only: the default branch still has the problem.
  git("checkout", "-q", "-b", "fix/orders");
  write("src/orders/order.ts", GOOD);
  commit("fix(orders): use the port");
  git("checkout", "-q", "main");
  await mine();
  assert.equal((await findings("resolved")).length, 0);
  assert.equal((await findings("open")).length, 2);

  // 5. The merge resolves it, in every commit that had it, and the project manager hears about it.
  git("merge", "-q", "--no-ff", "-m", "Merge branch 'fix/orders'", "-m", CHANGES, "fix/orders");
  const merge = git("rev-parse", "--short=7", "HEAD");
  await mine();
  const resolved = await findings("resolved");
  assert.deepEqual(resolved.map((f) => [f.resolutionStatus, f.resolvedByHash]), [["resolved", merge], ["resolved", merge]]);
  assert.ok(resolved.every((f) => f.resolvedAt && f.decision.kind === "fix"), "what was decided is kept");
  assert.equal((await findings("open")).length, 0);
  assert.deepEqual((await bell(pmToken, "conformance.resolved")).map((n) => [n.params.count, n.params.hash]), [[1, merge]]);
  assert.equal((await decide(resolved[0].id, { decision: "fix" })).status, 409);

  // 6. The import comes back: a new open problem, not the old request, and people are told again.
  write("src/orders/order.ts", BAD);
  const again = commit("feat(orders): save again");
  await mine();
  assert.deepEqual((await findings("open")).map((f) => [f.snapshotHash, f.resolutionStatus, f.assigneeId, f.recurredAfter]), [[again, "open", null, merge]]);
  assert.equal((await findings("resolved")).length, 2, "the history stays");
  assert.equal((await bell(pmToken, "conformance.findings")).length, 2);
  assert.equal(mails.length, 2);
});
