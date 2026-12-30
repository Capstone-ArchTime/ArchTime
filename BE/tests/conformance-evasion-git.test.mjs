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

// Ways around a rule, on a real repository: git commits, real mining, the check that follows it. Billing must not reach
// Orders. "Resolved" may only be said when the code shows that it no longer does: not when the dependency is loaded in
// another way, goes through a file no component owns, or names a path that leads to Orders but cannot be followed.

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true";
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "conformance-evasion-"));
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
const CHANGES = "Task: T1\nArch-Change: Billing, Orders", NONE = "Task: T1\nArch-Change: none";
const commit = (message, trailers = CHANGES) => { git("add", "-A"); git("commit", "-q", "-m", message, "-m", trailers); return git("rev-parse", "--short=7", "HEAD"); };

/** Mines what is new, and waits for the check that follows. */
async function mine(request) {
  checked = [];
  const jobId = await MiningService.startMiningJob(projectId, pm.id, request);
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

before(async () => {
  h = await startWorkflowApp("evasion");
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
  write("src/billing/bill.ts", "export const bill = 1;\n");
  write("src/billing/invoice.ts", "export const invoice = 1;\n");
  write("src/orders/order.ts", "export const order = 1;\nexport type Order = number;\n");
  write("src/shared/money.ts", "export const money = 1;\n");
  write("src/events/bus.ts", 'export { order } from "../orders/order";\n');
  commit("feat(billing): start");
});
after(async () => {
  if (!unavailable) await h.stop();
  process.chdir(here);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 });
});

const setUp = async () => {
  await mine();
  const ws = (await h.call(pmToken, "GET", `/projects/${projectId}/workspace`)).body.data.workspace;
  const saved = await h.call(pmToken, "PUT", `/projects/${projectId}/workspace`, {
    expectedRevision: ws.revision,
    diagram: {
      revision: ws.revision, confirmedAt: null, dependencies: [{ id: "d1", source: "billing", target: "events", label: "" }, { id: "d2", source: "events", target: "orders", label: "" }],
      components: [
        { id: "billing", name: "Billing", kind: "Service", description: "Bills", pathPrefixes: ["src/billing/"] },
        { id: "orders", name: "Orders", kind: "Service", description: "Orders", pathPrefixes: ["src/orders/"] },
        { id: "events", name: "Events", kind: "Library", description: "Events", pathPrefixes: ["src/events/"] },
      ],
    },
    rules: [{ id: "r1", name: "Billing never reads Orders", source: "billing", target: "orders", constraint: "forbidden", severity: "error", rationale: "", enabled: true }],
    decisions: [],
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal((await h.call(pmToken, "POST", `/projects/${projectId}/diagram/confirm`)).status, 200);
};
const BILL = "src/billing/bill.ts", ORDER = "src/orders/order.ts", CLEAN = "export const bill = 1;\n";
const change = async (text, file = BILL) => { write(file, text); return commitAll(); };
const commitAll = async () => { const hash = commit("feat(billing): change the bill"); await mine(); return hash; };
const at = async (hash) => (await findings()).find((f) => f.snapshotHash === hash);

const DIRECT = 'import { order } from "../orders/order";\nexport const bill = order;\n', HELPER = "src/shared/bridge.ts";
const resolvedBy = async (hash) => (await at(hash)).resolvedByHash ?? null;

test("module.require and a renamed createRequire are read as the same dependency, not as its removal", async (t) => {
  if (unavailable) return t.skip(unavailable);
  await setUp();
  const first = await change(DIRECT);
  assert.equal((await at(first))?.resolutionStatus, "open");
  for (const text of [
    'export const bill = module.require("../orders/order").order;\n',
    'import { createRequire } from "node:module";\nconst load = createRequire(import.meta.url);\nexport const bill = load("../orders/order").order;\n',
  ]) {
    const hash = await change(text);
    assert.deepEqual([(await at(hash))?.resolutionStatus, (await at(hash))?.imports], ["open", [{ from: BILL, to: ORDER, via: ["require"] }]], text);
    assert.equal(await resolvedBy(first), null, text);
  }
  await change('const at = "../orders/" + "order";\nexport const bill = module.require(at).order;\n');
  assert.equal(await resolvedBy(first), null, "a computed path through module.require hides it, and is not a fix");
  assert.equal(await resolvedBy(first), null);
  const fixed = await change(CLEAN);
  assert.equal(await resolvedBy(first), fixed, "really gone");
});

test("through a file no component owns the dependency is still there, until that way is cut too", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const first = await change(DIRECT);
  write(HELPER, 'export { order } from "../orders/order";\n');
  const moved = await change('export { order as bill } from "../shared/bridge";\n');
  assert.equal(await at(moved), undefined, "no import between the two components themselves");
  assert.equal(await resolvedBy(first), null, "Billing still reaches Orders through src/shared/bridge.ts");
  // One more file in between.
  write("src/shared/deep.ts", 'export { order } from "../orders/order";\n');
  await change('export { order } from "./deep";\n', HELPER);
  assert.equal(await resolvedBy(first), null, "two files in between");
  // The file in between works the path out while running.
  await change('const at = "../orders/" + "order";\nexport const order = require(at).order;\n', HELPER);
  assert.equal(await resolvedBy(first), null, "the file in between hides it");
  await change("export const more = 1;\n", "src/shared/money.ts");
  assert.equal(await resolvedBy(first), null, "an unrelated commit proves nothing");
  const cut = await change("export const order = 2;\n", HELPER);
  assert.equal(await resolvedBy(first), cut, "the commit that cuts the way through the helper is the fix, though it does not touch Billing");
  await change(CLEAN);
});

test("a path that still leads into Orders but cannot be followed is not a fix", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const first = await change(DIRECT);
  await change('import { order } from "../orders/no-such-file";\nexport const bill = order;\n');
  assert.equal(await resolvedBy(first), null);
  const fixed = await change(CLEAN);
  assert.equal(await resolvedBy(first), fixed);
});

test("allowed ways are fixes: through a component the diagram has, or a helper that does not reach Orders", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const first = await change(DIRECT);
  const events = await change('export { order as bill } from "../events/bus";\n');
  assert.equal(await resolvedBy(first), events, "Billing -> Events -> Orders is what the diagram allows");
  const second = await change(DIRECT);
  const helper = await change('import express from "express";\nexport { money as bill } from "../shared/money";\nexport const app = express;\n');
  assert.equal(await resolvedBy(second), helper, "an npm package and a helper without Orders say nothing against it");
});
