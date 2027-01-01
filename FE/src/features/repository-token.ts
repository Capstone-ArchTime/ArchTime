import { apiRequest } from '../api/client.ts';

// The Git token of a private personal workspace. Only its owner is told of it, and can give it again when it expired or can
// no longer be read. A token is sent once: no answer holds it, and nothing here keeps it.
// Server: BE/src/application/use-cases/projects/RepositoryTokenUseCase.ts.

export interface RepositoryToken { state: 'ok' | 'unreadable' | 'missing'; canReplace: boolean }
export const REPOSITORY_TOKEN_MAX = 500;

/** As the workspace's own page gets it; null for who is not told, and from an older server. */
export function parseRepositoryToken(raw: unknown): RepositoryToken | null {
  const t = raw as Partial<RepositoryToken> | null | undefined;
  return t && typeof t === 'object' && (t.state === 'ok' || t.state === 'unreadable' || t.state === 'missing') ? { state: t.state, canReplace: t.canReplace === true } : null;
}

/** The form the server takes: 8 to 500 characters, no spaces or letters beyond ASCII. */
export const isTokenForm = (value: string): boolean => /^[\x21-\x7e]{8,500}$/.test(value.trim());

/** The server tries the token on the repository before it saves it, which can take a while. */
export async function replaceRepositoryToken(projectId: string, token: string): Promise<void> {
  await apiRequest(`/projects/${encodeURIComponent(projectId)}/repository-token`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token.trim() }),
  }, 60_000);
}
