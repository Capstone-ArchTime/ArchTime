import { sameExtraction } from '../mining/baseline.js';

/** A stored grouping with what is needed of its snapshot to know whether two groupings compare. */
export interface StoredGrouping {
  generator: string;
  algorithmVersion: string;
  /** Hash of the graph it was computed from (graphHash in buildView.ts). */
  graphHash: string;
  /** When it was last written. */
  savedAt: Date;
  /** The snapshot as it is stored now: its graph's hash, when the commit was last read, the extractor version that read it, and its files. */
  snapshot: { graphHash: string; readAt: Date; extractor?: string | null; nodes: readonly { id: string }[] };
}

/**
 * Whether ArchTime made two groupings in ways that do not compare, so that their difference says nothing about the code:
 * - with different versions of the algorithm;
 * - on graphs read by extractor versions that do not compare (sameExtraction);
 * - one from an earlier reading of its snapshot, whose graph has changed since, and the other from another reading (apart).
 * What a person grouped is always compared. The lineage, Compare, its reviews and the stability measure all ask this.
 */
export function regroupedBetween(a: StoredGrouping | null, b: StoredGrouping | null): boolean {
  if (!a || !b || a.generator === 'manual' || b.generator === 'manual') return false;
  return a.algorithmVersion !== b.algorithmVersion || !sameExtraction(a.snapshot, b.snapshot) || apart(a, b) || apart(b, a);
}

const old = (g: StoredGrouping) => g.graphHash !== g.snapshot.graphHash;

/** Whether a grouping would be made otherwise now: it is from an earlier reading of its snapshot, or from another version than `algorithm`. Also when a manager confirmed it. */
export const madeOtherwise = (g: StoredGrouping, algorithm: string): boolean => old(g) || g.algorithmVersion !== algorithm;

/**
 * Whether `a` is from an earlier reading of its snapshot and `b` may be from one that does not compare with it. Two from the
 * earlier reading compare, also when mining again changed the graph of `a` alone: `b` is then older than the last reading of
 * its own snapshot. Which extractor version read `a` is no longer known, so `b` must compare even with a reading by the first
 * one (v1): links that only later versions make may be missing in `a`.
 */
const apart = (a: StoredGrouping, b: StoredGrouping) =>
  old(a) && !old(b) && (!(b.savedAt < b.snapshot.readAt) || !sameExtraction({ ...a.snapshot, extractor: 'v1' }, b.snapshot));
