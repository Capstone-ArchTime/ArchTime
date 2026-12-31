import type { ConformanceFinding } from "../architecture/conformance.js";
import type { ReferenceNote } from "../architecture/moduleReference.js";
import type { LineageStep } from "../architecture/findingLineage.js";
import type { FindingDecision, FindingExplanation, IConformanceCheck, IConformanceFinding } from "../entities/ConformanceFinding.js";

/** `read`: how its files were read and what was found (extractor and graph fingerprint), to check it again once it was mined again. */
export interface SnapshotRef { id: string; hash: string; date: Date; read?: string }

/** The file graph the check reads. `computed`: module paths of the file worked out while running, so not read. */
export interface ConformanceGraph { nodes: { id: string; computed?: number }[]; edges: ({ source: string; target: string } & ReferenceNote)[] }

/** The mined snapshots the check reads. */
export interface IConformanceSnapshots {
  /** The commit date of the project's snapshot with this short or full hash; null when it is not (or no longer) mined. */
  dateOf(projectId: string, hash: string): Promise<Date | null>;
  /** Snapshots still in the history, committed after `after` (all of them when null), oldest first. */
  after(projectId: string, after: Date | null): Promise<SnapshotRef[]>;
  /** The file graph of one snapshot. */
  graph(snapshotId: string): Promise<ConformanceGraph | null>;
  /**
   * The commit message of a snapshot (subject and trailers) and the graph of its base snapshot (the commit its counts
   * were measured against; null for the first mined commit), for the commit convention check (T5). Optional: a store
   * without it gets no convention findings.
   */
  commit?(snapshotId: string): Promise<CommitOfSnapshot | null>;
  /**
   * Every snapshot still in the history with its place in it. Optional: without it nothing is known to follow from
   * anything, so no decision is carried and no finding is resolved.
   */
  lineage?(projectId: string): Promise<LineageStep[]>;
  /**
   * What the extractor of this commit reads in its base, when another version had read the base (ConformanceReading):
   * the two commits can then be compared after all. Null when the base was not read again.
   */
  baseReading?(snapshotId: string): Promise<ConformanceGraph | null>;
  /** For every commit in the default branch: the full hash of the first mined commit of its first-parent line that has it. */
  enteredDefault?(projectId: string): Promise<Map<string, string>>;
  /** The files changed by the commits `hash` has and `base` has not (full hashes); null when that is not fully known. */
  changedBetween?(projectId: string, base: string, hash: string): Promise<Set<string> | null>;
}

export interface CommitOfSnapshot {
  title: string;
  trailers: string[];
  before: { nodes: { id: string }[]; edges: { source: string; target: string }[] } | null;
}

export interface FindingQuery {
  snapshotId?: string;
  /**
   * open: still in the code and neither accepted nor dismissed, a requested fix included; decided: accepted, dismissed,
   * or a fix the diagram no longer asks for; resolved: a later commit is without the problem.
   */
  status?: "open" | "decided" | "resolved";
  type?: string;
  limit?: number;
}

/** What a finding takes over from the commit before it, being the same problem. */
export interface CarriedState { notifiedAt: Date | null; notifiedTo?: string[]; since?: Date | null; countedAt?: Date | null; notifyClaim?: string }

/** The commit the project stands at: the newest checked one of the default branch's first-parent line. */
export interface CheckedHead { snapshotId: string; snapshotHash: string; commitDate: Date }

/**
 * Why nothing can be said about the code for now: "newest-commit", the newest commit known of the default branch is not
 * checked yet (it was not mined, or a check is on its way to it); "diagram", the diagram or the rules changed since.
 */
export type ConformanceWait = "newest-commit" | "diagram";

/**
 * People are told (e-mail, bell, badge) about a problem while the default branch has it: it is a finding of the checked
 * head, or one the head could not prove gone. A finding of an older commit or of another branch is history: it stays
 * readable and is not announced. While the newest commit known of the default branch is not checked against the diagram as
 * it is now, nothing new is told about the code (ConformanceWait): it may be without the problem already. A `convention` finding is about one commit's message, which no later commit changes, so
 * it is told wherever the commit is. What was accepted, dismissed or given to somebody is no longer a question.
 */
export interface IConformanceRepository {
  /**
   * Stores the result of checking one snapshot: findings are upserted by (project, snapshot, key) keeping their decision,
   * explanation and notifiedAt; findings the check no longer produces are removed if nothing happened to them (nobody
   * decided on them or was told), else marked outdated, so a rule switched off and on again is no news. By key:
   * `inherited` gives the decision a finding goes on with from the snapshot before it, `carried` who was told about that
   * one and since when it is known, `recurred` the commit that had resolved it,
   * `recurredFiles` the importing files it had just before that. `continued` lists every finding that goes on
   * from the snapshot before; when given, stored findings are brought in line with it too. `byDate`: the last check of
   * this snapshot carried decisions over by date; those stay.
   */
  recordCheck(input: {
    check: IConformanceCheck;
    findings: (ConformanceFinding & { sourceName: string; targetName: string; importCount: number })[];
    inherited: ReadonlyMap<string, FindingDecision>;
    carried?: ReadonlyMap<string, CarriedState>;
    recurred?: ReadonlyMap<string, string>;
    recurredFiles?: ReadonlyMap<string, string[]>;
    continued?: ReadonlySet<string>;
    byDate?: boolean;
  }): Promise<void>;
  /** Null when no commit of the default branch was checked. Without a known default branch, the newest checked commit. */
  head(projectId: string): Promise<CheckedHead | null>;
  /** Null when what the head has can be told. */
  waiting?(projectId: string): Promise<ConformanceWait | null>;
  checksOf(projectId: string, limit?: number): Promise<IConformanceCheck[]>;
  checkOf(projectId: string, snapshotId: string): Promise<IConformanceCheck | null>;
  /** The findings with these keys in every snapshot, outdated ones left out: a problem followed through the history. */
  withKeys(projectId: string, keys: string[]): Promise<IConformanceFinding[]>;
  /** The findings of one snapshot, outdated ones left out. */
  ofSnapshot(projectId: string, snapshotId: string): Promise<IConformanceFinding[]>;
  /** Marks findings as fixed by a commit; returns those that were not resolved before. */
  resolve(projectId: string, findingIds: string[], by: { snapshotId: string; hash: string; date: Date; atMerge?: boolean; branchGone?: boolean }): Promise<IConformanceFinding[]>;
  /** Every finding somebody was asked to fix and no commit has fixed yet. */
  requestedFixes(projectId: string): Promise<IConformanceFinding[]>;
  /** Takes back what a commit had resolved: every key when `keys` is left out. */
  unresolve(projectId: string, bySnapshotId: string, keys?: string[]): Promise<void>;
  /** Requests ended because their commit had left the repository (resolvedBranchGone), and taking that back. */
  endedWithBranch?(projectId: string): Promise<{ id: string; snapshotId: string }[]>;
  reopenEnded?(projectId: string, findingIds: string[]): Promise<void>;
  /** The snapshots some finding is resolved by. */
  resolvers(projectId: string): Promise<string[]>;
  /**
   * Records that a commit did not fix this problem after all: later checks of it leave the problem open. `after`: the
   * snapshots built on it, which the next check looks at again.
   */
  dispute(projectId: string, bySnapshotId: string, key: string, after: string[]): Promise<void>;
  findings(projectId: string, query?: FindingQuery): Promise<IConformanceFinding[]>;
  findById(projectId: string, findingId: string): Promise<IConformanceFinding | null>;
  /** `reopenedAt`, when given, is kept with the finding. */
  setDecision(projectId: string, findingId: string, decision: FindingDecision | null, reopenedAt?: Date | null): Promise<IConformanceFinding | null>;
  /** The same decision (or none) for several findings; returns how many changed. */
  setDecisions(projectId: string, findingIds: string[], decision: FindingDecision | null): Promise<number>;
  /**
   * Takes the problems to tell people about that not everybody was e-mailed about yet, by setting their notifiedAt to
   * `at` in one write, so two runs never e-mail the same finding (BR-34). `claim`: a name no other run has; the time is
   * not one. Returns the findings taken.
   */
  claimUnnotified(projectId: string, at: Date, claim: string): Promise<IConformanceFinding[]>;
  /**
   * Ends a claim: `told` (account ids) have now had every finding of it. `done` false gives the findings back, to be
   * sent to the others next time.
   */
  settleClaim(projectId: string, claim: string, told: string[], done: boolean): Promise<void>;
  /** How many problems to tell people about the bell has not counted yet; counting them is what this does. */
  countNew(projectId: string, at: Date): Promise<number>;
  /** Records that the user has looked at the project's findings now (MSG26). */
  markSeen(projectId: string, userId: string, at: Date): Promise<void>;
  /** Problems to tell people about that are known since the user last looked, per project; projects with none are left out. */
  unreadCounts(userId: string, projectIds: string[]): Promise<Map<string, number>>;
  setExplanation(projectId: string, findingId: string, explanation: FindingExplanation): Promise<IConformanceFinding | null>;
}
