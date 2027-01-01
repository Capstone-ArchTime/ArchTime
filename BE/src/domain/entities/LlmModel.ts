import type { LlmDataAccess } from "../architecture/llm/models.js";

export type { LlmDataAccess };
export type LlmProvider = "anthropic" | "gemini" | "openai-compatible";
export const LLM_PROVIDERS: readonly LlmProvider[] = ["anthropic", "gemini", "openai-compatible"];
/** Why a stored model cannot be asked at all, found without asking it. */
export type ModelFault = "key_unreadable" | "key_missing" | "configuration";
/** The stored API key: none, readable, readable with an older encryption key only, or not readable. */
export type ModelKeyState = "none" | "current" | "older" | "unreadable";
export interface ModelAvailability { fault: ModelFault | null; keyState: ModelKeyState }
export type LlmHealthStatus = "unknown" | "up" | "degraded" | "down";
/**
 * What a model may be shown of a repository. "metadata": file paths, imports and commit messages, which is what every AI
 * feature sends today. "source": also source code; only for a model on the server's own network (see LlmModelRegistry.access).
 */
export const LLM_DATA_ACCESS: readonly LlmDataAccess[] = ["metadata", "source"];

/** A model an administrator made available for drawing architectures. */
export interface ILlmModel {
  key: string;
  displayName: string;
  provider: LlmProvider;
  /** Model id sent to the provider's API. */
  model: string;
  baseUrl?: string;
  /** Encrypted with LLM_SECRET_KEY (see infrastructure/llm/secrets.ts); never returned by the API. */
  apiKey?: { ciphertext: string; iv: string; tag: string; last4: string } | null;
  /** maxRequestTokens: largest request the provider accepts (e.g. a free tier's tokens per minute); see RefineOptions. */
  options: { effort?: "low" | "medium" | "high"; maxTokens?: number; temperature?: number | null; jsonMode?: boolean; timeoutMs?: number; maxRequestTokens?: number };
  /** USD per million tokens. 0 / 0 without `free` means that nobody entered a price (domain/architecture/llm/metrics.ts priceState). */
  pricing: { inputPerMTok: number; outputPerMTok: number; cacheReadPerMTok?: number; currency: string; free?: boolean };
  enabled: boolean;
  visibleToUsers: boolean;
  /** Set by an administrator; a model outside the network never gets more than "metadata", whatever is stored. */
  dataAccess: LlmDataAccess;
  isDefault: boolean;
  health: { status: LlmHealthStatus; checkedAt?: Date; latencyMs?: number; lastError?: string; /** LlmErrorKind, or why the stored configuration cannot work (ModelFault). */ lastErrorKind?: string };
  createdBy?: string;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}
