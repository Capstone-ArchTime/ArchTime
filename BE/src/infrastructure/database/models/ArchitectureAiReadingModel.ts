import mongoose, { type Model, Schema } from "mongoose";
import type { AiSystem } from "../../../domain/architecture/llm/identifyAi.js";
import type { UsageTotals } from "../../../domain/architecture/llm/types.js";

/**
 * The latest AI reading of which architectural pattern one snapshot follows (see domain/architecture/llm/identifyAi.ts).
 * A product hint shown beside the rule-based identification; never part of the research method or its results.
 * One document per snapshot: asking again replaces it.
 */
export interface IArchitectureAiReading {
  projectId: string;
  snapshotId: string;
  language: "en" | "vi";
  model: { modelId: string | null; modelKey: string; provider: string; model: string; host: string; external: boolean; displayName?: string | null };
  systems: AiSystem[];
  attempts: number;
  usage: UsageTotals;
  latencyMs: number;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const ArchitectureAiReadingSchema = new Schema<IArchitectureAiReading>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    snapshotId: { type: String, required: true },
    language: { type: String, enum: ["en", "vi"], default: "en" },
    model: { type: Schema.Types.Mixed, required: true },
    systems: { type: Schema.Types.Mixed, default: [] },
    attempts: { type: Number, default: 1 },
    usage: { type: Schema.Types.Mixed },
    latencyMs: { type: Number, default: 0 },
    createdBy: { type: String, required: true },
  },
  { timestamps: true },
);
ArchitectureAiReadingSchema.index({ projectId: 1, snapshotId: 1 }, { unique: true });

export const ArchitectureAiReadingModel: Model<IArchitectureAiReading> = mongoose.model<IArchitectureAiReading>(
  "ArchitectureAiReading",
  ArchitectureAiReadingSchema,
);
