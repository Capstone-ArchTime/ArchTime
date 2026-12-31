import "./setup-env.mjs";
// What a refinement asks for, what it says is wrong with an answer, and how it asks again. No database, a stand-in for the model.
import test from "node:test";
import assert from "node:assert/strict";
import { planRefinement, refineMapping } from "../src/domain/architecture/llm/refine.ts";
import { answerSchema, buildMessages, retryMessages } from "../src/domain/architecture/llm/prompt.ts";
import { DEFAULT_REFINE_OPTIONS } from "../src/domain/architecture/llm/types.ts";
import { expandDelta, verifyNaming } from "../src/domain/architecture/llm/verify.ts";
import { compareGroupings, groupingChanges } from "../src/domain/architecture/changes.ts";
import { buildRun } from "../src/infrastructure/services/LlmRunService.ts";

/** `sizes[i]` files in cluster i, each linked to the first of its cluster. */
const inputOf = sizes => {
  const groups = sizes.map((n, c) => Array.from({ length: n }, (_, i) => `src/m${String(c).padStart(2, "0")}/f${String(i).padStart(2, "0")}.ts`));
  return {
    files: groups.flat(), edges: groups.flatMap(g => g.slice(1).map(f => ({ source: f, target: g[0] }))),
    initial: groups.map((memberIds, i) => ({ id: `g${i}`, name: `Group ${i}`, role: "other", label: "UNKNOWN", description: "", memberIds })),
  };
};
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const entries = n => Array.from({ length: n }, (_, i) => ({ cluster: `c${i}`, name: `Part ${LETTERS[i]}`, role: "service", description: "One thing." }));
const delta = (n, moves = []) => JSON.stringify({ clusters: entries(n), newClusters: [], moves });
const model = answers => { const m = { asked: [], options: [], info: { provider: "test", model: "m", host: "h", external: false }, async complete(messages, options) { m.asked.push(messages); m.options.push(options); return answers[Math.min(m.asked.length, answers.length) - 1]; } }; return m; };
const textOf = messages => messages.map(m => m.content).join("\n");

test("files are regrouped only where an answer that passes can exist; the forecast and the run agree on it", async () => {
  for (const [sizes, mode, reason] of [
    [[2, 2, 2], "name-only", { kind: "too-few-files", files: 6, minFiles: 16 }],
    [[2, 2, 2, 2, 2, 2, 2, 1], "name-only", { kind: "too-few-files", files: 15, minFiles: 16 }],
    [Array(8).fill(2), "refine", null],
    [[4, 3, 3, 3, 3], "name-only", { kind: "few-clusters", clusters: 5, minComponents: 8 }],
    [[10, 10, 10, 10, 10, 10, 10], "name-only", { kind: "few-clusters", clusters: 7, minComponents: 8 }],
    [Array(9).fill(4), "refine", null],
  ]) {
    const input = inputOf(sizes), plan = planRefinement(input), at = sizes.join("+");
    assert.deepEqual([plan.mode, plan.reason], [mode, reason], at);
    const client = model([mode === "refine" ? delta(sizes.length) : JSON.stringify({ components: entries(sizes.length) })]);
    const { receipt, generator, components } = await refineMapping({ ...input, client });
    assert.deepEqual([receipt.mode, receipt.modeReason ?? null, receipt.accepted, generator, receipt.filesSent], [mode, reason, true, "cluster+llm", plan.filesSent], at);
    assert.deepEqual(components.map(c => c.memberIds), input.initial.map(c => c.memberIds), at);
    assert.equal(client.asked.length, 1, at);
  }
});

test("a request that does not fit the model asks for names, and says how much was needed", () => {
  const input = inputOf(Array(9).fill(4)), { tokens } = planRefinement(input), need = tokens.prompt + tokens.answer;
  assert.equal(planRefinement(input, { maxRequestTokens: need }).mode, "refine");
  assert.deepEqual(planRefinement(input, { maxRequestTokens: need - 1 }).reason, { kind: "request-limit", need, limit: need - 1 });
});

test("the schema and the example in words hold the model to the ids and sizes it was given", () => {
  const input = inputOf(Array(8).fill(2)), clusters = input.initial.map((c, i) => ({ id: `c${i}`, files: c.memberIds.map(f => input.files.indexOf(f)) }));
  const prompt = { mode: "refine", files: input.files, importance: input.files.map(() => 0), options: DEFAULT_REFINE_OPTIONS, clusters, edges: [] };
  const { clusters: named, moves } = answerSchema(prompt).properties;
  assert.deepEqual(named.items.properties.cluster.enum, clusters.map(c => c.id));
  assert.deepEqual(named.items.required, ["cluster", "name", "role", "description"]);
  assert.deepEqual([moves.items.properties.file.minimum, moves.items.properties.file.maximum], [0, 15]);
  assert.equal(moves.maxItems, 6, "the most files that may move");
  const words = textOf(buildMessages(prompt));
  assert.match(words, /exactly this JSON shape/); assert.match(words, /"cluster": "<cluster id>"/);
  const names = answerSchema({ ...prompt, mode: "name-only" }).properties.components;
  assert.deepEqual([names.minItems, names.maxItems], [8, 8]);
});

test("M001 names the field, once for all the entries that have the same problem", () => {
  const ctx = { fileCount: 16, clusters: Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, files: [2 * i, 2 * i + 1] })) };
  const say = raw => expandDelta(raw, ctx).issues.map(i => [i.code, i.message, i.count ?? 1]);
  const renamed = entries(8).map(({ cluster, ...rest }) => ({ id: cluster, ...rest }));
  assert.deepEqual(say({ clusters: renamed, newClusters: [], moves: [] }), [["M001", 'clusters[0]-[7] (8 entries): "cluster" is missing; unexpected "id".', 8]]);
  const mixed = entries(8); mixed[2] = ["c2", "Part C", "service", "One."]; mixed[5] = { ...mixed[5], name: 5 };
  assert.deepEqual(say({ clusters: mixed, newClusters: [], moves: [{ file: "3", to: "c1" }] }), [
    ["M001", 'clusters[2]: a list, but an object with the keys "cluster", "name", "role", "description" is needed.', 1],
    ["M001", 'clusters[5]: "name" must be text.', 1],
    ["M001", 'moves[0]: "file" must be a number.', 1],
  ]);
  assert.match(verifyNaming({ components: entries(3).map(({ role, ...rest }) => rest) }, { clusterIds: ["c0", "c1", "c2"] }).issues[0].message, /"role" is missing/);
  assert.equal(expandDelta({ clusters: entries(8), newClusters: [], moves: [] }, ctx).ok, true);
});

test("the same wrong answer twice is not asked for in the same way a third time", async () => {
  const input = inputOf(Array(8).fill(2)), client = model(["{}", "{}", delta(8)]);
  const { receipt } = await refineMapping({ ...input, client });
  assert.deepEqual([receipt.accepted, receipt.attempts.map(a => !!a.repeated)], [true, [false, true, false]]);
  const asked = client.asked.map(m => JSON.stringify(m));
  assert.equal(new Set(asked).size, 3, "no request is sent twice");
  assert.deepEqual(client.options.map(o => o.temperature ?? 0), [0, 0, 0.4]);
  assert.ok(client.asked[2].every(m => m.role !== "assistant"), "the third is the whole task again");
  const other = model(["{}", '{"clusters":[]}', delta(8)]);
  const changed = await refineMapping({ ...input, client: other });
  assert.ok(changed.receipt.attempts.every(a => !a.repeated)); assert.ok(other.options.every(o => !o.temperature));
});

test("a long wrong answer is told in a line and never cut in two; the task stays whole", () => {
  const task = [{ role: "system", content: "rules" }, { role: "user", content: "the whole task" }];
  const issues = Array.from({ length: 20 }, (_, i) => ({ code: "M001", message: `problem ${i}` }));
  const short = retryMessages(task, '{ "clusters": [] }', issues.slice(0, 1));
  assert.deepEqual(short.map(m => m.role), ["system", "user", "assistant", "user"]);
  assert.equal(short[2].content, '{"clusters":[]}');
  const answer = JSON.stringify({ clusters: Array.from({ length: 200 }, (_, i) => ({ id: `c${i}`, name: `UNIQUE-${i} ${"x".repeat(60)}` })), moves: [] });
  const long = retryMessages(task, answer, issues), words = textOf(long);
  assert.deepEqual(long.map(m => m.role), ["system", "user"]);
  assert.ok(long[1].content.startsWith("the whole task"));
  assert.match(words, /"clusters" \(200 entries\), "moves" \(0 entries\)/);
  assert.ok(!words.includes("UNIQUE-")); assert.match(words, /and 8 more problems/); assert.ok(words.length < 2000);
});

test("a run that did not pass is recorded with the number of problems of its last answer", async () => {
  const input = inputOf(Array(8).fill(2)), bad = JSON.stringify({ clusters: entries(8).map(({ cluster, ...rest }) => ({ id: cluster, ...rest })), newClusters: [], moves: [] });
  const { receipt, components } = await refineMapping({ ...input, client: model(["{}", "[]", bad]) });
  const run = buildRun({ projectId: "p", snapshotId: "s", purpose: "user", receipt, files: input.files, edges: input.edges, initial: input.initial, components, validation: { ok: true, issues: [] }, maxMoveRatio: 0.4, wallMs: 1, model: { modelId: null, modelKey: "env:m", pricing: null } });
  assert.equal(run.quality.errors, 8);
  assert.deepEqual(run.attempts.map(a => a.issues), [1, 1, 8]);
  assert.deepEqual(receipt.fallback, { code: "verification", retryable: false });
});

test("a comparison shows each moved file with what speaks for it, what was split, and what is gone", () => {
  const before = [{ id: "a", name: "A", memberIds: ["1", "2", "3", "4"] }, { id: "b", name: "B", memberIds: ["5", "6"] }, { id: "c", name: "C", memberIds: ["7"] }];
  const after = [{ id: "x", name: "A", role: "service", memberIds: ["1", "2", "3"] }, { id: "y", name: "Bee", role: "other", memberIds: ["4", "5", "6", "7"] }];
  const edges = [{ source: "4", target: "5" }, { source: "4", target: "1" }, { source: "2", target: "4" }];
  const c = compareGroupings(before, after, edges);
  assert.deepEqual([c.files, c.moved, c.supported, c.weaker, c.unsupported], [7, 2, 0, 1, 1]);
  assert.deepEqual(c.moves.map(m => [m.file, m.from, m.to, m.linksFrom, m.linksTo, m.support]), [["7", "C", "Bee", 0, 0, "unsupported"], ["4", "A", "Bee", 2, 1, "weaker"]]);
  assert.deepEqual([c.dropped, c.renamed], [[{ id: "c", name: "C", files: 1 }], [{ from: "B", to: "Bee" }]]);
  assert.deepEqual(c.components[1].from.map(f => [f.name, f.files]), [["B", 2], ["A", 1], ["C", 1]]);
  assert.equal(groupingChanges(before, before.map(b => ({ ...b, name: b.name + "!" })), edges).moved, 0, "a new name alone moves nothing");
});
