// J2: an AI writes the explanations and check questions of a learning-path draft. Every model here is a fake client:
// nothing is sent anywhere, and no paid API is called.
import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { applyProse, buildProseMessages, renderSentence, unknownReference, knownThings, verifyProse, writeProse } from "../src/domain/onboarding/prose.ts";
import { LlmError } from "../src/domain/architecture/llm/types.ts";
import { OnboardingProseService, proseFacts } from "../src/infrastructure/services/OnboardingProseService.ts";
import { OnboardingGuideService } from "../src/infrastructure/services/OnboardingGuideService.ts";
import { AiCreditService } from "../src/infrastructure/services/AiCreditService.ts";
import { LlmRunService } from "../src/infrastructure/services/LlmRunService.ts";
import { LlmModelRegistry } from "../src/infrastructure/llm/registry.ts";
import { AppError } from "../src/shared/errors/AppError.ts";

const HASH = "0d0d4449c1a2b3c4d5e6f708192a3b4c5d6e7f80";
const FACTS = {
  workspaceName: "acme-api",
  components: [
    { id: "orders", name: "Orders", fileCount: 3, files: ["src/orders/service.ts", "src/orders/repo.ts", "src/orders/routes.ts"], dependsOn: [{ name: "Billing", imports: 4 }], usedBy: [], decisions: ["Use a queue"], changes: [{ hash: "0d0d444", title: "One sales module" }] },
    { id: "billing", name: "Billing", fileCount: 2, files: ["src/billing/invoice.ts", "src/billing/tax.ts"], dependsOn: [], usedBy: [{ name: "Orders", imports: 4 }], decisions: [], changes: [] },
  ],
  allFiles: ["src/orders/service.ts", "src/orders/repo.ts", "src/orders/routes.ts", "src/billing/invoice.ts", "src/billing/tax.ts"],
  commits: [HASH],
};

const answer = {
  components: [
    {
      componentId: "orders",
      sentences: [
        { text: "[[Orders]] takes orders through `src/orders/routes.ts` and stores them with `src/orders/repo.ts`.", label: "FACT" },
        { text: "It calls [[Billing]] four times, probably to create invoices.", label: "INFERENCE" },
        { text: "Its rules live in `src/orders/validation.ts`.", label: "FACT" },
        { text: "The [[Payments]] component settles the money.", label: "INFERENCE" },
        { text: "Commit 0d0d444 merged the sales code into it.", label: "FACT" },
        { text: "Commit 1a2b3c4d changed its routes.", label: "FACT" },
        { text: "Start with service.ts, then look at src/orders/handlers/create.ts.", label: "INFERENCE" },
        { text: "Why orders are not cancelled automatically is not clear.", label: "UNKNOWN" },
        { text: "No label here." },
      ],
      question: { prompt: "Which component does Orders call?", options: ["Billing", "Gateway", "Users"], correctIndex: 0, explanation: "Orders imports Billing 4 times." },
    },
    {
      componentId: "billing",
      sentences: [{ text: "[[Billing]] has two files: `src/billing/invoice.ts` and `src/billing/tax.ts`.", label: "FACT" }],
      question: { prompt: "Where are taxes computed?", options: ["`src/billing/tax.ts`", "`src/billing/vat.ts`"], correctIndex: 0, explanation: "" },
    },
    { componentId: "ghost", sentences: [{ text: "A component nobody drew.", label: "FACT" }], question: null },
  ],
};

// ── The checks ──────────────────────────────────────────────────────────────────────────────────────────────────────

test("a sentence naming a file, a component or a commit that does not exist is dropped; the rest is kept with its label", () => {
  const { ok, value } = verifyProse(answer, FACTS);
  assert.equal(ok, true);
  const orders = value.components.find(c => c.componentId === "orders");
  assert.deepEqual(orders.sentences.map(s => [s.label, s.text.slice(0, 24)]), [
    ["FACT", "[[Orders]] takes orders t"],
    ["INFERENCE", "It calls [[Billing]] four"],
    ["FACT", "Commit 0d0d444 merged the"],
    ["UNKNOWN", "Why orders are not cance"],
  ].map(([l, t]) => [l, t.slice(0, 24)]));
  const reasons = value.dropped.map(d => [d.code, d.componentId]);
  assert.deepEqual(reasons, [
    ["P003", "orders"], // src/orders/validation.ts
    ["P004", "orders"], // [[Payments]]
    ["P005", "orders"], // 1a2b3c4d
    ["P003", "orders"], // src/orders/handlers/create.ts
    ["P006", "orders"], // no label
    ["P003", "billing"], // the question names src/billing/vat.ts
    ["P002", "ghost"],
  ]);
  assert.match(value.dropped[0].message, /src\/orders\/validation\.ts/);
  assert.equal(value.components.find(c => c.componentId === "billing").question, null, "a question naming a missing file is dropped");
  assert.equal(orders.question.options[orders.question.correctIndex], "Billing");
});

test("what counts as naming something: backticked or bare paths, file names, [[components]] and hashes with a digit", () => {
  const known = knownThings(FACTS);
  assert.equal(unknownReference("Read `src/orders/` first, then `service.ts`.", known), null, "a known folder and a known file name");
  assert.equal(unknownReference("See https://example.com/docs/page for more.", known), null, "a URL is not a file");
  assert.equal(unknownReference("It handles 3/4 of the requests.", known), null);
  assert.equal(unknownReference("The word accede and the number 12345678 are not hashes.", known), null);
  assert.deepEqual(unknownReference("Open src/legacy/old.ts.", known), { code: "P003", what: "src/legacy/old.ts" });
  assert.deepEqual(unknownReference("Open helpers.ts.", known), { code: "P003", what: "helpers.ts" });
  assert.deepEqual(unknownReference("Ask [[Search]].", known), { code: "P004", what: "Search" });
  assert.equal(unknownReference("Ask [[billing]].", known), null, "component names are matched without case");
  assert.deepEqual(unknownReference("Since abc1234 it is split.", known), { code: "P005", what: "abc1234" });
});

test("an answer that is not the expected object is not usable at all", () => {
  for (const raw of [undefined, "text", { components: "no" }, { components: [{ sentences: [] }] }]) {
    const checked = verifyProse(raw, FACTS);
    assert.equal(checked.ok, false);
    assert.equal(checked.issues[0].code, "P001");
  }
});

test("a malformed question is dropped and reported, the sentences stay", () => {
  const bad = { components: [{ componentId: "billing", sentences: [{ text: "Billing makes invoices.", label: "FACT" }], question: { prompt: "?", options: ["Yes", "yes"], correctIndex: 0, explanation: "" } }] };
  const { value } = verifyProse(bad, FACTS);
  assert.equal(value.components[0].sentences.length, 1);
  assert.equal(value.components[0].question, null);
  assert.equal(value.dropped[0].code, "P007");
});

// ── The prompt and the request ──────────────────────────────────────────────────────────────────────────────────────

test("the prompt carries metadata only and asks for labelled sentences in the draft's language", () => {
  const messages = buildProseMessages(FACTS, "vi");
  const all = messages.map(m => m.content).join("\n");
  assert.match(all, /Write in Vietnamese/);
  for (const label of ["FACT", "INFERENCE", "UNKNOWN"]) assert.match(all, new RegExp(label));
  const user = JSON.parse(messages[1].content);
  assert.deepEqual(Object.keys(user.components[0]).sort(), ["componentId", "confirmedChanges", "decisions", "dependsOn", "files", "name", "sampleFiles", "usedBy"]);
});

const client = (replies, calls = []) => ({
  info: { provider: "test", model: "fake-model", host: "gpu.local", external: false },
  async complete(messages, options) {
    calls.push(messages);
    options.onUsage?.({ inputTokens: 100, outputTokens: 50, estimated: false }, 7);
    const next = replies.shift();
    if (next instanceof Error) throw next;
    return next;
  },
});

test("a malformed answer is asked for once more; a fatal provider error stops at once", async () => {
  const calls = [];
  const ok = await writeProse({ client: client(["not json", "```json\n" + JSON.stringify(answer) + "\n```"], calls), facts: FACTS, language: "en" });
  assert.equal(ok.accepted, true);
  assert.equal(ok.attempts.length, 2);
  assert.equal(ok.usage.totalTokens, 300);
  assert.match(calls[1].at(-1).content, /could not be used/);

  const fatal = await writeProse({ client: client([new LlmError("auth", "bad key"), JSON.stringify(answer)]), facts: FACTS, language: "en" });
  assert.equal(fatal.accepted, false);
  assert.equal(fatal.attempts.length, 1);
  assert.match(fatal.failure, /auth/);
});

// ── Into the draft ──────────────────────────────────────────────────────────────────────────────────────────────────

const draft = () => ({
  title: "Getting started in acme-api", description: "A first path.", skippedComponents: [], droppedSteps: 0,
  steps: [
    { kind: "component", componentId: "billing", title: "Read Billing", body: "2 files." },
    { kind: "component", componentId: "orders", title: "Read Orders", body: "3 files. It relies on Billing." },
    { kind: "adr", adrId: "adr-1", title: "Decision: Use a queue", body: "" },
  ],
});

test("the sentences go above the facts of each component step, labelled, and the question follows as its own step", () => {
  const { value } = verifyProse(answer, FACTS);
  const out = applyProse(draft(), value, new Map([["orders", "Orders"], ["billing", "Billing"]]), "en", "fake-model");
  assert.deepEqual(out.steps.map(s => s.kind), ["component", "component", "question", "adr"]);
  const orders = out.steps[1];
  assert.match(orders.body, /^\[FACT\] Orders takes orders/, "component names lose their brackets");
  assert.match(orders.body, /\[INFERENCE\] It calls Billing four times/);
  assert.match(orders.body, /\[UNKNOWN\] Why orders/);
  assert.match(orders.body, /Written by AI \(fake-model\)\. FACT: .*INFERENCE: a guess to check/);
  assert.match(orders.body, /3 files\. It relies on Billing\.$/, "the facts the draft had stay");
  assert.doesNotMatch(orders.body, /validation\.ts|Payments|1a2b3c4d/);
  assert.equal(out.steps[2].title, "Check: Orders");
  assert.deepEqual(out.steps[2].question.options, ["Billing", "Gateway", "Users"]);
  assert.equal(renderSentence({ label: "INFERENCE", text: "Ask [[Billing]]." }), "[INFERENCE] Ask Billing.");
});

test("questions that do not fit under the step limit are counted as dropped", () => {
  const { value } = verifyProse(answer, FACTS);
  const full = draft();
  full.steps = Array.from({ length: 50 }, (_, i) => ({ kind: "component", componentId: i === 49 ? "orders" : `c${i}`, title: `Read ${i}`, body: "" }));
  const out = applyProse(full, value, new Map(), "vi", "m");
  assert.equal(out.steps.length, 50);
  assert.equal(out.droppedSteps, 1);
  assert.match(out.steps[49].body, /Do AI viết \(m\)/);
});

// ── The service ─────────────────────────────────────────────────────────────────────────────────────────────────────

const PROJECT = "6c0000000000000000000001";
const serviceFacts = {
  workspaceName: "acme-api",
  components: [
    { id: "orders", name: "Orders", files: ["src/orders/service.ts", "src/orders/repo.ts", "src/orders/routes.ts"] },
    { id: "billing", name: "Billing", files: ["src/billing/invoice.ts", "src/billing/tax.ts"] },
    { id: "ui", name: "UI", files: [] },
  ],
  dependencies: [{ from: "orders", to: "billing", imports: 4 }],
  hotspots: null, hotspotsUnavailable: "no-clone", unmappedFiles: 0,
  decisions: [{ id: "adr-1", title: "Use a queue", status: "Accepted", componentIds: ["orders"] }],
  changes: [],
  snapshot: { id: "snap", hash: "abc1234", version: "v1", date: "2026-03-01T00:00:00.000Z" },
};

function stubService(t, { replies, credit = true }) {
  const calls = [];
  const runs = [];
  t.mock.method(AiCreditService, "assertAvailable", async () => { if (!credit) throw new AppError(402, "AI_CREDIT_EXHAUSTED", "No AI credit left."); });
  t.mock.method(LlmModelRegistry, "resolveForProject", async (projectId, modelId) => {
    calls.push(["resolve", projectId, modelId]);
    return { client: client(replies, calls), modelId: "m1", modelKey: "fake", pricing: null, capability: { displayName: "Fake model" }, access: "metadata" };
  });
  t.mock.method(OnboardingGuideService, "draftFacts", async () => structuredClone(serviceFacts));
  t.mock.method(LlmRunService, "recordChat", async run => { runs.push(run); return null; });
  return { calls, runs };
}

test("the service asks the project's model, records the run for the AI credit, and returns a draft the mentor still has to save", async t => {
  const { calls, runs } = stubService(t, { replies: [JSON.stringify(answer)] });
  const out = await OnboardingProseService.write(PROJECT, "mentor", { language: "en", modelId: "m1" });
  assert.deepEqual(calls[0], ["resolve", PROJECT, "m1"]);
  assert.equal(runs.length, 1);
  assert.deepEqual([runs[0].mode, runs[0].status, runs[0].userId, runs[0].usage.totalTokens], ["path-draft", "accepted", "mentor", 150]);
  assert.equal(out.ai.model, "Fake model");
  assert.deepEqual(out.ai.labels, { FACT: 2, INFERENCE: 1, UNKNOWN: 1 }, "the sentence about 0d0d444 is dropped: this workspace has no such commit");
  assert.ok(out.ai.dropped.some(d => d.code === "P005"));
  assert.ok(out.ai.dropped.some(d => d.code === "P003" && /validation\.ts/.test(d.reason)));
  assert.ok(out.steps.some(s => s.kind === "question"));
  const sent = JSON.parse(calls[1][1].content);
  assert.deepEqual(sent.components.map(c => c.componentId), ["billing", "orders"], "components without files are not sent");
});

test("without AI credit the model is never asked; an unusable answer is still recorded, then refused", async t => {
  const none = stubService(t, { replies: [JSON.stringify(answer)], credit: false });
  await assert.rejects(OnboardingProseService.write(PROJECT, "mentor", { language: "en" }), error => error.statusCode === 402);
  assert.equal(none.calls.length, 0);
  t.mock.restoreAll();

  const broken = stubService(t, { replies: ["nope", "still nope"] });
  await assert.rejects(OnboardingProseService.write(PROJECT, "mentor", { language: "vi" }), /no usable answer/);
  assert.equal(broken.runs[0].status, "failed");
  t.mock.restoreAll();

  stubService(t, { replies: [new LlmError("auth", "account 77 at internal.host")] });
  await assert.rejects(OnboardingProseService.write(PROJECT, "mentor", { language: "en" }), e => e.statusCode === 503 && e.code === "AI_UNAVAILABLE" && !/77|internal/.test(e.message));
});

test("the facts sent are the draft's components in its order, with their decisions, dependencies and the commits a sentence may name", () => {
  const facts = proseFacts({ ...serviceFacts, changes: [{ commit: { hash: "0d0d444", fullHash: HASH, title: "One sales module" }, componentIds: ["orders"] }] }, ["orders", "billing", "ui"]);
  assert.deepEqual(facts.components.map(c => c.id), ["orders", "billing"]);
  assert.deepEqual(facts.components[0].decisions, ["Use a queue"]);
  assert.deepEqual(facts.components[0].dependsOn, [{ name: "Billing", imports: 4 }]);
  assert.deepEqual(facts.components[1].usedBy, [{ name: "Orders", imports: 4 }]);
  assert.deepEqual(facts.commits, [HASH, "abc1234"]);
});
