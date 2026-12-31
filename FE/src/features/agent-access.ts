import { apiDownload, apiRequest } from '../api/client.ts';
import { hx } from './helper-messages.ts';
import { API_BASE_URL } from '../auth/session.ts';

// Agent access (RF-09, UC-42 Get Architecture Context, UC-43 Generate Task Context Pack, UC-44 Manage Agent Access Tokens): project tokens a coding agent uses to ask ArchTime about the architecture, and
// the AGENTS.md generated from the confirmed diagram. The server checks requests against a hash of each token and keeps
// an encrypted copy, so project managers can see a working token again.

export interface AgentToken {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  status: 'active' | 'expired' | 'revoked';
  /** Whether it can be shown again: tokens made before ArchTime kept a copy cannot. */
  revealable?: boolean;
  /** Who made it. Members see and manage only their own; older servers leave these out. */
  ownerId?: string | null;
  /** Only its owner can see a personal token again; any project manager can see a workspace token again. */
  personal?: boolean;
  ownerName?: string | null;
  mine?: boolean;
  /** Why an active token is refused all the same: its creator left the workspace, say. */
  blockedReason?: string | null;
}

export const EXPIRY_CHOICES = [7, 30, 60, 90] as const;
export const DEFAULT_EXPIRY = 30;

export const STATUS_LABEL: Record<AgentToken['status'], { label: string; color: string }> = {
  active: { get label() { return hx('active'); }, color: 'green' },
  expired: { get label() { return hx('expired'); }, color: 'default' },
  revoked: { get label() { return hx('revoked'); }, color: 'red' },
};

// ── Connecting an agent: ArchTime is an MCP server, so the agent is set up once and then calls the tools itself ──

/** Stands in for the token in the setup until a token is picked. */
export const TOKEN_PLACEHOLDER = 'atk_...';

/** The name the server is added under; agents prefix its tools with it (mcp__archtime__get_file_context). */
export const MCP_SERVER_NAME = 'archtime';

/** Agents with a ready-made setup; "other" is any agent that speaks MCP over HTTP. */
export const AGENT_CLIENTS = ['claude-code', 'cursor', 'vscode', 'other'] as const;
export type AgentClient = typeof AGENT_CLIENTS[number];

/** Where the MCP server of this ArchTime answers; absolute even when the API base is only a path. */
export function mcpUrl(apiBase: string = API_BASE_URL, origin: string = typeof window === 'undefined' ? 'http://localhost' : window.location.origin): string {
  return `${new URL(apiBase, origin).href.replace(/\/+$/, '')}/agent/mcp`;
}

export interface McpSetup {
  /** One command that adds the server (Claude Code). */
  command?: string;
  /** A link that opens the agent and offers to add the server, token included. Only with a real token. */
  installLink?: string;
  /** A configuration to paste by hand, and the file it goes in. */
  config?: { file: string; json: string };
}

/** How to add this ArchTime to one agent. Without a token the placeholder stands in, and there is no install link. */
export function mcpSetup(client: AgentClient, input: { url: string; token?: string | null }): McpSetup {
  const token = input.token?.trim() || '';
  const authorization = `Bearer ${token || TOKEN_PLACEHOLDER}`;
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const server = { url: input.url, headers: { Authorization: authorization } };
  switch (client) {
    case 'claude-code':
      return { command: `claude mcp add --transport http ${MCP_SERVER_NAME} "${input.url}" --header "Authorization: ${authorization}"` };
    case 'cursor':
      return {
        ...(token ? { installLink: `cursor://anysphere.cursor-deeplink/mcp/install?name=${MCP_SERVER_NAME}&config=${encodeURIComponent(btoa(JSON.stringify(server)))}` } : {}),
        config: { file: '~/.cursor/mcp.json', json: json({ mcpServers: { [MCP_SERVER_NAME]: server } }) },
      };
    case 'vscode':
      return {
        ...(token ? { installLink: `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: MCP_SERVER_NAME, type: 'http', ...server }))}` } : {}),
        // VS Code asks each person for the token when it starts the server, so this file can be committed.
        config: {
          file: '.vscode/mcp.json',
          json: json({
            inputs: [{ type: 'promptString', id: 'archtime-token', description: 'ArchTime project token (atk_...)', password: true }],
            servers: { [MCP_SERVER_NAME]: { type: 'http', url: input.url, headers: { Authorization: 'Bearer ${input:archtime-token}' } } },
          }),
        },
      };
    default:
      return { config: { file: 'mcp.json', json: json({ mcpServers: { [MCP_SERVER_NAME]: { type: 'http', ...server } } }) } };
  }
}

/** Active tokens first, then newest first: what a project manager looks for when revoking. */
export function sortTokens(tokens: AgentToken[]): AgentToken[] {
  const rank = { active: 0, expired: 1, revoked: 2 } as const;
  return [...tokens].sort((a, b) => rank[a.status] - rank[b.status] || Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** Whether this account may see the token again: somebody else's personal token stays theirs. */
export const mayReveal = (t: Pick<AgentToken, 'personal' | 'mine'>) => !(t.personal && t.mine === false);

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

export async function listTokens(projectId: string, signal?: AbortSignal): Promise<AgentToken[]> {
  return (await apiRequest<{ data: { tokens: AgentToken[] } }>(`${base(projectId)}/agent-tokens`, { signal })).data.tokens;
}

export async function createToken(projectId: string, name: string, expiresInDays: number, personal = false): Promise<{ token: string; record: AgentToken }> {
  return (await apiRequest<{ data: { token: string; record: AgentToken } }>(`${base(projectId)}/agent-tokens`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, expiresInDays, ...(personal ? { personal } : {}) }),
  })).data;
}

/** A working token again, to connect another agent with it. The server writes each look to the audit log. */
export async function revealToken(projectId: string, tokenId: string): Promise<{ token: string; record: AgentToken }> {
  return (await apiRequest<{ data: { token: string; record: AgentToken } }>(`${base(projectId)}/agent-tokens/${encodeURIComponent(tokenId)}/reveal`, { method: 'POST' })).data;
}

export async function revokeToken(projectId: string, tokenId: string): Promise<AgentToken> {
  return (await apiRequest<{ data: { token: AgentToken } }>(`${base(projectId)}/agent-tokens/${encodeURIComponent(tokenId)}`, { method: 'DELETE' })).data.token;
}

/** Removes a revoked or expired token from the list (an active one is refused with 409: revoke it first). */
export async function deleteToken(projectId: string, tokenId: string): Promise<void> {
  await apiRequest(`${base(projectId)}/agent-tokens/${encodeURIComponent(tokenId)}/record`, { method: 'DELETE' });
}

/** Removes every revoked or expired token of the workspace; how many went. Active tokens stay. */
export async function deleteInactiveTokens(projectId: string): Promise<number> {
  return (await apiRequest<{ data: { deleted: number } }>(`${base(projectId)}/agent-tokens?status=inactive`, { method: 'DELETE' })).data.deleted;
}

/** Tokens that no longer work, which can be deleted from the list. */
export const isInactive = (token: Pick<AgentToken, 'status'>) => token.status !== 'active';

export async function downloadAgentsMd(projectId: string): Promise<{ blob: Blob; filename: string }> {
  const { blob, filename } = await apiDownload(`${base(projectId)}/agents-md`);
  return { blob, filename: filename ?? 'AGENTS.md' };
}
