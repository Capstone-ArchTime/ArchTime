import { GitHubIdentityError, type GitHubIdentity, type IGitHubIdentityProvider } from '../../domain/interfaces/IGitHubIdentityProvider.js';

export type { GitHubIdentity };

/** Where GitHub is; other addresses are for GitHub Enterprise and for tests with a stand-in on this machine. */
export interface GitHubAddresses { web: string; api: string }
export const GITHUB: GitHubAddresses = { web: 'https://github.com', api: 'https://api.github.com' };

export class GitHubIdentityService implements IGitHubIdentityProvider {
  constructor(private readonly clientId: string, private readonly clientSecret: string,
    private readonly callbackUrl: string, private readonly request: typeof fetch = fetch, private readonly at: GitHubAddresses = GITHUB) {}

  /** Never says more than which call failed: a code, a token or an answer of GitHub does not belong in an error. */
  private async ask<T>(what: string, url: string, init: RequestInit): Promise<{ ok: boolean; body: T }> {
    let response: Response;
    try { response = await this.request(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(15_000) }); }
    catch { throw new GitHubIdentityError('network', `GitHub could not be reached (${what})`); }
    if (response.status >= 500 || response.status === 429) throw new GitHubIdentityError('network', `GitHub answered ${response.status} (${what})`);
    try { return { ok: response.ok, body: await response.json() as T }; }
    catch { throw new GitHubIdentityError('network', `GitHub gave no readable answer (${what})`); }
  }

  async identify(code: string, verifier: string): Promise<GitHubIdentity> {
    const token = await this.ask<{ access_token?: string }>('sign-in', `${this.at.web}/login/oauth/access_token`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: this.clientId, client_secret: this.clientSecret,
        redirect_uri: this.callbackUrl, code, code_verifier: verifier }),
    });
    if (!token.ok || !token.body.access_token) throw new GitHubIdentityError('failed', 'GitHub token exchange failed');
    const headers = { Authorization: `Bearer ${token.body.access_token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'ArchTime' };
    const [profile, emails] = await Promise.all([
      this.ask<{ id: number; name?: string; login: string }>('profile', `${this.at.api}/user`, { headers }),
      this.ask<{ email: string; verified: boolean; primary: boolean }[]>('email', `${this.at.api}/user/emails`, { headers }),
    ]);
    if (!profile.ok || !emails.ok || !profile.body.id || !Array.isArray(emails.body)) throw new GitHubIdentityError('failed', 'GitHub identity lookup failed');
    const email = emails.body.find(item => item.verified && item.primary) ?? emails.body.find(item => item.verified);
    if (!email) throw new GitHubIdentityError('no_email', 'GitHub verified email required');
    return { id: String(profile.body.id), name: profile.body.name || profile.body.login, email: email.email.trim().toLowerCase() };
  }
}
