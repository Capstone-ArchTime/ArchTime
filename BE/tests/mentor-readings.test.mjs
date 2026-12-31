// A number that stands in the document can still be the wrong one: another row beside a right one, not the highest, two of
// them swapped, the table of another season, or a question about something the document does not have. Invented tables, no model.
import test from "node:test";
import assert from "node:assert/strict";
import { word } from "./office-files.mjs";
import { extract } from "../src/infrastructure/services/documentExcerpt.ts";
import { checkNumbers, numbersSettled } from "../src/infrastructure/services/documentNumbers.ts";
import { askedColumns, columnsNamed } from "../src/infrastructure/services/documentConditions.ts";
import { retrieve } from "../src/infrastructure/services/hybridMaterials.ts";

delete process.env.MENTOR_DOCUMENT_HOST;
const p = text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const table = rows => `<w:tbl>${rows.map(r => `<w:tr>${r.map(c => `<w:tc>${p(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
const read = async body => (await extract(word(["Notes"], { body }), "docx")).map(s => ({ text: s.text, section: s }));
const kinds = (e, q, a) => checkNumbers(e, q, a).map(i => i.kind);
const right = (e, q, ...answers) => { for (const a of answers) assert.deepEqual(checkNumbers(e, q, a), [], `${q} → ${a}`); };
const wrong = (e, q, a, ...allowed) => { const k = kinds(e, q, a); assert.ok(k.length && k.every(x => allowed.includes(x)), `${q} → ${a}: ${k.join() || "nothing said"}`); };

const TRIAL = await read(p("Table 1. Tutor trial") + table([
  ["Measure", "V0: no notes", "V1: notes, no tags", "V2: full tutor"],
  ["Scored statements (per answer)", "431 (8.62)", "377 (7.54)", "395 (7.90)"],
  ["Unsupported statements (Contradicted or Unknown)", "63.7 %", "21.9 %", "25.4 %"],
  ["Contradicted statements", "19.2 %", "6.8 %", "7.3 %"],
  ["Supported statements per solvable answer", "1.13", "4.47", "4.62"],
  ["Refusal of solvable questions", "0.0 %", "0.0 %", "0.0 %"],
  ["Citation validity", "0.0 %", "98.0 %", "99.0 %"],
]));
const BRANCHES = await read(p("Bảng 2. Ba cửa hàng") + table([
  ["Cửa hàng", "Khách mỗi ngày", "Thời gian đợi (phút)", "Tỷ lệ khách quay lại", "Tiền điện mỗi tháng (nghìn đồng)"],
  ["Hoa Sen", "73", "14.5", "61.4 %", "212"], ["Cầu Mây", "52", "9.7", "74.9 %", "238"], ["Suối Đá", "96", "22.1", "48.6 %", "187"],
]));
const READER = await read(p("Table 3. Reader accuracy") + table([
  ["Library", "Labelled", "Found", "Missed", "Precision", "Recall"],
  ["lantern", "140", "49", "91", "100.0 %", "35.0 %"], ["harbour", "90", "61", "29", "98.4 %", "67.8 %"], ["All (micro)", "230", "110", "120", "99.1 %", "47.8 %"],
]));
const SEASONS = await read(p("Table 4. Ferry line, spring") + table([
  ["Measure", "No notice", "Letter notice", "Phone notice"], ["Missed boats", "18.3 %", "12.7 %", "7.6 %"], ["Fare per guest (EUR)", "2.10", "2.45", "3.30"],
]) + p("Table 5. Ferry line, autumn") + table([
  ["Measure", "No notice", "Letter notice", "Phone notice"], ["Missed boats", "21.5 %", "14.8 %", "8.9 %"], ["Fare per guest (EUR)", "2.20", "2.60", "3.45"],
]));

test("each number is held to its own row, also beside one that is right", () => {
  const q = "What share of statements was contradicted with notes but no tags, and what share with the full tutor?";
  right(TRIAL, q, "With notes but no tags 6.8 % were contradicted, with the full tutor 7.3 %.");
  wrong(TRIAL, q, "The share of statements contradicted with notes but no tags is 21.9 %, and with the full tutor it is 7.3 %.", "row");
  right(TRIAL, "What share of statements was contradicted for the full tutor?", "7.3 % were contradicted; unsupported statements were 25.4 %.");
});

test("supported statements are not the scored ones, in a question of another language too", () => {
  const q = "Trung bình mỗi câu trả lời có bao nhiêu statement được hỗ trợ khi không có notes?";
  right(TRIAL, q, "Có 1.13 statement được hỗ trợ.");
  wrong(TRIAL, q, "Có 8.62 statement được hỗ trợ.", "row");
});

test("a value that stands in many rows is held to the row asked about", () => {
  const q = "What was the citation validity of the full tutor?";
  right(TRIAL, q, "It was 99.0 %.");
  wrong(TRIAL, q, "It was 0.0 %.", "condition");
});

test("the highest and the lowest, along a row and down a column", () => {
  const across = "Statement unsupported nhiều nhất ở điều kiện nào và chiếm bao nhiêu phần trăm?";
  right(TRIAL, across, "Nhiều nhất ở V0, 63.7 %.");
  wrong(TRIAL, across, "Nhiều nhất ở V1, 21.9 %.", "extreme");
  const down = "Cửa hàng nào có tỷ lệ khách quay lại cao nhất?";
  right(BRANCHES, down, "Cầu Mây cao nhất, 74.9 %.");
  wrong(BRANCHES, down, "Hoa Sen cao nhất, 61.4 %.", "extreme");
  wrong(BRANCHES, "Cửa hàng nào có thời gian đợi ngắn nhất?", "Hoa Sen, 14.5 phút.", "extreme");
  right(READER, "Which library had the highest recall?", "harbour, with 67.8 %.");
  wrong(READER, "Which library had the highest recall?", "lantern, with 35.0 %.", "extreme");
  right(BRANCHES, "Cửa hàng Hoa Sen có ít nhất bao nhiêu khách mỗi ngày?", "Có 73 khách.");
});

test("a column of one word counts when the question names it", () => {
  right(READER, "Recall của bộ đọc trên harbour là bao nhiêu?", "Recall là 67.8 %.");
  wrong(READER, "Recall của bộ đọc trên harbour là bao nhiêu?", "Recall là 98.4 %.", "condition");
  wrong(READER, "What was the precision for lantern?", "It was 35.0 %.", "condition");
  const missed = "How many labels did the reader miss in lantern?";
  right(READER, missed, "It missed 91 labels.");
  wrong(READER, missed, "It missed 49 labels.", "condition");
  assert.deepEqual(columnsNamed("What is the macro F1?", ["F1", "Macro F1"]), ["Macro F1"]);
  assert.deepEqual(columnsNamed("F1 là bao nhiêu?", ["Precision", "F1", "Macro F1"]), ["F1"]);
});

test("tables with a row of one name are told apart by their titles", () => {
  const q = "In autumn, what was the rate of missed boats with a phone notice?";
  right(SEASONS, q, "It was 8.9 % with a phone notice.");
  wrong(SEASONS, q, "It was 7.6 % with a phone notice.", "row");
  wrong(SEASONS, "Mùa xuân, tỷ lệ missed boats khi gọi điện là bao nhiêu?", "Là 8.9 %.", "row");
  right(SEASONS, "Mùa xuân, tỷ lệ missed boats khi gọi điện là bao nhiêu?", "Là 7.6 %.");
  right(SEASONS, "What was the rate of missed boats with a phone notice?", "7.6 % in spring and 8.9 % in autumn.");
});

test("two rows asked about: swapped, given to the wrong one, or one left out", () => {
  const q = "Tỷ lệ khách quay lại của Hoa Sen và Suối Đá lần lượt là bao nhiêu?";
  right(BRANCHES, q, "Hoa Sen và Suối Đá lần lượt là 61.4 % và 48.6 %.", "Hoa Sen là 61.4 %, còn Suối Đá là 48.6 %.", "61.4 % ở Hoa Sen và 48.6 % ở Suối Đá.");
  wrong(BRANCHES, q, "Hoa Sen và Suối Đá lần lượt là 48.6 % và 61.4 %.", "row");
  wrong(BRANCHES, q, "Tỷ lệ của Hoa Sen là 61.4 %.", "missing");
});

test("two conditions asked about: in the wrong order, or one left out", () => {
  const q = "Tỷ lệ statement unsupported khi có notes không tags và ở bản full tutor lần lượt là bao nhiêu?";
  right(TRIAL, q, "Lần lượt là 21.9 % và 25.4 %.");
  wrong(TRIAL, q, "Lần lượt là 25.4 % và 21.9 %.", "order");
  wrong(TRIAL, q, "Khi có notes không tags là 21.9 %.", "missing");
});

test("a follow-up about another measure does not keep the column of the one before", () => {
  const q = "Cửa hàng nào có tỷ lệ khách quay lại cao nhất?\nTiền điện mỗi tháng ở cửa hàng đó là bao nhiêu?";
  right(BRANCHES, q, "Tiền điện mỗi tháng ở Cầu Mây là 238 nghìn đồng.");
  wrong(BRANCHES, q, "Tiền điện mỗi tháng ở Cầu Mây là 187 nghìn đồng.", "row");
  const next = "Tỷ lệ missed boats mùa thu với phone notice là bao nhiêu?\nCòn khi gửi thư thì sao?";
  right(SEASONS, next, "Khi gửi thư, tỷ lệ là 14.8 %.");
  wrong(SEASONS, next, "Khi gửi thư, tỷ lệ là 8.9 %.", "condition");
  assert.deepEqual(askedColumns("What was it with notes?\nAnd how many were scored?", ["No notes", "With notes"]).wanted, [["With notes"]], "a condition is kept when only the measure changes");
});

test("a difference is worked out from the two values asked about", () => {
  const q = "Tỷ lệ statement unsupported của V0 cao hơn V1 bao nhiêu điểm phần trăm?";
  right(TRIAL, q, "Cao hơn 41.8 điểm phần trăm.");
  wrong(TRIAL, q, "Cao hơn 38.3 điểm phần trăm.", "absent");
});

test("a sentence with two numbers: the one for the other thing", async () => {
  const e = await read(p("In the survey, 58 % of guests preferred the phone call and 27 % preferred the letter."));
  right(e, "What share of guests preferred the phone call?", "58 %.");
  wrong(e, "What share of guests preferred the phone call?", "27 %.", "row");
});

test("something the document has nothing for gets a note, and a refusal of it is left alone", () => {
  for (const [q, a, no] of [
    ["What was the rate of missed boats with an e-mail notice in spring?", "With an e-mail notice it was 12.7 %.", "The document does not give the rate for an e-mail notice."],
    ["What percentage of boats was missed in winter?", "In winter it was 18.3 %.", "The document does not cover winter."],
    ["What was the fare per guest for a night crossing?", "It was 3.30 EUR.", "The document does not give the fare of a night crossing."],
  ]) { wrong(SEASONS, q, a, "unmatched", "name", "measure"); right(SEASONS, q, no); }
  wrong(BRANCHES, "Tỷ lệ khách quay lại của cửa hàng Hoa Sen ở nước ngoài là bao nhiêu?", "Là 61.4 %.", "unmatched");
  wrong(TRIAL, "What was the refusal of solvable questions with tags but without notes?", "It was 0.0 %.", "unmatched");
  right(TRIAL, "What was the refusal of solvable questions with tags but without notes?", "The document does not give this.");
  assert.deepEqual(kinds(SEASONS, "What was the fare per guest with a phone notice in autumn?", "The document does not give this."), ["refusal"], "this one it has");
});

test("the row is found by its name and its table's title together, in another language", async () => {
  const filler = Array.from({ length: 30 }, (_, i) => p(`Grouping and change are discussed in part ${i} of the study of clustering and labels.`)).join("");
  const body = p("Table 1. Study A mean score per alternative") + table([["Alternative", "Mean score", "Runs"], ["Clustering only", "58.1", "12"], ["Folders", "44.2", "12"]]) + filler
    + p("Table 2. Study B change detection results") + table([["Grouping", "Precision", "Recall", "F1"], ["Anchored", "31.7 %", "72.5 %", "44.1 %"], ["Clustering only", "29.3 %", "51.8 %", "37.4 %"]]);
  const file = { name: "Study.docx", type: "docx", sections: await extract(word(["Study"], { body }), "docx") };
  const q = "F1 của cách chỉ phân cụm (clustering only) ở bảng thay đổi của Study B là bao nhiêu?", found = await retrieve([file], q, "both");
  assert.match(found.text, /Clustering only \| Precision = 29\.3 % \| Recall = 51\.8 % \| F1 = 37\.4 %/);
  right(found.evidence.map(e => ({ text: e.text, section: e.section })), q, "F1 là 37.4 %.");
});

test("the interval of a rate, given whole for both ends of a change, is not the rate", async () => {
  const rows = await read(p("Table 6. Canteen trial") + table([
    ["Measure", "No booking", "Booking", "Booking and message"], ["Trays thrown away", "14.2 %", "7.7 %", "8.9 %"], ["95 % interval of trays thrown away", "11.4 – 17.1 %", "5.6 – 10.3 %", "6.8 – 11.7 %"],
  ]));
  // The question is in another language, so its words do not lead to a row.
  const q = "So với chỉ đặt chỗ, thêm tin nhắn làm tỷ lệ khay bị bỏ thay đổi từ mức nào thành mức nào?";
  wrong(rows, q, "Interval of trays thrown away: từ 5.6 – 10.3 % thành 6.8 – 11.7 %.", "bound");
  right(rows, q, "Từ 7.7 % thành 8.9 %.");
  right(rows, "What is the interval of trays thrown away with booking?", "It is 5.6 – 10.3 %.");
});

const HELPDESK = await read(p("Table 7. Helpdesk trial") + table([
  ["Measure", "H0: no manual", "H1: manual only", "H2: full desk"],
  ["Wrong replies", "44.6 %", "16.2 %", "18.9 %"], ["95 % interval (over calls)", "38.0 – 51.3 %", "11.5 – 21.7 %", "14.1 – 24.6 %"],
  ["Reference precision", "3.1 %", "72.4 %", "79.8 %"], ["Refusal of unanswerable calls", "22.7 %", "97.3 %", "98.6 %"], ["Refusal of answerable calls", "0.4 %", "1.9 %", "2.8 %"],
]));

test("the interval below one measure is not that of another", () => {
  const q = "What is the confidence interval of the reference precision for the full desk?", vi = "Khoảng tin cậy của reference precision ở bản full desk là từ đâu đến đâu?";
  wrong(HELPDESK, q, "It is 14.1 – 24.6 %.", "row"); wrong(HELPDESK, vi, "Từ 14.1 % đến 24.6 %.", "row");
  right(HELPDESK, q, "The document does not give an interval for the reference precision.");
  right(HELPDESK, "What is the confidence interval of wrong replies for the full desk?", "It is 14.1 – 24.6 %.");
  right(HELPDESK, "What is the confidence interval for the full desk?", "It is 14.1 – 24.6 %.");
});

test("what can and what cannot be answered are two measures, in a question of another language too", () => {
  const can = "Tỷ lệ từ chối nhầm câu trả lời được ở bản full desk là bao nhiêu?", cannot = "Tỷ lệ từ chối câu không trả lời được ở bản full desk là bao nhiêu?";
  right(HELPDESK, can, "Tỷ lệ này là 2.8 %."); wrong(HELPDESK, can, "Tỷ lệ này là 98.6 %.", "row");
  right(HELPDESK, cannot, "Tỷ lệ này là 98.6 %."); wrong(HELPDESK, cannot, "Tỷ lệ này là 2.8 %.", "row");
});

test("the verb of a change says which way it goes, whatever stands between its numbers", () => {
  const q = "Reference precision thay đổi từ mức nào tới mức nào từ H1 sang H2?";
  wrong(HELPDESK, q, "Reference precision giảm từ 72.4 % lên 79.8 %.", "direction");
  wrong(HELPDESK, "How did reference precision change from H1 to H2?", "It fell from 72.4 % up to 79.8 %.", "direction");
  right(HELPDESK, q, "Reference precision tăng từ 72.4 % lên 79.8 %.");
});

const DOORS = await read(p("Table 8. Gate trial") + table([
  ["Measure", "Old gate", "New gate"], ["Refusal of unregistered badges", "68.4 %", "95.1 %"], ["Refusal of registered badges", "7.3 %", "1.8 %"], ["95 % interval (refusal of registered badges)", "4.7 – 10.6 %", "0.6 – 3.9 %"], ["Badges tried", "355", "341"],
]));
const settled = (e, q, first, second) => numbersSettled(e, q, first, second, checkNumbers(e, q, first));

test("what is and what is not are two rows, and the word two columns differ by names one of them", () => {
  const q = "Khoảng tin cậy của tỷ lệ từ chối thẻ không hợp lệ ở cổng mới là từ đâu đến đâu?";
  wrong(DOORS, q, "0.6 – 3.9 %", "row"); wrong(DOORS, q, "4.7 – 10.6 %", "row", "condition");
  right(DOORS, "Cổng mới từ chối nhầm bao nhiêu phần trăm thẻ hợp lệ?", "Cổng mới từ chối nhầm 1.8 %.");
  wrong(DOORS, "Cổng mới từ chối nhầm bao nhiêu phần trăm thẻ hợp lệ?", "Cổng mới từ chối nhầm 7.3 %.", "condition");
});

test("'81 % of 234' is one value of a change", () => {
  const q = "Refusal of unregistered badges thay đổi từ mức nào tới mức nào?";
  wrong(DOORS, q, "Từ 95.1 % của 341 lên mức 68.4 % của 355.", "direction");
  right(DOORS, q, "Từ 68.4 % của 355 lên mức 95.1 % của 341.");
});

test("a follow-up with a measure of its own is not held to the one before, in another language too", () => {
  right(DOORS, "How many badges were tried at the new gate?\nCòn tỷ lệ từ chối thẻ hợp lệ thì sao?", "Tỷ lệ này giảm từ 7.3 % xuống 1.8 %.");
});

const RATES = await read(p("Table 9. Tutor claims") + table([
  ["Measure", "K0: no notes", "K1: notes"], ["Judged claims (per answer)", "431 (8.62)", "377 (7.54)"], ["Unsupported claims", "63.7 %", "21.9 %"], ["95 % interval (over topics)", "57.2 – 70.4 %", "16.8 – 27.5 %"],
]) + p("The difference K0 − K1 is +41.8 points (95 % interval +33.5 to +49.6) and K1 − K2 is −5.1 points (−9.8 to −1.2).")
  + p("Without the answers that are refusals, the unsupported rates are 62.9 % (K0) and 18.3 % (K1). Resampling the topics instead of the questions gives an interval of about −12 to +2 points for K1 − K2, and between about 31 and 52 points for K0 − K1."));

test("the values of all are not the values with something left out", () => {
  const q = "Nếu bỏ các câu trả lời là lời từ chối thì tỷ lệ phát biểu thiếu căn cứ của K0 và K1 lần lượt là bao nhiêu?";
  wrong(RATES, q, "Lần lượt là 63.7 % và 21.9 %.", "condition");
  right(RATES, q, "Lần lượt là 62.9 % và 18.3 %.");
  right(RATES, "Tỷ lệ phát biểu thiếu căn cứ của K0 và K1 lần lượt là bao nhiêu?", "Lần lượt là 63.7 % và 21.9 %.");
});

test("an interval can have signs, and one worked out in another way is not passed off as the usual one", () => {
  const q = "Khoảng tin cậy 95 % của mức chênh K1 − K2 là từ đâu đến đâu?";
  right(RATES, q, "Từ −9.8 đến −1.2 điểm.");
  wrong(RATES, q, "Từ −12 đến +2 điểm.", "unmatched");
  wrong(RATES, "What is the interval of the difference K0 − K1 in unsupported claims?", "It is 16.8 to 27.5 %.", "row", "condition");
  right(RATES, "What is the interval of the difference K0 − K1 in unsupported claims?", "It is +33.5 to +49.6 points.");
  right(RATES, "What is the interval of unsupported claims with notes?", "It is 16.8 to 27.5 %.");
  wrong(RATES, "Khoảng tin cậy 95 % của mức chênh K0 − K1 là từ đâu đến đâu?", "Từ 31 đến 52 điểm.", "unmatched", "row");
  wrong(RATES, "Khoảng tin cậy 95 % của mức chênh K0 − K1 là từ đâu đến đâu?\nCòn của mức chênh K1 − K2 thì sao?", "Từ −12 đến +2 điểm.", "unmatched");
  right(RATES, "Khoảng tin cậy của mức chênh K1 − K2 là bao nhiêu khi lấy mẫu lại theo chủ đề thay vì theo câu hỏi?", "Từ −12 đến +2 điểm.");
});

test("a second answer stands only when its numbers are found where the question leads", () => {
  const q = "Nếu bỏ các câu trả lời là lời từ chối thì tỷ lệ phát biểu thiếu căn cứ của K0 và K1 lần lượt là bao nhiêu?", first = "Lần lượt là 63.7 % và 21.9 %.";
  assert.equal(settled(RATES, q, first, "Lần lượt là 8.62 và 7.54."), false);
  assert.equal(settled(RATES, q, first, "Lần lượt là 62.9 % và 18.3 %."), true);
  const change = "How did unsupported claims change from K0 to K1?";
  assert.equal(settled(RATES, change, "They rose from 63.7 % to 21.9 %.", "They fell from 63.7 % to 21.9 %."), true);
  assert.equal(settled(RATES, "What was the rate of unsupported claims with notes?", "It was 63.7 %.", "It was 21.9 %."), true);
  assert.equal(settled(RATES, "What is the rate of unsupported claims with notes, and what was it before?", "It is 7.54, and was 8.62.", "It is 21.9 %, and was 63.7 % before."), true);
  assert.equal(settled(RATES, "What is the interval of unsupported claims with notes?", "It is 21.9 %.", 'It is 16.8 – 27.5 %, in the row "95 % interval (over topics)".'), true);
  assert.equal(settled(DOORS, "Tỷ lệ từ chối thẻ không hợp lệ ở cổng mới là bao nhiêu?", "1.8 %", "341"), false);
});

test("the source is the row the answer names, not another one with a digit of it", async () => {
  const sections = await extract(word(["Notes"], { body: p("Table 10. Gate trial") + table([
    ["Measure", "Old gate", "New gate"], ["Coverage (0 – 1)", "0.61", "0.93"], ["Refusal of registered badges", "7.3 %", "1.8 %"], ["Refusal of unregistered guests", "88.0 %", "97.5 %"], ["Refusal of registered guests", "0.0 %", "0.0 %"],
  ]) }), "docx");
  const found = await retrieve([{ fileId: "f", name: "gate.docx", type: "docx", sections }], "What is the refusal of registered guests at the new gate?", "p");
  const answer = 'The new gate refused 0 percent, by the row "Refusal of registered guests".', sources = found.sources(answer);
  assert.deepEqual(sources.map(s => s.quote), ["Refusal of registered guests 0.0 % 0.0 %"]);
  // The cell of the new gate, not the same digits of the old one.
  const row = sections.find(s => s.table?.label === "Refusal of registered guests");
  assert.equal(sources[0].ref, `đoạn ${row.table.places[2]}`);
  assert.match(found.source(answer), new RegExp(`gate\\.docx · đoạn ${row.table.places[2]} ·`));
});

const GREENHOUSE = await read(p("Table 11. Greenhouse trial") + table([
  ["Metric", "Without lamps", "With lamps", "With lamps and heating"], ["Seedlings lost", "31.4 %", "18.9 %", "7.7 %"], ["Leaks per month", "26", "19", "8"],
]));
const TRAMS = await read(p("Bảng 12. Tuyến xe điện nhỏ") + table([
  ["Chỉ tiêu", "Không có bảng giờ", "Có bảng giờ", "Có bảng giờ và loa báo"], ["Tỷ lệ chuyến trễ", "27.3 %", "15.8 %", "9.1 %"], ["Tỷ lệ ghế trống", "42.6 %", "33.9 %", "30.4 %"],
]));

test("a comparison with only one thing does not start where that thing is missing, in a table of another language too", () => {
  const first = "So với chỉ thắp đèn, thêm sưởi làm tỷ lệ cây con bị chết thay đổi từ mức nào thành mức nào?", next = `${first}\nThế số chỗ rò rỉ mỗi tháng thì sao?`;
  right(GREENHOUSE, first, "Từ 18.9 % xuống còn 7.7 %.");
  right(GREENHOUSE, next, "Từ 19 xuống còn 8.");
  wrong(GREENHOUSE, next, "Metric = Leaks per month: Từ 26 xuống còn 8.", "condition");
  const english = "Compared with only the lamps, how does adding heating change the seedlings lost?";
  right(GREENHOUSE, english, "They fall from 18.9 % to 7.7 %.");
  wrong(GREENHOUSE, english, "They fall from 31.4 % to 7.7 %.", "condition");
  // Without "only", and with a condition of its own in the follow-up, the column without lamps is a fair start.
  right(GREENHOUSE, "So với không thắp đèn, thắp đèn và sưởi làm số chỗ rò rỉ thay đổi từ mức nào thành mức nào?", "Từ 26 xuống còn 8.");
  right(GREENHOUSE, `${first}\nCòn so với khi không có gì thì số chỗ rò rỉ mỗi tháng thay đổi ra sao?`, "Từ 26 xuống còn 8.");
});

test("a measure the document does not have gets a note, also when the answer names the row it read", () => {
  const q = "Tỷ lệ chuyến huỷ khi có bảng giờ là bao nhiêu?";
  wrong(TRAMS, q, "Chỉ tiêu = Tỷ lệ chuyến trễ | Có bảng giờ = 15.8 %", "unmatched", "measure");
  wrong(TRAMS, "Tỷ lệ hành khách khi có bảng giờ là bao nhiêu?", "Chỉ tiêu = Tỷ lệ ghế trống | Có bảng giờ = 33.9 %", "unmatched");
  right(TRAMS, "Tỷ lệ hành khách khi có bảng giờ là bao nhiêu?", "Tài liệu không nêu tỷ lệ hành khách. Bảng chỉ có tỷ lệ ghế trống là 33.9 %.");
  right(TRAMS, "Tỷ lệ chuyến trễ khi có bảng giờ là bao nhiêu?", "Chỉ tiêu = Tỷ lệ chuyến trễ | Có bảng giờ = 15.8 %");
  right(BRANCHES, "Cửa hàng nào có tỷ lệ khách quay lại đều đặn cao nhất?", "Cầu Mây, 74.9 %.");
});
