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

export interface IConformanceRepository {
  /**
   * Stores the result of checking one snapshot: findings are upserted by (project, snapshot, key) keeping their decision,
   * explanation and notifiedAt; findings the check no longer produces are removed if nothing happened to them, else
   * marked outdated. By key: `inherited` gives the decision a finding goes on with from the snapshot before it, `told`
   * when that one was e-mailed, `recurred` the commit that had resolved it,
   * `recurredFiles` the importing files it had just before that. `continued` lists every finding that goes on
   * from the snapshot before; when given, stored findings are brought in line with it too.
   */
  recordCheck(input: {
    check: IConformanceCheck;
    findings: (ConformanceFinding & { sourceName: string; targetName: string; importCount: number })[];
    inherited: ReadonlyMap<string, FindingDecision>;
    told?: ReadonlyMap<string, Date>;
    recurred?: ReadonlyMap<string, string>;
    recurredFiles?: ReadonlyMap<string, string[]>;
    continued?: ReadonlySet<string>;
  }): Promise<void>;
  checksOf(projectId: string, limit?: number): Promise<IConformanceCheck[]>;
  checkOf(projectId: string, snapshotId: string): Promise<IConformanceCheck | null>;
  /** The findings with these keys in every snapshot, outdated ones left out: a problem followed through the history. */
  withKeys(projectId: string, keys: string[]): Promise<IConformanceFinding[]>;
  /** The findings of one snapshot, outdated ones left out. */
  ofSnapshot(projectId: string, snapshotId: string): Promise<IConformanceFinding[]>;
  /** Marks findings as fixed by a commit; returns those that were not resolved before. */
  resolve(projectId: string, findingIds: string[], by: { snapshotId: string; hash: string; date: Date }): Promise<IConformanceFinding[]>;
  /** Takes back what a commit had resolved: every key when `keys` is left out. */
  unresolve(projectId: string, bySnapshotId: string, keys?: string[]): Promise<void>;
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
   * Takes the open findings of a project nobody was told about yet, by setting their notifiedAt to `at` in one write, so
   * two runs never e-mail the same finding (BR-34). Returns the findings taken.
   */
  claimUnnotified(projectId: string, at: Date): Promise<IConformanceFinding[]>;
  /** Gives findings taken by claimUnnotified back (the e-mail could not be sent), to be tried again next time. */
  releaseClaim(projectId: string, at: Date): Promise<void>;
  /** Records that the user has looked at the project's findings now (MSG26). */
  markSeen(projectId: string, userId: string, at: Date): Promise<void>;
  /** Open findings found since the user last looked, per project; projects with none are left out. */
  unreadCounts(userId: string, projectIds: string[]): Promise<Map<string, number>>;
  setExplanation(projectId: string, findingId: string, explanation: FindingExplanation): Promise<IConformanceFinding | null>;
}
