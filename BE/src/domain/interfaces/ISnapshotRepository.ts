import type { ISnapshot } from "../entities/Snapshot.js";

export interface SnapshotPageOptions {
  /** Leaves out the dependency graph (nodes and edges), which is most of a snapshot's size. */
  summary?: boolean;
  skip?: number;
  limit?: number;
}

export interface ISnapshotRepository {
  /** A project's snapshots, newest commit first, with `id` in place of the storage key, and how many it has in all. */
  findPage(projectId: string, options: SnapshotPageOptions): Promise<{ items: Record<string, unknown>[]; total: number }>;
  /** A snapshot, only when it belongs to the project. */
  findInProject(snapshotId: string, projectId: string): Promise<ISnapshot | null>;
}
