// Questions about learning documents through the real routes, files, reader processes and database. Only the model is a
// stand-in: a server on this computer that says what it was asked, and can keep a question waiting.
import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { word } from "./office-files.mjs";

const asked = [];
let reply = () => "ok", closed = 0;
const model = http.createServer((req, res) => {
  let body = "";
  req.on("data", d => { body += d; }).on("end", async () => {
    const messages = JSON.parse(body).messages;
    asked.push(messages);
    let done = false;
    res.on("close", () => { if (!done) closed++; });
    const content = await reply(messages, asked.length);
    done = true;
    if (!res.destroyed) res.setHeader("Content-Type", "application/json").end(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
  });
});
await new Promise(r => model.listen(0, "127.0.0.1", r));
const host = `127.0.0.1:${model.address().port}`;
Object.assign(process.env, { LLM_PROVIDER: "openai-compatible", LLM_MODEL: "stand-in", LLM_BASE_URL: `http://${host}/v1`, MENTOR_DOCUMENT_HOST: host, MENTOR_LOCAL_ONLY: "1", MENTOR_EMBED_MODEL: "", MENTOR_VISION_MODEL_ID: "", ARCHTIME_PREVIEW_WARM: "0", AI_CREDIT_ENFORCE: "false" });
const { startWorkflowApp } = await import("./workflow-harness.mjs");
const { LlmRunModel } = await import("../src/infrastructure/database/models/LlmRunModel.ts");
const { ChatConversationModel } = await import("../src/infrastructure/database/models/ChatConversationModel.ts");
const { extract, READERS } = await import("../src/infrastructure/services/documentExcerpt.ts");

const cell = t => `<w:tc><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`, row = c => `<w:tr>${c.map(cell).join("")}</w:tr>`;
const KILN = word(["Table 1. Kiln results"], { body: `<w:tbl>${[["Measure", "K0: no lining", "K1: lining"], ["Cracked pieces", "71.4 %", "18.2 %"], ["95 % interval", "64.0 – 79.5 %", "12.1 – 25.3 %"]].map(row).join("")}</w:tbl>` });
const GATE = word(["Table 1. Gate trial"], { body: `<w:tbl>${[["Measure", "Old gate", "New gate"], ["Coverage (0 – 1)", "0.61", "0.93"], ["Refusal of registered badges", "7.3 %", "1.8 %"], ["Refusal of registered guests", "2.4 %", "0.0 %"], ["Badges tried", "355", "341"]].map(row).join("")}</w:tbl>` });
let h, id, token, user;
before(async () => {
  h = await startWorkflowApp("mentordoc");
  if (h.unavailable) return;
  user = await h.user("pm"); id = await h.project(user); token = await h.tokenOf(user);
});
after(async () => { if (h && !h.unavailable) await h.stop(); model.closeAllConnections(); await new Promise(r => model.close(r)); });
const need = t => { if (h.unavailable) t.skip(h.unavailable); return !h.unavailable; };

/** A published path given to the user, with one step for each file; bytes written as `broken` after the upload was accepted. */
async function path(files) {
  const steps = [];
  for (const [name, bytes, broken] of files) {
    const r = await fetch(`${h.base}/projects/${id}/onboarding-materials`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "X-File-Name": name }, body: bytes });
    const { data } = await r.json();
    assert.equal(r.ok, true);
    if (broken) {
      const { default: mongoose } = await import("mongoose");
      for (const { name: c } of await mongoose.connection.db.listCollections({ name: /\.chunks$/ }).toArray())
        await mongoose.connection.db.collection(c).updateMany({ files_id: new mongoose.Types.ObjectId(data.material.fileId) }, [{ $set: { data: Buffer.alloc(bytes.length, 7) } }]);
    }
    steps.push({ kind: "material", title: name, body: "Read it.", material: data.material });
  }
  const made = await h.call(token, "POST", `/projects/${id}/onboarding-paths`, { title: "Kilns", status: "published", steps });
  assert.ok(made.status < 300, made.text);
  const pathId = made.body.data.path.id;
  assert.ok((await h.call(token, "POST", `/projects/${id}/onboarding-paths/${pathId}/assignments`, { userIds: [user.id] })).status < 300);
  const own = (await h.call(token, "GET", `/projects/${id}/onboarding-paths/${pathId}/mine`)).body.data.path.steps;
  return own.map(s => ({ kind: "learning", id: s.id, pathId }));
}
const ask = (focus, content, conversationId, signal) => fetch(`${h.base}/projects/${id}/chat`, { method: "POST", signal, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ role: "user", content }], focus, ...(conversationId ? { conversationId } : {}) }) });
const answer = async (...a) => { const r = await ask(...a); return { status: r.status, retry: r.headers.get("retry-after"), ...(await r.json()) }; };
const until = async (ok, what) => { for (let i = 0; !(await ok()); i++) { assert.ok(i < 200, what); await new Promise(r => setTimeout(r, 25)); } };
const stored = async () => [await ChatConversationModel.countDocuments({ projectId: id }), await LlmRunModel.countDocuments({ projectId: id })];

test("a wrong number is asked about once more; what is still wrong is said, and the answer is not replaced", async t => {
  if (!need(t)) return;
  const [kiln] = await path([["kiln.docx", KILN]]);
  const q = "Cracked pieces fall from what to what? Only write the two percentages.";
  asked.length = 0; reply = (_, n) => n === 1 ? "From 64.0% to 18.2%." : "Cracked pieces fall from 71.4% to 18.2% with a lining.";
  const good = (await answer(kiln, q)).data;
  assert.match(good.answer, /^71\.4% → 18\.2%\n/);
  assert.equal(good.documentNotes, undefined);
  assert.equal(asked[0].at(-1).content, "Cracked pieces fall from what to what?", "the shape is given to the checked sentence");
  assert.match(asked[1].at(-1).content, /64\.0 is only one end of the range/);
  assert.match(good.documentSources[0].quote, /Cracked pieces 71\.4 % 18\.2 %/);
  reply = () => "From 64.0% to 18.2%.";
  const bad = (await answer(kiln, q)).data;
  assert.match(bad.answer, /^From 64\.0% to 18\.2%\.\n\nNote: 64\.0% could not be matched/);
  assert.equal(bad.documentNotes.length, 1);
  assert.ok(bad.answer.includes(bad.documentNotes[0]));
  const saved = await ChatConversationModel.findById(bad.conversation.id).lean();
  assert.equal(saved.messages[0].content, q, "the question is kept as it was asked");
});

test("a second answer that is free of doubts but not found where the question leads does not take the note away", async t => {
  if (!need(t)) return;
  // Someone else, whose questions do not count towards the limit the tests below are about.
  const first = [user, id, token];
  user = await h.user("lead"); id = await h.project(user); token = await h.tokenOf(user);
  t.after(() => { [user, id, token] = first; });
  const [gate] = await path([["gate.docx", GATE]]);
  // The rate with something left out is not in the table; the second answer gives counts of another row.
  asked.length = 0; reply = (_, n) => n === 1 ? "The rates are 7.3 % and 1.8 %." : "They are 355 and 341.";
  const kept = (await answer(gate, "If the staff badges are left out, what is the rate of refusal of registered badges at the old and the new gate?")).data;
  assert.equal(asked.length, 2);
  assert.match(kept.answer, /^The rates are 7\.3 % and 1\.8 %\./);
  assert.match(kept.documentNotes[0], /could not be matched/);
  // The source is the row the answer names, not another one with a digit of it.
  reply = () => 'The new gate refused 0 percent, by the row "Refusal of registered guests".';
  const named = (await answer(gate, "What is the refusal of registered guests at the new gate?")).data;
  assert.deepEqual(named.documentSources.map(s => s.quote), ["Refusal of registered guests 2.4 % 0.0 %"]);
  // The right numbers with the wrong word: the note says so.
  reply = () => "It rose from 7.3 % of 355 up to 1.8 % of 341.";
  const way = (await answer(gate, "How did the refusal of registered badges change from the old gate to the new gate?")).data;
  assert.match(way.documentNotes[0], /says rise or fall the other way round/);
});

test("'the document does not say' is never turned into a number", async t => {
  if (!need(t)) return;
  const [kiln] = await path([["kiln.docx", KILN]]);
  asked.length = 0; reply = (_, n) => n === 1 ? "The document does not give it." : "It was 18.2% with a lining.";
  const kept = (await answer(kiln, "What was the rate of cracked pieces with a glass lining?")).data;
  assert.match(kept.answer, /^The document does not give it\./);
  const had = (await answer(kiln, "What was the rate of cracked pieces with a lining?"));
  assert.equal(asked.length, 2, "one request for each question");
  assert.equal(had.data.answer.startsWith("It was 18.2%"), true);
  reply = () => "The document does not give it.";
  asked.length = 0;
  const noted = (await answer(kiln, "What was the rate of cracked pieces with a lining?")).data;
  assert.equal(asked.length, 1);
  assert.match(noted.answer, /^The document does not give it\./);
  assert.match(noted.documentNotes[0], /has a row "Cracked pieces" that may answer this/);
});

test("another document of the path that cannot be read is left out and named; the one that is open must be read", async t => {
  if (!need(t)) return;
  const [kiln, torn] = await path([["kiln.docx", KILN], ["torn.docx", word(["Yard rules", "Closed at night"]), true]]);
  reply = () => "71.4% without a lining.";
  const ok = await answer(kiln, "Tỷ lệ cracked pieces của K0 là bao nhiêu?");
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.data.documentNotes, ['Lưu ý: không đọc được "torn.docx" trong lộ trình, nên câu trả lời chưa xét tới.']);
  assert.ok(ok.data.answer.includes(ok.data.documentNotes[0]));
  const before = await stored(), n = asked.length;
  assert.equal((await answer(torn, "When is it closed?")).status, 400);
  assert.deepEqual([asked.length, await stored()], [n, before]);
});

test("a question that follows another gets it as context, from the same path only, without the app's own lines", async t => {
  if (!need(t)) return;
  const [kiln] = await path([["kiln.docx", KILN]]), [other] = await path([["yard.docx", word(["The yard closes at 18:40"])]]);
  reply = () => "Without a lining 71.4% crack.";
  const first = (await answer(kiln, "How many cracked pieces without a lining?")).data;
  reply = () => "It closes at 18:40.";
  await answer(other, "When does the yard close?", first.conversation.id);
  asked.length = 0; reply = () => "With a lining 18.2% crack.";
  assert.equal((await answer(kiln, "And with one?", first.conversation.id)).status, 200);
  assert.deepEqual(asked[0].slice(1), [
    { role: "user", content: "How many cracked pieces without a lining?" }, { role: "assistant", content: "Without a lining 71.4% crack." }, { role: "user", content: "And with one?" },
  ]);
});

test("closing the connection stops the model; nothing is saved, logged or charged", async t => {
  if (!need(t)) return;
  const [kiln] = await path([["kiln.docx", KILN]]);
  for (const from of [1, 2]) { // while the first answer is written, and while the second try is
    const before = await stored(), was = closed, gone = new AbortController();
    asked.length = 0; let go; const held = new Promise(r => { go = r; });
    reply = (_, n) => n === from ? held : "From 64.0% to 18.2%.";
    const waiting = ask(kiln, "Cracked pieces fall from what to what?", undefined, gone.signal);
    await until(() => asked.length === from, "the model is asked");
    gone.abort();
    await assert.rejects(waiting, { name: "AbortError" });
    await until(() => closed === was + 1, "the request to the model is closed");
    go("late"); await new Promise(r => setTimeout(r, 150));
    assert.deepEqual(await stored(), before);
  }
});

test("documents are read a few at a time; more wait, too many are told when to come back, and who leaves gives up the place", async t => {
  const now = READERS.waitMs, usual = { ...READERS };
  t.after(() => Object.assign(READERS, usual));
  READERS.waiting = 4;
  const gone = new AbortController();
  const jobs = Array.from({ length: 7 }, (_, i) => extract(KILN, "docx", "", i === 5 ? gone.signal : undefined));
  const settled = Promise.allSettled(jobs);
  await assert.rejects(extract(KILN, "docx"), e => e.statusCode === 503 && e.retryAfterSeconds > 0);
  gone.abort();
  await assert.rejects(jobs[5], { name: "CancelledError" });
  const results = await settled;
  assert.deepEqual(results.map(r => r.status), ["fulfilled", "fulfilled", "fulfilled", "fulfilled", "fulfilled", "rejected", "fulfilled"]);
  assert.ok(results.every((r, i) => i === 5 || r.value.length === 4));
  READERS.waitMs = 1;
  const late = await Promise.allSettled(Array.from({ length: 5 }, () => extract(KILN, "docx")));
  assert.deepEqual(late.map(r => r.reason?.statusCode), [undefined, undefined, undefined, 503, 503]);
  READERS.waitMs = now;
  const stop = new AbortController(), reading = extract(KILN, "docx", "", stop.signal);
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(reading, { name: "CancelledError" });
  assert.equal((await extract(KILN, "docx")).length, 4, "its place is free again");
  if (!need(t)) return;
  const [kiln] = await path([["kiln.docx", KILN]]);
  Object.assign(READERS, { active: 0, waiting: 0 });
  const before = await stored(), told = await answer(kiln, "Cracked pieces?");
  assert.deepEqual([told.status, told.error.code, told.retry, told.error.retryAfterSeconds], [503, "SERVICE_UNAVAILABLE", "10", 10]);
  assert.deepEqual(await stored(), before);
});

test("asking too quickly is refused with the time to wait, in the header and in the body", async t => {
  if (!need(t)) return;
  const [kiln] = await path([["kiln.docx", KILN]]);
  reply = () => "71.4% without a lining.";
  let told;
  for (let i = 0; i < 16 && told?.status !== 429; i++) told = await answer(kiln, "Cracked pieces of K0?");
  assert.deepEqual([told.status, told.error.code], [429, "RATE_LIMITED"]);
  assert.ok(told.error.retryAfterSeconds > 0 && told.error.retryAfterSeconds <= 60, String(told.error.retryAfterSeconds));
  assert.equal(told.retry, String(told.error.retryAfterSeconds));
  assert.match(told.error.message, /too quickly/);
});
