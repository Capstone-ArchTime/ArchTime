// "27.3 % against 90.9 %, 3.3 times as much": a number no document has, worked out from two it has. Invented tables, no model.
import test from "node:test";
import assert from "node:assert/strict";
import { word } from "./office-files.mjs";
import { extract } from "../src/infrastructure/services/documentExcerpt.ts";
import { checkNumbers, numbersSettled } from "../src/infrastructure/services/documentNumbers.ts";

const p = text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const table = rows => `<w:tbl>${rows.map(r => `<w:tr>${r.map(c => `<w:tc>${p(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
const read = async body => (await extract(word(["Notes"], { body }), "docx")).map(s => ({ text: s.text, section: s }));
const right = (e, q, ...answers) => { for (const a of answers) assert.deepEqual(checkNumbers(e, q, a), [], `${q} → ${a}`); };
const wrong = (e, q, ...answers) => { for (const a of answers) assert.ok(checkNumbers(e, q, a).length, `${q} → ${a}: nothing said`); };

const RATE = await read(p("Bảng 1. Kiểm tra câu trả lời") + table([
  ["Chỉ số", "Không có dữ liệu", "Có dữ liệu"],
  ["Tỷ lệ phát biểu thiếu căn cứ", "90.9 %", "27.3 %"],
  ["Số câu trả lời đúng", "12", "39"],
]));
const Q = "Tỷ lệ phát biểu thiếu căn cứ khi có và khi không có dữ liệu là bao nhiêu?";
const BOTH = "Tỷ lệ phát biểu thiếu căn cứ là 27,3 % khi có dữ liệu và 90,9 % khi không có dữ liệu";

test("a number worked out from two right values of the answer is accepted", () => {
  right(RATE, Q, `${BOTH}.`, `${BOTH}, tức gấp khoảng 3,3 lần.`, `${BOTH}, tức khi không có dữ liệu cao gấp khoảng 3,3 lần.`,
    `${BOTH}, chênh lệch 63,6 điểm phần trăm.`, `${BOTH}, gấp hơn 3 lần.`,
    "Tỷ lệ phát biểu thiếu căn cứ giảm từ 90,9 % khi không có dữ liệu xuống 27,3 % khi có dữ liệu, tức giảm khoảng 70 %.");
});

test("the arithmetic has to be right", () => {
  wrong(RATE, Q, `${BOTH}, tức gấp khoảng 4,3 lần.`, `${BOTH}, tức gấp khoảng 3,4 lần.`, `${BOTH}, chênh lệch 53,6 điểm phần trăm.`, `${BOTH}, gấp hơn 4 lần.`,
    "Tỷ lệ phát biểu thiếu căn cứ giảm từ 90,9 % khi không có dữ liệu xuống 27,3 % khi có dữ liệu, tức giảm khoảng 63 %.");
});

test("it has to come from values that are right themselves", () => {
  wrong(RATE, Q, "Tỷ lệ phát biểu thiếu căn cứ là 30 % khi có dữ liệu và 90 % khi không có dữ liệu, tức gấp 3 lần.",
    "Tỷ lệ phát biểu thiếu căn cứ là 90,9 % khi có dữ liệu và 27,3 % khi không có dữ liệu, tức gấp khoảng 3,3 lần.",
    // 39 / 12 = 3.25: right arithmetic on another measure.
    "Tỷ lệ phát biểu thiếu căn cứ là 39 khi có dữ liệu và 12 khi không có dữ liệu, tức gấp 3,25 lần.",
    // No two values it could come from.
    "Khi không có dữ liệu, tỷ lệ phát biểu thiếu căn cứ là 90,9 %, gấp khoảng 3,3 lần.");
});

test("the side that is said to be larger has to be the larger one", () => {
  wrong(RATE, Q, `${BOTH}, tức khi có dữ liệu cao gấp khoảng 3,3 lần.`, `${BOTH}, tức cao gấp 3,3 lần so với khi không có dữ liệu.`,
    "Tỷ lệ phát biểu thiếu căn cứ là 90,9 % khi không có dữ liệu và 27,3 % khi có dữ liệu. Khi có dữ liệu cao gấp 3,3 lần.");
  right(RATE, Q, `${BOTH}, tức cao gấp 3,3 lần so với khi có dữ liệu.`);
});

test("values of two measures are not set against each other", () => {
  wrong(RATE, "Số câu trả lời đúng và tỷ lệ phát biểu thiếu căn cứ khi có dữ liệu là bao nhiêu?", "Khi có dữ liệu có 39 câu trả lời đúng và khi không có dữ liệu tỷ lệ phát biểu thiếu căn cứ là 90,9 %, gấp 2,3 lần.");
});

test("a question of how many times is answered by the quotient alone", () => {
  const q = "Tỷ lệ phát biểu thiếu căn cứ khi không có dữ liệu gấp bao nhiêu lần khi có dữ liệu?";
  right(RATE, q, "Gấp khoảng 3,3 lần.");
  wrong(RATE, q, "Gấp khoảng 4,1 lần.");
});

test("a number of runs is no comparison", () => {
  const prose = [{ text: "The pump ran 15 minutes in the morning and 3 minutes in the evening." }];
  wrong(prose, "How long did the pump run?", "It ran 15 minutes in the morning and 3 minutes in the evening, and it was started 5 times.");
  right(prose, "How long did the pump run?", "It ran 15 minutes in the morning and 3 minutes in the evening, 5 times as long in the morning.");
});

test("a second answer with such a number can stand without a note", () => {
  const first = "Tỷ lệ phát biểu thiếu căn cứ là 27,3 % khi không có dữ liệu.";
  assert.equal(numbersSettled(RATE, Q, first, `${BOTH}, tức gấp khoảng 3,3 lần.`, checkNumbers(RATE, Q, first)), true);
});
