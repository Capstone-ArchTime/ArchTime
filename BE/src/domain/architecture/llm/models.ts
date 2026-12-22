import type { LlmClient, LlmUsage, RefineOptions } from "./types.js";
import type { Pricing } from "./metrics.js";

/** What a model may be shown of a repository: file names and imports only, or also source code. */
export type LlmDataAccess = "metadata" | "source";

/** What the server can do with an AI model, so the UI can offer (or hide) the option and warn when prompts leave the network. */
export interface LlmCapability {
  enabled: boolean;
  provider: string | null;
  model: string | null;
  host: string | null;
  /** Prompts (file paths and imports only) leave this machine or network. */
  external: boolean;
  reason?: string;
  /** Registry id of the model this describes; null for the one configured through environment variables. */
  modelId?: string | null;
  displayName?: string | null;
}

/** The model chosen for a request, ready to be asked. */
export interface ResolvedModel {
  client: LlmClient;
  capability: LlmCapability;
  options: Partial<RefineOptions>;
  modelId: string | null;
  modelKey: string;
  pricing: Pricing | null;
  /** What the model may be shown of a repository. */
  access: LlmDataAccess;
}

/** One request to a model that answers a question (the mentor, or an AI reading of a snapshot), as it is accounted. */
export interface RecordChatRunInput {
  projectId: string;
  /** "chat" (default): a question to the mentor; "identify": an AI reading of a snapshot's architectural pattern; "path-draft": J2. */
  mode?: "chat" | "identify" | "path-draft";
  snapshotId?: string;
  userId: string;
  /** The saved conversation the question went into; absent when the question failed before one existed. */
  conversationId?: string | null;
  model: Pick<ResolvedModel, "modelId" | "modelKey" | "pricing" | "client">;
  status: "accepted" | "failed";
  /** Why the provider gave no answer (LlmErrorKind); only kept for a failed run. */
  errorKind?: string;
  /** What the provider reported, when it got as far as answering. */
  usage: LlmUsage | null;
  /** How long the provider took, and how long the whole call took, in milliseconds. */
  latencyMs: number;
  wallMs: number;
}

/** An organization's choice of models, limited to those that can be used now. */
export interface ProjectModelPolicy { organizationId: string; allowed: string[]; defaultModelId: string | null }
