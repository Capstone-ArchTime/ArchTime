import type { buildView } from "./buildView.js";
import type { validateView } from "./validate.js";
import type { RefineReceipt } from "./llm/types.js";
import type { LlmCapability } from "./llm/models.js";
import type { ReferenceComponent, ViewAssessment } from "./quality.js";
import type { ArchitectureIdentification } from "./identify.js";
import type { RepositorySuitability } from "../mining/suitability.js";
import type { ComponentMatching, Lineage } from "./matching.js";
import type { EvolutionEvaluation } from "./evaluation.js";
import type { compactImpact, IMPACT_LABEL, ImpactProjection } from "./bridge.js";

// What the architecture API returns. Moved here from infrastructure/services/ArchitectureService.ts so the application
// layer can name these results without depending on the service; the service re-exports them.

export interface ArchitecturePayload {
  status: "ready" | "missing";
  snapshot: { id: string; hash: string; title: string; date: Date } | null;
  view: ReturnType<typeof buildView> | null;
  validation: ReturnType<typeof validateView> | null;
  mapping: { generator: string; algorithmVersion: string; createdAt: Date; stale: boolean; receipt: RefineReceipt | null } | null;
  /** What the server can do with an AI model, so the UI can offer (or hide) the option and warn when prompts leave the network. */
  llm: LlmCapability;
  /** How meaningful the view is (see domain/architecture/quality.ts): grounding, cycles, layering, balance, and agreement with the reference and the previous snapshot. */
  quality?: ViewAssessment | null;
}

/**
 * What a newcomer needs to understand the architecture at a glance (council feedback CF-02/CF-03): which styles the
 * code shows and why, its layers and how they depend on each other, and the Folder view (FACT) of the same snapshot,
 * which works even before any components have been grouped. Product hints only; never research results.
 */
export interface ArchitectureOverviewPayload {
  snapshot: { id: string; hash: string; title: string; date: Date };
  identification: ArchitectureIdentification;
  folder: { depth: number; view: ReturnType<typeof buildView> | null; validation: ReturnType<typeof validateView> | null };
  /**
   * CF-04: what ArchTime can show for this repository, from the last scan, with its level refined by this snapshot's
   * dependency coverage (design 06 §6.2); null before the first scan that recorded it.
   */
  suitability: (RepositorySuitability & { scanLevel: RepositorySuitability["level"] }) | null;
}

export interface MatchedSide {
  snapshot: { id: string; hash: string; title: string; date: Date };
  /** The components were grouped from an older version of the snapshot graph or algorithm. */
  stale: boolean;
  components: { id: string; name: string; role: string; files: number }[];
}

export interface ArchitectureMatchPayload { before: MatchedSide; after: MatchedSide; matching: ComponentMatching }

export interface ArchitectureLineagePayload {
  snapshots: { id: string; hash: string; title: string; date: Date }[];
  lineages: Lineage[];
  byComponent: Record<string, Record<string, string>>;
  steps: { from: string; to: string; summary: ComponentMatching["summary"]; changes: ComponentMatching["changes"] }[];
  /** Set when older snapshots with components were left out: only the `window` most recent are followed. */
  truncated?: { window: number };
}

export interface ArchitectureEvaluationPayload extends Omit<EvolutionEvaluation, "snapshots"> {
  snapshots: (EvolutionEvaluation["snapshots"][number] & { snapshot: { id: string; hash: string; title: string; date: Date }; generator: string })[];
  hasReference: boolean;
}

export type SnapshotSummary = { id: string; hash: string; title: string; date: Date };

export type ArchitectureImpactBase = { label: typeof IMPACT_LABEL; note: string };

export type EvidenceImpactPayload = ArchitectureImpactBase & {
  evidence: { id: string; commit: string; title: string; date: Date; type: string; depsAdded: number; depsRemoved: number };
  snapshot: SnapshotSummary;
  /** The snapshot the change was measured against; null for the first mined commit. */
  baseline: SnapshotSummary | null;
  hasBaseline: boolean;
  fileChanges: ImpactProjection["fileChanges"];
} & (
  | { grouped: false; reason: string }
  | ({ grouped: true; mapping: { generator: string; createdAt: Date; stale: boolean } } & Pick<ImpactProjection, "components" | "componentEdges" | "unmappedFiles" | "unmappedPairs">)
);

export type CommitImpact = {
  commit: string; title: string; date: Date; evidenceId: string;
  /** False when the commit's snapshot or the one before it could not be loaded, so nothing could be compared. */
  comparable: boolean;
} & ReturnType<typeof compactImpact>;

export type CommitImpactsPayload = ArchitectureImpactBase & { snapshot: SnapshotSummary; limit: number } & (
  | { grouped: false; reason: string; commits: [] }
  | { grouped: true; mapping: { generator: string; createdAt: Date }; commits: CommitImpact[]; skipped: number }
);

export interface ArchitectureOptions { minComponents?: number; maxComponents?: number }

/** What the evaluation compares (RQ1). By default the stored grouping and the directory baseline. */
export interface EvaluationOptions {
  depth?: number;
  /** Only these snapshots (for example the milestones of an evaluation); by default every snapshot with components. */
  snapshotIds?: string[];
  /** Also measure the deterministic clustering alone (no AI). */
  clustering?: boolean;
  /** Also measure the recovered grouping anchored on the previous snapshot (domain/architecture/anchored.ts). */
  anchored?: boolean | { tolerance?: number };
  /** List the member files of the components in every change (for the RQ1 label sheets). */
  withFiles?: boolean;
  /** Report every regrouping as a structural change (the rule before 14/11/2026), instead of only changes backed by files. */
  noEvidence?: boolean;
  /** Dominance threshold of component matching (matching.ts); default 0.5, the frozen value. Only for sensitivity analysis. */
  dominance?: number;
}
