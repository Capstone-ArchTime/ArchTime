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

// A rule looks at the dependency between its two components, not at what lies behind another one. Here Billing may listen
// to Events, and nobody confirmed that Events uses Orders. Taking Orders through Events must then not pass unseen: the
// forbidden dependency is gone, and the new one is a warning of its own. On real commits, mining and the HTTP API.

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true";
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "conformance-through-"));
const repo = path.join(tmp, "origin"), checked = [];
NodemailerEmailService.prototype.sendNotification = async () => {};
let h, unavailable = null, projectId, pm, token, MiningService, MiningJobModel, minute = 0;

const git = (...args) => {
  const date = new Date(Date.UTC(2026, 10, 2, 8, minute++)).toISOString();
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  return execFileSync("git", ["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], { cwd: repo, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
};
const ok = (res, what) => { assert.ok(res.status < 300, `${what}: ${res.status} ${res.text}`); return res.body.data; };
const api = async (method, at, body) => ok(await h.call(token, method, `/projects/${projectId}${at}`, body), `${method} ${at}`);

const BILL = "src/billing/bill.ts", ORDER = "src/orders/order.ts", DOOR = "src/events/door.ts", INSIDE = "src/billing/door.ts";
const bill = from => `import { invoice } from "./invoice";\nimport { orderById } from "${from}";\nexport const bill = (id: string) => invoice(id) + orderById(id);\n`;
const reexport = 'export { orderById } from "../orders/order";\n';
const START = {
  "src/database/client.ts": "export const query = (sql: string) => sql;\n",
  [ORDER]: 'import { query } from "../database/client";\nexport const orderById = (id: string) => query("orders/" + id);\n',
  "src/orders/service.ts": 'import { orderById } from "./order";\nexport const placeOrder = (id: string) => orderById(id);\n',
  "src/billing/invoice.ts": 'import { query } from "../database/client";\nexport const invoice = (id: string) => query("invoices/" + id);\n',
  [BILL]: 'import { invoice } from "./invoice";\nexport const bill = (id: string) => invoice(id);\n',
};
const LISTENS = {
  "src/events/orderReady.ts": 'import { query } from "../database/client";\nexport const publish = (id: string, details: string) => query(id + details);\nexport const details = (id: string) => query(id);\n',
  "src/orders/service.ts": 'import { orderById } from "./order";\nimport { publish } from "../events/orderReady";\nexport const placeOrder = (id: string) => publish(id, orderById(id));\n',
  [BILL]: 'import { invoice } from "./invoice";\nimport { details } from "../events/orderReady";\nexport const bill = (id: string) => invoice(id) + details(id);\n',
};

/** One commit in which `src` holds exactly these files, mined and checked. `changed`: the components it declares, so that only the rules are news. */
async function commit(files, changed) {
  fs.rmSync(path.join(repo, "src"), { recursive: true, force: true });
  for (const [file, text] of Object.entries({ ...START, ...files })) { fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); fs.writeFileSync(path.join(repo, file), text); }
  git("add", "-A"); git("commit", "-q", "-m", "feat(billing): T1 change the bill", "-m", `Task: T1\nArch-Change: ${changed}`);
  const hash = git("rev-parse", "--short=7", "HEAD");
  await mine();
  return hash;
}
async function mine() {
  checked.length = 0;
  const job = await MiningService.startMiningJob(projectId, pm.id);
  for (let i = 0; ; i++) {
    const { status, error } = await MiningJobModel.findById(job).lean();
    if (!["queued", "running"].includes(status)) { assert.equal(status, "completed", error); break; }
    assert.ok(i < 1200, "the job did not finish");
    await new Promise(r => setTimeout(r, 50));
  }
  for (let i = 0; !checked.length && i < 200; i++) await new Promise(r => setTimeout(r, 25));
  await Promise.all(checked);
}
const findings = async (status = "") => (await api("GET", `/conformance/findings${status && `?status=${status}`}`)).findings;
const of = async hash => (await findings()).filter(f => f.snapshotHash === hash);
const told = f => [f.type, f.severity, `${f.sourceName} -> ${f.targetName}`, f.resolutionStatus];
const FORBIDDEN = ["forbidden-dependency", "error", "Billing -> Orders", "open"], UNDECLARED = ["undeclared-dependency", "warning", "Events -> Orders", "open"];

before(async () => {
  h = await startWorkflowApp("through");
  if (h.unavailable) { unavailable = h.unavailable; return; }
  ({ MiningService } = await import("../src/infrastructure/services/MiningService.ts"));
  ({ MiningJobModel } = await import("../src/infrastructure/database/models/MiningJobModel.ts"));
  const { ProjectModel } = await import("../src/infrastructure/database/models/ProjectModel.ts");
  const real = MiningService.onHistoryChanged;
  MiningService.onHistoryChanged = id => { const done = real(id); checked.push(done); return done; };
  process.chdir(tmp); // the clones go to mining-cache/ in the working folder
  pm = await h.user("pm"); token = await h.tokenOf(pm); projectId = await h.project(pm);
  await ProjectModel.updateOne({ _id: projectId }, { $set: { repoUrl: pathToFileURL(repo).href } });
  fs.mkdirSync(repo); git("init", "-q", "-b", "main");
  await commit({}, "Billing, Orders, Database");
  const { workspace } = await api("GET", "/workspace");
  const part = (id, name) => ({ id, name, kind: "Service", description: name, pathPrefixes: [`src/${id}`] });
  const uses = (source, target) => ({ id: `${source}-${target}`, source, target, label: "" });
  await api("PUT", "/workspace", {
    expectedRevision: workspace.revision, decisions: [],
    diagram: {
      revision: workspace.revision, confirmedAt: null,
      components: [part("orders", "Orders"), part("billing", "Billing"), part("database", "Database"), part("events", "Events")],
      // Events -> Orders is left out on purpose: that is what nobody confirmed.
      dependencies: [uses("orders", "database"), uses("billing", "database"), uses("orders", "events"), uses("billing", "events"), uses("events", "database")],
    },
    rules: [{ id: "r1", name: "Billing never reads Orders", source: "billing", target: "orders", constraint: "forbidden", severity: "error", rationale: "", enabled: true }],
  });
  await api("POST", "/diagram/confirm");
});
after(async () => {
  if (!unavailable) await h.stop();
  process.chdir(here);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 12, retryDelay: 200 });
});

test("through a component of the diagram: the forbidden dependency is resolved, and the undeclared one behind it is a warning", async t => {
  if (unavailable) return t.skip(unavailable);
  const direct = await commit({ [BILL]: bill("../orders/order") }, "Billing, Orders");
  assert.deepEqual((await of(direct)).map(told), [FORBIDDEN]);

  const inside = await commit({ [BILL]: bill("./door"), [INSIDE]: reexport }, "Billing, Orders");
  assert.deepEqual((await of(inside)).map(told), [FORBIDDEN], "a re-export inside Billing is still Billing using Orders");
  assert.equal((await of(direct))[0].resolvedByHash ?? null, null);

  const through = await commit({ [BILL]: bill("../events/door"), [DOOR]: reexport }, "Billing, Orders, Events");
  const [warning, ...more] = await of(through);
  assert.deepEqual([told(warning), more], [UNDECLARED, []], "Billing -> Events is declared; Events -> Orders is not");
  assert.deepEqual(warning.imports, [{ from: DOOR, to: ORDER, via: ["reexport"] }]);
  assert.equal((await of(direct))[0].resolvedByHash, through);
  assert.deepEqual((await findings("open")).map(told), [UNDECLARED], "it is what the project manager sees as open");

  const listens = await commit(LISTENS, "Billing, Orders, Events, Database");
  assert.deepEqual(await of(listens), [], "listening to Events is what the diagram allows: nothing to report");
  assert.equal((await of(through))[0].resolvedByHash, listens);
  assert.deepEqual(await findings("open"), []);
});

test("a rule on that pair turns the warning into an error; Billing may still listen to Events", async t => {
  if (unavailable) return t.skip(unavailable);
  await api("POST", "/rules", { name: "Events never reads Orders", source: "events", target: "orders", constraint: "forbidden", severity: "error", rationale: "Events only carries messages.", enabled: true });
  const through = await commit({ ...LISTENS, [BILL]: bill("../events/door"), [DOOR]: reexport }, "Billing, Orders, Events");
  assert.deepEqual((await of(through)).map(told), [["forbidden-dependency", "error", "Events -> Orders", "open"]]);
  const listens = await commit(LISTENS, "Billing, Orders, Events");
  assert.deepEqual([await of(listens), (await of(through))[0].resolvedByHash], [[], listens]);
});
