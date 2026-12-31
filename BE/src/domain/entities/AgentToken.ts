/**
 * A project token a coding agent uses to read the architecture context of one project (RF-09, UC-42–44, BR-30).
 * A request is checked against the SHA-256 hash of the token. ArchTime also keeps the token encrypted (AES-256-GCM),
 * so the workspace's project managers can see it again while it works; every look is audited. It expires at most 90 days
 * after creation and can be revoked at any time.
 */
export interface IAgentToken {
  id: string;
  projectId: string;
  name: string;
  tokenHash: string;
  /** The first characters of the token, so people can tell tokens apart without seeing them. */
  prefix: string;
  /** The token works only while this person has access to the project. */
  createdBy: string;
  /** A person's own token: only they see its value again. Otherwise it belongs to the workspace's project managers. */
  personal?: boolean;
  /** The only tasks it may ask about, by key; such a token reads nothing else. Empty or absent: the whole architecture context. */
  taskKeys?: string[];
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revokedBy: string | null;
  lastUsedAt: Date | null;
  /** Whether an encrypted copy is kept, so it can be shown again. Tokens made before that was possible have none. */
  revealable: boolean;
}

/** What a new token is saved with; the repository decides whether a copy can be shown again. */
export type NewAgentToken = Omit<IAgentToken, "id" | "revealable">;

/** What is ever shown about a token: never its hash. */
export type AgentTokenView = Omit<IAgentToken, "tokenHash"> & { status: "active" | "expired" | "revoked" };

export function viewOf(token: IAgentToken, now: Date): AgentTokenView {
  const { tokenHash: _hash, ...rest } = token;
  const status = token.revokedAt ? "revoked" : token.expiresAt <= now ? "expired" : "active";
  return { ...rest, personal: !!token.personal, taskKeys: token.taskKeys ?? [], status };
}

/** A token in the list of tokens: whose it is, and whether it still opens anything. */
export interface AgentTokenRow extends AgentTokenView {
  ownerId: string;
  ownerName: string | null;
  mine: boolean;
  /** An active token that is refused all the same: its creator left the workspace or lost their account. */
  blockedReason: "creator-lost-access" | null;
}
