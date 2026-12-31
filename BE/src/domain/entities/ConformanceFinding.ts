import type { ConformanceFindingType, ImportRef } from "../architecture/conformance.js";

// A finding of the conformance check (UC-40, UC-41, SDD §3.15): one way the code of one mined snapshot departs from the
// confirmed component diagram. Identified by (project, snapshot, key) where key = type|rule|source|target, so checking a
// snapshot again updates its findings instead of adding copies; a decision and an explanation survive the re-check.

/**
 * What a project manager decided (UC-41):
 * - fix:     a real departure; the code is to be changed.
 * - accept:  an intended change; the diagram is to follow (through an architecture change request).
 * - dismiss: not a real problem (a false positive, a generated file).
 * A decision carries over to the commits built on the one it was made for, as long as each still has the problem
 * (domain/architecture/findingLineage.ts), so a decided question is not asked again. A problem that comes back after a
 * commit without it is a new question.
 */
export type FindingDecisionKind = "fix" | "accept" | "dismiss";
export const FINDING_DECISIONS: readonly FindingDecisionKind[] = ["fix", "accept", "dismiss"];

export interface FindingDecision {
  kind: FindingDecisionKind;
  note: string;
  by: string;
  at: Date;
  /** Set when the decision was carried over from an earlier snapshot: that snapshot's short hash. */
  inheritedFrom?: string | null;
  /** fix only: the person asked to change the code; null when nobody was named. */
  assigneeId?: string | null;
  /** Carried over by date before decisions followed the history, or from a commit since rewritten: it stays though no commit passes it on. */
  kept?: boolean;
}

/**
 * Where a finding stands. A requested fix stays open work until a later commit is without the problem: that commit, not
 * the request, is what resolves it.
 */
export type ResolutionStatus = "open" | "fix_requested" | "resolved" | "accepted" | "dismissed";

export function resolutionStatusOf(finding: { decision?: Pick<FindingDecision, "kind"> | null; resolvedByHash?: string | null }): ResolutionStatus {
  if (finding.decision?.kind === "accept") return "accepted";
  if (finding.decision?.kind === "dismiss") return "dismissed";
  if (finding.resolvedByHash) return "resolved";
  return finding.decision?.kind === "fix" ? "fix_requested" : "open";
}

/**
 * Where a problem that came back is, against where it was before it was resolved. A problem is the same rule between the
 * same two components, whatever the file; this says which files. Names only: not the line, and a renamed file is another one.
 */
export interface FindingRecurrence {
  /** Short hash of the commit that had resolved it. */
  after: string;
  /** "some-files": both a file it was in before and one it was not. "unknown": the files before were not kept. */
  place: "same-files" | "other-files" | "some-files" | "unknown";
  filesBefore: string[];
  filesSame: string[];
  filesNew: string[];
}

export function recurrenceOf(finding: { recurredAfter?: string | null; recurredFiles?: string[] | null; files: string[] }): FindingRecurrence | null {
  if (!finding.recurredAfter) return null;
  const before = finding.recurredFiles ?? [], known = new Set(before);
  const filesSame = finding.files.filter(f => known.has(f)), filesNew = before.length ? finding.files.filter(f => !known.has(f)) : [];
  const place = !before.length || !finding.files.length ? "unknown" : !filesNew.length ? "same-files" : !filesSame.length ? "other-files" : "some-files";
  return { after: finding.recurredAfter, place, filesBefore: before, filesSame, filesNew };
}

export interface FindingExplanation {
  text: string;
  model: string;
  at: Date;
}

export interface IConformanceFinding {
  id: string;
  projectId: string;
  snapshotId: string;
  snapshotHash: string;
  /** Commit date of the snapshot: findings are listed newest first, and decisions carry over forward in time. */
  commitDate: Date;
  key: string;
  type: ConformanceFindingType;
  ruleId: string | null;
  ruleName: string | null;
  severity: "error" | "warning";
  source: string;
  target: string;
  sourceName: string;
  targetName: string;
  /** The imports behind the finding, at most MAX_STORED_IMPORTS of them; importCount has the full number. */
  imports: ImportRef[];
  importCount: number;
  files: string[];
  decision: FindingDecision | null;
  explanation: FindingExplanation | null;
  /** When everybody to be e-mailed about it had been (D6), here or in the commit it goes on from; never e-mailed twice. */
  notifiedAt: Date | null;
  /** Those who got the e-mail (account ids): after a send that failed for some, only the others are tried again. */
  notifiedTo?: string[];
  /** The run that is e-mailing it now; a commit that goes on with it meanwhile shares the outcome. */
  notifyClaim?: string | null;
  /** Since when ArchTime knows this problem without a break; a commit that still has it takes the date over. */
  since?: Date | null;
  /** When the bell counted it. Null: not yet. Absent on findings stored before this was kept, which it had counted. */
  countedAt?: Date | null;
  /** The last check of its snapshot no longer found it (the diagram or the rules changed), but it had been decided. */
  outdated: boolean;
  /** Short hash of the first mined commit without the problem, on the same line of history; null while the code has it. */
  resolvedByHash?: string | null;
  resolvedBySnapshotId?: string | null;
  /** Commit date of that commit. */
  resolvedAt?: Date | null;
  /** The problem was on a branch, and the default branch is without it since that commit took the branch in. */
  resolvedAtMerge?: boolean;
  /** The fix was asked for on a commit that is not in the repository any more; the default branch is without the problem. */
  resolvedBranchGone?: boolean;
  /** The problem had been resolved by this commit (short hash) and is back. */
  recurredAfter?: string | null;
  /** Then: the importing files it had just before that commit, to tell the same place from another one. */
  recurredFiles?: string[] | null;
  /** When a project manager reopened it: a later check does not carry an old decision into it again. */
  reopenedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** One check of one snapshot: what it was checked against and what it found, including "nothing". */
export interface IConformanceCheck {
  projectId: string;
  snapshotId: string;
  snapshotHash: string;
  commitDate: Date;
  /** Hash of the diagram, prefixes, rules and baseline the snapshot was checked against; an equal one needs no new check. */
  fingerprint: string;
  checkedAt: Date;
  counts: { findings: number; errors: number; warnings: number; unmappedFiles: number; files: number };
  unresolvedRules: string[];
  /** Where the commit sat in the history when it was checked (lineageKey); in another place it is checked again. */
  lineage?: string;
  /** Since when the commit is known on the default branch; kept when it is no longer there (a merge made the other way round). */
  onDefaultSince?: Date;
  /** What was read of the commit (SnapshotRef.read); a commit mined again into something else is checked again. */
  read?: string;
  /** Problems of its base this commit no longer shows without its changes explaining why: they stay open. */
  unverified?: string[];
  /** Problems a project manager said this commit did not fix, though it looked so. */
  disputed?: string[];
}
