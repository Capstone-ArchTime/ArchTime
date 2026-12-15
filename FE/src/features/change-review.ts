import { apiRequest } from '../api/client.ts';
import type { ChangeKind } from './component-matching.ts';

// CF-07 (design 09 §1/§4/§5): architecture versions and the managers' review of detected changes. A detected change is
// a suggestion until a manager confirms or rejects it; changes resting on very small components are "Low evidence".
// Server: BE/src/infrastructure/services/ArchitectureReviewService.ts, domain/architecture/versions.ts.

export type ReviewStatus = 'detected' | 'confirmed' | 'rejected';
export type VersionKind = 'release' | 'milestone';
export interface ArchitectureVersion {
  snapshotId: string; hash: string; date: string; label: string; kind: VersionKind;
  confirmed: boolean; confirmedBy: string | null; confirmedAt: string | null; note: string;
}
export interface ChangeReview {
  changeKey: string; status: ReviewStatus; note: string; reviewedBy: string | null; reviewedAt: string | null;
  /** True when a snapshot was grouped again after the decision (the same key may name other files now); null when not known. */
  stale: boolean | null;
}

/** Same rule as the server: fewer files than this in a touched component makes an add/remove/split/merge Low evidence. */
export const LOW_EVIDENCE_FILES = 5;
const EVENT_KINDS: ReadonlySet<ChangeKind> = new Set(['added', 'removed', 'split', 'merged']);

type Side = { id: string; files: number }[];

/** The identity of a change, as the server stores reviews: kind and the component ids on each side, sorted. */
export function changeKey(change: { kind: ChangeKind; before: Side; after: Side }): string {
  return `${change.kind}:${change.before.map(c => c.id).sort().join(',')}>${change.after.map(c => c.id).sort().join(',')}`;
}

/** An add/remove/split/merge touching a component of fewer than LOW_EVIDENCE_FILES files (unknown sizes say nothing). */
export function isLowEvidence(change: { kind: ChangeKind; before: Side; after: Side }): boolean {
  if (!EVENT_KINDS.has(change.kind)) return false;
  return [...change.before, ...change.after].some(c => c.files > 0 && c.files < LOW_EVIDENCE_FILES);
}

/** How many structural changes are still suggestions, how many a manager confirmed or rejected, how many are Low evidence. */
export function reviewCounts(rows: { kind: ChangeKind; before: Side; after: Side; structural: boolean }[], reviews: ReadonlyMap<string, ChangeReview>) {
  const counts = { detected: 0, confirmed: 0, rejected: 0, lowEvidence: 0 };
  for (const row of rows) {
    if (!row.structural) continue;
    counts[reviews.get(changeKey(row))?.status ?? 'detected']++;
    if (isLowEvidence(row)) counts.lowEvidence++;
  }
  return counts;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const date = (v: unknown) => (typeof v === 'string' && v ? v : null);
const toVersion = (v: any): ArchitectureVersion => ({
  snapshotId: str(v?.snapshotId), hash: str(v?.hash), date: str(v?.date), label: str(v?.label) || str(v?.hash),
  kind: v?.kind === 'milestone' ? 'milestone' : 'release', confirmed: v?.confirmed === true,
  confirmedBy: date(v?.confirmedBy), confirmedAt: date(v?.confirmedAt), note: str(v?.note),
});
export const parseChangeReview = (r: any): ChangeReview => ({
  changeKey: str(r?.changeKey), status: r?.status === 'confirmed' || r?.status === 'rejected' ? r.status : 'detected',
  note: str(r?.note), reviewedBy: date(r?.reviewedBy), reviewedAt: date(r?.reviewedAt),
  stale: typeof r?.stale === 'boolean' ? r.stale : null,
});
const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/architecture`;
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export async function getArchitectureVersions(projectId: string, signal?: AbortSignal): Promise<ArchitectureVersion[]> {
  const body = await apiRequest<{ data?: { versions?: unknown[] } }>(`${base(projectId)}/versions`, { signal });
  return (Array.isArray(body?.data?.versions) ? body.data.versions : []).map(toVersion);
}

/** Managers: mark a mined commit as a milestone, or confirm a version. */
export async function setArchitectureVersion(projectId: string, snapshotId: string, patch: { milestone?: boolean; confirmed?: boolean; note?: string }): Promise<ArchitectureVersion> {
  const body = await apiRequest<{ data?: { version?: unknown } }>(`${base(projectId)}/versions/${encodeURIComponent(snapshotId)}`, json('PUT', patch));
  return toVersion(body?.data?.version);
}

export async function getChangeReviews(projectId: string, before: string, after: string, signal?: AbortSignal): Promise<Map<string, ChangeReview>> {
  const qs = new URLSearchParams({ before, after });
  const body = await apiRequest<{ data?: { reviews?: unknown[] } }>(`${base(projectId)}/change-reviews?${qs}`, { signal });
  return new Map((Array.isArray(body?.data?.reviews) ? body.data.reviews : []).map(parseChangeReview).map(r => [r.changeKey, r]));
}

/** Managers: confirm or reject one change between two snapshots; `detected` takes the decision back. */
export async function reviewChange(projectId: string, input: { before: string; after: string; changeKey: string; status: ReviewStatus; note?: string }): Promise<ChangeReview> {
  const body = await apiRequest<{ data?: { review?: unknown } }>(`${base(projectId)}/change-reviews`, json('PUT', input));
  return parseChangeReview(body?.data?.review);
}

/**
 * Releases and marked milestones become the revisions Compare offers in release mode: a milestone without a tag is given
 * its label as a tag, so the picker shows it among the releases.
 */
export function withMilestones<T extends { id: string; tags?: string[] }>(revisions: T[], versions: readonly ArchitectureVersion[], milestoneLabel: (hash: string) => string): T[] {
  const milestones = new Map(versions.filter(v => v.kind === 'milestone').map(v => [v.snapshotId, v]));
  return revisions.map(r => (milestones.has(r.id) && !(r.tags ?? []).some(t => t.trim()) ? { ...r, tags: [milestoneLabel(milestones.get(r.id)!.hash)] } : r));
}
