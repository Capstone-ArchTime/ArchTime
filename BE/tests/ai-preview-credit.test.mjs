import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import { planRefinement, refineMapping } from "../src/domain/architecture/llm/refine.ts";
import { fileDependencies, proposeMapping } from "../src/domain/architecture/buildView.ts";
import { LlmError } from "../src/domain/architecture/llm/types.ts";
import { AiProviderError } from "../src/shared/errors/AppError.ts";
import { errorHandler } from "../src/presentation/middlewares/errorHandler.ts";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.ts";
import { LlmModelModel } from "../src/infrastructure/database/models/LlmModelModel.ts";
import { LlmRunModel } from "../src/infrastructure/database/models/LlmRunModel.ts";
import { OrganizationMemberModel } from "../src/infrastructure/database/models/OrganizationMemberModel.ts";
import { OrganizationAiPolicyModel } from "../src/infrastructure/database/models/OrganizationAiPolicyModel.ts";
import { ArchitectureMappingModel } from "../src/infrastructure/database/models/ArchitectureMappingModel.ts";
import { MongoSystemSettingsRepository } from "../src/infrastructure/repositories/MongoSystemSettingsRepository.ts";
import { ArchitectureService } from "../src/infrastructure/services/ArchitectureService.ts";
import { AiCreditService } from "../src/infrastructure/services/AiCreditService.ts";
import { llmDependencies } from "../src/infrastructure/services/llmPorts.ts";
import { setLlmRuntime } from "../src/infrastructure/llm/runtime.ts";
import { UserLlmUseCases } from "../src/application/use-cases/llm/LlmUseCases.ts";

// What an AI run will do is told before it starts, by the rules of the run itself; when the AI gives nothing, the result
// says so and why; and nobody sees more of a plan than they may.

const AREAS = 9, PER_AREA = 4;
const graphOf = (perArea = PER_AREA) => {
  const nodes = [], edges = [];
  for (let a = 0; a < AREAS; a++) {
    const names = Array.from({ length: perArea }, (_, i) => `src/area${a}/file${i}.ts`);
    names.forEach(id => nodes.push({ id, name: id, type: "module" }));
    for (let i = 1; i < perArea; i++) edges.push({ source: names[i], target: `src/area${a}/file0`, type: "imports" });
  }
  return { nodes, edges };
};
const inputOf = graph => ({ ...fileDependencies(graph), initial: proposeMapping(graph, { minComponents: 8, maxComponents: 15 }, "cluster-louvain-2").components });
const client = answer => { const c = { sent: [], info: { provider: "test", model: "m", host: "gpu.local", external: false }, async complete(messages, options) { c.sent.push(messages); return answer(c.sent.length, options); } }; return c; };

test("the forecast is the request the run then sends, in each of the three cases", async () => {
  const input = inputOf(graphOf()), files = AREAS * PER_AREA;
  const free = planRefinement(input);
  assert.deepEqual([free.mode, free.reason, free.filesSent, free.tokens.limit], ["refine", null, files, null]);
  const many = planRefinement(input, { maxRefineFiles: 10 });
  assert.deepEqual([many.mode, many.reason], ["name-only", { kind: "files", files, maxFiles: 10 }]);
  const need = free.tokens.prompt + free.tokens.answer;
  assert.equal(planRefinement(input, { maxRequestTokens: need }).mode, "refine", "what just fits is sent whole");
  const tight = planRefinement(input, { maxRequestTokens: need - 1 });
  assert.deepEqual([tight.mode, tight.reason], ["name-only", { kind: "request-limit", need, limit: need - 1 }]);
  for (const [options, plan] of [[{}, free], [{ maxRefineFiles: 10 }, many], [{ maxRequestTokens: need - 1 }, tight]]) {
    const asked = client(() => { throw new LlmError("auth", "no"); });
    const { receipt } = await refineMapping({ ...input, client: asked, options });
    assert.deepEqual([receipt.mode, receipt.filesSent], [plan.mode, plan.filesSent]);
    assert.equal(Math.ceil(asked.sent[0].map(m => m.content).join("\n").length / 4), plan.tokens.prompt);
  }
});

test("no answer from the AI: the grouping without it, a code, and never another model", async () => {
  const input = inputOf(graphOf());
  const run = async (error, extra = {}) => { const c = client(() => { throw error; }); return { calls: c.sent, ...await refineMapping({ ...input, client: c, options: { maxAttempts: 2 }, ...extra }) }; };
  for (const [kind, retryable, calls] of [["auth", false, 1], ["billing", false, 1], ["refusal", false, 1], ["request", false, 1], ["timeout", true, 2], ["network", true, 2]]) {
    const r = await run(new LlmError(kind, "x"));
    assert.deepEqual(r.receipt.fallback, { code: kind, retryable }, kind);
    assert.equal(r.calls.length, calls, kind);
    assert.equal(r.generator, "cluster-only");
    assert.deepEqual(r.components, input.initial);
    assert.deepEqual([r.receipt.accepted, r.receipt.provider, r.receipt.model], [false, "test", "m"]);
  }
  const busy = await run(new LlmError("rate_limit", "slow down", 1));
  assert.deepEqual(busy.receipt.fallback, { code: "rate_limit", retryable: true, retryAfterSeconds: 1 });
  const wrong = client(() => "{}");
  assert.deepEqual((await refineMapping({ ...input, client: wrong, options: { maxAttempts: 2 } })).receipt.fallback, { code: "verification", retryable: false });
  assert.deepEqual((await run(new Error("x"), { isCancelled: () => true })).receipt.fallback, { code: "cancelled", retryable: true });
});

test("an AI error reaches the page with its reason and how long to wait", async () => {
  const app = express();
  app.get("/busy", (_req, _res, next) => next(new AiProviderError(429, "RATE_LIMITED", "Busy.", "rate_limit", 12)));
  app.get("/slow", (_req, _res, next) => next(new AiProviderError(504, "SERVICE_UNAVAILABLE", "Slow.", "timeout")));
  app.use(errorHandler);
  const server = await new Promise(resolve => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  try {
    const at = `http://127.0.0.1:${server.address().port}`, busy = await fetch(`${at}/busy`), slow = await fetch(`${at}/slow`);
    assert.deepEqual([busy.status, busy.headers.get("retry-after"), (await busy.json()).error], [429, "12", { code: "RATE_LIMITED", message: "Busy.", reason: "rate_limit", retryAfterSeconds: 12 }]);
    assert.deepEqual([slow.status, slow.headers.get("retry-after"), (await slow.json()).error], [504, null, { code: "SERVICE_UNAVAILABLE", message: "Slow.", reason: "timeout" }]);
  } finally { server.close(); server.closeAllConnections(); }
});

// ---- on a real MongoDB ----

let unavailable = null;
const need = t => { if (unavailable) t.skip(unavailable); return !unavailable; };
before(async () => {
  try { await mongoose.connect(process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017", { dbName: `archtime_test_aipreview_${randomUUID().slice(0, 8)}`, serverSelectionTimeoutMS: 1500 }); } catch (error) { unavailable = `MongoDB is not usable: ${error.message}`; return; }
  setLlmRuntime(null);
  process.env.AI_CREDIT_ENFORCE = "true";
});
after(async () => { setLlmRuntime(null); if (!unavailable) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

const ORG = new mongoose.Types.ObjectId().toString();
async function setup() {
  await Promise.all([ProjectModel, SnapshotModel, LlmModelModel, LlmRunModel, OrganizationMemberModel, OrganizationAiPolicyModel, ArchitectureMappingModel].map(m => m.deleteMany({})));
  const model = (displayName, extra = {}) => LlmModelModel.create({ key: displayName.toLowerCase(), displayName, provider: "openai-compatible", model: displayName, baseUrl: "http://127.0.0.1:9/v1", enabled: true, visibleToUsers: true, ...extra }).then(m => m.id);
  const wide = await model("Wide", { isDefault: true }), tight = await model("Tight", { options: { maxRequestTokens: 1500 } }), cloud = await model("Cloud", { baseUrl: "https://api.example.com/v1" });
  const project = async (extra, perArea) => {
    const p = await ProjectModel.create({ name: "p", repoUrl: "https://github.com/a/b", visibility: "public", userId: "owner", ...extra });
    await SnapshotModel.create({ projectId: p.id, hash: "abc1234", version: "abc1234", title: "t", author: "a", date: new Date(), ...graphOf(perArea) });
    return p.id;
  };
  return { wide, tight, cloud, own: await project({}), org: await project({ organizationId: ORG }), big: await project({}, 50) };
}
const list = (projectId, viewer) => new UserLlmUseCases(new MongoSystemSettingsRepository(), llmDependencies()).listModels(viewer, { projectId });
const spend = projectId => LlmRunModel.collection.insertOne({ projectId, purpose: "user", createdAt: new Date(), cost: { amount: 1e6 } });

test("each model says whether it can regroup the files, and the preview gives the numbers, without asking it", async t => {
  if (!need(t)) return;
  const { wide, tight, cloud, own, big } = await setup();
  const { models } = await list(own, "owner"), of = id => models.find(m => m.id === id);
  assert.deepEqual([of(wide).mode, of(wide).modeReason], ["refine", null]);
  assert.equal(of(tight).mode, "name-only");
  assert.deepEqual([of(tight).modeReason.kind, of(tight).modeReason.limit], ["request-limit", 1500]);
  assert.ok((await list(big, "owner")).models.every(m => m.mode === "name-only" && m.modeReason.kind === "files" && m.modeReason.files === 450 && m.modeReason.maxFiles === 400));

  const preview = await ArchitectureService.refinePreview(own, undefined, tight);
  assert.deepEqual([preview.mode, preview.reason, preview.files, preview.tokens.limit, preview.blocked], ["name-only", "request-limit", 36, 1500, null]);
  assert.deepEqual([preview.sends, preview.sourceCode, preview.model.id, preview.model.external], [["file-paths", "imports"], false, tight, false]);
  const outside = await ArchitectureService.refinePreview(own, undefined, cloud);
  assert.deepEqual([outside.mode, outside.reason, outside.model.external, outside.model.host], ["refine", null, true, "api.example.com"]);
  assert.equal((await ArchitectureService.refinePreview(big)).reason, "file-count");
  assert.deepEqual([await LlmRunModel.countDocuments(), await ArchitectureMappingModel.countDocuments()], [0, 0], "nothing was run, charged or stored");
});

test("the preview says what stands in the way: the organization's choice, the credit, no files, no model", async t => {
  if (!need(t)) return;
  const { wide, cloud, own, org } = await setup();
  await OrganizationAiPolicyModel.create({ organizationId: ORG, allowed: [wide], defaultModelId: wide, updatedBy: "owner" });
  const refused = await ArchitectureService.refinePreview(org, undefined, cloud);
  assert.deepEqual([refused.blocked.code, refused.model], ["MODEL_NOT_ALLOWED", null]);
  assert.equal((await ArchitectureService.refinePreview(org)).model.id, wide, "the organization's own default, not another one");
  await spend(own);
  assert.equal((await ArchitectureService.refinePreview(own)).blocked.code, "AI_CREDIT_EXHAUSTED");
  assert.equal((await ArchitectureService.refinePreview(org)).blocked, null, "somebody else's credit");
  await SnapshotModel.updateMany({ projectId: org }, { $set: { nodes: [], edges: [] } });
  assert.equal((await ArchitectureService.refinePreview(org)).blocked.code, "NO_FILES");
  await LlmModelModel.deleteMany({});
  assert.equal((await ArchitectureService.refinePreview(own)).blocked.code, "NO_MODEL");
});

test("credit is that of the workspace's owner; how much is left only for who may see the plan", async t => {
  if (!need(t)) return;
  const { own, org } = await setup();
  await OrganizationMemberModel.collection.insertMany([{ organizationId: ORG, userId: "member", role: "member", status: "active" }, { organizationId: ORG, userId: "gone", role: "member", status: "suspended" }]);
  const mine = (await list(own, "owner")).credit;
  assert.deepEqual([mine.enforced, mine.exhausted, mine.owner, mine.remainingPercent, mine.organizationId], [true, false, "personal", 100, undefined]);
  assert.ok(mine.resetsAt > new Date());
  const guest = (await list(own, "guest")).credit;
  assert.deepEqual(Object.keys(guest).sort(), ["enforced", "exhausted", "owner", "resetsAt"]);
  assert.deepEqual([(await list(org, "member")).credit.organizationId, (await list(org, "member")).credit.remainingPercent], [ORG, 100]);
  for (const outsider of ["owner-of-nothing", "gone"]) assert.equal("organizationId" in (await list(org, outsider)).credit, false, outsider);
  await spend(own);
  assert.deepEqual([(await list(own, "owner")).credit.exhausted, (await list(own, "owner")).credit.remainingPercent, (await list(own, "guest")).credit.exhausted], [true, 0, true]);
  assert.equal((await list(org, "member")).credit.exhausted, false);
  process.env.AI_CREDIT_ENFORCE = "false";
  try { assert.equal((await AiCreditService.viewFor(own, "owner")).enforced, false); } finally { process.env.AI_CREDIT_ENFORCE = "true"; }
});
