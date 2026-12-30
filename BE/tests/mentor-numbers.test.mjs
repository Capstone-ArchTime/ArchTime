// The numbers of an answer about a document: tables keep their rows and columns, and a number that is not what the
// document gives for the question is found out. Small invented tables; no model.
import test from "node:test";
import assert from "node:assert/strict";
import { word } from "./office-files.mjs";
import { extract } from "../src/infrastructure/services/documentExcerpt.ts";
import { readTables } from "../src/infrastructure/services/documentTables.ts";
import { checkNumbers, numberCorrection, numberGuidance, numbersIn } from "../src/infrastructure/services/documentNumbers.ts";
import { passages, retrieve } from "../src/infrastructure/services/hybridMaterials.ts";
import { quoteOf } from "../src/infrastructure/services/documentSources.ts";
import { inVietnamese, numberFormat, onlyNumbers } from "../src/domain/mentor/answerFormat.ts";
import { leansOn, pastTurns } from "../src/domain/mentor/documentFollowUp.ts";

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
    [DOWN, "The document does not give it."],
    ["Compare cracked and chipped pieces for K0", "Cracked pieces 71.4%, chipped pieces 30.5%."],
  ]) assert.deepEqual(await kinds(q, a), [], a);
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
  const past = pastTurns([...turn(1, path), ...turn(2, path), ...turn(3, { kind: "learning", pathId: "p2" }), ...turn(4, undefined, ""), ...turn(5, path)], "p1", "📄 Tài liệu · ");
  assert.deepEqual(past.map(t => t.content), ["q2", "a2", "q5", "a5"]);
  assert.deepEqual(pastTurns([], "p1", "📄"), []);
});
