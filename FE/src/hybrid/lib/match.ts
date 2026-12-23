// Whether two answers were read from the same code. The flow, the applications (C2) and the inside of one (C3) come from
// different requests: before a step is put on a part, they have to name the same snapshot, commit and application.
import type { ComponentView, ContainerView } from '../../features/c4/types';
import type { Trip } from './trip.ts';

export interface Reading { snapshotId?: string; commit?: string }
export type Clash = 'snapshot' | 'commit' | 'container';

/** Undefined when one is not known. Older data only has the first characters of a commit: at least seven have to agree. */
export function sameCommit(a?: string, b?: string): boolean | undefined {
  if (!a || !b) return undefined;
  const [x, y] = [a.toLowerCase(), b.toLowerCase()], n = Math.min(x.length, y.length);
  return x === y || (n >= 7 && x.slice(0, n) === y.slice(0, n));
}
const commitsOf = (v: ContainerView | ComponentView) => ['elements' in v ? v.analysis?.fullHash : undefined, v.provenance?.repository?.commit, v.provenance?.snapshot?.hash].filter((c): c is string => !!c);
/** What an answer says it was read from. The components do not name their snapshot, only its commit. */
export const readingOf = (v: ContainerView | ComponentView): Reading => ({ snapshotId: 'elements' in v ? v.analysis?.snapshotId : undefined, commit: commitsOf(v)[0] });

/** What an answer says that contradicts what was asked for, or itself. */
export function clashOf(v: ContainerView | ComponentView, want: Reading & { container?: string }): Clash | undefined {
  if (want.container !== undefined && (!('container' in v) || v.container.id !== want.container)) return 'container';
  const { snapshotId } = readingOf(v), commits = commitsOf(v);
  if (want.snapshotId && snapshotId && snapshotId !== want.snapshotId) return 'snapshot';
  return commits.some(c => sameCommit(c, commits[0]) === false || sameCommit(c, want.commit) === false) ? 'commit' : undefined;
}

/**
 * A journey against the applications drawn. `other`: another snapshot was chosen. `clash`: the snapshot asked for is the
 * journey's, and what came is not. `unknown`: neither names enough to tell. Its steps are placed only on `same`.
 */
export type Fit = 'same' | 'other' | 'clash' | 'unknown';
export function fitOf(trip: Pick<Trip, 'snapshotId' | 'hash' | 'commit'>, view: ContainerView | ComponentView, asked?: string): Fit {
  const { snapshotId = asked, commit } = readingOf(view), told = readingOf(view).snapshotId !== undefined;
  if (snapshotId && snapshotId !== trip.snapshotId) return 'other';
  const same = sameCommit(trip.commit ?? trip.hash, commit);
  if (same === false) return snapshotId ? 'clash' : 'other';
  return same || told ? 'same' : 'unknown';
}
