import type { ReferenceNote } from "../architecture/moduleReference.js";
import type { ExtractorLabel } from "../mining/extractorLabel.js";

export interface ISnapshot {
  id: string;
  projectId: string;
  hash: string;
  fullHash?: string;
  /** Display name: the commit's tags (a release, a milestone) when it has any, else the short hash. */
  version: string;
  /** Tags on this commit when it was last mined or scanned. */
  tags?: string[];
  title: string;
  /** Git trailers of the commit message ("Task: T22", "Arch-Change: none"). Absent on snapshots mined before they were kept. */
  trailers?: string[];
  author: string;
  date: Date;
  branches: string[];
  files: number;
  archChanges: number;
  /** Raw import edges added / removed against baseHash (packages and unresolved imports included). The research reads these. */
  depAdded: number;
  depRemoved: number;
  /**
   * Resolved file-to-file dependencies added / removed against baseHash, as the views read them (domain/architecture/bridge.ts).
   * Null when not compared; absent on snapshots counted before they were kept.
   */
  resolvedAdded?: number | null;
  resolvedRemoved?: number | null;
  /**
   * Full hash of the snapshot depAdded/depRemoved were measured against: the nearest mined commit on this commit's
   * first-parent line, or "" when there is none. Absent on snapshots counted before this rule; they are recounted.
   */
  baseHash?: string;
  /**
   * Whether depAdded/depRemoved were measured (domain/mining/baseline.ts): 'compared' against baseHash, 'none' (no mined
   * commit before it on its line) or 'incompatible' (that commit, incompatibleBase, was read by another extractor version).
   * Absent on snapshots mined before it was kept: baselineStatusOf reads it from baseHash.
   */
  baselineStatus?: "compared" | "none" | "incompatible";
  /** Full hash of the baseline that was not compared because another extractor version read it (status 'incompatible'). */
  incompatibleBase?: string | null;
  /** Fingerprint of nodes and edges (buildView.ts graphHash). Absent on snapshots mined before it was kept. */
  graphHash?: string;
  /**
   * Fingerprint of the baseline graph when the counts were measured (status 'compared' or 'incompatible'). A baseline mined
   * again into another graph no longer matches it, and the counts are measured again.
   */
  baseGraphHash?: string | null;
  /** Extractor version of the baseline when the counts were measured: the same graph read by another version is re-checked. */
  baseExtractor?: ExtractorLabel | null;
  /**
   * What the counts cover (domain/mining/baseline.ts evidenceScope): this commit's own change ('commit'), a merge against its
   * first parent ('merge'), or a cumulative change over `rangeCommits` commits that were not all mined ('range'). Null with no
   * baseline; absent on snapshots counted before it was kept.
   */
  scope?: "commit" | "merge" | "range" | null;
  rangeCommits?: number | null;
  /** Extractor version that read this commit (config/method.ts extractorLabel, decision Q-28). Absent on snapshots mined before: v1. */
  extractor?: ExtractorLabel;
  /** `computed`: how many module paths of the file are worked out while running, so not read. */
  nodes: { id: string; name: string; type: string; computed?: number }[];
  edges: ({ source: string; target: string; type: string } & ReferenceNote)[];
  /** Set when a scan found the commit no longer reachable from the remote's branches and tags (force-push, deleted branch). */
  missingSince?: Date | null;
  /**
   * Position on the default branch's first-parent line, counted from its root (decision Q-30, domain/mining/timeline.ts);
   * null off that line. Absent until mining read the line: the pages then fall back to the newest snapshot by date.
   */
  timelineIndex?: number | null;
  createdAt: Date;
  updatedAt: Date;
}
