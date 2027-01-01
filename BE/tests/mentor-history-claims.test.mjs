// The latest, first and largest change are settled by the mined data, and no reason is given that no record states.
import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { confirmed, enforceClaimLabels, minedCommitMatcher } from "../src/domain/mentor/claimLabels.ts";
import { asksWhy, changesByDate, completeBare, correctChanges, missedChange, givesReason, statedReasons, whyRule, withoutGuessedReasons, wrongChanges } from "../src/domain/mentor/historyClaims.ts";
import { unknownFiles, withoutUnknownFiles } from "../src/application/use-cases/conformance/ConformanceUseCases.ts";
import { ProjectChatUseCase } from "../src/application/use-cases/llm/ProjectChatUseCase.ts";

const c = (hash, date, added, removed, title) => ({ hash, date: `${date}T00:00:00Z`, added, removed, title });
const A = c("aaaa111", "2025-01-10", 9, 0, "first parts"), B = c("bbbb222", "2025-02-10", 1, 4, "split the store"), C = c("cccc333", "2025-03-10", 2, 0, "add a report"), HEAD = c("dddd444", "2025-04-10", 0, 0, "fix a typo");
const H = { basis: "resolved", total: 3, removing: 1, newest: [C, B, A], oldest: A, largest: A, lastRemoval: B, head: { ...HEAD, files: 12 }, start: { ...A, files: 9 } };

test("changes are listed by date, apart from their size", () => {
  const text = changesByDate(H);
  assert.match(text, /newest first; showing 3 of 3.*\n- `cccc333` 2025-03-10 "add a report": \+2\/-0\n- `bbbb222`/);
  assert.match(text, /Most recent change of file dependencies: `cccc333`/); assert.match(text, /Largest change of file dependencies: `aaaa111`/);
  assert.match(text, /Newest mined commit: `dddd444` .*changed no file dependencies/);
  assert.match(text, /Source files: 9 at the oldest mined commit `aaaa111` 2025-01-10, 12 at the newest `dddd444`/);
  assert.match(changesByDate({ ...H, total: 0, newest: [], oldest: null, largest: null, lastRemoval: null }), /no mined commit changed/);
});

test("a wrong latest, first or largest change is found; right ones and narrower claims are left alone", () => {
  for (const [s, kind] of [
    ["The most recent architectural change was `aaaa111` on 2025-01-10.", "latest"], ["Lần thay đổi phụ thuộc gần đây nhất là commit `bbbb222`.", "latest"], ["Thay đổi kiến trúc gần nhất là `aaaa111`.", "latest"],
    ["The first dependency change was `cccc333`.", "first"], ["The largest dependency change is `cccc333`.", "largest"], ["The latest change that removed dependencies is `aaaa111`.", "removal"],
  ]) assert.deepEqual(wrongChanges(s, H).map(w => w.kind), [kind], s);
  for (const s of [
    "The most recent architectural change was `cccc333`.", "The latest change that removed dependencies is `bbbb222`.", "The latest commit is `dddd444`.", "The latest architectural change before March was `bbbb222`.",
    "Among the listed commits, the latest dependency change is `bbbb222`.", "The most recent dependency change in 2024 was `aaaa111`.", "`aaaa111` \"the latest dependency change\" added 9 dependencies.", "The latest change in component Store was `bbbb222` (dependencies).",
    "The newest commit `dddd444` changed no file dependencies.", "Commit mới nhất `dddd444` không thay đổi phụ thuộc nào.",
    "The latest dependency change came after `aaaa111` and is `cccc333`.",
  ]) assert.deepEqual(wrongChanges(s, H), [], s);
});

test("what is still wrong gives way to the data, once, and the rest of the answer stays", () => {
  const text = correctChanges("Here it is.\nThe most recent architectural change was `aaaa111`. It added 9.\nAgain, the latest dependency change is `aaaa111`.\nOther line.", H, false);
  assert.equal(text, "Here it is.\n[FACT] The most recent mined commit that changed file dependencies is `cccc333`, 2025-03-10 (\"add a report\"): +2/-0.\nOther line.");
  assert.match(correctChanges("Thay đổi kiến trúc gần nhất là `aaaa111`.", H, true), /^\[FACT\] Commit thay đổi phụ thuộc giữa các tệp gần nhất .*`cccc333`, ngày 2025-03-10/);
});

test("a line that is only a hash gets the record of its commit", () => {
  const bare = t => completeBare(t, [...H.newest, H.head], "resolved", false), C3 = '[FACT] `cccc333` 2025-03-10 "add a report": +2/-0 file dependencies.', B2 = '[FACT] `bbbb222` 2025-02-10 "split the store": +1/-4 file dependencies.';
  assert.equal(bare("[FACT] `cccc333`\n- bbbb222."), `${C3}\n- ${B2}`);
  assert.equal(bare('[INFERENCE] `cccc333` 2025-03-10 "add a report" `cccc333` 2025-03-10 "add a report`: +2/-0'), C3);
  assert.equal(bare('[INFERENCE] `cccc333` 2025-03-10 "add a report" `bbbb222` 2025-02-10'), `- ${C3}\n- ${B2}`);
  assert.match(bare("`dddd444`"), /\+0\/-0 file dependencies, 12 source files\.$/);
  for (const t of ["[FACT] `cccc333` added a report.", "`9999999`", "`cccc333`: +9/-9", "[UNKNOWN] `cccc333`"]) assert.equal(bare(t), t);
});

test("the change a question asks for must be named in the answer", () => {
  const miss = (q, a) => missedChange(q, a, H)?.right.hash;
  assert.equal(miss("When did the dependencies last change?", "[FACT] `dddd444`"), "cccc333"); assert.equal(miss("When did the dependencies last change?", "`cccc333`"), undefined);
  assert.equal(miss("Lần gần đây nhất phụ thuộc bị thay đổi là khi nào?", "`dddd444`"), "cccc333"); assert.equal(miss("Which commits changed the dependencies the most?", "`cccc333`"), "aaaa111");
  for (const q of ["Does the newest commit change any dependency?", "Commit mới nhất có thay đổi phụ thuộc không?", "Why did the latest dependency change happen?", "What was the last dependency change in 2024?", "What did `aaaa111`, the latest architectural change, do?", "What is the newest commit?"]) assert.equal(miss(q, "`dddd444`"), undefined, q);
});

test("a question about a reason is told from one about imports or about what changed", () => {
  for (const q of ["Why did they split the store?", "What was the team's motivation for the report?", "Why was Redis chosen instead of a table?", "Vì sao nhóm tách kho dữ liệu?", "Lý do commit bbbb222 bỏ phụ thuộc là gì?"]) assert.ok(asksWhy(q), q);
  for (const q of ["Why does Orders depend on Store?", "What did `bbbb222` change?", "Which commit removed the most?", "Vì sao Orders phụ thuộc Store?"]) assert.ok(!asksWhy(q), q);
});

test("a guessed reason is taken out and UNKNOWN said; what a commit shows and a stated reason stay", () => {
  const guessed = withoutGuessedReasons("They split the store to improve scalability.\n- `bbbb222` removed 4 file dependencies.\nThis suggests a focus on `bbbb222` modularity.\nThe design is modern and clean.", [], false);
  assert.match(guessed.text, /^\[UNKNOWN\]/); assert.match(guessed.text, /`bbbb222` removed 4/); assert.doesNotMatch(guessed.text, /scalab|modular|modern/); assert.equal(guessed.removed, 3);
  const hedged = withoutGuessedReasons("[UNKNOWN] The data does not say why, but it was probably for speed.", [], false);
  assert.doesNotMatch(hedged.text, /speed/); assert.match(hedged.text, /^\[UNKNOWN\]/);
  const honest = "[UNKNOWN] The data does not say why.";
  assert.deepEqual(withoutGuessedReasons(honest, [], false), { text: honest, removed: 0 });
  assert.match(withoutGuessedReasons("They wanted speed. [UNKNOWN])", [], false).text, /^\[UNKNOWN\] The mined data/);
  const stated = statedReasons([{ hash: "bbbb222", text: "Split the store because two teams edited it" }, { hash: "cccc333", text: "add a report to the page" }]);
  assert.deepEqual(stated.map(s => s.hash), ["bbbb222"]);
  assert.match(whyRule(stated), /`bbbb222` "Split the store because/); assert.match(whyRule([]), /No record/);
  const told = "[FACT] `bbbb222` split the store because two teams edited it.";
  assert.deepEqual(withoutGuessedReasons(told, stated, false), { text: told, removed: 0 });
  assert.match(withoutGuessedReasons("Vì họ muốn nhanh hơn.", stated, true).text, /^\[UNKNOWN\].*`bbbb222` "Split the store because/, "the records that state a reason are shown to the reader");
});

test("labels: a reason is no FACT, and a statement whose every number is its commit's becomes one", () => {
  const facts = [{ hash: "bbbb222", date: B.date, resolvedAdded: 1, resolvedRemoved: 4, depAdded: 3, depRemoved: 5, files: 20 }], valid = minedCommitMatcher(facts), check = t => enforceClaimLabels(t, valid, "names-apart", facts);
  assert.match(check("[FACT] `bbbb222` removed 4 dependencies to improve speed.").text, /^\[INFERENCE\]/);
  assert.equal(check("[FACT] `bbbb222` removed 4 dependencies to improve speed.").check.reasons, 1);
  assert.equal(check('[FACT] `bbbb222` "Split to improve speed" removed 4 dependencies.').check.reasons, 0, "the title is quoted");
  const ok = check("- `bbbb222` 2025-02-10: +1/-4 file dependencies");
  assert.equal(ok.text, "- [FACT] `bbbb222` 2025-02-10: +1/-4 file dependencies"); assert.deepEqual([ok.check.verified, ok.check.unlabelled], [1, 0]);
  for (const bad of ["`bbbb222` 2025-02-11 had +1/-9 file dependencies.", "`bbbb222` touched 7 modules on 2025-02-10.", "`bbbb222` is a very important commit here.", "`bbbb222` of 2025-02-10 was made to improve speed."]) assert.equal(check(bad).check.verified, 0, bad);
  assert.equal(confirmed("`bbbb222` 2025-02-10 with 20 source files", facts[0]), true); assert.equal(confirmed("`bbbb222` 2025-02-10 with 21 source files", facts[0]), false);
  assert.ok(givesReason("nhằm giảm tải")); assert.ok(!givesReason("bỏ 4 phụ thuộc"));
  assert.equal(enforceClaimLabels("`bbbb222` 2025-02-10: +1/-4 file dependencies", valid, "any-hex-word", facts).text, "`bbbb222` 2025-02-10: +1/-4 file dependencies", "the published rule is as it was");
});

test("the mentor asks once more with the data, then corrects, and says so", async () => {
  const snap = x => ({ hash: x.hash, title: x.title, author: "a", date: x.date, files: 5, archChanges: 1, depAdded: x.added, depRemoved: x.removed, resolvedAdded: x.added, resolvedRemoved: x.removed });
  const data = {
    countBasis: "resolved", recentSnapshots: async () => [HEAD, C, B, A].map(snap), countSnapshots: async () => 4, recentEvidences: async () => [], countEvidences: async () => 0, latestGraph: async () => null,
    mappings: async () => [], mappedSnapshots: async () => [], topChanges: async () => [], changeHistory: async () => H,
  };
  const ask = async (question, ...answers) => {
    const asked = [], client = { info: { model: "m", host: "h", external: false, provider: "x" }, complete: async m => { asked.push(m); return answers[Math.min(asked.length, answers.length) - 1]; } };
    const use = new ProjectChatUseCase({ assertCanAppend: async () => {}, append: async () => ({ id: "c", title: "t" }) }, { record: async () => {} }, { among: async (_p, hs) => [A, B, C, HEAD].filter(x => hs.some(h => h.startsWith(x.hash))).map(snap) }, { today: async () => 0 },
      { data, credits: { assertAvailable: async () => {} }, models: { resolveForProject: async () => ({ client, access: "x" }) } });
    const r = await use.execute({ project: { id: "p", name: "P", repoUrl: "https://github.com/a/b" }, userId: `u${Math.random()}`, messages: [{ role: "user", content: question }] });
    return { asked, answer: r.answer, check: r.labelCheck };
  };
  const wrong = "The most recent architectural change was `aaaa111`.", right = "[FACT] The most recent architectural change was `cccc333`.";
  const second = await ask("When was the latest change?", wrong, right);
  assert.equal(second.answer, right); assert.equal(second.asked.length, 2); assert.match(second.asked[1].at(-1).content, /`aaaa111` is not it.*`cccc333`/);
  const still = await ask("When was the latest change?", wrong);
  assert.match(still.answer, /^\[FACT\] The most recent mined commit .*`cccc333`/); assert.match(still.answer, /Note: the model named the wrong commit/);
  const fine = await ask("When was the latest change?", right);
  assert.equal(fine.asked.length, 1); assert.match(fine.asked[0][0].content, /DEPENDENCY CHANGES BY DATE[\s\S]*END PROJECT DATA ---\n\nAnswer the question now/);
  const bare = await ask("When did the dependencies last change?", "[FACT] `dddd444`");
  assert.match(bare.answer, /^\[FACT\] The most recent mined commit that changed file dependencies is `cccc333`/);
  const why = await ask("Vì sao nhóm tách kho dữ liệu?", "Họ tách để cải thiện hiệu năng.");
  assert.match(why.answer, /^\[UNKNOWN\]/); assert.doesNotMatch(why.answer, /hiệu năng/); assert.match(why.answer, /đã bỏ phần suy đoán/); assert.match(why.asked[0][0].content, /No record of the PROJECT DATA states a reason/);
});

test("an explanation names only files of its finding", () => {
  const data = "- src/web/a.ts imports src/db/client.ts";
  assert.deepEqual(unknownFiles("Move the call in `a.ts` (src/web/a.ts) to src/core/service.ts, with Node.js, e.g. ./client.ts", data), ["src/core/service.ts"]);
  const text = withoutUnknownFiles("The page reads the database.\nChange src/web/a.ts. Then create src/core/new.ts for it.", data);
  assert.equal(text, "The page reads the database.\nChange src/web/a.ts.\n\nNote: a part that named files this finding does not have was left out.");
  assert.equal(withoutUnknownFiles("Change a.ts.", data), "Change a.ts.");
});
