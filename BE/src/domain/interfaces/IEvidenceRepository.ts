export interface IEvidenceRepository {
  /** A project's evidence records, newest first, with `id` in place of the storage key, and how many it has in all. */
  findPage(projectId: string, skip: number, limit: number): Promise<{ items: Record<string, unknown>[]; total: number }>;
}
