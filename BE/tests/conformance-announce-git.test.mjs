import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { NodemailerEmailService } from "../src/infrastructure/services/NodemailerEmailService.ts";

// What people are told (e-mail, bell, badge) is what the default branch still has: a problem only an old or a merged
// branch had stays in the history and announces nothing (BR-34). Real Git repositories, mining, checks, routes and
// MongoDB; only the sending of e-mail is replaced, so nothing leaves the computer.

process.env.ARCHTIME_ALLOW_LOCAL_REPOS = "true";
const mails = [];
let refuses = () => false;
NodemailerEmailService.prototype.sendNotification = async (to, mail) => { if (refuses(to)) throw new Error("mailbox refused"); mails.push({ to: to.split("@")[0], ...mail }); };
const { startWorkflowApp } = await import("./workflow-harness.mjs");
const { MiningService } = await import("../src/infrastructure/services/MiningService.ts");
const { MiningJobModel } = await import("../src/infrastructure/database/models/MiningJobModel.ts");
const { ProjectModel } = await import("../src/infrastructure/database/models/ProjectModel.ts");
const { SnapshotModel } = await import("../src/infrastructure/database/models/SnapshotModel.ts");
const { EvidenceModel } = await import("../src/infrastructure/database/models/EvidenceModel.ts");
const { ConformanceCheckModel, ConformanceFindingModel: Finding } = await import("../src/infrastructure/database/models/ConformanceModels.ts");

const BAD = 'import { client } from "../db/client";\nexport const order = client;\n', GOOD = "export const order = 1;\n";
const CHANGE = "Task: T1\nArch-Change: Orders, Database", NONE = "Task: T1\nArch-Change: none";
const home = process.cwd(), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "announce-"));
let h, pm, pm2, dev, tokens, checks = [];
let whenChecked;
before(async () => {
  h = await startWorkflowApp("announce");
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
const need = t => { if (h.unavailable) t.skip(h.unavailable); return !h.unavailable; };

let labs = 0;
/** A repository with a clean first commit, mined, and its diagram confirmed there: Orders must not reach the Database. */
async function lab({ first = {}, version } = {}) {
  let minute = 0;
  const repo = path.join(tmp, `repo${++labs}`);
  fs.mkdirSync(repo);
  const env = { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@x.io", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@x.io" };
  const git = (...args) => {
    const date = new Date(Date.UTC(2026, 10, 2, 8, minute++)).toISOString();
    return execFileSync("git", ["-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", ...args], { cwd: repo, env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date }, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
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
const SILENT = { mail: [], bell: [], badge: 0 }, notified = r => [r.status, r.body.data];
const NOTHING = [200, { findings: 0, problems: 0, sent: 0, recipients: 0 }];
// ArchTime's own history had 272 such findings. The full number takes minutes of mining here, so it is given by
// ANNOUNCE_COMMITS when wanted; the test after it stores all 272.
const COMMITS = Number(process.env.ANNOUNCE_COMMITS ?? 6);

test("a branch full of the problem, merged without it: kept as history, nobody is told, by any trigger", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.branch("feature/a", COMMITS);
  await p.mine();
  assert.equal(await p.open(), COMMITS, "the history is kept as it was");
  assert.deepEqual(await p.told(), SILENT);
  assert.deepEqual(notified(await p.api("POST", "/notify")), NOTHING, "nor by hand");
  assert.equal((await p.api("POST", "/notify", undefined, tokens.dev)).status, 403);
  p.write("README.md", "1\n"); p.commit("docs(readme): 1");
  await p.mine();
  await p.check(true);
  await p.rule(false); await p.check();
  await p.rule(true); await p.check();
  p.write("README.md", "2\n"); p.commit("docs(readme): 2");
  await p.mine();
  assert.deepEqual(notified(await p.api("POST", "/notify")), NOTHING);
  assert.deepEqual(await p.told(), SILENT, "not after a clean commit, a forced check, or a rule switched off and on");
  assert.equal(await p.open(), COMMITS);
});

test("272 stored findings of a merged branch against one of the head: only the head's is told", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.branch("feature/a", 1);
  await p.mine();
  const [{ _id, __v, ...row }] = await Finding.find(p.wrong).lean();
  await Finding.insertMany(Array.from({ length: 271 }, (_, i) => ({ ...row, snapshotId: `old${i}`, snapshotHash: String(i).padStart(7, "0") })));
  assert.equal(await p.open(), 272);
  assert.deepEqual(notified(await p.api("POST", "/notify")), NOTHING);
  assert.deepEqual(await p.told(), SILENT);
  p.write("src/orders/order.ts", BAD);
  const head = p.commit("feat(orders): read the database", CHANGE);
  await p.mine();
  const [mail] = mails;
  assert.match(mail.text, new RegExp(`Checked up to commit ${head}`));
  assert.doesNotMatch(mail.text, /earlier/);
  const found = await Finding.findOne({ ...p.wrong, snapshotHash: head }).lean();
  assert.ok(mail.text.includes(`finding=${found._id}`), "the link opens this finding");
  assert.deepEqual(await p.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 });
  assert.equal(await Finding.countDocuments({ ...p.wrong, notifiedAt: { $ne: null } }), 1, "history is not marked as told");
  const overview = (await p.api("GET", "")).body.data;
  assert.equal(overview.head.snapshotHash, head);
});

test("a problem of the head is told once, and again only when it comes back after a commit without it", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.write("src/orders/order.ts", BAD); p.commit("feat(orders): read the database", CHANGE);
  await p.mine();
  assert.deepEqual(await p.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 });
  await p.api("POST", "/seen");
  p.write("README.md", "1\n"); p.commit("docs(readme): 1");
  await p.mine();
  await p.rule(false); await p.check(); await p.rule(true); await p.check();
  p.write("README.md", "2\n"); p.commit("docs(readme): 2");
  await p.mine();
  assert.deepEqual(notified(await p.api("POST", "/notify")), NOTHING);
  assert.deepEqual(await p.told(), { mail: [], bell: [1], badge: 0 }, "the same problem, already read");
  p.write("src/orders/order.ts", GOOD); p.commit("fix(orders): no database", CHANGE);
  await p.mine();
  assert.deepEqual([(await p.told()).mail, await p.open()], [[], 0]);
  p.write("src/orders/order.ts", BAD); p.commit("feat(orders): the database again", CHANGE);
  await p.mine();
  assert.deepEqual(await p.told(), { mail: ["pm", "pm2"], bell: [1, 1], badge: 1 });
});

test("a branch brings the problem into the default branch, by a merge commit or a fast-forward: told then, not before", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.branch("feature/a", 2, { merge: false });
  await p.mine();
  assert.deepEqual(await p.told(), SILENT, "not merged yet");
  p.merge("feature/a", false);
  await p.mine();
  assert.deepEqual(await p.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 });

  const q = await lab();
  q.branch("feature/b", 2, { merge: false });
  await q.mine();
  q.git("merge", "-q", "--ff-only", "feature/b");
  await q.mine();
  assert.deepEqual(await q.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 }, "the commits were checked before; the default branch has them only now");
});

test("a fast-forward found by the automatic check, after the page was read while only the branch had the problem: told at once, and once", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.branch("feature/a", 2, { merge: false });
  await p.mine();
  await p.api("POST", "/seen");
  await p.watch(false);
  assert.deepEqual(await p.told(), SILENT, "nothing moved");
  p.git("merge", "-q", "--ff-only", "feature/a");
  await p.watch();
  assert.deepEqual(await p.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 });
  await p.api("POST", "/seen");
  assert.equal((await p.told()).badge, 0);
  await p.watch(false);
  p.write("README.md", "1\n"); p.commit("docs(readme): 1");
  await p.watch();
  assert.deepEqual(await p.told(), { mail: [], bell: [1], badge: 0 }, "the next commit has the same problem");
});

test("introduced and fixed between two checks, on the default branch or on the branch: nobody is told", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.write("src/orders/order.ts", BAD); p.commit("feat(orders): read the database", CHANGE);
  p.write("src/orders/order.ts", GOOD); p.commit("fix(orders): no database", CHANGE);
  p.git("checkout", "-q", "-b", "feature/a");
  p.write("src/orders/order.ts", BAD); p.commit("feat(orders): on the branch", CHANGE);
  p.write("src/orders/order.ts", GOOD); p.commit("fix(orders): on the branch", CHANGE);
  p.git("checkout", "-q", "main"); p.git("merge", "-q", "--no-ff", "-m", "chore(orders): merge a", "-m", NONE, "feature/a");
  await p.mine();
  assert.deepEqual([await p.told(), await p.open()], [SILENT, 0]);
});

test("the automatic check that finds a branch merged late tells nobody about it", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.git("checkout", "-q", "-b", "feature/late"); // started before the commit mined last
  p.write("src/orders/order.ts", BAD); p.commit("feat(orders): read the database", CHANGE);
  p.git("checkout", "-q", "main");
  // Kept away from the remote until it is merged, as a branch on somebody's computer.
  const local = p.git("rev-parse", "feature/late"); p.git("branch", "-q", "-m", "feature/late", "hidden"); p.git("update-ref", "refs/hidden/late", local); p.git("branch", "-q", "-D", "hidden");
  p.write("README.md", "1\n"); p.commit("docs(readme): 1");
  await p.mine();
  p.git("branch", "feature/late", local); p.merge("feature/late");
  await p.watch();
  assert.equal(await p.open(), 1, "the late commit is mined and checked");
  assert.deepEqual(await p.told(), SILENT);
});

test("one of two people is refused: that one alone is tried again, also when the next commit goes on with the problem", async t => {
  if (!need(t)) return;
  const p = await lab();
  refuses = to => to.startsWith("pm2");
  p.write("src/orders/order.ts", BAD); p.commit("feat(orders): read the database", CHANGE);
  await p.mine();
  assert.deepEqual((await p.told()).mail, ["pm"]);
  assert.deepEqual(notified(await p.api("POST", "/notify")), [200, { findings: 1, problems: 1, sent: 0, recipients: 1 }], "still refused");
  p.write("README.md", "1\n"); p.commit("docs(readme): 1");
  refuses = () => false;
  await p.mine();
  assert.deepEqual((await p.told()).mail, ["pm2"]);
  p.write("README.md", "2\n"); p.commit("docs(readme): 2");
  await p.mine();
  assert.deepEqual([(await p.told()).mail, notified(await p.api("POST", "/notify"))], [[], NOTHING]);
  const [shown] = (await p.api("GET", "/findings?status=open")).body.data.findings;
  assert.ok(!("notifiedTo" in shown) && !("countedAt" in shown), "who was told is not shown");
});

test("a commit message is told about wherever its commit is, and never as a problem of the code", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.git("checkout", "-q", "-b", "feature/a"); p.write("notes.md", "1\n"); const hash = p.commit("just a note"); p.git("checkout", "-q", "main");
  p.write("README.md", "1\n"); p.commit("docs(readme): 1");
  await p.mine();
  assert.deepEqual(mails.map(m => m.to).sort(), ["pm", "pm2"]);
  assert.match(mails[0].text, new RegExp(`commit ${hash}.*about the message of that commit`));
  assert.doesNotMatch(mails[0].text, /Checked up to/);
});

test("a fix asked for on a branch ends with the merge that is without the problem, and with a later fix when the merge kept it", async t => {
  if (!need(t)) return;
  const ask = async p => {
    const { findings } = (await p.api("GET", "/findings?type=forbidden-dependency&status=open")).body.data;
    assert.equal((await p.api("PUT", `/findings/${findings.at(-1).id}/decision`, { decision: "fix", note: "use the port", assigneeId: dev.id })).status, 200);
  };
  const mineList = async p => (await p.api("GET", "/findings?type=forbidden-dependency&status=open", undefined, tokens.dev)).body.data.findings.filter(f => f.assigneeId === dev.id).length;
  const p = await lab();
  p.branch("feature/a", 2, { merge: false });
  await p.mine(); await ask(p);
  assert.equal(await mineList(p), 2, "both commits of the branch");
  p.write("README.md", "1\n"); p.commit("docs(readme): 1");
  await p.mine();
  assert.equal(await mineList(p), 2, "the default branch being clean ends nothing while the branch is not merged");
  const merge = p.merge("feature/a");
  await p.mine();
  assert.equal(await mineList(p), 0);
  const { findings } = (await p.api("GET", "/findings?type=forbidden-dependency&status=resolved")).body.data;
  assert.deepEqual(findings.map(f => [f.resolutionStatus, f.resolvedByHash, f.resolvedAtMerge]), [["resolved", merge, true], ["resolved", merge, true]]);
  await p.check(true);
  assert.equal(await mineList(p), 0, "a check of everything again agrees");

  const q = await lab();
  q.branch("feature/b", 1, { merge: false });
  await q.mine(); await ask(q);
  q.merge("feature/b", false);
  await q.mine();
  assert.equal(await mineList(q), 1, "the merge took the problem in");
  q.write("src/orders/order.ts", GOOD); q.commit("fix(orders): no database", CHANGE);
  await q.mine();
  assert.equal(await mineList(q), 0);
});

test("an upgrade keeps what was dismissed by date, for good", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.branch("feature/a", 2, { merge: false });
  await p.mine();
  // As the version before stored it: the decision copied forward by date, and no place in the history.
  const by = { kind: "dismiss", note: "generated", by: pm.id, at: new Date() };
  p.merge("feature/a", false);
  await p.mine();
  await Finding.updateMany(p.wrong, { $set: { decision: { ...by, inheritedFrom: "0000000" } }, $unset: { countedAt: "", since: "", notifiedTo: "" } });
  await ConformanceCheckModel.updateMany({ projectId: p.id }, { $set: { fingerprint: "older" }, $unset: { lineage: "", unverified: "", read: "" } });
  await p.told();
  const before = await p.told();
  for (let i = 0; i < 2; i++) {
    await p.check(true);
    assert.equal(await Finding.countDocuments({ ...p.wrong, "decision.kind": "dismiss" }), 3, "none is asked again");
    assert.deepEqual([notified(await p.api("POST", "/notify")), await p.told()], [NOTHING, before]);
  }
});

test("the first commit mined after an upgrade is the fix: resolved there, though an older version read the commit before", async t => {
  if (!need(t)) return;
  // The older version reads the import, and not the re-export: the two readings of the base differ.
  const p = await lab({ first: { "src/orders/order.ts": BAD, "src/orders/index.ts": 'export * from "./order";\n', "src/db/index.ts": 'export * from "./client";\n' }, version: "v1" });
  // The baseline is the first commit, so the problem is put in the next one, still read by the older version.
  p.write("src/orders/cart.ts", BAD); p.commit("feat(orders): cart reads the database", CHANGE);
  process.env.ARCHTIME_EXTRACTOR = "v1";
  try { await p.mine(); } finally { delete process.env.ARCHTIME_EXTRACTOR; }
  const old = await SnapshotModel.findOne({ projectId: p.id }).sort({ date: -1 }).lean();
  assert.equal(await p.open(), 1);
  const evidence = await EvidenceModel.countDocuments({ projectId: p.id });
  mails.length = 0;
  p.write("src/orders/order.ts", GOOD); p.write("src/orders/cart.ts", GOOD); const fix = p.commit("fix(orders): no database", CHANGE);
  await p.mine();
  const [row] = await Finding.find(p.wrong).lean();
  assert.equal((await SnapshotModel.findOne({ projectId: p.id, hash: fix }).lean()).baselineStatus, "incompatible", "two versions, as an upgrade leaves them");
  assert.equal(row.resolvedByHash, fix);
  assert.deepEqual((await p.told()).mail, []);
  const kept = await SnapshotModel.findById(old._id).lean();
  assert.deepEqual([kept.extractor, kept.edges.length, await EvidenceModel.countDocuments({ projectId: p.id })], [old.extractor, old.edges.length, evidence], "the stored history is not rewritten");
});
