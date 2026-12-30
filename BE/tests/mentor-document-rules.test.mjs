import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { correction, readRules, ruleGuidance, rulesIn } from "../src/domain/mentor/documentRules.ts";
import { sourcesOf } from "../src/infrastructure/services/documentSources.ts";

// The scan of the T47 lesson as OCR reads it, and the same rule in a text that uses a pronoun.
const SCAN = ["ARCHTIME | T47 TRAINING 01", "How Billing gets order details", "Billing must not import Orders directly.", "Orders publishes the event shown below.", "OrderReadyT47", "Billing listens to the event and stores the details it needs."];
const RULE = "Billing must not import Orders directly.";
const ASKED = "Theo bản scan, tên sự kiện Orders phát ra là gì? Billing có được import Orders không? Trả lời bằng tiếng Việt trong hai câu.";
const read = (answer, question = ASKED, lines = SCAN) => readRules(rulesIn(lines), question, answer).map(c => c.reading);

test("the rules between named things are read, with the sentence of the document", () => {
  assert.deepEqual(rulesIn(SCAN), [{ text: RULE, subject: "Billing", objects: ["Orders"] }]);
  assert.deepEqual(rulesIn(["T47 Show order details on the bill. Billing may read Database. It must not import Orders. Orders publishes events."]), [{ text: "It must not import Orders.", subject: "Billing", objects: ["Orders"] }]);
  assert.deepEqual(rulesIn(["Heading without a stop How Billing works Billing must not import Orders."]).map(r => [r.subject, r.objects]), [["Billing", ["Orders"]]]);
  assert.deepEqual(rulesIn(["Billing không được nhập mã của Orders.", "Cấm Web gọi Database."]).map(r => [r.subject, r.objects]), [["Billing", ["Orders"]], ["Web", ["Database"]]]);
  assert.deepEqual(rulesIn(["Billing imports Orders.", "The invoice is not printed.", "Users must not share passwords.", "Billing may read Database."]), []);
});

test("the wrong answers of the runs of 29/12/2026 are told apart from right ones", () => {
  // Both accepted runs of that day answered so, while bill.ts did import Orders.
  assert.deepEqual(read("Tên sự kiện Orders phát ra là OrderReadyT47. Billing không import Orders."), ["described"]);
  assert.deepEqual(read("Không, theo tài liệu, Billing không import Orders trực tiếp."), ["described"]);
  assert.deepEqual(read("Billing must not import Orders directly. Therefore, the code of Billing is **not** importing Orders."), ["described"]);
  assert.deepEqual(read('The document states "Billing must not import Orders directly." Therefore, the current code of Billing is not importing Orders directly.'), ["described"]);
  assert.deepEqual(read("Billing không được phép import Orders, nên hiện tại Billing không import Orders."), ["described"]);
  assert.deepEqual(read("OrderReadyT47. Billing được phép import Orders."), ["permitted"]);
  assert.deepEqual(read("Billing có thể import Orders."), ["permitted"]);
  assert.deepEqual(read("Tên sự kiện là OrderReadyT47."), ["missing"]);
  assert.deepEqual(read("Billing có thể import Orders không? Không có trong extract."), ["missing"]);
  for (const right of ["OrderReadyT47. Billing không được phép import Orders.", "Billing không được import Orders trực tiếp.", "Sự kiện là OrderReadyT47. Không được phép.", "Billing must not import Orders.", "Billing is not allowed to import Orders.", "Không, Billing bị cấm import Orders.",
    "Billing không được phép import Orders. Tài liệu không cho biết mã nguồn của Billing có đang import Orders hay không."]) assert.deepEqual(read(right), ["kept"], right);
});

test("what the rule is not about is left alone", () => {
  assert.deepEqual(read("OrderReadyT47", "Orders phát sự kiện gì?"), []);
  assert.deepEqual(read("Billing được phép đọc Database.", "Billing đọc được gì?"), []);
  assert.deepEqual(read("Orders không import Billing.", "Orders có import Billing không?"), [], "the other direction is another question");
  assert.deepEqual(readRules([], ASKED, "Billing không import Orders."), [], "a document without a rule");
});

test("the second try gets the words of the document, not an answer to repeat", () => {
  const text = correction(readRules(rulesIn(SCAN), ASKED, "OrderReadyT47. Billing không import Orders."));
  assert.ok(text.includes(`"${RULE}"`));
  assert.ok(!text.includes("OrderReadyT47") && !/không được phép import/.test(text));
});

test("the event and the rule each have their own place in the scan", () => {
  const words = SCAN.flatMap((line, y) => line.split(" ").map((text, x) => ({ text, x: x / 20, y: y / 10, width: .04, height: .05 })));
  const section = { number: 1, text: SCAN.join(" "), lines: SCAN, words, origin: "OCR", image: "x" };
  const cited = [{ doc: 0, query: "", ref: "trang 1", parts: [{ number: 1, text: section.text, section }] }];
  const files = [{ fileId: "f", name: "scan.pdf", type: "pdf" }];
  const of = answer => sourcesOf(cited, files, ASKED, answer).map(s => [s.quote, s.page, Math.round(s.rect.y * 10)]);
  assert.deepEqual(of("Sự kiện là OrderReadyT47. Billing không được phép import Orders."), [["OrderReadyT47", 1, 4], [RULE, 1, 2]]);
  assert.equal(of("Sự kiện là OrderReadyT47. Billing không import Orders.").length, 1, "a rule that was not given is not a source");
});

// ── What the person gets, with stand-ins for the local models ──
const { ProjectChatUseCase } = await import("../src/application/use-cases/llm/ProjectChatUseCase.ts");
const { LlmError } = await import("../src/domain/architecture/llm/types.ts");
/** Asks with an image when `vision` has replies; every reply is used once, in order. */
async function ask({ text = [], vision }) {
  const asked = [], runs = [];
  const model = (name, replies) => ({ access: "source", modelId: name, client: { info: { provider: "openai-compatible", model: name, host: "127.0.0.1:1", external: false }, complete: async (messages, options) => { asked.push({ name, messages, options }); const next = replies.shift(); if (next instanceof Error) throw next; assert.ok(next, `${name} was asked too often`); return next; } } });
  const models = { text: model("small-text", [...text]), vision: model("qwen3-vl:2b", [...(vision ?? [])]) };
  const document = async () => ({ text: "[trang 1] " + SCAN.join(" "), images: vision ? ["x"] : [], rules: rulesIn(SCAN), source: () => "scan.pdf · trang 1", restore: a => a });
  const useCase = new ProjectChatUseCase({ assertCanAppend: async () => {}, append: async () => null }, { record: async r => { runs.push(r); } }, { among: async () => [] }, { today: async () => 0 }, {
    data: { recentSnapshots: async () => [], countSnapshots: async () => 0, recentEvidences: async () => [], countEvidences: async () => 0, latestGraph: async () => null, mappings: async () => [], mappedSnapshots: async () => [], topChanges: async () => [] },
    work: { describe: async () => ({ text: "", document }) }, credits: { assertAvailable: async () => {} }, models: { resolveForProject: async (_, id) => id ? models.vision : models.text },
  });
  if (vision) process.env.MENTOR_VISION_MODEL_ID = "vision"; else delete process.env.MENTOR_VISION_MODEL_ID;
  try {
    const result = await useCase.execute({ project: { id: "p", name: "shop", viewerAccess: {} }, userId: `u${Math.random()}`, messages: [{ role: "user", content: ASKED }], focus: { kind: "learning", id: "a".repeat(24), pathId: "b".repeat(24) } });
    return { answer: result.answer, model: result.model.name, asked, runs };
  } finally { delete process.env.MENTOR_VISION_MODEL_ID; }
}
const WRONG = "Tên sự kiện Orders phát ra là OrderReadyT47. Billing không import Orders.", RIGHT = "Tên sự kiện là OrderReadyT47. Billing không được phép import Orders.";

test("a right answer is asked for once and says that the code is another question", async () => {
  const { answer, model, asked } = await ask({ vision: [RIGHT] });
  assert.deepEqual([asked.length, model], [1, "qwen3-vl:2b"]);
  assert.ok(answer.startsWith(RIGHT) && /xem ở Conformance/.test(answer) && answer.endsWith("OCR + Vision") === false && answer.endsWith(" + Vision"), answer);
});

test("a rule told as a fact is asked for once more, with the rule in the document's words, and the model's own second answer is shown", async () => {
  const second = "Sự kiện: OrderReadyT47. Không, Billing không được phép import Orders.";
  const { answer, model, asked, runs } = await ask({ vision: [WRONG], text: [second] });
  assert.ok(answer.startsWith(second), answer);
  assert.deepEqual([asked.map(a => a.name), model], [["qwen3-vl:2b", "small-text"], "small-text"]);
  assert.ok(asked[1].messages.at(-1).content.includes(RULE) && !JSON.stringify(asked[1].messages).includes(WRONG));
  assert.doesNotMatch(answer, /Vision/, "the words came from the text model");
  assert.equal(runs.length, 1);
});

test("wrong twice: the answer stays the model's, with the document's sentence beside it", async () => {
  for (const text of [[WRONG], [new LlmError("timeout", "slow")]]) {
    const { answer } = await ask({ vision: [WRONG], text });
    assert.ok(answer.startsWith(WRONG) && answer.includes(`Nguyên văn tài liệu: "${RULE}"`), answer);
  }
  const { answer, asked } = await ask({ text: [WRONG, RIGHT] });
  assert.ok(answer.startsWith(RIGHT)); assert.equal(asked[1].messages.at(-2).content, WRONG);
});

test("a vision model that never stops is replaced by the text model on what OCR read; other failures stay failures", async () => {
  const { answer, model } = await ask({ vision: [new LlmError("truncated", "cut off")], text: [RIGHT] });
  assert.ok(answer.startsWith(RIGHT)); assert.equal(model, "small-text");
  await assert.rejects(ask({ vision: [new LlmError("network", "down")], text: [RIGHT] }));
});

test("an answer that denies the ban says the opposite, although it holds the word", async () => {
  const denied = ["Billing không bị cấm import Orders.", "Tài liệu không cấm Billing import Orders.", "Không có quy tắc nào cấm Billing import Orders.", "Billing is not forbidden to import Orders.", "The document does not prohibit Billing from importing Orders.",
    "No rule forbids Billing from importing Orders.", "Nothing in the document forbids Billing to import Orders.", "Tài liệu không nói rằng Billing bị cấm import Orders.", "The document does not say that Billing must not import Orders.", "Không có quy tắc nào cấm điều đó."];
  for (const said of denied) {
    assert.deepEqual(read(`Orders phát OrderReadyT47. ${said}`), ["permitted"], said);
    const { answer, asked } = await ask({ vision: [said], text: [RIGHT] });
    assert.equal(asked.length, 2, said); assert.ok(answer.startsWith(RIGHT), said);
  }
  for (const said of ["Billing bị cấm import Orders.", "Có quy tắc cấm Billing import Orders.", "Billing is forbidden to import Orders.", "Tài liệu không nói về mã hiện tại, nhưng Billing không được phép import Orders.", "Billing không được import Orders vì điều đó bị cấm.", "No, Billing is prohibited from importing Orders."]) assert.deepEqual(read(said), ["kept"], said);
  assert.deepEqual(rulesIn(["Tài liệu này không cấm Billing đọc Database.", "Billing is not forbidden to read Database."]), [], "nor is it a rule in a document");
});

test("the model hears about rules only when the question is about one", async () => {
  const rules = rulesIn(SCAN);
  for (const q of [ASKED, "Billing có đang import Orders không?", "May Billing use Orders?", "Billing không được làm gì với Orders?"]) assert.match(ruleGuidance(rules, q), /not allowed/, q);
  for (const q of ["Billing chờ bao nhiêu phút trước khi báo cáo? Trả lời bằng tiếng Việt.", "Which event does Orders publish?", "Mã xuất trước ngày 25 là gì?"]) assert.equal(ruleGuidance(rules, q), "", q);
  assert.equal(ruleGuidance([], ASKED), "");
  const { asked } = await ask({ vision: [RIGHT] });
  assert.match(asked[0].messages[0].content, /not allowed/);
});
