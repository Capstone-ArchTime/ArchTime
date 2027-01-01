import type { LlmErrorKind } from "../../domain/architecture/llm/types.js";
import { AiProviderError } from "../../shared/errors/AppError.js";

/**
 * What a person is told when the AI provider gave no answer: the same for every feature, and never the provider's own words,
 * which can name its account, address or key. Those stay in the record of the run (administrators) and the server log.
 */
export function aiFailure(kind: LlmErrorKind, options: { retryAfterMs?: number; detail?: string } = {}): AiProviderError {
  if (options.detail) console.warn(`[llm] the provider gave no answer (${kind}): ${options.detail}`);
  const failed = (status: number, code: ConstructorParameters<typeof AiProviderError>[1], message: string) =>
    new AiProviderError(status, code, message, kind, options.retryAfterMs === undefined ? undefined : Math.max(1, Math.ceil(options.retryAfterMs / 1000)));
  switch (kind) {
    case "auth":
    case "billing":
      return failed(503, "AI_UNAVAILABLE", "The AI service rejected the server's credentials or has no credit left. Ask an administrator to check the AI model settings.");
    case "rate_limit":
      return failed(429, "RATE_LIMITED", "The AI service is busy. Try again in a moment.");
    case "timeout":
      return failed(504, "SERVICE_UNAVAILABLE", "The AI service took too long to answer. Try again.");
    case "too_large":
      return failed(400, "BAD_REQUEST", "This workspace has more data than the model can take in one request.");
    case "truncated":
      return failed(502, "SERVICE_UNAVAILABLE", "The AI service could not finish its answer. Try again or choose another model.");
    default:
      return failed(502, "SERVICE_UNAVAILABLE", "The AI service could not answer. Try again.");
  }
}
