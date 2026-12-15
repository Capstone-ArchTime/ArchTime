// Which AI models an organization's projects may use (PO decision 14/12/2026): an administrator offers models and says what
// each may read (a model outside the network: file names and imports only), an owner of the organization chooses among
// them. No model is ever asked anything here.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { LlmModelModel } from "../src/infrastructure/database/models/LlmModelModel.ts";
import { OrganizationAiPolicyModel } from "../src/infrastructure/database/models/OrganizationAiPolicyModel.ts";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { LlmModelRegistry } from "../src/infrastructure/llm/registry.ts";
import { setLlmRuntime } from "../src/infrastructure/llm/runtime.ts";
import { AdminLlmUseCases, UserLlmUseCases } from "../src/application/use-cases/llm/LlmUseCases.ts";
import { auditLogger } from "../src/infrastructure/services/AuditService.ts";
import { OrganizationAiModelUseCases } from "../src/application/use-cases/organizations/OrganizationAiModelUseCases.ts";
import { AppError } from "../src/shared/errors/AppError.ts";
import { MongoSystemSettingsRepository } from "../src/infrastructure/repositories/MongoSystemSettingsRepository.ts";
import { MongoAiModelCatalog } from "../src/infrastructure/repositories/MongoAiModelCatalog.ts";
import { llmDependencies } from "../src/infrastructure/services/llmPorts.ts";
import { MongoOrganizationAiPolicyRepository } from "../src/infrastructure/repositories/MongoOrganizationAiPolicyRepository.ts";

const fails = (status, text) => (err) => err instanceof AppError && err.statusCode === status && (!text || text.test(err.message));

test("what a model may read: source code only when allowed and on the server's own network", () => {
  assert.equal(LlmModelRegistry.access({ provider: "openai-compatible", baseUrl: "http://127.0.0.1:11434/v1", dataAccess: "source" }), "source");
  assert.equal(LlmModelRegistry.access({ provider: "openai-compatible", baseUrl: "http://127.0.0.1:11434/v1", dataAccess: "metadata" }), "metadata");
  assert.equal(LlmModelRegistry.access({ provider: "anthropic", dataAccess: "source" }), "metadata", "a cloud API never reads source code");
  assert.equal(LlmModelRegistry.access({ provider: "openai-compatible", baseUrl: "https://api.example.com/v1", dataAccess: "source" }), "metadata");
  assert.equal(LlmModelRegistry.access({ provider: "openai-compatible", dataAccess: "source" }), "metadata", "no address, no trust");
});

// ── on a real MongoDB ───────────────────────────────────────────────────────

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_orgai_${randomUUID().slice(0, 8)}`;
let connected = false;
let unavailable = "MongoDB is not reachable";
before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
    await Promise.all([LlmModelModel.syncIndexes(), OrganizationAiPolicyModel.syncIndexes()]);
    connected = true;
  } catch (error) {
    unavailable = `MongoDB is not usable: ${error.message}`;
  }
});
after(async () => {
  setLlmRuntime(null);
  if (connected) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const ORG = new mongoose.Types.ObjectId().toString();
const OWNER = "owner-1", MEMBER = "member-1";
const organizations = {
  async requireMember(orgId, userId) {
    if (orgId !== ORG || ![OWNER, MEMBER].includes(userId)) throw new AppError(404, "NOT_FOUND", "Organization not found.");
    return { organizationId: orgId, userId, role: userId === OWNER ? "owner" : "member" };
  },
  async requireOwner(orgId, userId) {
    const m = await this.requireMember(orgId, userId);
    if (m.role !== "owner") throw new AppError(403, "FORBIDDEN", "Only an owner can do this.");
    return m;
  },
};

async function setup() {
  setLlmRuntime(null);
  await Promise.all([LlmModelModel.deleteMany({}), OrganizationAiPolicyModel.deleteMany({}), ProjectModel.collection.deleteMany({})]);
  const admin = new AdminLlmUseCases(auditLogger, new MongoSystemSettingsRepository(), llmDependencies());
  const cloud = await admin.create({ displayName: "Cloud", provider: "openai-compatible", model: "big", baseUrl: "https://api.example.com/v1", apiKey: "sk-test-12345678", isDefault: true }, "admin");
  const local = await admin.create({ displayName: "Local", provider: "openai-compatible", model: "qwen", baseUrl: "http://127.0.0.1:11434/v1", dataAccess: "source" }, "admin");
  const other = await admin.create({ displayName: "Other local", provider: "openai-compatible", model: "llama", baseUrl: "http://127.0.0.1:11434/v1" }, "admin");
  const project = new mongoose.Types.ObjectId().toString();
  const personal = new mongoose.Types.ObjectId().toString();
  await ProjectModel.collection.insertMany([
    { _id: new mongoose.Types.ObjectId(project), name: "Org project", organizationId: ORG },
    { _id: new mongoose.Types.ObjectId(personal), name: "Personal project" },
  ]);
  return { admin, cloud: cloud.id, local: local.id, other: other.id, project, personal };
}

test("an administrator can let only a model on the network read source code; moving it outside takes that back", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { admin, cloud, local } = await setup();
  await assert.rejects(admin.create({ displayName: "Bad", provider: "openai-compatible", model: "x", baseUrl: "https://api.example.com/v1", dataAccess: "source" }, "admin"), fails(400, /server's own network/));
  await assert.rejects(admin.update(cloud, { dataAccess: "source" }, "admin"), fails(400));
  await admin.update(local, { baseUrl: "https://gpu.example.com/v1" }, "admin");
  assert.equal((await LlmModelModel.findById(local).lean()).dataAccess, "metadata");
  const listed = await admin.list();
  assert.equal(listed.models.find(m => m.id === cloud).effectiveAccess, "metadata");
});

test("an owner chooses the organization's models; members can read the choice but not change it", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { cloud, local, other } = await setup();
  const uc = new OrganizationAiModelUseCases(organizations, new MongoAiModelCatalog(), new MongoOrganizationAiPolicyRepository());
  const before = await uc.get(ORG, MEMBER);
  assert.deepEqual(before.allowed, []);
  assert.equal(before.canEdit, false);
  assert.equal(before.models.find(m => m.id === local).dataAccess, "source");
  assert.equal(before.models.find(m => m.id === cloud).external, true);

  await assert.rejects(uc.set(ORG, MEMBER, { allowed: [local] }), fails(403));
  await assert.rejects(uc.set(ORG, OWNER, { allowed: [local], defaultModelId: cloud }), fails(400, /must be one of the allowed/));
  await assert.rejects(uc.set(ORG, OWNER, { allowed: [new mongoose.Types.ObjectId().toString()] }), fails(400, /not offered/));
  await LlmModelModel.updateOne({ _id: other }, { $set: { visibleToUsers: false } });
  await assert.rejects(uc.set(ORG, OWNER, { allowed: [other] }), fails(400, /not offered/), "a model hidden from users cannot be chosen");

  const saved = await uc.set(ORG, OWNER, { allowed: [local, cloud], defaultModelId: local });
  assert.deepEqual(saved.allowed, [local, cloud]);
  assert.equal(saved.defaultModelId, local);
  assert.equal(saved.canEdit, true);
  await uc.set(ORG, OWNER, { allowed: [] });
  assert.equal(await OrganizationAiPolicyModel.countDocuments(), 0, "an empty choice removes the limit");
});

test("a project uses only what its organization allows; a personal project keeps the system default", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { cloud, local, other, project, personal } = await setup();
  const uc = new OrganizationAiModelUseCases(organizations, new MongoAiModelCatalog(), new MongoOrganizationAiPolicyRepository());
  // Without a choice: as before, the system default and any offered model.
  assert.equal((await LlmModelRegistry.resolveForProject(project)).modelId, cloud);
  assert.equal((await LlmModelRegistry.resolveForProject(project, other)).modelId, other);

  await uc.set(ORG, OWNER, { allowed: [local, other], defaultModelId: local });
  const chosen = await LlmModelRegistry.resolveForProject(project);
  assert.equal(chosen.modelId, local);
  assert.equal(chosen.access, "source");
  assert.equal((await LlmModelRegistry.resolveForProject(project, other)).modelId, other);
  await assert.rejects(LlmModelRegistry.resolveForProject(project, cloud), fails(403, /does not allow/));
  await assert.rejects(LlmModelRegistry.resolveForProject(project, other, { need: "source" }), fails(400, /source code/));
  assert.equal((await LlmModelRegistry.resolveForProject(personal)).modelId, cloud, "no organization, no limit");

  // The picker offers the organization's choice, with its default.
  const picker = await new UserLlmUseCases(new MongoSystemSettingsRepository(), llmDependencies()).listModels("u", { projectId: project });
  assert.deepEqual(picker.models.map(m => m.id).sort(), [local, other].sort());
  assert.equal(picker.defaultModelId, local);
  assert.equal(picker.organizationChoice, true);
  assert.equal(picker.models.find(m => m.id === local).dataAccess, "source");

  // No organization default: the system default when allowed, else the first allowed model.
  await uc.set(ORG, OWNER, { allowed: [other, cloud] });
  assert.equal((await LlmModelRegistry.resolveForProject(project)).modelId, cloud);
  await uc.set(ORG, OWNER, { allowed: [other] });
  assert.equal((await LlmModelRegistry.resolveForProject(project)).modelId, other);
  // Every allowed model turned off by the administrator: say so rather than use one the owner did not choose.
  await LlmModelModel.updateOne({ _id: other }, { $set: { enabled: false } });
  await assert.rejects(LlmModelRegistry.resolveForProject(project), fails(400, /None of the AI models this organization allows/));
});
