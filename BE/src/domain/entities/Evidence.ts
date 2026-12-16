export interface IEvidence {
  id: string;
  projectId: string;
  changeTitle: string;
  type: string; // 'MODULE EXTRACTION', 'DEPENDENCY CHANGE', 'MODULE SPLIT'
  repository: string;
  commit: string;
  /** Full hash of the commit (absent on records written before it was kept). */
  fullHash?: string;
  /** Full hash of the snapshot the counts, files and patch were measured against (absent on older records). */
  baseHash?: string;
  /**
   * 'commit' (this commit's own change), 'merge' (what a merge brought in, against its first parent) or 'range'
   * (cumulative over rangeCommits commits that were not all mined). Absent on older records, which used the commit's own
   * patch and file list whatever the baseline.
   */
  scope?: "commit" | "merge" | "range";
  /** First-parent commits from the baseline to this commit (1 for a commit or a merge). */
  rangeCommits?: number | null;
  files: number;
  date: Date;
  summary: string;
  /** Raw import edges added / removed (the meaning the research data has). */
  depsAdded: number;
  depsRemoved: number;
  /** Resolved file-to-file dependencies added / removed (absent on older records). */
  resolvedAdded?: number | null;
  resolvedRemoved?: number | null;
  /** The count that made this record (decision Q-29): 'resolved' in the product, 'raw' under ARCHTIME_METHOD=v1. Absent on older records (raw). */
  countBasis?: "resolved" | "raw";
  sourceFiles: string[];
  diffBefore: string;
  diffAfter: string;
}
