// The process that reads a document: one that ends early is told from a file that cannot be read, and one scan read from the
// sources again and again gives all its pages each time.
import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { extract, readerHeapMb, readMaterial } from "../src/infrastructure/services/documentExcerpt.ts";
import { asksOverview, oneLine, questionOf, searchedWith } from "../src/domain/mentor/documentFollowUp.ts";
import { passages, retrieve } from "../src/infrastructure/services/hybridMaterials.ts";

const fixture = name => readFileSync(new URL(`./fixtures/mentor-vision/${name}`, import.meta.url));
/** Another file with the same pages: what was read of the first is not used again. */
const again = (bytes, n) => Buffer.concat([bytes, Buffer.from(`\n% ${n}\n`)]);
const store = files => ({ open: async (_project, id) => ({ file: { fileId: id, name: `${id}.docx`, type: files[id].type }, stream: Readable.from([files[id].bytes]) }) });

test("the reader has more memory when it also compiles the sources, and a server can set it", () => {
  assert.deepEqual([readerHeapMb(true, {}), readerHeapMb(false, {})], [384, 192]);
  for (const [set, mb] of [["300", 300], ["99999", 4096], ["ten", 192], ["0", 192], ["", 192]]) assert.equal(readerHeapMb(false, { ARCHTIME_READER_HEAP_MB: set }), mb, set);
});

test("a reader that runs out of memory is a 503 of its own, and the log says why without the file's name or words", async t => {
  const said = [];
  t.mock.method(console, "warn", (...a) => said.push(a.join(" ")));
  process.env.ARCHTIME_READER_HEAP_MB = "20";
  try {
    await assert.rejects(readMaterial(store({ secret: { type: "pdf", bytes: fixture("scan.pdf") } }), "p", "secret", "What is this?"),
      e => e.statusCode === 503 && e.reason === "document_reader_failed" && e.retryAfterSeconds === 10 && !/heap|code|memory/i.test(e.message));
  } finally { delete process.env.ARCHTIME_READER_HEAP_MB; }
  assert.equal(said.length, 1); assert.match(said[0], /ended early \(memory\): pdf, \d+ KB, after \d+ ms, exit code/); assert.doesNotMatch(said[0], /secret|[\\/]/);
  assert.ok((await extract(fixture("editable.pptx"), "pptx")).length, "its place is free again");
});

test("a damaged file is a 400 of its own; another one of the path that fails is only named", async () => {
  const files = { bad: { type: "docx", bytes: Buffer.from("bad") }, good: { type: "pptx", bytes: fixture("editable.pptx") } };
  await assert.rejects(readMaterial(store(files), "p", "bad", "What is this?"), e => e.statusCode === 400 && e.reason === "document_unreadable");
  assert.deepEqual((await readMaterial(store(files), "p", "good", "January", [{ id: "bad", name: "Bad" }])).unread, ["Bad"]);
});

test("the same scan is read whole every time", async () => {
  for (let n = 0; n < 3; n++) {
    const pages = await extract(again(fixture("long-scan.pdf"), n), "pdf", "Archive retention");
    assert.deepEqual(pages.map(p => p.number).sort(), [1, 2, 3, 4, 5, 6], `reading ${n + 1}`);
    assert.match(pages.find(p => p.number === 6).text, /183/);
  }
});

test("a summary asked for on several lines is one to the chat and to the search alike", async () => {
  for (const q of ["Tóm tắt tài liệu này\nngắn gọn thôi", "Summarise this document\r\n\r\nin three points", "What is\nthis document about", "Tài liệu này viết về gì?\nTrả lời ngắn", "Ngắn gọn thôi\nTóm tắt tài liệu này"]) {
    assert.ok(asksOverview(q), q);
    assert.ok(asksOverview(questionOf(searchedWith([], q))), q);
    assert.ok(asksOverview(questionOf(searchedWith([{ role: "user", content: "What is the kiln limit?" }], `${q}\nthat one`))), q);
  }
  for (const q of ["What is the limit?\nAnd the speed?", "Nhiệt độ nung\nlà bao nhiêu"]) assert.ok(!asksOverview(q) && !asksOverview(questionOf(searchedWith([], q))), q);
  assert.equal(oneLine("What is the limit?\n\n How long \n it takes"), "What is the limit? How long; it takes", "each line is still searched for");
  assert.equal(questionOf(searchedWith([{ role: "user", content: "Summarise it\nall" }], "and that?")), "and that?", "the question before does not decide");
  const sections = Array.from({ length: 40 }, (_, i) => ({ number: i + 1, text: i ? `Paragraph ${i} about points and short words ${"x ".repeat(400)}` : "This handbook explains the kiln." }));
  const file = { name: "a.docx", type: "docx", fileId: "a", title: "a", preview: null, sections };
  assert.ok(passages([file, file]).length > 3);
  const found = await retrieve([file, { ...file, fileId: "b" }], searchedWith([], "Summarise these documents\nin short points"), "p");
  assert.match(found.text, /This handbook explains the kiln/);
});
