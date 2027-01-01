import mongoose, { type Model, Schema } from "mongoose";
import type { RunStatus } from "../../../domain/architecture/llm/metrics.js";
import type { UsageTotals } from "../../../domain/architecture/llm/types.js";

/**
 * One request to a model, kept for accounting: what it cost and how long it took. A refine or name-only run (drawing an
 * architecture) also records how good the answer was; a chat run is one question to the mentor and holds no quality.
 */
export interface ILlmRun {
  projectId: string;
  /** The organization that owned the project when the run was made, so its cost is charged there (UC-30); null for personal projects. */
  organizationId?: string | null;
  snapshotId?: string;
  userId: string;
  jobId?: string;
  /** Registry id; null for the model configured through environment variables. Provider and model are copied so history survives the model being removed. */
  modelId?: string | null;
  modelKey: string;
  provider: string;
  model: string;
  purpose: "user" | "benchmark";
  /** Groups runs started together by one benchmark. */
  benchmarkId?: string;
  /** "identify": one AI reading of which architectural pattern a snapshot follows (no quality score). */
  /** "path-draft" (J2): an AI writing the explanations and check questions of a learning-path draft (no quality score). */
  mode: "refine" | "name-only" | "chat" | "identify" | "path-draft";
  /** The saved conversation a chat run belongs to; the run holds no question or answer text, only the accounting. */
  conversationId?: string;
  filesSent: number;
  status: RunStatus;
  errorKind?: string;
  fallbackReason?: string;
  attempts: { n: number; ok: boolean; issueCodes: string[]; /** Problems found in the answer; absent on runs recorded before it was kept. */ issues?: number; inputTokens: number; outputTokens: number; latencyMs: number; errorKind?: string }[];
  usage: UsageTotals;
  latencyMs: number;
  wallMs: number;
  /** `priced` false: nobody entered a price for the model, so the amount is 0 because it is unknown. Absent on older runs. */
  cost: { amount: number; currency: string; priced?: boolean; pricing?: { inputPerMTok: number; outputPerMTok: number; cacheReadPerMTok?: number } };
  /** Absent for chat runs. */
  quality?: {
    score: number; pass: number; V: number; M: number; R: number; E: number; B: number;
    errors: number; warnings: number; modularity: number; baselineModularity: number; movedRatio?: number; attemptsUsed: number; components: number;
    /** v2: name grounding, acyclicity, layering, size balance (0..1), what they found, and agreement with the reference / previous snapshot (ARI). */
    version?: number; G?: number; C?: number; L?: number; Bal?: number;
    ungrounded?: string[]; cycles?: number; layerViolations?: number; agreement?: number; stability?: number;
  };
  feedback?: { rating: 0 | 1; at: Date };
  createdAt: Date;
}

const LlmRunSchema = new Schema<ILlmRun>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    organizationId: { type: String, ref: "Organization", default: null },
    snapshotId: { type: String, ref: "Snapshot" },
    userId: { type: String, required: true, ref: "User" },
    jobId: { type: String, ref: "MiningJob" },
    modelId: { type: String, ref: "LlmModel", default: null },
    modelKey: { type: String, required: true },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    purpose: { type: String, enum: ["user", "benchmark"], default: "user" },
    benchmarkId: { type: String },
    mode: { type: String, enum: ["refine", "name-only", "chat", "identify", "path-draft"], required: true },
    conversationId: { type: String },
    filesSent: { type: Number, default: 0 },
    status: { type: String, enum: ["accepted", "fallback", "failed", "cancelled"], required: true },
    errorKind: { type: String },
    fallbackReason: { type: String },
    attempts: { type: Schema.Types.Mixed, default: [] },
    usage: {
      inputTokens: { type: Number, default: 0 },
      outputTokens: { type: Number, default: 0 },
      cacheReadTokens: { type: Number, default: 0 },
      reasoningTokens: { type: Number, default: 0 },
      totalTokens: { type: Number, default: 0 },
      estimated: { type: Boolean, default: false },
    },
    latencyMs: { type: Number, default: 0 },
    wallMs: { type: Number, default: 0 },
    cost: { type: Schema.Types.Mixed, default: { amount: 0, currency: "USD" } },
    quality: { type: Schema.Types.Mixed, default: {} },
    feedback: { rating: { type: Number, enum: [0, 1] }, at: { type: Date } },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    toJSON: {
      transform(_doc, ret: any) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
      },
    },
  },
);

LlmRunSchema.index({ userId: 1, createdAt: -1 });
LlmRunSchema.index({ modelId: 1, mode: 1, createdAt: -1 });
LlmRunSchema.index({ projectId: 1, createdAt: -1 });
LlmRunSchema.index({ organizationId: 1, createdAt: -1 });
LlmRunSchema.index({ benchmarkId: 1 });

export const LlmRunModel: Model<ILlmRun> = mongoose.model<ILlmRun>("LlmRun", LlmRunSchema);

/** The same for a run that was read. */
export const wasUnpriced = (r: Pick<ILlmRun, "cost" | "provider" | "usage">): boolean => (r.usage?.totalTokens ?? 0) > 0 && (r.cost?.priced === false
  || r.cost?.priced === undefined && ["gemini", "anthropic"].includes(r.provider) && (r.cost?.pricing?.inputPerMTok ?? 0) + (r.cost?.pricing?.outputPerMTok ?? 0) <= 0);

/**
 * Whether a stored run used a model nobody entered a price for, as an aggregation expression. Runs from before `priced` was
 * kept count when their provider is outside the server and their price was 0 / 0, which is what "not entered" looked like.
 */
export const UNPRICED_RUN = { $and: [
  { $gt: [{ $ifNull: ["$usage.totalTokens", 0] }, 0] },
  { $or: [
    { $eq: ["$cost.priced", false] },
    { $and: [
      { $eq: [{ $type: "$cost.priced" }, "missing"] }, { $in: ["$provider", ["gemini", "anthropic"]] },
      { $lte: [{ $add: [{ $ifNull: ["$cost.pricing.inputPerMTok", 0] }, { $ifNull: ["$cost.pricing.outputPerMTok", 0] }] }, 0] },
    ] },
  ] },
] };
