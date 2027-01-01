// The latest, first and largest change are settled by the mined data, and no reason is given that no record states.
import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { enforceClaimLabels, minedCommitMatcher } from "../src/domain/mentor/claimLabels.ts";
import { asksWholeHistory, questionScope, asksWhy, changesByDate, completeBare, correctChanges, missedChange, givesReason, statedReasons, whyRule, withoutGuessedReasons, wrongChanges } from "../src/domain/mentor/historyClaims.ts";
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

test("labels: a reason is no FACT", () => {
  const facts = [{ hash: "bbbb222", date: B.date, resolvedAdded: 1, resolvedRemoved: 4, depAdded: 3, depRemoved: 5, files: 20 }], valid = minedCommitMatcher(facts), check = t => enforceClaimLabels(t, valid, "names-apart", facts);
  assert.match(check("[FACT] `bbbb222` removed 4 dependencies to improve speed.").text, /^\[INFERENCE\]/);
  assert.equal(check("[FACT] `bbbb222` removed 4 dependencies to improve speed.").check.reasons, 1);
  assert.equal(check('[FACT] `bbbb222` "Split to improve speed" removed 4 dependencies.').check.reasons, 0, "the title is quoted");
  assert.ok(givesReason("nhằm giảm tải")); assert.ok(!givesReason("bỏ 4 phụ thuộc"));
  assert.equal(enforceClaimLabels("`bbbb222` 2025-02-10: +1/-4 file dependencies", valid, "any-hex-word", facts).text, "`bbbb222` 2025-02-10: +1/-4 file dependencies", "the published rule is as it was");
});

test("whatever a statement without a label says and cites, the server does not make it a FACT", () => {
  const facts = [{ hash: "bbbb222", date: B.date, resolvedAdded: 1, resolvedRemoved: 4, depAdded: 1, depRemoved: 4, files: 20 }], valid = minedCommitMatcher(facts);
  for (const said of [
    "`bbbb222` (2025-02-10) removed the login check and opened a security hole.", "Commit `bbbb222` on 2025-02-10 did not change any dependency.", "`bbbb222`, ngày 2025-02-10, đã xóa toàn bộ lớp thanh toán khỏi dự án.",
    "`bbbb222` 2025-02-10: +1/-4 file dependencies", "- `bbbb222` 2025-02-10 with 20 source files", "`bbbb222` 2025-02-11 had +1/-9 file dependencies.",
  ]) {
    const { text, check } = enforceClaimLabels(said, valid, "names-apart", facts);
    assert.equal(text, said); assert.deepEqual([check.labels.FACT, check.unlabelled, "verified" in check], [0, 1, false], said);
  }
});

test("a question is about the whole history only when nothing in it may narrow it, in English and Vietnamese", () => {
  for (const q of ["When was the latest change?", "What was the largest dependency change in this project?", "Which commits changed the dependencies the most?", "Which mined commits changed the dependencies between files the most? Name the commits.", "What is the most recent architectural change in the whole history of the repository?",
    "Thay đổi kiến trúc gần đây nhất là gì?", "Lần gần đây nhất phụ thuộc bị thay đổi là khi nào?", "Commit nào thay đổi phụ thuộc nhiều nhất trong toàn bộ lịch sử?", "Thay đổi kiến trúc lớn nhất của dự án này là gì?"]) assert.ok(asksWholeHistory(q), q);
  for (const q of ["What is the latest architectural change in the auth module?", "Largest dependency change by contributor-ab12cd?", "Latest change in the payment package?", "Latest architectural change in src/auth?", "The latest change this year?", "Latest dependency change in folder web?",
    "Latest architectural change related to caching?", "The first change I made?", "Latest change in `web`?", "Latest change on 2025-01-10?", "The second largest change?", "What is the latest change to authentication?",
    "Thay đổi kiến trúc gần nhất của module auth là gì?", "Thay đổi phụ thuộc lớn nhất của tác giả An là gì?", "Thay đổi lớn nhất trong gói payment?", "Thay đổi kiến trúc gần nhất trong tháng này?", "Thay đổi kiến trúc gần nhất trong thư mục web?", "Thay đổi mới nhất năm 2024?"]) assert.ok(!asksWholeHistory(q), q);
});

const NATURAL = ["What is the latest architectural change?", "What's the latest architectural change?", "What's the most recent architectural change so far?", "What is the latest architectural change, and why?", "Can you tell me what the latest architectural change is?", "Which commit made the latest architectural change?", "I want to know the latest architectural change.",
  "What was the latest architectural change and who made it?", "Show me the latest architectural change in detail.", "Could you explain the latest architectural change?", "I'd like to know about the latest architectural change, please.", "Hey, do you know when the last architectural change happened?", "Walk me through the latest architectural change.", "What Is The Latest Architectural Change?",
  "Thay đổi kiến trúc gần nhất là gì?", "Thay đổi kiến trúc gần nhất là gì vậy?", "Cho mình hỏi thay đổi kiến trúc gần nhất là gì?", "Thay đổi kiến trúc gần nhất là gì ạ?", "Commit nào thay đổi kiến trúc gần nhất?", "Hãy cho biết thay đổi kiến trúc gần nhất.", "Thay đổi kiến trúc gần nhất là gì và do ai làm?", "Giải thích thay đổi kiến trúc gần nhất giúp mình.",
  "Mình muốn biết thay đổi kiến trúc gần nhất là gì nhé", "Bạn có thể mô tả chi tiết thay đổi kiến trúc gần nhất được không?", "Tính đến nay thay đổi kiến trúc gần nhất là khi nào và vì sao?"];
const OTHERS = ["Cho em hỏi kiến trúc thay đổi lần cuối khi nào ạ?", "Kể mình nghe thay đổi kiến trúc đầu tiên đi", "Nói cho tớ biết thay đổi kiến trúc sau cùng với", "Lần đầu kiến trúc thay đổi là khi nào?", "Chỉ giúp em thay đổi kiến trúc mới đây nhất nhé", "Kiến trúc thay đổi lần cuối cùng khi nào?", "When was the last time the architecture changed?", "Tell us the very first architectural change", "What was the initial dependency change?"];
const OPEN = /could not verify that the commit above belongs|chưa xác minh được commit nêu trên thuộc đúng phạm vi/;
const NARROW = ["Thay đổi kiến trúc gần nhất mình đã làm là gì?", "Kể mình nghe thay đổi kiến trúc đầu tiên của mình đi", "Thay đổi kiến trúc đầu tiên do em làm là gì?", "Kiến trúc module auth thay đổi lần cuối khi nào?", "Which change was the largest in the payment area?", "For the auth store, when was the latest architectural change?", "What is the latest architectural change that touched login?", "Latest dependency change on Mondays?", "The latest architectural change I made?", "What's the latest architectural change in payments, and why?", "I want to know the latest architectural change of An.",
  "Thay đổi kiến trúc mới nhất liên quan tới đăng nhập là gì?", "Ở AuthService, thay đổi phụ thuộc gần nhất là commit nào?", "Cho mình hỏi thay đổi kiến trúc gần nhất của phần thanh toán là gì ạ?", "Thay đổi kiến trúc gần nhất của tôi là gì?", "Thay đổi kiến trúc gần nhất của An là gì?", "Thay đổi kiến trúc gần nhất do An làm là gì?", "Giải thích thay đổi kiến trúc gần nhất trong thanh toán giúp mình."];
const UNSURE = ["What is the latest auth architectural change?", "What is the latest noteworthy architectural change?", "Thay đổi kiến trúc đáng chú ý gần nhất là gì?"];

test("a natural question about the whole history is told from a narrow one, and what is not known is called unsure", () => {
  for (const q of [...NATURAL, ...OTHERS]) assert.equal(questionScope(q), "whole", q);
  for (const q of NARROW) assert.equal(questionScope(q), "part", q);
  for (const q of UNSURE) assert.equal(questionScope(q), "unsure", q);
});

test("a sentence that limits what it says is left alone; one that describes its commit is still checked", () => {
  for (const s of ["The latest architectural change was `aaaa111` (2025-01-10), which introduced the store.", "- **Latest dependency change**: `aaaa111`", "Thay đổi kiến trúc gần nhất là `aaaa111`, ngày 2025-01-10, với +9/-0 phụ thuộc."]) assert.equal(wrongChanges(s, H).length, 1, s);
  for (const s of ["The latest architectural change in the auth module was `aaaa111`.", "The latest architectural change was `aaaa111` in the auth module.", "The latest architectural change by contributor-1 was `aaaa111`.", "The latest architectural change was `aaaa111`, within the payment package.",
    "On 2025-01-10 the latest architectural change was `aaaa111`.", "Thay đổi kiến trúc gần nhất của module auth là `aaaa111`.", "Thay đổi kiến trúc gần nhất là `aaaa111` trong module auth."]) assert.deepEqual(wrongChanges(s, H), [], s);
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
  // A right answer about a part of the history: one question, no other commit, no note. The same words on the whole are corrected.
  for (const [q, a] of [["What is the latest architectural change in the auth module?", "The latest architectural change was `aaaa111`."], ["What is the largest dependency change by contributor-ab12cd?", "The largest dependency change is `cccc333`."],
    ["Thay đổi kiến trúc gần nhất của module auth là gì?", "Thay đổi kiến trúc gần nhất là `aaaa111`."], ["What was the latest dependency change before March?", "The latest dependency change was `bbbb222`."]]) {
    const r = await ask(q, a);
    assert.ok(r.answer.startsWith(`${a}\n\n`), q); assert.match(r.answer, OPEN, q); assert.equal(r.asked.length, 1, q);
  }
  assert.match((await ask("Thay đổi kiến trúc gần nhất là gì?", "Thay đổi kiến trúc gần nhất là `aaaa111`.")).answer, /`cccc333`[\s\S]*mô hình nêu sai commit/);
  const vi = q => /[ạ-ỹđ]/iu.test(q), said = (q, h) => vi(q) ? `[FACT] Thay đổi kiến trúc gần nhất là \`${h}\`.` : `[FACT] The latest architectural change is \`${h}\`.`;
  for (const q of NATURAL) assert.match((await ask(q, said(q, "aaaa111"))).answer, /\[FACT\][^\n]*`cccc333`/, q);
  // The model does not name the change that was asked for, in whatever words.
  for (const q of OTHERS) assert.match((await ask(q, "`bbbb222`")).answer, /đầu|first|initial/iu.test(q) ? /^\[FACT\] .*`aaaa111`/ : /^\[FACT\] .*`cccc333`/, q);
  for (const q of NARROW) {
    const r = await ask(q, said(q, "bbbb222"));
    assert.equal(r.answer.split("\n\n")[0], said(q, "bbbb222").replace("FACT", "INFERENCE"), q); assert.equal(r.asked.length, 1, q);
    assert.match(r.answer, OPEN, q); assert.doesNotMatch(r.answer, /cccc333|aaaa111|wrong commit|nêu sai/, q);
  }
  // A right record is no proof that it is the commit of that part: the words stay, FACT does not, and the reader is told.
  for (const [q, a] of [["What is the latest dependency change in src/routes?", "`bbbb222`"], ["Thay đổi phụ thuộc gần nhất trước tháng 4 năm 2024 là gì?", '[FACT] `bbbb222` 2025-02-10 "split the store": +1/-4 phụ thuộc giữa các tệp.'],
    ["What is the latest architectural change to the invoice module?", "[FACT] `bbbb222` 2025-02-10: +1/-4 file dependencies."], ["Thay đổi kiến trúc gần nhất của phần định giá là gì?", "[FACT] `bbbb222`"], ["Which commit split the payment module?", "[FACT] `bbbb222` (2025-02-10) removed 4 dependencies."]]) {
    const r = await ask(q, a);
    assert.match(r.answer, /^\[INFERENCE\] `bbbb222`/, q); assert.match(r.answer, OPEN, q); assert.equal(r.check.labels.FACT, 0, q); assert.equal(r.asked.length, 1, q);
  }
  // The same record where the question names the commit, or asks for nothing to be picked: it is what was asked for.
  for (const q of ["What did `bbbb222` change?", "What did the commit of 10 February 2025 change in the file dependencies?", "What is the newest commit in the auth module's history?"]) {
    const r = await ask(q, "[FACT] `bbbb222` 2025-02-10: +1/-4 file dependencies.");
    assert.match(r.answer, /^\[FACT\] `bbbb222`/, q); assert.doesNotMatch(r.answer, OPEN, q);
  }
  // A right answer about the whole history keeps its FACT and gets no note.
  for (const q of ["Which mined commits changed the dependencies between files the most? Name the commits.", "Which commit added the most file dependencies?"]) assert.equal((await ask(q, "[FACT] `aaaa111`")).answer, '[FACT] `aaaa111` 2025-01-10 "first parts": +9/-0 file dependencies.', q);
  const unknown = await ask("What is the latest dependency change in src/routes?", "[UNKNOWN] The data does not say; the newest commit is `dddd444`.");
  assert.doesNotMatch(unknown.answer, OPEN, "nothing was picked");
  // Not sure of what part it speaks: the answer stays, the change of the whole history stands beside it, and nothing is called wrong.
  for (const q of UNSURE) {
    const r = await ask(q, said(q, "bbbb222"));
    assert.ok(r.answer.startsWith(`${said(q, "bbbb222").replace("FACT", "INFERENCE")}\n\n${vi(q) ? "Mốc từ toàn bộ lịch sử" : "For reference, over the whole mined history"}`), r.answer);
    assert.match(r.answer, /`cccc333`/); assert.doesNotMatch(r.answer, /wrong|nêu sai/); assert.equal(r.asked.length, 1, q);
    assert.equal((await ask(q, said(q, "cccc333"))).answer, said(q, "cccc333"), "nothing to add to the right one");
  }
  const part = await ask("What is the latest architectural change?", "The latest architectural change in the auth module is `bbbb222`.");
  assert.match(part.answer, /^\[FACT\] .*`cccc333`[^\n]*\nThe latest architectural change in the auth module is `bbbb222`\./); assert.match(part.answer, /speaks of only a part/); assert.doesNotMatch(part.answer, /named the wrong commit/);
  const made = await ask("What did `bbbb222` do?", "`bbbb222` (2025-02-10) removed the login check.");
  assert.equal(made.answer, "`bbbb222` (2025-02-10) removed the login check."); assert.equal(made.check.unlabelled, 1);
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
