// Which passages an answer about learning documents names as its source, and which documents may be read for it.
// Retrieval runs on small invented documents; the embedding service and the chat model are local stand-ins.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { word } from "./office-files.mjs";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { citations, fuse, retrieve } from "../src/infrastructure/services/hybridMaterials.ts";
import { restoreNames } from "../src/infrastructure/services/documentExcerpt.ts";
import { ONE_DOCUMENT_PROMPT } from "../src/application/use-cases/llm/ProjectChatUseCase.ts";
import { AiCreditService } from "../src/infrastructure/services/AiCreditService.ts";
import { LlmRunService } from "../src/infrastructure/services/LlmRunService.ts";
import { LlmModelRegistry } from "../src/infrastructure/llm/registry.ts";

const doc = (name, texts, type = "docx") => ({ name, type, sections: texts.map((text, i) => ({ number: i + 1, text })) });
const REVIEW = ["Billing   /   T93", "Duplicate events", "In this training scenario, the Billing duplicate-event review code is KEST-58.", "Check the order identifier before issuing a second invoice."];
const ASK_CODE = "Theo tài liệu Word, mã kiểm tra khi Billing nhận sự kiện trùng là gì? Ghi nguyên mã.";
const review = doc("Review.docx", REVIEW);
const report = doc("Report.docx", [...Array.from({ length: 40 }, (_, i) => `Background paragraph ${"filler words ".repeat(12)}${i}`), "An invitation to join a workspace expires after seven days, that is 7 days from sending."]);
const slides = doc("Slides.pdf", ["Overview of the product", "RQ2: with project data, unsupported claims fall from 90.9% to 27.3%"], "pdf");
const DAYS = "Lời mời tham gia hết hạn sau bao nhiêu ngày?", RATE = "Trong RQ2, khi có dữ liệu dự án, tỷ lệ phát biểu thiếu căn cứ giảm từ bao nhiêu xuống bao nhiêu?";

// ── A local embedding stand-in: every text gets a vector, near the query's when it holds `near` ──
let embedServer, near = "KEST-58", mode = "up", embedCalls = 0, refuse = 0;
let h, w, n = 0, reply = "KEST-58";
const sent = [];
const client = { info: { provider: "openai-compatible", model: "stand-in", host: "127.0.0.1:9", external: false }, complete: async messages => { sent.push(messages); return reply; } };
AiCreditService.assertAvailable = async () => {};
LlmModelRegistry.resolveForProject = async () => ({ modelId: "m", modelKey: "fake", pricing: null, client, access: "source" });
LlmRunService.recordChat = async () => null;

const person = async key => { const user = await h.user(`${key}${++n}`); return { ...user, token: await h.tokenOf(user) }; };
const ok = (res, status = 200) => { assert.equal(res.status, status, res.text); return res.body.data; };
async function upload(who, projectId, name, texts) {
  const res = await fetch(`${h.base}/projects/${projectId}/onboarding-materials`, { method: "POST", body: word(texts), headers: { Authorization: `Bearer ${who.token}`, "X-File-Name": name } });
  const text = await res.text();
  assert.equal(res.status, 201, text);
  return JSON.parse(text).data.material;
}
async function path(who, projectId, materials, learners) {
  const { path } = ok(await h.call(who.token, "POST", `/projects/${projectId}/onboarding-paths`, { title: "Read", status: "published", steps: materials.map(material => ({ kind: "material", title: material.name, body: "", material })) }), 201);
  ok(await h.call(who.token, "POST", `/projects/${projectId}/onboarding-paths/${path.id}/assignments`, { userIds: learners.map(l => l.id) }));
  return path;
}
const chat = (who, projectId, pathId, stepId, content, more = {}) => h.call(who.token, "POST", `/projects/${projectId}/chat`, { messages: [{ role: "user", content }], focus: { kind: "learning", id: stepId, pathId, ...more } });

before(async () => {
  embedServer = createServer(async (req, res) => {
    embedCalls++;
    if (mode === "down" || refuse-- > 0) { res.writeHead(400).end(); return; }
    let body = "";
    for await (const part of req) body += part;
    const embeddings = JSON.parse(body).input.map(text => { const v = Array(1024).fill(0); v[text.startsWith("Instruct:") || text.includes(near) ? 0 : 1] = 1; return v; });
    res.end(JSON.stringify({ embeddings }));
  }).listen(0, "127.0.0.1");
  await once(embedServer, "listening");
  process.env.MENTOR_DOCUMENT_HOST = `127.0.0.1:${embedServer.address().port}`;
  process.env.MENTOR_EMBED_MODEL = "qwen3-embedding:0.6b";

  h = await startWorkflowApp("citation");
  if (h.unavailable) return;
  const owner = await person("owner"), learner = await person("learner"), other = await person("other"), stranger = await person("stranger");
  const project = await h.project(owner, { members: [[learner, "developer-analyst"], [other, "developer-analyst"]] }), foreign = await h.project(stranger, { name: "foreign" });
  const code = await upload(owner, project, "Review.docx", REVIEW);
  const days = await upload(owner, project, "Handbook.docx", ["Welcome", "How to join", "An invitation expires after 7 days.", "Ask a maintainer for help."]);
  const hidden = await upload(owner, project, "Hidden.docx", ["Private", "Notes", "The Billing duplicate-event review code is ZULU-77.", "End"]);
  w = { owner, learner, other, stranger, project, foreign, mine: await path(owner, project, [code, days], [learner]), one: await path(owner, project, [await upload(owner, project, "Rooms.docx", ["The desk publishes the RoomBookedV2 event."])], [learner]), theirs: await path(owner, project, [hidden], [other]) };
});
after(async () => {
  embedServer.close();
  delete process.env.MENTOR_DOCUMENT_HOST;
  delete process.env.MENTOR_EMBED_MODEL;
  if (!h.unavailable) await h.stop();
});

test("a code from a short Word file is cited at its own paragraph, with and without vectors", async () => {
  for (mode of ["up", "down"]) {
    const found = await retrieve([review], ASK_CODE, `short-${mode}`);
    assert.match(found.text, /KEST-58/);
    const by = mode === "up" ? "Hybrid RAG" : "BM25";
    for (const answer of ["KEST-58", "Mã kiểm tra là KEST-58.", "The review code is **KEST\u201158**"]) assert.equal(found.source(answer), `Review.docx · đoạn 3 · ${by}`);
    assert.equal(found.source("Tài liệu không nêu."), `Review.docx · đoạn 1–4 · ${by}`, "no code: the whole passage, not a guess");
    assert.equal(found.source("KEST-5"), `Review.docx · đoạn 1–4 · ${by}`, "part of a code is not that code");
  }
  mode = "up";
});

test("a code already in the question does not choose the paragraph", async () => {
  const found = await retrieve([review], "T93 yêu cầu ghi mã nào khi Billing nhận sự kiện trùng?", "asked");
  assert.match(found.source("T93: KEST-58"), /^Review\.docx · đoạn 3 · /);
  assert.match(found.source("T93"), /^Review\.docx · đoạn 1–4 · /);
});

test("one question over two files keeps both sources, in Vietnamese over English text", async () => {
  for (mode of ["down", "up"]) {
    near = "unsupported claims";
    const source = (await retrieve([report, slides], `${DAYS} ${RATE}`, `cross-${mode}`)).source("Hết hạn sau 7 ngày. Giảm từ 90.9% xuống 27.3%.");
    assert.match(source, /Report\.docx · [^\n]*đoạn 41/);
    assert.match(source, /Slides\.pdf · [^\n]*trang 2/);
  }
  near = "KEST-58";
});

test("a code and a fact from another file are both cited, and only the code is narrowed", async () => {
  const found = await retrieve([review, report], `${ASK_CODE.split("?")[0]}? ${DAYS}`, "mixed");
  assert.match(found.text, /KEST-58[^]*7 days|7 days[^]*KEST-58/);
  const source = found.source("KEST-58. Hết hạn sau 7 ngày.");
  assert.match(source, /Review\.docx · đoạn 3(?:\n| · )/);
  assert.match(source, /Report\.docx · [^\n]*đoạn 41/);
});

test("a bare code drops other passages of the same question only; further facts, other questions and pictures stay", () => {
  const p = (doc, query, number, text, image = false) => ({ doc, query, label: "đoạn", parts: [{ number, text }], image });
  const given = [p(0, "a", 2, "unrelated"), p(1, "a", 3, "The code is AB-12"), p(2, "b", 4, "May not import"), p(3, "a", 5, "scan", true)];
  const files = answer => [...citations(given, "Mã là gì?", answer).keys()];
  assert.deepEqual(files("Mã là AB-12"), [1, 2, 3]);
  assert.deepEqual(files("AB-12, không được import"), [0, 1, 2, 3]);
  assert.deepEqual(files("Không rõ"), [0, 1, 2, 3]);
});

test("how to write the answer is not a question of its own: a bare code cites its file only", async () => {
  const decoy = doc("Codes.docx", Array.from({ length: 6 }, (_, i) => `Mã nguyên bản ${i}: ghi nguyên mã vào sổ. ${"filler words ".repeat(60)}`));
  for (mode of ["down", "up"]) assert.match((await retrieve([decoy, review], ASK_CODE, `decoy-${mode}`)).source("KEST-58"), /^Review\.docx · đoạn 3 · (?:BM25|Hybrid RAG)$/);
  const real = await retrieve([report, review], `${DAYS} Ghi nguyên mã kiểm tra khi Billing nhận sự kiện trùng.`, "real");
  assert.match(real.text, /KEST-58/, "a full request that starts the same way is still searched");
});

test("a passage left out of the prompt for length is not cited", async () => {
  const long = Array.from({ length: 4 }, (_, i) => `alpha${i}x topic${i} ${"word ".repeat(400)}`);
  const found = await retrieve(long.map((text, i) => doc(`F${i}.pdf`, [text], "pdf")), [0, 1, 2, 3].map(i => `Where is topic${i}?`).join(" "), "budget");
  assert.ok(found.text.length < 3700);
  const cited = found.source("nothing").match(/F\d\.pdf/g);
  assert.deepEqual(cited, found.text.match(/F\d\.pdf/g));
});

test("rank fusion rewards agreement, shares tied ranks and ignores zero scores", () => {
  const [both, lexical, semantic, none] = fuse([3, 2, 0, 0], [0.9, 0, 0.5, 0]);
  assert.ok(both > lexical && both > semantic && lexical > 0 && semantic > 0);
  assert.equal(none, 0);
  const tied = fuse([1, 1]);
  assert.equal(tied[0], tied[1]);
});

test("a batch refused once is asked for again; refused twice, the words alone decide", async () => {
  refuse = 1;
  assert.match((await retrieve([review], ASK_CODE, "refused-once")).source("KEST-58"), /đoạn 3 · Hybrid RAG$/);
  refuse = 2;
  assert.match((await retrieve([review], ASK_CODE, "refused-twice")).source("KEST-58"), /đoạn 3 · BM25$/);
  refuse = 0;
});

test("vectors are asked for on this machine only", async () => {
  const saved = process.env.MENTOR_DOCUMENT_HOST, before = embedCalls;
  process.env.MENTOR_DOCUMENT_HOST = "embed.example:80";
  try { assert.match((await retrieve([review], ASK_CODE, "remote")).source("KEST-58"), /đoạn 3 · BM25$/); }
  finally { process.env.MENTOR_DOCUMENT_HOST = saved; }
  assert.equal(embedCalls, before);
});

test("over HTTP: the learner's own path is searched from any of its steps, and the exact paragraph is cited", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  for (const step of w.mine.steps) {
    const { answer } = ok(await chat(w.learner, w.project, w.mine.id, step.id, ASK_CODE, { scope: "path" }));
    assert.match(answer, /Review\.docx · đoạn 3 · Hybrid RAG$/);
    const given = JSON.stringify(sent.at(-1));
    assert.match(given, /KEST-58/);
    assert.doesNotMatch(given, /ZULU-77|Hidden/, "a file of a path this person was not given");
  }
});

test("a name cut short is completed from the extract, and only when there is no doubt", () => {
  const text = "The desk publishes the RoomBookedV2 event. PaidOnceA1 and PaidOnceB2 follow. Guests read SeatMapView.";
  const fix = (answer, question = "Tên sự kiện là gì?") => restoreNames(answer, text, question);
  assert.equal(fix("Sự kiện là **RoomBooked**. Không được import."), "Sự kiện là **RoomBookedV2**. Không được import.");
  for (const same of ["RoomBookedV2", "RoomBookedV2, không phải RoomBooked", "PaidOnce", "SeatMap", "Room", "roomBooked", "RoomBooked.ts", "src/RoomBooked", "RoomBooked-7", "RoomCancelled", "Không có trong tài liệu."]) assert.equal(fix(same), same);
  assert.equal(fix("Không có RoomBooked.", "Có sự kiện RoomBooked không?"), "Không có RoomBooked.", "the person's own word");
  assert.equal(restoreNames("RoomBooked", text + " RoomBooked is older.", ""), "RoomBooked", "both names exist");
});

test("over HTTP: one file gets its own instructions and complete names; several files keep theirs", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const saved = reply;
  try {
    reply = "Sự kiện là RoomBooked.";
    const one = ok(await chat(w.learner, w.project, w.one.id, w.one.steps[0].id, "Sự kiện tên gì?"));
    assert.match(one.answer, /^Sự kiện là RoomBookedV2\.\n\n📄 Tài liệu · Rooms\.docx · đoạn 1$/);
    assert.ok(sent.at(-1)[0].content.startsWith(ONE_DOCUMENT_PROMPT));
    const several = ok(await chat(w.learner, w.project, w.mine.id, w.mine.steps[0].id, ASK_CODE, { scope: "path" }));
    assert.match(several.answer, /^Sự kiện là RoomBooked\.\n/);
    assert.match(sent.at(-1)[0].content, /They may come from multiple files\./);
  } finally { reply = saved; }
});

test("over HTTP: a path not given, another project and a non-member are refused before the model is asked", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const before = sent.length;
  const [step] = w.mine.steps, [hidden] = w.theirs.steps;
  assert.equal((await chat(w.learner, w.project, w.theirs.id, hidden.id, ASK_CODE)).status, 404);
  assert.equal((await chat(w.learner, w.project, w.mine.id, hidden.id + "x", ASK_CODE)).status, 404);
  assert.equal((await chat(w.stranger, w.foreign, w.mine.id, step.id, ASK_CODE)).status, 404);
  assert.equal((await chat(w.stranger, w.project, w.mine.id, step.id, ASK_CODE)).status, 403);
  assert.equal(sent.length, before);
});
