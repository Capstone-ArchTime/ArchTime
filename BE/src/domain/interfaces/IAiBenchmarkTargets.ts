/** A project with its recent snapshots, as a benchmark target. */
export interface BenchmarkTarget {
  id: string;
  name: string;
  snapshots: { id: string; hash: string; title: string; date: Date; files: number }[];
}

/** What a benchmark can run on. */
export interface IAiBenchmarkTargets {
  /** The most recently updated projects that have snapshots, with their most recent snapshots. */
  targets(): Promise<BenchmarkTarget[]>;
  /** Project names by id; malformed ids are left out. */
  projectNames(projectIds: string[]): Promise<Map<string, string>>;
  snapshotInProject(snapshotId: string, projectId: string): Promise<boolean>;
}
