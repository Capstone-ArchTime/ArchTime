import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { BAD, CHANGE, ConformanceCheckModel, Finding, GOOD, NONE, NOTHING, ProjectModel, SILENT, SnapshotModel, dev, h, lab, mails, need, notified, refuse, tokens } from "./conformance-lab.mjs";

// What was decided and who was told follow the history of the code through every shape Git gives it, and nothing is said
// about the code before its newest commit was checked. Real repositories; the e-mail is caught before it is sent.

const problem = async (p, hash) => Finding.findOne({ ...p.wrong, snapshotHash: hash }).lean();
const decide = async (p, hash, body) => {
  const answer = await p.api("PUT", `/findings/${(await problem(p, hash))._id}/decision`, body);
  assert.equal(answer.status, 200, answer.text);
};
const DISMISS = { decision: "dismiss", note: "generated code" };
const bad = p => { p.write("src/orders/order.ts", BAD); return p.commit("feat(orders): read the database", CHANGE); };
const good = p => { p.write("src/orders/order.ts", GOOD); return p.commit("fix(orders): no database", CHANGE); };
const readme = (p, n) => { p.write("README.md", `${n}\n`); return p.commit(`docs(readme): ${n}`); };
/** `git pull` in the clone of a developer who had a commit of their own, then a push: the default branch moves to a merge whose first parent is the developer's commit. */
const pulled = (p, trailers = CHANGE) => {
  p.git("checkout", "-q", "local");
  p.git("merge", "-q", "--no-ff", "-m", "chore(orders): merge main into local", "-m", trailers, "main");
  p.git("branch", "-f", "main", "local"); p.git("checkout", "-q", "main");
  return p.git("rev-parse", "--short=7", "HEAD");
};
const localWork = p => { p.git("checkout", "-q", "-b", "local"); p.write("notes.md", "mine\n"); p.commit("docs(notes): local work"); p.git("checkout", "-q", "main"); };

for (const decision of ["dismiss", "accept"]) {
  test(`${decision} on the default branch holds when a pull turns the merge the other way round`, async t => {
    if (!need(t)) return;
    const p = await lab();
    localWork(p);
    const first = bad(p);
    await p.mine();
    await decide(p, first, { decision, note: "known" });
    await p.api("POST", "/seen");
    await p.told();
    const merge = pulled(p);
    await p.mine();
    assert.deepEqual(await p.told(), { mail: [], bell: [1], badge: 0 });
    const at = await problem(p, merge);
    assert.deepEqual([at.decision?.kind, at.decision?.inheritedFrom], [decision, first]);
    await p.check(true);
    readme(p, 1);
    await p.mine();
    assert.deepEqual([(await p.told()).mail, await Finding.countDocuments({ ...p.wrong, "decision.kind": decision })], [[], 3], "nor after a forced check and the next commit");
  });
}

test("a problem told about, or given to somebody, is not told again after such a merge; the fix ends it on both sides", async t => {
  if (!need(t)) return;
  const p = await lab();
  localWork(p); bad(p);
  await p.mine();
  assert.deepEqual(await p.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 });
  await p.api("POST", "/seen");
  pulled(p);
  await p.mine();
  assert.deepEqual(await p.told(), { mail: [], bell: [1], badge: 0 });

  const q = await lab();
  localWork(q);
  const first = bad(q);
  await q.mine(); await q.told();
  await decide(q, first, { decision: "fix", note: "use the port", assigneeId: dev.id });
  const merge = pulled(q);
  await q.mine();
  assert.deepEqual([(await q.told()).mail, (await problem(q, merge)).decision?.assigneeId], [[], dev.id]);
  const fix = good(q);
  await q.mine();
  assert.deepEqual((await Finding.find(q.wrong).lean()).map(f => f.resolvedByHash), [fix, fix]);
});

test("a decision made on a branch comes in with the merge; made after the merge was checked, it reaches it too", async t => {
  if (!need(t)) return;
  const p = await lab();
  const [first] = p.branch("feature/a", 1, { merge: false });
  await p.mine();
  await decide(p, first, DISMISS);
  const merge = p.merge("feature/a", false);
  await p.mine();
  assert.deepEqual([await p.told(), (await problem(p, merge)).decision?.inheritedFrom], [SILENT, first]);

  const q = await lab();
  const [asked] = q.branch("feature/b", 1, { merge: false });
  const late = q.merge("feature/b", false);
  await q.mine();
  assert.deepEqual(await q.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 }, "nobody had decided: told once");
  await decide(q, asked, DISMISS);
  assert.equal((await problem(q, late)).decision?.kind, "dismiss");
  await decide(q, asked, { decision: "reopen" });
  assert.equal((await problem(q, late)).decision, null, "and goes with it");
  await q.check(true);
  assert.deepEqual([(await problem(q, late)).decision, (await q.told()).mail], [null, []]);
});

test("a branch that never had the decision does not lose the default branch's, and an open question of the default branch is not closed by reopening it there", async t => {
  if (!need(t)) return;
  const p = await lab();
  const first = bad(p);
  await p.mine();
  await decide(p, first, DISMISS);
  p.git("checkout", "-q", "-b", "feature/a"); p.write("notes.md", "a\n"); const side = p.commit("docs(notes): a"); p.git("checkout", "-q", "main");
  const next = readme(p, 1);
  await p.mine(); await p.told();
  await decide(p, next, { decision: "reopen" });
  assert.equal((await problem(p, side)).decision?.kind, "dismiss");
  const merge = p.merge("feature/a", false);
  await p.mine();
  assert.equal((await problem(p, merge)).decision, null, "the branch only has the answer from before it was opened again");
});

test("a merge that brings back what the default branch had fixed is a new question, whichever way it was made", async t => {
  if (!need(t)) return;
  for (const turned of [false, true]) {
    const p = await lab();
    const first = bad(p);
    await p.mine();
    await decide(p, first, DISMISS);
    p.git("checkout", "-q", "-b", "local"); p.write("notes.md", "a\n"); p.commit("docs(notes): a"); p.git("checkout", "-q", "main");
    const fix = good(p);
    await p.mine(); await p.told(); await p.api("POST", "/seen");
    p.git("checkout", "-q", turned ? "local" : "main");
    p.git("merge", "-q", "--no-ff", "--no-commit", turned ? "main" : "local");
    p.write("src/orders/order.ts", BAD);
    const merge = p.commit("chore(orders): merge", turned ? NONE : CHANGE);
    if (turned) { p.git("branch", "-f", "main", "local"); p.git("checkout", "-q", "main"); }
    await p.mine();
    const back = await problem(p, merge);
    assert.deepEqual([back.decision, back.recurredAfter], [null, fix], `turned ${turned}`);
    assert.deepEqual(await p.told(), { mail: ["pm", "pm2"], bell: [1, 1], badge: 1 });
    await p.check(true);
    assert.deepEqual([(await problem(p, merge)).decision, (await p.told()).mail], [null, []]);
  }
});

test("an octopus merge takes the decision from the branch that has it", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.git("checkout", "-q", "-b", "a"); p.write("a.md", "a\n"); p.commit("docs(a): a");
  p.git("checkout", "-q", "main"); p.git("checkout", "-q", "-b", "b"); const first = bad(p);
  p.git("checkout", "-q", "main");
  await p.mine();
  await decide(p, first, DISMISS);
  p.git("merge", "-q", "--no-ff", "-m", "chore(orders): merge all", "-m", CHANGE, "a", "b");
  await p.mine();
  assert.deepEqual([await p.told(), (await problem(p, p.git("rev-parse", "--short=7", "HEAD"))).decision?.kind], [SILENT, "dismiss"]);
});

test("an amend or a rebase of a decided commit asks nothing again; a different commit in its place does", async t => {
  if (!need(t)) return;
  const p = await lab();
  readme(p, 1);
  const first = bad(p);
  await p.mine(); await p.told();
  await decide(p, first, DISMISS);
  p.write("README.md", "2\n"); p.git("add", "-A");
  p.git("commit", "-q", "--amend", "--no-edit");
  await p.mine();
  const amended = p.git("rev-parse", "--short=7", "HEAD");
  assert.notEqual(amended, first);
  assert.deepEqual([(await p.told()).mail, (await problem(p, amended)).decision?.kind], [[], "dismiss"]);
  await p.check(true);
  assert.equal((await problem(p, amended)).decision?.kind, "dismiss");
  p.git("reset", "-q", "--hard", "HEAD~1");
  p.write("src/orders/cart.ts", BAD); p.commit("feat(orders): a cart", CHANGE);
  await p.mine();
  assert.deepEqual((await p.told()).mail, ["pm", "pm2"]);
});

test("the fix has an author's date before the baseline, as a cherry-pick keeps it: it is checked, and nobody is told of a problem that is gone", async t => {
  if (!need(t)) return;
  const p = await lab();
  bad(p);
  p.authoredAt("2026-10-20T08:00:00Z");
  const fix = good(p);
  p.authoredAt(null);
  await p.mine();
  assert.deepEqual([(await p.api("GET", "")).body.data.head.snapshotHash, await p.told(), await p.open()], [fix, SILENT, 0]);

  const q = await lab();
  q.authoredAt("2026-10-20T08:00:00Z");
  const old = bad(q);
  q.authoredAt(null);
  await q.mine();
  assert.deepEqual(await q.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 });
  assert.ok(await problem(q, old), "a problem that comes in this way is found");
});

test("an upgrade checks the commits passed over by their date, and says nothing about their messages", async t => {
  if (!need(t)) return;
  const p = await lab();
  p.authoredAt("2026-10-20T08:00:00Z"); p.write("notes.md", "1\n"); const early = p.commit("a note without a form"); p.authoredAt(null);
  readme(p, 1);
  await p.mine();
  const at = String((await SnapshotModel.findOne({ projectId: p.id, hash: early }).lean())._id);
  await Finding.deleteMany({ projectId: p.id, snapshotId: at }); await ConformanceCheckModel.deleteOne({ projectId: p.id, snapshotId: at }); // as the version before left it
  mails.length = 0;
  await p.check();
  assert.ok(await Finding.findOne({ projectId: p.id, snapshotId: at, type: "convention" }).lean());
  assert.deepEqual([notified(await p.api("POST", "/notify")), mails.length], [NOTHING, 0]);
});

test("only an older range was mined: the newest commit is known and not checked, so nothing is told until it is", async t => {
  if (!need(t)) return;
  const p = await lab();
  bad(p); const last = readme(p, 1), fix = good(p);
  await p.range({ mode: "range", until: new Date(p.git("show", "-s", "--format=%cI", last)), force: false });
  assert.equal(await p.open() > 0, true, "the range has the problem");
  assert.deepEqual(await p.told(), SILENT);
  assert.equal((await p.api("GET", "")).body.data.waiting, "newest-commit");
  assert.deepEqual(notified(await p.api("POST", "/notify")), [200, { ...NOTHING[1], waiting: "newest-commit" }]);
  await p.mine();
  const overview = (await p.api("GET", "")).body.data;
  assert.deepEqual([overview.head.snapshotHash, overview.waiting, await p.told()], [fix, null, SILENT]);
});

test("a problem told before stays on the badge while a newer commit waits for its check", async t => {
  if (!need(t)) return;
  const p = await lab();
  bad(p);
  await p.mine();
  assert.deepEqual(await p.told(), { mail: ["pm", "pm2"], bell: [1], badge: 1 });
  await ProjectModel.updateOne({ _id: p.id }, { $set: { "timeline.head": "f".repeat(40) } });
  assert.equal((await p.told()).badge, 1);
});

test("the rule is turned off and the diagram confirmed at the commit that has the problem: it is not sent, nor counted", async t => {
  if (!need(t)) return;
  const p = await lab();
  refuse(() => true);
  bad(p);
  await p.mine();
  refuse(() => false);
  await p.rule(false);
  assert.equal((await p.api("GET", "")).body.data.waiting, "diagram");
  assert.deepEqual(notified(await p.api("POST", "/notify")), [200, { ...NOTHING[1], waiting: "diagram" }], "the check is of the diagram before");
  assert.equal((await h.call(tokens.pm, "POST", `/projects/${p.id}/diagram/confirm`)).status, 200);
  await p.check();
  assert.deepEqual([notified(await p.api("POST", "/notify")), (await p.told()).badge, (await p.api("GET", "")).body.data.waiting], [NOTHING, 0, null]);
  // What was found there stays in the history as it was. The page tells it is of the rules before by these two together.
  const seen = (await p.api("GET", "")).body.data, at = seen.checks.find(c => c.snapshotId === seen.head.snapshotId);
  assert.deepEqual([at.stale, seen.waiting, (await p.api("GET", `/findings?snapshotId=${seen.head.snapshotId}&status=open`)).body.data.findings.length > 0], [true, null, true]);
});

test("sent by hand while a check is on its way to a clean commit: nobody is told", async t => {
  if (!need(t)) return;
  const p = await lab();
  bad(p); for (let i = 0; i < 6; i++) readme(p, i); good(p);
  await p.mine();
  await Finding.deleteMany({ projectId: p.id }); await ConformanceCheckModel.deleteMany({ projectId: p.id });
  mails.length = 0;
  const check = p.check();
  let waited = 0;
  for (let i = 0; i < 40; i++) { const r = (await p.api("POST", "/notify")).body.data; assert.equal(r.sent, 0); if (r.waiting) waited++; }
  await check;
  assert.ok(waited > 0, "the check was met on its way");
  assert.deepEqual((await p.told()).mail, []);
});

test("checks and sends at once: one e-mail for each person, one count, whatever the clock says", async t => {
  if (!need(t)) return;
  const p = await lab();
  const RealDate = Date;
  for (let round = 0; round < 8; round++) {
    await p.told();
    const bells = (await p.told()).bell.length;
    refuse(() => true); // the e-mail of the automatic check fails, so all of them have something to send
    bad(p);
    await p.mine();
    refuse(() => false);
    mails.length = 0;
    const now = RealDate.now();
    globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } };
    try { await Promise.all([...Array.from({ length: 6 }, () => p.api("POST", "/notify")), p.check(true), p.check(true)]); } finally { globalThis.Date = RealDate; }
    const told = await p.told();
    assert.deepEqual([told.mail, told.bell.length - bells], [["pm", "pm2"], 1], `round ${round}`);
    good(p);
    await p.mine();
  }
});

test("a decision made while a check runs is kept", async t => {
  if (!need(t)) return;
  const p = await lab();
  const first = bad(p);
  await p.mine();
  for (let i = 0; i < 6; i++) readme(p, i);
  const mining = p.mine();
  await decide(p, first, DISMISS);
  await mining;
  assert.equal(await Finding.countDocuments({ ...p.wrong, "decision.kind": "dismiss" }), 7);
});

test("the fix was asked for on a branch that was squashed and deleted: the request ends when the default branch is without it, and comes back with the branch", async t => {
  if (!need(t)) return;
  const mine = async p => (await p.api("GET", "/findings?type=forbidden-dependency&status=open", undefined, tokens.dev)).body.data.findings.filter(f => f.assigneeId === dev.id).length;
  const p = await lab();
  const [first] = p.branch("feature/a", 1, { merge: false });
  await p.mine();
  await decide(p, first, { decision: "fix", note: "use the port", assigneeId: dev.id });
  p.write("src/orders/new.ts", GOOD); const squash = p.commit("feat(orders): squashed");
  await p.mine();
  assert.equal(await mine(p), 1, "the branch is still there, and still has it");
  const tip = p.git("rev-parse", "feature/a");
  p.git("branch", "-q", "-D", "feature/a");
  await p.mine();
  assert.equal(await mine(p), 0);
  const [ended] = (await p.api("GET", "/findings?type=forbidden-dependency&status=resolved")).body.data.findings;
  assert.deepEqual([ended.resolvedByHash, ended.resolvedBranchGone, ended.resolvedAtMerge], [squash, true, false]);
  p.git("branch", "feature/a", tip);
  await p.mine();
  assert.equal(await mine(p), 1);

  const q = await lab();
  const [asked] = q.branch("feature/b", 1, { merge: false });
  await q.mine();
  await decide(q, asked, { decision: "fix", note: "use the port", assigneeId: dev.id });
  q.write("src/orders/cart.ts", BAD); q.commit("feat(orders): squashed with the problem", CHANGE);
  q.git("branch", "-q", "-D", "feature/b");
  await q.mine();
  assert.equal(await mine(q), 1, "the default branch has it: the request stands");
  assert.deepEqual((await q.told()).mail, ["pm", "pm2"], "Git does not say it is the same work, so it is told");
});
