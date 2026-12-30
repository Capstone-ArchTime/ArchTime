// Which passages of the learning documents reach the model: word matching only, on small invented documents.
import test from "node:test";
import assert from "node:assert/strict";
import { word } from "./office-files.mjs";
import { extract } from "../src/infrastructure/services/documentExcerpt.ts";
import { overlap, rank } from "../src/infrastructure/services/documentSearch.ts";
import { citations, retrieve } from "../src/infrastructure/services/hybridMaterials.ts";

delete process.env.MENTOR_DOCUMENT_HOST;
const doc = (name, texts, type = "docx") => ({ name, type, sections: texts.map((text, i) => ({ number: i + 1, text })) });
const best = (texts, q) => { const s = rank(texts, q); return s.indexOf(Math.max(...s)); };
const row = text => `<w:tr><w:tc><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:tc></w:tr>`;
const table = rows => `<w:tbl>${rows.map(row).join("")}</w:tbl>`;
const line = text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;

test("plurals and the words inside a setting's name are matched", () => {
  assert.equal(best(["The kiln room", "One lantern per bench"], "How many lanterns?"), 1);
  assert.equal(best(["The kiln room", "Set KILN_INTERVAL_MINUTES to 15"], "What is the interval in minutes?"), 1);
  assert.equal(best(["Set KILN_INTERVAL_MINUTES to 15", "Set KILN_INTERVAL_LIMIT to 4"], "What is KILN_INTERVAL_LIMIT?"), 1);
  assert.deepEqual(rank(["status analysis"], "statu analysi"), [0], "words that merely end in s are left alone");
});

test("overlap is low for a question in another language", () => {
  const texts = ["The kiln opens at seven"];
  assert.equal(overlap(texts, "kiln opens?"), 1);
  assert.equal(overlap(texts, "Lò nung mở cửa lúc mấy giờ?"), 0);
  assert.equal(overlap(texts, "?"), 0);
});

test("a passage of a Word file reaches the model whole, not as its best line only", async () => {
  const { text } = await retrieve([doc("Kiln.docx", ["Kiln schedule", "Opens", "07:15", "Closes", "18:40"])], "Kiln schedule: when does it open and close?", "whole");
  for (const part of ["07:15", "18:40"]) assert.ok(text.includes(part), part);
});

test("the list of a document's versions is read as such, whatever the language of its heading", async () => {
  for (const heading of ["Record of changes", "I. Record of Changes", "Revision history:", "Lịch sử sửa đổi", "Theo dõi thay đổi"]) {
    const parts = await extract(word(["Cover"], { body: line(heading) + table(["v2", "Kiln limit rewritten"]) + line("Kiln limit") + table(["1240"]) }), "docx");
    assert.deepEqual(parts.filter(p => p.history).map(p => p.text), ["v2", "Kiln limit rewritten"], heading);
  }
  const plain = await extract(word(["Changes"], { body: table(["Kiln limit"]) }), "docx");
  assert.ok(plain.every(p => !p.history));
});

test("the version list comes after the content, unless the question is about changes", async () => {
  const filler = "general words about the workshop ".repeat(25);
  const file = doc("Kiln.docx", ["Kiln limit rewritten for the kiln", filler, filler, "The kiln limit is 1240 degrees", filler]);
  file.sections[0].history = true;
  const first = async q => (await retrieve([file], q, "history")).text.split("\n")[0];
  assert.match(await first("What is the kiln limit?"), /1240/);
  assert.match(await first("What changed about the kiln limit rewritten?"), /rewritten/);
});

test("a passage without any number of the answer is not named as its source, unless the answer says yes or no", () => {
  const p = (doc, number, text) => ({ doc, query: "a", label: "đoạn", parts: [{ number, text }], image: false });
  const given = [p(0, 1, "The kiln is behind the yard"), p(1, 2, "Limit 1240")];
  const files = answer => [...citations(given, "Kiln limit?", answer).keys()];
  assert.deepEqual(files("The limit is 1240"), [1]);
  assert.deepEqual(files("No, 1240"), [0, 1]);
  assert.deepEqual(files("Behind the yard"), [0, 1]);
});

test("the source is narrowed to the lines that hold the answer's numbers", () => {
  const parts = ["Kiln", "Limit 1240", "Cooling 90", "Yard"].map((text, i) => ({ number: i + 1, text }));
  const refs = answer => [...citations([{ doc: 0, query: "a", label: "đoạn", parts, image: false }], "Kiln?", answer).get(0)];
  assert.deepEqual(refs("1240"), ["đoạn 2"]);
  assert.deepEqual(refs("1240, then 90"), ["đoạn 2", "đoạn 3"]);
  assert.deepEqual(refs("unknown"), ["đoạn 1–4"]);
});
