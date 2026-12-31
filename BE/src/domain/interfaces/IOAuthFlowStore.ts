/** What waits between two steps of the GitHub flow: the redirect to GitHub, the hand-over to the page, the start of a link and its confirmation. */
export type OAuthFlowKind = 'state' | 'handoff' | 'link' | 'link-confirm';

/**
 * One-time records of the GitHub sign-in and link flows. Every server instance sees the same records and a restart keeps
 * them. The token returned by `put` is the only thing that opens a record; the store keeps no readable copy of it.
 */
export interface IOAuthFlowStore {
  /** Keeps `data` for `ttlMs`. `proof` is what the taker must show besides the token. Null when too many are waiting. */
  put<T extends object>(kind: OAuthFlowKind, data: T, options: { ttlMs: number; proof?: string }): Promise<string | null>;
  /**
   * Hands the record over and removes it in one atomic step, so of several takers at once exactly one gets it. Null when
   * it is unknown, used, expired, or the proof is another one; a wrong proof does not use the record up.
   */
  take<T extends object>(kind: OAuthFlowKind, token: string, proof?: string): Promise<T | null>;
}
