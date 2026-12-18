// One page of a relationship's stored evidence: filtered by status, searched by text, then cut at offset and limit. The
// counts per status and the files most calls reach are computed over every stored item, so the Inspector can show the
// whole picture while it loads only a page.
import type { EvidencePage, EvidenceStatus, RelationshipEvidence } from "./types.js";

/** Items served when the request names no limit: enough for the Inspector's first view, never the whole list. */
export const EVIDENCE_PAGE_DEFAULT = 200;
export const EVIDENCE_PAGE_MAX = 2000;
export const EVIDENCE_QUERY_MAX = 200;
export const EVIDENCE_STATUSES: readonly EvidenceStatus[] = ["unique", "specific", "order", "ambiguous", "weak", "conflict", "external", "unmatched", "unresolved", "observed"];

/** `targets`: only items reaching one of these files (a step of the Path Explorer between two components). */
export interface EvidenceQuery { offset?: number; limit?: number; status?: EvidenceStatus[]; q?: string; targets?: string[] }
/** Files a request may name in `targets`. */
export const EVIDENCE_TARGETS_MAX = 50;

/** The text an item is searched in: its files, handler, method, endpoint, candidates and host. */
const haystack = (e: RelationshipEvidence) => [
  e.source.file, e.source.note, e.target?.file, e.target?.handler, e.method, e.endpoint, e.targetFit?.host, e.targetFit?.rewritten, ...(e.candidates ?? []),
].filter(Boolean).join("\n").toLowerCase();

export function pageEvidence(items: RelationshipEvidence[], query: EvidenceQuery = {}, total = items.length): { data: RelationshipEvidence[]; page: EvidencePage } {
  const counts: Partial<Record<EvidenceStatus, number>> = {};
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
      topTargets: [...targets].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([file, n]) => ({ file, items: n })),
    },
  };
}
