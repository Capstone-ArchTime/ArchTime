import "./setup-env.mjs";
import { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { NodemailerEmailService } from "../src/infrastructure/services/NodemailerEmailService.ts";

// A workspace on a real Git repository, for the tests of what people are told about it: real mining, checks, routes and
// MongoDB. Only the sending of e-mail is replaced, so nothing leaves the computer.

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true";
export const mails = [];
let refuses = () => false;
/** Whose mailbox refuses the e-mail from now on. */
export const refuse = who => { refuses = who; };
NodemailerEmailService.prototype.sendNotification = async (to, mail) => { if (refuses(to)) throw new Error("mailbox refused"); mails.push({ to: to.split("@")[0], ...mail }); };
const { startWorkflowApp } = await import("./workflow-harness.mjs");
export const { MiningService } = await import("../src/infrastructure/services/MiningService.ts");
const { MiningJobModel } = await import("../src/infrastructure/database/models/MiningJobModel.ts");
export const { ProjectModel } = await import("../src/infrastructure/database/models/ProjectModel.ts");
export const { SnapshotModel } = await import("../src/infrastructure/database/models/SnapshotModel.ts");
export const { ConformanceCheckModel, ConformanceFindingModel: Finding } = await import("../src/infrastructure/database/models/ConformanceModels.ts");

export const BAD = 'import { client } from "../db/client";\nexport const order = client;\n', GOOD = "export const order = 1;\n";
export const CHANGE = "Task: T1\nArch-Change: Orders, Database", NONE = "Task: T1\nArch-Change: none";
const home = process.cwd(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "announce-"));
export let h, pm, pm2, dev, tokens;
let checks = [];
let whenChecked;
before(async () => {
  h = await startWorkflowApp("conformance");
  if (h.unavailable) return;
  process.chdir(tmp); // the clones
  whenChecked = MiningService.onHistoryChanged; // set once the app is loaded
  MiningService.onHistoryChanged = id => { const done = whenChecked(id); checks.push(done); return done; };
  [pm, pm2, dev] = [await h.user("pm"), await h.user("pm2"), await h.user("dev")];
  tokens = { pm: await h.tokenOf(pm), pm2: await h.tokenOf(pm2), dev: await h.tokenOf(dev) };
});
after(async () => {
  if (whenChecked) MiningService.onHistoryChanged = whenChecked;
  process.chdir(home);
  if (h && !h.unavailable) await h.stop();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
});
export const need = t => { if (h.unavailable) t.skip(h.unavailable); return !h.unavailable; };

let labs = 0;
/** A repository with a clean first commit, mined, and its diagram confirmed there: Orders must not reach the Database. */
export async function lab({ first = {}, version } = {}) {
  let minute = 0, authored = null;
  const repo = path.join(tmp, `repo${++labs}`);
  fs.mkdirSync(repo);
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io" };
  const git = (...args) => {
    const committed = new Date(Date.UTC(2026, 10, 2, 8, minute++)).toISOString();
    return execFileSync("git", ["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], { cwd: repo, env: { ...env, GIT_AUTHOR_DATE: authored ?? committed, GIT_COMMITTER_DATE: committed }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  };
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true }); fs.writeFileSync(path.join(repo, file), text); };
  const commit = (title, trailers = NONE) => { git("add", "-A"); git("commit", "-q", "--allow-empty", "-m", title, "-m", trailers); return git("rev-parse", "--short=7", "HEAD"); };
  git("init", "-q", "-b", "main");
  for (const [file, text] of Object.entries({ "src/orders/order.ts": GOOD, "src/db/client.ts": "export const client = 1;\n", "README.md": "0\n", ...first })) write(file, text);
  commit("feat(orders): start");
  const id = await h.project(pm, { name: `lab${labs}`, members: [[pm2, "project-maintainer"], [dev, "developer-analyst"]] });
  await ProjectModel.updateOne({ _id: id }, { $set: { repoUrl: pathToFileURL(repo).href } });
  const settled = async (start, checked = true) => {
    checks = [];
    const job = await start();
    for (;;) {
      const now = await MiningJobModel.findById(job).lean();
      if (!now || !["queued", "running"].includes(now.status)) { assert.equal(now?.status ?? "completed", "completed", now?.error); break; }
      await new Promise(r => setTimeout(r, 40));
    }
    for (let i = 0; !checks.length && i < (checked ? 100 : 10); i++) await new Promise(r => setTimeout(r, 20));
    assert.equal(checks.length > 0, checked, "the check that follows the job");
    await Promise.all(checks);
  };
  const mine = () => settled(() => MiningService.startMiningJob(id, pm.id));
  const rule = async enabled => {
    const { workspace } = (await h.call(tokens.pm, "GET", `/projects/${id}/workspace`)).body.data;
    const saved = await h.call(tokens.pm, "PUT", `/projects/${id}/workspace`, {
      expectedRevision: workspace.revision, decisions: [],
      rules: [{ id: "r1", name: "Orders never reach the database", source: "orders", target: "db", constraint: "forbidden", severity: "error", rationale: "", enabled }],
      diagram: {
        ...(workspace.diagram ?? {}), revision: workspace.revision, dependencies: [], confirmedAt: workspace.diagram?.confirmedAt ?? null,
        components: [["orders", "Orders"], ["db", "Database"]].map(([cid, name]) => ({ id: cid, name, kind: "Service", description: name, pathPrefixes: [`src/${cid}/`] })),
      },
    });
    assert.equal(saved.status, 200, saved.text);
  };
  const api = async (method, url, body, token = tokens.pm) => (await h.call(token, method, `/projects/${id}/conformance${url}`, body));
  if (version) process.env.ARCHTIME_EXTRACTOR = version;
  try { await mine(); } finally { delete process.env.ARCHTIME_EXTRACTOR; }
  await rule(true);
  assert.equal((await h.call(tokens.pm, "POST", `/projects/${id}/diagram/confirm`)).status, 200);
  mails.length = 0;
  const wrong = { projectId: id, type: "forbidden-dependency" };
  return {
    id, git, write, commit, mine, rule, api, wrong,
    /** The author's date of the commits made from now on, as a rebase or a cherry-pick keeps it; null for their own. */
    authoredAt: date => { authored = date; },
    range: options => settled(() => MiningService.startMiningJob(id, pm.id, options)),
    watch: checked => settled(() => MiningService.startWatchJob(id, pm.id), checked),
    check: async (force = false) => (await api("POST", "?wait=1", { force })).body.data,
    /** A branch with `n` commits that have the problem, merged with a merge commit that is without it. */
    branch(name, n, { clean = true, merge = true } = {}) {
      git("checkout", "-q", "-b", name);
      write("src/orders/order.ts", BAD);
      const hashes = [commit("feat(orders): read the database", CHANGE)];
      for (let i = 2; i <= n; i++) { write("notes.md", `${name} ${i}\n`); hashes.push(commit(`docs(notes): ${i}`)); }
      git("checkout", "-q", "main");
      if (merge) this.merge(name, clean);
      return hashes;
    },
    merge(name, clean = true) {
      git("merge", "-q", "--no-ff", "--no-commit", name);
      if (clean) write("src/orders/order.ts", GOOD);
      return commit(`chore(orders): merge ${name}`, clean ? NONE : CHANGE);
    },
    /** What people were told since the last look: who got an e-mail about code, the bell's counts, the badge. */
    async told() {
      const code = mails.splice(0).filter(m => m.text.includes("Orders → Database")).map(m => m.to).sort();
      const { items } = (await h.call(tokens.pm, "GET", "/notifications?limit=50")).body.data;
      const bell = items.filter(n => n.kind === "conformance.findings" && n.params.projectId === id).map(n => n.params.count);
      const badge = (await h.call(tokens.pm, "GET", "/conformance/unread")).body.data.projects.find(p => p.projectId === id)?.count ?? 0;
      return { mail: code, bell, badge };
    },
    open: () => Finding.countDocuments({ ...wrong, resolvedByHash: null, decision: null, outdated: { $ne: true } }),
  };
}
export const SILENT = { mail: [], bell: [], badge: 0 }, notified = r => [r.status, r.body.data];
export const NOTHING = [200, { findings: 0, problems: 0, sent: 0, recipients: 0 }];
