import { estimateTokens, LlmError } from '../../domain/architecture/llm/types.js';
import type { CompleteOptions, LlmClient, LlmInfo, LlmMessage, LlmUsage } from '../../domain/architecture/llm/types.js';
import { withoutLimits } from './answerSchema.js';
import { isPrivateHost } from './ClaudeClient.js';

export interface OpenAiCompatibleConfig {
  baseUrl: string;
  model: string;
  apiKey?: string;
  timeoutMs: number;
  jsonMode: boolean;
  /** Name reported in `info.provider`. */
  providerName?: string;
  /** Sampling temperature; null leaves it to the server (some models advise against changing it). Default 0. */
  temperature?: number | null;
  /** Output budget; models that reason before answering need room for both. Default 8000. */
  maxTokens?: number;
  /**
   * Added to the room a caller asks for. A model that always reasons first spends its budget on that too: with room for a
   * short answer only, it is cut off after a few words.
   */
  thinkingRoom?: number;
}

/**
 * How the answer is held to JSON, strictest first: the caller's schema, the same without limits on size, any JSON object, or
 * words alone. A server that refuses one is asked with the next, which it keeps for this client; the answer is verified either way.
 */
const FORMATS = ['schema', 'schema-without-limits', 'json-object', 'none'] as const;
type Format = typeof FORMATS[number];
const REFUSED: Record<Format, string> = {
  schema: 'the answer schema with limits', 'schema-without-limits': 'an answer schema', 'json-object': 'JSON mode', none: '',
};

/**
 * A small Qwen 3 vision model thinks aloud about a picture until its room is used up, and answers nothing; asking Ollama for
 * no thinking (`reasoning_effort: none`) alone does not stop it. It is also given its thinking as already done, and answers at once.
 * Only for pictures, which only go to a model on this machine.
 */
const THINKS = /qwen-?3.*vl/i, NO_THINKING = { role: 'assistant', content: '<think>\n\n</think>\n\n' };

/**
 * For models you host yourself (Ollama, vLLM, LM Studio and similar servers that speak the chat-completions protocol),
 * so a repository never has to leave your network. Plain HTTP to a server you configure; it does not call Claude.
 */
export class OpenAiCompatibleClient implements LlmClient {
  readonly info: LlmInfo;
  /** The strictest format this server has not refused. */
  private strictest: number;
  private readonly dropped: string[] = [];

  constructor(private readonly config: OpenAiCompatibleConfig) {
    this.strictest = FORMATS.indexOf(config.jsonMode ? 'schema' : 'none');
    const host = new URL(config.baseUrl).host;
    this.info = { provider: config.providerName ?? 'openai-compatible', model: config.model, host, external: !isPrivateHost(host) };
  }

  notes(): string[] {
    return [...this.dropped];
  }

  async complete(messages: LlmMessage[], options: CompleteOptions = {}): Promise<string> {
    for (;;) {
      const format = this.formatFor(options);
      try {
        return await this.send(messages, options, format);
      } catch (error) {
        // 400 and 422 are how servers refuse an option. A missing model (404) or a full request is not cured by asking in another format.
        const refused = error instanceof LlmError && error.kind === 'request' && (error.status === 400 || error.status === 422);
        if (!refused || format === 'none') throw error;
        this.strictest = Math.max(this.strictest, FORMATS.indexOf(format) + 1);
        this.dropped.push(`The server rejected ${REFUSED[format]} (${error.message.replace(/^The server rejected the request/, '').replace(/^ \(|\)\.$/g, '') || 'no reason given'}); it was switched off.`);
      }
    }
  }

  private formatFor(options: CompleteOptions): Format {
    if (options.plain) return 'none';
    const at = Math.max(this.strictest, FORMATS.indexOf(options.schema ? 'schema' : 'json-object'));
    // Nothing to leave out: the second try would be the first one again.
    return FORMATS[at] === 'schema-without-limits' && !hasLimits(options.schema!) ? 'json-object' : FORMATS[at];
  }

  private async send(messages: LlmMessage[], options: CompleteOptions, format: Format): Promise<string> {
    const timeout = AbortSignal.timeout(this.config.timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const silent = messages.some(m => m.documentImages?.length) && THINKS.test(this.config.model);
    let response: Response;
    const started = performance.now();
    try {
      response = await fetch(`${this.config.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {}) },
        body: JSON.stringify({
          model: this.config.model,
          messages: [...messages.map(({role,content,documentImages}) => {
            if (!documentImages?.length) return {role,content};
            if (this.info.external || role!=="user") throw Error("Document image destination not permitted");
            return {role,content:[
              ...documentImages.map(jpeg=>({type:"image_url",image_url:{url:"data:image/jpeg;base64,"+jpeg}})),
              {type:"text",text:content}
            ]};
          }), ...(silent ? [NO_THINKING] : [])], ...(silent ? { reasoning_effort: 'none' } : {}),
          ...(this.config.temperature === null ? {} : { temperature: Math.max(this.config.temperature ?? 0, options.temperature ?? 0) }),
          max_tokens: options.maxTokens === undefined ? this.config.maxTokens ?? 8000 : options.maxTokens + (this.config.thinkingRoom ?? 0),
          ...responseFormat(format, options.schema),
        }),
        signal,
      });
    } catch (error) {
      if (timeout.aborted) throw new LlmError('timeout', 'The request timed out.');
      if (options.signal?.aborted) throw new LlmError('other', 'The request was cancelled.');
      throw new LlmError('network', `Could not reach ${this.info.host}: ${error instanceof Error ? error.message : 'connection failed'}`);
    }
    if (!response.ok) throw await failure(response);
    const body = await response.json().catch(() => null) as { choices?: { message?: { content?: unknown }; finish_reason?: string }[]; usage?: unknown } | null;
    const choice = body?.choices?.[0];
    const content = typeof choice?.message?.content === 'string' ? choice.message.content : '';
    options.onUsage?.(usageOf(body?.usage, messages, content), Math.round(performance.now() - started));
    if (choice?.finish_reason === 'length') throw new LlmError('truncated', 'The answer was cut off before it finished.');
    if (typeof choice?.message?.content !== 'string' || !choice.message.content.trim()) throw new LlmError('other', 'The server returned no text.');
    return silent ? choice.message.content.replace(/^[\s\S]*<\/think>\s*(?=\S)/, '') : choice.message.content;
  }
}

const hasLimits = (schema: Record<string, unknown>) => JSON.stringify(withoutLimits(schema)) !== JSON.stringify(schema);

function responseFormat(format: Format, schema: Record<string, unknown> | undefined) {
  if (format === 'none') return {};
  if (format === 'json-object' || !schema) return { response_format: { type: 'json_object' } };
  return { response_format: { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema: format === 'schema' ? schema : withoutLimits(schema) } } };
}

/** Chat-completions `usage`; servers that leave it out (some local ones) get an estimate. */
function usageOf(usage: unknown, messages: LlmMessage[], text: string): LlmUsage {
  const u = (usage ?? {}) as { prompt_tokens?: unknown; completion_tokens?: unknown; total_tokens?: unknown; prompt_tokens_details?: { cached_tokens?: unknown }; completion_tokens_details?: { reasoning_tokens?: unknown } };
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  if (typeof u.prompt_tokens !== 'number' || typeof u.completion_tokens !== 'number') {
    return { inputTokens: estimateTokens(messages.map(m => m.content).join('\n')), outputTokens: estimateTokens(text), estimated: true };
  }
  // Some servers leave the reasoning out of completion_tokens, and only the total shows it. It is charged as output, so it counts as output.
  const unseen = Math.max(0, n(u.total_tokens) - n(u.prompt_tokens) - n(u.completion_tokens));
  return {
    inputTokens: n(u.prompt_tokens), outputTokens: n(u.completion_tokens) + unseen,
    cacheReadTokens: n(u.prompt_tokens_details?.cached_tokens), reasoningTokens: Math.max(unseen, n(u.completion_tokens_details?.reasoning_tokens)), estimated: false,
  };
}

/** The server's own explanation: OpenAI-style `{error:{message}}`, Google-style `[{error:{message}}]`, or plain text. */
async function reasonFrom(response: Response): Promise<string> {
  const text = await response.text().catch(() => '');
  try {
    const parsed = JSON.parse(text) as unknown;
    const first = Array.isArray(parsed) ? parsed[0] : parsed;
    const message = (first as { error?: { message?: unknown } } | undefined)?.error?.message;
    if (typeof message === 'string') return message.replace(/\s+/g, ' ').slice(0, 300);
  } catch { /* not JSON */ }
  return text.replace(/\s+/g, ' ').slice(0, 200);
}

/** Seconds in a Retry-After header, or "try again in 7.66s" / "in 850ms" in the message. */
export function retryAfter(response: { headers: { get(name: string): string | null } }, reason: string): number | undefined {
  const header = Number(response.headers.get('retry-after'));
  if (Number.isFinite(header) && header > 0) return Math.ceil(header * 1000);
  const m = /try again in\s*(?:(\d+)m)?\s*([\d.]+)\s*(ms|s)/i.exec(reason);
  if (!m) return undefined;
  const value = Number(m[2]) * (m[3].toLowerCase() === 'ms' ? 1 : 1000) + (m[1] ? Number(m[1]) * 60_000 : 0);
  return Number.isFinite(value) ? Math.ceil(value) + 250 : undefined;
}

async function failure(response: Response): Promise<LlmError> {
  const error = await classified(response);
  error.status = response.status;
  return error;
}

async function classified(response: Response): Promise<LlmError> {
  const reason = await reasonFrom(response);
  const detail = reason ? ` (${reason})` : '';
  // Google reports a bad key as 400 "API key not valid", not 401.
  if (response.status === 401 || response.status === 403 || /api[_ ]key (is )?(not valid|invalid)|API_KEY_INVALID/i.test(reason)) return new LlmError('auth', `The server rejected the credentials${detail}.`);
  if (/credit|billing|insufficient[_ ]quota/i.test(reason) && response.status !== 429) return new LlmError('billing', `The account has no credit or billing is not set up${detail}.`);
  // Groq answers 413 when one request exceeds the free tier's tokens per minute; others name the context length.
  if (response.status === 413 || /request too large|too many tokens|context.length|maximum context|reduce the length|prompt is too long/i.test(reason)) {
    return new LlmError('too_large', `The request is too large for this model${detail}.`);
  }
  if (response.status === 429) return new LlmError('rate_limit', `Rate limited or out of quota${detail}.`, retryAfter(response, reason));
  if (response.status === 404) return new LlmError('request', `The model or endpoint was not found. Check LLM_MODEL and LLM_BASE_URL${detail}.`);
  if (response.status >= 400 && response.status < 500) return new LlmError('request', `The server rejected the request${detail}.`);
  return new LlmError('other', `The server answered ${response.status}${detail}.`);
}
