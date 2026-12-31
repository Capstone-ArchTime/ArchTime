import type { JobStatus } from "../entities/MiningJob.js";
import type { JobErrorCode } from "../mining/jobFailure.js";

export interface PlatformCounts {
  projects: number;
  users: number;
  activeUsers: number;
  suspendedUsers: number;
  snapshots: number;
  jobs: Record<JobStatus, number>;
}

export interface JobIssue {
  kind: "stalled" | "failed";
  count: number;
  projectId: string;
  projectName?: string;
  jobKind: string;
  errorCode?: JobErrorCode;
  retryable?: boolean;
  at: Date;
}

/** Counts across the whole platform, for the System Administrator's dashboard. */
export interface IPlatformStatsQuery {
  counts(): Promise<PlatformCounts>;
  /**
   * Jobs somebody should look at: running ones without progress since `stalledBefore`, and those that failed since
   * `failedSince` with nothing of their sort completed for the workspace after it. The most frequent first, 20 at most.
   */
  jobIssues(stalledBefore: Date, failedSince: Date): Promise<JobIssue[]>;
  /** AI credits all spaces used since then; null when it cannot be read. */
  aiCreditsSince(since: Date): Promise<number | null>;
  /** What the database holds, data and indexes; null when it cannot be read. */
  databaseBytes(): Promise<number | null>;
}
