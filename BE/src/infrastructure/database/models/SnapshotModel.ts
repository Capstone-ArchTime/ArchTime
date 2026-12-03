import mongoose, { type Document, type Model, Schema } from "mongoose";

export interface ISnapshot {
  id: string;
  projectId: string;
  hash: string;
  fullHash?: string;
  /** Display name: the commit's tags (a release, a milestone) when it has any, else the short hash. */
  version: string;
  /** Tags on this commit when it was last mined or scanned. */
  tags?: string[];
  title: string;
  /** Git trailers of the commit message ("Task: T22", "Arch-Change: none"). Absent on snapshots mined before they were kept. */
  trailers?: string[];
  author: string;
  date: Date;
  branches: string[];
  files: number;
  archChanges: number;
  depAdded: number;
  depRemoved: number;
  /**
   * Full hash of the snapshot depAdded/depRemoved were measured against: the nearest mined commit on this commit's
   * first-parent line, or "" when there is none. Absent on snapshots counted before this rule; they are recounted.
   */
  baseHash?: string;
  /** Extractor that produced nodes/edges ("v1" when absent; config/method.ts). Snapshots of one project should share it. */
  extractor?: "v1" | "v2";
  /** Extractor v2: folders of the repository's workspace packages at this commit, for package-first grouping. */
  packageDirs?: string[];
  nodes: { id: string; name: string; type: string }[];
  edges: { source: string; target: string; type: string }[];
  /** Set when a scan found the commit no longer reachable from the remote's branches and tags (force-push, deleted branch). */
  missingSince?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ISnapshotDocument extends Omit<ISnapshot, "id">, Document {}

const SnapshotSchema = new Schema<ISnapshotDocument>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    hash: { type: String, required: true },
    fullHash: { type: String },
    version: { type: String },
    tags: { type: [String], default: [] },
    title: { type: String, required: true },
    trailers: { type: [String], default: undefined },
    author: { type: String, required: true },
    date: { type: Date, required: true },
    branches: { type: [String], default: [] },
    files: { type: Number, default: 0 },
    archChanges: { type: Number, default: 0 },
    depAdded: { type: Number, default: 0 },
    depRemoved: { type: Number, default: 0 },
    baseHash: { type: String },
    extractor: { type: String, enum: ["v1", "v2"], default: undefined },
    packageDirs: { type: [String], default: undefined },
    missingSince: { type: Date, default: null },
    nodes: [
      {
        id: { type: String },
        name: { type: String },
        type: { type: String },
      },
    ],
    edges: [
      {
        source: { type: String },
        target: { type: String },
        type: { type: String },
      },
    ],
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: any) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
      },
    },
  },
);

SnapshotSchema.index({ projectId: 1, date: 1 });
SnapshotSchema.index({ projectId: 1, hash: 1 });

export const SnapshotModel: Model<ISnapshotDocument> = mongoose.model<ISnapshotDocument>(
  "Snapshot",
  SnapshotSchema,
);
