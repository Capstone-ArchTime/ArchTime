import mongoose from "mongoose";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import type { DefaultSnapshotBasis, TimelineBasis, TimelineInfo } from "../../domain/mining/timeline.js";

export type { DefaultSnapshotBasis, TimelineBasis, TimelineInfo };

// Which snapshot a page shows when none is asked for (decision Q-30, review ARCH-03 / BIZ-02), shared by the Architecture
// Map, the AI reading, the onboarding guide, the mentor, the report and the confirmations' baseline commit, so they all
// read the same commit:
// 1. a snapshot asked for by id is shown as it is, on the timeline or not, still in the repository or not;
// 2. otherwise the newest mined snapshot of the default branch's first-parent line (domain/mining/timeline.ts): when the
//    branch's tip is not mined yet, its nearest mined ancestor on that line;
// 3. when mining has not read that line yet (or no mined commit is on it), the newest snapshot by date, as before. When
//    mining did read the line but none of its commits is mined, the page says so (timelineInfo: "default-branch-unmined")
//    and nothing about the default branch's history is inferred from that snapshot (review PR3-03).
// Snapshots whose commit left the repository (missingSince) are never picked by default.
// The research path (scripts/rq1.ts, scripts/rq2.ts, mentorData, ArchitectureService.evaluation) does not use this.

type Select = string | Record<string, 0 | 1>;

/** Snapshots still in the repository. */
export const currentHistory = (projectId: string) => ({ projectId, missingSince: null });
/** Snapshots on the default branch's first-parent line, still in the repository. */
export const onTimeline = (projectId: string) => ({ projectId, missingSince: null, timelineIndex: { $type: "number" } });

/**
 * Whether mining read the project's default branch: Project.timeline is set, or a snapshot sits on the line (a project
 * mined before Project.timeline was kept). Unknown and "read, with nothing mapped or mined on it" are different states.
 */
export async function timelineKnown(projectId: string): Promise<boolean> {
  return !!(await projectTimeline(projectId)) || (await followsTimeline(projectId));
}

/** Whether any snapshot of the project sits on the timeline: the pages then follow it. */
export async function followsTimeline(projectId: string): Promise<boolean> {
  return !!(await SnapshotModel.findOne(onTimeline(projectId)).select("_id").lean());
}

/**
 * The snapshots a page lists as the project's history, newest first: the timeline when there is one, else every snapshot
 * still in the repository by date.
 */
export async function historyQuery(projectId: string): Promise<{ filter: Record<string, unknown>; sort: Record<string, -1>; basis: TimelineBasis }> {
  return (await followsTimeline(projectId))
    ? { filter: onTimeline(projectId), sort: { timelineIndex: -1 }, basis: "default-branch" }
    : { filter: currentHistory(projectId), sort: { date: -1 }, basis: "latest-date" };
}

/** The snapshot shown when none is asked for (see the rules above), or null when there is none. */
export async function defaultSnapshot<T = any>(projectId: string, select?: Select): Promise<T | null> {
  const pick = async (filter: Record<string, unknown>, sort: Record<string, -1>) => {
    const query = SnapshotModel.findOne(filter).sort(sort);
    return (await (select ? query.select(select) : query).lean()) as T | null;
  };
  return (await pick(onTimeline(projectId), { timelineIndex: -1 })) ?? (await pick(currentHistory(projectId), { date: -1 }));
}

/** The snapshot asked for by id, else the default one; null when there is none. */
export async function chooseSnapshot<T = any>(projectId: string, snapshotId?: string | null, select?: Select): Promise<T | null> {
  if (!snapshotId) return defaultSnapshot<T>(projectId, select);
  const query = SnapshotModel.findOne({ _id: snapshotId, projectId });
  return (await (select ? query.select(select) : query).lean()) as T | null;
}

/** The default branch and its tip as mining last read them (Project.timeline), or null before it read them. */
export async function projectTimeline(projectId: string): Promise<{ branch: string | null; head: string | null } | null> {
  if (!mongoose.isValidObjectId(projectId)) return null;
  const project = await ProjectModel.findById(projectId).select("timeline").lean<{ timeline?: { branch?: string; head?: string } } | null>();
  return project?.timeline ? { branch: project.timeline.branch ?? null, head: project.timeline.head ?? null } : null;
}

/** What a page can say about its default snapshot (the snapshot needs `fullHash` and `timelineIndex`). */
export async function timelineInfo(projectId: string, snapshot: { fullHash?: string | null; timelineIndex?: number | null; missingSince?: unknown }): Promise<TimelineInfo> {
  const onLine = typeof snapshot.timelineIndex === "number" && !snapshot.missingSince;
  const timeline = await projectTimeline(projectId);
  if (!onLine) {
    // The default snapshot is off the line only when no snapshot is on it: read but not mined yet, or not read at all.
    return timeline?.branch
      ? { basis: "default-branch-unmined", branch: timeline.branch, head: timeline.head ?? null, headMined: false }
      : { basis: "latest-date", branch: null, head: null, headMined: false };
  }
  return {
    basis: "default-branch",
    branch: timeline?.branch ?? null,
    head: timeline?.head ?? null,
    headMined: !!snapshot.fullHash && snapshot.fullHash === timeline?.head,
  };
}
