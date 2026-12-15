import mongoose, { type Model, Schema } from "mongoose";

/**
 * CF-07 (design 09 §1, 16 §3): what project managers decided about the architecture history. Thin records: the
 * snapshots and groupings they refer to stay where they are; nothing here changes how changes are detected.
 */

/** A milestone a manager marked, or a version (release or milestone) a manager confirmed. */
export interface IArchitectureVersionMark {
  projectId: string;
  snapshotId: string;
  /** Marked by a manager as a milestone (a release needs no mark: its tag makes it one). */
  milestone: boolean;
  markedBy?: string;
  confirmedBy?: string | null;
  confirmedAt?: Date | null;
  note?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ArchitectureVersionSchema = new Schema<IArchitectureVersionMark>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    snapshotId: { type: String, required: true, ref: "Snapshot" },
    milestone: { type: Boolean, default: false },
    markedBy: { type: String },
    confirmedBy: { type: String, default: null },
    confirmedAt: { type: Date, default: null },
    note: { type: String, default: "" },
  },
  { timestamps: true, collection: "architecture_versions" },
);
ArchitectureVersionSchema.index({ projectId: 1, snapshotId: 1 }, { unique: true });

export const ArchitectureVersionModel: Model<IArchitectureVersionMark> = mongoose.model<IArchitectureVersionMark>("ArchitectureVersion", ArchitectureVersionSchema);

/** A manager's decision on one detected change between two snapshots (detected → confirmed | rejected). */
export interface IChangeReview {
  projectId: string;
  beforeSnapshotId: string;
  afterSnapshotId: string;
  /** domain/architecture/versions.ts changeKey: kind and the components on each side. */
  changeKey: string;
  status: "confirmed" | "rejected";
  note?: string;
  reviewedBy: string;
  /**
   * The grouping of each snapshot the decision was made on (its mapping's last update; null: not grouped). A component id
   * is a slug of its name, so after a regrouping the same key can name other files. Absent on decisions saved before this
   * was recorded; optional, so older records need no migration.
   */
  groupings?: { before: Date | null; after: Date | null };
  createdAt: Date;
  updatedAt: Date;
}

const ChangeReviewSchema = new Schema<IChangeReview>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    beforeSnapshotId: { type: String, required: true },
    afterSnapshotId: { type: String, required: true },
    changeKey: { type: String, required: true },
    status: { type: String, enum: ["confirmed", "rejected"], required: true },
    note: { type: String, default: "" },
    reviewedBy: { type: String, required: true },
    groupings: { type: { _id: false, before: { type: Date, default: null }, after: { type: Date, default: null } }, required: false },
  },
  { timestamps: true, collection: "change_reviews" },
);
ChangeReviewSchema.index({ projectId: 1, beforeSnapshotId: 1, afterSnapshotId: 1, changeKey: 1 }, { unique: true });

export const ChangeReviewModel: Model<IChangeReview> = mongoose.model<IChangeReview>("ChangeReview", ChangeReviewSchema);
