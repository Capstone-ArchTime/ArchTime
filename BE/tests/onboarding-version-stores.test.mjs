import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { MongoAssignmentStore, MongoPathStore } from "../src/infrastructure/repositories/MongoOnboardingStores.ts";
import { OnboardingAssignmentModel } from "../src/infrastructure/database/models/OnboardingAssignmentModel.ts";
import { OnboardingPathModel } from "../src/infrastructure/database/models/OnboardingPathModel.ts";
import { AssessmentAttemptModel, PlanVersionModel } from "../src/infrastructure/database/models/PlanVersionModel.ts";
import { DEFAULT_ASSESSMENT } from "../src/domain/entities/OnboardingPath.ts";

// F1/F2 queries against a throwaway database on a real MongoDB: what makes them safe under concurrent requests cannot be
// shown with a mock. Like onboarding-stores.test.mjs, it needs a reachable server (CI has one).
const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_onboarding_v_${randomUUID().slice(0, 8)}`;
let connected = false;
let unavailable = "MongoDB is not reachable";

before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
    await Promise.all([OnboardingPathModel.syncIndexes(), OnboardingAssignmentModel.syncIndexes(), PlanVersionModel.syncIndexes(), AssessmentAttemptModel.syncIndexes()]);
    connected = true;
  } catch (error) {
    unavailable = `MongoDB is not usable: ${error.message}`;
  }
});

after(async () => {
  if (connected) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const ready = t => {
  if (!connected) t.skip(unavailable);
  return connected;
};

const paths = new MongoPathStore();
const assignments = new MongoAssignmentStore();
const revision = { commit: null, snapshotId: "snap-1", workspaceRevision: 3, pinnedAt: new Date("2026-10-20T00:00:00Z") };
const steps = [{ id: "step-q", kind: "question", title: "Q", body: "", question: { prompt: "?", options: ["x", "y", "z"], correctIndex: 1, explanation: "because" }, revision }];
const project = () => new mongoose.Types.ObjectId().toString();

async function publishedPath() {
  const projectId = project();
  const path = await paths.create({ projectId, title: "Week 1", description: "", status: "published", steps, revision: 1, createdBy: "m", updatedBy: "m" });
  const version = { projectId, pathId: path.id, version: 1, title: path.title, description: "", steps, assessment: DEFAULT_ASSESSMENT, publishedBy: "m", publishedAt: new Date() };
  return { projectId, path, version };
}

test("a plan version is stored once per number, and becomes the path's latest", async t => {
  if (!ready(t)) return;
  const { projectId, path, version } = await publishedPath();
  await paths.publishVersion(version);
  await assert.rejects(paths.publishVersion(version), error => error.code === 11000);
  await paths.publishVersion({ ...version, version: 2, title: "Week 1, revised" });
  assert.equal((await paths.find(projectId, path.id)).publishedVersion, 2);
  assert.equal((await paths.findVersion(path.id, 1)).title, "Week 1");
  assert.deepEqual((await paths.findVersions([path.id])).map(v => v.version).sort(), [1, 2]);
  await paths.remove(projectId, path.id);
  assert.equal(await paths.findVersion(path.id, 1), null, "deleting the path deletes its versions");
});

test("of answers sent at the same moment, only maxAttempts are counted, and the last one finishes the question", async t => {
  if (!ready(t)) return;
  const { projectId, path } = await publishedPath();
  await assignments.assign(projectId, path.id, "alice", "m", 1);
  const results = await Promise.all(Array.from({ length: 6 }, () => assignments.recordAnswer(path.id, "alice", "step-q", 0, false, new Date(), { maxAttempts: 2, version: 1 })));
  assert.equal(results.filter(r => !r.refused).length, 2);
  const stored = await assignments.find(path.id, "alice");
  assert.equal(stored.progress["step-q"].attempts, 2);
  assert.equal(stored.progress["step-q"].correct, false);
  assert.ok(stored.progress["step-q"].completedAt);
  assert.equal(stored.progress["step-q"].version, 1);
});

test("a state is set only from the state it was read in; moving to a version only from the version it was read on", async t => {
  if (!ready(t)) return;
  const { projectId, path } = await publishedPath();
  await assignments.assign(projectId, path.id, "alice", "m", 1);
  assert.equal((await assignments.find(path.id, "alice")).state, "assigned");
  assert.equal((await assignments.setState(path.id, "alice", "paused", ["assigned", "in_progress"])).state, "paused");
  assert.equal(await assignments.setState(path.id, "alice", "in_progress", ["assigned"]), null);
  const moved = await assignments.migrate(path.id, "alice", 1, 2, { "step-q": { attempts: 1, version: 2 } }, "paused");
  assert.deepEqual([moved.version, moved.state, moved.progress["step-q"].attempts], [2, "paused", 1]);
  assert.equal(await assignments.migrate(path.id, "alice", 1, 3, {}, "assigned"), null, "a stale move writes nothing");
});

test("an assignment made before versions has no version or state, and can be moved from there", async t => {
  if (!ready(t)) return;
  const { projectId, path } = await publishedPath();
  await assignments.assign(projectId, path.id, "bob", "m");
  const legacy = await assignments.find(path.id, "bob");
  assert.equal(legacy.version, undefined);
  assert.equal(legacy.state, undefined);
  assert.equal((await assignments.migrate(path.id, "bob", null, 1, {}, "assigned")).version, 1);
});

test("answers are kept per person, and go when the path is taken back", async t => {
  if (!ready(t)) return;
  const { projectId, path } = await publishedPath();
  const row = (userId, attempt) => ({ projectId, pathId: path.id, version: 1, userId, stepId: "step-q", choice: 0, correct: false, attempt, at: new Date(Date.UTC(2026, 9, 1, 0, attempt)) });
  await assignments.assign(projectId, path.id, "alice", "m", 1);
  await assignments.recordAttempt(row("alice", 1));
  await assignments.recordAttempt(row("alice", 2));
  await assignments.recordAttempt(row("bob", 1));
  assert.deepEqual((await assignments.listAttempts(projectId, path.id, "alice")).map(a => a.attempt), [1, 2]);
  assert.equal((await assignments.listAttempts(projectId, path.id)).length, 3);
  await assignments.unassign(path.id, "alice");
  assert.deepEqual((await assignments.listAttempts(projectId, path.id)).map(a => a.userId), ["bob"]);
});

test("the v2 migration previews without writing, then pins legacy paths and assignments once, keeping their progress", async t => {
  if (!ready(t)) return;
  const { previewOnboardingV2, applyOnboardingV2 } = await import("../src/infrastructure/services/OnboardingV2Migration.ts");
  const projectId = project();
  const legacy = await paths.create({ projectId, title: "Old path", description: "", status: "published", steps, revision: 1, createdBy: "m", updatedBy: "m" });
  const draft = await paths.create({ projectId, title: "Draft", description: "", status: "draft", steps, revision: 1, createdBy: "m", updatedBy: "m" });
  await OnboardingPathModel.updateOne({ _id: legacy.id }, { $unset: { publishedVersion: "" } });
  await assignments.assign(projectId, legacy.id, "alice", "m");
  await assignments.recordAnswer(legacy.id, "alice", "step-q", 1, true, new Date());
  await assignments.assign(projectId, draft.id, "bob", "m");

  const plan = await previewOnboardingV2();
  const mine = plan.paths.filter(p => p.projectId === projectId);
  assert.deepEqual(mine.map(p => [p.title, p.assignments]), [["Old path", 1]]);
  assert.equal(await paths.findVersion(legacy.id, 1), null, "the preview writes nothing");

  const result = await applyOnboardingV2("PO (test)");
  assert.ok(result.versionsCreated >= 1);
  const alice = await assignments.find(legacy.id, "alice");
  assert.deepEqual([alice.version, alice.state, !!alice.progress["step-q"].completedAt], [1, "completed", true]);
  assert.equal((await paths.find(projectId, legacy.id)).publishedVersion, 1);
  assert.equal((await paths.findVersion(legacy.id, 1)).publishedBy, "migration:PO (test)");
  assert.equal((await assignments.find(draft.id, "bob")).version, undefined, "a draft's assignment waits for the path to be published");

  const again = await applyOnboardingV2("PO (test)");
  assert.equal((await previewOnboardingV2()).paths.filter(p => p.projectId === projectId).length, 0);
  assert.equal(again.assignmentsPinned, 0);
});
