import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { buildInfo } from "../src/config/build.ts";
import { GetAdminMetricsUseCase } from "../src/application/use-cases/admin/GetAdminMetricsUseCase.ts";
import { GetAdminServicesStatusUseCase } from "../src/application/use-cases/admin/GetAdminServicesStatusUseCase.ts";
import { MongoPlatformStatsQuery } from "../src/infrastructure/repositories/MongoPlatformStatsQuery.ts";
import { MongoAiModelCatalog } from "../src/infrastructure/repositories/MongoAiModelCatalog.ts";
import { MiningJobModel } from "../src/infrastructure/database/models/MiningJobModel.ts";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { LlmRunModel } from "../src/infrastructure/database/models/LlmRunModel.ts";
import { diskSpace, freeMemoryBytes, memoryBytes } from "../src/infrastructure/mining/machine.ts";
import { env } from "../src/config/env.ts";

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017", dbName = `archtime_test_adminhealth_${randomUUID().slice(0, 8)}`;
let unavailable = null;
const need = t => { if (unavailable) t.skip(unavailable); return !unavailable; };
before(async () => { try { await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 }); } catch (error) { unavailable = `MongoDB is not usable: ${error.message}`; } });
after(async () => { if (!unavailable) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

test("the build is what the deployment says, and nothing when it does not", () => {
  const sha = "ad0d13084f0c2a51f3b1b4d5e6f7a8b9c0d1e2f3";
  assert.deepEqual(buildInfo({}, "0.0.0"), { version: null, commit: null, builtAt: null });
  assert.deepEqual(buildInfo({ RENDER_GIT_COMMIT: sha.toUpperCase(), ARCHTIME_BUILT_AT: "2026-12-31T05:00:00Z" }, "1.2.0"), { version: "1.2.0", commit: sha, builtAt: "2026-12-31T05:00:00.000Z" });
  assert.equal(buildInfo({ ARCHTIME_COMMIT: "ad0d1308", RENDER_GIT_COMMIT: sha }).commit, "ad0d1308");
  assert.deepEqual(buildInfo({ ARCHTIME_COMMIT: "main; <b>", ARCHTIME_BUILT_AT: "soon" }, null), { version: null, commit: null, builtAt: null });
});

test("the machine is measured where the clones are", async () => {
  const disk = await diskSpace("no/such/folder/yet");
  assert.ok(disk.totalBytes > disk.freeBytes && disk.freeBytes > 0);
  assert.ok(freeMemoryBytes() > 0 && memoryBytes() >= freeMemoryBytes());
});

test("the dashboard gets jobs that need somebody, real use and no invented limit", async t => {
  if (!need(t)) return;
  const ago = minutes => new Date(Date.now() - minutes * 60_000);
  const names = ["stuck", "fails", "healed", "slow but alive"];
  const p = Object.fromEntries(await Promise.all(names.map(async name => [name, (await ProjectModel.create({ name, repoUrl: "https://github.com/a/b", visibility: "public", userId: "u" })).id])));
  const job = (projectId, fields) => MiningJobModel.collection.insertOne({ projectId, requestedBy: "u", kind: "mine", createdAt: ago(300), updatedAt: ago(300), ...fields });
  await job(p.stuck, { status: "running", lastProgressAt: ago(45) });
  await job(p["slow but alive"], { status: "running", startedAt: ago(300), lastProgressAt: ago(1) });
  await job(p.fails, { status: "failed", finishedAt: ago(60), errorCode: "network", retryable: true });
  await job(p.fails, { status: "failed", finishedAt: ago(30), errorCode: "network", retryable: true });
  await job(p.fails, { status: "failed", finishedAt: ago(20), kind: "abstract" });
  await job(p.fails, { status: "failed", finishedAt: ago(60 * 30), errorCode: "disk" });
  await job(p.healed, { status: "failed", finishedAt: ago(60), errorCode: "auth", retryable: false });
  await job(p.healed, { status: "completed", finishedAt: ago(10), kind: "scan" });
  await job(p.healed, { status: "failed", finishedAt: ago(60), kind: "conformance" });
  await LlmRunModel.collection.insertMany([{ purpose: "user", createdAt: new Date(), cost: { amount: 0.5 } }, { purpose: "benchmark", createdAt: new Date(), cost: { amount: 50 } }]);

  const metrics = await new GetAdminMetricsUseCase(new MongoPlatformStatsQuery(), () => diskSpace(process.cwd())).execute();
  assert.deepEqual(metrics.jobIssues.map(({ at, projectId, ...i }) => i), [
    { kind: "stalled", count: 1, jobKind: "mine", projectName: "stuck" },
    { kind: "failed", count: 2, jobKind: "mine", errorCode: "network", retryable: true, projectName: "fails" },
    { kind: "failed", count: 1, jobKind: "abstract", errorCode: "other", projectName: "fails" },
    { kind: "failed", count: 1, jobKind: "conformance", errorCode: "other", projectName: "healed" },
  ]);
  assert.ok(metrics.disk.freeBytes > 0 && metrics.process.rssBytes > 0 && metrics.process.uptimeSeconds >= 0);
  assert.deepEqual(Object.keys(metrics.build), ["version", "commit", "builtAt"]);
  const [credits, storage] = metrics.quota;
  assert.equal(credits.kind, "ai-credits");
  assert.ok(credits.used > 0 && credits.used < 5000 && credits.limit === null && credits.resetsAt > new Date(), JSON.stringify(credits));
  assert.deepEqual([storage.kind, storage.limit, typeof storage.used], ["database-storage", null, "number"]);
  process.env.MONGODB_STORAGE_LIMIT_MB = "512";
  try { assert.equal((await new GetAdminMetricsUseCase(new MongoPlatformStatsQuery()).execute()).quota[1].limit, 512); } finally { delete process.env.MONGODB_STORAGE_LIMIT_MB; }
});

test("the state of the services names no host, database, account or raw error", async t => {
  if (!need(t)) return;
  const saved = { host: env.smtpHost, pass: env.smtpPass };
  const warn = console.warn, logged = [];
  console.warn = (...a) => { logged.push(a.join(" ")); };
  try {
    env.smtpHost = "mail.internal.example";
    const good = await new GetAdminServicesStatusUseCase(new MongoAiModelCatalog()).execute();
    assert.equal(good.services.database.status, "healthy");
    assert.equal(good.services.email.configured, true);
    env.smtpPass = "";
    const bad = await new GetAdminServicesStatusUseCase({ enabledWithHealth: async () => { throw new Error("connect ECONNREFUSED 10.1.2.3:27017 user=root"); }, environmentModel: () => ({ enabled: false }) }).execute();
    assert.deepEqual([bad.services.email.configured, bad.services.email.errorCode, bad.services.aiProviders.errorCode], [false, "not_configured", "unreadable"]);
    for (const text of [good, bad].map(s => JSON.stringify(s))) for (const secret of ["mail.internal.example", dbName, "10.1.2.3", "ECONNREFUSED", "root", mongoose.connection.host]) assert.ok(!text.includes(secret), secret);
    assert.ok(logged.some(l => l.includes("10.1.2.3")), "the detail is in the server's log");
  } finally {
    console.warn = warn;
    env.smtpHost = saved.host; env.smtpPass = saved.pass;
  }
});
