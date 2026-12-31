import { ApiError, apiRequest } from '../api/client.ts';
import { API_BASE_URL } from '../auth/session.ts';
import type { SignInMethods } from '../auth/permissions.ts';
import { translate, translateOr } from '../i18n/index.ts';

// Linking GitHub to the signed-in account and unlinking it (RF-19, UC-35). Linking leaves the page for GitHub and comes
// back to /profile#github_confirm=<code>, which this session then confirms (so only the account that asked is linked), or
// to /profile#github_error=<reason>. An older server links by itself and comes back to /profile#github=linked.

const PROBLEMS: Record<string, string> = {
  in_use: 'That GitHub account is already linked to another ArchTime account.',
  other_account: 'Your account is already linked to another GitHub account. Unlink it first.',
  cancelled: 'Linking GitHub was cancelled.',
  expired: 'The link request expired. Try again.',
  unavailable: 'GitHub sign-in is not configured or is temporarily unavailable.',
  network: 'GitHub did not answer. Try again in a moment.',
  busy: 'Too many GitHub requests came from this network. Wait a few minutes, then try again.',
  no_email: 'Your GitHub account has no verified email. Verify one on GitHub first.',
  failed: 'GitHub could not be linked. Check that your GitHub account has a verified email and try again.',
};

const problemText = (reason: string) => { const known = Object.hasOwn(PROBLEMS, reason) ? reason : 'failed'; return translateOr(`profile.github.${known}`, PROBLEMS[known]); };

/** The code to confirm the link with, when GitHub sent the person back with one. */
export const githubLinkCode = (hash: string): string | null => new URLSearchParams(hash.replace(/^#/, '')).get('github_confirm') || null;

/** Links the GitHub account the code stands for to the signed-in account. Never tried twice: the code works once. */
export async function confirmGitHubLink(code: string): Promise<{ ok: boolean; text: string; methods: SignInMethods | null }> {
  try {
    const res = await apiRequest<{ data?: { signInMethods?: SignInMethods } }>('/auth/github/link/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
    return { ok: true, text: translate('profile.github.linked'), methods: res.data?.signInMethods ?? null };
  } catch (cause) {
    const reason = cause instanceof ApiError ? cause.reason ?? (cause.code === 'TOKEN_INVALID' ? 'expired' : 'failed') : 'network';
    return { ok: false, text: problemText(reason), methods: null };
  }
}

/** What the return from GitHub says, read from the address hash; null when the page was not opened by it. */
export function githubLinkResult(hash: string): { ok: boolean; text: string } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (params.get('github') === 'linked') return { ok: true, text: translate('profile.github.linked') };
  const problem = params.get('github_error');
  if (problem !== null) return { ok: false, text: problemText(problem) };
  return null;
}

/** Leaves for GitHub with a one-time ticket for this account (a page change cannot carry the session token). */
export async function startGitHubLink(go: (url: string) => void = url => window.location.assign(url)): Promise<void> {
  const res = await apiRequest<{ data: { ticket: string } }>('/auth/github/link', { method: 'POST' });
  go(`${API_BASE_URL}/auth/github?link=${encodeURIComponent(res.data.ticket)}`);
}

export async function unlinkGitHub(): Promise<SignInMethods | null> {
  const res = await apiRequest<{ data?: { signInMethods?: SignInMethods } }>('/auth/github/link', { method: 'DELETE' });
  return res.data?.signInMethods ?? null;
}
