export interface LlmMessage {
  /** Created only by the assigned-document reader, never populated by chat request parsing. */
  documentImages?: string[];
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface LlmInfo {
  provider: string;
  model: string;
  /** Host the prompts are sent to. */
  host: string;
  /** True when the prompts leave the machine/network running ArchTime. */
  external: boolean;
}

export type LlmErrorKind = 'auth' | 'billing' | 'request' | 'rate_limit' | 'too_large' | 'timeout' | 'refusal' | 'truncated' | 'network' | 'other';

/**
 * Hides every API key in a provider's error text, also one the provider already masked in part ("sk-proj-***abcd"
 * still shows its first and last characters). The text ends up in job stages and model health, which members of a
 * workspace can read (K15). Keys are recognised by the prefixes providers use and by "API key provided: <value>".
 */
export function redactApiKeys(text: string): string {
  return text
    .replace(/(api[ _-]?key(?: provided)?\s*[:=]\s*)[^\s,;.)]+/gi, '$1[hidden]')
    .replace(/\b(?:sk|pk|rk|gsk|xai|csk|nvapi|hf)[-_][A-Za-z0-9_\-*.]{16,}/g, '[hidden key]')
    .replace(/\bAIza[A-Za-z0-9_\-*]{6,}/g, '[hidden key]')
    .replace(/\b[A-Za-z0-9_\-]{2,}\*{3,}[A-Za-z0-9_\-]*/g, '[hidden key]');
}

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  /** How long the provider asked us to wait before trying again (rate limits). */
  readonly retryAfterMs?: number;
  /** HTTP status the provider answered with, when it answered. */
  status?: number;
  constructor(kind: LlmErrorKind, message: string, retryAfterMs?: number) {
    super(redactApiKeys(message));
    this.name = 'LlmError';
    this.kind = kind;
    if (retryAfterMs !== undefined && Number.isFinite(retryAfterMs) && retryAfterMs >= 0) this.retryAfterMs = retryAfterMs;
  }
  /** Errors that another attempt cannot fix. */
  get fatal(): boolean {
    return this.kind === 'auth' || this.kind === 'billing' || this.kind === 'refusal' || this.kind === 'request';
  }
}

/** Tokens one request consumed, as reported by the provider (or estimated from text length when it reports nothing). */
export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  /** Part of inputTokens served from the provider's prompt cache. */
  cacheReadTokens?: number;
  /** Part of outputTokens spent on reasoning before the answer. */
  reasoningTokens?: number;
  estimated: boolean;
}

export interface CompleteOptions {
  /** JSON schema of the expected answer; used where the provider can enforce it. */
  schema?: Record<string, unknown>;
  maxTokens?: number;
  signal?: AbortSignal;
  /** At least this much sampling temperature, for a model that repeats itself; ignored where the temperature is left to the server. */
  temperature?: number;
  /** Free-text answer: no JSON mode and no schema for this call. */
  plain?: boolean;
  /** Called once per request that reached the provider and got an answer, including answers then rejected (refusal, truncated). */
  onUsage?: (usage: LlmUsage, latencyMs: number) => void;
}

/** Rough token count for providers that report none: about four characters per token. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 4);

export interface LlmClient {
  readonly info: LlmInfo;
  /** Optional request features this client had to switch off because the provider rejected them. */
  notes?(): string[];
  /** Returns the model's text answer. Throws LlmError. */
  complete(messages: LlmMessage[], options?: CompleteOptions): Promise<string>;
}

export interface RefineOptions {
  minComponents: number;
  maxComponents: number;
  minSize: number;
  /** Largest share of files the model may move out of their initial cluster. */
  maxMoveRatio: number;
  /** Above this many files only names, roles and descriptions are requested. */
  maxRefineFiles: number;
  /** Total attempts including the first. */
  maxAttempts: number;
  /**
   * Largest request (prompt + answer budget) the provider accepts, e.g. a free tier's tokens per minute. When set, the answer
   * budget is sized to fit and an oversized prompt is sent in name-only mode. Unset: no limit, the client's own output budget.
   */
  maxRequestTokens?: number;
}

/** Rate-limit waits and request-size retreats per run; they do not use up attempts. */
export const MAX_RATE_LIMIT_WAITS = 2;
export const MAX_WAIT_MS = 65_000;

export const DEFAULT_REFINE_OPTIONS: RefineOptions = { minComponents: 8, maxComponents: 15, minSize: 2, maxMoveRatio: 0.4, maxRefineFiles: 400, maxAttempts: 3 };

export type AiFailureCode = LlmErrorKind | 'verification' | 'cancelled';
export interface AiFailure { code: AiFailureCode; retryable: boolean; /** What the provider asked for. */ retryAfterSeconds?: number }
/** Not `verification`: the run already asked again, in other words; the same model on the same files seldom does better. */
const MAY_PASS: ReadonlySet<AiFailureCode> = new Set<AiFailureCode>(['rate_limit', 'timeout', 'network', 'cancelled', 'other']);
export const aiFailure = (code: AiFailureCode, retryAfterMs?: number): AiFailure =>
  ({ code, retryable: MAY_PASS.has(code), ...(retryAfterMs === undefined ? {} : { retryAfterSeconds: Math.ceil(retryAfterMs / 1000) }) });

/** `count`: how many places of the answer the message stands for; absent for one. */
export interface RefineIssue { code: string; message: string; count?: number }
export const issueCount = (issues: RefineIssue[]) => issues.reduce((n, i) => n + (i.count ?? 1), 0);
export interface RefineAttempt {
  n: number;
  ok: boolean;
  issues: RefineIssue[];
  /** The model gave the very answer it had given before. */
  repeated?: true;
  /** Time spent waiting for the provider's rate limit to reset after this attempt. */
  waitedMs?: number;
  usage?: LlmUsage;
  latencyMs?: number;
  /** LlmError kind when the provider, not the answer, failed. */
  errorKind?: LlmErrorKind;
}
export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  /** True when any request's count was estimated rather than reported. */
  estimated: boolean;
}
/**
 * Why the files are not regrouped, only named: more of them than are ever sent; too few to make the least number of components
 * of the least size; dependencies that separate fewer groups than that number, so even the unchanged grouping would be refused;
 * or a request larger than the model takes.
 */
export type RefineModeReason =
  | { kind: 'files'; files: number; maxFiles: number }
  | { kind: 'too-few-files'; files: number; minFiles: number }
  | { kind: 'few-clusters'; clusters: number; minComponents: number }
  | { kind: 'request-limit'; need: number; limit: number };

export interface RefineReceipt {
  mode: 'refine' | 'name-only';
  /** Why only names were asked for; absent when the files could be regrouped. */
  modeReason?: RefineModeReason;
  /** "delta": the model returned names and moves only (since quality v2); absent for older full-list answers. */
  format?: 'delta';
  /** Why a refinement fell back to naming only (prompt too large for the model's limit). */
  narrowed?: string;
  provider: string;
  model: string;
  external: boolean;
  filesSent: number;
  attempts: RefineAttempt[];
  accepted: boolean;
  fallbackReason?: string;
  /** Set with fallbackReason: the same as a code, and whether asking again may help. The components are then the grouping without AI. */
  fallback?: AiFailure;
  movedRatio?: number;
  notes?: string[];
  /** Summed over every attempt, failed ones included: they were paid for too. */
  usage?: UsageTotals;
  /** Time spent waiting on the provider, summed over attempts. */
  latencyMs?: number;
  /** Set once the run is recorded (see LlmRunModel). */
  runId?: string;
  modelId?: string;
  /** `priced` false: nobody entered the model's price, so an amount of 0 does not mean free. */
  cost?: { amount: number; currency: string; priced?: boolean };
}

export function sumUsage(attempts: { usage?: LlmUsage }[]): UsageTotals {
  const t: UsageTotals = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, reasoningTokens: 0, totalTokens: 0, estimated: false };
  for (const { usage: u } of attempts) {
    if (!u) continue;
    t.inputTokens += u.inputTokens;
    t.outputTokens += u.outputTokens;
    t.cacheReadTokens += u.cacheReadTokens ?? 0;
    t.reasoningTokens += u.reasoningTokens ?? 0;
    t.estimated ||= u.estimated;
  }
  t.totalTokens = t.inputTokens + t.outputTokens;
  return t;
}
