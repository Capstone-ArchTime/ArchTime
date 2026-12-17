import type { C4Result, ContainerView, RelationshipEvidence } from "../c4/types.js";

/** A page of evidence: from `offset`, at most `limit` items (all from the offset when absent). */
export interface EvidencePageRequest { offset?: number; limit?: number }

/** The C4 container analysis of a project's snapshots (infrastructure/c4/ContainerAnalysisService.ts). */
export interface IContainerAnalysis {
  /** The C2 view of a snapshot (the default one when none is named): from the cache, else analysed now (or "analyzing"). */
  containers(projectId: string, snapshotId?: string): Promise<C4Result<ContainerView>>;
  /** The evidence behind one relationship (or the unplaced calls of a container) of a snapshot's stored analysis. */
  evidence(projectId: string, relationshipId: string, snapshotId?: string, page?: EvidencePageRequest): Promise<C4Result<RelationshipEvidence[]>>;
  /** Analyses the snapshot again (the stored analysis is replaced only when the new one succeeds). */
  analyze(projectId: string, snapshotId?: string): Promise<C4Result<ContainerView>>;
}
