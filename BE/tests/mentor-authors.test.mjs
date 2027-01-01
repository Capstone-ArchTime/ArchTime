// The address of an author is personal data: no model gets it, and no answer, source or saved conversation shows it.
import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { authorName, contributorNames, contributorsInOrder, withoutEmails } from "../src/domain/mentor/contributors.ts";
import { ChatHistoryUseCases } from "../src/application/use-cases/llm/ChatHistoryUseCases.ts";
import { DOCUMENT_REF, mentorProjectData, ProjectChatUseCase } from "../src/application/use-cases/llm/ProjectChatUseCase.ts";

const MAIL = "an.nguyen+dev@people.example", ANY = /@people\.example/;
const name = contributorNames("p1", "key");

test("a person keeps one code in a project, another in the next, and it never passes for a commit", () => {
  assert.match(name(MAIL), /^contributor-[0-9a-f]{6}$/);
  assert.equal(name(` ${MAIL.toUpperCase()} `), name(MAIL));
  assert.notEqual(contributorNames("p2", "key")(MAIL), name(MAIL));
  assert.notEqual(contributorNames("p1", "other key")(MAIL), name(MAIL), "nobody can work it out without the key");
});

test("addresses go out of a text; files, packages and repository addresses stay", () => {
  assert.equal(withoutEmails(`By ${MAIL}, and <${MAIL}>.`, name), `By ${name(MAIL)}, and <${name(MAIL)}>.`);
  for (const same of ["logo@2x.png", "git@github.com:owner/repo.git", "@types/node@22.1.0", "a @ b", "x@localhost"]) assert.equal(withoutEmails(same, name), same);
  assert.deepEqual([authorName("unknown", name), authorName(undefined, name), authorName("An Nguyen", name), authorName("bob", name, true)], ["unknown", "unknown", name("An Nguyen"), "bob"]);
});

const snap = (hash, more = {}) => ({ hash, fullHash: hash.padEnd(40, "0"), title: `Work\n\nCo-authored-by: An <${MAIL}>`, author: MAIL, date: new Date("2026-01-02"), files: 3, archChanges: 1, depAdded: 1, depRemoved: 0, ...more });
const evidence = { commit: "a1b2c3d", type: "ADDED", changeTitle: `Merge of ${MAIL}`, summary: `said ${MAIL}`, date: new Date("2026-01-02"), files: 1, depsAdded: 1, depsRemoved: 0, sourceFiles: [] };
const source = (total = 2) => ({
  contextVersion: "1.4",
  recentSnapshots: async () => [snap("a1b2c3d"), snap("b2c3d4e")], countSnapshots: async () => total, recentEvidences: async () => [evidence], countEvidences: async () => 1,
  latestGraph: async () => ({ hash: "a1b2c3d", title: `T ${MAIL}`, nodes: [{ id: "a.ts", name: "a.ts", type: "file" }], edges: [] }),
  mappings: async () => [{ snapshotId: "s1", components: [{ id: "c", name: "C", memberIds: ["a.ts"] }] }],
  mappedSnapshots: async () => [{ _id: "s1", hash: "a1b2c3d", date: new Date("2026-01-02"), nodes: [{ id: "a.ts", name: "a.ts", type: "file" }], edges: [] }],
  topChanges: async () => [{ hash: "a1b2c3d", date: new Date("2026-01-02"), author: MAIL, title: "x", depAdded: 1, depRemoved: 0, files: 3 }],
  namedSnapshots: async () => [snap("c3d4e5f")],
});
const project = { id: "p1", name: "api", description: `Ask ${MAIL}`, repoUrl: "https://github.com/a/b" };

test("the project data of every version, RQ2's too, holds no address", async () => {
  for (const version of ["1.2", "1.3", "1.4"]) {
    const d = await mentorProjectData(project, source(), { version, question: "What is c3d4e5f?" });
    assert.match(d.context.text, /contributor-[0-9a-f]{6}/, version);
    assert.doesNotMatch(JSON.stringify(d), ANY, version);
  }
});

test("the text of an evaluation is the same on every machine: no secret, no address, people numbered as they appear", async () => {
  const other = "binh@people.example", late = (ms, f) => async (...a) => { await new Promise(r => setTimeout(r, ms)); return f(...a); };
  const text = async (version, secret, delay) => {
    const saved = process.env.LLM_SECRET_KEY; process.env.LLM_SECRET_KEY = secret;
    try {
      const s = source(), people = contributorsInOrder();
      // Two people, read in another order on each machine.
      const data = { ...s, recentSnapshots: late(delay ? 15 : 0, async () => [snap("b2c3d4e", { author: other }), snap("a1b2c3d")]), recentEvidences: late(delay ? 0 : 15, s.recentEvidences), topChanges: async () => [{ hash: "a1b2c3d", date: new Date("2026-01-02"), author: MAIL, title: "x", depAdded: 1, depRemoved: 0, files: 3 }] };
      return people.settle((await mentorProjectData(project, data, { version, names: people.name })).context.text);
    } finally { if (saved === undefined) delete process.env.LLM_SECRET_KEY; else process.env.LLM_SECRET_KEY = saved; }
  };
  for (const version of ["1.2", "1.3"]) {
    const [one, two] = [await text(version, "machine-a", false), await text(version, "machine-b", true)];
    assert.equal(one, two, version); assert.doesNotMatch(one, ANY);
    assert.match(one, /contributor-000001[\s\S]*contributor-000002/); assert.doesNotMatch(one, /contributor-00000[3-9]/);
  }
  const { name: call, settle } = contributorsInOrder();
  assert.equal(call(MAIL), call(` ${MAIL.toUpperCase()}`)); const second = call(other);
  assert.equal(settle(`${second} then ${call(MAIL)} then ${second}, contributor-0000…`), "contributor-000001 then contributor-000002 then contributor-000001, contributor-…");
  const app = async key => { process.env.LLM_SECRET_KEY = key; try { return (await mentorProjectData(project, source(), { version: "1.4" })).context.text; } finally { delete process.env.LLM_SECRET_KEY; } };
  assert.notEqual(await app("machine-a"), await app("machine-b"), "the app goes on naming people with its own key");
});

/** A mentor whose outside model (as Gemini is called) repeats an address it was told. */
function mentor(reply, { total = 2, block } = {}) {
  const sent = [], saved = [], logged = [];
  const useCase = new ProjectChatUseCase(
    { assertCanAppend: async () => {}, append: async x => { saved.push(x); return { id: "c", title: "t" }; } },
    { record: async x => { logged.push(x); } }, { among: async () => [{ hash: "a1b2c3d", fullHash: "a1b2c3d".padEnd(40, "0"), date: new Date("2026-01-02"), depAdded: 1, depRemoved: 0 }] }, { today: async () => 0 },
    { data: source(total), snapshot: { describe: async () => block }, credits: { assertAvailable: async () => {} },
      models: { resolveForProject: async () => ({ modelId: null, modelKey: "g", pricing: null, client: { info: { provider: "gemini", model: "gemini-3.5-flash", host: "h", external: true }, complete: async messages => { sent.push(messages); return reply; } } }) } });
  return { useCase, sent, saved, logged };
}
const ask = (useCase, content, more = {}) => useCase.execute({ project, userId: `u-${Math.random()}`, messages: [{ role: "user", content }], ...more });

test("an outside model is sent no address: not from the data, the snapshot in view, nor the question", async () => {
  const block = { text: `SNAPSHOT IN VIEW\nby ${MAIL}`, cited: { snapshots: [snap("a1b2c3d")], evidences: [evidence] } };
  const { useCase, sent, saved } = mentor(`[FACT] ${MAIL} added it in \`a1b2c3d\`.`, { block });
  const r = await ask(useCase, `What did ${MAIL} do?`, { snapshotId: "64f1a2b3c4d5e6f7a8b9c0d1" });
  assert.doesNotMatch(JSON.stringify(sent), ANY);
  const code = /contributor-[0-9a-f]{6}/.exec(sent[0].at(-1).content)[0];
  assert.ok(sent[0][0].content.includes(`by ${code}`), "the same person has the same code in the question and the data");
  assert.doesNotMatch(JSON.stringify(r), ANY);
  assert.ok(r.answer.includes(code));
  assert.doesNotMatch(JSON.stringify(saved[0].answer), ANY);
});

test("what is said of the whole history gets a notice when the mentor was given a part of it", async () => {
  const reply = "[FACT] All later commits after `a1b2c3d` are from Dependabot.";
  const part = await ask(mentor(reply, { total: 50 }).useCase, "What came after?");
  assert.match(part.answer, /^\[INFERENCE\] .*\n\nNote: the mentor sees only 2 of the project's 50 commits/);
  assert.doesNotMatch((await ask(mentor(reply).useCase, "What came after?")).answer, /Note:/);
  assert.match((await ask(mentor("[FACT] Mọi commit sau `a1b2c3d` là của Dependabot.", { total: 50 }).useCase, "Sau đó có gì?")).answer, /Lưu ý: Mentor chỉ thấy 2 trong 50 commit/);
});

test("conversations saved before show no address either; the words of a document stay", async () => {
  const old = { id: "1".repeat(24), title: "t", createdAt: new Date(), updatedAt: new Date(), messages: [
    { role: "user", content: "who?", createdAt: new Date() },
    { role: "assistant", content: `By ${MAIL}`, createdAt: new Date(), evidence: { commits: ["a1b2c3d"], files: 1, dependencies: { added: 0, removed: 0 }, items: [{ commit: "a1b2c3d", title: "x", author: MAIL }] } },
    { role: "assistant", content: `Write to desk@office.example\n\n${DOCUMENT_REF}A.docx`, createdAt: new Date() },
  ] };
  const { messages } = await new ChatHistoryUseCases({ find: async () => old }).get("p1", "u", old.id);
  assert.doesNotMatch(JSON.stringify(messages), ANY);
  assert.match(messages[1].evidence.items[0].author, /^contributor-/);
  assert.match(messages[2].content, /desk@office\.example/);
});
