export interface IWorkspaceComponent {
  id: string;
  name: string;
  kind: string;
  description: string;
  /**
   * Repository paths whose files belong to this component (RF-08, BR-27), normalized by domain/architecture/paths.ts.
   * One prefix belongs to one component; the longest matching prefix decides. Not part of the confirmed content.
   */
  pathPrefixes?: string[];
  /** Where the box is drawn on the component diagram (CF-10). Layout only: not part of the confirmed content. */
  x?: number;
  y?: number;
}

export interface IWorkspaceDependency {
  id: string;
  source: string;
  target: string;
  label: string;
}

export interface IWorkspaceDiagram {
  components: IWorkspaceComponent[];
  dependencies: IWorkspaceDependency[];
  revision: number;
  /** Set by the server only (domain/architecture/canonical.ts): a confirmed diagram is the canonical map. */
  confirmedAt?: Date | null;
  confirmedBy?: string | null;
  /** The workspace revision at which it was confirmed. */
  confirmedRevision?: number | null;
  /** The latest mined commit when it was confirmed; the conformance check covers only later commits (BR-32). */
  baselineCommit?: string | null;
  /** Read-only: the confirmer's name, added when the workspace is read; never stored. */
  confirmedByName?: string | null;
}

export interface IWorkspaceRule {
  id: string;
  name: string;
  source: string;
  target: string;
  constraint: "forbidden" | "required";
  severity: "error" | "warning";
  rationale: string;
  enabled: boolean;
}

export interface IWorkspaceDecision {
  id: string;
  number: number;
  title: string;
  status: "Proposed" | "Accepted" | "Deprecated";
  context: string;
  decision: string;
  alternatives: string;
  consequences: string;
  componentIds: string[];
  /** Recorded: written when the decision was made. Reconstructed: written afterwards from the history. */
  origin: DecisionOrigin;
  /** What the ADR rests on; every entry was checked to exist in this project when it was attached. */
  sources: IDecisionSource[];
  statusHistory: IDecisionStatusChange[];
  createdBy?: string;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type DecisionOrigin = "recorded" | "reconstructed";
export const DECISION_ORIGINS: readonly DecisionOrigin[] = ["recorded", "reconstructed"];

export type DecisionSourceKind = "commit" | "snapshot" | "evidence" | "approval";
export const DECISION_SOURCE_KINDS: readonly DecisionSourceKind[] = ["commit", "snapshot", "evidence", "approval"];

export interface IDecisionSource {
  kind: DecisionSourceKind;
  /** Full commit hash, or the id of the snapshot / evidence / approval request. */
  ref: string;
  /** What the source says, captured when it was attached (commit subject, evidence title, ...). */
  title: string;
  /** For commits, snapshots and evidence: when the change happened. */
  date?: Date;
  note?: string;
}

export interface IDecisionStatusChange {
  status: IWorkspaceDecision["status"];
  at: Date;
  by?: string;
}

export interface IWorkspace {
  id: string;
  projectId: string;
  revision: number;
  diagram: IWorkspaceDiagram;
  rules: IWorkspaceRule[];
  decisions: IWorkspaceDecision[];
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}
