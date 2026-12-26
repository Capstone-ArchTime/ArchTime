import { sameExtraction } from '../mining/baseline.js';

/** A stored grouping with what is needed of its snapshot to know whether two groupings compare. */
export interface StoredGrouping {
  generator: string;
  algorithmVersion: string;
  /** Hash of the graph it was computed from (graphHash in buildView.ts). */
  graphHash: string;
  /** The snapshot as it is stored now: its graph's hash, the extractor version that read it, and its files. */
  snapshot: { graphHash: string; extractor?: string | null; nodes: readonly { id: string }[] };
}

/**
 * Whether ArchTime made two groupings in ways that do not compare, so that their difference says nothing about the code:
 * - with different versions of the algorithm;
 * - on graphs read by extractor versions that do not compare (sameExtraction);
 * - one from the graph its snapshot holds and the other from an earlier reading of its own: the project was mined again and
 *   only one of the two was grouped since. Two that are both from the earlier reading still compare.
 * What a person grouped is always compared. The lineage, Compare, its reviews and the stability measure all ask this.
 */
export function regroupedBetween(a: StoredGrouping | null, b: StoredGrouping | null): boolean {
  if (!a || !b || a.generator === 'manual' || b.generator === 'manual') return false;
  const old = (g: StoredGrouping) => g.graphHash !== g.snapshot.graphHash;
  return a.algorithmVersion !== b.algorithmVersion || !sameExtraction(a.snapshot, b.snapshot) || old(a) !== old(b);
}
