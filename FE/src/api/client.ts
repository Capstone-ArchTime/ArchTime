import { API_BASE_URL, InvalidSessionError, readTokens, tokenStorage, verifySession } from '../auth/session.ts';
import { localizeServerMessage, translate } from '../i18n/index.ts';

export class ApiError extends Error {
  status: number;
  code?: string;
  /** Problems with single fields of the request, when the server sent them (for example "steps[2].title"). */
  fields?: Record<string, string>;
  /** The server's own sentence before translation, for code that tells problems apart by their English wording. */
  raw?: string;
  /** Which of the known problems it is, for errors that share a code (error.reason). */
  reason?: string;
  /** Seconds to wait before asking again, when the server said so (429, 503). */
  retryAfter?: number;
  constructor(message: string, status: number, code?: string, fields?: Record<string, string>, raw?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.raw = raw ?? message;
  }
}

const sessionEndedListeners = new Set<() => void>();
/**
 * Called when the session can no longer be renewed (the refresh token expired or was revoked), so the app can sign out
 * at once instead of leaving the person on a page whose requests all fail. Returns the unsubscribe function.
 */
export function onSessionEnded(listener: () => void): () => void {
  sessionEndedListeners.add(listener);
  return () => { sessionEndedListeners.delete(listener); };
}

let renewal: Promise<string> | null = null;
async function renewToken() {
  if (!renewal) {
    const tokens = readTokens();
    renewal = verifySession(tokens, new AbortController().signal).then(result => {
      if (readTokens().refreshToken !== tokens.refreshToken) throw new Error(translate('err.accountChanged'));
      tokenStorage().setItem('accessToken', result.accessToken);
      return result.accessToken;
    }).catch(error => {
      if (error instanceof InvalidSessionError) sessionEndedListeners.forEach(listener => listener());
      throw error;
    }).finally(() => { renewal = null; });
  }
  return renewal;
}

/** Whole seconds from the Retry-After header, else from the body: another origin's page cannot read a header the server does not expose. */
function retryAfterOf(response: Response, body: unknown): number | undefined {
  const sent = (body as { error?: { retryAfterSeconds?: unknown } } | null)?.error?.retryAfterSeconds;
  const header = response.headers.get('Retry-After');
  const seconds = Math.ceil(Number(header?.trim() ? header : sent ?? NaN));
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/** Sends the request with the session's token, renewing it once when the server says it expired. */
async function sendAuthorized(path: string, options: RequestInit, signal: AbortSignal): Promise<Response> {
  const send = (token: string) => fetch(`${API_BASE_URL}${path}`, {
    ...options, signal, headers: { ...Object.fromEntries(new Headers(options.headers)), Authorization: `Bearer ${token}` },
  });
  let response = await send(readTokens().accessToken);
  if (response.status === 401 && readTokens().refreshToken) {
    const token = await renewToken();
    signal.throwIfAborted();
    response = await send(token);
  }
  return response;
}

/**
 * A long-lived response (server-sent events) with the session's token, renewed once when expired like any request. No
 * timeout: the caller ends it with `signal`. Throws ApiError when the server refuses it.
 */
export async function apiStream(path: string, signal: AbortSignal): Promise<Response> {
  const response = await sendAuthorized(path, { headers: { Accept: 'text/event-stream' } }, signal);
  if (!response.ok || !response.body) throw new ApiError(translate('err.requestFailed', { status: response.status }), response.status);
  return response;
}

/** The file name of a download: `filename*` holds the real one (Vietnamese included), `filename` an ASCII stand-in for it. */
export function downloadName(disposition: string | null): string | null {
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? '')?.[1];
  if (encoded) { try { return decodeURIComponent(encoded.trim()); } catch { /* malformed: the plain name */ } }
  return /filename="([^"]+)"/.exec(disposition ?? '')?.[1] ?? null;
}

/**
 * A file from the API (a PDF, say), with the name the server gave it. A link cannot be used for this: the browser would
 * not send the session's token.
 */
export async function apiDownload(path: string, options: RequestInit = {}, timeoutMs = 60_000): Promise<{ blob: Blob; filename: string | null }> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const response = await sendAuthorized(path, options, signal);
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const code = typeof body?.error?.code === 'string' ? body.error.code : undefined;
      const message = typeof body?.error?.message === 'string' ? localizeServerMessage(body.error.message, code, undefined, typeof body.error.reason === 'string' ? body.error.reason : undefined) : response.status === 403 ? translate('err.noPermissionDownload') : translate('err.downloadFailed', { status: response.status });
      const problem = new ApiError(message, response.status, code, undefined, typeof body?.error?.message === 'string' ? body.error.message : undefined);
      if (typeof body?.error?.reason === 'string') problem.reason = body.error.reason;
      problem.retryAfter = retryAfterOf(response, body);
      throw problem;
    }
    return { blob: await response.blob(), filename: downloadName(response.headers.get('Content-Disposition')) };
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) throw new Error(translate('err.downloadTimeout'));
    if (error instanceof TypeError) throw new Error(translate('err.unreachable'), { cause: error });
    throw error;
  }
}

export async function apiRequest<T>(path: string, options: RequestInit = {}, timeoutMs = 15_000): Promise<T> {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const response = await sendAuthorized(path, options, signal);
    const body = response.status === 204 ? undefined : await response.json().catch(() => null);
    if (!response.ok) {
      const code = typeof body?.error === 'object' && body?.error !== null ? body.error.code : undefined;
      const serverMsg = typeof body?.error === 'object' && body?.error !== null
        ? body.error.message
        : (typeof body?.error === 'string' ? body.error : body?.message);
      // The server's sentence in the page language when there is a translation (see localizeServerMessage).
      const detail = typeof serverMsg === 'string' && serverMsg.trim()
        ? localizeServerMessage(serverMsg, code, undefined, typeof body?.error?.reason === 'string' ? body.error.reason : undefined)
        : response.status === 403
          ? translate('err.noPermissionView')
          : response.status === 409
            ? translate('err.revisionConflict')
            : translate('err.requestFailed', { status: response.status });
      const sent = typeof body?.error === 'object' && body?.error !== null ? body.error.fields : undefined;
      const fields = sent && typeof sent === 'object' ? Object.fromEntries(Object.entries(sent).filter(([, problem]) => typeof problem === 'string')) as Record<string, string> : undefined;
      const problem = new ApiError(detail, response.status, code, fields, typeof serverMsg === 'string' ? serverMsg : undefined);
      if (typeof body?.error?.reason === 'string') problem.reason = body.error.reason;
      problem.retryAfter = retryAfterOf(response, body);
      throw problem;
    }
    if (body === null) throw new Error(translate('err.invalidResponse'));
    return body as T;
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (timeout.aborted) throw new Error(translate('err.timeout'));
    if (error instanceof TypeError) throw new Error(translate('err.unreachable'));
    throw error;
  }
}
