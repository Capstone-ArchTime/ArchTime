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
  const alone = await answer(kiln, "Tỷ lệ cracked pieces của K0 là bao nhiêu?");
  assert.deepEqual([alone.status, alone.data.documentNotes, alone.data.document.scope], [200, undefined, "open"], "only the open one was to be read");
  const ok = await answer(kiln, "Trong cả lộ trình, tỷ lệ cracked pieces của K0 là bao nhiêu?");
  assert.equal(ok.status, 200);
  assert.equal(ok.data.document.scope, "path");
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

test("closing the connection stops the model and saves nothing; only an answer that was already given is counted, once", async t => {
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
    go("late");
    for (let i = 0; i < 100 && (await stored())[1] < before[1] + from - 1; i++) await new Promise(r => setTimeout(r, 50));
    await new Promise(r => setTimeout(r, 150)); // and no second one comes after it
    // Before the first answer nothing was used. When the second try is stopped, the first one has been used: one run, and no answer kept.
    assert.deepEqual(await stored(), [before[0], before[1] + from - 1], `stopped at answer ${from}`);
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

/** A person and a project of their own: one person may ask 15 questions a minute. */
let people = 0;
const someone = async () => { user = await h.user(`reader${++people}`); id = await h.project(user, { name: `yard-${people}` }); token = await h.tokenOf(user); };

/** The focus the reader sends: the file that is open, with the step that holds it. */
const opened = async focus => {
  const steps = (await h.call(token, "GET", `/projects/${id}/onboarding-paths/${focus.pathId}/mine`)).body.data.path.steps;
  const { fileId, name } = steps.find(s => s.id === focus.id).material;
  return { ...focus, fileId, name };
};
const given = () => asked.at(-1)[0].content;
const LEAVE = ["Quy định nghỉ phép", "Nhân viên được nghỉ phép 14 ngày mỗi năm.", "Đơn nghỉ gửi cho trưởng nhóm."], OTHER = ["Quy định nghỉ phép", "Nhân viên được nghỉ phép 30 ngày mỗi năm.", "Mã kho là KHO-77."];

test("two documents that contradict each other: the open one answers, and the other is not read", async t => {
  if (!need(t)) return;
  await someone();
  const made = await path([["mo.docx", word(LEAVE)], ["khac.docx", word(OTHER)]]), [open, other] = await Promise.all(made.map(opened));
  reply = () => "Nhân viên được nghỉ 14 ngày.";
  for (const q of ["Nhân viên được nghỉ bao nhiêu ngày?", "Tài liệu này nói về gì?", "Tóm tắt tài liệu đang mở.", "What is this document about?", "Summarize the document that is open."]) {
    const { data, status } = await answer(open, q);
    assert.equal(status, 200, q);
    assert.match(given(), /14 ngày/, q);
    assert.doesNotMatch(given(), /30 ngày|KHO-77/, q);
    assert.match(given(), /text of "mo\.docx", the document the user has open/, q);
    assert.deepEqual(data.document, { fileId: open.fileId, name: "mo.docx", scope: "open" }, q);
    assert.ok(data.documentSources.every(s => s.fileId === open.fileId), q);
  }
  await answer(other, "Tài liệu này nói về gì?");
  assert.match(given(), /30 ngày/); assert.doesNotMatch(given(), /14 ngày/);
});

test("what the open document does not say is not answered from another; the page is told where else to look", async t => {
  if (!need(t)) return;
  await someone();
  const made = await path([["mo.docx", word(LEAVE)], ["khac.docx", word(OTHER)]]), open = await opened(made[0]);
  reply = () => "Tài liệu không nêu mã kho.";
  const { data } = await answer(open, "Mã kho là gì?");
  assert.doesNotMatch(given(), /KHO-77/);
  assert.match(data.documentNotes.join(" "), /chỉ tìm trong tài liệu đang mở.*1 tài liệu khác.*cả lộ trình/);
  reply = () => "Không có thông tin về mã kho trong extract này.";
  assert.match((await answer(open, "Mã kho là gì?")).data.documentNotes.join(" "), /chỉ tìm trong tài liệu đang mở/);
  reply = () => "Theo [khac.docx · đoạn 1–3], mã kho là KHO-77.";
  const labelled = (await answer(open, "Trong cả lộ trình, mã kho là gì?")).data;
  assert.match(labelled.answer, /^Theo khac\.docx, mã kho là KHO-77\./);
  assert.equal(labelled.documentNotes, undefined);
  reply = () => "Mã kho là KHO-77.";
  for (const [focus, q] of [[{ ...open, scope: "path" }, "Mã kho là gì?"], [open, "Trong cả lộ trình, mã kho là gì?"], [open, "So với tài liệu khác thì mã kho là gì?"]]) {
    const whole = (await answer(focus, q)).data;
    assert.match(given(), /KHO-77/, q);
    assert.equal(whole.document.scope, "path", q);
    assert.match(given(), /\[khac\.docx/, "each extract names its file");
    assert.match(whole.answer, /khac\.docx/);
  }
  reply = () => "Theo mo.docx, mã kho là KHO-77.";
  assert.match((await answer({ ...open, scope: "path" }, "Mã kho là gì?")).data.documentNotes.at(-1), /nhắc tới mo\.docx, nhưng nội dung khớp với khac\.docx/);
  await answer({ ...open, scope: "path" }, "Nhân viên được nghỉ phép bao nhiêu ngày mỗi năm?");
  assert.match(given(), /14 ngày[\s\S]*30 ngày/, "both are given, the open one first");
});

test("only a file of the version this person was given is read, and only with its own step", async t => {
  if (!need(t)) return;
  await someone();
  const [a, b] = await Promise.all((await path([["mo.docx", word(LEAVE)], ["khac.docx", word(OTHER)]])).map(opened));
  const [far] = await Promise.all((await path([["xa.docx", word(["Tài liệu của lộ trình khác"])]])).map(opened));
  const n = asked.length;
  for (const [focus, status] of [[{ ...a, fileId: b.fileId }, 404], [{ ...a, fileId: far.fileId }, 404], [{ ...a, id: "", fileId: far.fileId }, 404], [{ ...a, fileId: "000000000000000000000000" }, 404], [{ ...a, fileId: { $ne: null } }, 400], [{ ...a, scope: "all" }, 400]])
    assert.equal((await answer(focus, "Nói về gì?")).status, status, JSON.stringify(focus));
  assert.equal(asked.length, n, "the model was not asked");
  reply = () => "ok";
  assert.equal((await answer({ ...a, id: "" }, "Nói về gì?")).data.document.fileId, a.fileId, "the step is found from the file");
});

test("a follow-up goes on with the same document, a change of document leaves the earlier questions behind, null leaves it", async t => {
  if (!need(t)) return;
  await someone();
  const [a, b] = await Promise.all((await path([["mo.docx", word(LEAVE)], ["khac.docx", word(OTHER)]])).map(opened));
  reply = () => "Nhân viên được nghỉ 14 ngày.";
  const first = (await answer(a, "Nhân viên được nghỉ bao nhiêu ngày?")).data, talk = first.conversation.id;
  const next = (await answer(undefined, "Còn đơn thì gửi cho ai?", talk)).data;
  assert.deepEqual(next.document, { fileId: a.fileId, name: "mo.docx", scope: "open" });
  assert.equal(asked.at(-1).filter(m => m.role === "user").length, 2, "the question before comes along");
  reply = () => "Được 30 ngày.";
  await answer(b, "Còn tài liệu này thì sao?", talk);
  assert.match(given(), /30 ngày/); assert.equal(asked.at(-1).filter(m => m.role === "user").length, 1, "nothing that was asked of the other document");
  reply = () => "[UNKNOWN] Không rõ.";
  const general = (await answer(null, "Dự án có bao nhiêu commit?", talk)).data;
  assert.equal(general.document, undefined);
  assert.match(given(), /SNAPSHOTS/);
  const { messages } = (await h.call(token, "GET", `/projects/${id}/chat/conversations/${talk}`)).body.data.conversation;
  assert.deepEqual(messages.filter(m => m.role === "assistant").map(m => m.document?.fileId), [a.fileId, a.fileId, b.fileId, undefined]);
  assert.deepEqual(messages.filter(m => m.role === "user").map(m => m.focus?.fileId), [a.fileId, a.fileId, b.fileId, undefined]);
});
