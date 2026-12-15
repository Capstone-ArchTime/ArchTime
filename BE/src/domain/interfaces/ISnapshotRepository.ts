import type { ISnapshot } from "../entities/Snapshot.js";

export interface SnapshotPageOptions {
  /** Leaves out the dependency graph (nodes and edges), which is most of a snapshot's size. */
  summary?: boolean;
  skip?: number;
  limit?: number;
}

export type SnapshotCommit = Partial<Pick<ISnapshot, "hash" | "title" | "date">>;

export interface ISnapshotRepository {
  /** A project's snapshots, newest commit first, with `id` in place of the storage key, and how many it has in all. */
  findPage(projectId: string, options: SnapshotPageOptions): Promise<{ items: Record<string, unknown>[]; total: number }>;
  /** A snapshot, only when it belongs to the project. */
  findInProject(snapshotId: string, projectId: string): Promise<ISnapshot | null>;
  countInProject(projectId: string): Promise<number>;
  /** The date of the project's newest mined commit, or null without snapshots. */
  latestDate(projectId: string): Promise<Date | null>;
  /** The import graph of a snapshot of the project (default: the latest), or null. */
  latestGraph(projectId: string, snapshotId?: string): Promise<{ nodes?: unknown[]; edges?: unknown[] } | null>;
  /** The oldest and the newest mined commit of the project: the stretch of history it covers. */
  firstAndLatest(projectId: string): Promise<{ first: SnapshotCommit | null; latest: SnapshotCommit | null }>;
}
