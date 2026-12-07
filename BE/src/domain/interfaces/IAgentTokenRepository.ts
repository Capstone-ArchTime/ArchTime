import type { IAgentToken } from "../entities/AgentToken.js";

export interface IAgentTokenRepository {
  create(token: Omit<IAgentToken, "id">): Promise<IAgentToken>;
  listByProject(projectId: string): Promise<IAgentToken[]>;
  findByHash(tokenHash: string): Promise<IAgentToken | null>;
  /** Revokes a token of the project that is not revoked yet; null when there is no such token. */
  revoke(projectId: string, tokenId: string, by: string, at: Date): Promise<IAgentToken | null>;
  /** Deletes a token of the project that no longer works (revoked or expired); null when there is no such token. */
  remove(projectId: string, tokenId: string, now: Date): Promise<IAgentToken | null>;
  /** Deletes every revoked or expired token of the project; how many went. */
  removeInactive(projectId: string, now: Date): Promise<number>;
  touch(tokenId: string, at: Date): Promise<void>;
  countActive(projectId: string, now: Date): Promise<number>;
}
