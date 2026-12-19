import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { PROJECT, fakeDeps, goodPath, memoryStores } from "./onboarding-fakes.mjs";
import { OnboardingPathUseCases } from "../src/application/use-cases/onboarding/OnboardingPathUseCases.ts";
import { OnboardingLearningUseCases } from "../src/application/use-cases/onboarding/OnboardingLearningUseCases.ts";
import { onboardingAnnouncer, outdatedStepsWatcher } from "../src/application/use-cases/onboarding/onboardingAnnouncer.ts";

/** Path use cases wired to a bell that records what it is told. */
function setup(depsOverrides = {}, { failing = false } = {}) {
  const stores = memoryStores();
  const deps = fakeDeps(depsOverrides);
  const sent = [];
  const notify = async items => { if (failing) throw new Error("bell is down"); sent.push(...items); return items; };
  const events = onboardingAnnouncer({ notify, directory: deps });
  return {
    ...stores, deps, sent, notify,
    mentors: new OnboardingPathUseCases(stores.pathStore, stores.assignmentStore, deps, events),
    learners: new OnboardingLearningUseCases(stores.pathStore, stores.assignmentStore, deps, events),
  };
}

const readOnly = { kind: "component", title: "Meet billing", body: "", componentId: "billing" };
const question = { kind: "question", title: "Check", body: "", question: { prompt: "Who owns invoices?", options: ["Orders", "Billing"], correctIndex: 1, explanation: "Billing." } };

// ── A path is given ───────────────────────────────────────────────────────────────────────────────────────────────

test("people given a path hear about it once, with its workspace, its giver and a link to it", async () => {
  const { mentors, sent } = setup();
  const path = await mentors.create(PROJECT, "mentor", goodPath());
  await mentors.assign(PROJECT, path.id, "mentor", ["alice"]);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], {
    userId: "alice", kind: "onboarding.assigned", link: `/learning/${PROJECT}/${path.id}`,
    params: { projectId: PROJECT, projectName: "Shop Backend", pathId: path.id, pathTitle: "Week 1: the billing core", assignedByName: "Mentor Example", steps: 4 },
  });
  // Giving it again to alice, and newly to bob: only bob is told.
  await mentors.assign(PROJECT, path.id, "mentor", ["alice", "bob"]);
  assert.deepEqual(sent.map(n => n.userId), ["alice", "bob"]);
});

test("giving a path to yourself rings nobody's bell, and a bell that fails does not stop the path being given", async () => {
  const quiet = setup();
  const path = await quiet.mentors.create(PROJECT, "alice", goodPath());
  await quiet.mentors.assign(PROJECT, path.id, "alice", ["alice"]);
  assert.equal(quiet.sent.length, 0);

  const down = setup({}, { failing: true });
  const other = await down.mentors.create(PROJECT, "mentor", goodPath());
  assert.deepEqual((await down.mentors.assign(PROJECT, other.id, "mentor", ["bob"])).assigned, ["bob"]);
  assert.ok(await down.assignmentStore.find(other.id, "bob"));
});

// ── A path is finished ────────────────────────────────────────────────────────────────────────────────────────────

test("the mentor who gave a path hears once, when its last step is done", async () => {
  const { mentors, learners, sent } = setup();
  const path = await mentors.create(PROJECT, "mentor", goodPath({ steps: [readOnly, question] }));
  await mentors.assign(PROJECT, path.id, "mentor", ["alice"]);
  sent.length = 0;
  const [first, second] = (await mentors.get(PROJECT, path.id)).steps;

  await learners.complete(PROJECT, path.id, first.id, "alice");
  await learners.answer(PROJECT, path.id, second.id, "alice", 0);
  assert.equal(sent.length, 0, "not finished yet: one step done, one answer wrong");

  await learners.answer(PROJECT, path.id, second.id, "alice", 1);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], {
    userId: "mentor", kind: "onboarding.finished", link: `/learning?tab=manage&workspace=${PROJECT}`,
    params: { projectId: PROJECT, projectName: "Shop Backend", pathId: path.id, pathTitle: "Week 1: the billing core", learnerName: "Alice Example" },
  });

  // Marking a step that is already done changes nothing, so it says nothing.
  await learners.complete(PROJECT, path.id, first.id, "alice");
  assert.equal(sent.length, 1);
});

test("finishing a path you gave yourself tells nobody", async () => {
  const { mentors, learners, sent } = setup();
  const path = await mentors.create(PROJECT, "alice", goodPath({ steps: [readOnly] }));
  await mentors.assign(PROJECT, path.id, "alice", ["alice"]);
  await learners.complete(PROJECT, path.id, (await mentors.get(PROJECT, path.id)).steps[0].id, "alice");
  assert.equal(sent.length, 0);
});

// ── Steps go out of date ──────────────────────────────────────────────────────────────────────────────────────────

/** A watcher over the given stores, with step assessments the test controls (by step id). */
function watcher(stores, deps, sent, statusOf) {
  return outdatedStepsWatcher({
    paths: stores.pathStore,
    onboarding: { ...deps, assess: async (_p, steps) => steps.map(s => ({ status: statusOf(s.id), issues: [] })) },
    notify: async items => { sent.push(...items); },
  });
}

test("the writers of a published path hear when its steps newly need them, once per step that goes wrong", async () => {
  const { mentors, pathStore, deps, sent, paths } = setup();
  const path = await mentors.create(PROJECT, "alice", goodPath());
  await mentors.update(PROJECT, "bob", path.id, { ...goodPath(), steps: (await mentors.get(PROJECT, path.id)).steps.map(({ assessment, revision, commitTitle, ...s }) => s), expectedRevision: 1 });
  const ids = (await mentors.get(PROJECT, path.id)).steps.map(s => s.id);
  const revision = paths.get(path.id).revision;
  const status = new Map();
  const check = watcher({ pathStore }, deps, sent, id => status.get(id) ?? "current");

  assert.equal(await check(PROJECT), 0, "nothing wrong, nothing said");

  status.set(ids[1], "missing");
  assert.equal(await check(PROJECT), 2);
  assert.deepEqual(sent.map(n => n.userId).sort(), ["alice", "bob"]);
  assert.deepEqual(sent[0].params, { projectId: PROJECT, projectName: "Shop Backend", pathId: path.id, pathTitle: "Week 1: the billing core", count: 1, newly: 1 });
  assert.equal(sent[0].link, `/learning/manage/${PROJECT}/${path.id}`);
  assert.equal(paths.get(path.id).revision, revision, "remembering the notice is not an edit");

  sent.length = 0;
  assert.equal(await check(PROJECT), 0, "the next mine with the same steps wrong says nothing");

  status.set(ids[2], "outdated");
  await check(PROJECT);
  assert.deepEqual(sent.map(n => n.params.count + "/" + n.params.newly), ["2/1", "2/1"]);

  // Fixed, then broken again: told again.
  sent.length = 0;
  status.clear();
  assert.equal(await check(PROJECT), 0);
  status.set(ids[1], "missing");
  assert.equal(await check(PROJECT), 2);
});

test("drafts and writers who left the workspace are not told", async () => {
  const { mentors, pathStore, deps, sent } = setup();
  await mentors.create(PROJECT, "alice", goodPath({ status: "draft" }));
  const left = await mentors.create(PROJECT, "carol", goodPath());
  const check = watcher({ pathStore }, deps, sent, () => "outdated");
  assert.equal(await check(PROJECT), 0);
  assert.equal(sent.length, 0);
  // carol is not a member (fakeDeps knows alice and bob only), but the steps are remembered, so if carol comes back she
  // is not told about old news.
  assert.equal((await pathStore.find(PROJECT, left.id)).alertedSteps.length, 4);
});
