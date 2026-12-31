import "./setup-env.mjs";
// What the AI answers is a proposal: the stored components, whoever made or confirmed them, change only when a person who saw
// the difference applies it, to the snapshot and the components they saw. Real MongoDB, a stand-in for the model.
import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { ArchitectureService } from "../src/infrastructure/services/ArchitectureService.ts";
import { ArchitectureMappingModel } from "../src/infrastructure/database/models/ArchitectureMappingModel.ts";
import { ArchitectureRefinementModel } from "../src/infrastructure/database/models/ArchitectureRefinementModel.ts";
import { ArchitectureVersionModel } from "../src/infrastructure/database/models/ArchitectureReviewModels.ts";
import { LlmRunModel } from "../src/infrastructure/database/models/LlmRunModel.ts";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.ts";
import { setLlmRuntime } from "../src/infrastructure/llm/runtime.ts";
import { LlmError } from "../src/domain/architecture/llm/types.ts";
import { MongoProjectRepository } from "../src/infrastructure/repositories/MongoProjectRepository.ts";

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
let connected = false, projectId, snapshotId;
before(async () => { try { await mongoose.connect(uri, { dbName: `archtime_test_proposal_${randomUUID().slice(0, 8)}`, serverSelectionTimeoutMS: 1500 }); connected = true; } catch { connected = false; } });
after(async () => { setLlmRuntime(null); if (connected) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const AREAS = 9, PER_AREA = 4, USER = String(new mongoose.Types.ObjectId());
const files = [], edges = [];
for (let a = 0; a < AREAS; a++) {
  const names = Array.from({ length: PER_AREA }, (_, i) => `src/area${a}/file${i}.ts`);
  files.push(...names);
  for (let i = 1; i < PER_AREA; i++) edges.push({ source: names[i], target: `src/area${a}/file0`, type: "imports" });
}
const nodes = files.map(id => ({ id, name: id, type: "module" }));
/** The model names each area; with `move` it also takes one file to an area that nothing links it to. */
const byName = move => () => JSON.stringify({ components: Array.from({ length: AREAS }, (_, a) => ({
  name: `Area ${"ABCDEFGHI"[a]}`, role: "service", description: "It does one thing.",
  files: [...files].sort().flatMap((f, i) => ((move && f === "src/area1/file3.ts" ? "src/area0/" : f).startsWith(`src/area${a}/`) ? [i] : [])),
})) });
const use = answer => setLlmRuntime({ client: { info: { provider: "test", model: "m", host: "gpu.local", external: false }, complete: async () => answer() }, options: {}, capability: { enabled: true, provider: "test", model: "m", host: "gpu.local", external: false } });
const stored = async () => JSON.stringify(await ArchitectureMappingModel.findOne({ projectId, snapshotId }).lean());
const refine = (hooks, context) => ArchitectureService.refine(projectId, snapshotId, hooks, {}, { userId: USER, ...context });
const conflict = reason => e => e.statusCode === 409 && e.reason === reason || assert.fail(`${reason} expected, got ${e.reason ?? e.stack}`);
const run = (name, fn) => test(name, async t => { if (!connected) return t.skip("MongoDB is not reachable"); await fn(t); });

beforeEach(async () => {
  if (!connected) return;
  const project = await ProjectModel.create({ userId: new mongoose.Types.ObjectId(USER), name: "p", repoUrl: "https://github.com/a/b", visibility: "public" });
  projectId = String(project._id);
  const snapshot = await SnapshotModel.create({ projectId, hash: randomUUID().slice(0, 7), title: "One", date: new Date("2026-01-01"), author: "A", nodes, edges });
  snapshotId = String(snapshot._id);
});

/** The components as a person or the AI left them, confirmed or not. */
async function given(generator, confirmed) {
  await ArchitectureService.generate(projectId, snapshotId);
  const mapping = await ArchitectureMappingModel.findOneAndUpdate({ projectId, snapshotId }, { $set: { generator, "components.0.name": "Named by hand" } }, { new: true }).lean();
  if (confirmed) await ArchitectureVersionModel.updateOne({ projectId, snapshotId }, { $set: { confirmedBy: USER, confirmedAt: new Date(), hash: "h", date: new Date("2026-01-01"), kind: "milestone" } }, { upsert: true });
  else await ArchitectureVersionModel.deleteMany({ projectId });
  return mapping;
}

run("no failed run touches the stored components or their confirmation, whoever made them", async () => {
  const outcomes = [
    ["rejected", () => "{}", {}], ["failed", () => { throw new LlmError("auth", "no"); }, {}],
    ["cancelled", byName(), { isCancelled: () => true }],
  ];
  for (const generator of ["cluster+llm", "manual"]) for (const confirmed of [false, true]) for (const [status, answer, hooks] of outcomes) {
    const at = `${generator} ${confirmed} ${status}`;
    await ArchitectureMappingModel.deleteMany({ projectId }); await given(generator, confirmed);
    const before = await stored(), confirmations = JSON.stringify(await ArchitectureVersionModel.find({ projectId }).lean());
    use(answer);
    const payload = await refine(hooks);
    assert.equal(await stored(), before, at);
    assert.equal(JSON.stringify(await ArchitectureVersionModel.find({ projectId }).lean()), confirmations, at);
    assert.deepEqual([payload.kept, payload.view.generator, payload.mapping.confirmed, payload.refinement.status], [true, generator, confirmed, status], at);
    assert.ok(payload.refinement.fallback.code, at);
  }
  assert.equal(await ArchitectureRefinementModel.countDocuments({ projectId }), 12, "each run is kept as its own record");
  assert.equal(await LlmRunModel.countDocuments({ projectId }), 12);
});

run("a snapshot without components gets the grouping by dependencies, and an accepted answer still waits", async () => {
  use(() => "{}");
  const failed = await refine();
  assert.deepEqual([failed.kept, failed.view.generator, failed.refinement.status], [false, "cluster-only", "rejected"]);
  await ArchitectureMappingModel.deleteMany({ projectId });
  use(byName());
  const made = await refine();
  assert.deepEqual([made.view.generator, made.refinement.status, made.mapping.receipt], ["cluster-only", "pending", null]);
  assert.equal((await ArchitectureService.get(projectId, snapshotId)).view.generator, "cluster-only");
});

run("a proposal shows what it changes, and is applied only with everything it takes away agreed to", async () => {
  await given("manual", true);
  const before = await stored();
  use(byName(true));
  const { refinement } = await refine(), detail = await ArchitectureService.refinement(projectId, refinement.id);
  assert.equal(await stored(), before);
  assert.deepEqual(detail.requires, ["replaces-manual", "replaces-confirmed", "unsupported-moves"]);
  assert.deepEqual(detail.audit.moves.map(m => [m.file, m.linksFrom, m.linksTo, m.support]), [["src/area1/file3.ts", 1, 0, "unsupported"]]);
  assert.deepEqual([detail.audit.files, detail.audit.moved, detail.audit.unsupported], [36, 1, 1]);
  assert.deepEqual([detail.comparison.current.generator, detail.comparison.current.confirmed, detail.comparison.components.length], ["manual", true, 9]);
  assert.ok(detail.comparison.renamed.some(r => r.from === "Named by hand"));
  for (const acknowledge of [undefined, [], ["replaces-manual"], ["replaces-manual", "unsupported-moves"], "replaces-manual"])
    await assert.rejects(ArchitectureService.applyRefinement(projectId, refinement.id, { snapshotId, acknowledge }, USER), e => { conflict("CONFIRMATION_REQUIRED")(e); assert.deepEqual(e.requires, detail.requires); return true; });
  assert.equal(await stored(), before);
  const applied = await ArchitectureService.applyRefinement(projectId, refinement.id, { snapshotId, acknowledge: detail.requires }, USER);
  assert.deepEqual([applied.view.generator, applied.refinement.status, applied.mapping.confirmed, applied.mapping.receipt.accepted], ["cluster+llm", "applied", false, true]);
  const closed = await ArchitectureService.refinement(projectId, refinement.id);
  assert.deepEqual([closed.decidedBy, closed.audit, closed.requires], [USER, null, []]);
  await assert.rejects(ArchitectureService.applyRefinement(projectId, refinement.id, { snapshotId, acknowledge: detail.requires }, USER), conflict("ALREADY_DECIDED"));
  await assert.rejects(ArchitectureService.discardRefinement(projectId, refinement.id, USER), conflict("ALREADY_DECIDED"));
});

run("it is not applied to another snapshot, to one mined again, or over components it was not compared with", async () => {
  const agree = ["replaces-manual", "replaces-ai", "replaces-confirmed", "unsupported-moves"];
  const apply = (id, at = snapshotId, project = projectId) => ArchitectureService.applyRefinement(project, id, { snapshotId: at, acknowledge: agree }, USER);
  use(byName());
  const { refinement } = await refine();
  const other = await SnapshotModel.create({ projectId, hash: "other", title: "Two", date: new Date("2026-02-01"), author: "A", nodes, edges });
  for (const at of [String(other._id), undefined]) await assert.rejects(ArchitectureService.applyRefinement(projectId, refinement.id, { snapshotId: at, acknowledge: agree }, USER), conflict("WRONG_SNAPSHOT"));
  const stranger = await ProjectModel.create({ userId: new mongoose.Types.ObjectId(), name: "q", repoUrl: "https://github.com/c/d", visibility: "public" });
  for (const act of [() => apply(refinement.id, snapshotId, String(stranger._id)), () => ArchitectureService.refinement(String(stranger._id), refinement.id), () => ArchitectureService.discardRefinement(String(stranger._id), refinement.id, USER)])
    await assert.rejects(act, e => e.statusCode === 404);

  await SnapshotModel.updateOne({ _id: snapshotId }, { $set: { edges: edges.slice(1) } });
  await assert.rejects(apply(refinement.id), conflict("SNAPSHOT_CHANGED"));
  assert.equal((await ArchitectureService.refinement(projectId, refinement.id)).blocked.code, "SNAPSHOT_CHANGED");
  await SnapshotModel.updateOne({ _id: snapshotId }, { $set: { edges } });

  await ArchitectureService.generate(projectId, snapshotId);
  const before = await stored();
  await assert.rejects(apply(refinement.id), conflict("GROUPING_CHANGED"));
  assert.equal((await ArchitectureService.refinement(projectId, refinement.id)).blocked.code, "GROUPING_CHANGED");
  assert.equal(await stored(), before);
});

run("of many who apply at once one succeeds, and a newer proposal takes the place of the one before", async () => {
  use(byName());
  const first = (await refine()).refinement, second = (await refine()).refinement;
  assert.equal((await ArchitectureService.refinement(projectId, first.id)).status, "superseded");
  const tries = await Promise.allSettled(Array.from({ length: 8 }, () => ArchitectureService.applyRefinement(projectId, second.id, { snapshotId, acknowledge: [] }, USER)));
  assert.equal(tries.filter(t => t.status === "fulfilled").length, 1);
  assert.ok(tries.every(t => t.status === "fulfilled" || ["GROUPING_CHANGED", "ALREADY_DECIDED"].includes(t.reason.reason)));
  const rows = await ArchitectureService.refinements(projectId, snapshotId);
  assert.deepEqual(rows.map(r => r.status), ["applied", "superseded"]);
  assert.ok(rows.every(r => r.accepted && r.createdBy === USER && r.attempts === 1 && r.issues === 0));
});

run("two people who decide at once, on applying or on discarding, never both succeed, and the map follows the one who did", async () => {
  const other = String(new mongoose.Types.ObjectId()), agree = ["replaces-manual", "unsupported-moves"];
  const apply = (id, who) => ArchitectureService.applyRefinement(projectId, id, { snapshotId, acknowledge: agree }, who);
  for (let i = 0; i < 24; i++) {
    await given("manual", false);
    const before = await stored();
    use(byName(true));
    const { id } = (await refine()).refinement, applies = i % 2 === 0;
    const later = async () => { await new Promise(done => setTimeout(done, i / 2)); return applies ? apply(id, other) : ArchitectureService.discardRefinement(projectId, id, other); };
    const tries = await Promise.allSettled([apply(id, USER), later()]), won = tries.findIndex(t => t.status === "fulfilled");
    assert.equal(tries.filter(t => t.status === "fulfilled").length, 1, `round ${i}`);
    const record = await ArchitectureRefinementModel.findById(id).lean(), used = applies || won === 0;
    assert.deepEqual([record.status, String(record.decidedBy), await stored() !== before], [used ? "applied" : "discarded", [USER, other][won], used], `round ${i}`);
  }
});

run("a proposal that finds the components changed while it is applied is given back, undecided", async t => {
  await given("manual", false);
  use(byName());
  const { id } = (await refine()).refinement, real = ArchitectureMappingModel.findOneAndUpdate;
  t.mock.method(ArchitectureMappingModel, "findOneAndUpdate", function (filter, ...rest) { return real.call(this, { ...filter, updatedAt: new Date(0) }, ...rest); }, { times: 1 });
  await assert.rejects(ArchitectureService.applyRefinement(projectId, id, { snapshotId, acknowledge: ["replaces-manual"] }, USER), conflict("GROUPING_CHANGED"));
  const record = await ArchitectureRefinementModel.findById(id).lean();
  assert.deepEqual([record.status, record.decidedBy ?? null, record.decidedAt ?? null], ["pending", null, null]);
});

run("discarding changes nothing, a script applies at once, and a benchmark leaves no proposal", async () => {
  await given("manual", true);
  const before = await stored();
  use(byName());
  const { refinement } = await refine(), after = await ArchitectureService.discardRefinement(projectId, refinement.id, USER);
  assert.deepEqual([after.refinement.status, after.view.generator, after.mapping.confirmed], ["discarded", "manual", true]);
  assert.equal(await stored(), before);
  await refine({}, { purpose: "benchmark" });
  assert.equal(await ArchitectureRefinementModel.countDocuments({ projectId }), 1); assert.equal(await stored(), before);
  const applied = await refine({}, { apply: true });
  assert.deepEqual([applied.view.generator, applied.refinement.status], ["cluster+llm", "applied"]);
});

run("the records go with the workspace", async () => {
  use(byName()); await refine();
  await new MongoProjectRepository().delete(projectId);
  assert.equal(await ArchitectureRefinementModel.countDocuments({ projectId }), 0);
});
