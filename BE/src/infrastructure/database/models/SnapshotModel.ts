import mongoose, { type Document, type Model, Schema } from "mongoose";

import { type ISnapshot } from "../../../domain/entities/Snapshot.js";

export type { ISnapshot };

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
    resolvedAdded: { type: Number, default: undefined },
    resolvedRemoved: { type: Number, default: undefined },
    baseHash: { type: String },
    baselineStatus: { type: String, enum: ["compared", "none", "incompatible"] },
    incompatibleBase: { type: String, default: undefined },
    extractor: { type: String, enum: ["v1", "current", "java-types", "package-links", "no-package-links"] },
    graphHash: { type: String },
    baseGraphHash: { type: String, default: undefined },
    baseExtractor: { type: String, enum: ["v1", "current", "java-types", "package-links", "no-package-links", null], default: undefined },
    scope: { type: String, enum: ["commit", "merge", "range", null], default: undefined },
    rangeCommits: { type: Number, default: undefined },
    missingSince: { type: Date, default: null },
    timelineIndex: { type: Number, default: undefined },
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
