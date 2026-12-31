import type { RefineReceipt } from './api.ts';

// An AI refinement ends in a proposal: the map in use changes only when a person applies it. This reads what the server
// sends about the newest run and its proposal, and works out what to show. Pure, so it is tested under Node.

export type RefinementStatus = 'pending' | 'applied' | 'discarded' | 'superseded' | 'rejected' | 'failed' | 'cancelled';
type Fallback = RefineReceipt['fallback'];
/** The newest run of a snapshot, whatever came of it; everyone who reads the map gets this. */
export interface Refinement { id: string; status: RefinementStatus; createdAt: string | null; model: string | null; fallback: Fallback; fallbackReason: string | null }

/** `unsupported`: no import joins the file to its new component. `weaker`: some do, but fewer than to the old one. */
export type Support = 'supported' | 'weaker' | 'unsupported';
export interface Move { file: string; from: string; to: string; linksFrom: number | null; linksTo: number | null; /** Null when the server does not say. */ support: Support | null }
export interface Changes { moved: number; weaker: number; unsupported: number; moves: Move[] }
export interface ProposedComponent { name: string; files: number; from: { name: string; files: number }[] }
/** The whole run, for those who may decide on it. */
export interface RefinementDetail {
  id: string; status: RefinementStatus; snapshotId: string; receipt: RefineReceipt | null;
  /** What the model moved, against the grouping by dependencies it was given. */
  audit: Changes | null;
  /** What applying would change in the map in use. */
  comparison: (Changes & { components: ProposedComponent[]; dropped: { name: string; files: number }[] }) | null;
  /** What the person has to agree to before it can be applied. */
  requires: string[];
  /** Why it can no longer be applied. */
  blocked: { code: string; message: string } | null;
}

type Raw = Record<string, unknown>;
const STATUSES: readonly RefinementStatus[] = ['pending', 'applied', 'discarded', 'superseded', 'rejected', 'failed', 'cancelled'];
const record = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Raw : null);
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v : []).flatMap(x => { const r = record(x); return r ? [r] : []; });
const words = (v: unknown): string => (typeof v === 'string' ? v : '');
const number = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const statusOf = (v: unknown): RefinementStatus | undefined => STATUSES.find(s => s === v);
const parts = (v: unknown) => list(v).map(c => ({ name: words(c.name), files: number(c.files) ?? 0 }));

export function parseRefinement(raw: unknown): Refinement | null {
  const r = record(raw), status = statusOf(r?.status);
  if (!r || !status || !words(r.id)) return null;
  const fallback = record(r.fallback);
  return {
    id: words(r.id), status, createdAt: words(r.createdAt) || null, model: words(r.model) || null, fallbackReason: words(r.fallbackReason) || null,
    fallback: fallback && words(fallback.code) ? { code: words(fallback.code), ...(typeof fallback.retryable === 'boolean' ? { retryable: fallback.retryable } : {}) } : null,
  };
}

function parseChanges(raw: unknown): Changes | null {
  const c = record(raw);
  if (!c) return null;
  const moves = list(c.moves).filter(m => words(m.file)).map(m => ({
    file: words(m.file), from: words(m.from), to: words(m.to), linksFrom: number(m.linksFrom), linksTo: number(m.linksTo),
    support: (['supported', 'weaker', 'unsupported'] as const).find(s => s === m.support) ?? null,
  }));
  const of = (s: Support) => moves.filter(m => m.support === s).length;
  return { moved: number(c.moved) ?? moves.length, weaker: number(c.weaker) ?? of('weaker'), unsupported: number(c.unsupported) ?? of('unsupported'), moves };
}

export function parseRefinementDetail(raw: unknown): RefinementDetail | null {
  const d = record(raw), status = statusOf(d?.status);
  if (!d || !status || !words(d.id) || !words(d.snapshotId)) return null;
  const receipt = record(d.receipt), comparison = record(d.comparison), changes = parseChanges(d.comparison), blocked = record(d.blocked);
  return {
    id: words(d.id), status, snapshotId: words(d.snapshotId),
    receipt: receipt && Array.isArray(receipt.attempts) ? receipt as unknown as RefineReceipt : null,
    audit: parseChanges(d.audit),
    comparison: comparison && changes && Array.isArray(comparison.components)
      ? { ...changes, components: list(comparison.components).map(c => ({ name: words(c.name), files: number(c.files) ?? 0, from: parts(c.from) })), dropped: parts(comparison.dropped) } : null,
    requires: (Array.isArray(d.requires) ? d.requires : []).filter((r): r is string => typeof r === 'string'),
    blocked: blocked ? { code: words(blocked.code), message: words(blocked.message) } : null,
  };
}

/** Everything asked for is agreed to, nothing blocks it, and there is something to look at. */
export const canApply = (d: RefinementDetail, agreed: readonly string[]): boolean =>
  d.status === 'pending' && !!d.comparison && !d.blocked && d.requires.every(r => agreed.includes(r));

const WEIGHT: Record<Support, number> = { unsupported: 0, weaker: 1, supported: 3 };
/** Moves the code does not speak for come first, so they are not missed at the end of a long list. */
export const movesToReview = (moves: readonly Move[]): Move[] =>
  [...moves].sort((a, b) => (a.support ? WEIGHT[a.support] : 2) - (b.support ? WEIGHT[b.support] : 2) || a.file.localeCompare(b.file));

/** Whether the model's own moves differ from what changes in the map in use (they do not when that map is the grouping it was given). */
export const auditDiffers = (d: RefinementDetail): boolean => {
  const key = (c: Changes | null) => (c?.moves ?? []).map(m => JSON.stringify([m.file, m.from, m.to])).sort().join();
  return !!d.audit && key(d.audit) !== key(d.comparison);
};

/** A component's origin, when it is not simply the same one under the same name. */
export const originOf = (c: ProposedComponent): ProposedComponent['from'] => (c.from.length === 1 && c.from[0].name === c.name ? [] : c.from);

/** Asking the same model the same thing helps after a passing fault only; an answer that failed the checks would fail again. */
export function retryHelps(receipt: Pick<RefineReceipt, 'fallback'> | null | undefined): boolean {
  const f = receipt?.fallback;
  return !!f && f.retryable !== false && ['rate_limit', 'timeout', 'network', 'cancelled'].includes(f.code);
}
