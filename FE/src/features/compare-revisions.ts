// Picking the two revisions on Compare: Before (base) is always older than After (target), and After starts at the
// newest mined commit.

export interface Revision { id: string; date: string }

/** Newest first by commit date; revisions with the same date keep the server's order. */
export function newestFirst<T extends Revision>(revisions: T[]): T[] {
  return revisions.map((r, i) => ({ r, i, t: Date.parse(r.date) || 0 }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .map(x => x.r);
}

/** Whether `id` comes after `than` in a newest-first list. Unknown ids are never newer. */
export function isNewer(ordered: Revision[], id: string, than: string): boolean {
  const a = ordered.findIndex(r => r.id === id), b = ordered.findIndex(r => r.id === than);
  return a >= 0 && b >= 0 && a < b;
}

/** The pair a workspace opens with: the oldest as Before and the newest as After; one revision fills both. */
export function defaultPair(ordered: Revision[]): { baseId: string; targetId: string } {
  if (!ordered.length) return { baseId: '', targetId: '' };
  return { baseId: ordered[ordered.length - 1].id, targetId: ordered[0].id };
}

/** After a new Before: the chosen After stays if it is still newer, otherwise the newest takes its place. */
export function targetAfter(ordered: Revision[], baseId: string, targetId: string): string {
  return isNewer(ordered, targetId, baseId) ? targetId : (ordered[0]?.id ?? '');
}

// Comparing releases (council feedback CF-07, design 09 §5): a release is a mined commit that carries a Git tag. When at
// least two releases were mined, Compare opens on the two newest ones; otherwise it falls back to commits.

export interface TaggedRevision extends Revision { tags?: string[] }
export type CompareMode = 'release' | 'commit';

export const isRelease = (r: TaggedRevision) => Array.isArray(r.tags) && r.tags.some(t => typeof t === 'string' && t.trim() !== '');

/** The tag shown for a release (the first one, as Git lists them); null for a plain commit. */
export const releaseTag = (r: TaggedRevision): string | null => (isRelease(r) ? r.tags!.find(t => t.trim() !== '')!.trim() : null);

/** Release mode needs two mined releases; otherwise there is nothing to compare by release. */
export function compareModeFor(ordered: TaggedRevision[]): CompareMode {
  return ordered.filter(isRelease).length >= 2 ? 'release' : 'commit';
}

/** The revisions a mode offers, newest first. */
export function revisionsFor<T extends TaggedRevision>(ordered: T[], mode: CompareMode): T[] {
  return mode === 'release' ? ordered.filter(isRelease) : ordered;
}

/** The pair a mode opens with: the two newest releases (Before = the one before the newest), or the commit default. */
export function defaultPairFor(ordered: TaggedRevision[], mode: CompareMode): { baseId: string; targetId: string } {
  const list = revisionsFor(ordered, mode);
  if (mode === 'release' && list.length >= 2) return { baseId: list[1].id, targetId: list[0].id };
  return defaultPair(list);
}

export interface AskedPair { baseId: string; targetId: string; mode: CompareMode; /** Why the pair is not simply the one in the address. */ note?: 'same' | 'missing' | 'first' | 'turned' }
/**
 * The pair an address asks for, or null when it asks for none and the page may choose. A pair that cannot be had is said
 * (`note`) and left open: another one is never put in its place. With only the later one named, the earlier is the commit
 * it was mined against, else the one before it.
 */
export function askedRevisions(ordered: (TaggedRevision & { fullHash?: string; baseHash?: string })[], base: string | null, target: string | null): AskedPair | null {
  if (!base && !target) return null;
  const at = (id: string | null) => (id ? ordered.findIndex(r => r.id === id) : -1), x = at(base), y = at(target);
  const open = (note: AskedPair['note'], b = -1, t = -1): AskedPair => ({ baseId: ordered[b]?.id ?? '', targetId: ordered[t]?.id ?? '', mode: 'commit', note });
  if ((base && x < 0) || (target && y < 0)) return open('missing', x, y);
  if (base && base === target) return open('same', -1, y);
  let from = x, to = y;
  if (!base) { const mined = ordered[y].baseHash; from = mined ? ordered.findIndex((r, i) => i > y && r.fullHash === mined) : -1; if (from < 0) from = y + 1 < ordered.length ? y + 1 : -1; if (from < 0) return open('first', -1, y); }
  if (!target) { if (x > 0) to = 0; else if (ordered.length > 1) { from = 1; to = 0; } else return open('first', -1, x); }
  const turned = from < to, [older, newer] = turned ? [to, from] : [from, to], pair = [ordered[older], ordered[newer]];
  // Releases stay the way of choosing when both are releases; any other pair needs the list of all commits.
  return { baseId: pair[0].id, targetId: pair[1].id, mode: compareModeFor(ordered) === 'release' && pair.every(isRelease) ? 'release' : 'commit', ...(turned && { note: 'turned' as const }) };
}
