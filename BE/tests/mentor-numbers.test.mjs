// The numbers of an answer about a document: tables keep their rows and columns, and a number that is not what the
// document gives for the question is found out. Small invented tables; no model.
import test from "node:test";
import assert from "node:assert/strict";
import { word } from "./office-files.mjs";
import { extract, references, selectSections } from "../src/infrastructure/services/documentExcerpt.ts";
import { readTables } from "../src/infrastructure/services/documentTables.ts";
import { checkNumbers, numberCorrection, numberGuidance, numbersAsked, numbersBlank, numbersIn } from "../src/infrastructure/services/documentNumbers.ts";
import { passages, retrieve } from "../src/infrastructure/services/hybridMaterials.ts";
import { quoteOf } from "../src/infrastructure/services/documentSources.ts";
import { inVietnamese, numberFormat, onlyNumbers } from "../src/domain/mentor/answerFormat.ts";
import { asksForPicture, plainRefusal, refuses } from "../src/domain/mentor/answerFormat.ts";
import { askedColumns } from "../src/infrastructure/services/documentConditions.ts";
import { leansOn, pastTurns, searchedWith } from "../src/domain/mentor/documentFollowUp.ts";

delete process.env.MENTOR_DOCUMENT_HOST;
const p = text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const cell = (text, props = "") => `<w:tc>${props ? `<w:tcPr>${props}</w:tcPr>` : ""}${[].concat(text).map(t => t.startsWith("<") ? t : p(t)).join("")}</w:tc>`;
const row = (cells, header = false) => `<w:tr>${header ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${cells.map(c => typeof c === "string" || Array.isArray(c) ? cell(c) : cell(c.text, c.props)).join("")}</w:tr>`;
const table = (...rows) => `<w:tbl>${rows.join("")}</w:tbl>`;
const read = body => extract(word(["Kiln report"], { body }), "docx");
const KILN = table(
  row(["Measure", "K0: no lining", "K1: lining, no fan", "K2: both"], true),
  row(["Fired pieces (per day)", "412 (6.20)", "388 (5.10)", "401 (5.90)"]),
  row(["Cracked pieces", "71.4 %", "18.2 %", "22.6 %"]),
  row(["95 % interval", "64.0 – 79.5 %", "12.1 – 25.3 %", "16.0 – 30.1 %"]),
  row(["Chipped pieces", "30.5 %", "8.8 %", "9.9 %"]),
);
const evidence = async (body = p("Table 1. Kiln results") + KILN) => (await read(body)).map(s => ({ text: s.text, section: s }));

test("a Word table is read by rows: each value with its column, numbered by its first paragraph", async () => {
  const parts = await read(p("Table 1. Kiln results") + KILN + p("After"));
  assert.deepEqual(parts.map(s => s.number), [1, 2, 3, 7, 11, 15, 19, 23], "the numbers a reader finds the paragraphs by");
  assert.equal(parts[4].text, "Measure = Cracked pieces | K0: no lining = 71.4 % | K1: lining, no fan = 18.2 % | K2: both = 22.6 %");
  assert.deepEqual([parts[4].raw, parts[4].table.caption, parts[4].table.label], ["Cracked pieces 71.4 % 18.2 % 22.6 %", "Table 1. Kiln results", "Cracked pieces"]);
  assert.equal(quoteOf(parts[4], "Cracked?", "71.4 %"), "Cracked pieces 71.4 % 18.2 % 22.6 %", "the quote is what is printed, without the names added to it");
});

test("merged cells, header rows of two levels, a table inside a table and a table that only lays out a page", async () => {
  const span = n => `<w:gridSpan w:val="${n}"/>`;
  const merged = await read(table(
    row([{ text: "Room", props: '<w:vMerge w:val="restart"/>' }, { text: "Load", props: span(2) }], true),
    row([{ text: [], props: "<w:vMerge/>" }, "Day", "Night"], true),
    row([{ text: "North", props: '<w:vMerge w:val="restart"/>' }, "5", "7"]),
    row([{ text: [], props: "<w:vMerge/>" }, "6", "8"]),
    row([{ text: "Closed in May", props: span(3) }]),
  ));
  assert.deepEqual(merged.slice(3).map(s => s.text), ["Room = North | Load / Day = 5 | Load / Night = 7", "Room = North | Load / Day = 6 | Load / Night = 8", "Closed in May"]);
  const layout = await read(table(row([[p("Left"), KILN]])));
  assert.ok(layout.some(s => s.text.includes("K0: no lining = 71.4 %")), "the table inside is the one to read");
  const inside = await read(table(row(["Name", "Parts", "Total"]), row(["Kiln", [table(row(["a", "1"]), row(["b", "2"])), p("end")], "3"])));
  assert.equal(inside.at(-1).text, "Name = Kiln | Parts = a 1 b 2 end | Total = 3");
  assert.deepEqual((await read(table(row(["Status", "Draft"]), row(["Owner", "Kim"])))).slice(1).map(s => s.text), ["Status | Draft", "Owner | Kim"], "no first row of names is made up");
  assert.deepEqual((await read(table(row(["only"]), row(["one column"])))).slice(1).map(s => s.text), ["only", "one column"]);
  assert.equal(readTables([{ from: 0, to: 0, rows: [] }], []).size, 0);
});

test("a long row is given cell by cell, each still under its column and row", async () => {
  const long = "fired at length ".repeat(50).trim();
  const parts = await read(table(row(["Step", "What", "Why"], true), row(["S1", long, `${long} because`])));
  assert.deepEqual(parts.slice(2).map(s => [s.number, s.text.slice(0, 22)]), [[5, "Step = S1"], [6, "S1 | What = fired at l"], [7, "S1 | Why = fired at le"]]);
});

test("rows far down a table are searched and shown with its title and column names", async () => {
  const sections = await read(p("Table 9. Glaze") + table(row(["Glaze", "Melts at"], true), ...Array.from({ length: 80 }, (_, i) => row([`Colour ${i} with a long description of the glaze`, `${1000 + i} degrees`]))));
  const file = { name: "Kiln.docx", type: "docx", sections };
  const late = passages([file]).filter(c => c.parts[0].table && !c.parts[0].table.header);
  assert.ok(late.length > 2 && late.every(c => c.text.startsWith("Table 9. Glaze\nGlaze Melts at\n")));
  const { text } = await retrieve([file], "Glaze Colour 77 melts at?", "late");
  assert.match(text, /\] Table 9\. Glaze\n[\s\S]*Colour 77 with a long description of the glaze \| Melts at = 1077 degrees/);
});

test("how to answer is not searched for", async () => {
  const doc = { name: "K.docx", type: "docx", sections: [{ number: 1, text: "The kiln limit is 1240" }, ...Array.from({ length: 6 }, (_, i) => ({ number: i + 2, text: `interval giving an interval ${i} `.repeat(30), origin: "x" }))] };
  const found = await retrieve([doc], "Kiln limit? Do not use the interval. Answer in English, only write the number.", "how");
  assert.ok(!found.text.includes("interval"));
});

const kinds = async (question, answer) => checkNumbers(await evidence(), question, answer).map(i => `${i.value} ${i.kind}`);
const DOWN = "How much do cracked pieces fall with a lining?";
test("numbers that are right are left alone", async () => {
  for (const [q, a] of [
    [DOWN, "Cracked pieces fall from 71.4% to 18.2%."],
    [DOWN, "Cracked pieces go from K0 (no lining) at 71,4 % down to K1 (lining, no fan) at 18,2 %."],
    ["Cracked pieces without and with a lining?", "Without a lining 71.4%, and with a lining 18.2%."],
    ["Cracked pieces for K1: lining, no fan?", "For K1: lining, no fan it is 18.2%."],
    ["What is the 95 % interval of cracked pieces for K0?", "The interval is 64.0 – 79.5 %."],
    ["Cracked pieces in K0?", "71.4% (95 % interval 64.0 to 79.5%)."],
    ["How many pieces were fired?", "412 pieces, 6.20 per day."],
    ["How many kilns are there?", "The document does not give it."],
    ["Compare cracked and chipped pieces for K0", "Cracked pieces 71.4%, chipped pieces 30.5%."],
  ]) assert.deepEqual(await kinds(q, a), [], a);
  assert.deepEqual(await kinds(DOWN, "The document does not give it."), ["Cracked pieces refusal"], "it does");
});

test("a number that is not there, not a percentage, or only the end of an interval", async () => {
  assert.deepEqual(await kinds(DOWN, "From 50.6% to 18.2%."), ["50.6% absent"]);
  assert.deepEqual(await kinds(DOWN, "6.20% and 18.2%"), ["6.20% unit"]);
  assert.deepEqual(await kinds(DOWN, "From 64.0% to 18.2%."), ["64.0% bound"]);
  assert.deepEqual(await kinds("Tỷ lệ là bao nhiêu? Không lấy khoảng tin cậy.", "Từ 64,0% xuống 18,2%."), ["64,0% bound"], "naming the interval to leave it out asks for the value");
});

test("a number given to a name that is not in the document, or with a sign it does not have", async () => {
  assert.deepEqual(await kinds("How many cracked pieces in the Harbour yard?", "In the Harbour yard 71.4% cracked."), ["Harbour name"]);
  assert.deepEqual(await kinds("How many cracked pieces in the Harbour yard?", "The document does not mention the Harbour yard."), []);
  const e = [{ text: "The change is −7.2 points, and 12.0 before" }];
  assert.deepEqual(["-7.2", "−7.2", "7.2", "-12.0"].map(a => checkNumbers(e, "Change?", a).length), [0, 0, 0, 1]);
});

test("the first word of a later sentence is not a name", async () => {
  const q = "Lò nghỉ sau mấy ngày? Trong đó, cracked pieces của K0 là bao nhiêu?", found = [...await evidence(), { text: "Lò nghỉ sau 7 ngày." }];
  assert.deepEqual(checkNumbers(found, q, "Lò nghỉ sau 7 ngày. Trong đó, cracked pieces của K0 là 71,4 %."), []);
  assert.deepEqual(checkNumbers(found, "Cracked pieces of Zephyr?", "Zephyr has 71.4%.").map(i => i.value), ["Zephyr"]);
});

test("the row that was asked about comes with a later part of its table", async () => {
  const sections = await read(p("Table 5. Glaze tests") + table(row(["Glaze", "Melts at"], true), row(["Cobalt", "1111 degrees"]), ...Array.from({ length: 40 }, (_, i) => row([`Sample ${i} glaze tests glaze tests of the yard`, `${1200 + i} degrees`]))));
  const { text } = await retrieve([{ name: "Kiln.docx", type: "docx", sections }], "Glaze tests glaze tests of the yard: at what does Cobalt melt?", "row");
  assert.match(text, /Glaze = Cobalt \| Melts at = 1111 degrees/);
});

test("an interval in brackets beside its value", () => {
  const e = [{ text: "Cracked = 75.2 [52; 96] of 100" }];
  assert.deepEqual(checkNumbers(e, "Cracked?", "75.2"), []);
  assert.deepEqual(checkNumbers(e, "Cracked?", "52").map(i => i.kind), ["bound"]);
});

test("a number of another row, the wrong way round, or under the other condition", async () => {
  assert.deepEqual(await kinds(DOWN, "From 18.2% to 8.8%."), ["8.8% row"]);
  assert.deepEqual(await kinds(DOWN, "They are 30.5% and 8.8%."), ["30.5% row", "8.8% row"]);
  assert.deepEqual(await kinds(DOWN, "They fall from 18.2% to 71.4%."), ["18.2% direction"]);
  assert.deepEqual(await kinds("Tỷ lệ mảnh nứt giảm thế nào?", "Từ 18,2% đến 71,4%."), ["18,2% direction"]);
  assert.deepEqual(await kinds("Cracked pieces without and with a lining?", "Without a lining 18.2%, and with a lining 71.4%."), ["18.2% condition", "71.4% condition"]);
  assert.deepEqual(await kinds("Cracked pieces of K0?", "K0 has 22.6% cracked pieces."), ["22.6% condition"]);
});

test("grouping marks and decimal signs of both languages, list markers, codes and spelled numbers", () => {
  const prose = [{ text: "It has 1,743 claims, 90.9 percent, three kilns, KX-12 and a range of 8–15 parts." }];
  for (const a of ["1.743 mục", "1743", "90,9%", "3 kilns", "1. First\n2. Second", "KX-12", "8 to 15 parts"]) assert.deepEqual(checkNumbers(prose, "What?", a), [], a);
  assert.deepEqual(checkNumbers(prose, "What?", "1,744").map(i => i.kind), ["absent"]);
  assert.deepEqual(numbersIn("C0 has 5, RQ2 6.").map(n => n.raw), ["5", "6"]);
});

test("the second question names what does not fit and the rows that are about the question, not an answer", async () => {
  const e = await evidence(), text = numberCorrection(checkNumbers(e, DOWN, "From 64.0% to 18.2%."), e, DOWN);
  assert.match(text, /64\.0 is only one end of the range "64\.0 – 79\.5 %"/);
  assert.match(text, /Cracked pieces \| K0: no lining = 71\.4 %/);
  assert.doesNotMatch(text, /Chipped/);
  assert.match(numberCorrection([], e, "Tỷ lệ nứt?"), /in Vietnamese/);
  assert.match(numberGuidance(e), /column = value/);
  assert.equal(numberGuidance([{ text: "plain" }]), "");
});

test("'only the two percentages' is taken from the sentence, exactly, or not at all", () => {
  const f = numberFormat("Tỷ lệ nứt giảm từ bao nhiêu xuống bao nhiêu? Trả lời bằng tiếng Việt, chỉ ghi hai tỷ lệ phần trăm.");
  assert.deepEqual(f, { question: "Tỷ lệ nứt giảm từ bao nhiêu xuống bao nhiêu? Trả lời bằng tiếng Việt.", count: 2, percent: true });
  assert.equal(numberFormat("Only give the number."), null, "nothing is left to ask");
  assert.equal(numberFormat("How many kilns are there? Answer with only the number.")?.question, "How many kilns are there?");
  for (const q of ["Tên là gì? Chỉ ghi nguyên mã.", "Chỉ ghi mã và số của lò nào?", "Tỷ lệ là bao nhiêu?"]) assert.equal(numberFormat(q), null, q);
  assert.deepEqual(["Does this pass?", "Kho nào?"].map(inVietnamese), [false, true]);
  const only = a => onlyNumbers(a, numbersIn(a), f);
  assert.equal(only("Tỷ lệ giảm từ 71,4% xuống 18,2%."), "71,4% → 18,2%");
  assert.equal(only("Không có: 71.4%. Có: 18.2%, trên 412 mảnh."), "71.4%, 18.2%");
  assert.equal(only("Chỉ có 18.2%."), null);
  assert.equal(only("71.4%, 18.2% và 22.6%"), null);
});

test("a question that leans on the one before gets the last turns about the same documents only", () => {
  for (const q of ["Còn kho kia thì sao?", "What about K2?", "And at night?", "Vì sao?"]) assert.ok(leansOn(q), q);
  assert.ok(!leansOn("Tỷ lệ mảnh nứt khi không có lớp lót là bao nhiêu phần trăm?"));
  const turn = (n, focus, tail = "\n\nLưu ý: x.\n\n📄 Tài liệu · K.docx") => [{ role: "user", content: `q${n}`, focus }, { role: "assistant", content: `a${n}${tail}` }];
  const path = { kind: "learning", pathId: "p1" };
  const past = pastTurns([...turn(1, path), ...turn(2, path), ...turn(3, { kind: "learning", pathId: "p2" }), ...turn(4, undefined, ""), ...turn(5, path)], { pathId: "p1" }, "📄 Tài liệu · ");
  assert.deepEqual(past.map(t => t.content), ["q2", "a2", "q5", "a5"]);
  assert.deepEqual(pastTurns([], { pathId: "p1" }, "📄"), []);
});

const SHOP = table(
  row(["Chỉ số", "Lò Đông, tháng trước", "Lò Đông, tháng này", "Lò Tây, tháng trước", "Lò Tây, tháng này"], true),
  row(["Mẻ nung mỗi tuần", "12.5", "14.1", "8.3", "9.7"]),
  row(["Tỷ lệ mẻ nung hỏng", "21.4 %", "8.6 %", "4.2 %", "7.9 %"]),
  row(["Tỷ lệ men sai màu", "3.3 %", "2.7 %", "1.8 %", "1.5 %"]),
);
const TRIAL = table(
  row(["Metric", "A0: no training data", "A1: training data, no labels", "A2: full tutor"], true),
  row(["Wrong answers", "81.5 %", "19.6 %", "26.1 %"]),
  row(["95 % interval", "70.2 – 90.4 %", "12.3 – 28.8 %", "18.7 – 35.2 %"]),
);
const doubts = (found, question, answer) => checkNumbers(found, question, answer).map(i => `${i.value} ${i.kind}`);

test("a question's conditions name columns by what they have and what they lack", () => {
  const columns = ["A0: no training data", "A1: training data, no labels", "A2: full tutor"];
  const wanted = q => askedColumns(q, columns).wanted.map(w => w.map(c => c.slice(0, 2)).join("|"));
  assert.deepEqual(wanted("Tỷ lệ là bao nhiêu khi không có và khi có dữ liệu?"), ["A0", "A1"]);
  assert.deepEqual(wanted("Khi có dữ liệu nhưng không gắn nhãn là bao nhiêu?"), ["A1"]);
  assert.deepEqual(wanted("What was the rate without training data and with it?"), ["A0"]);
  assert.deepEqual(wanted("Bản có dữ liệu, không nhãn là bao nhiêu?"), ["A1"]);
  assert.deepEqual(wanted("Có bao nhiêu câu sai?"), []);
  assert.deepEqual(askedColumns("Gắn nhãn làm tỷ lệ đổi thế nào so với chỉ có dữ liệu?", columns).base, [columns[1]]);
  assert.deepEqual(askedColumns("Khi gắn thêm nhãn thì sao?", columns).against, [columns[1]]);
  assert.deepEqual(askedColumns("Lò Đông tháng trước ra sao?", ["Lò Đông, tháng trước", "Lò Đông, tháng này", "Lò Tây, tháng trước"]).wanted, [["Lò Đông, tháng trước"]]);
});

test("a condition set apart by a comma is held to its number", async () => {
  const found = await evidence(p("Table 2. Trial") + TRIAL), q = "Tỷ lệ trả lời sai là bao nhiêu khi không có và khi có dữ liệu?";
  assert.deepEqual(doubts(found, q, "Khi không có dữ liệu, tỷ lệ là 81,5 %. Khi có dữ liệu, tỷ lệ là 19,6 %."), []);
  assert.deepEqual(doubts(found, q, "Khi không có dữ liệu, tỷ lệ là 19,6 %. Khi có dữ liệu, tỷ lệ là 81,5 %."), ["19,6% condition", "81,5% condition"]);
  assert.deepEqual(doubts(found, q, "Khi không có dữ liệu (A0), tỷ lệ là 26,1 %. Khi có dữ liệu (A1), tỷ lệ là 19,6 %."), ["26,1% condition"]);
  assert.deepEqual(doubts(found, q, "Tỷ lệ là 81,5 %, khi không có dữ liệu, và 19,6 %, khi có dữ liệu."), []);
  assert.deepEqual(doubts(found, q, "Khi không có và khi có dữ liệu, tỷ lệ lần lượt là 81,5 % và 19,6 %."), []);
  assert.deepEqual(doubts(found, "Khi có dữ liệu, tỷ lệ trả lời sai giảm từ bao nhiêu xuống bao nhiêu?", "Khi có dữ liệu, tỷ lệ giảm từ 81,5 % xuống 19,6 %."), []);
  assert.deepEqual(doubts(found, "How often was it wrong without and with training data?", "Without training data, it was wrong 81.5 % of the time; with training data, 19.6 %."), []);
});

test("a number of a condition the question does not ask about", async () => {
  const found = await evidence(p("Table 2. Trial") + TRIAL);
  const falls = "Tỷ lệ trả lời sai giảm từ mức nào xuống mức nào khi có dữ liệu?";
  assert.deepEqual(doubts(found, falls, "A2: full tutor = 26.1 % | A0: no training data = 81.5 %").map(d => d.split(" ")[1]).at(0), "condition");
  assert.deepEqual(doubts(found, falls, "Giảm từ 81,5 % xuống 26,1 %."), ["26,1% condition"]);
  assert.deepEqual(doubts(found, falls, "Giảm từ 81,5 % xuống 19,6 %."), []);
  const labels = "Gắn nhãn làm tỷ lệ trả lời sai đổi từ mức nào thành mức nào so với chỉ có dữ liệu?";
  assert.deepEqual(doubts(found, labels, "Mức 81,5 % giảm xuống mức 19,6 %."), ["81,5% condition"]);
  assert.deepEqual(doubts(found, labels, "Tăng từ 19,6 % lên 26,1 %."), []);
  const text = numberCorrection(checkNumbers(found, falls, "Giảm từ 81,5 % xuống 26,1 %."), found, falls);
  assert.match(text, /- "Wrong answers" for "A1: training data, no labels": 19\.6 %/);
  assert.doesNotMatch(text, /does not give it/, "a way out is not offered when the row is there");
});

test("an interval is asked for: both ends of one, and nothing else", async () => {
  const found = [...await evidence(p("Table 2. Trial") + TRIAL), { text: "Another reading: 13.0 [1; 36]" }];
  const q = "Khoảng tin cậy của tỷ lệ trả lời sai khi có dữ liệu nhưng không gắn nhãn là từ bao nhiêu tới bao nhiêu?";
  assert.deepEqual(doubts(found, q, "Từ 12,3 % đến 28,8 %."), []);
  assert.deepEqual(doubts(found, q, "Từ 13.0 đến 36."), ["13.0 bound", "36 bound"]);
  assert.deepEqual(doubts(found, q, "Từ 18,7 % đến 35,2 %."), ["35,2% condition"]);
  assert.deepEqual(doubts(found, "Khoảng tin cậy của nó thì sao?", "Tỷ lệ giảm từ 81,5 % xuống 19,6 %.").filter(d => d.endsWith("bound")), ["81,5% bound", "19,6% bound"]);
});

test("a measure the document does not have is not answered with one beside it", async () => {
  const found = await evidence(p("Bảng 3. Hai lò") + SHOP);
  assert.deepEqual(doubts(found, "Tỷ lệ mẻ nung lại của Lò Đông là bao nhiêu?", "Tỷ lệ mẻ nung lại là 8.6 %."), [], "every word is known, and the label has one more");
  assert.deepEqual(doubts(found, "Tỷ lệ trả hàng của Lò Đông tháng này là bao nhiêu?", "Tỷ lệ trả hàng là 2.7 %."), ["2.7% measure"]);
  for (const [q, a] of [["Tỷ lệ mẻ nung hỏng của Lò Đông ở tháng trước và tháng này là bao nhiêu?", "21.4 % và 8.6 %."], ["Lò Tây có tỷ lệ mẻ nung hỏng tháng này là bao nhiêu?", "Là 7.9 %."], ["Tỷ lệ men sai màu của Lò Tây tăng hay giảm, từ mức nào tới mức nào?", "Giảm từ 1.8 % xuống 1.5 %."], ["Lò Đông nung mỗi tuần bao nhiêu mẻ trong tháng này?", "14.1 mẻ."]])
    assert.deepEqual(doubts(found, q, a), [], q);
  assert.deepEqual(doubts(found, "Tỷ lệ mẻ nung hỏng của Lò Đông tháng này là bao nhiêu?", "Là 7.9 %."), ["7.9% condition"]);
});

test("a question about a model or a situation is not about a picture", () => {
  for (const q of ["Tỷ lệ của mô hình GPT-4o là bao nhiêu?", "Tình hình tháng này?", "Ví dụ điển hình là gì?", "Cảnh báo ảnh hưởng gì?", "Hoàn cảnh nào?", "Quy tắc hình thành thế nào?", "Cấu hình ở đâu?"]) assert.equal(asksForPicture(q), false, q);
  for (const q of ["Hình 3 vẽ gì?", "Trong ảnh có gì?", "Sơ đồ có mấy mũi tên?", "What does the chart show?", "Mô hình trong hình 2 có mấy khối?"]) assert.equal(asksForPicture(q), true, q);
});

test("a chain of follow-up questions is searched back to the one that stands on its own", () => {
  const said = (...questions) => questions.flatMap(content => [{ role: "user", content }, { role: "assistant", content: "x" }]);
  const first = "Tỷ lệ mẻ nung hỏng của Lò Đông tháng này là bao nhiêu?";
  assert.equal(searchedWith(said(first, "Còn Lò Tây thì sao?"), "Thế khoảng tin cậy của nó?"), `${first}\nCòn Lò Tây thì sao?\nThế khoảng tin cậy của nó?`);
  assert.equal(searchedWith(said("Câu cũ không liên quan tới gì cả", first), "Còn Lò Tây?"), `${first}\nCòn Lò Tây?`);
  assert.equal(searchedWith(said(first), "Lò Đông nung bao nhiêu mẻ mỗi tuần?"), "Lò Đông nung bao nhiêu mẻ mỗi tuần?");
});

test("'the document does not say' is doubted only when it has that row and that column", async () => {
  const found = await evidence(p("Bảng 3. Hai lò") + SHOP), no = "Tài liệu không nêu thông tin này.";
  assert.deepEqual(doubts(found, "Tỷ lệ mẻ nung hỏng của Lò Đông tháng này là bao nhiêu?", no), ["Tỷ lệ mẻ nung hỏng refusal"]);
  assert.match(checkNumbers(found, "Tỷ lệ mẻ nung hỏng của Lò Đông tháng này là bao nhiêu?", no)[0].detail, /"Lò Đông, tháng này" = 8\.6 %/);
  for (const q of ["Tỷ lệ mẻ nung hỏng của Lò Bắc tháng này là bao nhiêu?", "Tỷ lệ trả hàng của Lò Đông tháng này là bao nhiêu?", "Vì sao Lò Đông nung hỏng?"]) assert.deepEqual(doubts(found, q, no), [], q);
  const trial = await evidence(p("Table 2. Trial") + TRIAL);
  assert.deepEqual(doubts(trial, "What was the rate of wrong answers without training data?", "It is not in the extract."), ["Wrong answers refusal"]);
  assert.deepEqual(doubts(trial, "What was the rate of wrong answers of GPT-4o without training data?", "It is not in the extract."), []);
  const q = "Tỷ lệ wrong answers khi có dữ liệu nhưng không gắn nhãn?\nThế khoảng tin cậy khi có dữ liệu thì sao?";
  assert.deepEqual(doubts(trial, q, "Khoảng tin cậy là 12,3 % đến 28,8 %."), [], "an interval rises from one end to the other whatever the measure does");
  assert.match(numberCorrection(checkNumbers(trial, q, "Là 19,6 %."), trial, q), /- "95 % interval" for "A1: training data, no labels": 12\.3 – 28\.8 %/);
  assert.deepEqual(doubts(trial, "Tỷ lệ wrong answers là bao nhiêu?\nThế khoảng tin cậy của nó thì sao?", "Khoảng tin cậy không được cung cấp trong bảng."), ["95 % interval refusal"], "the interval stands under its measure");
  assert.equal(plainRefusal("not in the extract", true), "Tài liệu không nêu thông tin này.");
  assert.equal(plainRefusal("Không trong extract", true), "Tài liệu không nêu thông tin này.");
  assert.equal(plainRefusal("not in the extract", false), "not in the extract");
  assert.deepEqual(["Không có 5 lò.", "Tỷ lệ giảm.", "It is not given."].map(refuses), [false, false, true]);
});

test("what a second answer may say: the level of the interval, a change that is no interval, the other row by its name", async () => {
  const found = [...await evidence(p("Table 2. Trial") + TRIAL), { text: "Wrong answers fall from 81.5 % to 19.6 %." }];
  const q = "Khoảng tin cậy của tỷ lệ wrong answers khi có dữ liệu nhưng không gắn nhãn là bao nhiêu?";
  assert.deepEqual(doubts(found, q, "Khoảng tin cậy 95 % là từ 12,3 % đến 28,8 %, ở dòng \"95 % interval\"."), []);
  assert.ok(doubts(found, q, "Là từ 81,5 % đến 19,6 %.").some(d => d.endsWith("bound")));
  const shop = await evidence(p("Bảng 3. Hai lò") + SHOP);
  assert.deepEqual(doubts(shop, "Tỷ lệ trả hàng của Lò Đông tháng này là bao nhiêu?", "Tỷ lệ trả hàng không được nêu. Bảng chỉ có tỷ lệ men sai màu là 2.7 %."), []);
  const both = "Wrong answers khi không có và khi có dữ liệu?", said = "Là 81,5 % khi không có, 19,6 % khi có dữ liệu; bản đầy đủ là 26,1 %.";
  assert.deepEqual(numbersAsked(found, both, said).map(n => n.raw), ["81,5", "19,6"]);
});

test("a row whose columns fit the conditions of the question is found beside prose that only has its words", async () => {
  const prose = Array.from({ length: 8 }, (_, i) => p(`Note ${i}. Wrong answers with training data and labels are discussed here, with labels compared with training data alone. ${"The tutor was tried in three rooms. ".repeat(25)}`)).join("");
  const sections = await read(prose + p("Table 2. Trial") + TRIAL);
  const { text } = await retrieve([{ name: "trial.docx", type: "docx", sections }], "How do wrong answers change with training data but without labels?", "p");
  assert.match(text, /Wrong answers \| A0: no training data = 81\.5 % \| A1: training data, no labels = 19\.6 %/);
});

const PARCELS = table(
  row(["Measure", "R0: no scanner", "R1: scanner, no training", "R2: full kit"], true),
  row(["Faulty parcels (Damaged or Not delivered)", "52.4 %", "31.6 %", "35.8 %"]),
  row(["95 % interval (by depot)", "44.1 – 60.3 %", "24.7 – 38.2 %", "28.9 – 43.0 %"]),
  row(["Damaged parcels", "21.7 %", "8.5 %", "12.9 %"]),
);

test("a follow-up that only changes the condition still asks for the interval", async () => {
  const e = await evidence(), first = "What is the confidence interval of cracked pieces without the lining?";
  for (const next of ["And with the lining but no fan?", "What about with the lining but without a fan?"]) {
    const q = `${first}\n${next}`;
    assert.deepEqual(checkNumbers(e, q, "With the lining but no fan it goes from 12.1 to 25.3 %."), [], next);
    assert.deepEqual(checkNumbers(e, q, "With the lining but no fan it is 18.2 %.").map(i => i.kind), ["bound"], "the value is not the interval");
    assert.match(numberCorrection(checkNumbers(e, q, "It is 18.2 %."), e, q), /12\.1 – 25\.3 %/);
  }
  assert.deepEqual(checkNumbers(e, `${first}\nAnd what is the share of chipped pieces with the lining but no fan?`, "It is 8.8 %."), [], "a follow-up with a measure of its own asks for its value");
});

test("a measure the document does not have: the second question offers no other row, and another row is not passed off in silence", async () => {
  const e = await evidence(), q = "Glazed pieces with lining, no fan: how many %?";
  const first = checkNumbers(e, q, "The share of glazed pieces is 18.2 %.");
  assert.deepEqual(first.map(i => i.kind), ["measure"]);
  const told = numberCorrection(first, e, q);
  assert.doesNotMatch(told, /Rows of the document|What these rows give|Measure = /);
  assert.match(told, /does not give it/);
  const other = "The share of cracked pieces with the lining but no fan is 18.2 %.";
  assert.deepEqual(checkNumbers(e, q, other, first).map(i => i.kind), ["measure"], "asked a second time, it still gives the number of another row");
  assert.deepEqual(checkNumbers(e, q, "The document does not give the share of glazed pieces.", first), []);
  // Words that many measures share ("tỷ lệ") do not make one the other.
  const trees = await evidence(p("Bảng 1. Vườn cam") + table(row(["Chỉ tiêu", "Không che lưới", "Có che lưới"], true), row(["Tỷ lệ cây vàng lá", "31.2 %", "14.6 %"]), row(["Tỷ lệ đậu trái", "52.8 %", "66.1 %"])));
  assert.ok(checkNumbers(trees, "Tỷ lệ cây gãy cành khi có che lưới là bao nhiêu?", "Tỷ lệ cây gãy cành là 66.1 %.").some(i => i.kind === "measure"));
});

test("a row named in full goes before one that shares a word with it", async () => {
  const e = await evidence(p("Table 2. Parcels") + PARCELS), q = "What is the share of damaged parcels with the scanner but no training?";
  assert.deepEqual(checkNumbers(e, q, "It is 8.5 %."), []);
  assert.deepEqual(checkNumbers(e, q, "It is 31.6 %.").map(i => i.kind), ["row"]);
  assert.match(numberCorrection(checkNumbers(e, q, "It is 31.6 %."), e, q), /Damaged parcels" for "R1: scanner, no training": 8\.5 %/);
  const faulty = "What is the share of faulty parcels with the scanner but no training?";
  assert.deepEqual(checkNumbers(e, faulty, "It is 31.6 %."), []);
  assert.deepEqual(checkNumbers(e, faulty, "It is 8.5 %.").map(i => i.kind), ["row"]);
  assert.deepEqual(checkNumbers(e, "What are the shares of faulty and of damaged parcels with the scanner but no training?", "Faulty parcels 31.6 % and damaged parcels 8.5 %."), []);
  assert.deepEqual(checkNumbers(e, "What is the confidence interval of faulty parcels without the scanner?", "From 44.1 to 60.3 %."), []);
});

test("a column that is exactly the condition goes before one that has more", () => {
  const columns = ["Without cover", "With cover", "With cover and heating"], vi = ["Không có mái che", "Có mái che", "Có mái che và sưởi"];
  assert.deepEqual(askedColumns("What is the yield with cover?", columns).wanted, [["With cover"]]);
  assert.deepEqual(askedColumns("What is the yield with cover and heating?", columns).wanted, [["With cover and heating"]]);
  assert.deepEqual(askedColumns("Khi có mái che, năng suất là bao nhiêu?", vi).wanted, [["Có mái che"]]);
  assert.deepEqual(askedColumns("Lắp mái che làm năng suất tăng từ mức nào tới mức nào?", vi).wanted, [["Có mái che"]]);
  assert.deepEqual(askedColumns("Khi không có mái che, năng suất là bao nhiêu?", vi).wanted, [["Không có mái che"]]);
  assert.deepEqual(askedColumns("Năng suất khi có cả mái che và sưởi là bao nhiêu?", vi).wanted, [["Có mái che và sưởi"]]);
});

test("a row is cited by the paragraph the answer was read from, not by its first cell", async () => {
  const body = p("Table 3. Requirements") + table(row(["Code", "Requirement", "Actor"], true), row(["FR-1", "A guest invites a friend; the pass ends after 9 days.", "Guest"]), row(["FR-2", "A guard checks 3 gates.", "Guard"]));
  const bytes = word(["Requirements"], { body }), q = "After how many days does the pass of a friend end?";
  const parts = await extract(bytes, "docx"), start = parts.find(s => s.table?.label === "FR-1").number;
  const found = await retrieve([{ fileId: "f", name: "Requirements.docx", type: "docx", sections: parts }], q, "place-test");
  const [source] = found.sources("It ends after 9 days.");
  assert.equal(source.ref, `đoạn ${start + 1}`);
  assert.match(found.source("It ends after 9 days."), new RegExp(`đoạn ${start + 1}(?!\\d)`));
  assert.match(source.quote, /9 days/);
  assert.deepEqual(references(selectSections(parts, q, "docx").parts, "It ends after 9 days."), [`đoạn ${start + 1}`], "a short document, read without a search");
});

const POOL = table(
  row(["Chỉ số", "Trước khi có mái vòm", "Sau khi có mái vòm", "Sau khi thêm máy sưởi"], true),
  row(["Tỷ lệ buổi bị hủy", "38.2 %", "17.4 %", "11.9 %"]),
  row(["Lượt bơi mỗi ngày", "126", "173", "208"]),
  row(["Độ đục của nước", "n/a", "2.6", "3.1"]),
);
const pool = () => evidence(p("Bảng 4. Bể bơi") + POOL);

test("columns named by before and after, and what a comparison starts from", () => {
  const columns = ["Trước khi có mái vòm", "Sau khi có mái vòm", "Sau khi thêm máy sưởi"], names = q => askedColumns(q, columns);
  assert.deepEqual(names("Trước khi có mái vòm, tỷ lệ là bao nhiêu?").wanted, [[columns[0]]]);
  assert.deepEqual(names("Tỷ lệ trước và sau khi có mái vòm là bao nhiêu?").wanted, [[columns[0]], [columns[1]]]);
  assert.deepEqual(names("Sau khi có mái vòm, rồi trước khi có, tỷ lệ lần lượt là bao nhiêu?").wanted, [[columns[1]], [columns[0]]]);
  const added = names("So với chỉ có mái vòm, thêm máy sưởi làm tỷ lệ thay đổi từ mức nào tới mức nào?");
  assert.deepEqual([added.base, added.wanted], [[columns[1]], [[columns[1]], [columns[2]]]]);
  assert.deepEqual(names("So với chỉ mái vòm, thêm máy sưởi làm tỷ lệ thay đổi ra sao?").base, [columns[1]], "said without a verb");
  assert.deepEqual(names("Có mái vòm làm tỷ lệ đi từ đâu về đâu?").opposite, [columns[0]]);
  assert.deepEqual(names("Thêm máy sưởi làm tỷ lệ đi từ đâu về đâu?").opposite, [], "the table does not say what it is without");
  assert.deepEqual(names("Từ bản chưa có mái vòm sang bản có máy sưởi, tỷ lệ đi từ đâu về đâu?").opposite, [], "the question names the start itself");
  assert.deepEqual(askedColumns("How did it change with the cover compared with no cover?", ["No cover", "Cover"]).base, ["No cover"]);
});

test("'from what to what' has two ends", async () => {
  const e = await pool(), q = "Việc có mái vòm kéo tỷ lệ buổi bị hủy từ đâu về đâu?";
  assert.deepEqual(checkNumbers(e, q, "Tỷ lệ buổi bị hủy giảm từ 38.2 % xuống 17.4 %."), []);
  const one = checkNumbers(e, q, "Tỷ lệ buổi bị hủy là 17.4 %.");
  assert.deepEqual(one.map(i => i.kind), ["change"]);
  for (const issues of [one, checkNumbers(e, q, "Tài liệu không nêu.")]) {
    const told = numberCorrection(issues, e, q);
    assert.ok(told.indexOf('"Trước khi có mái vòm": 38.2 %') > 0 && told.indexOf('"Trước khi có mái vòm": 38.2 %') < told.indexOf('"Sau khi có mái vòm": 17.4 %'), "both ends, the start first");
  }
  assert.deepEqual(checkNumbers(e, q, "Tỷ lệ buổi bị hủy đi từ 17.4 % xuống 11.9 %.").map(i => i.kind).includes("condition"), true, "another start");
  assert.deepEqual(checkNumbers(e, "Khoảng tin cậy của tỷ lệ buổi bị hủy là từ đâu đến đâu?", "Không có số liệu."), []);
});

test("'compared with only A, adding B' starts from A, also in the question after it", async () => {
  const e = await pool(), q = "So với chỉ có mái vòm, thêm máy sưởi làm tỷ lệ buổi bị hủy thay đổi từ mức nào tới mức nào?";
  assert.deepEqual(checkNumbers(e, q, "Tỷ lệ buổi bị hủy giảm từ 17.4 % xuống 11.9 %."), []);
  assert.ok(checkNumbers(e, q, "Tỷ lệ buổi bị hủy giảm từ 38.2 % xuống 11.9 %.").length);
  const next = `${q}\nVậy lượt bơi mỗi ngày thay đổi từ bao nhiêu tới bao nhiêu?`;
  assert.deepEqual(checkNumbers(e, next, "Lượt bơi mỗi ngày tăng từ 173 lên 208."), []);
  assert.deepEqual(checkNumbers(e, next, "Lượt bơi mỗi ngày tăng từ 126 lên 208.").map(i => i.kind), ["condition"]);
  assert.deepEqual(askedColumns(`${q}\nCòn trước khi có mái vòm?`, ["Trước khi có mái vòm", "Sau khi có mái vòm", "Sau khi thêm máy sưởi"]).wanted, [["Trước khi có mái vòm"]], "a condition of its own replaces the earlier one");
});

test("two rows asked together are both right, also when one value stands in the text too", async () => {
  const e = await evidence(p("Table 5. Ovens") + table(row(["Oven", "Mean heat", "Runs"], true), row(["Gas only", "81.3", "7"]), row(["Kiln with a fan", "84.9", "7"]), row(["Kiln without a fan", "79.6", "7"])) + p("Gas only reached 81.3 again in spring."));
  const q = "Mean heat của cách chỉ dùng khí (gas only) và của Kiln không quạt là bao nhiêu?";
  assert.deepEqual(checkNumbers(e, q, "Mean heat của gas only là 81.3, trong khi của Kiln không quạt là 79.6."), []);
  assert.deepEqual(checkNumbers(e, "Mean heat của gas only là bao nhiêu?", "Là 84.9.").map(i => i.kind), ["row"], "one row asked, another read");
});

test("a cell without a value is the answer", async () => {
  const e = await pool(), q = "Độ đục của nước trước khi có mái vòm là bao nhiêu?";
  const issues = checkNumbers(e, q, "Độ đục của nước là 2.6.");
  assert.deepEqual(issues.map(i => i.kind), ["condition"]);
  assert.match(numberCorrection(issues, e, q), /"Độ đục của nước" for "Trước khi có mái vòm": n\/a/);
  assert.equal(numbersBlank(e, q), true);
  assert.equal(numbersBlank(e, "Độ đục của nước sau khi có mái vòm là bao nhiêu?"), false);
  assert.equal(numbersBlank(e, "Độ đục của nước là bao nhiêu?"), false);
});

test("a name in small letters that the document does not have gets no number of the total", async () => {
  const e = await evidence(p("Table 6. Coverage of the parser") + table(row(["Library", "Found", "Recall"], true), row(["lodash", "41", "58.6 %"]), row(["express", "36", "44.2 %"]), row(["All (micro)", "77", "50.9 %"])));
  const q = "Recall của bộ đọc trên thư viện fastify là bao nhiêu?";
  const issues = checkNumbers(e, q, "Recall của bộ đọc trên thư viện fastify là 50.9 %.");
  assert.deepEqual(issues.map(i => [i.kind, i.value]), [["name", "fastify"]]);
  assert.doesNotMatch(numberCorrection(issues, e, q), /50\.9/);
  assert.deepEqual(checkNumbers(e, q, "Tài liệu không nêu thư viện fastify."), []);
  assert.deepEqual(checkNumbers(e, "Recall của bộ đọc trên thư viện express là bao nhiêu?", "Recall trên thư viện express là 44.2 %."), []);
  assert.deepEqual(checkNumbers(e, "Recall chung của bộ đọc là bao nhiêu?", "Recall chung là 50.9 %."), []);
});
