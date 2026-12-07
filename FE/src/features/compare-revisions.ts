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
