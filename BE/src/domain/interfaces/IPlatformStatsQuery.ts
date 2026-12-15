import type { JobStatus } from "../entities/MiningJob.js";

export interface PlatformCounts {
  projects: number;
  users: number;
  activeUsers: number;
  suspendedUsers: number;
  snapshots: number;
  jobs: Record<JobStatus, number>;
}

/** Counts across the whole platform, for the System Administrator's dashboard. */
export interface IPlatformStatsQuery {
  counts(): Promise<PlatformCounts>;
}
