import type { IMiningJob, JobKind, JobStatus } from "../entities/MiningJob.js";

export interface AdminJobFilter {
  status?: JobStatus;
  kind?: JobKind;
  projectId?: string;
  /** Case-insensitive text in the project's name or the requester's name or e-mail. */
  search?: string;
}

/** A job with what the administrator's monitor shows about its project and requester. */
export interface AdminJobRow {
  job: IMiningJob;
  project?: { name?: string; repoUrl?: string };
  requester?: { id: string; name: string; email: string };
}

export interface IAdminJobQuery {
  /** Jobs newest first, and how many match in all. */
  findPage(filter: AdminJobFilter, skip: number, limit: number): Promise<{ rows: AdminJobRow[]; total: number }>;
}
