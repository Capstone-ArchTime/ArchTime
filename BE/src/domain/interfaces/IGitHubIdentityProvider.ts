/** The GitHub account a person signed in with. */
export type GitHubIdentity = { id: string; name: string; email: string };

/** Why GitHub gave no identity, where the person can do something about it. */
export class GitHubIdentityError extends Error {
  constructor(readonly problem: 'no_email' | 'network' | 'failed', message: string) { super(message); }
}

/** Turns the code GitHub returns after sign-in into the account's identity. */
export interface IGitHubIdentityProvider {
  identify(code: string, verifier: string): Promise<GitHubIdentity>;
}
