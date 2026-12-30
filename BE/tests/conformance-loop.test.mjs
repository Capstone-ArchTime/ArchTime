import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { CheckConformanceUseCase, DecideFindingUseCase } from "../src/application/use-cases/conformance/ConformanceUseCases.ts";
import { FindingPresenter, githubRepository } from "../src/application/use-cases/conformance/FindingView.ts";
import { Lineage, removalExplained } from "../src/domain/architecture/findingLineage.ts";
import { resolutionStatusOf } from "../src/domain/entities/ConformanceFinding.ts";
import { MongoConformanceRepository, mongoConformanceSnapshots } from "../src/infrastructure/repositories/MongoConformanceRepository.ts";
import { CommitChangeModel } from "../src/infrastructure/database/models/CommitChangeModel.ts";
import { ConformanceFindingModel } from "../src/infrastructure/database/models/ConformanceModels.ts";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.ts";

// The conformance loop (UC-41): a problem stays the same problem in the commits built on it, is resolved only by a commit
// whose own changes explain it, on the same line of history, and is news again when it comes back. On a real MongoDB,
// with the histories written as mining stores them; the same loop with a real repository: conformance-loop-git.test.mjs.

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
let unavailable = null;
before(async () => {
  try { await mongoose.connect(uri, { dbName: `archtime_test_loop_${randomUUID().slice(0, 8)}`, serverSelectionTimeoutMS: 1500 }); }
  catch (error) { unavailable = `MongoDB is not usable: ${error.message}`; }
});
after(async () => { if (!unavailable) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const ORDER = "src/orders/order.ts", CART = "src/orders/cart.ts", DB = "src/db/client.ts", README = "README.md";
const BAD = [[ORDER, DB]];
const full = c => c.repeat(40);
const day = n => new Date(Date.UTC(2026, 10, n));
const workspace = {
  diagram: {
    components: [{ id: "orders", name: "Orders", pathPrefixes: ["src/orders"] }, { id: "db", name: "Database", pathPrefixes: ["src/db"] }],
    dependencies: [], confirmedAt: day(1), baselineCommit: null,
  },
  rules: [{ id: "r1", name: "Orders never reach the database", source: "orders", target: "db", constraint: "forbidden", severity: "error", enabled: true }],
  decisions: [],
};

/** A project of its own, with short ways to write history and to look at what the checks made of it. */
function project() {
  const projectId = new mongoose.Types.ObjectId().toString();
  const store = new MongoConformanceRepository();
  const snapshots = { ...mongoConformanceSnapshots, commit: undefined }; // no convention findings here
  const check = new CheckConformanceUseCase({ findByProjectId: async () => workspace }, snapshots, store);
  const told = [];
  const decide = new DecideFindingUseCase(store, snapshots, () => new Date(), {
    people: async () => [{ userId: "dev", name: "Dev" }, { userId: "pm", name: "Pam" }], fixRequested: async e => { told.push([e.assigneeId, e.note]); },
  });
  const at = async c => (await store.findings(projectId, { limit: 500 })).find(f => f.snapshotHash === c.repeat(7) && !f.outdated);
  let n = 1;
  return {
    projectId, store, check, told, at,
    /** Commit `c` on `parents[0]`, changing `files`, with these imports; `line` false: on a feature branch. */
    async commit(c, parents, files, imports, { line = true, branch = line ? "main" : "feature", mined = true, ...more } = {}) {
      n++;
      await CommitChangeModel.create({ projectId, hash: full(c), parents: parents.map(full), date: day(n), files });
      if (!mined) return;
      await SnapshotModel.create({
        projectId, hash: c.repeat(7), fullHash: full(c), title: c, author: "dev", date: day(n), baseHash: parents[0] ? full(parents[0]) : "",
        baselineStatus: parents[0] ? "compared" : "none", timelineIndex: line ? n : null, branches: [branch],
        nodes: [ORDER, CART, DB, README].map(id => ({ id, name: id, type: "file" })), edges: imports.map(([source, target]) => ({ source, target, type: "import" })), ...more,
      });
    },
    run: options => check.execute(projectId, options),
    decide: async (c, decision, note = "because", assigneeId) => decide.execute({ projectId, findingId: (await at(c)).id, decision, note, assigneeId, userId: "pm" }),
    /** Where the problem stands in each commit that has it: { a: "open", ... }. */
    async states() {
      const rows = (await store.findings(projectId, { limit: 500 })).filter(f => !f.outdated);
      return Object.fromEntries(rows.map(f => [f.snapshotHash[0], resolutionStatusOf(f) + (f.resolvedByHash ? `:${f.resolvedByHash[0]}` : "")]).sort());
    },
  };
}
const need = t => { if (unavailable) t.skip(unavailable); return !unavailable; };

test("a requested fix stays open until the commit that makes it; the history keeps every step; a return is a new, open problem", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  assert.equal((await p.run()).newFindings, 1);
  await p.decide("a", "fix", "go through the port", "dev");
  assert.deepEqual(p.told, [["dev", "go through the port"]]);
  await p.commit("b", ["a"], [README], BAD);
  const unrelated = await p.run();
  assert.deepEqual([unrelated.newFindings, unrelated.resolved], [0, []], "the same problem again is not news");
  assert.deepEqual(await p.states(), { a: "fix_requested", b: "fix_requested" });
  assert.equal((await p.at("b")).decision.assigneeId, "dev", "the newest finding says who is on it");
  assert.equal((await p.store.findings(p.projectId, { status: "open" })).length, 2);

  await p.commit("c", ["b"], [ORDER], []);
  const fixed = await p.run();
  assert.deepEqual(fixed.resolved, [{ key: "forbidden-dependency|r1|orders|db", hash: "ccccccc", requested: true, assigneeId: "dev" }]);
  assert.deepEqual(await p.states(), { a: "resolved:c", b: "resolved:c" });
  assert.deepEqual((await p.at("a")).resolvedAt, day(4), "the date of the commit");
  assert.equal((await p.store.findings(p.projectId, { status: "open" })).length, 0);
  await assert.rejects(p.decide("b", "accept"), e => e.statusCode === 409 && /ccccccc already fixed/.test(e.message));

  await p.commit("d", ["c"], [ORDER], BAD);
  assert.equal((await p.run()).newFindings, 1, "it is back: people are told again");
  const back = await p.at("d");
  assert.deepEqual([back.decision, back.notifiedAt, back.recurredAfter], [null, null, "ccccccc"]);
  assert.deepEqual(await p.states(), { a: "resolved:c", b: "resolved:c", d: "open" });
  assert.deepEqual((await p.run()).checked, [], "nothing left to check");
  await p.run({ force: true });
  assert.deepEqual(await p.states(), { a: "resolved:c", b: "resolved:c", d: "open" }, "checking again changes nothing");
});

test("a commit that did not touch the files behind a problem never resolves it: an incomplete scan leaves the fix open, and the real fix closes it", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.run();
  await p.decide("a", "fix");
  await p.commit("b", ["a"], [README], []); // the scan read no import, but nobody changed one
  assert.deepEqual((await p.run()).resolved, []);
  assert.deepEqual(await p.states(), { a: "fix_requested" });
  await p.commit("c", ["b"], [README], BAD); // the next scan sees it again
  assert.equal((await p.run()).newFindings, 0, "it had never gone: not a return");
  assert.deepEqual(await p.states(), { a: "fix_requested", c: "fix_requested" });
  await p.commit("d", ["c"], [README], []);
  await p.commit("e", ["d"], [ORDER], []);
  assert.deepEqual((await p.run()).resolved.map(r => r.hash), ["eeeeeee"]);
  assert.deepEqual(await p.states(), { a: "resolved:e", c: "resolved:e" });
});

test("changes that are not known, and another extractor version, prove nothing", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.commit("b", ["a"], [ORDER], [], { baselineStatus: "incompatible", baseHash: "", incompatibleBase: full("a") });
  assert.deepEqual((await p.run()).resolved, []);
  const q = project();
  await q.commit("a", [], [ORDER, DB], BAD);
  await q.commit("b", ["a"], [ORDER], []);
  await CommitChangeModel.deleteOne({ projectId: q.projectId, hash: full("b") });
  assert.deepEqual((await q.run()).resolved, []);
  assert.deepEqual([await p.states(), await q.states()], [{ a: "open" }, { a: "open" }]);
});

test("a fix on a feature branch waits for the merge; only then is the default branch's problem resolved", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.run();
  await p.decide("a", "fix");
  await p.commit("f", ["a"], [ORDER], [], { line: false });
  await p.commit("b", ["a"], [README], BAD);
  assert.deepEqual((await p.run()).resolved, []);
  assert.deepEqual(await p.states(), { a: "fix_requested", b: "fix_requested" });
  await p.commit("c", ["b", "f"], [], []); // the merge lists no file: its changes are the branch's
  assert.deepEqual((await p.run()).resolved.map(r => r.hash), ["ccccccc"]);
  assert.deepEqual(await p.states(), { a: "resolved:c", b: "resolved:c" });
});

test("a fast-forward merge moves the fixing commit onto the default branch: the next check resolves the problem", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.commit("f", ["a"], [ORDER], [], { line: false });
  await p.run();
  assert.deepEqual(await p.states(), { a: "open" });
  await SnapshotModel.updateOne({ projectId: p.projectId, hash: "fffffff" }, { $set: { timelineIndex: 9 } });
  assert.deepEqual((await p.run()).resolved.map(r => r.hash), ["fffffff"]);
});

test("an accepted problem is asked about again after a commit without it, and on a branch that never had the decision", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], []);
  await p.commit("b", ["a"], [ORDER], BAD);
  await p.run();
  await p.decide("b", "accept", "until the event bus lands");
  await p.commit("c", ["b"], [README], BAD);
  await p.commit("x", ["a"], [ORDER], BAD, { line: false }); // left the default branch before the problem was there
  assert.equal((await p.run()).newFindings, 0, "only a branch has the open one: kept, not announced");
  assert.deepEqual(await p.states(), { b: "accepted", c: "accepted", x: "open" });
  await p.commit("d", ["c"], [ORDER], []);
  await p.commit("e", ["d"], [ORDER], BAD);
  assert.equal((await p.run()).newFindings, 1);
  assert.deepEqual(await p.states(), { b: "accepted:d", c: "accepted:d", x: "open", e: "open" });
  assert.equal((await p.at("e")).recurredAfter, "ddddddd");
});

test("reopening takes the decision back from the commits that had inherited it, and a later check does not bring it back", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.commit("b", ["a"], [README], BAD);
  await p.commit("c", ["b"], [README], BAD);
  await p.run();
  await p.decide("a", "accept");
  assert.deepEqual(await p.states(), { a: "accepted", b: "accepted", c: "accepted" });
  await p.decide("b", "reopen");
  assert.deepEqual(await p.states(), { a: "accepted", b: "open", c: "open" });
  await p.run({ force: true });
  assert.deepEqual(await p.states(), { a: "accepted", b: "open", c: "open" });
  await p.decide("b", "fix");
  assert.deepEqual(await p.states(), { a: "accepted", b: "fix_requested", c: "fix_requested" });
});

test("reopening a resolved problem: that commit is no longer taken for the fix, a later one that touches the files is", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.commit("b", ["a"], [ORDER], []);
  await p.commit("c", ["b"], [README], []);
  await p.run();
  assert.deepEqual(await p.states(), { a: "resolved:b" });
  await p.decide("a", "reopen");
  await p.run();
  await p.run({ force: true });
  assert.deepEqual(await p.states(), { a: "open" });
  await p.commit("d", ["c"], [ORDER], []);
  await p.run();
  assert.deepEqual(await p.states(), { a: "resolved:d" });
});

test("a commit mined late, in between, is found to be the real fix; what came back after it no longer inherits", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.commit("b", ["a"], [ORDER], [], { mined: false });
  await p.commit("c", ["b"], [README], [], { baseHash: full("a") });
  await p.commit("d", ["c"], [ORDER], [], { mined: false });
  await p.run();
  assert.deepEqual(await p.states(), { a: "resolved:c" }, "the range a..c has the change");
  // Mining b gives c a nearer base, as MiningService.rebaseline does.
  await SnapshotModel.create({ projectId: p.projectId, hash: "bbbbbbb", fullHash: full("b"), title: "b", author: "dev", date: day(3), baseHash: full("a"), timelineIndex: 3, branches: ["main"], nodes: [{ id: ORDER }, { id: DB }], edges: [] });
  await SnapshotModel.updateOne({ projectId: p.projectId, hash: "ccccccc" }, { $set: { baseHash: full("b") } });
  await p.run();
  assert.deepEqual(await p.states(), { a: "resolved:b" });

  const q = project();
  await q.commit("a", [], [ORDER, DB], BAD);
  await q.commit("b", ["a"], [ORDER], [], { mined: false });
  await q.commit("c", ["b"], [ORDER], BAD, { baseHash: full("a") });
  await q.run();
  await q.decide("a", "accept");
  assert.deepEqual(await q.states(), { a: "accepted", c: "accepted" });
  await SnapshotModel.create({ projectId: q.projectId, hash: "bbbbbbb", fullHash: full("b"), title: "b", author: "dev", date: day(3), baseHash: full("a"), timelineIndex: 3, branches: ["main"], nodes: [{ id: ORDER }, { id: DB }], edges: [] });
  await SnapshotModel.updateOne({ projectId: q.projectId, hash: "ccccccc" }, { $set: { baseHash: full("b") } });
  assert.equal((await q.run()).newFindings, 1);
  assert.deepEqual(await q.states(), { a: "accepted:b", c: "open" });
});

test("a branch left before the fix brings the problem back when it is merged: news on the default branch, with nobody's old decision", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.run();
  await p.decide("a", "fix", "go through the port", "dev");
  await p.commit("b", ["a"], [ORDER], []);
  await p.commit("e", ["a"], [ORDER], BAD, { line: false });
  const forked = await p.run();
  assert.deepEqual([forked.newFindings, forked.resolved.map(r => r.hash)], [0, ["bbbbbbb"]]);
  assert.deepEqual(await p.states(), { a: "resolved:b", e: "fix_requested" }, "the branch still has it, and still has to fix it");

  await p.commit("d", ["b", "e"], [ORDER], BAD);
  assert.equal((await p.run()).newFindings, 1, "the managers are told");
  const back = await p.at("d");
  assert.deepEqual([back.decision, back.recurredAfter], [null, "bbbbbbb"]);
  // Fixed again after the merge: the default branch is clean, the merged branch has nothing left to fix either.
  await p.commit("f", ["d"], [ORDER], []);
  await p.run();
  assert.deepEqual(await p.states(), { a: "resolved:b", d: "resolved:f", e: "resolved:f" });
});

test("a force push that drops the fixing commit opens the problem again", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.commit("b", ["a"], [ORDER], []);
  await p.run();
  assert.deepEqual(await p.states(), { a: "resolved:b" });
  await SnapshotModel.updateOne({ projectId: p.projectId, hash: "bbbbbbb" }, { $set: { missingSince: new Date() } });
  await p.run();
  assert.deepEqual(await p.states(), { a: "open" });
});

test("a rule turned off outdates a requested fix instead of resolving it", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.commit("b", ["a"], [ORDER], []);
  await p.run();
  const rule = workspace.rules[0], arrows = workspace.diagram.dependencies;
  await p.decide("a", "reopen");
  await p.decide("a", "fix");
  try {
    workspace.rules = [];
    workspace.diagram.dependencies = [{ source: "orders", target: "db" }];
    assert.deepEqual((await p.run()).resolved, []);
    const [f] = await ConformanceFindingModel.find({ projectId: p.projectId }).lean();
    assert.deepEqual([f.outdated, f.resolvedByHash], [true, null]);
    assert.equal((await p.store.findings(p.projectId, { status: "open" })).length, 0);
  } finally { workspace.rules = [rule]; workspace.diagram.dependencies = arrows; }
});

test("the assignee must be an active person of the project, goes with fix only, and is told once per request", async t => {
  if (!need(t)) return;
  const p = project();
  await p.commit("a", [], [ORDER, DB], BAD);
  await p.run();
  await assert.rejects(p.decide("a", "fix", "", "stranger"), e => e.statusCode === 400 && /active person/.test(e.message));
  await assert.rejects(p.decide("a", "accept", "ok", "dev"), e => e.statusCode === 400);
  await assert.rejects(p.decide("a", "fix", "", { $ne: 1 }), e => e.statusCode === 400);
  assert.equal((await p.decide("a", "fix", "")).decision.assigneeId, undefined, "nobody is guessed");
  await p.decide("a", "fix", "n", "dev");
  await p.decide("a", "fix", "n", "dev");
  await p.decide("a", "fix", "n", "pm");
  assert.deepEqual(p.told, [["dev", "n"]], "not again for the same request, and not to the one who asks");
});

// ── Pure parts ───────────────────────────────────────────────────────────────

test("removalExplained: every import needs a changed end; a missing dependency needs a changed file among the new imports", () => {
  const f = { type: "forbidden-dependency", imports: [{ from: ORDER, to: DB }, { from: CART, to: DB }], importCount: 2, files: [CART, ORDER] };
  assert.equal(removalExplained(f, new Set([ORDER])), false, "the cart's import is unexplained");
  assert.equal(removalExplained(f, new Set([ORDER, CART])), true);
  assert.equal(removalExplained(f, new Set([DB])), true, "the target was moved or deleted");
  assert.equal(removalExplained(f, null), false);
  assert.equal(removalExplained({ ...f, imports: [f.imports[0]], importCount: 300 }, new Set([ORDER])), false, "imports beyond the stored ones count");
  const missing = { type: "missing-required-dependency", imports: [], importCount: 0, files: [] };
  assert.equal(removalExplained(missing, new Set([README]), [{ from: ORDER, to: DB }]), false);
  assert.equal(removalExplained(missing, new Set([ORDER]), [{ from: ORDER, to: DB }]), true);
});

test("the history is walked base first whatever the author dates say, and a cycle does not hang it", () => {
  const step = (id, base) => ({ id, hash: id, fullHash: id, date: day(1), base, comparable: true, onDefault: true, branches: [] });
  assert.deepEqual(new Lineage([step("c", "b"), step("a", null), step("b", "a")]).ordered([{ id: "c" }, { id: "a" }, { id: "b" }]).map(s => s.id), ["a", "b", "c"]);
  const loop = new Lineage([step("a", "b"), step("b", "a")]);
  assert.equal([...loop.ancestors(loop.step("a"))].length, 1);
  assert.equal(loop.descendants(loop.step("a")).length, 1);
});

test("links lead to GitHub only, and a visitor of a public workspace is not told who was asked", async () => {
  assert.equal(githubRepository("https://github.com/acme/shop.git"), "https://github.com/acme/shop");
  for (const bad of ["https://token@evil.test/acme/shop", "http://github.com/acme/shop", "https://github.com.evil.test/a/b", "https://github.com/a/b/c", "javascript:alert(1)", "https://github.com/a/..", "", null]) assert.equal(githubRepository(bad), null, String(bad));
  assert.equal(githubRepository("https://user:secret@github.com/acme/shop"), "https://github.com/acme/shop", "no credentials in a link");
  const finding = { snapshotHash: "aaaaaaa", resolvedByHash: "bbbbbbb", decision: { kind: "fix", note: "", by: "pm", at: day(1), assigneeId: "dev" } };
  const presenter = new FindingPresenter(async () => new Map([["dev", "Dev"]]));
  const [member] = await presenter.present([finding], { repoUrl: "https://github.com/acme/shop", people: true });
  assert.deepEqual([member.resolutionStatus, member.assigneeId, member.assigneeName, member.commitUrl, member.resolvedByUrl],
    ["resolved", "dev", "Dev", "https://github.com/acme/shop/commit/aaaaaaa", "https://github.com/acme/shop/commit/bbbbbbb"]);
  const [visitor] = await presenter.present([finding], { repoUrl: null, people: false });
  assert.deepEqual([visitor.assigneeId, visitor.assigneeName, visitor.decision.assigneeId, visitor.commitUrl], [null, null, undefined, null]);
});
