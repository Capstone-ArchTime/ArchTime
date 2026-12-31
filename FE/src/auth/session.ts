import { isAuthUser } from './permissions.ts';
import { translate } from '../i18n/index.ts';

/** Where the API answers: a full address, or a path ("/api") when this site serves the API itself. No setting: the local server. */
export const apiBaseUrl = (setting: string | undefined): string => setting?.trim().replace(/\/+$/, '') || 'http://localhost:4000/api';
export const API_BASE_URL = apiBaseUrl(import.meta.env?.VITE_API_URL);
export type Tokens = { accessToken: string; refreshToken: string };
export class InvalidSessionError extends Error {}

export function tokenStorage(): Storage {
  return sessionStorage.getItem('refreshToken') ? sessionStorage : localStorage;
}
export function readTokens(): Tokens {
  const storage = tokenStorage();
  return { accessToken: storage.getItem('accessToken') ?? '', refreshToken: storage.getItem('refreshToken') ?? '' };
}
export function saveTokens(tokens: Tokens, rememberMe = false) {
  clearTokens();
  const storage = rememberMe ? localStorage : sessionStorage;
  try {
    storage.setItem('refreshToken', tokens.refreshToken);
    storage.setItem('accessToken', tokens.accessToken);
  } catch (error) { clearTokens(); throw error; }
}
export function clearTokens() {
  try {
    localStorage.removeItem('accessToken'); localStorage.removeItem('refreshToken');
  } finally {
    sessionStorage.removeItem('accessToken'); sessionStorage.removeItem('refreshToken');
  }
}

const NOTICE_KEY = 'archtime:signin-notice';
/** A line for the sign-in page to show once, for example why the person was signed out. Kept in the tab, not in the router state, so no redirect can drop it. */
export function setSignInNotice(text: string) { try { sessionStorage.setItem(NOTICE_KEY, text); } catch { /* storage blocked: the notice is only a courtesy */ } }
export function peekSignInNotice(): string | null { try { return sessionStorage.getItem(NOTICE_KEY); } catch { return null; } }
export function clearSignInNotice() { try { sessionStorage.removeItem(NOTICE_KEY); } catch { /* idem */ } }

// Always resolve identity and permissions on the server, never from browser-stored roles.
export async function verifySession(tokens: Tokens, signal: AbortSignal) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  let accessToken = tokens.accessToken;
  let response = await fetch(`${API_BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` }, signal });
  if (response.status === 401 && tokens.refreshToken) {
    const refresh = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: tokens.refreshToken }), signal,
    });
    if ([400, 401, 403, 404].includes(refresh.status)) throw new InvalidSessionError(translate('err.sessionExpired'));
    if (!refresh.ok) throw new Error(translate('err.sessionRenew'));
    const refreshBody = await refresh.json();
    // BE wraps response in { success, data: { accessToken } }
    const newToken = refreshBody.data?.accessToken ?? refreshBody.accessToken;
    if (typeof newToken !== 'string' || !newToken) throw new Error(translate('err.sessionInvalid'));
    accessToken = newToken;
    response = await fetch(`${API_BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` }, signal });
  }
  if ([401, 403, 404].includes(response.status)) throw new InvalidSessionError(translate('err.sessionRevokedAccess'));
  if (!response.ok) throw new Error(translate('err.sessionVerify'));
  const body = await response.json();
  // BE wraps response in { success, data: { user } }
  const user = body.data?.user ?? body.user;
  if (!isAuthUser(user)) throw new InvalidSessionError(translate('err.unsupportedRole'));
  return { user, accessToken };
}
