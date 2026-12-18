import type { EvidenceQuery } from "../c4/evidencePage.js";
import type { C4Result, ComponentView, ContainerView, FileView, RelationshipEvidence } from "../c4/types.js";

/** A page of evidence: the items of the given statuses that contain `q`, from `offset`, at most `limit` (200 when absent). */
export type EvidencePageRequest = EvidenceQuery;

/** The C4 container analysis of a project's snapshots (infrastructure/c4/ContainerAnalysisService.ts). */
export interface C4TimelineContext {
  branch: string; head: string | null; snapshotId: string; hash: string; baseHash: string | null; timelineIndex: number;
  tasks: { taskKey: string; source: string }[];
  decisions: { id: string; number: number; title: string; status: string; decision: string }[];
  evidence: { id: string; commit: string }[];
  files: string[]; fileScope: "baseline" | "target"; truncated: boolean;
}

export interface IContainerAnalysis {
  health(projectId:string,snapshotId:string,view:ComponentView):Promise<C4Result<import("../c4/health.js").HealthView>>;
  timeline(projectId: string, snapshotId: string): Promise<C4Result<C4TimelineContext>>;
  /** The C2 view of a snapshot (the default one when none is named): from the cache, else analysed now (or "analyzing"). */
  containers(projectId: string, snapshotId?: string): Promise<C4Result<ContainerView>>;
  /** The evidence behind one relationship (or the unplaced calls of a container) of a snapshot's stored analysis. */
  evidence(projectId: string, relationshipId: string, snapshotId?: string, page?: EvidencePageRequest): Promise<C4Result<RelationshipEvidence[]>>;
  /** C3: the components of one container (the snapshot's grouping projected onto its files); C2 is analysed first if needed. */
  components(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<ComponentView>>;
  /** The files of one component of a container, with the imports between them and the container's other files. */
  componentFiles(projectId: string, containerId: string, componentId: string, snapshotId?: string): Promise<C4Result<FileView>>;
  /** Analyses the snapshot again (the stored analysis is replaced only when the new one succeeds). */
  analyze(projectId: string, snapshotId?: string): Promise<C4Result<ContainerView>>;
}
