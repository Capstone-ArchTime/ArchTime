// The page a person was on, for each document of each workspace, kept in this browser only.

type Place = { page: number; at: number };
const KEY = 'archtime.reader.pages.v1';
const MOST = 200;

const idOf = (userId: string, projectId: string, fileId: string) => [userId, projectId, fileId].map(encodeURIComponent).join('|');

function read(): Record<string, Place> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, Place> : {};
  } catch { return {}; }
}

export function rememberedPage(userId: string, projectId: string, fileId: string): number {
  const all = read(), id = idOf(userId, projectId, fileId);
  const page = Object.hasOwn(all, id) ? all[id]?.page : undefined;
  return Number.isInteger(page) && page! > 0 ? page! : 1;
}

export function rememberPage(userId: string, projectId: string, fileId: string, page: number, now = Date.now()): void {
  try {
    const all = { ...read(), [idOf(userId, projectId, fileId)]: { page, at: now } };
    const kept = Object.entries(all).sort(([, a], [, b]) => (b?.at ?? 0) - (a?.at ?? 0)).slice(0, MOST);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch { /* A browser that keeps nothing still reads. */ }
}
