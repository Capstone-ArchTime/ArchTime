/**
 * Architecture versions and the review of detected changes (CF-07, design 09 §1/§4/§5). Product features presented on
 * top of matchComponents(): nothing here changes how changes are detected (No research impact, design 09 §7).
 *
 * - An Architecture Version is a milestone of the history: a release (a tagged mined snapshot) or a commit a project
 *   manager marked. A manager may confirm it, which makes it part of the "official" timeline.
 * - A detected change is a suggestion until a manager confirms or rejects it (detected → confirmed | rejected): in the
 *   evaluation about 1 in 3 reported changes was confirmed by annotators (precision 0.34).
 * - A change touching a component of fewer than LOW_EVIDENCE_FILES files is labelled "Low evidence" (post hoc: such
 *   events had precision 0.20 in the evaluation).
 */

export type VersionKind = "release" | "milestone";
export type ReviewStatus = "detected" | "confirmed" | "rejected";
export type ChangeKindName = "kept" | "renamed" | "split" | "merged" | "restructured" | "removed" | "added";

export const LOW_EVIDENCE_FILES = 5;
/** Kinds whose evidence depends on small components appearing or disappearing (design 09 §4). */
const EVENT_KINDS: ReadonlySet<ChangeKindName> = new Set(["added", "removed", "split", "merged"]);

export interface SnapshotRef { id: string; hash: string; date: Date | string; tags?: string[] }
export interface VersionMark { snapshotId: string; milestone: boolean; confirmedBy?: string | null; confirmedAt?: Date | null; note?: string }

export interface ArchitectureVersion {
  snapshotId: string;
  hash: string;
  date: Date | string;
  /** The release tags, or the short hash of a marked commit. */
  label: string;
  kind: VersionKind;
  confirmed: boolean;
  confirmedBy: string | null;
  confirmedAt: Date | null;
  note: string;
}

/**
 * The timeline: every tagged snapshot (a release) and every snapshot a manager marked as a milestone, oldest first.
 * A mark on a snapshot that is not mined any more is left out.
 */
export function timelineOf(snapshots: readonly SnapshotRef[], marks: readonly VersionMark[]): ArchitectureVersion[] {
  const markOf = new Map(marks.map(m => [m.snapshotId, m]));
  const versions: ArchitectureVersion[] = [];
  for (const s of snapshots) {
    const mark = markOf.get(s.id);
    const tags = (s.tags ?? []).filter(Boolean);
    if (!tags.length && !mark?.milestone) continue;
    versions.push({
      snapshotId: s.id, hash: s.hash, date: s.date, label: tags.length ? tags.join(", ") : s.hash,
      kind: tags.length ? "release" : "milestone",
      confirmed: !!mark?.confirmedAt, confirmedBy: mark?.confirmedBy ?? null, confirmedAt: mark?.confirmedAt ?? null, note: mark?.note ?? "",
    });
  }
  return versions.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
}

export interface DetectedChange { kind: ChangeKindName; before: string[]; after: string[] }

/** The identity of a change between two groupings: its kind and the components on each side, in a stable order. */
export function changeKey(change: DetectedChange): string {
  return `${change.kind}:${[...change.before].sort().join(",")}>${[...change.after].sort().join(",")}`;
}

/** True when the change is an add/remove/split/merge that touches a component of fewer than LOW_EVIDENCE_FILES files. */
export function isLowEvidence(change: DetectedChange, filesOf: (componentId: string, side: "before" | "after") => number | undefined): boolean {
  if (!EVENT_KINDS.has(change.kind)) return false;
  const sizes = [
    ...change.before.map(id => filesOf(id, "before")),
    ...change.after.map(id => filesOf(id, "after")),
  ].filter((n): n is number => typeof n === "number");
  return sizes.some(n => n < LOW_EVIDENCE_FILES);
}

const STATUSES: readonly ReviewStatus[] = ["detected", "confirmed", "rejected"];
export const isReviewStatus = (value: unknown): value is ReviewStatus => STATUSES.includes(value as ReviewStatus);
export const REVIEW_NOTE_MAX = 500;
