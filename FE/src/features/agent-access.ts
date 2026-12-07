import { apiDownload, apiRequest } from '../api/client.ts';
import { hx } from './helper-messages.ts';
import { API_BASE_URL } from '../auth/session.ts';

// Agent access (RF-09, UC-42 Get Architecture Context, UC-43 Generate Task Context Pack, UC-44 Manage Agent Access Tokens): project tokens a coding agent uses to ask ArchTime about the architecture, and
// the AGENTS.md generated from the confirmed diagram. The server keeps only a hash of each token.

export interface AgentToken {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  status: 'active' | 'expired' | 'revoked';
}

export const EXPIRY_CHOICES = [7, 30, 60, 90] as const;
export const DEFAULT_EXPIRY = 30;

export const STATUS_LABEL: Record<AgentToken['status'], { label: string; color: string }> = {
  active: { get label() { return hx('active'); }, color: 'green' },
  expired: { get label() { return hx('expired'); }, color: 'default' },
  revoked: { get label() { return hx('revoked'); }, color: 'red' },
};

/** How an agent asks about one file, with the token in an environment variable rather than on the command line. */
export function contextCommand(apiBase: string = API_BASE_URL, file = 'path/in/repo.ts'): string {
  return `curl -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "${apiBase.replace(/\/+$/, '')}/agent/context?file=${encodeURIComponent(file).replace(/%2F/gi, '/')}"`;
}

/** How an agent asks for the context pack of one task (UC-43): the components its commits touched and their rules. */
export function taskContextCommand(apiBase: string = API_BASE_URL, task = 'TASK-KEY'): string {
  return `curl -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "${apiBase.replace(/\/+$/, '')}/agent/task-context?task=${encodeURIComponent(task)}"`;
}

// ── The step-by-step guide shown with a new token: commands filled in with this workspace's own files and tasks ──

export type Shell = 'powershell' | 'bash';
export type GuideStepId = 'token' | 'file' | 'task' | 'agentsMd';
/** `file` is set on a "file" step: there is one such step per file asked about. */
export interface GuideStep { id: GuideStepId; command: string; file?: string }

/** Shown in place of the token when the page no longer has it (it is shown once). */
export const TOKEN_PLACEHOLDER = 'atk_...';

const queryValue = (value: string, keepSlashes: boolean) => {
  const encoded = encodeURIComponent(value.trim());
  return keepSlashes ? encoded.replace(/%2F/gi, '/') : encoded;
};

/**
 * The four commands a person runs to try a token by hand, for one shell: keep the token in ARCHTIME_AGENT_TOKEN (an
 * agent started from the same terminal reads it), ask about a file, ask about a task, save AGENTS.md. PowerShell calls
 * curl.exe, because "curl" there is Invoke-WebRequest, and re-indents the JSON so it can be read.
 */
export function commandGuide(input: { apiBase?: string; shell: Shell; token?: string | null; file?: string; files?: string[]; task?: string }): GuideStep[] {
  const api = (input.apiBase ?? API_BASE_URL).replace(/\/+$/, '');
  const token = input.token?.trim() || TOKEN_PLACEHOLDER;
  const chosen = [...new Set((input.files ?? [input.file ?? '']).map(f => f.trim()).filter(Boolean))];
  const files = chosen.length ? chosen : ['path/in/repo.ts'];
  const task = queryValue(input.task?.trim() || 'TASK-KEY', false);
  const ps = input.shell === 'powershell';
  const ask = (url: string) => (ps
    ? `curl.exe -s -H "Authorization: Bearer $env:ARCHTIME_AGENT_TOKEN" "${url}" | ConvertFrom-Json | ConvertTo-Json -Depth 8`
    : `curl -s -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "${url}"`);
  return [
    { id: 'token', command: ps ? `$env:ARCHTIME_AGENT_TOKEN = "${token}"` : `export ARCHTIME_AGENT_TOKEN="${token}"` },
    ...files.map(file => ({ id: 'file' as const, file, command: ask(`${api}/agent/context?file=${queryValue(file, true)}`) })),
    { id: 'task', command: ask(`${api}/agent/task-context?task=${task}`) },
    { id: 'agentsMd', command: ps
      ? `curl.exe -s -H "Authorization: Bearer $env:ARCHTIME_AGENT_TOKEN" "${api}/agent/agents-md" -o AGENTS.md`
      : `curl -s -H "Authorization: Bearer $ARCHTIME_AGENT_TOKEN" "${api}/agent/agents-md" -o AGENTS.md` },
  ];
}

/**
 * The steps as one block to paste into a terminal: each command under a "# …" comment (a comment in PowerShell and in
 * Bash alike). Steps without a comment are left out, so a workspace with no tasks gets no task command.
 */
export function guideScript(steps: GuideStep[], comments: { token?: string; file?: (file: string) => string; task?: string; agentsMd?: string }): string {
  const comment = (step: GuideStep) => (step.id === 'file' ? comments.file?.(step.file ?? '') : comments[step.id]);
  return steps.flatMap(step => {
    const text = comment(step);
    return text ? [`# ${text}\n${step.command}`] : [];
  }).join('\n\n');
}

export interface GuideComponent { id: string; name: string; pathPrefixes: string[] }
export interface FileSuggestion { file: string; componentId: string; componentName: string }

/** The component whose longest prefix holds the path, matching whole folders, as the server decides it. */
export function guideComponentOf(file: string, components: GuideComponent[]): GuideComponent | null {
  let best: { component: GuideComponent; length: number } | null = null;
  for (const component of components) {
    for (const prefix of component.pathPrefixes) {
      if (!prefix || (file !== prefix && !file.startsWith(`${prefix}/`))) continue;
      if (!best || prefix.length > best.length) best = { component, length: prefix.length };
    }
  }
  return best?.component ?? null;
}

/**
 * Files worth asking about: a few mined files of each component of the diagram, so every suggestion has an answer.
 * A component with paths but no mined file yet is offered its first path. Files no component covers are left out.
 */
export function suggestFiles(files: string[], components: GuideComponent[], perComponent = 3): FileSuggestion[] {
  const mapped = components.filter(c => c.pathPrefixes.length);
  const byComponent = new Map<string, string[]>();
  for (const file of [...new Set(files)].sort((a, b) => a.localeCompare(b))) {
    const owner = guideComponentOf(file, mapped);
    if (!owner) continue;
    const list = byComponent.get(owner.id) ?? [];
    if (list.length < perComponent) list.push(file);
    byComponent.set(owner.id, list);
  }
  return [...mapped].sort((a, b) => a.name.localeCompare(b.name)).flatMap(c => {
    const picked = byComponent.get(c.id) ?? [c.pathPrefixes[0]];
    return picked.map(file => ({ file, componentId: c.id, componentName: c.name }));
  });
}

export interface TaskSuggestion { key: string; summary: string; commits: number }

/** Imported tasks worth asking about: those with linked commits first (their pack names components), most commits first. */
export function suggestTasks(tasks: { key: string; summary: string; removed: boolean; commits: unknown[] }[], limit = 30): TaskSuggestion[] {
  return tasks
    .filter(t => !t.removed && t.key)
    .map(t => ({ key: t.key, summary: t.summary, commits: t.commits.length }))
    .sort((a, b) => b.commits - a.commits || a.key.localeCompare(b.key, undefined, { numeric: true }))
    .slice(0, limit);
}

/** Active tokens first, then newest first: what a maintainer looks for when revoking. */
export function sortTokens(tokens: AgentToken[]): AgentToken[] {
  const rank = { active: 0, expired: 1, revoked: 2 } as const;
  return [...tokens].sort((a, b) => rank[a.status] - rank[b.status] || Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

export async function listTokens(projectId: string, signal?: AbortSignal): Promise<AgentToken[]> {
  return (await apiRequest<{ data: { tokens: AgentToken[] } }>(`${base(projectId)}/agent-tokens`, { signal })).data.tokens;
}

export async function createToken(projectId: string, name: string, expiresInDays: number): Promise<{ token: string; record: AgentToken }> {
  return (await apiRequest<{ data: { token: string; record: AgentToken } }>(`${base(projectId)}/agent-tokens`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, expiresInDays }),
  })).data;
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
