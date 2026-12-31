import type { buildView, StaleReason } from "./buildView.js";
import type { validateView } from "./validate.js";
import type { RefineReceipt } from "./llm/types.js";
import type { RefinementSummary } from "./refinement.js";
import type { LlmCapability } from "./llm/models.js";
import type { ReferenceComponent, ViewAssessment } from "./quality.js";
import type { ArchitectureIdentification } from "./identify.js";
import type { RepositorySuitability } from "../mining/suitability.js";
import type { TimelineInfo } from "../mining/timeline.js";
import type { ComponentMatching, Lineage, MoveSource } from "./matching.js";
import type { PackageChanges } from "./packageChanges.js";
import type { EvolutionEvaluation } from "./evaluation.js";
import type { compactImpact, IMPACT_LABEL, ImpactProjection } from "./bridge.js";

// What the architecture API returns. Moved here from infrastructure/services/ArchitectureService.ts so the application
// layer can name these results without depending on the service; the service re-exports them.

/** Whether a stored grouping may no longer fit its snapshot, and why (infrastructure/services/groupingState.ts: a newer algorithm does not make a confirmed one old). */
export interface Staleness { stale: boolean; staleReasons?: StaleReason[] }

export interface ArchitecturePayload {
  status: "ready" | "missing";
  snapshot: SnapshotSummary | null;
  view: ReturnType<typeof buildView> | null;
  validation: ReturnType<typeof validateView> | null;
  mapping: ({ generator: string; algorithmVersion: string; createdAt: Date; confirmed: boolean; receipt: RefineReceipt | null } & Staleness) | null;
  /** The latest AI refinement of this snapshot, whatever became of it. `mapping.receipt` is that of the components shown. */
  refinement?: RefinementSummary | null;
  /** What the server can do with an AI model, so the UI can offer (or hide) the option and warn when prompts leave the network. */
  llm: LlmCapability;
  /** How meaningful the view is (see domain/architecture/quality.ts): grounding, cycles, layering, balance, and agreement with the reference and the previous snapshot. */
  quality?: ViewAssessment | null;
  /** How the snapshot was chosen when none was asked for (decision Q-30, domain/mining/timeline.ts). */
  timeline?: TimelineInfo;
}

/**
 * What a newcomer needs to understand the architecture at a glance (council feedback CF-02/CF-03): which styles the
 * code shows and why, its layers and how they depend on each other, and the Folder view (FACT) of the same snapshot,
 * which works even before any components have been grouped. Product hints only; never research results.
 */
export interface ArchitectureOverviewPayload {
  snapshot: SnapshotSummary;
  /** How the snapshot was chosen when none was asked for (decision Q-30). */
  timeline?: TimelineInfo;
  identification: ArchitectureIdentification;
  folder: { depth: number; view: ReturnType<typeof buildView> | null; validation: ReturnType<typeof validateView> | null };
  /**
   * CF-04: what ArchTime can show for this repository, from the last scan, with its level refined by this snapshot's
   * dependency coverage (design 06 §6.2); null before the first scan that recorded it.
   */
  suitability: (RepositorySuitability & { scanLevel: RepositorySuitability["level"] }) | null;
}

export interface MatchedSide extends Staleness {
  snapshot: { id: string; hash: string; title: string; date: Date };
  components: { id: string; name: string; role: string; files: number }[];
}

export interface ArchitectureMatchPayload {
  before: MatchedSide; after: MatchedSide; matching: ComponentMatching;
  /** ArchTime made the two groupings in ways that do not compare (regrouped.ts): the changes may not come from the code, and none can be confirmed or rejected. */
  regrouped: boolean;
  /**
   * With `regrouped`: the sides whose components have to be made again before the two compare; the other side can keep its names
   * and its confirmation. Mining again, which `extraction` asks for when it does not compare, can add a side.
   */
  regenerate?: ("before" | "after")[];
  /** Whether both graphs were read alike (domain/mining/baseline.ts sameExtraction); false: groupings differ partly because of the extractor. */
  extraction: { comparable: boolean; before: string; after: string };
}

/** What changed between two snapshots in packages; moveSource says who paired the moved files (MoveSource in matching.ts). */
export type ArchitecturePackagesPayload = PackageChanges & {
  before: SnapshotSummary; after: SnapshotSummary; moveSource: MoveSource;
  /** As in ArchitectureMatchPayload. sameFiles false: Kotlin files may have been read on one side only, so they may only look new or deleted. */
  extraction: ArchitectureMatchPayload["extraction"] & { sameFiles: boolean };
};

export interface ArchitectureLineagePayload {
  snapshots: SnapshotSummary[];
  lineages: Lineage[];
  byComponent: Record<string, Record<string, string>>;
  /** regrouped: ArchTime made the two groupings in ways that do not compare (regrouped.ts), so `changes` is left empty (nothing can be said about the code). */
  steps: { from: string; to: string; summary: ComponentMatching["summary"]; changes: ComponentMatching["changes"]; regrouped?: boolean }[];
  /** Set when older snapshots with components were left out: only the `window` most recent are followed. */
  truncated?: { window: number };
  /**
   * Which snapshots are followed (decision Q-30): the default branch's line ('default-branch', with how many snapshots
   * with components sit off it and are left out), or every one by date before mining read that line ('latest-date').
   */
  timeline?: { basis: "default-branch" | "latest-date"; branch: string | null; offTimeline: number };
}

export interface ArchitectureEvaluationPayload extends Omit<EvolutionEvaluation, "snapshots"> {
  snapshots: (EvolutionEvaluation["snapshots"][number] & { snapshot: { id: string; hash: string; title: string; date: Date }; generator: string })[];
  hasReference: boolean;
}

/** A snapshot as the architecture pages name it; onTimeline (review PR3-02) is absent until mining read the default branch for it. */
export type SnapshotSummary = { id: string; hash: string; title: string; date: Date; onTimeline?: boolean };

export type ArchitectureImpactBase = { label: typeof IMPACT_LABEL; note: string };

export type EvidenceImpactPayload = ArchitectureImpactBase & {
  evidence: {
    id: string; commit: string; title: string; date: Date; type: string; depsAdded: number; depsRemoved: number;
    /** What the change covers (Evidence.scope); null on records written before it was kept. */
    scope: "commit" | "merge" | "range" | null;
    rangeCommits: number | null;
  };
  snapshot: SnapshotSummary;
  /** The snapshot the change was measured against (the one mining used); null when there is none or it is incompatible. */
  baseline: SnapshotSummary | null;
  hasBaseline: boolean;
  /**
   * Why there is or is not a baseline (domain/mining/baseline.ts): compared; none (no earlier snapshot on the commit's line);
   * incompatible (read by another extractor version); unavailable (mining used one that is no longer stored).
   */
  baselineStatus: "compared" | "none" | "incompatible" | "unavailable";
  /** Full hash of that baseline (or of the incompatible one); null when there is none or it was found by date. */
  baseHash: string | null;
  /** first-parent: the baseline mining used; date-fallback: a snapshot counted before that was kept, read by date. */
  baselineRule: "first-parent" | "date-fallback";
  fileChanges: ImpactProjection["fileChanges"];
} & (
  | { grouped: false; reason: string }
  | ({ grouped: true; mapping: { generator: string; createdAt: Date } & Staleness } & Pick<ImpactProjection, "components" | "componentEdges" | "unmappedFiles" | "unmappedPairs">)
);

export type CommitImpact = {
  commit: string; title: string; date: Date; evidenceId: string;
  /** False when the commit's snapshot or its baseline could not be loaded, so nothing could be compared. */
  comparable: boolean;
  /** How the baseline was found, and why there is none (see EvidenceImpactPayload). */
  baselineRule: "first-parent" | "date-fallback";
  baselineStatus: "compared" | "none" | "incompatible" | "unavailable";
  /** What the change covers (Evidence.scope): cumulative over rangeCommits commits for a range; null on older records. */
  scope: "commit" | "merge" | "range" | null;
  rangeCommits: number | null;
  baseHash: string | null;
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
