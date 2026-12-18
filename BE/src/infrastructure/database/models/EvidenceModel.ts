import mongoose, { type Document, type Model, Schema } from "mongoose";

import { type IEvidence } from "../../../domain/entities/Evidence.js";

export type { IEvidence };

export interface IEvidenceDocument extends Omit<IEvidence, "id">, Document {}

const EvidenceSchema = new Schema<IEvidenceDocument>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    changeTitle: { type: String, required: true },
    type: { type: String, required: true },
    repository: { type: String, required: true },
    commit: { type: String, required: true },
    fullHash: { type: String },
    baseHash: { type: String },
    scope: { type: String, enum: ["commit", "merge", "range"] },
    rangeCommits: { type: Number, default: undefined },
    files: { type: Number, default: 0 },
    date: { type: Date, required: true },
    summary: { type: String, required: true },
    depsAdded: { type: Number, default: 0 },
    depsRemoved: { type: Number, default: 0 },
    resolvedAdded: { type: Number, default: undefined },
    resolvedRemoved: { type: Number, default: undefined },
    countBasis: { type: String, enum: ["resolved", "raw"] },
    sourceFiles: { type: [String], default: [] },
    diffBefore: { type: String, default: "" },
    diffAfter: { type: String, default: "" },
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

// Evidence lists and the architecture impact list read a project's newest records; without this every read scans all projects' evidence, patches included.
EvidenceSchema.index({ projectId: 1, date: -1 });

export const EvidenceModel: Model<IEvidenceDocument> = mongoose.model<IEvidenceDocument>(
  "Evidence",
  EvidenceSchema,
);
