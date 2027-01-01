import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { randomUUID } from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import { GetAdminServicesStatusUseCase } from "../src/application/use-cases/admin/GetAdminServicesStatusUseCase.ts";
import { documentModel } from "../src/application/use-cases/llm/documentModel.ts";
import { AdminLlmUseCases, UserLlmUseCases } from "../src/application/use-cases/llm/LlmUseCases.ts";
import { priceState } from "../src/domain/architecture/llm/metrics.ts";
import { JiraConnectionModel } from "../src/infrastructure/database/models/JiraConnectionModel.ts";
import { LlmModelModel } from "../src/infrastructure/database/models/LlmModelModel.ts";
import { LlmRunModel } from "../src/infrastructure/database/models/LlmRunModel.ts";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { LlmModelRegistry } from "../src/infrastructure/llm/registry.ts";
import { createLlmClient } from "../src/infrastructure/llm/runtime.ts";
import { LlmError } from "../src/domain/architecture/llm/types.ts";
import { seal, sealState, unseal } from "../src/infrastructure/llm/secrets.ts";
import { MongoAiModelCatalog } from "../src/infrastructure/repositories/MongoAiModelCatalog.ts";
import { MongoJiraConnectionRepository } from "../src/infrastructure/repositories/MongoJiraConnectionRepository.ts";
import { MongoOrganizationCredentialRepository } from "../src/infrastructure/repositories/MongoOrganizationCredentialRepository.ts";
import { MongoProjectRepository } from "../src/infrastructure/repositories/MongoProjectRepository.ts";
import { MongoSystemSettingsRepository } from "../src/infrastructure/repositories/MongoSystemSettingsRepository.ts";
import { AiCreditService, unpricedLimit } from "../src/infrastructure/services/AiCreditService.ts";
import { llmDependencies } from "../src/infrastructure/services/llmPorts.ts";
import { LlmRunService } from "../src/infrastructure/services/LlmRunService.ts";
import { MaterialPreviews } from "../src/infrastructure/services/materialPreview.ts";
import { StoredSecrets } from "../src/infrastructure/services/StoredSecrets.ts";
import { errorHandler } from "../src/presentation/middlewares/errorHandler.ts";
import healthRouter from "../src/presentation/routes/health.routes.ts";
import { swaggerSpec } from "../src/presentation/swagger/swagger.ts";
import { AiUnavailableError } from "../src/shared/errors/AppError.ts";

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017", dbName = `archtime_test_aiavail_${randomUUID().slice(0, 8)}`;
const ADMIN = "64f1a2b3c4d5e6f7a8b9c0d1", SETTINGS = /LLM_|JWT_|GEMINI_|ANTHROPIC_|secret_key/i;
let unavailable = null, provider, baseUrl, answer = 200, lastKey;
const need = t => { if (unavailable) t.skip(unavailable); return !unavailable; };
const admin = () => new AdminLlmUseCases({ log: async () => {} }, new MongoSystemSettingsRepository(), llmDependencies());
const user = () => new UserLlmUseCases(new MongoSystemSettingsRepository(), llmDependencies());
const quiet = async run => { const warn = console.warn, lines = []; console.warn = (...a) => lines.push(a.join(" ")); try { return [await run(), lines]; } finally { console.warn = warn; } };
/** Runs with these encryption keys, which are made up here. */
async function keys(env, run) {
  const names = ["LLM_SECRET_KEY", "LLM_SECRET_KEY_PREVIOUS", "JWT_SECRET"], saved = names.map(n => process.env[n]);
  const put = values => names.forEach((n, i) => { if (values[i] === undefined) delete process.env[n]; else process.env[n] = values[i]; });
  put([env.now, env.previous, env.jwt ?? "fixture-jwt"]); LlmModelRegistry.invalidate();
  try { return await run(); } finally { put(saved); LlmModelRegistry.invalidate(); }
}

before(async () => {
  provider = http.createServer((req, res) => { lastKey = req.headers.authorization; req.resume().on("end", () => {
    res.writeHead(answer, { "content-type": "application/json" });
    res.end(JSON.stringify(answer === 200 ? { choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }], usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 } } : { error: { message: "no" } }));
  }); });
  await new Promise(r => provider.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${provider.address().port}/v1`;
  try { await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 }); } catch (error) { unavailable = `MongoDB is not usable: ${error.message}`; }
});
after(async () => { provider.close(); if (!unavailable) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

test("what an earlier encryption key sealed stays readable when that key is named, or was the sign-in secret", async () => {
  const byJwt = await keys({ jwt: "fixture-a" }, () => seal("token-from-before"));
  const byOld = await keys({ now: "fixture-old" }, () => seal("token-old"));
  await keys({ now: "fixture-new", jwt: "fixture-a", previous: "fixture-older  fixture-old\n" }, () => {
    assert.equal(unseal(byJwt), "token-from-before");
    assert.equal(unseal(byOld), "token-old");
    assert.deepEqual([byJwt, byOld, seal("x-new")].map(sealState), ["older", "older", "current"], "new secrets use the current key");
  });
  await keys({ now: "fixture-new" }, () => {
    assert.equal(sealState(byOld), "unreadable");
    assert.throws(() => unseal(byOld), e => /Enter it again/.test(e.message) && !SETTINGS.test(e.message));
    assert.equal(sealState({ ...byOld, tag: byOld.tag.slice(0, 4) }), "unreadable", "a shortened tag proves nothing");
  });
});

test("a model whose key cannot be read is down everywhere, answers 503 without naming a setting, and works again once the key is entered", async t => {
  if (!need(t)) return;
  const id = await keys({ now: "fixture-1" }, async () => {
    const m = await admin().create({ displayName: "Cloud model", provider: "gemini", model: "gemini-x", baseUrl, apiKey: "fixture-key-0001", isDefault: true }, ADMIN);
    assert.equal((await admin().test(m.id, ADMIN)).status, "up");
    return m.id;
  });
  await keys({ now: "fixture-2" }, async () => {
    assert.equal((await LlmModelModel.findById(id)).health.status, "up", "what the last check stored");
    const [row] = (await admin().list()).models;
    assert.deepEqual([row.available, row.keyState, row.health.status, row.health.lastErrorKind], [false, "unreadable", "down", "key_unreadable"]);
    assert.ok(!JSON.stringify(row).includes("ciphertext"), "nothing of the key leaves");
    const offered = (await user().listModels(ADMIN, {})).models[0];
    assert.deepEqual([offered.available, offered.health], [false, "down"]);
    assert.ok(!("apiKey" in offered));

    const [error, log] = await quiet(() => LlmModelRegistry.resolve().then(() => null, e => e));
    assert.ok(error instanceof AiUnavailableError);
    assert.deepEqual([error.statusCode, error.code, error.reason], [503, "AI_UNAVAILABLE", "model_unavailable"]);
    assert.ok(!SETTINGS.test(error.message) && !error.message.includes("Cloud model"), error.message);
    assert.match(log.join("\n"), /Cloud model/, "the log says which model");
    const capability = await LlmModelRegistry.capability();
    assert.deepEqual([capability.enabled, capability.reasonCode, SETTINGS.test(capability.reason)], [false, "model_unavailable", false]);

    const tried = await admin().test(id, ADMIN);
    assert.deepEqual([tried.status, tried.errorKind], ["down", "key_unreadable"]);
    assert.equal((await LlmModelModel.findById(id)).health.lastErrorKind, "key_unreadable");
    const services = (await new GetAdminServicesStatusUseCase(new MongoAiModelCatalog(), new StoredSecrets(), { check: async () => "missing" }).execute()).services;
    assert.equal(services.aiProviders.errorCode, "default_model_down");
    assert.deepEqual([services.secrets.status, services.secrets.errorCode], ["degraded", "secrets_unreadable"]);
    assert.deepEqual(services.secrets.details.kinds.find(k => k.kind === "aiModels"), { kind: "aiModels", total: 1, checked: 1, current: 0, older: 0, unreadable: 1 });
    assert.deepEqual([services.documentPreview.configured, services.documentPreview.errorCode], [false, "converter_missing"]);

    await admin().update(id, { displayName: "Cloud model" }, ADMIN);
    assert.equal((await admin().list()).models[0].available, false, "saving without a key changes nothing");
    await admin().update(id, { apiKey: "fixture-key-0002" }, ADMIN);
    const fixed = (await admin().list()).models[0];
    assert.deepEqual([fixed.available, fixed.keyState, fixed.health.status], [true, "current", "unknown"], "the old check was about the old key");
    assert.equal((await admin().test(id, ADMIN)).status, "up");
    assert.equal(lastKey, "Bearer fixture-key-0002");
  });
  await keys({ now: "fixture-3", previous: "fixture-2" }, async () => {
    const row = (await admin().list()).models[0];
    assert.deepEqual([row.available, row.keyState], [true, "older"]);
    assert.ok((await LlmModelRegistry.resolve()).client);
    await LlmModelModel.updateOne({ _id: id }, { $set: { apiKey: null } });
    assert.equal((await admin().list()).models[0].health.lastErrorKind, "key_missing");
  });
  await LlmModelModel.deleteMany({});
});

test("without any model the answer is 503 and names no setting", async t => {
  if (!need(t)) return;
  const [error] = await quiet(() => LlmModelRegistry.resolve().then(() => null, e => e));
  assert.deepEqual([error.statusCode, error.reason, SETTINGS.test(error.message)], [503, "model_not_configured", false]);
  const { serverDefault } = await user().listModels(ADMIN, {});
  assert.deepEqual([serverDefault.reasonCode, SETTINGS.test(serverDefault.reason)], ["model_not_configured", false]);
});

test("Git, organization and Jira tokens that cannot be read ask for a new one, in words anybody may see", async t => {
  if (!need(t)) return;
  const orgs = new MongoOrganizationCredentialRepository(), jira = new MongoJiraConnectionRepository(), projects = new MongoProjectRepository();
  const made = await keys({ now: "fixture-1" }, async () => {
    const project = await projects.create({ name: "p", repoUrl: "https://github.com/a/b", visibility: "private", userId: ADMIN, token: "git-token-1", status: "PENDING" });
    const credential = await orgs.create({ organizationId: ADMIN, name: "c", provider: "github", secret: "org-token-1", createdBy: ADMIN });
    await jira.save(project.id, { site: "a.atlassian.net", email: "a@test.invalid", jql: "project = A", token: "jira-token-1" });
    return { project: project.id, credential: credential.id };
  });
  const reads = [() => projects.resolveToken(made.project), () => orgs.resolveSecret(made.credential), () => jira.token(made.project)];
  await keys({ now: "fixture-2", previous: "fixture-1" }, async () => {
    assert.deepEqual(await Promise.all(reads.map(r => r())), ["git-token-1", "org-token-1", "jira-token-1"], "no credential is lost while the old key is named");
    const counts = await new StoredSecrets().counts();
    assert.deepEqual(counts.filter(c => c.older === 1).map(c => c.kind), ["gitTokens", "organizationCredentials", "jiraTokens"]);
    assert.ok(!/token-1|ciphertext/.test(JSON.stringify(counts)));
  });
  await keys({ now: "fixture-2" }, async () => {
    for (const read of reads) await assert.rejects(read(), e => e.statusCode === 409 && e.reason === "credential_unreadable" && !SETTINGS.test(e.message));
    await orgs.rotate(ADMIN, made.credential, "org-token-2");
    assert.equal(await orgs.resolveSecret(made.credential), "org-token-2");
  });
  const before = JSON.stringify(await ProjectModel.collection.find().toArray());
  await new StoredSecrets().counts();
  assert.equal(JSON.stringify(await ProjectModel.collection.find().toArray()), before, "counting changes nothing");
  await Promise.all([ProjectModel.deleteMany({}), JiraConnectionModel.deleteMany({})]);
});

test("a price nobody entered is unset, not free, and its runs are counted apart from the credit", async t => {
  assert.deepEqual([priceState(null, false), priceState({ inputPerMTok: 0, outputPerMTok: 0 }, false), priceState({ inputPerMTok: 0, outputPerMTok: 0, free: true }, false), priceState(null, true), priceState({ inputPerMTok: 0, outputPerMTok: 2 }, false)],
    ["unset", "unset", "free", "free", "set"]);
  if (!need(t)) return;
  await assert.rejects(admin().create({ displayName: "x", provider: "gemini", model: "x", pricing: { inputPerMTok: 1, outputPerMTok: 0, free: true } }, ADMIN), /cannot be marked as free/);
  const project = await ProjectModel.create({ name: "p", repoUrl: "https://github.com/a/b", visibility: "public", userId: ADMIN });
  const model = (external, pricing) => ({ modelId: null, modelKey: "k", pricing, client: { info: { provider: "gemini", model: "m", host: "h", external } } });
  const ask = m => LlmRunService.recordChat({ projectId: project.id, userId: ADMIN, model: m, status: "accepted", usage: { inputTokens: 1000, outputTokens: 1000 }, latencyMs: 1, wallMs: 1 });
  const zero = { inputPerMTok: 0, outputPerMTok: 0, currency: "USD" };
  await ask(model(true, zero)); await ask(model(true, { ...zero, free: true })); await ask(model(false, zero)); await ask(model(true, { ...zero, outputPerMTok: 10 }));
  assert.deepEqual((await LlmRunModel.find().sort({ _id: 1 }).lean()).map(r => [r.cost.priced, r.cost.amount]), [[false, 0], [true, 0], [true, 0], [true, 0.01]]);
  const space = { kind: "personal", userId: ADMIN };
  assert.equal(await AiCreditService.unpricedThisMonth(space), 1);
  assert.equal((await AiCreditService.usedThisMonth(space)), 0.01, "only the priced run takes credit");
  await Promise.all([ProjectModel.deleteMany({}), LlmRunModel.deleteMany({})]);
});

test("a real request that the provider refuses for its key marks the model down, and an answer marks it up", async t => {
  if (!need(t)) return;
  const row = await LlmModelModel.create({ key: "m", displayName: "M", provider: "gemini", model: "m", health: { status: "up" } });
  const run = (status, errorKind) => LlmRunService.recordChat({ projectId: ADMIN, userId: ADMIN, model: { modelId: row.id, modelKey: "m", pricing: null, client: { info: { provider: "gemini", model: "m", host: "h", external: true } } }, status, errorKind, usage: null, latencyMs: 1, wallMs: 1 });
  const health = async () => { const h = (await LlmModelModel.findById(row.id).lean()).health; return [h.status, h.lastErrorKind]; };
  await run("failed", "rate_limit"); assert.deepEqual(await health(), ["up", undefined], "a passing problem changes nothing");
  await run("failed", "auth"); assert.deepEqual(await health(), ["down", "auth"]);
  await run("accepted"); assert.deepEqual(await health(), ["up", undefined]);
  await Promise.all([LlmModelModel.deleteMany({}), LlmRunModel.deleteMany({})]);
});

test("learning documents go to the model on this computer that the server names, and to no other", async () => {
  const model = (host, external, access = "metadata") => ({ access, client: { info: { provider: external ? "gemini" : "openai-compatible", host, external } } });
  const models = { cloud: model("generativelanguage.googleapis.com", true), local: model("127.0.0.1:11434", false, "source"), lan: model("10.0.0.5:11434", false, "source") };
  const access = { resolveForProject: async (_p, id) => models[id ?? "cloud"] };
  const saved = process.env.MENTOR_DOCUMENT_MODEL_ID;
  try {
    delete process.env.MENTOR_DOCUMENT_MODEL_ID;
    await assert.rejects(documentModel(access, "p"), { statusCode: 403, reason: "local_model_required" });
    process.env.MENTOR_DOCUMENT_MODEL_ID = "local"; assert.equal(await documentModel(access, "p"), models.local);
    for (const id of ["lan", "cloud"]) { process.env.MENTOR_DOCUMENT_MODEL_ID = id; await assert.rejects(documentModel(access, "p"), { reason: "local_model_required" }); }
  } finally { if (saved === undefined) delete process.env.MENTOR_DOCUMENT_MODEL_ID; else process.env.MENTOR_DOCUMENT_MODEL_ID = saved; }
});

test("health: the process answers on its own, readiness needs the database, previews say why not", async t => {
  const app = express(); app.use("/health", healthRouter);
  app.get("/preview", (_q, _s, next) => new MaterialPreviews({ dir: "unused", converter: () => null, timeoutMs: 1, maxBytes: 1, maxAgeMs: 1 }).open("docx", Buffer.from("x")).catch(next));
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1"); await new Promise(r => server.once("listening", r));
  const get = async p => { const r = await fetch(`http://127.0.0.1:${server.address().port}${p}`); return [r.status, await r.json()]; };
  try {
    const [status, body] = await get("/health");
    assert.equal(status, 200); assert.match(body.version, /^\d+\.\d+\.\d+$/); assert.notEqual(body.version, "0.0.0");
    const [code, { error }] = await get("/preview");
    assert.deepEqual([code, error.code, error.reason], [503, "SERVICE_UNAVAILABLE", "no_converter"]);
    if (!need(t)) return;
    assert.deepEqual((await get("/health/ready")).map(x => x.status ?? x), [200, "ready"]);
    await mongoose.disconnect();
    const [down, answer] = await get("/health/ready");
    assert.deepEqual([down, answer.status, answer.checks], [503, "not_ready", { database: "down" }]);
    assert.equal((await get("/health"))[0], 200);
  } finally { server.close(); if (!unavailable) await mongoose.connect(uri, { dbName }); }
});

test("every operation of the API document says that it needs a sign-in, except the public ones", () => {
  const open = Object.entries(swaggerSpec.paths).flatMap(([p, ms]) => Object.entries(ms).filter(([, o]) => !o.security).map(([m]) => `${m} ${p}`));
  assert.deepEqual(open.filter(o => !/ \/api\/(auth|invitations)\//.test(o) && o !== "get /api/agent/mcp"), []);
  assert.ok(swaggerSpec.paths["/api/projects/{id}/architecture/overview"].get.security);
});

test("a Gemini model gets room to reason besides the answer, and what it reasoned is counted as output", async () => {
  const asked = [], usage = { prompt_tokens: 527, completion_tokens: 27, total_tokens: 1227 };
  const server = http.createServer((req, res) => { let b = ""; req.on("data", d => b += d).on("end", () => { asked.push(JSON.parse(b).max_tokens); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage })); }); });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  try {
    const url = `http://127.0.0.1:${server.address().port}/v1`, got = [];
    for (const provider of ["gemini", "openai-compatible"]) {
      const client = createLlmClient({ provider, model: provider === "gemini" ? "gemini-3.5-flash" : "m", apiKey: "fixture", baseUrl: url, timeoutMs: 5000 });
      await client.complete([{ role: "user", content: "x" }], { plain: true, maxTokens: 700, onUsage: u => got.push([u.inputTokens, u.outputTokens, u.reasoningTokens]) });
    }
    assert.deepEqual(asked, [4796, 700], "a local model keeps the room it was given");
    assert.deepEqual(got[0], [527, 700, 673]);
    await createLlmClient({ provider: "gemini", model: "gemini-2.0-flash", apiKey: "fixture", baseUrl: url, timeoutMs: 5000 }).complete([{ role: "user", content: "x" }], { plain: true, maxTokens: 700 });
    assert.equal(asked.at(-1), 700, "so does a model that does not always reason");
    // Names that say no version, and the long form of a name, are of models that reason.
    for (const [model, room] of [["gemini-flash-latest", 4796], ["gemini-pro-latest", 4796], ["models/gemini-3.5-flash", 4796], ["gemini-2.5-pro", 4796], ["models/gemini-2.0-flash", 700], ["gemini-1.5-pro", 700]]) {
      await createLlmClient({ provider: "gemini", model, apiKey: "fixture", baseUrl: url, timeoutMs: 5000 }).complete([{ role: "user", content: "x" }], { plain: true, maxTokens: 700 });
      assert.equal(asked.at(-1), room, model);
    }
  } finally { server.close(); }
});

test("explaining a finding with a refused key names no provider detail", async () => {
  const { ExplainFindingUseCase } = await import("../src/application/use-cases/conformance/ConformanceUseCases.ts");
  const client = { info: { model: "m" }, complete: async () => { throw new LlmError("auth", "The server rejected the credentials (key fixture-123 of project x)."); } };
  const finding = { id: "f", type: "forbidden-dependency", sourceName: "A", targetName: "B", files: [], imports: [], importCount: 0 };
  const explain = new ExplainFindingUseCase({ findById: async () => finding }, { findByProjectId: async () => null }, async () => ({ client, record: async () => {} }));
  await assert.rejects(explain.execute({ projectId: "p", findingId: "f", userId: "u" }), e => e.statusCode === 503 && e.code === "AI_UNAVAILABLE" && e.reason === "auth" && !/fixture|project x/.test(e.message));
});

test("a default that is out of order leaves the other models to choose from, and an organization keeps its own", async t => {
  if (!need(t)) return;
  const { OrganizationAiPolicyModel } = await import("../src/infrastructure/database/models/OrganizationAiPolicyModel.ts");
  const broken = await LlmModelModel.create({ key: "broken", displayName: "Broken", provider: "gemini", model: "g", isDefault: true, enabled: true, visibleToUsers: true });
  const good = await LlmModelModel.create({ key: "good", displayName: "Good", provider: "openai-compatible", model: "g", baseUrl, enabled: true, visibleToUsers: true });
  const own = await ProjectModel.create({ name: "p", repoUrl: "https://github.com/a/b", visibility: "public", userId: ADMIN });
  const organizationId = "64f1a2b3c4d5e6f7a8b9c0ee", org = await ProjectModel.create({ name: "o", repoUrl: "https://github.com/a/b", visibility: "private", userId: ADMIN, organizationId });
  const of = async p => { const c = await LlmModelRegistry.capabilityFor(String(p._id)); return [c.enabled, c.choosable, c.reasonCode ?? c.displayName]; };
  try {
    assert.deepEqual(await of(own), [false, true, "model_unavailable"]);
    await assert.rejects(quiet(() => LlmModelRegistry.resolveForProject(String(own._id))), { reason: "model_unavailable" }, "no other model is used unasked");
    assert.equal((await LlmModelRegistry.resolveForProject(String(own._id), good.id)).modelId, good.id);
    await OrganizationAiPolicyModel.create({ organizationId, allowed: [good.id], defaultModelId: good.id, updatedBy: ADMIN });
    assert.deepEqual(await of(org), [true, true, "Good"]);
    await LlmModelModel.updateOne({ _id: good._id }, { $set: { enabled: false } });
    assert.deepEqual(await of(own), [false, false, "model_unavailable"]);
    await LlmModelModel.updateOne({ _id: good._id }, { $set: { enabled: true } }); await LlmModelModel.updateOne({ _id: broken._id }, { $set: { enabled: false } });
    const ai = (await new GetAdminServicesStatusUseCase(new MongoAiModelCatalog()).execute()).services.aiProviders;
    assert.deepEqual([ai.status, ai.errorCode], ["unhealthy", "no_default_model"]);
    await admin().setDefault(good.id, ADMIN);
    assert.equal((await new GetAdminServicesStatusUseCase(new MongoAiModelCatalog()).execute()).services.aiProviders.errorCode, undefined);
  } finally { await Promise.all([LlmModelModel.deleteMany({}), ProjectModel.deleteMany({}), OrganizationAiPolicyModel.deleteMany({}), mongoose.connection.collection("systemsettings").deleteMany({})]); }
});

test("the status page does not wait for the first try of the document converter", async () => {
  const started = Date.now(), slow = { check: () => new Promise(() => {}) };
  const { services } = await new GetAdminServicesStatusUseCase({ enabledWithHealth: async () => [], environmentModel: () => ({ enabled: false, model: null }) }, undefined, slow).execute();
  assert.ok(Date.now() - started < 8000);
  assert.deepEqual([services.documentPreview.status, services.documentPreview.errorCode, services.documentPreview.configured], ["unknown", undefined, true]);
});

test("a price for cached input alone is refused, and where it is already stored the run is neither free nor charged", async t => {
  const cacheOnly = { inputPerMTok: 0, outputPerMTok: 0, cacheReadPerMTok: 1, currency: "USD" };
  assert.deepEqual([priceState(cacheOnly, false), priceState(cacheOnly, true), priceState({ ...cacheOnly, free: true }, false)], ["unset", "unset", "unset"]);
  if (!need(t)) return;
  const create = pricing => admin().create({ displayName: "x", provider: "gemini", model: "x", pricing }, ADMIN);
  await assert.rejects(create(cacheOnly), /input and output prices/); await assert.rejects(create({ ...cacheOnly, free: true }), /marked as free/);
  const project = await ProjectModel.create({ name: "p", repoUrl: "https://github.com/a/b", visibility: "public", userId: ADMIN });
  const saved = await LlmRunService.recordChat({ projectId: project.id, userId: ADMIN, model: { modelId: null, modelKey: "k", pricing: cacheOnly, client: { info: { provider: "gemini", model: "m", host: "h", external: true } } }, status: "accepted", usage: { inputTokens: 5000, outputTokens: 10, cacheReadTokens: 4000 }, latencyMs: 1, wallMs: 1 });
  assert.deepEqual(saved.cost, { amount: 0, currency: "USD", priced: false });
  const base = (await LlmRunModel.findOne().lean()); delete base._id;
  const old = (provider, price, tokens = 10) => ({ ...base, provider, usage: { ...base.usage, totalTokens: tokens }, cost: { amount: 0, currency: "USD", pricing: { inputPerMTok: price, outputPerMTok: 0 } } });
  await LlmRunModel.collection.insertMany([old("gemini", 0), old("gemini", 0, 0), old("openai-compatible", 0), old("gemini", 2)]);
  const mine = (await user().myRuns(ADMIN, {})).totals, all = await LlmRunService.usage({ groupBy: "model" });
  assert.deepEqual([mine.runs, mine.unpricedRuns, all.totals.unpricedRuns, all.rows[0].unpricedRuns], [5, 2, 2, 2], "an old run at 0 / 0 outside the server counts; a local, a priced and an empty one do not");
  assert.equal(await AiCreditService.unpricedThisMonth({ kind: "personal", userId: ADMIN }), 2);
  // A limit on the number of runs, because no cost may be made up: it stops only outside models without a price.
  const model = (pricing, external = true) => ({ pricing, client: { info: { external } } }), price = { inputPerMTok: 1, outputPerMTok: 1, currency: "USD" };
  process.env.AI_UNPRICED_MONTHLY_RUNS = "3";
  try {
    await AiCreditService.assertPriced(project.id, model(null));
    process.env.AI_UNPRICED_MONTHLY_RUNS = "2";
    await assert.rejects(AiCreditService.assertPriced(project.id, model(null)), e => e.statusCode === 402 && e.code === "AI_UNPRICED_LIMIT" && /2 runs a month/.test(e.message));
    await assert.rejects(AiCreditService.assertPriced(project.id, model(cacheOnly)), { code: "AI_UNPRICED_LIMIT" });
    for (const fine of [model(price), model({ ...price, inputPerMTok: 0, outputPerMTok: 0, free: true }), model(null, false)]) await AiCreditService.assertPriced(project.id, fine);
  } finally { delete process.env.AI_UNPRICED_MONTHLY_RUNS; }
  await AiCreditService.assertPriced(project.id, model(null)); // not set: no limit, as before there was one
  assert.deepEqual([undefined, "", " ", "0", "7"].map(v => unpricedLimit({ AI_UNPRICED_MONTHLY_RUNS: v })), [null, null, null, 0, 7]);
  for (const v of ["x", "-1", "1.5"]) assert.throws(() => unpricedLimit({ AI_UNPRICED_MONTHLY_RUNS: v }), /whole number/, "a mistyped limit is not taken for no limit");
  await Promise.all([ProjectModel.deleteMany({}), LlmRunModel.deleteMany({})]);
});

test("whatever a provider says about its account stays out of the answer, for every kind of failure", async () => {
  const { aiFailure } = await import("../src/application/services/aiFailure.ts");
  const secret = "key fixture-9 of account 77 at internal.host";
  const [seen, log] = await quiet(async () => ["auth", "billing", "rate_limit", "timeout", "too_large", "truncated", "network", "refusal", "request", "other"].map(k => { const e = aiFailure(k, { detail: secret, retryAfterMs: 1500 }); assert.ok(!/fixture|77|internal/.test(e.message)); return [e.statusCode, e.code, e.reason === k]; }));
  assert.deepEqual(seen.map(s => s[0]), [503, 503, 429, 504, 400, 502, 502, 502, 502, 502]);
  assert.ok(seen.every(s => s[2]) && seen[0][1] === "AI_UNAVAILABLE"); assert.match(log[0], /fixture-9/);
});
