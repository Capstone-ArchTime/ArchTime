// RQ2 scoring gives no rate for a part of the claims: a row that is missing, empty or cannot be read stops it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { buildSheets, finalVerdicts, metricsOf, pendingClaims, postProcess, renderReport, sheetProblems, toCsv } from "../src/domain/evaluation/rq2.ts";

const mined = h => "a1b2c3d4e5".startsWith(h);
const answer = (questionId, condition, raw, answerable = true) => {
  const { text, check } = postProcess(condition, raw, mined);
  return { repo: "r", questionId, question: questionId, answerable, expected: "x", condition, run: 1, model: "m", text, raw, check, validCitations: ["a1b2c3d"], usage: null, latencyMs: 1, askedAt: "" };
};
const answers = [
  answer("Q1", "C2", "[FACT] The cache came in `a1b2c3d` early.\n[FACT] It replaced Redis for good."),
  answer("Q9", "C1", "The data does not say why. Nobody wrote it down here.", false),
];
const s = buildSheets(answers, "seed");
const claims = verdict => s.claimKey.map((k, i) => ({ claim_id: k.claim_id, claim: "c", citations: "", verdict: typeof verdict === "function" ? verdict(i) : verdict }));
const marks = (change = {}) => s.answerKey.map(k => ({ answer_id: k.answer_id, refusal: k.answerable ? "no" : "yes", coverage: k.answerable ? "yes" : "", ...(k.answerable ? change : {}) }));
const problems = (a, b, x = marks(), y = marks(), adjudicated) => sheetProblems({ claimKey: s.claimKey, answerKey: s.answerKey, claims: [{ name: "a", rows: a }, { name: "b", rows: b }], answers: [{ name: "ax", rows: x }, { name: "bx", rows: y }], adjudicated }).map(p => `${p.sheet}: ${p.problem}`);

test("complete sheets have no problem; coverage may be empty only where there is no answer to cover", () => {
  assert.equal(s.claimKey.length, 4);
  assert.deepEqual(problems(claims("S"), claims("Supported")), []);
});

test("an empty or misspelt verdict, a missing, doubled or unknown row is named, not left out of the rates", () => {
  const good = claims("S");
  assert.deepEqual(problems(claims(i => i === 0 ? "" : i === 1 ? "Suported" : "S"), good), ["a: verdict is empty", 'a: verdict "Suported" cannot be read (S, C or N)']);
  assert.deepEqual(problems(good, good.slice(1)), ["b: row is missing"]);
  assert.deepEqual(problems(good, [...good, good[0]]), ["b: is there more than once"]);
  assert.deepEqual(problems([...good, { claim_id: "c000", verdict: "S" }], good), ["a: is not in the key of this run"]);
});

test("refusal and coverage have to be there too", () => {
  const good = claims("S");
  assert.deepEqual(problems(good, good, marks({ refusal: "" })), ["ax: refusal is empty"]);
  assert.deepEqual(problems(good, good, marks(), marks({ coverage: "mostly" })), ['bx: coverage "mostly" cannot be read (yes, partial or no)']);
  assert.deepEqual(problems(good, good, marks().slice(1)), ["ax: row is missing"]);
});

test("every claim without a final verdict is pending, and there is no report while one is", () => {
  const a = claims(i => i === 0 ? "" : "S"), b = claims(i => i === 1 ? "C" : "S");
  const pending = pendingClaims(s.claimKey, finalVerdicts(a, b));
  assert.deepEqual(pending, [s.claimKey[0].claim_id, s.claimKey[1].claim_id].sort(), "the empty one as well as the disputed one");
  assert.throws(() => renderReport({ metrics: [], agreement: { claims: null, refusal: null, disagreements: [] }, pending: pending.length, models: [], repos: [] }), /2 claims have no final verdict/);
});

test("FACT precision is given for the labels the reader saw and for those the model wrote", () => {
  const verdicts = new Map(s.claimKey.map(k => [k.claim_id, k.label === "FACT" ? "S" : "N"]));
  const input = { claimKey: s.claimKey, verdicts, answerKey: s.answerKey, answerSheets: [marks(), marks()] };
  const c2 = metricsOf(input).find(m => m.condition === "C2");
  assert.deepEqual([c2.factPrecision, c2.factClaims, c2.modelFactPrecision, c2.modelFactClaims], [1, 1, 0.5, 2]);
  const old = metricsOf({ ...input, claimKey: s.claimKey.map(({ modelLabel, ...k }) => k) }).find(m => m.condition === "C2");
  assert.deepEqual([old.factPrecision, old.modelFactPrecision, old.modelFactClaims], [1, null, null], "keys made before have no such label, and none is guessed");
});

test("the score command stops with a list and writes no report, then writes one when the sheets are complete", () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "rq2-"));
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true }); fs.writeFileSync(path.join(out, file), text); };
  const sheet = (name, rows, marked) => { write(`sheets/claims.${name}.csv`, toCsv(rows, ["claim_id", "claim", "citations", "verdict"])); write(`sheets/answers.${name}.csv`, toCsv(marked, ["answer_id", "refusal", "coverage"])); };
  const score = () => spawnSync(process.execPath, ["--import", "tsx", "scripts/rq2.ts", "score", "--a", "an", "--b", "binh", "--out", out], { encoding: "utf8", env: { ...process.env, MONGODB_URI: "mongodb://127.0.0.1:1/none" } });
  try {
    answers.forEach((a, i) => write(`answers/${i}.json`, JSON.stringify(a)));
    write("keys/claims.json", JSON.stringify(s.claimKey)); write("keys/answers.json", JSON.stringify(s.answerKey));
    sheet("an", claims(i => i === 0 ? "" : i === 1 ? "Suported" : "S"), marks()); sheet("binh", claims("S"), marks());
    const stopped = score();
    assert.equal(stopped.status, 1);
    assert.match(stopped.stderr, /2 problem\(s\) in the sheets/);
    assert.match(fs.readFileSync(path.join(out, "sheets/incomplete.csv"), "utf8"), /Suported/);
    assert.equal(fs.existsSync(path.join(out, "report.md")), false);
    sheet("an", claims(i => i === 0 ? "C" : "S"), marks());
    const disputed = score();
    assert.equal(disputed.status, 1);
    assert.match(disputed.stderr, /1 claims need adjudication/);
    assert.equal(fs.existsSync(path.join(out, "report.md")), false);
    write("sheets/claims.adjudicated.csv", toCsv([{ claim_id: s.claimKey[0].claim_id, verdict: "C" }], ["claim_id", "verdict"]));
    const done = score();
    assert.equal(done.status, 0, done.stderr);
    const report = fs.readFileSync(path.join(out, "report.md"), "utf8");
    assert.match(report, /still without a final verdict: 0/);
    assert.match(report, /labels as the model wrote them/);
    assert.equal(fs.existsSync(path.join(out, "sheets/incomplete.csv")), false);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});
