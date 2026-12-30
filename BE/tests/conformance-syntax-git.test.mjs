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

// From the way an import is written to what becomes of a finding, on a real repository: git commits, real mining, the check
// that follows it. Billing must not reach Orders. The same dependency is written in every way JavaScript has for it, then
// hidden, then really removed, and comes back in another file and in the same one.

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true";
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "conformance-syntax-"));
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
  h = await startWorkflowApp("syntax");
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
      revision: ws.revision, confirmedAt: null, dependencies: [],
      components: [
        { id: "billing", name: "Billing", kind: "Service", description: "Bills", pathPrefixes: ["src/billing/"] },
        { id: "orders", name: "Orders", kind: "Service", description: "Orders", pathPrefixes: ["src/orders/"] },
      ],
    },
    rules: [{ id: "r1", name: "Billing never reads Orders", source: "billing", target: "orders", constraint: "forbidden", severity: "error", rationale: "", enabled: true }],
    decisions: [],
  });
  assert.equal(saved.status, 200, saved.text);
  assert.equal((await h.call(pmToken, "POST", `/projects/${projectId}/diagram/confirm`)).status, 200);
};
const BILL = "src/billing/bill.ts", ORDER = "src/orders/order.ts", CLEAN = "export const bill = 1;\n";
const change = async (text, file = BILL) => { write(file, text); const hash = commit("feat(billing): change the bill"); await mine(); return hash; };
const at = async (hash) => (await findings()).find((f) => f.snapshotHash === hash);

test("the same dependency written in another way is the same finding, hidden is not fixed, and back again says where", async (t) => {
  if (unavailable) return t.skip(unavailable);
  await setUp();
  const hashes = [];
  for (const [text, note] of [
    ['import { order } from "../orders/order";\nexport const bill = order;\n', {}],
    ['export { order as bill } from "../orders/order";\n', { via: ["reexport"] }],
    ['const { order } = require("../orders/order");\nexport const bill = order;\n', { via: ["require"] }],
    ['export const bill = async () => (await import("../orders/order")).order;\n', { via: ["dynamic"] }],
    ['import type { Order } from "../orders/order";\nexport const bill: Order = 1;\n', { typeOnly: true }],
    ['export const bill: import("../orders/order").Order = 1;\n', { typeOnly: true, via: ["import-type"] }],
  ]) {
    hashes.push(await change(text));
    const found = await at(hashes.at(-1));
    assert.deepEqual([found?.resolutionStatus, found?.recurredAfter, found?.imports], ["open", null, [{ from: BILL, to: ORDER, ...note }]], text);
  }
  assert.equal((await findings("resolved")).length, 0, "a new way to write it fixes nothing");

  // Not read any more, and not gone: the path is worked out while running. A later change of the file proves nothing either.
  const HIDDEN = 'const at = "../orders/" + "order";\nexport const bill = require(at).order;\n';
  for (const text of [HIDDEN, HIDDEN + "export const more = 1;\n"]) {
    assert.equal(await at(await change(text)), undefined);
    assert.equal((await findings("resolved")).length, 0, "it can not be seen, so it is not called fixed");
  }

  // Really gone, though a comment and a string still name it.
  const fixed = await change('// import { order } from "../orders/order";\nexport const bill = "require(\'../orders/order\')";\n');
  assert.deepEqual((await findings("resolved")).map((f) => f.resolvedByHash), hashes.map(() => fixed));
  assert.equal((await findings("open")).length, 0);

  // Back in another file: the same rule between the same components, a new record, and the old ones stay resolved.
  const elsewhere = await change('export * from "../orders/order";\n', "src/billing/invoice.ts");
  const other = await at(elsewhere);
  assert.deepEqual([other.resolutionStatus, other.recurredAfter, other.key === (await at(hashes[0])).key], ["open", fixed, true]);
  assert.deepEqual(other.recurrence, { after: fixed, place: "other-files", filesBefore: [BILL], filesSame: [], filesNew: ["src/billing/invoice.ts"] });
  assert.equal("recurredFiles" in other, false);
  assert.equal((await findings("resolved")).length, hashes.length, "the history stays");

  // Fixed there, then back in the file of that time.
  const again = await change("export const invoice = 1;\n", "src/billing/invoice.ts");
  const same = await at(await change('export * from "../orders/order";\n', "src/billing/invoice.ts"));
  assert.deepEqual([same.recurrence.after, same.recurrence.place, same.recurrence.filesSame], [again, "same-files", ["src/billing/invoice.ts"]]);
  assert.equal((await at(elsewhere)).recurrence.place, "other-files", "what was said about the earlier return stays");
  await change("export const invoice = 1;\n", "src/billing/invoice.ts");
  assert.equal((await findings("open")).length, 0);
});

test("a commit mined again by a version that reads more is checked again, and never reads as fixed in between", async (t) => {
  if (unavailable) return t.skip(unavailable);
  process.env.ARCHTIME_EXTRACTOR = "v1";
  let hidden, touched;
  try {
    hidden = await change('export { order as bill } from "../orders/order";\n');
    assert.equal(await at(hidden), undefined, "the frozen version does not read a re-export");
  } finally { delete process.env.ARCHTIME_EXTRACTOR; }
  touched = await change('export { order as bill } from "../orders/order";\nexport const more = 1;\n');
  assert.equal((await at(touched)).resolutionStatus, "open");
  await mine({ mode: "range", since: new Date("2026-11-01T00:00:00Z"), until: new Date("2026-12-31T00:00:00Z"), force: true });
  assert.deepEqual((await at(hidden))?.imports, [{ from: BILL, to: ORDER, via: ["reexport"] }], "the check was done again on what is read now");
  assert.equal((await at(touched)).resolutionStatus, "open");
  const fixed = await change(CLEAN);
  assert.deepEqual([(await at(hidden)).resolvedByHash, (await at(touched)).resolvedByHash], [fixed, fixed]);
});
