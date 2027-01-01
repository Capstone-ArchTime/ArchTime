import type { LlmClient, LlmUsage, RefineOptions } from "./types.js";
import type { RefinePlan } from "./refine.js";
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
  /** Why it is off, in words anybody may read, and as a code. */
  reason?: string;
  reasonCode?: "model_unavailable" | "model_not_configured";
  /** A person may choose another model that can be asked, also when this one cannot. */
  choosable?: boolean;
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

/** What a refinement would do and send, before it is started. A forecast: the provider may still refuse the request's size. */
export interface RefinePreview {
  mode: RefinePlan["mode"];
  reason: "file-count" | "too-few-files" | "few-clusters" | "request-limit" | null;
  /** The least number of files, and of groups the dependencies separate, that can be regrouped. */
  minFiles: number;
  minComponents: number;
  /** Files of the snapshot that can be grouped, and the most that are ever regrouped. */
  files: number;
  maxRefineFiles: number;
  filesSent: number;
  clusters: number;
  tokens: RefinePlan["tokens"];
  /** Everything that leaves for the model; never source code. */
  sends: ("file-paths" | "imports")[];
  sourceCode: false;
  model: { id: string | null; name: string; provider: string; host: string; external: boolean } | null;
  /** Why it would not run at all. */
  blocked: { code: "AI_CREDIT_EXHAUSTED" | "AI_UNPRICED_LIMIT" | "MODEL_NOT_ALLOWED" | "MODEL_UNAVAILABLE" | "NO_MODEL" | "NO_FILES"; message: string } | null;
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
