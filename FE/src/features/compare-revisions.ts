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
