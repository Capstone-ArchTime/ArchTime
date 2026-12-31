import type { JobErrorCode } from "../mining/jobFailure.js";

export enum JobStatus {
  QUEUED = "queued",
  RUNNING = "running",
  COMPLETED = "completed",
  FAILED = "failed",
  CANCELLED = "cancelled",
}

export enum JobKind {
  SCAN = "scan",
  MINE = "mine",
  /** Groups a snapshot into architecture components, optionally with AI refinement. */
  ABSTRACT = "abstract",
  /** The conformance check of the commits after the baseline, run in the background (RF-08). */
  CONFORMANCE = "conformance",
  /**
   * The automatic check (RepositoryWatcher): fetch, mine the commits newer than the newest mined one, then the
   * conformance check and its notifications. A run that finds no new commit deletes its own job record.
   */
  WATCH = "watch",
}

export interface IMiningJob {
  id: string;
  projectId: string;
  requestedBy: string;
  status: JobStatus;
  stage: string;
  progress: number;
  error?: string;
  /** Why it failed, and whether starting it again may work with nothing changed (domain/mining/jobFailure.ts). */
  errorCode?: JobErrorCode;
  retryable?: boolean;
  /** Repository jobs: when the job last said where it was; the watchdog goes by it. */
  lastProgressAt?: Date;
  /** Mine and watch jobs: when the clone was ready and the first commit was read. */
  analysisStartedAt?: Date;
  kind: JobKind;
  /** What the job works on when that is not the whole repository (the snapshot id for an abstract job). */
  target?: string;
  /** Abstract jobs: the model chosen by the user (registry id); the default model when absent. */
  modelId?: string;
  /** Abstract jobs: "benchmark" runs every model in benchmarkModels on the target snapshot and leaves the stored components alone. */
  purpose?: "user" | "benchmark";
  benchmarkId?: string;
  benchmarkModels?: string[];
  mode?: "range" | "remaining" | "milestones";
  /** milestones mode: stop after the tagged commits. */
  milestonesOnly?: boolean;
  rangeSince?: Date;
  rangeUntil?: Date;
  force?: boolean;
  total: number; // commits this job will analyze
  processed: number;
  failedCommits: number;
  batchSize: number;
  batchIndex: number;
  batchCount: number;
  startedAt?: Date;
  finishedAt?: Date;
  cancelledAt?: Date;
  cancelledBy?: string;
  createdAt: Date;
  updatedAt: Date;
}
