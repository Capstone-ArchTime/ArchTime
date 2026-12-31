import { API_BASE_URL } from '../auth/session.ts';
import { defineMessages, message, type Messages } from '../i18n/define.ts';

// Signing in with GitHub: leaving for it, coming back, and what to do when it did not work. The password form is always
// there: every failure below ends on it, so nobody is left on a page with nothing to do.

const KEY = 'github-login';
export interface KeptSignIn { rememberMe: boolean; from?: string; /** Proves to the server that this tab started the sign-in, without a cookie of another site. */ secret?: string }

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** A secret for this tab and its fingerprint for the server; null where the browser has no Web Crypto (plain HTTP): the cookie is used then. */
async function handoff(): Promise<{ secret: string; fingerprint: string } | null> {
  if (!globalThis.crypto?.subtle) return null;
  const secret = base64url(crypto.getRandomValues(new Uint8Array(32)));
  return { secret, fingerprint: base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret)))) };
}

/** Leaves for GitHub. Throws when the browser refuses its storage: the way back could not be finished. */
export async function startGitHubSignIn(kept: { rememberMe: boolean; from?: string }, go: (url: string) => void = url => window.location.assign(url)): Promise<void> {
  const proof = await handoff();
  sessionStorage.setItem(KEY, JSON.stringify({ rememberMe: kept.rememberMe, ...(kept.from ? { from: kept.from } : {}), ...(proof ? { secret: proof.secret } : {}) }));
  go(`${API_BASE_URL}/auth/github${proof ? `?handoff=${proof.fingerprint}` : ''}`);
}

/** What was kept for the way back, once: the secret is gone from the browser whether the sign-in works or not. */
export function takeKeptSignIn(): KeptSignIn {
  let raw: string | null = null;
  try { raw = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); } catch { /* storage blocked: nothing was kept */ }
  try {
    const p = JSON.parse(raw ?? '{}');
    return { rememberMe: p?.rememberMe === true, ...(typeof p?.from === 'string' ? { from: p.from } : {}), ...(typeof p?.secret === 'string' ? { secret: p.secret } : {}) };
  } catch { return { rememberMe: false }; }
}

export interface SignInOptions { github: boolean; email: boolean }
/** What the server offers; null when it does not say (an older server, or no answer), and then nothing is switched off. */
export async function getSignInOptions(signal?: AbortSignal): Promise<SignInOptions | null> {
  try {
    const limit = AbortSignal.timeout(8_000);
    const response = await fetch(`${API_BASE_URL}/auth/options`, { signal: signal ? AbortSignal.any([signal, limit]) : limit });
    if (!response.ok) return null;
    const body = await response.json(), d = body?.data ?? body;
    return typeof d?.github === 'boolean' && typeof d?.email === 'boolean' ? { github: d.github, email: d.email } : null;
  } catch { return null; }
}

const FAILURES = ['cancelled', 'invalid_state', 'unavailable', 'email_exists', 'no_email', 'network', 'cookie', 'busy', 'failed'] as const;
export type GitHubFailure = typeof FAILURES[number];
export const githubFailure = (raw: string | null | undefined): GitHubFailure => (FAILURES as readonly string[]).includes(raw ?? '') ? raw as GitHubFailure : 'failed';
/** Trying the same thing again can help: not when an account, an address or the server has to change first. */
export const canRetryGitHub = (f: GitHubFailure): boolean => !['unavailable', 'email_exists', 'no_email'].includes(f);

const MSG = defineMessages({
  cancelled: 'GitHub sign-in was cancelled.',
  invalid_state: 'This sign-in request expired or belongs to another browser.',
  unavailable: 'GitHub sign-in is not configured or is temporarily unavailable.',
  email_exists: 'An account already uses your GitHub email. Sign in with your email and password.',
  no_email: 'Your GitHub account has no verified email. Verify one on GitHub, or sign in with your email and password.',
  network: 'GitHub did not answer the server. Try again in a moment, or sign in with your email and password.',
  cookie: 'The browser did not send what ties this sign-in to it. It may block cookies or storage for this site.',
  busy: 'Too many GitHub sign-ins came from this network. Wait a few minutes, or use your email and password.',
  failed: 'Unable to sign in with GitHub.',
  linkNext: 'After signing in, open Profile and choose “Link GitHub”. From then on both ways open the same account.',
  cookieNext: 'Allow cookies for this site, or sign in with your email and password: that needs no cookie.',
  noPassword: 'No password yet? “Forgot password” sends a code to your email and lets you set one.',
}, {
  cancelled: 'Đăng nhập bằng GitHub đã bị huỷ.',
  invalid_state: 'Yêu cầu đăng nhập này đã hết hạn hoặc thuộc về trình duyệt khác.',
  unavailable: 'Đăng nhập bằng GitHub chưa được cấu hình hoặc tạm thời không dùng được.',
  email_exists: 'Đã có tài khoản dùng email GitHub của bạn. Hãy đăng nhập bằng email và mật khẩu.',
  no_email: 'Tài khoản GitHub của bạn chưa có email đã xác minh. Hãy xác minh trên GitHub, hoặc đăng nhập bằng email và mật khẩu.',
  network: 'GitHub không trả lời máy chủ. Hãy thử lại sau ít phút, hoặc đăng nhập bằng email và mật khẩu.',
  cookie: 'Trình duyệt không gửi thông tin gắn lần đăng nhập này với nó. Có thể trình duyệt đang chặn cookie hoặc bộ nhớ của trang này.',
  busy: 'Có quá nhiều lượt đăng nhập GitHub từ mạng này. Đợi vài phút, hoặc dùng email và mật khẩu.',
  failed: 'Không đăng nhập được bằng GitHub.',
  linkNext: 'Sau khi đăng nhập, mở Hồ sơ và chọn “Liên kết GitHub”. Từ đó cả hai cách đều vào cùng một tài khoản.',
  cookieNext: 'Hãy cho phép cookie ở trang này, hoặc đăng nhập bằng email và mật khẩu: cách đó không cần cookie.',
  noPassword: 'Chưa có mật khẩu? “Quên mật khẩu” gửi mã tới email của bạn để đặt mật khẩu.',
}) satisfies Messages<Record<string, string>>;

/** What happened, then what the person can do about it (nothing to add for a plain cancel). */
export function githubFailureText(f: GitHubFailure): { text: string; next: string | null } {
  return { text: message(MSG, f), next: f === 'email_exists' ? message(MSG, 'linkNext') : f === 'cookie' ? message(MSG, 'cookieNext') : f === 'unavailable' || f === 'network' || f === 'busy' || f === 'failed' ? message(MSG, 'noPassword') : null };
}
