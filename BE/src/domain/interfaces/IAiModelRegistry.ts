import type { LlmUsage, RefineOptions } from "../architecture/llm/types.js";
import type { LlmCapability, LlmDataAccess, ProjectModelPolicy } from "../architecture/llm/models.js";
import type { ILlmModel, LlmHealthStatus, ModelAvailability } from "../entities/LlmModel.js";
import type { LlmModelRecord } from "./ILlmModelRepository.js";

/** The outcome of a tiny request to a model. */
export interface ModelProbeResult { status: LlmHealthStatus; latencyMs: number; usage: LlmUsage | null; error?: string; errorKind?: string }

/** A model a provider offers for a key. */
export interface DiscoveredAiModel {
  id: string;
  name?: string;
  ownedBy?: string;
  contextWindow?: number;
  /** False for models that cannot answer a chat prompt (guards, speech, embeddings, images...). */
  chat: boolean;
  /** Why a model is not usable for drawing architectures. */
  reason?: string;
  free: boolean;
  /** USD per million tokens, when the provider publishes it (OpenRouter does). */
  pricing?: { inputPerMTok: number; outputPerMTok: number };
}

/** An API key as stored: encrypted, with its last four characters to show. */
export interface SealedApiKey { ciphertext: string; iv: string; tag: string; last4: string }

/** What the server knows about AI models beyond what is stored: hosts, access, providers and the environment's model. */
export interface IAiModelRegistry {
  /** The host a model is reached at, and whether it is outside the server's own network. */
  describe(row: Pick<ILlmModel, "provider" | "baseUrl">): { host: string; external: boolean };
  /** What a model may read: source code only when allowed and on the server's own network. */
  access(row: Pick<ILlmModel, "provider" | "baseUrl" | "dataAccess">): LlmDataAccess;
  /** Whether the stored settings can work at all, without asking the model. Needs the row with its encrypted key. */
  availability(row: Pick<ILlmModel, "provider" | "model" | "baseUrl" | "apiKey">): ModelAvailability;
  /** Forgets cached clients after a model changed. */
  invalidate(id?: string): void;
  /** The model policy of the organization owning a project, or null. */
  policyFor(projectId: string): Promise<ProjectModelPolicy | null>;
  /** The model configured in the server's environment. */
  serverCapability(): LlmCapability;
  /** Largest snapshot (in files) a model refines file by file. */
  maxRefineFiles(): number | undefined;
  /** The server's limits for a refinement, before a model's own. */
  refineOptions(): Partial<RefineOptions>;
  /** Sends a tiny request to the model. Throws when the model is misconfigured. */
  probe(row: LlmModelRecord): Promise<ModelProbeResult>;
  /** The models a provider offers for a key; a BadRequestError when the provider cannot be asked. */
  discover(input: { provider: string; baseUrl?: string; apiKey?: string }): Promise<DiscoveredAiModel[]>;
  seal(plain: string): SealedApiKey;
  unseal(sealed: Pick<SealedApiKey, "ciphertext" | "iv" | "tag">): string;
}
