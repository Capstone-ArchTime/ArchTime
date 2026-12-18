// Two counts of dependencies, kept apart (ARCH-02 / BIZ-03, decision Q-29):
// - resolved: file-to-file imports inside the repository, as the Architecture page reads them (packages, unresolved
//   imports, test files and self imports left out). Mining keeps them on snapshots and evidence records it makes now;
//   Compare computes them for any two revisions.
// - raw: import edges as the snapshot stores them (depAdded / depRemoved, depsAdded / depsRemoved). The research data is
//   in this unit, so it is still shown, as "raw imports".

export interface Delta { added: number; removed: number }
export interface DependencyCounts { resolved: Delta | null; raw: Delta }
export interface FilePair { source: string; target: string }
export interface ResolvedCompare {
  /**
   * False when the two revisions were read by different extractor versions (BIZ-03A): their file changes are real, but no
   * dependency diff, raw or resolved, is a result. pairsAdded / pairsRemoved totals are then null and the lists empty.
   */
  comparable: boolean;
  totals: { pairsAdded: number | null; pairsRemoved: number | null; filesAdded: number; filesRemoved: number };
  pairsAdded: FilePair[];
  pairsRemoved: FilePair[];
  /** How many pairs the server lists at most each way; a total above it means the list is cut. */
  cap: number;
}

const MAX_PAIRS = 500;
const MAX_PATH = 400;
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** The counts of an evidence record (depsAdded...) or a snapshot (depAdded...): resolved only when mining kept them. */
export function dependencyCounts(row: unknown): DependencyCounts {
  const r = (row && typeof row === 'object' ? row : {}) as Record<string, unknown>;
  const raw = { added: count(r.depsAdded ?? r.depAdded), removed: count(r.depsRemoved ?? r.depRemoved) };
  const resolved = isCount(r.resolvedAdded) && isCount(r.resolvedRemoved) ? { added: count(r.resolvedAdded), removed: count(r.resolvedRemoved) } : null;
  return { resolved, raw };
}

const pairs = (v: unknown): FilePair[] =>
  (Array.isArray(v) ? v : [])
    .filter((p): p is FilePair => !!p && typeof p.source === 'string' && typeof p.target === 'string' && p.source !== '' && p.target !== '')
    .slice(0, MAX_PAIRS)
    .map(p => ({ source: p.source.slice(0, MAX_PATH), target: p.target.slice(0, MAX_PATH) }));

/** The resolved block of a Compare answer, or null from a server that does not send it (the page then shows raw edges only). */
export function readResolvedCompare(data: unknown): ResolvedCompare | null {
  const r = (data && typeof data === 'object' ? (data as Record<string, unknown>).resolved : null) as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || !r.totals || typeof r.totals !== 'object') return null;
  const t = r.totals as Record<string, unknown>;
  const cap = typeof r.cap === 'number' && r.cap > 0 ? Math.floor(r.cap) : MAX_PAIRS;
  const files = { filesAdded: count(t.filesAdded), filesRemoved: count(t.filesRemoved) };
  if (r.comparable === false) return { comparable: false, totals: { pairsAdded: null, pairsRemoved: null, ...files }, pairsAdded: [], pairsRemoved: [], cap };
  const pairsAdded = pairs(r.pairsAdded), pairsRemoved = pairs(r.pairsRemoved);
  return {
    comparable: true,
    totals: { pairsAdded: Math.max(count(t.pairsAdded), pairsAdded.length), pairsRemoved: Math.max(count(t.pairsRemoved), pairsRemoved.length), ...files },
    pairsAdded, pairsRemoved, cap,
  };
}
