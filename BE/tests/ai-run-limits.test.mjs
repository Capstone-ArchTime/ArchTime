// What an AI run uses is recorded once, however the question ends, and the month's limit on unpriced runs holds when many start at once,
// in one server process or in several. Uses a MongoDB on this computer and a provider made up here.
import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { ProjectChatUseCase } from "../src/application/use-cases/llm/ProjectChatUseCase.ts";
import { ExplainFindingUseCase } from "../src/application/use-cases/conformance/ConformanceUseCases.ts";
import { LlmError } from "../src/domain/architecture/llm/types.ts";
import { RunSlotsModel, SpaceAccountModel } from "../src/infrastructure/database/models/BillingModels.ts";
import { LlmRunModel } from "../src/infrastructure/database/models/LlmRunModel.ts";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { AiCreditService } from "../src/infrastructure/services/AiCreditService.ts";
import { LlmRunService } from "../src/infrastructure/services/LlmRunService.ts";

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017", dbName = `archtime_test_runs_${randomUUID().slice(0, 8)}`;
const OWNER = "64f1a2b3c4d5e6f7a8b9c0d1", LIMITED = { code: "AI_UNPRICED_LIMIT", statusCode: 402 };
let unavailable = null, project;
const need = t => { if (unavailable) t.skip(unavailable); return !unavailable; };
before(async () => {
  try { await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 }); } catch (error) { unavailable = `MongoDB is not usable: ${error.message}`; return; }
  project = await ProjectModel.create({ name: "p", repoUrl: "https://github.com/a/b", visibility: "public", userId: OWNER });
});
after(async () => { if (!unavailable) await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
const model = (pricing = null, complete = async () => "", external = true) => ({ modelId: null, modelKey: "k", access: "metadata", pricing, client: { info: { provider: "gemini", model: "m", host: "h", external }, complete } });
const limit = async (value, run) => { process.env.AI_UNPRICED_MONTHLY_RUNS = value; try { return await run(); } finally { delete process.env.AI_UNPRICED_MONTHLY_RUNS; await Promise.all([RunSlotsModel.deleteMany({}), LlmRunModel.deleteMany({}), SpaceAccountModel.deleteMany({})]); } };
const USAGE = { inputTokens: 1000, outputTokens: 1000, estimated: false }, PRICE = { inputPerMTok: 1, outputPerMTok: 1, currency: "USD" };
const space = { kind: "personal", userId: OWNER };

/** The mentor on `model`, recording as the server does. */
const mentor = (m, over = {}) => new ProjectChatUseCase({ assertCanAppend: async () => {}, append: async () => ({ id: "c", title: "t" }) }, { record: input => LlmRunService.recordChat(input) }, { among: async () => [] }, { today: async () => 0 }, {
  data: { recentSnapshots: async () => [], countSnapshots: async () => 0, recentEvidences: async () => [], countEvidences: async () => 0, latestGraph: async () => null, mappings: async () => [], mappedSnapshots: async () => [], topChanges: async () => [], ...over },
  credits: { assertAvailable: async () => {}, holdRun: (id, x) => AiCreditService.holdRun(id, x) }, models: { resolveForProject: async () => m },
});
const ask = (use, signal, question = "What changed?") => use.execute({ project: { id: project.id, name: "P", repoUrl: "https://github.com/a/b" }, userId: randomUUID(), messages: [{ role: "user", content: question }], signal });

test("places are taken one by one however many runs start at once, in one process and in several", async t => {
  if (!need(t)) return;
  await limit("5", async () => {
    await LlmRunModel.collection.insertOne({ projectId: project.id, purpose: "user", createdAt: new Date(), usage: { totalTokens: 9 }, cost: { amount: 0, priced: false } });
    const servers = Array.from({ length: 3 }, () => fork(fileURLToPath(new URL("./fixtures/hold-runs.mjs", import.meta.url)), [uri, dbName, project.id, "8"], { execArgv: ["--import", "tsx"] }));
    try {
      const next = child => new Promise((resolve, reject) => { child.once("message", resolve); child.once("exit", code => reject(new Error(`ended: ${code}`))); });
      await Promise.all(servers.map(next));
      const answers = servers.map(next); servers.forEach(s => s.send("go"));
      const said = await Promise.all(answers);
      assert.deepEqual(said.flatMap(s => s.other), []);
      assert.equal(said.reduce((n, s) => n + s.got, 0), 4, "one of five is used already"); assert.equal(said.reduce((n, s) => n + s.refused, 0), 20);
      await assert.rejects(AiCreditService.assertPriced(project.id, model()), LIMITED);
    } finally { servers.forEach(s => s.kill()); }
    // Those servers are gone without giving anything back. Their places are free again after a while, not for ever.
    await RunSlotsModel.updateOne({}, { $set: { "slots.$[].until": new Date(Date.now() - 1) } });
    const release = await AiCreditService.holdRun(project.id, model());
    assert.equal((await RunSlotsModel.findOne().lean()).slots.length, 1);
    await release(); await release();
    assert.equal((await RunSlotsModel.findOne().lean()).slots.length, 0);
  });
});

test("models with a price, free ones and local ones need no place, and a mistyped limit does not stop them", async t => {
  if (!need(t)) return;
  for (const value of ["0", "ten"]) await limit(value, async () => {
    for (const fine of [model(PRICE), model({ inputPerMTok: 0, outputPerMTok: 0, currency: "USD", free: true }), model(null, undefined, false)]) { await AiCreditService.assertPriced(project.id, fine); await (await AiCreditService.holdRun(project.id, fine))(); }
    assert.equal(await RunSlotsModel.countDocuments(), 0);
  });
  await limit("0", () => assert.rejects(AiCreditService.holdRun(project.id, model()), LIMITED));
});

test("twelve questions at once with three places left: three are answered, and no place stays taken by an error, a stop or a refusal", async t => {
  if (!need(t)) return;
  await limit("3", async () => {
    let asked = 0;
    const use = mentor(model(null, async (_m, o) => { asked++; await new Promise(r => setTimeout(r, 40)); o.onUsage(USAGE, 5); return "[INFERENCE] Nothing."; }));
    const done = await Promise.allSettled(Array.from({ length: 12 }, () => ask(use)));
    assert.deepEqual([asked, done.filter(d => d.status === "fulfilled").length, done.filter(d => d.reason?.code === "AI_UNPRICED_LIMIT").length], [3, 3, 9]);
    assert.equal(await AiCreditService.unpricedThisMonth(space), 3); assert.equal((await RunSlotsModel.findOne().lean()).slots.length, 0);
  });
  await limit("1", async () => {
    const gone = new AbortController();
    const stopped = mentor(model(null, async () => { gone.abort(); throw new LlmError("other", "cancelled"); }));
    await assert.rejects(ask(stopped, gone.signal), { statusCode: 499 });
    await assert.rejects(ask(mentor(model(null, async () => { throw new LlmError("network", "x"); }))));
    await assert.rejects(ask(mentor(model(), { mappings: async () => { throw new Error("the data could not be read"); } })));
    assert.equal(await AiCreditService.unpricedThisMonth(space), 0, "nothing was used");
    await ask(mentor(model(null, async (_m, o) => { o.onUsage(USAGE, 5); return "[INFERENCE] Nothing."; })));
    await assert.rejects(ask(mentor(model())), LIMITED);
  });
});

test("a question that is stopped after the provider answered is recorded and charged once, with every request of it", async t => {
  if (!need(t)) return;
  const change = (hash, date, added) => ({ hash, date, added, removed: 0, title: "t" }), A = change("aaaa111", "2025-01-10", 9), C = change("cccc333", "2025-03-10", 2);
  const changes = { changeHistory: async () => ({ basis: "resolved", total: 2, removing: 0, newest: [C, A], oldest: A, largest: A, lastRemoval: null, head: C, start: A }) };
  const cases = [
    ["during the second request", 2, (n, stop) => { if (n === 2) stop(); }, "The latest architectural change was `aaaa111`.", 2],
    ["right after the only answer", 1, (_n, stop) => stop(), "[INFERENCE] Nothing.", 1],
  ];
  for (const [when, requests, on, answer, times] of cases) await limit("9", async () => {
    const gone = new AbortController(); let n = 0;
    const use = mentor(model(PRICE, async (_m, o) => { n++; o.onUsage(USAGE, 5); on(n, () => gone.abort()); return answer; }), changes);
    await assert.rejects(ask(use, gone.signal, "What was the latest architectural change?"), { statusCode: 499 });
    const runs = await LlmRunModel.find().lean();
    assert.deepEqual([n, runs.length, runs[0]?.usage.totalTokens, runs[0]?.status], [requests, 1, 2000 * times, "accepted"], when);
    assert.equal(Math.round((await AiCreditService.usedThisMonth(space)) * 1e6), 2000 * times, when);
    const account = await SpaceAccountModel.findOne().lean(), settings = await AiCreditService.settings();
    assert.ok(Math.abs(account.monthUsedCredits - 0.002 * times / settings.creditUnitUsd) < 1e-6, `${when}: charged once`);
  });
  await limit("9", async () => {
    const gone = new AbortController();
    await assert.rejects(ask(mentor(model(PRICE, async () => { gone.abort(); throw new LlmError("other", "cancelled"); })), gone.signal), { statusCode: 499 });
    assert.equal(await LlmRunModel.countDocuments(), 0, "no answer, no record");
  });
});

test("an explanation gives its place back once it is recorded, and when it fails", async () => {
  const finding = { id: "f", ruleId: "r", kind: "dependency", title: "t", files: [], evidence: [] };
  for (const fails of [false, true]) {
    const order = [];
    const use = new ExplainFindingUseCase({ findById: async () => finding, setExplanation: async () => finding }, { findByProjectId: async () => { return null; } },
      async () => ({ client: { info: { model: "m" }, complete: async () => { if (fails) throw new LlmError("network", "x"); return "It is so."; } }, record: async () => { order.push("recorded"); }, release: async () => { order.push("released"); } }));
    await use.execute({ projectId: "p", findingId: "f", userId: "u" }).catch(() => {});
    assert.equal(order.at(-1), "released"); assert.equal(order.filter(o => o === "released").length, 1);
  }
});

test("the server does not start with a limit it cannot read, and says which setting it is", async () => {
  const child = spawn(process.execPath, ["--import", "tsx", "src/server.ts"], { cwd: fileURLToPath(new URL("..", import.meta.url)), env: { ...process.env, AI_UNPRICED_MONTHLY_RUNS: "1,000", MONGODB_URI: "mongodb://127.0.0.1:1/never", PORT: "0" } });
  let said = ""; child.stderr.on("data", d => { said += d; });
  assert.equal(await new Promise(r => child.once("close", r)), 1);
  assert.match(said, /AI_UNPRICED_MONTHLY_RUNS must be a whole number/);
});
