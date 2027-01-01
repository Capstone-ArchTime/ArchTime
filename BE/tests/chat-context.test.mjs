// The mentor asked from a learning step, a Jira issue, a finding or an older snapshot: what the model is given, who may
// ask, and what the saved conversation keeps. The whole back end on a throwaway MongoDB; the model is a stand-in that
// records what it was sent, so no AI service is called.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { ProjectChatUseCase, SNAPSHOT_RULE, PARTIAL_RULE, SYSTEM_PROMPT } from "../src/application/use-cases/llm/ProjectChatUseCase.ts";
import { focusToStore, parseFocus, parseSnapshotId } from "../src/domain/mentor/focus.ts";
import { QUIZ_RULE } from "../src/domain/mentor/workFocus.ts";
import { AiCreditService } from "../src/infrastructure/services/AiCreditService.ts";
import { LlmRunService } from "../src/infrastructure/services/LlmRunService.ts";
import { LlmModelRegistry } from "../src/infrastructure/llm/registry.ts";
import { ArchitectureMappingModel } from "../src/infrastructure/database/models/ArchitectureMappingModel.ts";
import { ConformanceFindingModel } from "../src/infrastructure/database/models/ConformanceModels.ts";
import { EvidenceModel } from "../src/infrastructure/database/models/EvidenceModel.ts";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.ts";
import { SprintModel, TaskCommitModel, TaskModel } from "../src/infrastructure/database/models/TaskModels.ts";
import { WorkspaceModel } from "../src/infrastructure/database/models/WorkspaceModel.ts";

const MEMBER = "developer-analyst";
const sent = [];
let reply = "[UNKNOWN] The data does not say.";
const client = { info: { provider: "fake", model: "fake-1", host: "llm.example", external: true }, complete: async messages => { sent.push(messages); return reply; } };
AiCreditService.assertAvailable = async () => {};
LlmModelRegistry.resolveForProject = async () => ({ modelId: "m", modelKey: "fake", pricing: null, client });
LlmRunService.recordChat = async () => null;

let h, n = 0, w;
const person = async key => { const user = await h.user(`${key}${++n}`); return { ...user, token: await h.tokenOf(user) }; };
const ok = (res, status = 200) => { assert.equal(res.status, status, res.text); return res.body.data; };
const post = (who, body, project = w.id) => h.call(who.token, "POST", `/projects/${project}/chat`, { messages: [{ role: "user", content: "Explain this." }], ...body });
/** Asks, and returns the instructions and data the model was given. */
const ask = async (who, body, project=w.id) => { const before = sent.length, answer = ok(await post(who, body, project)); assert.equal(sent.length, before + 1); return { answer, system: sent.at(-1)[0].content }; };
const refused = async (who, body, status, project) => {
  const before = sent.length, res = await post(who, body, project);
  assert.equal(res.status, status, res.text);
  assert.equal(sent.length, before, "the model is not asked");
};
const block = (system, title) => system.slice(system.indexOf(`\n\n${title}`));

const hash = c => c.repeat(40);
const nodes = files => files.map(id => ({ id, name: id, type: "file" }));
async function snapshot(projectId, c, day, files, edges, components, extra = {}) {
  const doc = await SnapshotModel.create({ projectId, hash: c.repeat(7), fullHash: hash(c), title: `commit ${c}`, author: "dev", date: new Date(Date.UTC(2026, 9, day)), files: files.length, nodes: nodes(files), edges, ...extra });
  if (components) await ArchitectureMappingModel.create({ projectId, snapshotId: String(doc._id), generator: "cluster-only", algorithmVersion: "t", graphHash: c, components });
  return String(doc._id);
}
const evidence = (projectId, c, changeTitle) => EvidenceModel.create({ projectId, commit: c.repeat(7), changeTitle, type: "DEPENDENCY CHANGE", repository: "r", files: 2, date: new Date(), summary: `${changeTitle} summary`, depsAdded: 1, depsRemoved: 0 });

before(async () => {
  h = await startWorkflowApp("chatctx");
  if (h.unavailable) return;
  const owner = await person("owner"), dev = await person("dev"), other = await person("other"), viewer = await person("viewer"), stranger = await person("stranger");
  const id = await h.project(owner, { members: [[dev, MEMBER], [other, MEMBER]] }), foreign = await h.project(stranger, { name: "foreign" });
  const files = ["api/a.ts", "core/b.ts"];
  const old = await snapshot(id, "a", 1, files, [{ source: "core/b.ts", target: "api/a.ts" }], [
    { id: "x", name: "OldApi", role: "r", label: "INFERENCE", memberIds: ["api/a.ts"] }, { id: "y", name: "OldCore", role: "r", label: "INFERENCE", memberIds: ["core/b.ts", "gone.ts"] }]);
  const now = await snapshot(id, "b", 5, [...files, "web/new.ts"], [{ source: "api/a.ts", target: "core/b.ts" }], null, { baseHash: hash("a"), scope: "commit", rangeCommits: 1 });
  const removed = await snapshot(id, "c", 3, files, [], null, { missingSince: new Date() });
  const elsewhere = await snapshot(foreign, "d", 2, files, []);
  await evidence(id, "a", "First cut");
  await evidence(id, "b", "Turn the dependency");
  await WorkspaceModel.create({
    projectId: id,
    diagram: { components: [{ id: "c-api", name: "Public API", kind: "service", description: "Takes requests", pathPrefixes: ["api"] }, { id: "c-core", name: "Core", kind: "module", description: "", pathPrefixes: ["core"] }],
      dependencies: [{ id: "d1", source: "c-api", target: "c-core", label: "calls" }] },
  });
  const steps = [
    { kind: "question", title: "Check", body: "Think about layers.", question: { prompt: "Which layer owns rules?", options: ["The web layer", "The core layer"], correctIndex: 1, explanation: "SECRET-EXPLANATION core holds them" } },
    { kind: "component", title: "Meet the API", body: "Start at the routes.", componentId: "c-api" },
    { kind: "material", title: "Read", body: "", material: { source: "link", url: "https://docs.example.com/g.pdf", name: "Guide", type: "pdf" } },
  ];
  const makePath = async (project, by, who, extra = {}) => {
    const { path } = ok(await h.call(by.token, "POST", `/projects/${project}/onboarding-paths`, { title: "Start here", status: "published", steps, ...extra }), 201);
    if (who) ok(await h.call(by.token, "POST", `/projects/${project}/onboarding-paths/${path.id}/assignments`, { userIds: [who.id] }));
    return path;
  };
  const path = await makePath(id, owner, dev), never = await makePath(id, owner, dev, { title: "Strict", assessment: { passingScore: null, maxAttempts: 1, revealAnswers: "never" } });
  const at = new Date();
  await TaskModel.create([
    { projectId: id, key: "SHOP-1", summary: "Turn the arrow", status: "In review", statusCategory: "in-progress", assignee: "An", sprintId: "jira:1", lastImportedAt: at },
    { projectId: id, key: "SHOP-2", summary: "Nothing yet", lastImportedAt: at }, { projectId: foreign, key: "OUT-1", summary: "Foreign", lastImportedAt: at }]);
  await SprintModel.create({ projectId: id, sprintId: "jira:1", name: "Sprint 9", state: "active" });
  const link = (c, day) => ({ projectId: id, taskKey: "SHOP-1", hash: c.repeat(7), fullHash: hash(c), title: `SHOP-1 ${c}`, author: "dev", date: new Date(Date.UTC(2026, 9, day)), source: "subject", linkedAt: at });
  await TaskCommitModel.create([link("b", 5), link("c", 3), link("a", 1)]);
  const finding = async (projectId, extra) => String((await ConformanceFindingModel.create({
    projectId, snapshotId: now, snapshotHash: "bbbbbbb", commitDate: at, key: `k${++n}`, type: "undeclared-dependency", severity: "error", source: "c-api", target: "c-core", sourceName: "Public API", targetName: "Core",
    imports: [{ from: "api/a.ts", to: "core/b.ts" }], importCount: 1, files: ["api/a.ts"], ...extra }))._id);
  w = { owner, dev, other, viewer, stranger, id, foreign, old, now, removed, elsewhere, path, never,
    finding: await finding(id, { decision: { kind: "fix", note: "Move it", by: owner.id, at, assigneeId: dev.id } }), outside: await finding(foreign, {}) };
});
after(async () => { if (!h.unavailable) await h.stop(); });
const run = (name, body) => test(name, async t => (h.unavailable ? t.skip(h.unavailable) : body(t)));

run("a check question is explained without its answer, which is given only once the learner was shown it", async () => {
  const [question] = w.path.steps, focus = { kind: "learning", id: question.id, pathId: w.path.id };
  const before = await ask(w.dev, { focus });
  assert.match(before.system, /Path: Start here/);
  assert.match(before.system, /Step 1 of 3, kind question, not done yet: Check/);
  assert.match(before.system, /Option 1: The web layer\nOption 2: The core layer/);
  assert.ok(before.system.includes(QUIZ_RULE));
  assert.doesNotMatch(before.system, /SECRET-EXPLANATION|correctIndex|shown the answer: option/);

  ok(await h.call(w.dev.token, "POST", `/projects/${w.id}/onboarding-paths/${w.path.id}/steps/${question.id}/answer`, { choice: 0 }));
  assert.ok((await ask(w.dev, { focus })).system.includes(QUIZ_RULE), "a wrong answer reveals nothing");
  ok(await h.call(w.dev.token, "POST", `/projects/${w.id}/onboarding-paths/${w.path.id}/steps/${question.id}/answer`, { choice: 1 }));
  const shown = (await ask(w.dev, { focus })).system;
  assert.match(shown, /shown the answer: option 2\. SECRET-EXPLANATION/);
  assert.ok(!shown.includes(QUIZ_RULE));

  const [strict] = w.never.steps;
  ok(await h.call(w.dev.token, "POST", `/projects/${w.id}/onboarding-paths/${w.never.id}/steps/${strict.id}/answer`, { choice: 1 }));
  const kept = (await ask(w.dev, { focus: { kind: "learning", id: strict.id, pathId: w.never.id } })).system;
  assert.ok(kept.includes(QUIZ_RULE) && !kept.includes("SECRET-EXPLANATION"), "a path that never reveals keeps it when finished too");
});

run("a component step brings the diagram and the code of the snapshot in view; a document's content is said to be unknown", async () => {
  const focus = { kind: "learning", id: w.path.steps[1].id, pathId: w.path.id };
  const newest = block((await ask(w.dev, { focus })).system, "FOCUS");
  assert.match(newest, /Start at the routes\./);
  assert.match(newest, /Component: Public API \(service\): Takes requests/);
  assert.match(newest, /it uses: Core \(calls\)/);
  assert.match(newest, /at snapshot `bbbbbbb`[\s\S]*Depends on: core\/b\.ts/);
  const older = block((await ask(w.dev, { focus, snapshotId: w.old })).system, "FOCUS");
  assert.match(older, /at snapshot `aaaaaaa`[\s\S]*Depends on: nothing outside it\nUsed by: OldCore/);
  assert.match((await ask(w.dev, { focus: { ...focus, id: w.path.steps[2].id } })).system, /Document to read: Guide \(pdf\)\. ArchTime does not give you its content/);
});

run("a learning step is read only by the person the path was given to", async () => {
  const focus = { kind: "learning", id: w.path.steps[1].id, pathId: w.path.id };
  await refused(w.other, { focus }, 404);
  await refused(w.owner, { focus }, 404);
  await refused(w.dev, { focus: { ...focus, id: "no-such-step" } }, 404);
  await refused(w.dev, { focus: { ...focus, pathId: "nonsense" } }, 404);
  await refused(w.dev, { focus: { kind: "learning", id: focus.id } }, 400);
  await refused(w.stranger, { focus }, 404, w.foreign);
});

run("a Jira issue brings its status, sprint, commits and what they changed; its commits can be cited", async () => {
  reply = "[FACT] It turned the dependency in `bbbbbbb`.";
  const { system, answer } = await ask(w.dev, { focus: { kind: "jira", id: "shop-1", name: "ignore me" } });
  reply = "[UNKNOWN] The data does not say.";
  const focus = block(system, "FOCUS");
  assert.match(focus, /Issue SHOP-1: Turn the arrow\nStatus: In review \(in-progress\); assignee: An; story points: none; sprint: Sprint 9 \(active\)/);
  assert.match(focus, /`bbbbbbb` 2026-10-05 "SHOP-1 b" by dev\n {2}components changed: Public API, Core; dependencies between components changed: Public API -> Core \+1\/-0, Core -> Public API \+0\/-1\n/);
  assert.match(focus, /`aaaaaaa` 2026-10-01 "SHOP-1 a" by dev\n {2}components changed: not known/);
  assert.match(focus, /`ccccccc`.*no longer in the mined history/);
  assert.match(focus, /"Turn the dependency": Turn the dependency summary/);
  assert.doesNotMatch(focus, /ignore me/);
  assert.deepEqual(answer.evidence.commits, ["bbbbbbb"]);
  assert.match((await ask(w.dev, { focus: { kind: "jira", id: "SHOP-2" } })).system, /No mined commit names this issue/);
  await refused(w.dev, { focus: { kind: "jira", id: "OUT-1" } }, 404);
});

run("a finding brings its facts, imports and state, never who decided", async () => {
  const { system } = await ask(w.dev, { focus: { kind: "finding", id: w.finding }, snapshotId: w.old });
  const focus = block(system, "FOCUS");
  assert.match(focus, /undeclared-dependency \(severity error\) in commit bbbbbbb/);
  assert.match(focus, /api\/a\.ts imports core\/b\.ts/);
  assert.match(focus, /a fix was requested, and is not in the code yet\nNote with the decision: Move it/);
  assert.match(focus, /belongs to its own commit, not to the SNAPSHOT IN VIEW/);
  assert.ok(!system.includes(w.dev.id) && !system.includes(w.owner.id));
  await refused(w.dev, { focus: { kind: "finding", id: w.outside } }, 404);
  await refused(w.dev, { focus: { kind: "finding", id: "nope" } }, 404);
});

// Another member asks from here on: one person may ask 15 questions a minute.
run("the snapshot in view is described from its own graph, and an element is read at it", async () => {
  const { system } = await ask(w.other, { snapshotId: w.old, focus: { kind: "file", id: "api/a.ts" } });
  const [view, focus] = block(system, "SNAPSHOT IN VIEW").split("\n\nFOCUS");
  assert.ok(system.includes(SNAPSHOT_RULE));
  assert.match(view, /Commit: `aaaaaaa` 2026-10-01 "commit a"/);
  assert.match(view, /"First cut"/);
  assert.match(view, /Source files: 2; imports between them: 1/);
  assert.match(view, /- OldCore: 1 files/);
  assert.match(view, /- OldCore -> OldApi \(1 imports\)/);
  assert.doesNotMatch(view, /web\/new|gone\.ts/);
  assert.match(focus, /at snapshot `aaaaaaa`[\s\S]*Imported by \(1\): core\/b\.ts/);
  assert.match((await ask(w.other, { snapshotId: w.removed })).system, /no longer in the repository/);

  await refused(w.other, { snapshotId: w.elsewhere }, 404);
  await refused(w.other, { snapshotId: "latest" }, 400);
  await refused(w.other, { snapshotId: { $ne: null } }, 400);
  await refused(w.other, { snapshotId: w.old, focus: { kind: "file", id: "api/a.ts", snapshotId: w.now } }, 400);
});

run("without a focus or a snapshot the model gets exactly what it got before", async () => {
  const { system } = await ask(w.other, {});
  assert.ok(system.startsWith(`${SYSTEM_PROMPT}\n${PARTIAL_RULE}\n\n--- PROJECT DATA ---\nPROJECT: `));
  assert.doesNotMatch(system, /FOCUS|SNAPSHOT IN VIEW/);
  assert.equal((await ask(w.other, { focus: null, snapshotId: null })).system, system);
});

run("each saved question keeps its own focus and snapshot; one without them has neither", async () => {
  const step = { kind: "learning", id: w.path.steps[1].id, pathId: w.path.id };
  ok(await h.call(w.owner.token, "POST", `/projects/${w.id}/onboarding-paths/${w.path.id}/assignments`, { userIds: [w.owner.id] }));
  const { conversation: { id } } = (await ask(w.owner, { focus: step, snapshotId: w.old.toUpperCase() })).answer;
  const element = { kind: "dependency", id: "x", name: "Api", files: ["api/a.ts"], to: { id: "y", name: "Core" }, snapshotId: w.old };
  await ask(w.owner, { conversationId: id, focus: { kind: "jira", id: "shop-1" } });
  await ask(w.owner, { conversationId: id, focus: element });
  await ask(w.owner, { conversationId: id });
  const url = `/projects/${w.id}/chat/conversations/${id}`;
  const { messages } = ok(await h.call(w.owner.token, "GET", url)).conversation;
  assert.deepEqual(messages.map(m => [m.role, m.focus, m.snapshotId]), [
    ["user", { ...step, name: "Meet the API" }, w.old], ["assistant", undefined, undefined],
    ["user", { kind: "jira", id: "SHOP-1", name: "Turn the arrow" }, undefined], ["assistant", undefined, undefined],
    ["user", element, undefined], ["assistant", undefined, undefined],
    ["user", undefined, undefined], ["assistant", undefined, undefined],
  ]);
  assert.equal((await h.call(w.other.token, "GET", url)).status, 404);
});

run("viewers: capabilities follow the owner's setting, findings can be asked about, tasks and paths cannot", async () => {
  const can = async (who, project = w.id) => h.call(who.token, "GET", `/projects/${project}/chat/capabilities`);
  const allow = allowChat => ProjectModel.updateOne({ _id: w.id }, { $set: { viewerAccess: { publicRead: true, allowChat, dailyLimit: 10 } } });
  const finding = { focus: { kind: "finding", id: w.finding } };
  assert.deepEqual([ok(await can(w.owner)), ok(await can(w.dev)), ok(await can(w.viewer))], [{ canChat: true }, { canChat: true }, { canChat: false }]);
  await refused(w.viewer, finding, 403);
  await allow(true);
  assert.deepEqual(ok(await can(w.viewer)), { canChat: true });
  await ask(w.viewer, finding);
  await refused(w.viewer, { focus: { kind: "jira", id: "SHOP-1" } }, 403);
  await refused(w.viewer, { focus: { kind: "learning", id: w.path.steps[1].id, pathId: w.path.id } }, 404);
  await ProjectModel.updateOne({ _id: w.id }, { $set: { visibility: "private" } });
  assert.equal((await can(w.viewer)).status, 404);
  assert.equal((await h.call(null, "GET", `/projects/${w.id}/chat/capabilities`)).status, 401);
});

test("a context that cannot be read is an error, not an answer without it", async t => {
  t.mock.method(console, "error", () => {});
  const never = async () => { throw new Error("must not get this far"); };
  const uc = sources => new ProjectChatUseCase({ assertCanAppend: never, append: never }, { record: never }, { among: never }, { today: never }, sources);
  const input = { project: { id: "p", name: "P", repoUrl: "r" }, userId: "ctx", messages: [{ role: "user", content: "?" }] };
  const unavailable = e => e.statusCode === 503;
  await assert.rejects(uc({}).execute({ ...input, focus: { kind: "finding", id: "f" } }), unavailable);
  await assert.rejects(uc({ work: { describe: async () => { throw new Error("database down"); } } }).execute({ ...input, focus: { kind: "learning", id: "s", pathId: "p" } }), unavailable);
  await assert.rejects(uc({ snapshot: { describe: async () => { throw new Error("database down"); } } }).execute({ ...input, snapshotId: "a".repeat(24) }), unavailable);
});

test("only the known fields of a focus are read, and saved file lists are bounded", () => {
  assert.deepEqual(parseFocus({ kind: "jira", id: " ab-1 ", files: ["x"], correctIndex: 1, pathId: "p" }), { kind: "jira", id: "AB-1" });
  assert.equal(parseSnapshotId(""), null);
  const files = Array.from({ length: 400 }, (_, i) => `${i}${"é".repeat(400)}`);
  const stored = focusToStore({ kind: "dependency", id: "a", files, to: { id: "b", files } });
  assert.ok(stored.files.length > 0 && Buffer.byteLength(JSON.stringify(stored)) < 90_000);
});

run("assigned upload stays on the approved local model; other learners and external follow-ups get no document", async () => {
  const reader=await person("reader"), unassigned=await person("unassigned");
  const project=await h.project(w.owner,{members:[[reader,MEMBER],[unassigned,MEMBER]]});
  const {default:PDF}=await import("pdfkit");
  const {MongoMaterialStore}=await import("../src/infrastructure/repositories/MongoMaterialStore.ts");
  const pdf=new PDF(), chunks=[];
  const done=new Promise(resolve=>pdf.on("data",c=>chunks.push(c)).on("end",resolve));
  pdf.text("Orientation example").addPage().text("Training event AmberRiver2026").end();
  await done;
  const file=await new MongoMaterialStore().save(project,w.owner.id,{type:"pdf",name:"Lesson.pdf",bytes:Buffer.concat(chunks)});
  const {path}=ok(await h.call(w.owner.token,"POST",'/projects/'+project+'/onboarding-paths',{
    title:"Attached example",status:"published",steps:[{kind:"material",title:"Open file",body:"Read this.",material:{source:"upload",...file}}]
  }),201);
  ok(await h.call(w.owner.token,"POST",'/projects/'+project+'/onboarding-paths/'+path.id+'/assignments',{userIds:[reader.id]}));
  const focus={kind:"learning",id:path.steps[0].id,pathId:path.id};
  await refused(unassigned,{focus},404,project);
  await refused(reader,{focus},403,project);
  const old=client.info,host=process.env.MENTOR_DOCUMENT_HOST;
  let id;
  try {
    client.info={provider:"openai-compatible",host:"127.0.0.1:11467",model:"local",external:false};
    process.env.MENTOR_DOCUMENT_HOST="127.0.0.1:11467";
    // A file the path does not have is refused, and never replaced by the one it has.
    await refused(reader,{focus:{...focus,fileId:"000000000000000000000000"}},404,project);
    const {system,answer}=await ask(reader,{focus},project);
    assert.match(system,/AmberRiver2026/);
    assert.match(answer.answer,/Lesson.pdf.*trang 2/);
    id=answer.conversation.id;
  } finally {
    client.info=old;
    if(host===undefined)delete process.env.MENTOR_DOCUMENT_HOST;
    else process.env.MENTOR_DOCUMENT_HOST=host;
  }
  await refused(reader,{conversationId:id},403,project);
});
