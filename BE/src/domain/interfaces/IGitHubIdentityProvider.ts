/** The GitHub account a person signed in with. */
export type GitHubIdentity = { id: string; name: string; email: string };

/** Turns the code GitHub returns after sign-in into the account's identity. */
export interface IGitHubIdentityProvider {
  identify(code: string, verifier: string): Promise<GitHubIdentity>;
}
