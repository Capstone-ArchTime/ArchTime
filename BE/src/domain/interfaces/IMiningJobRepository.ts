export interface MiningJobFilter {
  /** Only jobs of these projects; every job when left out. */
  projectIds?: string[];
}

export interface IMiningJobRepository {
  /** One job as stored, or null. */
  findById(jobId: string): Promise<(Record<string, unknown> & { projectId: string; status: string }) | null>;
  /** The project a job belongs to, or null when there is no such job. */
  projectOf(jobId: string): Promise<string | null>;
  /**
   * Jobs newest first, with the project's and the requester's names (not their ids) and `id` in place of the storage key,
   * and how many match in all.
   */
  findPage(filter: MiningJobFilter, skip: number, limit: number): Promise<{ items: Record<string, unknown>[]; total: number }>;
}
