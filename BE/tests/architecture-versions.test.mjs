// CF-07 (design 09 §1/§4/§5): architecture versions, the managers' review of detected changes, and "Low evidence".
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { changeKey, isLowEvidence, LOW_EVIDENCE_FILES, timelineOf } from "../src/domain/architecture/versions.ts";
import { ArchitectureReviewService } from "../src/infrastructure/services/ArchitectureReviewService.ts";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.ts";
import { ArchitectureVersionModel, ChangeReviewModel } from "../src/infrastructure/database/models/ArchitectureReviewModels.ts";
import { ArchitectureMappingModel } from "../src/infrastructure/database/models/ArchitectureMappingModel.ts";
import { AppError } from "../src/shared/errors/AppError.ts";

const fails = (status) => (err) => err instanceof AppError && err.statusCode === status;

test("the timeline holds releases and marked milestones, oldest first, with confirmations", () => {
  const snapshots = [
    { id: "s3", hash: "c3", date: "2026-03-01", tags: ["v1.1"] },
    { id: "s1", hash: "c1", date: "2026-01-01", tags: ["v1.0", "stable"] },
    { id: "s2", hash: "c2", date: "2026-02-01", tags: [] },
    { id: "s4", hash: "c4", date: "2026-04-01" },
  ];
  const marks = [{ snapshotId: "s2", milestone: true }, { snapshotId: "s3", milestone: false, confirmedBy: "pm", confirmedAt: new Date("2026-05-01"), note: "ok" }, { snapshotId: "gone", milestone: true }];
  const versions = timelineOf(snapshots, marks);
  assert.deepEqual(versions.map((v) => [v.snapshotId, v.kind, v.label, v.confirmed]), [
    ["s1", "release", "v1.0, stable", false], ["s2", "milestone", "c2", false], ["s3", "release", "v1.1", true],
  ]);
  assert.equal(versions[2].note, "ok");
});

test("a change has a stable key, and add/remove/split/merge touching a small component is Low evidence", () => {
  assert.equal(changeKey({ kind: "split", before: ["b"], after: ["z", "a"] }), "split:b>a,z");
  assert.equal(changeKey({ kind: "merged", before: ["y", "x"], after: ["m"] }), changeKey({ kind: "merged", before: ["x", "y"], after: ["m"] }));
  const sizes = { before: { big: 40, tiny: LOW_EVIDENCE_FILES - 1 }, after: { big2: 30, small: 2 } };
  const filesOf = (id, side) => sizes[side][id];
  assert.equal(isLowEvidence({ kind: "added", before: [], after: ["small"] }, filesOf), true);
  assert.equal(isLowEvidence({ kind: "removed", before: ["big"], after: [] }, filesOf), false);
  assert.equal(isLowEvidence({ kind: "split", before: ["big"], after: ["big2", "small"] }, filesOf), true);
  assert.equal(isLowEvidence({ kind: "renamed", before: ["tiny"], after: ["small"] }, filesOf), false, "identity changes are not events");
  assert.equal(isLowEvidence({ kind: "merged", before: ["big"], after: ["unknown"] }, filesOf), false, "an unknown size says nothing");
});

// ── the service, on a real MongoDB ───────────────────────────────────────────

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_versions_${randomUUID().slice(0, 8)}`;
let connected = false;
let unavailable = "MongoDB is not reachable";
before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
    await Promise.all([ArchitectureVersionModel.syncIndexes(), ChangeReviewModel.syncIndexes()]);
    connected = true;
  } catch (error) {
    unavailable = `MongoDB is not usable: ${error.message}`;
  }
});
after(async () => {
  if (connected) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

async function snapshots(projectId) {
  const make = (hash, date, tags = []) => SnapshotModel.create({ projectId, hash, fullHash: `${hash}full`, date: new Date(date), title: hash, author: "a", tags, nodes: [], edges: [] });
  return { r1: await make("a1", "2026-01-01", ["v1.0"]), plain: await make("b2", "2026-02-01"), r2: await make("c3", "2026-03-01", ["v1.1"]) };
}

test("ArchitectureReviewService: managers mark milestones and confirm versions; a plain commit must be marked first", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = "proj-versions";
  const s = await snapshots(projectId);
  assert.deepEqual((await ArchitectureReviewService.versions(projectId)).map((v) => v.label), ["v1.0", "v1.1"]);
  await assert.rejects(ArchitectureReviewService.setVersion(projectId, { snapshotId: String(s.plain._id), confirmed: true }, "pm"), fails(400));
  const marked = await ArchitectureReviewService.setVersion(projectId, { snapshotId: String(s.plain._id), milestone: true, note: "  rewrite of billing " }, "pm");
  assert.deepEqual([marked.kind, marked.label, marked.confirmed, marked.note], ["milestone", "b2", false, "rewrite of billing"]);
  const confirmed = await ArchitectureReviewService.setVersion(projectId, { snapshotId: String(s.r2._id), confirmed: true }, "pm");
  assert.equal(confirmed.confirmed, true);
  assert.equal(confirmed.confirmedBy, "pm");
  assert.deepEqual((await ArchitectureReviewService.versions(projectId)).map((v) => [v.label, v.confirmed]), [["v1.0", false], ["b2", false], ["v1.1", true]]);
  // Unmarking a confirmed milestone removes it from the timeline and its confirmation with it.
  await ArchitectureReviewService.setVersion(projectId, { snapshotId: String(s.plain._id), confirmed: true }, "pm");
  await ArchitectureReviewService.setVersion(projectId, { snapshotId: String(s.plain._id), milestone: false }, "pm");
  assert.deepEqual((await ArchitectureReviewService.versions(projectId)).map((v) => v.label), ["v1.0", "v1.1"]);
  assert.equal((await ArchitectureVersionModel.findOne({ projectId, snapshotId: String(s.plain._id) }).lean()).confirmedAt, null);
  await assert.rejects(ArchitectureReviewService.setVersion("other-project", { snapshotId: String(s.r1._id), confirmed: true }, "pm"), fails(404), "another workspace's snapshot");
  await assert.rejects(ArchitectureReviewService.setVersion(projectId, { snapshotId: "nope" }, "pm"), fails(400));
});

test("ArchitectureReviewService: a change is confirmed, rejected or taken back to detected, per pair of snapshots", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = "proj-reviews";
  const s = await snapshots(projectId);
  const pair = { before: String(s.r1._id), after: String(s.r2._id) };
  const key = "split:b>a,z";
  const confirmed = await ArchitectureReviewService.review(projectId, { ...pair, changeKey: key, status: "confirmed", note: "yes" }, "pm");
  assert.deepEqual([confirmed.status, confirmed.note, confirmed.reviewedBy], ["confirmed", "yes", "pm"]);
  await ArchitectureReviewService.review(projectId, { ...pair, changeKey: key, status: "rejected" }, "pm2");
  let list = await ArchitectureReviewService.reviews(projectId, pair.before, pair.after);
  assert.deepEqual(list.map((r) => [r.changeKey, r.status, r.reviewedBy]), [[key, "rejected", "pm2"]], "one decision per change");
  assert.deepEqual(await ArchitectureReviewService.reviews(projectId, pair.after, pair.before), [], "per ordered pair");
  await ArchitectureReviewService.review(projectId, { ...pair, changeKey: key, status: "detected" }, "pm");
  list = await ArchitectureReviewService.reviews(projectId, pair.before, pair.after);
  assert.deepEqual(list, []);
  await assert.rejects(ArchitectureReviewService.review(projectId, { ...pair, changeKey: key, status: "maybe" }, "pm"), fails(400));
  await assert.rejects(ArchitectureReviewService.review(projectId, { ...pair, changeKey: "", status: "confirmed" }, "pm"), fails(400));
  await assert.rejects(ArchitectureReviewService.review(projectId, { ...pair, changeKey: key, status: "confirmed", note: "x".repeat(501) }, "pm"), fails(400));
  await assert.rejects(ArchitectureReviewService.review("proj-versions", { ...pair, changeKey: key, status: "confirmed" }, "pm"), fails(404), "snapshots of another workspace");
});

test("ArchitectureReviewService (V-10): a decision remembers the groupings it was made on and says when one was redone", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = "proj-review-groupings";
  const s = await snapshots(projectId);
  const pair = { before: String(s.r1._id), after: String(s.r2._id) };
  const group = (snapshot) => ArchitectureMappingModel.create({ projectId, snapshotId: String(snapshot._id), generator: "cluster-only", algorithmVersion: "t", graphHash: "h", options: { minComponents: 2, maxComponents: 9 }, components: [] });
  await group(s.r1);
  await group(s.r2);
  const saved = await ArchitectureReviewService.review(projectId, { ...pair, changeKey: "added:>billing", status: "confirmed" }, "pm");
  assert.equal(saved.stale, false);
  assert.deepEqual((await ArchitectureReviewService.reviews(projectId, pair.before, pair.after)).map((r) => [r.changeKey, r.stale]), [["added:>billing", false]]);

  // The later snapshot is grouped again: "billing" may now hold other files, so the decision is shown as made on an older grouping.
  await ArchitectureMappingModel.updateOne({ projectId, snapshotId: pair.after }, { $set: { updatedAt: new Date(Date.now() + 60_000), components: [] } }, { timestamps: false });
  assert.deepEqual((await ArchitectureReviewService.reviews(projectId, pair.before, pair.after)).map((r) => [r.changeKey, r.status, r.stale]), [["added:>billing", "confirmed", true]]);
  // Deciding again records the current groupings.
  await ArchitectureReviewService.review(projectId, { ...pair, changeKey: "added:>billing", status: "rejected" }, "pm");
  assert.equal((await ArchitectureReviewService.reviews(projectId, pair.before, pair.after))[0].stale, false);

  // A decision saved before groupings were recorded: nothing says whether they changed.
  await ChangeReviewModel.create({ projectId, beforeSnapshotId: pair.before, afterSnapshotId: pair.after, changeKey: "removed:old>", status: "confirmed", reviewedBy: "pm" });
  const old = (await ArchitectureReviewService.reviews(projectId, pair.before, pair.after)).find((r) => r.changeKey === "removed:old>");
  assert.equal(old.stale, null);
});
