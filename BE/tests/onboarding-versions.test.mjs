import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { PROJECT, fakeDeps, goodPath, memoryStores } from "./onboarding-fakes.mjs";
import { OnboardingPathUseCases } from "../src/application/use-cases/onboarding/OnboardingPathUseCases.ts";
import { OnboardingLearningUseCases } from "../src/application/use-cases/onboarding/OnboardingLearningUseCases.ts";
import { parsePathInput } from "../src/application/use-cases/onboarding/pathInput.ts";
import { InvalidTransitionError, currentState, nextState } from "../src/domain/onboarding/assignmentState.ts";
import { migrationPreview, samePlan, stepContent } from "../src/domain/onboarding/planVersion.ts";
import { mayRevealAnswer, scoreOf } from "../src/domain/onboarding/path.ts";
import { DEFAULT_ASSESSMENT } from "../src/domain/entities/OnboardingPath.ts";
import { ValidationError } from "../src/shared/errors/AppError.ts";

// F1 (plan versions, the assignment state machine, moving learners to a new version) and F2 (scored check questions).

function setup() {
  const stores = memoryStores();
  const deps = fakeDeps();
  return {
    ...stores,
    mentors: new OnboardingPathUseCases(stores.pathStore, stores.assignmentStore, deps),
    learners: new OnboardingLearningUseCases(stores.pathStore, stores.assignmentStore, deps),
  };
}

const reject = async (call, status, code) => assert.rejects(call, error => error.statusCode === status && (!code || error.code === code), `expected ${status} ${code ?? ""}`);

/** The editor's body for saving `path` again with `changes`. */
const resave = (path, changes = {}) => ({
  title: path.title, description: path.description, status: path.status, expectedRevision: path.revision,
  steps: path.steps.map(s => ({
    id: s.id, kind: s.kind, title: s.title, body: s.body, componentId: s.componentId, adrId: s.adrId,
    commit: s.kind === "commit" ? s.revision.commit : undefined, question: s.question,
  })),
  ...changes,
});

const ids = steps => steps.map(s => s.title);

// ── The assignment state machine ────────────────────────────────────────────────────────────────────────────────────

test("the state follows the progress: assigned, then in progress, then completed", () => {
  assert.equal(nextState("assigned", "progress", { done: 1, total: 3 }), "in_progress");
  assert.equal(nextState("in_progress", "progress", { done: 3, total: 3 }), "completed");
  assert.equal(nextState("assigned", "progress", { done: 0, total: 3 }, true), "in_progress", "a wrong answer is activity too");
  assert.equal(nextState("completed", "reopen", { done: 2, total: 3 }), "in_progress");
  assert.equal(nextState("in_progress", "reopen", { done: 0, total: 3 }, false), "in_progress", "reopening never goes back to assigned");
});

test("pausing and resuming: only an unfinished path can be paused, and resuming works the state out again", () => {
  assert.equal(nextState("assigned", "pause", { done: 0, total: 2 }), "paused");
  assert.equal(nextState("in_progress", "pause", { done: 1, total: 2 }), "paused");
  assert.equal(nextState("paused", "resume", { done: 1, total: 2 }), "in_progress");
  assert.equal(nextState("paused", "resume", { done: 0, total: 2 }), "assigned");
  assert.equal(nextState("paused", "migrate", { done: 2, total: 2 }), "paused", "moving a paused person to a new version keeps them paused");
});

test("invalid transitions are refused", () => {
  const invalid = [
    ["paused", "progress"], ["paused", "reopen"], ["completed", "pause"], ["paused", "pause"],
    ["assigned", "resume"], ["in_progress", "resume"], ["completed", "resume"],
  ];
  for (const [from, event] of invalid) {
    assert.throws(() => nextState(from, event, { done: 1, total: 2 }), InvalidTransitionError, `${from} --${event}-->`);
  }
});

test("an assignment made before states gets the state its progress says", () => {
  assert.equal(currentState(undefined, { done: 0, total: 2 }), "assigned");
  assert.equal(currentState(undefined, { done: 1, total: 2 }), "in_progress");
  assert.equal(currentState(undefined, { done: 2, total: 2 }), "completed");
  assert.equal(currentState("paused", { done: 2, total: 2 }), "paused");
});

// ── Plan versions ───────────────────────────────────────────────────────────────────────────────────────────────────

const step = (id, title, extra = {}) => ({ id, kind: "component", title, body: "", componentId: "billing", revision: { commit: null, snapshotId: "s", workspaceRevision: 1, pinnedAt: new Date() }, ...extra });

test("re-pinning a step does not change its content, editing its text does", () => {
  const a = step("s1", "Billing");
  assert.equal(stepContent(a), stepContent({ ...a, revision: { ...a.revision, snapshotId: "other" } }));
  assert.notEqual(stepContent(a), stepContent({ ...a, body: "new" }));
  const plan = { title: "T", description: "", steps: [a], assessment: DEFAULT_ASSESSMENT };
  assert.equal(samePlan(plan, { ...plan }), true);
  assert.equal(samePlan(plan, { ...plan, assessment: { ...DEFAULT_ASSESSMENT, maxAttempts: 2 } }), false);
  assert.equal(samePlan(null, plan), false);
});

test("a migration preview keeps unchanged steps, asks to relearn changed ones, and lists new and removed steps", () => {
  const from = [step("s1", "One"), step("s2", "Two"), step("s3", "Three")];
  const to = [step("s1", "One"), step("s2", "Two, rewritten"), step("s4", "Four")];
  const done = { completedAt: new Date("2026-10-01") };
  const preview = migrationPreview(from, to, { s1: done, s2: done, s3: done }, 2);
  assert.deepEqual(preview.kept.map(s => s.stepId), ["s1"]);
  assert.deepEqual(preview.relearn.map(s => s.stepId), ["s2"]);
  assert.deepEqual(preview.added.map(s => s.stepId), ["s4"]);
  assert.deepEqual(preview.removed.map(s => s.stepId), ["s3"]);
  assert.deepEqual(Object.keys(preview.progress), ["s1"]);
  assert.equal(preview.progress.s1.version, 2);
});

test("publishing makes version 1; saving again without a change makes no new version; a change makes version 2", async () => {
  const { mentors, versions } = setup();
  const created = await mentors.create(PROJECT, "m", goodPath());
  assert.equal(created.publishedVersion, 1);
  const same = await mentors.update(PROJECT, "m", created.id, resave(created));
  assert.equal(same.publishedVersion, 1);
  assert.equal(versions.size, 1);
  const changed = await mentors.update(PROJECT, "m", created.id, resave(same, { title: "Week 1, revised" }));
  assert.equal(changed.publishedVersion, 2);
  assert.equal(versions.size, 2);
});

test("a draft makes no version until it is published", async () => {
  const { mentors, versions } = setup();
  const draft = await mentors.create(PROJECT, "m", goodPath({ status: "draft" }));
  assert.equal(draft.publishedVersion ?? null, null);
  assert.equal(versions.size, 0);
  const published = await mentors.update(PROJECT, "m", draft.id, resave(draft, { status: "published" }));
  assert.equal(published.publishedVersion, 1);
});

test("republishing does not change what a learner learns until a mentor moves them to the new version", async () => {
  const { mentors, learners } = setup();
  const created = await mentors.create(PROJECT, "m", goodPath());
  await mentors.assign(PROJECT, created.id, "m", ["alice"]);
  const [first] = created.steps;
  await learners.complete(PROJECT, created.id, first.id, "alice");

  const edited = resave(created);
  edited.steps[0].body = "Read how it is split, then the queue.";
  edited.steps.push({ kind: "component", title: "Meet orders", body: "", componentId: "orders" });
  const v2 = await mentors.update(PROJECT, "m", created.id, edited);
  assert.equal(v2.publishedVersion, 2);

  const before = await learners.view(PROJECT, created.id, "alice");
  assert.equal(before.path.version, 1);
  assert.equal(before.path.steps.length, 4, "still the four steps of version 1");
  assert.equal(before.path.steps[0].body, "Read how it is split.");
  assert.equal(before.progress.done, 1);

  const preview = await mentors.migrationPreview(PROJECT, created.id, "alice");
  assert.equal(preview.fromVersion, 1);
  assert.equal(preview.toVersion, 2);
  assert.deepEqual(ids(preview.relearn), ["Meet the billing component"]);
  assert.deepEqual(ids(preview.added), ["Meet orders"]);
  assert.deepEqual(preview.kept, []);
  assert.deepEqual([preview.progressBefore.done, preview.progressAfter.done, preview.progressAfter.total], [1, 0, 5]);

  const moved = await mentors.migrate(PROJECT, created.id, "alice", { toVersion: 2, fromVersion: 1 });
  assert.equal(moved.version, 2);
  const after = await learners.view(PROJECT, created.id, "alice");
  assert.equal(after.path.version, 2);
  assert.equal(after.path.steps.length, 5);
  assert.equal(after.progress.done, 0, "the changed step is to be learned again");
});

test("an unchanged step keeps its progress across versions", async () => {
  const { mentors, learners } = setup();
  const created = await mentors.create(PROJECT, "m", goodPath());
  await mentors.assign(PROJECT, created.id, "m", ["alice"]);
  await learners.complete(PROJECT, created.id, created.steps[2].id, "alice");
  await mentors.update(PROJECT, "m", created.id, resave(created, { description: "New intro." }));
  const preview = await mentors.migrationPreview(PROJECT, created.id, "alice");
  assert.deepEqual(ids(preview.kept), ["Why a queue"]);
  await mentors.migrate(PROJECT, created.id, "alice", { fromVersion: 1 });
  const view = await learners.view(PROJECT, created.id, "alice");
  assert.equal(view.path.description, "New intro.");
  assert.equal(view.progress.done, 1);
});

test("moving a learner from a version they are no longer on is a conflict, and moving to an older version is refused", async () => {
  const { mentors } = setup();
  const created = await mentors.create(PROJECT, "m", goodPath());
  await mentors.assign(PROJECT, created.id, "m", ["alice"]);
  await mentors.update(PROJECT, "m", created.id, resave(created, { title: "v2" }));
  await mentors.migrate(PROJECT, created.id, "alice", { fromVersion: 1 });
  await reject(() => mentors.migrate(PROJECT, created.id, "alice", { fromVersion: 1, toVersion: 2 }), 409, "CONFLICT");
  await reject(() => mentors.migrate(PROJECT, created.id, "alice", { toVersion: 1 }), 400);
  await reject(() => mentors.migrationPreview(PROJECT, created.id, "alice", 9), 404);
  await reject(() => mentors.migrationPreview(PROJECT, created.id, "carol"), 404);
});

test("people given the path after a new version get the new version; the list says who is on an older one", async () => {
  const { mentors, learners } = setup();
  const created = await mentors.create(PROJECT, "m", goodPath());
  await mentors.assign(PROJECT, created.id, "m", ["alice"]);
  await mentors.update(PROJECT, "m", created.id, resave(created, { title: "v2" }));
  await mentors.assign(PROJECT, created.id, "m", ["bob"]);
  assert.equal((await learners.view(PROJECT, created.id, "bob")).path.version, 2);
  const [row] = await mentors.list(PROJECT);
  assert.deepEqual([row.publishedVersion, row.assigned, row.onOlderVersion], [2, 2, 1]);
  const progress = await mentors.progress(PROJECT, created.id);
  assert.deepEqual(progress.learners.map(l => [l.userId, l.version]).sort(), [["alice", 1], ["bob", 2]]);
});

test("an assignment made before versions follows the path, and the path gets its first version when next given out", async () => {
  const { mentors, learners, paths, versions, assignments, assignmentStore } = setup();
  const created = await mentors.create(PROJECT, "m", goodPath());
  // As stored before F1: no version on the path or the assignment, and none in plan_versions.
  delete paths.get(created.id).publishedVersion;
  versions.clear();
  await assignmentStore.assign(PROJECT, created.id, "alice", "m");
  assert.equal((await learners.view(PROJECT, created.id, "alice")).path.version, null);
  await mentors.assign(PROJECT, created.id, "m", ["bob"]);
  assert.equal([...assignments.values()].find(a => a.userId === "bob").version, 1);
  const preview = await mentors.migrationPreview(PROJECT, created.id, "alice");
  assert.equal(preview.fromVersion, null);
  await mentors.migrate(PROJECT, created.id, "alice", {});
  assert.equal((await learners.view(PROJECT, created.id, "alice")).path.version, 1);
});

test("a paused path takes no progress until it is resumed; a finished one cannot be paused", async () => {
  const { mentors, learners } = setup();
  const created = await mentors.create(PROJECT, "m", goodPath({ steps: goodPath().steps.slice(0, 1) }));
  await mentors.assign(PROJECT, created.id, "m", ["alice"]);
  assert.deepEqual(await mentors.setState(PROJECT, created.id, "alice", "pause"), { userId: "alice", state: "paused" });
  await reject(() => learners.complete(PROJECT, created.id, created.steps[0].id, "alice"), 409, "ASSIGNMENT_PAUSED");
  await reject(() => mentors.setState(PROJECT, created.id, "alice", "pause"), 409, "INVALID_TRANSITION");
  assert.equal((await mentors.setState(PROJECT, created.id, "alice", "resume")).state, "assigned");
  const done = await learners.complete(PROJECT, created.id, created.steps[0].id, "alice");
  assert.equal(done.state, "completed");
  await reject(() => mentors.setState(PROJECT, created.id, "alice", "pause"), 409, "INVALID_TRANSITION");
  await reject(() => mentors.setState(PROJECT, created.id, "alice", "resume"), 409, "INVALID_TRANSITION");
  await assert.rejects(() => mentors.setState(PROJECT, created.id, "alice", "stop"), ValidationError);
});

// ── Scored questions ────────────────────────────────────────────────────────────────────────────────────────────────

test("the scoring settings are checked, and left out they are the defaults", () => {
  const base = goodPath();
  assert.equal(parsePathInput(base, { update: false }).assessment, undefined);
  const set = parsePathInput({ ...base, assessment: { passingScore: 80, maxAttempts: 2, revealAnswers: "after_final" } }, { update: false });
  assert.deepEqual(set.assessment, { passingScore: 80, maxAttempts: 2, revealAnswers: "after_final" });
  try {
    parsePathInput({ ...base, assessment: { passingScore: 120, maxAttempts: 0, revealAnswers: "always" } }, { update: false });
    assert.fail("expected a validation error");
  } catch (error) {
    assert.ok(error instanceof ValidationError);
    assert.deepEqual(Object.keys(error.fields).sort(), ["assessment.maxAttempts", "assessment.passingScore", "assessment.revealAnswers"]);
  }
});

test("when the answer may be shown: after a right answer, once finished, or never", () => {
  const right = { completedAt: new Date(), correct: true };
  const outOfAttempts = { completedAt: new Date(), correct: false, attempts: 2 };
  const legacy = { completedAt: new Date() };
  const s = revealAnswers => ({ ...DEFAULT_ASSESSMENT, revealAnswers });
  assert.deepEqual([right, outOfAttempts, legacy, undefined].map(p => mayRevealAnswer(s("after_correct"), p)), [true, false, true, false]);
  assert.deepEqual([right, outOfAttempts, legacy, undefined].map(p => mayRevealAnswer(s("after_final"), p)), [true, true, true, false]);
  assert.deepEqual([right, outOfAttempts].map(p => mayRevealAnswer(s("never"), p)), [false, false]);
});

test("the score counts questions answered right; pass or fail is known once every question is finished", () => {
  const q = id => ({ id, kind: "question", title: id, body: "", question: { prompt: "?", options: ["a", "b"], correctIndex: 0, explanation: "" } });
  const steps = [q("q1"), q("q2"), step("s1", "read")];
  const settings = { ...DEFAULT_ASSESSMENT, passingScore: 50 };
  assert.deepEqual(scoreOf(steps, { q1: { completedAt: new Date(), correct: true } }, settings), { questions: 2, finished: 1, correct: 1, score: 50, passed: null });
  assert.equal(scoreOf(steps, { q1: { completedAt: new Date(), correct: true }, q2: { completedAt: new Date(), correct: false } }, settings).passed, true);
  assert.equal(scoreOf(steps, { q1: { completedAt: new Date(), correct: false }, q2: { completedAt: new Date(), correct: false } }, settings).passed, false);
  assert.equal(scoreOf([step("s1", "read")], {}, settings).score, null);
});

/** A published path with one question (right answer: 1 of 3) and the given settings, given to Alice. */
async function quiz(assessment) {
  const world = setup();
  const question = { kind: "question", title: "Check yourself", body: "", question: { prompt: "Which component owns invoices?", options: ["Orders", "Billing", "Gateway"], correctIndex: 1, explanation: "Billing owns invoices." } };
  const path = await world.mentors.create(PROJECT, "m", goodPath({ steps: [question], assessment }));
  await world.mentors.assign(PROJECT, path.id, "m", ["alice"]);
  return { ...world, path, stepId: path.steps[0].id };
}

test("past maxAttempts no more answers are taken, so the answers cannot be tried one by one", async () => {
  const { learners, path, stepId } = await quiz({ passingScore: 100, maxAttempts: 2, revealAnswers: "after_correct" });
  const first = await learners.answer(PROJECT, path.id, stepId, "alice", 0);
  assert.deepEqual([first.correct, first.attemptsLeft, first.completed, first.correctIndex], [false, 1, false, undefined]);
  const last = await learners.answer(PROJECT, path.id, stepId, "alice", 2);
  assert.deepEqual([last.correct, last.attemptsLeft, last.completed], [false, 0, true]);
  assert.equal(last.correctIndex, undefined, "after_correct: a question failed is not given away");
  assert.deepEqual([last.score.score, last.score.passed], [0, false]);
  await reject(() => learners.answer(PROJECT, path.id, stepId, "alice", 1), 409, "NO_ATTEMPTS_LEFT");
  await reject(() => learners.reopen(PROJECT, path.id, stepId, "alice"), 409, "NO_ATTEMPTS_LEFT");
  const view = await learners.view(PROJECT, path.id, "alice");
  assert.equal(view.path.steps[0].question.correctIndex, undefined);
  assert.deepEqual([view.path.steps[0].progress.attemptsLeft, view.path.steps[0].progress.correct], [0, false]);
});

test("after_final shows the answer once the attempts are used up; never keeps it from learners", async () => {
  const final = await quiz({ passingScore: null, maxAttempts: 1, revealAnswers: "after_final" });
  const out = await final.learners.answer(PROJECT, final.path.id, final.stepId, "alice", 0);
  assert.deepEqual([out.completed, out.correctIndex, out.explanation], [true, 1, "Billing owns invoices."]);

  const never = await quiz({ passingScore: null, maxAttempts: null, revealAnswers: "never" });
  const right = await never.learners.answer(PROJECT, never.path.id, never.stepId, "alice", 1);
  assert.deepEqual([right.correct, right.completed, right.correctIndex, right.explanation], [true, true, undefined, undefined]);
  assert.equal((await never.learners.view(PROJECT, never.path.id, "alice")).path.steps[0].question.correctIndex, undefined);
});

test("every answer is kept, and mentors see the attempts of each person", async () => {
  const { mentors, learners, path, stepId } = await quiz({ passingScore: 100, maxAttempts: 3, revealAnswers: "after_correct" });
  await learners.answer(PROJECT, path.id, stepId, "alice", 0);
  await learners.answer(PROJECT, path.id, stepId, "alice", 1);
  const { attempts } = await mentors.attempts(PROJECT, path.id, "alice");
  assert.deepEqual(attempts.map(a => [a.userId, a.stepId === stepId, a.version, a.choice, a.correct, a.attempt]), [
    ["alice", true, 1, 0, false, 1],
    ["alice", true, 1, 1, true, 2],
  ]);
  const progress = await mentors.progress(PROJECT, path.id);
  const alice = progress.learners.find(l => l.userId === "alice");
  assert.deepEqual([alice.steps[0].attempts, alice.score.score, alice.score.passed, alice.state], [2, 100, true, "completed"]);
});

test("without settings a question works as before: unlimited answers, the answer shown once right", async () => {
  const { learners, path, stepId } = await quiz(undefined);
  for (let i = 0; i < 5; i++) assert.equal((await learners.answer(PROJECT, path.id, stepId, "alice", 0)).completed, false);
  const right = await learners.answer(PROJECT, path.id, stepId, "alice", 1);
  assert.deepEqual([right.completed, right.correctIndex, right.attemptsLeft], [true, 1, null]);
});
