import mongoose from "mongoose";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { ArchitectureVersionModel, ChangeReviewModel } from "../database/models/ArchitectureReviewModels.js";
import { REVIEW_NOTE_MAX, isReviewStatus, timelineOf, type ArchitectureVersion, type ReviewStatus } from "../../domain/architecture/versions.js";
import { BadRequestError, NotFoundError } from "../../shared/errors/AppError.js";

const parseNote = (value: unknown): string => {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string" || value.length > REVIEW_NOTE_MAX) throw new BadRequestError(`A note is text of at most ${REVIEW_NOTE_MAX} characters.`, "VALIDATION_ERROR");
  return value.trim();
};

const snapshotId = (value: unknown, name: string): string => {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new BadRequestError(`Invalid ${name}.`, "VALIDATION_ERROR");
  return value;
};

/**
 * CF-07 (design 09): the architecture timeline of a workspace and what its managers decided about it. Reading is open
 * to anyone who reads the workspace; marking, confirming and reviewing are for its managers (checked by the route).
 */
export class ArchitectureReviewService {
  /** Releases and marked milestones, oldest first, with whether a manager confirmed each. */
  static async versions(projectId: string): Promise<ArchitectureVersion[]> {
    const [snapshots, marks] = await Promise.all([
      SnapshotModel.find({ projectId, $or: [{ tags: { $exists: true, $ne: [] } }, { _id: { $in: await this.markedIds(projectId) } }] })
        .select("hash date tags").lean<{ _id: unknown; hash: string; date: Date; tags?: string[] }[]>(),
      ArchitectureVersionModel.find({ projectId }).lean(),
    ]);
    return timelineOf(
      snapshots.map(s => ({ id: String(s._id), hash: s.hash, date: s.date, tags: s.tags })),
      marks.map(m => ({ snapshotId: m.snapshotId, milestone: m.milestone, confirmedBy: m.confirmedBy, confirmedAt: m.confirmedAt, note: m.note })),
    );
  }

  private static async markedIds(projectId: string): Promise<string[]> {
    return (await ArchitectureVersionModel.find({ projectId, milestone: true }).select("snapshotId").lean()).map(m => m.snapshotId).filter(id => mongoose.isValidObjectId(id));
  }

  /**
   * Marks or unmarks a snapshot as a milestone, and confirms or unconfirms it as a version. A version that is neither a
   * release nor marked cannot be confirmed (400).
   */
  static async setVersion(projectId: string, input: { snapshotId: unknown; milestone?: unknown; confirmed?: unknown; note?: unknown }, userId: string): Promise<ArchitectureVersion> {
    const id = snapshotId(input.snapshotId, "snapshotId");
    const snapshot = await SnapshotModel.findOne({ _id: id, projectId }).select("hash date tags").lean<{ hash: string; date: Date; tags?: string[] }>();
    if (!snapshot) throw new NotFoundError("Snapshot not found");
    const existing = await ArchitectureVersionModel.findOne({ projectId, snapshotId: id }).lean();
    const milestone = typeof input.milestone === "boolean" ? input.milestone : existing?.milestone ?? false;
    const isVersion = milestone || !!snapshot.tags?.length;
    // Unmarking a commit that is not a release takes its confirmation away with it.
    const confirmed = typeof input.confirmed === "boolean" ? input.confirmed : isVersion && !!existing?.confirmedAt;
    if (confirmed && !isVersion) throw new BadRequestError("Mark this commit as a milestone before confirming it.", "VALIDATION_ERROR");
    const set: Record<string, unknown> = { milestone, note: input.note === undefined ? existing?.note ?? "" : parseNote(input.note) };
    if (typeof input.milestone === "boolean") set.markedBy = userId;
    if (typeof input.confirmed === "boolean") Object.assign(set, confirmed ? { confirmedBy: userId, confirmedAt: new Date() } : { confirmedBy: null, confirmedAt: null });
    if (!isVersion) Object.assign(set, { confirmedBy: null, confirmedAt: null });
    await ArchitectureVersionModel.updateOne({ projectId, snapshotId: id }, { $set: set }, { upsert: true });
    const version = (await this.versions(projectId)).find(v => v.snapshotId === id);
    // Unmarking a plain commit removes it from the timeline: report it as such.
    return version ?? { snapshotId: id, hash: snapshot.hash, date: snapshot.date, label: snapshot.hash, kind: "milestone", confirmed: false, confirmedBy: null, confirmedAt: null, note: "" };
  }

  /** The decisions on the changes between two snapshots. */
  static async reviews(projectId: string, before: unknown, after: unknown) {
    const b = snapshotId(before, "before"), a = snapshotId(after, "after");
    const rows = await ChangeReviewModel.find({ projectId, beforeSnapshotId: b, afterSnapshotId: a }).lean();
    return rows.map(r => ({ changeKey: r.changeKey, status: r.status, note: r.note ?? "", reviewedBy: r.reviewedBy, reviewedAt: r.updatedAt }));
  }

  /** Confirms or rejects one change; `detected` takes the decision back. */
  static async review(projectId: string, input: { before: unknown; after: unknown; changeKey: unknown; status: unknown; note?: unknown }, userId: string) {
    const b = snapshotId(input.before, "before"), a = snapshotId(input.after, "after");
    if (b === a) throw new BadRequestError("Choose two different snapshots.", "VALIDATION_ERROR");
    if (typeof input.changeKey !== "string" || !input.changeKey.trim() || input.changeKey.length > 2_000) throw new BadRequestError("Invalid changeKey.", "VALIDATION_ERROR");
    if (!isReviewStatus(input.status)) throw new BadRequestError("status must be detected, confirmed or rejected.", "VALIDATION_ERROR");
    const status: ReviewStatus = input.status;
    const found = await SnapshotModel.countDocuments({ projectId, _id: { $in: [b, a] } });
    if (found !== 2) throw new NotFoundError("Snapshot not found");
    const key = { projectId, beforeSnapshotId: b, afterSnapshotId: a, changeKey: input.changeKey };
    if (status === "detected") {
      await ChangeReviewModel.deleteOne(key);
      return { changeKey: input.changeKey, status, note: "", reviewedBy: null, reviewedAt: null };
    }
    const note = parseNote(input.note);
    const row = await ChangeReviewModel.findOneAndUpdate(key, { $set: { status, note, reviewedBy: userId } }, { upsert: true, new: true }).lean();
    return { changeKey: row!.changeKey, status: row!.status, note: row!.note ?? "", reviewedBy: row!.reviewedBy, reviewedAt: row!.updatedAt };
  }
}
