import mongoose, { type Model, Schema } from "mongoose";

/**
 * A commit read a second time, by a newer extractor version than the one its snapshot was mined with, because a commit
 * built on it was mined with the newer one. Only the conformance check reads it, to tell a dependency that was removed
 * from one the two versions read differently. The snapshot itself, its counts and its evidence stay as they were.
 */
export interface IBaseReading {
  projectId: string;
  fullHash: string;
  extractor: string;
  nodes: unknown[];
  edges: unknown[];
}

const BaseReadingSchema = new Schema<IBaseReading>(
  {
    projectId: { type: String, required: true },
    fullHash: { type: String, required: true },
    extractor: { type: String, required: true },
    nodes: { type: [Schema.Types.Mixed], default: [] },
    edges: { type: [Schema.Types.Mixed], default: [] },
  },
  { timestamps: true, versionKey: false, collection: "base_readings" },
) as Schema<IBaseReading>;
BaseReadingSchema.index({ projectId: 1, fullHash: 1 }, { unique: true });

export const BaseReadingModel: Model<IBaseReading> = mongoose.models.BaseReading as Model<IBaseReading> ?? mongoose.model<IBaseReading>("BaseReading", BaseReadingSchema);
