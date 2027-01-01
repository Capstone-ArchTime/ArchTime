import mongoose, { type Model, Schema } from "mongoose";

import { LLM_DATA_ACCESS, LLM_PROVIDERS, type ILlmModel, type LlmDataAccess, type LlmHealthStatus, type LlmProvider } from "../../../domain/entities/LlmModel.js";
export { LLM_DATA_ACCESS, LLM_PROVIDERS };
export type { ILlmModel, LlmDataAccess, LlmHealthStatus, LlmProvider };
/** Projection that also loads the encrypted API key; only the registry needs it. */
export const WITH_SECRET = "+apiKey.ciphertext +apiKey.iv +apiKey.tag";

const LlmModelSchema = new Schema<ILlmModel>(
  {
    key: { type: String, required: true, unique: true, trim: true },
    displayName: { type: String, required: true, trim: true },
    provider: { type: String, enum: LLM_PROVIDERS, required: true },
    model: { type: String, required: true, trim: true },
    baseUrl: { type: String, trim: true },
    // The sealed parts are never loaded unless asked for (registry.ts); last4 is what the admin pages show.
    apiKey: {
      type: new Schema({
        ciphertext: { type: String, select: false },
        iv: { type: String, select: false },
        tag: { type: String, select: false },
        last4: { type: String },
      }, { _id: false }),
      default: null,
    },
    options: {
      effort: { type: String, enum: ["low", "medium", "high"] },
      maxTokens: { type: Number },
      temperature: { type: Number },
      jsonMode: { type: Boolean },
      timeoutMs: { type: Number },
      maxRequestTokens: { type: Number },
    },
    pricing: {
      inputPerMTok: { type: Number, default: 0, min: 0 },
      outputPerMTok: { type: Number, default: 0, min: 0 },
      cacheReadPerMTok: { type: Number, min: 0 },
      currency: { type: String, default: "USD" },
      free: { type: Boolean },
    },
    enabled: { type: Boolean, default: true },
    visibleToUsers: { type: Boolean, default: true },
    dataAccess: { type: String, enum: LLM_DATA_ACCESS, default: "metadata" },
    isDefault: { type: Boolean, default: false },
    health: {
      status: { type: String, enum: ["unknown", "up", "degraded", "down"], default: "unknown" },
      checkedAt: { type: Date },
      latencyMs: { type: Number },
      lastError: { type: String },
      lastErrorKind: { type: String },
    },
    createdBy: { type: String },
    updatedBy: { type: String },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: any) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        ret.hasApiKey = Boolean(ret.apiKey?.last4 || ret.apiKey?.ciphertext);
        ret.apiKeyLast4 = ret.apiKey?.last4 ?? null;
        delete ret.apiKey;
      },
    },
  },
);

export const LlmModelModel: Model<ILlmModel> = mongoose.model<ILlmModel>("LlmModel", LlmModelSchema);
