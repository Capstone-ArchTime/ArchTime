// The PDF preview of learning documents and the places an answer came from: what may be opened, who may see it, and that
// pages, quotes and areas are right. Conversions use the LibreOffice of this computer and are skipped when it has none.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createServer, ServerResponse } from "node:http";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { changed, word } from "./office-files.mjs";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { areaOf, pageOf, quoteOf, sourcesOf } from "../src/infrastructure/services/documentSources.ts";
import { extract } from "../src/infrastructure/services/documentExcerpt.ts";
import { AiCreditService } from "../src/infrastructure/services/AiCreditService.ts";
import { LlmRunService } from "../src/infrastructure/services/LlmRunService.ts";
import { LlmModelRegistry } from "../src/infrastructure/llm/registry.ts";

const dir = mkdtempSync(path.join(tmpdir(), "archtime-preview-test-"));
process.env.ARCHTIME_PREVIEW_DIR = path.join(dir, "server");
const { MaterialPreviews, findConverter, materialPreviews, previewKey } = await import("../src/infrastructure/services/materialPreview.ts");
const converter = findConverter();
const none = converter ? false : "LibreOffice is not on this computer";
const fixture = name => readFileSync(new URL(`./fixtures/mentor-vision/${name}`, import.meta.url));
const options = { dir: path.join(dir, "own"), converter: () => converter, timeoutMs: 120_000, maxBytes: 1e9, maxAgeMs: 1e9 };
const pdfOf = async ({ stream, size }) => { const bytes = Buffer.concat(await stream.toArray()); assert.equal(bytes.length, size); assert.equal(bytes.subarray(0, 5).toString(), "%PDF-"); return bytes; };

let h, w, reply = "KEST-58", n = 0;
const client = { info: { provider: "openai-compatible", model: "stand-in", host: "127.0.0.1:9", external: false }, complete: async () => reply };
AiCreditService.assertAvailable = async () => {};
LlmModelRegistry.resolveForProject = async () => ({ modelId: "m", modelKey: "fake", pricing: null, client, access: "source" });
LlmRunService.recordChat = async () => null;
const ok = (res, status = 200) => { assert.equal(res.status, status, res.text); return res.body.data; };
const person = async key => { const user = await h.user(`${key}${++n}`); return { ...user, token: await h.tokenOf(user) }; };
const upload = async (who, projectId, name, bytes) => {
  const res = await fetch(`${h.base}/projects/${projectId}/onboarding-materials`, { method: "POST", body: bytes, headers: { Authorization: `Bearer ${who.token}`, "X-File-Name": name } });
  assert.equal(res.status, 201);
  return (await res.json()).data.material;
};
const get = (who, projectId, fileId, end = "/preview") => fetch(`${h.base}/projects/${projectId}/onboarding-materials/${fileId}${end}`, { headers: who ? { Authorization: `Bearer ${who.token}` } : {} });

const REVIEW = ["Billing / T93", "Duplicate events", "The Billing duplicate-event review code is KEST-58.", "Check the order identifier."];
before(async () => {
  h = await startWorkflowApp("preview");
  if (h.unavailable) return;
  const owner = await person("owner"), learner = await person("learner"), visitor = await person("visitor");
  const project = await h.project(owner, { members: [[learner, "developer-analyst"]] }), other = await h.project(owner, { name: "other" });
  const pdf = await upload(owner, project, "scan.pdf", fixture("scan.pdf")), docx = await upload(owner, project, encodeURIComponent("Quy trình.docx"), word(REVIEW));
  const { path } = ok(await h.call(owner.token, "POST", `/projects/${project}/onboarding-paths`, { title: "Read", status: "published", steps: [docx, pdf].map(material => ({ kind: "material", title: material.name, body: "", material })) }), 201);
  ok(await h.call(owner.token, "POST", `/projects/${project}/onboarding-paths/${path.id}/assignments`, { userIds: [learner.id] }));
  w = { owner, learner, visitor, project, other, pdf, docx, path };
});
after(async () => { if (!h.unavailable) await h.stop(); rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });

// ── What may be opened ──
test("macros, embedded objects, linked content and active fields are refused before a converter runs", async () => {
  let asked = 0;
  const web = createServer((_, res) => { asked++; res.end("x"); }).listen(0, "127.0.0.1");
  await once(web, "listening");
  const url = `http://127.0.0.1:${web.address().port}/x`;
  // Nothing is there to run: a file that passes the check ends as "not available", one that does not as "not opened".
  const previews = new MaterialPreviews({ ...options, dir: path.join(dir, "refused"), converter: () => path.join(dir, "no-such-program") });
  const field = (...codes) => `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r>${codes.map(c => `<w:r><w:instrText>${c}</w:instrText></w:r>`).join("")}<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>x</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>`;
  const unsafe = {
    "a macro project": word(["x"], { extra: [["word/VBAPROJECT.BIN", "x"]] }),
    "an OLE object": word(["x"], { rels: [["oleObject", "embeddings/oleObject1.bin"]], extra: [["word/embeddings/oleObject1.bin", "x"]] }),
    "an ActiveX control": word(["x"], { extra: [["word/activeX/activeX1.xml", "<x/>"]] }),
    "a remote template": word(["x"], { rels: [["attachedTemplate", url, "External"]] }),
    "a linked picture": word(["x"], { rels: [["image", url, "External"]] }),
    "a picture on a file share": word(["x"], { rels: [["image", "file://///127.0.0.1/share/x.png", "external"]] }),
    "an imported HTML part": word(["x"], { rels: [["aFChunk", "part.xml"]] }),
    "a DDE field": word(["x"], { body: field(" DDEAUTO c:\\\\x") }),
    "a DDE field in pieces": word(["x"], { body: field(" D", "DE", "AUTO x") }),
    "a simple field": word(["x"], { body: `<w:p><w:fldSimple w:instr=" INCLUDETEXT &quot;x&quot; "/></w:p>` }),
    "an external entity": word(["x"], { extra: [["word/footnotes.xml", '<!DOCTYPE a [<!ENTITY b SYSTEM "file:///c:/x">]><a>&b;</a>']] }),
    "a slide that starts a program": await changed(fixture("Billing-chart.pptx"), (name, bytes) => /slides\/slide1\.xml$/.test(name) ? bytes.toString().replace("</p:cSld>", '<x action="ppaction://program"/></p:cSld>') : bytes),
  };
  for (const [what, bytes] of Object.entries(unsafe)) await assert.rejects(previews.open(what.includes("slide") ? "pptx" : "docx", bytes), { statusCode: 422, message: /not opened for preview/ }, what);
  const ordinary = word(["x"], { rels: [["hyperlink", "https://example.com/", "External"]], body: field(" PAGEREF _Toc1 \\h ") });
  await assert.rejects(previews.open("docx", ordinary), { statusCode: 503 }, "links and page numbers are ordinary");
  await assert.rejects(previews.open("docx", Buffer.from("not a zip")), { statusCode: 422, message: /could not be converted/ });
  await assert.rejects(new MaterialPreviews({ ...options, converter: () => null }).open("docx", ordinary), { statusCode: 503, message: /not available/ });
  assert.equal(asked, 0);
  assert.deepEqual(readdirSync(path.join(dir, "refused", "jobs")), [], "nothing is left behind");
  web.close();
});

test("conversion: pictures are placed, a hidden slide is kept, one job serves two readers, a slow one is stopped", { skip: none }, async () => {
  const previews = new MaterialPreviews(options), flow = fixture("Billing-flow.docx");
  const hidden = await changed(fixture("Billing-chart.pptx"), (name, bytes) => /slides\/slide1\.xml$/.test(name) ? bytes.toString().replace("<p:sld ", '<p:sld show="0" ') : bytes);
  assert.notDeepEqual(hidden, fixture("Billing-chart.pptx"));
  const [a, b] = await Promise.all([previews.open("docx", flow).then(pdfOf), previews.open("docx", flow).then(pdfOf)]);
  assert.deepEqual(a, b);
  await previews.open("pptx", hidden).then(pdfOf);
  assert.equal((await previews.index(previewKey(hidden))).pages.length, 1);

  const preview = await previews.index(previewKey(flow)), sections = await extract(flow, "docx", "sơ đồ hình 1");
  const image = sections.find(s => s.image);
  assert.deepEqual([image.picture.nth, image.picture.of], [0, 1]);
  const [source] = sourcesOf([{ doc: 0, query: "", ref: "hình 1", parts: [{ number: 1, text: image.text, section: image }] }], [{ fileId: "f", name: "flow.docx", type: "docx", preview }], "Khối nào?", "Archive");
  assert.equal(source.page, 1);
  assert.ok(source.rect.width > 0.2 && source.rect.height > 0.1 && source.rect.x + source.rect.width <= 1);
  assert.equal(await previews.index(previewKey(Buffer.from("another file"))), null);

  const impatient = new MaterialPreviews({ ...options, timeoutMs: 1 });
  await assert.rejects(impatient.open("docx", word(["slow"])), { statusCode: 503, message: /too long/ });
  assert.deepEqual(readdirSync(path.join(options.dir, "jobs")), []);
});

// ── Places ──
test("a quote is verbatim and short, and holds the number or code of the answer", () => {
  const text = `${"Background words. ".repeat(30)}Unsupported claims fall from 90.9% to 27.3% with project data. ${"More words. ".repeat(30)}`;
  const quote = quoteOf({ text }, "Giảm từ bao nhiêu xuống bao nhiêu?", "90,9% xuống 27,3%");
  assert.equal(quote, "Unsupported claims fall from 90.9% to 27.3% with project data.");
  const long = `${"alpha beta ".repeat(60)}code KEST-58 here ${"gamma delta ".repeat(60)}`, cut = quoteOf({ text: long }, "Mã?", "KEST-58");
  assert.ok(cut.length <= 220 && long.includes(cut) && cut.includes("KEST-58"));
  assert.equal(quoteOf({ text: "Title Expires after seven days. Other", lines: ["Title", "Expires after seven days.", "Other"] }, "Bao nhiêu ngày?", "7 ngày"), "Expires after seven days.");
});

test("the page of a quote is given only when it is certain", () => {
  const preview = { pages: ["contentsrules12", "rulesabillwaits45minutes", "rulesappendix"], images: [] };
  assert.equal(pageOf(preview, "A bill waits 45 minutes.", ""), 2);
  assert.equal(pageOf(preview, "Rules", ""), undefined);
  assert.equal(pageOf(preview, "Not there", ""), undefined);
});

test("OCR words give the area of the quote; a paragraph number is never a page", () => {
  const words = ["Ready", "event:", "KEST-58", "ends"].map((text, i) => ({ text, x: 0.1 + i * 0.2, y: 0.5, width: 0.15, height: 0.05 }));
  assert.ok(Math.abs(areaOf(words, "event: KEST-58").x - 0.3) < 1e-9);
  assert.equal(areaOf(words, "missing"), undefined);
  const files = [{ fileId: "s", name: "s.pdf", type: "pdf" }, { fileId: "d", name: "d.docx", type: "docx" }];
  const cited = [
    { doc: 1, query: "a", ref: "đoạn 9", parts: [{ number: 9, text: "Nothing about it." }] },
    { doc: 0, query: "a", ref: "trang 2", parts: [{ number: 2, text: "Ready event: KEST-58 ends", section: { number: 2, text: "", words, lines: ["Ready event: KEST-58 ends"] } }] },
    { doc: 1, query: "b", ref: "đoạn 4", parts: [{ number: 4, text: "Access ends when the owner leaves." }] },
  ];
  const [scan, para, ...rest] = sourcesOf(cited, files, "Mã?", "KEST-58, do chủ sở hữu.");
  assert.deepEqual([scan.fileId, scan.page, scan.rect.x, scan.quote], ["s", 2, 0.1, "Ready event: KEST-58 ends"]);
  assert.deepEqual([para.fileId, para.ref, para.page, para.quote], ["d", "đoạn 4", undefined, "Access ends when the owner leaves."]);
  assert.deepEqual(rest, [], "a passage without the code is not a place for the same question");
});

test("a scan is read with the place of each word", async () => {
  const [page] = await extract(fixture("scan.pdf"), "pdf", "trang 1");
  const [source] = sourcesOf([{ doc: 0, query: "", ref: "trang 1", parts: [{ number: 1, text: page.text, section: page }] }], [{ fileId: "s", name: "scan.pdf", type: "pdf" }], "Sự kiện tên gì?", "OrderReadyT47");
  assert.match(source.quote, /OrderReadyT47/);
  assert.ok(source.rect.width < 0.6 && source.rect.height < 0.15, JSON.stringify(source.rect));
});

// ── Over HTTP ──
test("a preview has the rights of a download, and the download is as before", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const res = await get(w.learner, w.project, w.pdf.fileId);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  assert.match(res.headers.get("content-disposition"), /^inline; /);
  assert.equal(res.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), fixture("scan.pdf"));
  for (const [who, project, id, status] of [[null, w.project, w.pdf.fileId, 401], [w.visitor, w.project, w.pdf.fileId, 403], [w.visitor, w.project, w.docx.fileId, 403], [w.owner, w.other, w.docx.fileId, 404], [w.owner, w.project, "0".repeat(24), 404], [w.owner, w.project, "x", 404]]) {
    assert.equal((await get(who, project, id)).status, status);
  }
  const original = await get(w.learner, w.project, w.docx.fileId, "");
  assert.match(original.headers.get("content-disposition"), /^attachment; /);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), word(REVIEW));
  const bad = await upload(w.owner, w.project, "linked.docx", word(["x"], { rels: [["image", "http://127.0.0.1:9/x.png", "External"]] }));
  if (converter) assert.equal((await get(w.owner, w.project, bad.fileId)).status, 422);
});

test("the headers of a file leave before its first bytes", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const flush = ServerResponse.prototype.flushHeaders, early = [];
  ServerResponse.prototype.flushHeaders = function () { early.push([this.req.originalUrl.endsWith("/preview"), this.headersSent]); return flush.call(this); };
  try {
    for (const end of ["/preview", ""]) assert.deepEqual(Buffer.from(await (await get(w.learner, w.project, w.pdf.fileId, end)).arrayBuffer()), fixture("scan.pdf"));
  } finally { ServerResponse.prototype.flushHeaders = flush; }
  assert.deepEqual(early, [[true, false], [false, false]]);
});

test("an answer names its places, the same in the reply and in the history", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const ask = async (step, content, conversationId, scope) => ok(await h.call(w.learner.token, "POST", `/projects/${w.project}/chat`, { conversationId, messages: [{ role: "user", content }], focus: { kind: "learning", id: w.path.steps[step].id, pathId: w.path.id, ...(scope ? { scope } : {}) } }));
  reply = "KEST-58";
  const question = "Mã kiểm tra khi Billing nhận sự kiện trùng là gì? Ghi nguyên mã.";
  // Asked from the other file's step: the place is still in the file that has the code.
  const first = await ask(1, question, undefined, "path");
  assert.match(first.answer, /📄 Tài liệu · Quy trình\.docx · đoạn 3/);
  assert.deepEqual(first.documentSources, [{ fileId: w.docx.fileId, name: "Quy trình.docx", type: "docx", ref: "đoạn 3", quote: REVIEW[2] }], "no preview yet, so no page");
  if (converter) {
    const shown = await get(w.learner, w.project, w.docx.fileId);
    assert.equal(shown.status, 200, "converted");
    assert.match(shown.headers.get("content-disposition"), /Quy%20tr%C3%ACnh\.pdf/);
    assert.equal(Buffer.from(await shown.arrayBuffer()).subarray(0, 5).toString(), "%PDF-");
    assert.equal((await get(w.visitor, w.project, w.docx.fileId)).status, 403, "a stored preview is guarded too");
  }
  const second = await ask(0, question, first.conversation.id);
  assert.equal(second.documentSources[0].page, converter ? 1 : undefined);
  const { conversation } = ok(await h.call(w.learner.token, "GET", `/projects/${w.project}/chat/conversations/${first.conversation.id}`));
  assert.deepEqual(conversation.messages.map(m => m.documentSources), [undefined, first.documentSources, undefined, second.documentSources]);
  assert.equal((await h.call(w.owner.token, "GET", `/projects/${w.project}/chat/conversations/${first.conversation.id}`)).status, 404);
});

test("one conversion at a time unless the server says otherwise, and the probe waits in the same line", async () => {
  const { previewsAtOnce, previewHeapMb } = await import("../src/infrastructure/services/materialPreview.ts");
  assert.deepEqual([undefined, "", "0", "x", "2", "99"].map(v => previewsAtOnce({ ARCHTIME_PREVIEW_CONCURRENCY: v })), [1, 1, 1, 1, 2, 4]);
  assert.deepEqual([undefined, "10", "512"].map(v => previewHeapMb({ ARCHTIME_PREVIEW_HEAP_MB: v })), [256, 256, 512]);
  let now = 0, most = 0;
  const dir2 = path.join(dir, "line"), previews = new MaterialPreviews({ dir: dir2, converter: () => "x", timeoutMs: 1, maxBytes: 1, maxAgeMs: 1 });
  previews.convertsText = async () => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 30)); now--; return true; };
  const busy = previews.enter().then(() => { now++; most = Math.max(most, now); setTimeout(() => { now--; previews.leave(); }, 60); });
  await busy;
  assert.equal(await previews.check(), "ready");
  assert.equal(most, 1, "no second LibreOffice beside the first");
});
