// The project's default architecture timeline (decision Q-30, review ARCH-03 / BIZ-02).
// Mining reads every branch, in date order, so "the newest snapshot" is often a commit on a feature branch, and two
// snapshots next to each other in time may sit on different branches. The product's timeline is instead the default
// branch's first-parent line: the commits that branch went through, a merge counting as one step. Snapshots off that
// line stay open and can be compared on their own; they are just not what a page shows by default.
// The research path (scripts/rq1.ts, scripts/rq2.ts, ArchitectureService.evaluation) does not read the timeline.

/** How the default snapshot was chosen. */
export type TimelineBasis = "default-branch" | "latest-date";

/**
 * What a page says about its default snapshot: the timeline's bases, and "default-branch-unmined" when mining read the
 * default branch but no snapshot still in the repository sits on its line yet (review PR3-03): the page then shows the
 * newest snapshot by date, which may belong to another branch, and says so.
 */
export type DefaultSnapshotBasis = TimelineBasis | "default-branch-unmined";

/** What a page can say about the snapshot it shows by default. */
export interface TimelineInfo {
  basis: DefaultSnapshotBasis;
  /** The default branch, when mining read it. */
  branch: string | null;
  /** Full hash of that branch's tip when mining read it. */
  head: string | null;
  /** Whether the snapshot shown is that tip; false when it is an older commit of the line (the tip is not mined yet). */
  headMined: boolean;
}

/** The default branch and its first-parent line, as mining read it. */
export interface Timeline {
  /** Branch name on the remote, without "origin/". */
  branch: string;
  /** Full hash of the branch's tip when it was read: it may not be mined yet. */
  head: string;
  /** Full hash -> position on the line, counted from its root (0); a later commit of the line has a higher position. */
  index: ReadonlyMap<string, number>;
}

/**
 * The timeline from `git rev-list --first-parent <ref>` (one full hash per line, newest first). Null when the list is
 * empty: there is no line to follow, and the pages fall back to the newest snapshot by date.
 */
export function timelineFromRevList(branch: string, out: string): Timeline | null {
  const hashes = out.split("\n").map(s => s.trim()).filter(Boolean);
  if (!hashes.length) return null;
  const index = new Map<string, number>();
  hashes.forEach((hash, i) => { if (!index.has(hash)) index.set(hash, hashes.length - 1 - i); });
  return { branch: branch.replace(/^origin\//, ""), head: hashes[0], index };
}

/**
 * The snapshots whose stored position is not the one the timeline gives now (a new default branch, a force push, a
 * snapshot not marked yet), with the position to store: a number on the line, null off it.
 */
export function timelineUpdates<T extends { hash?: string | null; fullHash?: string | null; timelineIndex?: number | null }>(
  rows: readonly T[], timeline: Timeline,
): { row: T; timelineIndex: number | null }[] {
  const shortOnly = rows.some(r => !r.fullHash && r.hash);
  const byShort = new Map<string, number>();
  if (shortOnly) for (const [full, position] of timeline.index) byShort.set(full.substring(0, 7), position);
  const updates: { row: T; timelineIndex: number | null }[] = [];
  for (const row of rows) {
    const position = row.fullHash ? timeline.index.get(row.fullHash) ?? null : row.hash ? byShort.get(row.hash) ?? null : null;
    if (row.timelineIndex !== position) updates.push({ row, timelineIndex: position });
  }
  return updates;
}
