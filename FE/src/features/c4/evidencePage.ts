// One page of a relationship's evidence, for a source that holds the whole list in memory (the demo). The server does
// the same (BE domain/c4/evidencePage.ts): filter by status, search by text, then cut at offset and limit; counts per
// status and the most reached route files cover every item.
import type { C4Result, EvidencePage, EvidenceQuery, RelationshipEvidence } from './types.ts';

/** Items given when no limit is asked for, as on the server. */
export const EVIDENCE_PAGE_DEFAULT = 200;

const haystack = (e: RelationshipEvidence) => [
  e.source.file, e.source.note, e.target?.file, e.target?.handler, e.method, e.endpoint, e.targetFit?.host, e.targetFit?.rewritten, ...(e.candidates ?? []),
].filter(Boolean).join('\n').toLowerCase();

export function pageEvidence(items: RelationshipEvidence[], query: EvidenceQuery = {}, total = items.length): { data: RelationshipEvidence[]; page: EvidencePage } {
  const counts: EvidencePage['counts'] = {};
  const targets = new Map<string, number>();
  for (const e of items) {
    counts[e.status] = (counts[e.status] ?? 0) + 1;
    if (e.target?.file) targets.set(e.target.file, (targets.get(e.target.file) ?? 0) + 1);
  }
  const q = query.q?.trim().toLowerCase();
  const statuses = query.status?.length ? new Set(query.status) : null;
  const reached = query.targets?.length ? new Set(query.targets) : null;
  const matching = items.filter(e => (!statuses || statuses.has(e.status)) && (!q || haystack(e).includes(q)) && (!reached || (!!e.target?.file && reached.has(e.target.file))));
  const offset = query.offset ?? 0;
  const limit = query.limit ?? EVIDENCE_PAGE_DEFAULT;
  return {
    data: matching.slice(offset, offset + limit),
    page: {
      offset, limit, stored: items.length, total, matched: matching.length, counts,
      topTargets: [...targets].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 5).map(([file, n]) => ({ file, items: n })),
    },
  };
}

/** The query string of an evidence request (after snapshotId, when there is one). */
export function evidenceSearch(query: EvidenceQuery = {}): string {
  const p = new URLSearchParams();
  if (query.offset) p.set('offset', String(query.offset));
  if (query.limit !== undefined) p.set('limit', String(query.limit));
  if (query.status?.length) p.set('status', query.status.join(','));
  if (query.q?.trim()) p.set('q', query.q.trim().slice(0, 200));
  if (query.targets?.length) p.set('targets', query.targets.slice(0, 50).join(','));
  return p.toString();
}

/** Asks a source for one page of a relationship's evidence (filtered and searched by the source). */
export type EvidenceLoader = (query: EvidenceQuery) => Promise<C4Result<RelationshipEvidence[]>>;

/** A loader over a list already in memory (a file's import, or a source that gave no page). */
export const memoryLoader = (items: RelationshipEvidence[]): EvidenceLoader => async q => ({ status: 'ready', ...pageEvidence(items, q) });
