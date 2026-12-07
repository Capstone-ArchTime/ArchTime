import type { IAgentToken, NewAgentToken } from "../entities/AgentToken.js";

export interface IAgentTokenRepository {
  /** `plain` is the token itself, kept encrypted so it can be shown again; left out, only the hash is kept. */
  create(token: NewAgentToken, plain?: string): Promise<IAgentToken>;
  listByProject(projectId: string): Promise<IAgentToken[]>;
  findByHash(tokenHash: string): Promise<IAgentToken | null>;
  /**
   * A token of the project with its decrypted value; null when there is no such token. `secret` is null when no copy
   * is kept or it cannot be decrypted (the encryption key changed).
   */
  secretOf(projectId: string, tokenId: string): Promise<{ token: IAgentToken; secret: string | null } | null>;
  /** Revokes a token of the project that is not revoked yet; null when there is no such token. */
  revoke(projectId: string, tokenId: string, by: string, at: Date): Promise<IAgentToken | null>;
  /** Deletes a token of the project that no longer works (revoked or expired); null when there is no such token. */
  remove(projectId: string, tokenId: string, now: Date): Promise<IAgentToken | null>;
  /** Deletes every revoked or expired token of the project; how many went. */
  removeInactive(projectId: string, now: Date): Promise<number>;
  touch(tokenId: string, at: Date): Promise<void>;
  countActive(projectId: string, now: Date): Promise<number>;
}
