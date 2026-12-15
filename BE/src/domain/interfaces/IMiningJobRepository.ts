export interface MiningJobFilter {
  /** Only jobs of these projects; every job when left out. */
  projectIds?: string[];
}

export interface IMiningJobRepository {
  /**
   * Jobs newest first, with the project's and the requester's names (not their ids) and `id` in place of the storage key,
   * and how many match in all.
   */
  findPage(filter: MiningJobFilter, skip: number, limit: number): Promise<{ items: Record<string, unknown>[]; total: number }>;
}
