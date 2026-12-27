import type { ReferenceComponent } from "../architecture/quality.js";
import type {
  ArchitectureEvaluationPayload, ArchitectureLineagePayload, ArchitectureMatchPayload, ArchitectureOptions,
  ArchitectureOverviewPayload, ArchitecturePackagesPayload, ArchitecturePayload, CommitImpactsPayload, EvaluationOptions, EvidenceImpactPayload,
} from "../architecture/payloads.js";

/** The architecture of a project's snapshots: views, styles, the people's reference, matching, lineage and evaluation. */
export interface IArchitectureViews {
  get(projectId: string, snapshotId?: string): Promise<ArchitecturePayload>;
  overview(projectId: string, snapshotId?: string, depth?: unknown): Promise<ArchitectureOverviewPayload>;
  generate(projectId: string, snapshotId?: string, options?: ArchitectureOptions): Promise<ArchitecturePayload>;
  getReference(projectId: string): Promise<ReferenceComponent[]>;
  saveReference(projectId: string, components: ReferenceComponent[], userId: string): Promise<ReferenceComponent[]>;
  match(projectId: string, firstId: string, secondId: string): Promise<ArchitectureMatchPayload>;
  packageChanges(projectId: string, firstId: string, secondId: string): Promise<ArchitecturePackagesPayload>;
  evidenceImpact(projectId: string, evidenceId: string): Promise<EvidenceImpactPayload>;
  commitImpacts(projectId: string, snapshotId?: string, limit?: unknown): Promise<CommitImpactsPayload>;
  lineage(projectId: string): Promise<ArchitectureLineagePayload>;
  evaluation(projectId: string, options?: EvaluationOptions): Promise<ArchitectureEvaluationPayload>;
}
