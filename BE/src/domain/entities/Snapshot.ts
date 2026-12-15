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
  depAdded: number;
  depRemoved: number;
  /**
   * Full hash of the snapshot depAdded/depRemoved were measured against: the nearest mined commit on this commit's
   * first-parent line, or "" when there is none. Absent on snapshots counted before this rule; they are recounted.
   */
  baseHash?: string;
  nodes: { id: string; name: string; type: string }[];
  edges: { source: string; target: string; type: string }[];
  /** Set when a scan found the commit no longer reachable from the remote's branches and tags (force-push, deleted branch). */
  missingSince?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}
