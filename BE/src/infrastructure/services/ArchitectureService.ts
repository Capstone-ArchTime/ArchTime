import { AiCreditService } from "./AiCreditService.js";
import mongoose from "mongoose";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { EvidenceModel } from "../database/models/EvidenceModel.js";
import { ArchitectureReferenceModel } from "../database/models/ArchitectureReferenceModel.js";
import { assessView } from "../../domain/architecture/quality.js";
import type { ReferenceComponent, ViewAssessment } from "../../domain/architecture/quality.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { ArchitectureRefinementModel, type IArchitectureRefinement } from "../database/models/ArchitectureRefinementModel.js";
import { compareGroupings, groupingChanges } from "../../domain/architecture/changes.js";
import { acknowledgements, refinementStatusOf, type RefinementDetail, type RefinementHistoryRow, type RefinementSummary } from "../../domain/architecture/refinement.js";
import { buildView, fileDependencies, graphHash, isAnalyzable, proposeMapping } from "../../domain/architecture/buildView.js";
import { CLUSTER_ALGORITHMS, type ClusterAlgorithm } from "../../domain/architecture/cluster.js";
import { evidenceBasis, groupingAlgorithm } from "../../config/method.js";
import type { MappingComponent, SnapshotGraph } from "../../domain/architecture/buildView.js";
import { compactImpact, diffResolved, fileChangeTotals, IMPACT_LABEL, ownerMapOf, projectImpact, resolveGraph } from "../../domain/architecture/bridge.js";
import type { ImpactProjection, ResolvedGraph } from "../../domain/architecture/bridge.js";
import { planRefinement, refineMapping } from "../../domain/architecture/llm/refine.js";
import { DEFAULT_REFINE_OPTIONS, issueCount } from "../../domain/architecture/llm/types.js";
import type { RefineReceipt } from "../../domain/architecture/llm/types.js";
import type { RefinePreview, ResolvedModel } from "../../domain/architecture/llm/models.js";
import { validateView, validationOptionsFor } from "../../domain/architecture/validate.js";
import { coverageShare, folderDepthFor, folderMapping, identifyArchitecture } from "../../domain/architecture/identify.js";
import type { ArchitectureIdentification } from "../../domain/architecture/identify.js";
import { refineWithCoverage, type RepositorySuitability } from "../../domain/mining/suitability.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { chooseSnapshot, followsTimeline, projectTimeline, timelineInfo } from "./snapshotPolicy.js";
import { EVIDENCE_RULE, matchComponents, trackLineages } from "../../domain/architecture/matching.js";
import type { ComponentMatching, FileMove, Lineage, MatchComponent } from "../../domain/architecture/matching.js";
import { packageChanges } from "../../domain/architecture/packageChanges.js";
import { madeOtherwise, regroupedBetween, type StoredGrouping } from "../../domain/architecture/regrouped.js";
import { evaluateEvolution, UNASSIGNED_COMPONENT } from "../../domain/architecture/evaluation.js";
import { anchorSequence } from "../../domain/architecture/anchored.js";
import type { EvolutionEvaluation } from "../../domain/architecture/evaluation.js";
import type { LlmCapability } from "../llm/runtime.js";
import { LlmModelRegistry } from "../llm/registry.js";
import { LlmRunService } from "./LlmRunService.js";
import { MiningService } from "./MiningService.js";
import { gitRenames } from "./gitRenames.js";
import { groupingState } from "./groupingState.js";
import type { GroupingStep } from "../../domain/mentor/architectureContext.js";
import { baselineStatusOf, sameExtraction, type BaselineStatus } from "../../domain/mining/baseline.js";
import { refineOptionsFromEnv } from "../llm/runtime.js";
import { AiUnavailableError, AppError, BadRequestError, DecisionConflictError, NotFoundError } from "../../shared/errors/AppError.js";
import type {
  ArchitecturePayload, ArchitectureOverviewPayload, MatchedSide, ArchitectureMatchPayload, ArchitecturePackagesPayload, ArchitectureLineagePayload, ArchitectureEvaluationPayload, SnapshotSummary, ArchitectureImpactBase, EvidenceImpactPayload, CommitImpact, CommitImpactsPayload, ArchitectureOptions, EvaluationOptions,
} from "../../domain/architecture/payloads.js";
export type {
  ArchitecturePayload, ArchitectureOverviewPayload, MatchedSide, ArchitectureMatchPayload, ArchitecturePackagesPayload, ArchitectureLineagePayload, ArchitectureEvaluationPayload, ArchitectureImpactBase, EvidenceImpactPayload, CommitImpact, CommitImpactsPayload, ArchitectureOptions, EvaluationOptions,
};

// Clustering runs in the request: it takes a few tens of milliseconds for typical repositories, so it only needs a size
// guard. Asking a model takes much longer and runs as a background job (see ArchitectureJob).
const MAX_FILES = 20_000;
/** Snapshots followed by a lineage request (the most recent ones that have components). */
const MAX_LINEAGE_SNAPSHOTS = 60;
/**
 * A lineage request asks Git for no further list of moved files after this time: with a full window that is 59 lists, and
 * the page gives up after 15 seconds. Lists already read are kept, so the next request gets further.
 */
const LINEAGE_RENAMES_MS = 4_000;
/** What groupingOf reads of a snapshot. The edges are only for one mined before its graph's hash was kept. */
const GROUPING_FIELDS = "extractor graphHash createdAt nodes.id edges.source edges.target";
/** What groupingOf reads of a stored grouping. */
const GROUPED_BY = "snapshotId generator algorithmVersion graphHash createdAt updatedAt";


type QualityContext = { reference: ReferenceComponent[] | null; previous: { snapshotId: string; components: { id: string; memberIds: string[] }[] } | null };


/** Commits listed by a component-impact request: the most recent ones at or before the viewed snapshot. */
const IMPACT_DEFAULT_LIMIT = 20;
const IMPACT_MAX_LIMIT = 50;
const IMPACT_NOTE =
  "Components are a computed grouping over import edges (an inference, not something the code declares), and the change is derived by comparing two mined snapshots: " +
  "the commit's snapshot and the latest earlier one. Only resolved file-to-file import changes are compared. A renamed file shows as one removal and one addition, " +
  "and a file the commit deleted has no component in the grouping.";


/** Who asked for a refinement and with which model; recorded with the run. */
export interface RefineRunContext {
  /** Registry id; the administrator's default (or the environment's model) when absent. */
  modelId?: string | null;
  userId?: string;
  jobId?: string;
  /** A benchmark run is recorded for comparison only: the project's stored components are left alone. */
  purpose?: "user" | "benchmark";
  benchmarkId?: string;
  /** The operator of a command-line script takes the result as it comes; on the site a person looks at it first. */
  apply?: boolean;
}

/** A refinement as the job reports it. */
export type RefinedPayload = ArchitecturePayload & {
  receipt: RefineReceipt;
  /** The snapshot had components before, and they are as they were. */
  kept: boolean;
};

export class ArchitectureService {
  /** `select` leaves out the node and edge lists for callers that only need the snapshot's identity. */
  /** The snapshot asked for, else the default one (snapshotPolicy.ts: the newest mined commit of the default branch). */
  private static async pickSnapshot(projectId: string, snapshotId?: string, select?: string) {
    const snapshot = await chooseSnapshot(projectId, snapshotId, select);
    if (!snapshot) throw new NotFoundError(snapshotId ? "Snapshot not found" : "This workspace has no mined snapshots yet");
    return snapshot;
  }

  /** What the page can say about the snapshot it shows by default (Q-30); nothing when a snapshot was asked for. */
  private static async timelineOf(projectId: string, snapshotId: string | undefined, snapshot: any) {
    return snapshotId ? {} : { timeline: await timelineInfo(projectId, snapshot) };
  }

  private static toGraph(snapshot: { nodes?: unknown; edges?: unknown }): SnapshotGraph {
    return { nodes: (snapshot.nodes ?? []) as SnapshotGraph["nodes"], edges: (snapshot.edges ?? []) as SnapshotGraph["edges"] };
  }

  /** A snapshot as the research's evaluation names it (unchanged by the product's timeline). */
  private static plainSummary(snapshot: any) {
    return { id: String(snapshot._id), hash: snapshot.hash, title: snapshot.title, date: snapshot.date };
  }

  private static summary(snapshot: any) {
    // onTimeline (review PR3-02): whether the snapshot sits on the default branch's line, from the snapshot itself, so a page
    // never infers it from the lineage's window; absent when mining has not read the line for this snapshot.
    const placed = snapshot.timelineIndex !== undefined;
    return {
      id: String(snapshot._id), hash: snapshot.hash, title: snapshot.title, date: snapshot.date,
      ...(placed ? { onTimeline: typeof snapshot.timelineIndex === "number" && !snapshot.missingSince } : {}),
    };
  }

  /**
   * What a view is compared with: the project's reference architecture and the components of the closest earlier snapshot
   * that has them, unless ArchTime made them in a way that does not compare with `mapping`, the snapshot's own: the number
   * would then measure ArchTime. Without a database (unit tests, scripts) there is nothing to compare with.
   */
  private static async qualityContext(projectId: string, snapshot: any, mapping: any): Promise<QualityContext> {
    if (mongoose.connection.readyState !== 1) return { reference: null, previous: null };
    const [reference, earlier] = await Promise.all([
      ArchitectureReferenceModel.findOne({ projectId }).lean(),
      // On the default branch's line the previous snapshot is the line's; elsewhere the closest earlier one by date (Q-30).
      typeof snapshot.timelineIndex === "number"
        ? SnapshotModel.find({ projectId, missingSince: null, timelineIndex: { $lt: snapshot.timelineIndex } }, { _id: 1 }).sort({ timelineIndex: -1 }).limit(50).lean()
        : SnapshotModel.find({ projectId, date: { $lt: snapshot.date } }, { _id: 1 }).sort({ date: -1 }).limit(50).lean(),
    ]);
    const ids = earlier.map(s => String(s._id));
    const mappings = ids.length ? await ArchitectureMappingModel.find({ projectId, snapshotId: { $in: ids } }).select(`${GROUPED_BY} components`).lean() : [];
    const bySnapshot = new Map(mappings.map(m => [String(m.snapshotId), m]));
    const closest = ids.map(id => bySnapshot.get(id)).find(Boolean);
    const own = closest ? this.groupingOf(snapshot, mapping) : null;
    const before = own ? this.groupingOf(await SnapshotModel.findOne({ _id: closest!.snapshotId, projectId }).select(GROUPING_FIELDS).lean(), closest) : null;
    return {
      reference: reference?.components?.length ? reference.components : null,
      previous: closest && !regroupedBetween(before, own) ? { snapshotId: String(closest.snapshotId), components: closest.components } : null,
    };
  }

  private static async payload(snapshot: any, graph: SnapshotGraph, mapping: any, llm: LlmCapability, context?: QualityContext): Promise<ArchitecturePayload> {
    const view = buildView(
      { projectId: String(snapshot.projectId), snapshotId: String(snapshot._id), title: `${snapshot.title?.split("\n")[0] ?? "Snapshot"} (${snapshot.hash})`, generator: mapping.generator },
      graph,
      mapping.components,
    );
    const { staleness, confirmed } = await groupingState(String(snapshot.projectId), String(snapshot._id), mapping, graph);
    return {
      status: "ready",
      snapshot: this.summary(snapshot),
      view,
      validation: validateView(view, mapping.options),
      mapping: {
        generator: mapping.generator, algorithmVersion: mapping.algorithmVersion, createdAt: mapping.updatedAt ?? mapping.createdAt,
        ...staleness, confirmed: !!confirmed, receipt: mapping.receipt ?? null,
      },
      refinement: await this.latestRefinement(String(snapshot.projectId), String(snapshot._id)),
      llm,
      quality: context ? assessView(view, context) : null,
    };
  }

  public static async get(projectId: string, snapshotId?: string): Promise<ArchitecturePayload> {
    const snapshot = await this.pickSnapshot(projectId, snapshotId);
    const mapping = await ArchitectureMappingModel.findOne({ projectId, snapshotId: String(snapshot._id) }).lean();
    const llm = await LlmModelRegistry.capabilityFor(projectId);
    const timeline = await this.timelineOf(projectId, snapshotId, snapshot);
    if (!mapping) return { status: "missing", snapshot: this.summary(snapshot), view: null, validation: null, mapping: null, refinement: await this.latestRefinement(projectId, String(snapshot._id)), llm, ...timeline };
    return { ...await this.payload(snapshot, this.toGraph(snapshot), mapping, llm, await this.qualityContext(projectId, snapshot, mapping)), ...timeline };
  }

  public static async overview(projectId: string, snapshotId?: string, depthInput?: unknown): Promise<ArchitectureOverviewPayload> {
    const snapshot = await this.pickSnapshot(projectId, snapshotId);
    const graph = this.toGraph(snapshot);
    if (graph.nodes.length > MAX_FILES) throw new BadRequestError(`This snapshot has ${graph.nodes.length} files; the overview is limited to ${MAX_FILES}`);
    const { files, edges } = fileDependencies(graph);
    const depth = clampInt(depthInput, 1, 6, files.length ? folderDepthFor(files) : 1);
    const mapping = files.length ? folderMapping(files, depth) : [];
    const view = mapping.length
      ? buildView({ projectId: String(snapshot.projectId), snapshotId: String(snapshot._id), title: `${snapshot.title?.split("\n")[0] ?? "Snapshot"} (${snapshot.hash})`, generator: "folder" }, graph, mapping)
      : null;
    const identification = identifyArchitecture({ files, edges });
    const project = await ProjectModel.findById(projectId).select("suitability").lean<{ suitability?: RepositorySuitability }>();
    const scanned = project?.suitability ?? null;
    return {
      snapshot: this.summary(snapshot),
      ...(await this.timelineOf(projectId, snapshotId, snapshot)),
      identification,
      suitability: scanned
        ? { ...scanned, scanLevel: scanned.level, level: refineWithCoverage(scanned.level, files.length ? coverageShare(identification.coverage) : null) }
        : null,
      // Folders are the repository's own structure, so the 8-15 component range of a grouping does not apply.
      folder: { depth, view, validation: view ? validateView(view, validationOptionsFor(view)) : null },
    };
  }

  private static async prepare(projectId: string, snapshotId: string | undefined, options: ArchitectureOptions) {
    const snapshot = await this.pickSnapshot(projectId, snapshotId);
    const graph = this.toGraph(snapshot);
    if (graph.nodes.length === 0) throw new BadRequestError("This snapshot has no source files to group");
    if (graph.nodes.length > MAX_FILES) throw new BadRequestError(`This snapshot has ${graph.nodes.length} files; grouping is limited to ${MAX_FILES}`);
    const minComponents = clampInt(options.minComponents, 2, 30, 8);
    const maxComponents = clampInt(options.maxComponents, minComponents, 40, Math.max(15, minComponents));
    const proposal = proposeMapping(graph, { minComponents, maxComponents }, groupingAlgorithm());
    if (proposal.components.length === 0) throw new BadRequestError("No analyzable source files were found in this snapshot");
    return { snapshot, graph, minComponents, maxComponents, components: proposal.components };
  }

  private static async store(projectId: string, snapshot: any, graph: SnapshotGraph, set: Record<string, unknown>) {
    return ArchitectureMappingModel.findOneAndUpdate(
      { projectId, snapshotId: String(snapshot._id) },
      { $set: { algorithmVersion: groupingAlgorithm(), graphHash: graphHash(graph), ...set } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    ).lean();
  }

  /** Stores a grouping where the snapshot has none; one that is there, or was saved in the meantime, is left as it is. */
  private static async storeIfNone(projectId: string, snapshot: any, graph: SnapshotGraph, set: Record<string, unknown>) {
    return ArchitectureMappingModel.findOneAndUpdate(
      { projectId, snapshotId: String(snapshot._id) },
      { $setOnInsert: { algorithmVersion: groupingAlgorithm(), graphHash: graphHash(graph), ...set } },
      // The time of saving is what a proposal is held against (applyRefinement): looking must not move it.
      { upsert: true, new: true, timestamps: false },
    ).lean();
  }

  /** Computes (or recomputes) the grouping for a snapshot with dependency clustering and stores it. */
  public static async generate(projectId: string, snapshotId?: string, options: ArchitectureOptions = {}): Promise<ArchitecturePayload> {
    const { snapshot, graph, minComponents, maxComponents, components } = await this.prepare(projectId, snapshotId, options);
    const mapping = await this.store(projectId, snapshot, graph, { generator: "cluster-only", options: { minComponents, maxComponents }, components, receipt: null });
    return this.payload(snapshot, graph, mapping, await LlmModelRegistry.capabilityFor(projectId), await this.qualityContext(projectId, snapshot, mapping));
  }

  /** What refine() would do with this snapshot and model, by the same rules and the same request; no model is asked. */
  public static async refinePreview(projectId: string, snapshotId?: string, modelId?: string): Promise<RefinePreview> {
    let blocked: RefinePreview["blocked"] = null;
    let resolved: ResolvedModel | null = null;
    try {
      resolved = await LlmModelRegistry.resolveForProject(projectId, modelId, { forUser: true });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      blocked = { code: error.statusCode === 403 ? "MODEL_NOT_ALLOWED" : error instanceof AiUnavailableError && error.reason === "model_unavailable" ? "MODEL_UNAVAILABLE" : "NO_MODEL", message: error.message };
    }
    if (!blocked) {
      try { await AiCreditService.assertAvailable(projectId); if (resolved) await AiCreditService.assertPriced(projectId, resolved); } catch (error) {
        if (!(error instanceof AppError) || error.code !== "AI_CREDIT_EXHAUSTED" && error.code !== "AI_UNPRICED_LIMIT") throw error;
        blocked = { code: error.code, message: error.message };
      }
    }
    const options = { ...DEFAULT_REFINE_OPTIONS, ...(resolved?.options ?? refineOptionsFromEnv()) };
    let grouped: Awaited<ReturnType<typeof ArchitectureService.prepare>> | null = null;
    try { grouped = await this.prepare(projectId, snapshotId, {}); } catch (error) {
      if (!(error instanceof BadRequestError)) throw error;
      blocked = { code: "NO_FILES", message: error.message };
    }
    const { files, edges } = grouped ? fileDependencies(grouped.graph) : { files: [], edges: [] };
    const plan = planRefinement({ files, edges, initial: grouped?.components ?? [] }, options);
    const info = resolved?.client.info;
    return {
      mode: plan.mode, reason: plan.reason ? (plan.reason.kind === "files" ? "file-count" : plan.reason.kind) : null,
      minFiles: options.minComponents * options.minSize, minComponents: options.minComponents,
      files: files.length, maxRefineFiles: options.maxRefineFiles, filesSent: plan.filesSent, clusters: plan.clusters, tokens: plan.tokens,
      sends: ["file-paths", "imports"], sourceCode: false,
      model: info ? { id: resolved!.modelId, name: resolved!.capability.displayName ?? info.model, provider: info.provider, host: info.host, external: info.external } : null,
      blocked,
    };
  }

  /**
   * Same grouping, then asks a model (the one chosen, else the default) to name and refine it. The stored components do not
   * change: an answer that passes verification is kept as a proposal, which a person compares and applies (applyRefinement);
   * one that does not is kept as the record of what went wrong. Only a snapshot without components gets the clustering result,
   * so there is something to show and to compare with. Every run is recorded with its token use,
   * latency, cost and quality so models can be compared (see LlmRunService).
   */
  public static async refine(
    projectId: string,
    snapshotId: string | undefined,
    hooks: { onProgress?: (stage: string, progress: number) => void | Promise<void>; isCancelled?: () => boolean; signal?: AbortSignal } = {},
    options: ArchitectureOptions = {},
    context: RefineRunContext = {},
  ): Promise<RefinedPayload> {
    // FE-17: a space with no AI credit left gets no refinement (benchmarks of administrators are not charged).
    if ((context.purpose ?? "user") === "user") await AiCreditService.assertAvailable(projectId);
    // A benchmark asks the model the administrator named; a user's run uses a model the project's organization allows.
    const resolved = (context.purpose ?? "user") === "user"
      ? await LlmModelRegistry.resolveForProject(projectId, context.modelId, { forUser: false })
      : await LlmModelRegistry.resolve(context.modelId);
    const release = (context.purpose ?? "user") === "user" ? await AiCreditService.holdRun(projectId, resolved) : null;
    try { return await this.refineWith(resolved, projectId, snapshotId, hooks, options, context); }
    finally { await release?.(); }
  }

  /** The run itself, on a model that was chosen and may be asked. */
  private static async refineWith(
    resolved: ResolvedModel, projectId: string, snapshotId: string | undefined,
    hooks: { onProgress?: (stage: string, progress: number) => void | Promise<void>; isCancelled?: () => boolean; signal?: AbortSignal },
    options: ArchitectureOptions, context: RefineRunContext,
  ): Promise<RefinedPayload> {
    const started = Date.now();
    await hooks.onProgress?.("Grouping files by their dependencies", 5);
    const { snapshot, graph, minComponents, maxComponents, components: initial } = await this.prepare(projectId, snapshotId, options);
    const { files, edges } = fileDependencies(graph);
    const refineOptions = { ...resolved.options, minComponents, maxComponents };
    const result = await refineMapping({
      files, edges, initial, client: resolved.client,
      options: refineOptions,
      onProgress: hooks.onProgress, isCancelled: hooks.isCancelled, signal: hooks.signal,
      log: message => console.warn(`[architecture] project ${projectId}: ${message}`),
    });
    const components = result.components as MappingComponent[];
    const view = buildView({ projectId, snapshotId: String(snapshot._id), title: snapshot.title ?? "Snapshot", generator: result.generator }, graph, components);
    const validation = validateView(view, { minComponents, maxComponents });
    const compareWith = await this.qualityContext(projectId, snapshot, { generator: result.generator, algorithmVersion: groupingAlgorithm(), graphHash: graphHash(graph) });
    const assessment = assessView(view, compareWith);
    const receipt: RefineReceipt = { ...result.receipt, modelId: resolved.modelId ?? undefined };
    const run = await LlmRunService.record({
      projectId, snapshotId: String(snapshot._id), userId: context.userId, jobId: context.jobId, purpose: context.purpose ?? "user", benchmarkId: context.benchmarkId,
      model: resolved, receipt, files, edges, initial, components, validation, assessment,
      maxMoveRatio: refineOptions.maxMoveRatio ?? DEFAULT_REFINE_OPTIONS.maxMoveRatio, wallMs: Date.now() - started,
    });
    if (run) { receipt.runId = run.id; receipt.cost = run.cost; }
    const llm = resolved.capability;
    if (context.purpose === "benchmark") {
      return { status: "ready", snapshot: this.summary(snapshot), view, validation, mapping: null, llm, quality: assessment, receipt, kept: false };
    }
    const range = { minComponents, maxComponents };
    const existing = await ArchitectureMappingModel.findOne({ projectId, snapshotId: String(snapshot._id) }).lean();
    const now = new Date();
    const mapping = existing ?? await this.storeIfNone(projectId, snapshot, graph, {
      generator: "cluster-only", options: range, components: initial, receipt: receipt.accepted ? null : receipt, createdAt: now, updatedAt: now,
    });
    const status = refinementStatusOf(receipt);
    const refinement = await ArchitectureRefinementModel.create({
      projectId, snapshotId: String(snapshot._id), status, graphHash: graphHash(graph), algorithmVersion: groupingAlgorithm(),
      basedOn: mapping.updatedAt ?? mapping.createdAt, options: range, receipt, createdBy: context.userId, jobId: context.jobId,
      ...(receipt.accepted ? { components, initial: initial.map(({ id, name, memberIds }) => ({ id, name, memberIds })) } : {}),
    });
    if (status === "pending") {
      await ArchitectureRefinementModel.updateMany(
        { projectId, snapshotId: String(snapshot._id), status: "pending", _id: { $ne: refinement._id } },
        { $set: { status: "superseded", decidedAt: new Date() } },
      );
    }
    if (context.apply && status === "pending") {
      const detail = await this.refinement(projectId, String(refinement._id));
      return { ...await this.applyRefinement(projectId, String(refinement._id), { snapshotId: String(snapshot._id), acknowledge: detail.requires }, context.userId ?? "system"), receipt, kept: false };
    }
    return { ...await this.payload(snapshot, graph, mapping, llm, await this.qualityContext(projectId, snapshot, mapping)), receipt, kept: !!existing };
  }

  private static async latestRefinement(projectId: string, snapshotId: string): Promise<RefinementSummary | null> {
    // Without a database (unit tests, scripts) there is none to read.
    if (mongoose.connection.readyState !== 1) return null;
    const doc = await ArchitectureRefinementModel.findOne({ projectId, snapshotId }).sort({ createdAt: -1, _id: -1 }).select("-components -initial").lean();
    return doc ? this.refinementSummary(doc) : null;
  }

  private static refinementSummary(r: IArchitectureRefinement & { _id: unknown }): RefinementSummary {
    return {
      id: String(r._id), status: r.status, createdAt: r.createdAt, decidedAt: r.decidedAt ?? null, mode: r.receipt.mode, model: r.receipt.model,
      provider: r.receipt.provider, fallback: r.receipt.fallback ?? null, fallbackReason: r.receipt.fallbackReason ?? null,
    };
  }

  /** The refinements of a snapshot, newest first: what each run came to, and who decided nothing about it yet. */
  public static async refinements(projectId: string, snapshotId?: string, limit?: unknown): Promise<RefinementHistoryRow[]> {
    const snapshot = await this.pickSnapshot(projectId, snapshotId, "_id");
    const rows = await ArchitectureRefinementModel.find({ projectId, snapshotId: String(snapshot._id) }).sort({ createdAt: -1, _id: -1 }).limit(clampInt(limit, 1, 100, 20)).select("-components -initial").lean();
    return rows.map(r => ({
      ...this.refinementSummary(r), createdBy: r.createdBy ?? null, accepted: r.receipt.accepted, movedRatio: r.receipt.movedRatio ?? null,
      attempts: r.receipt.attempts.length, issues: r.receipt.attempts.reduce((n, a) => n + issueCount(a.issues), 0),
    }));
  }

  /** What a decision is made on: the refinement, its snapshot as mined now, and the components stored now. */
  private static async decisionOn(projectId: string, id: string) {
    const refinement = await ArchitectureRefinementModel.findOne({ _id: id, projectId }).lean();
    if (!refinement) throw new NotFoundError("Refinement not found");
    const [snapshot, mapping] = await Promise.all([
      SnapshotModel.findOne({ _id: refinement.snapshotId, projectId }).lean(),
      ArchitectureMappingModel.findOne({ projectId, snapshotId: refinement.snapshotId }).lean(),
    ]);
    const graph = snapshot ? this.toGraph(snapshot) : null;
    const blocked: RefinementDetail["blocked"] = !graph || graphHash(graph) !== refinement.graphHash
      ? { code: "SNAPSHOT_CHANGED", message: "This snapshot was mined again and its files or imports are not the ones the AI was given. Refine it again." }
      : !mapping || new Date(mapping.updatedAt ?? mapping.createdAt).getTime() !== new Date(refinement.basedOn).getTime()
        ? { code: "GROUPING_CHANGED", message: "The components of this snapshot were changed after this proposal was made. Refine them again to compare with what is there now." }
        : null;
    return { refinement, snapshot, mapping, graph, blocked };
  }

  /** One refinement in full; while it waits for a decision, also what it would change and what that rests on. */
  public static async refinement(projectId: string, id: string): Promise<RefinementDetail> {
    const { refinement: r, mapping, graph, blocked } = await this.decisionOn(projectId, id);
    const detail: RefinementDetail = {
      id: String(r._id), status: r.status, snapshotId: r.snapshotId, createdAt: r.createdAt, createdBy: r.createdBy ?? null, decidedAt: r.decidedAt ?? null, decidedBy: r.decidedBy ?? null,
      mode: r.receipt.mode, receipt: r.receipt,
      components: r.components?.map(({ id, name, role, description, memberIds }) => ({ id, name, role, description, memberIds })) ?? null,
      audit: null, comparison: null, requires: [], blocked: null,
    };
    if (r.status !== "pending" || !r.components || !r.initial) return detail;
    detail.blocked = blocked;
    if (!graph) return detail;
    const { edges } = fileDependencies(graph);
    detail.audit = groupingChanges(r.initial, r.components, edges);
    if (!mapping) return detail;
    const { confirmed } = await groupingState(projectId, r.snapshotId, mapping, graph);
    const current = { generator: mapping.generator, confirmed: !!confirmed };
    detail.comparison = { ...compareGroupings(mapping.components, r.components, edges), current: { ...current, savedAt: mapping.updatedAt ?? mapping.createdAt, components: mapping.components.length } };
    detail.requires = acknowledgements(current, detail.audit);
    return detail;
  }

  /**
   * Puts a proposal in the place of the stored components, once the person has agreed to all it takes away or leaves open. It
   * has to be for the snapshot they are looking at, that snapshot as it was, and the components they compared it with.
   */
  public static async applyRefinement(projectId: string, id: string, input: { snapshotId?: unknown; acknowledge?: unknown }, userId: string): Promise<ArchitecturePayload> {
    const { refinement: r, snapshot, graph, blocked } = await this.decisionOn(projectId, id);
    if (input.snapshotId !== r.snapshotId) throw new DecisionConflictError("This proposal is for another snapshot than the one shown.", "WRONG_SNAPSHOT");
    if (r.status !== "pending" || !r.components) throw new DecisionConflictError("This refinement does not wait for a decision.", "ALREADY_DECIDED");
    if (blocked) throw new DecisionConflictError(blocked.message, blocked.code);
    const { requires } = await this.refinement(projectId, id);
    const agreed = Array.isArray(input.acknowledge) ? input.acknowledge : [];
    if (requires.some(need => !agreed.includes(need))) throw new DecisionConflictError("Applying this proposal needs your confirmation first.", "CONFIRMATION_REQUIRED", requires);
    // Of all who decide at once, apply or discard, the first takes the decision and the others are told that it was made.
    const decision = { status: "applied" as const, decidedBy: userId, decidedAt: new Date() };
    if (!await ArchitectureRefinementModel.findOneAndUpdate({ _id: r._id, status: "pending" }, { $set: decision }).lean()) throw new DecisionConflictError("This refinement does not wait for a decision.", "ALREADY_DECIDED");
    const release = () => ArchitectureRefinementModel.updateOne({ _id: r._id, ...decision }, { $set: { status: "pending" }, $unset: { decidedBy: 1, decidedAt: 1 } });
    // Only the components it was compared with are replaced; if they were changed in the meantime, the proposal is given back.
    const mapping = await ArchitectureMappingModel.findOneAndUpdate(
      { projectId, snapshotId: r.snapshotId, updatedAt: r.basedOn },
      { $set: { algorithmVersion: r.algorithmVersion, graphHash: r.graphHash, generator: "cluster+llm", options: r.options, components: r.components, receipt: r.receipt } },
      { new: true },
    ).lean().catch(async error => { await release(); throw error; });
    if (!mapping) {
      await release();
      throw new DecisionConflictError("The components of this snapshot were changed in the meantime.", "GROUPING_CHANGED");
    }
    return this.payload(snapshot, graph!, mapping, await LlmModelRegistry.capabilityFor(projectId), await this.qualityContext(projectId, snapshot, mapping));
  }

  /** Keeps the stored components and closes the proposal. */
  public static async discardRefinement(projectId: string, id: string, userId: string): Promise<ArchitecturePayload> {
    const closed = await ArchitectureRefinementModel.findOneAndUpdate({ _id: id, projectId, status: "pending" }, { $set: { status: "discarded", decidedBy: userId, decidedAt: new Date() } }).lean();
    if (closed) return this.get(projectId, closed.snapshotId);
    if (!await ArchitectureRefinementModel.exists({ _id: id, projectId })) throw new NotFoundError("Refinement not found");
    throw new DecisionConflictError("This refinement does not wait for a decision.", "ALREADY_DECIDED");
  }

  /**
   * A stored grouping and its snapshot, as regroupedBetween reads them. Null when there is none, and under the frozen
   * research method (ARCHTIME_METHOD=v1), which compares every pair, as the published results were made.
   */
  private static groupingOf(snapshot: any, mapping: any): StoredGrouping | null {
    if (!snapshot || !mapping || evidenceBasis() === "raw") return null;
    return {
      generator: mapping.generator, algorithmVersion: mapping.algorithmVersion, graphHash: mapping.graphHash, savedAt: mapping.updatedAt ?? mapping.createdAt,
      // Mining again writes the snapshot anew, which sets createdAt; the updates of a scan do not.
      snapshot: { graphHash: snapshot.graphHash ?? graphHash(this.toGraph(snapshot)), readAt: snapshot.createdAt, extractor: snapshot.extractor, nodes: snapshot.nodes ?? [] },
    };
  }

  /** The stored components of a snapshot as they appear in its view, without the unassigned-files bucket. */
  private static matchable(snapshot: any, mapping: any): { components: MatchComponent[]; described: MatchedSide["components"] } {
    const view = buildView(
      { projectId: String(snapshot.projectId), snapshotId: String(snapshot._id), title: snapshot.title ?? "Snapshot", generator: mapping.generator },
      this.toGraph(snapshot),
      mapping.components,
    );
    const kept = view.components.filter(c => c.name !== UNASSIGNED_COMPONENT);
    return {
      components: kept.map(c => ({ id: c.id, name: c.name, memberIds: c.memberIds })),
      described: kept.map(c => ({ id: c.id, name: c.name, role: c.role, files: c.memberIds.length })),
    };
  }

  /**
   * The files Git reads as moved from one snapshot to a later one, or null when they are to be searched by their names: Git
   * cannot say (see gitRenames), or the server runs the frozen research method (ARCHTIME_METHOD=v1), which knows only names.
   */
  private static async gitMoves(projectId: string, earlier: any, later: any): Promise<FileMove[] | null> {
    if (evidenceBasis() === "raw") return null;
    return gitRenames(MiningService.cloneDir(projectId), earlier.fullHash ?? earlier.hash, later.fullHash ?? later.hash);
  }

  /**
   * Which component of one snapshot became which of the other (see domain/architecture/matching.ts). The earlier snapshot
   * by commit date is "before", whichever order the ids come in. Both snapshots need stored components. Files that moved
   * are the ones Git finds in the workspace's clone, else those with the same unique name; `matching.moveSource` says which.
   * A caller that reads only the two sides passes `askGit: false` and does not wait for Git. `regrouped` says that ArchTime
   * made the two groupings in ways that do not compare, so the changes may not come from the code; `regenerate` then names
   * the sides to group again.
   */
  public static async match(projectId: string, firstId: string, secondId: string, { askGit = true }: { askGit?: boolean } = {}): Promise<ArchitectureMatchPayload> {
    const [earlier, later] = await this.pairOf(projectId, firstId, secondId);
    const mappings = await ArchitectureMappingModel.find({ projectId, snapshotId: { $in: [String(earlier._id), String(later._id)] } }).lean();
    const mappingOf = (snapshot: any) => mappings.find(m => String(m.snapshotId) === String(snapshot._id));
    const side = async (snapshot: any) => {
      const mapping = mappingOf(snapshot);
      if (!mapping) throw new BadRequestError(`Snapshot ${snapshot.hash} has no components yet. Generate its architecture first.`);
      const { components, described } = this.matchable(snapshot, mapping);
      const { staleness } = await groupingState(projectId, String(snapshot._id), mapping, this.toGraph(snapshot));
      return { components, info: { snapshot: this.summary(snapshot), ...staleness, components: described } as MatchedSide };
    };
    const a = await side(earlier), b = await side(later);
    // BIZ-03A: groupings computed from graphs read by different extractor versions differ because of the extractor, not
    // only the code. The matching is still given (it compares files), with the flag so the page can say so.
    const extraction = {
      comparable: sameExtraction({ nodes: earlier.nodes ?? [], extractor: (earlier as any).extractor }, { nodes: later.nodes ?? [], extractor: (later as any).extractor }),
      before: (earlier as any).extractor ?? "v1", after: (later as any).extractor ?? "v1",
    };
    const moves = askGit ? await this.gitMoves(projectId, earlier, later) : null;
    const matching: ComponentMatching = { ...matchComponents(a.components, b.components, { evidence: EVIDENCE_RULE, moves }), moveSource: moves ? "git" : "names" };
    const groupings = { before: this.groupingOf(earlier, mappingOf(earlier)), after: this.groupingOf(later, mappingOf(later)) };
    const regrouped = regroupedBetween(groupings.before, groupings.after);
    const regenerate = (["before", "after"] as const).filter(side => regrouped && madeOtherwise(groupings[side]!, groupingAlgorithm()));
    return { before: a.info, after: b.info, regrouped, ...(regrouped ? { regenerate } : {}), extraction, matching };
  }

  /**
   * What changed between two snapshots in the folders of the repository: new, gone, moved, merged or split ones (see
   * domain/architecture/packageChanges.ts). It needs no stored components and no AI, and shows what is too small for them.
   */
  public static async packageChanges(projectId: string, firstId: string, secondId: string): Promise<ArchitecturePackagesPayload> {
    const [earlier, later] = await this.pairOf(projectId, firstId, secondId);
    const files = (snapshot: any) => this.toGraph(snapshot).nodes.map(n => n.id).filter(isAnalyzable);
    // The versions differ in the files they read only for Kotlin, so sameExtraction is asked once more with those files alone;
    // the other differences are in the imports, which no package depends on.
    const alike = (read: (id: string) => boolean) => {
      const graph = (snapshot: any) => ({ nodes: this.toGraph(snapshot).nodes.filter(n => read(n.id)), extractor: snapshot.extractor });
      return sameExtraction(graph(earlier), graph(later));
    };
    const extraction = { comparable: alike(() => true), before: earlier.extractor ?? "v1", after: later.extractor ?? "v1", sameFiles: alike(id => id.endsWith(".kt")) };
    const moves = await this.gitMoves(projectId, earlier, later);
    return { before: this.summary(earlier), after: this.summary(later), extraction, moveSource: moves ? "git" : "names", ...packageChanges(files(earlier), files(later), moves) };
  }

  /** Two snapshots of the project, the earlier one by commit date first. */
  private static async pairOf(projectId: string, firstId: string, secondId: string): Promise<[any, any]> {
    const [first, second] = await Promise.all([
      SnapshotModel.findOne({ _id: firstId, projectId }).lean(),
      SnapshotModel.findOne({ _id: secondId, projectId }).lean(),
    ]);
    if (!first || !second) throw new NotFoundError("One or both snapshots not found in this workspace");
    return new Date(first.date) <= new Date(second.date) ? [first, second] : [second, first];
  }

  /** The most recent snapshots that have stored components, oldest first, with their mappings. */
  private static async mappedSnapshots(projectId: string) {
    const mappings = await ArchitectureMappingModel.find({ projectId }).lean();
    const bySnapshot = new Map(mappings.map(m => [String(m.snapshotId), m]));
    const snapshots = bySnapshot.size
      ? await SnapshotModel.find({ projectId, _id: { $in: [...bySnapshot.keys()] } }).sort({ date: -1 }).limit(MAX_LINEAGE_SNAPSHOTS).lean()
      : [];
    // A full window may hide older snapshots with components (a mapping can outlive its snapshot, so they are counted).
    const truncated = snapshots.length === MAX_LINEAGE_SNAPSHOTS
      && await SnapshotModel.countDocuments({ projectId, _id: { $in: [...bySnapshot.keys()] } }) > MAX_LINEAGE_SNAPSHOTS;
    return { snapshots: snapshots.reverse(), bySnapshot, truncated };
  }

  /**
   * The snapshots with stored components the Architecture Map follows (decision Q-30), never a commit a force-push removed:
   * - once mining read the default branch, those on its first-parent line, in the line's order, so each step is a change
   *   the branch went through; a feature branch's grouping is left out (it stays open and can be compared on its own).
   *   With no grouping on the line yet the lineage is empty: groupings of other branches are never chained instead
   *   (review PR3-01, PR3-03);
   * - before mining read the line, every mapped snapshot still in the repository, by date.
   * The research's evaluation keeps mappedSnapshots (every mapped snapshot by date, as published).
   */
  private static async timelineMappedSnapshots(projectId: string) {
    const mappings = await ArchitectureMappingModel.find({ projectId }).lean();
    const bySnapshot = new Map(mappings.map(m => [String(m.snapshotId), m]));
    const ids = [...bySnapshot.keys()];
    const current = { projectId, _id: { $in: ids }, missingSince: null };
    const onLineFilter = { ...current, timelineIndex: { $type: "number" } };
    const [stored, onLine, line] = await Promise.all([
      ids.length ? SnapshotModel.countDocuments(current) : 0,
      ids.length ? SnapshotModel.countDocuments(onLineFilter) : 0,
      projectTimeline(projectId),
    ]);
    if (!onLine && !line && !(await followsTimeline(projectId))) {
      const snapshots = stored ? await SnapshotModel.find(current).sort({ date: -1 }).limit(MAX_LINEAGE_SNAPSHOTS).lean() : [];
      return { snapshots: snapshots.reverse(), bySnapshot, truncated: stored > MAX_LINEAGE_SNAPSHOTS, timeline: null };
    }
    const snapshots = onLine ? await SnapshotModel.find(onLineFilter).sort({ timelineIndex: -1 }).limit(MAX_LINEAGE_SNAPSHOTS).lean() : [];
    return {
      snapshots: snapshots.reverse(), bySnapshot, truncated: onLine > MAX_LINEAGE_SNAPSHOTS,
      timeline: { basis: "default-branch" as const, branch: line?.branch ?? null, offTimeline: stored - onLine },
    };
  }

  /**
   * How each snapshot's grouping follows from the one before it in the list: the files Git reads as moved (null, once the
   * time for Git runs out, until a later request has read them), and whether ArchTime made the two groupings in ways that do
   * not compare (regroupedBetween).
   */
  private static async stepsOf(projectId: string, snapshots: any[], bySnapshot: Map<string, any>): Promise<GroupingStep[]> {
    const groupings = snapshots.map(s => this.groupingOf(s, bySnapshot.get(String(s?._id))));
    const until = Date.now() + LINEAGE_RENAMES_MS;
    const steps: GroupingStep[] = [];
    for (const [i, later] of snapshots.entries()) {
      const earlier = snapshots[i - 1];
      if (!earlier) { steps.push({ moves: null, regrouped: false }); continue; }
      steps.push({ moves: Date.now() < until ? await this.gitMoves(projectId, earlier, later) : null, regrouped: regroupedBetween(groupings[i - 1], groupings[i]) });
    }
    return steps;
  }

  /** Snapshots named by their id, in the order given, with what stepsOf reads of them and of their stored groupings. */
  private static async groupedSnapshots(projectId: string, snapshotIds: string[]): Promise<{ snapshots: any[]; bySnapshot: Map<string, any> }> {
    const [snapshots, mappings] = await Promise.all([
      SnapshotModel.find({ projectId, _id: { $in: snapshotIds } }).select(`hash fullHash ${GROUPING_FIELDS}`).lean(),
      ArchitectureMappingModel.find({ projectId, snapshotId: { $in: snapshotIds } }).select(GROUPED_BY).lean(),
    ]);
    const byId = new Map(snapshots.map(s => [String(s._id), s]));
    return { snapshots: snapshotIds.map(id => byId.get(id)!), bySnapshot: new Map(mappings.map(m => [String(m.snapshotId), m])) };
  }

  /** stepsOf for snapshots named by their id, in the order given (the mentor's evolution events). */
  public static async groupingSteps(projectId: string, snapshotIds: string[]): Promise<GroupingStep[]> {
    const { snapshots, bySnapshot } = await this.groupedSnapshots(projectId, snapshotIds);
    return this.stepsOf(projectId, snapshots, bySnapshot);
  }

  /** `regrouped` of match() for two snapshots, without comparing them. */
  public static async regrouped(projectId: string, firstId: string, secondId: string): Promise<boolean> {
    const { snapshots: [first, second], bySnapshot } = await this.groupedSnapshots(projectId, [firstId, secondId]);
    return regroupedBetween(this.groupingOf(first, bySnapshot.get(firstId)), this.groupingOf(second, bySnapshot.get(secondId)));
  }

  /**
   * Components followed through the project's snapshots that have them, oldest first, on the default branch's line when
   * mining read it (timelineMappedSnapshots). Each step uses the evidence rule and the moved files of Compare, so the
   * Architecture Map shows the same split, merge and restructuring as Compare does for the same pair (steps left when the
   * time for Git runs out use the file names, until a later request has read them). Between two groupings that ArchTime made
   * in ways that do not compare (regroupedBetween) no change is claimed: ArchTime regrouped the files, not the project.
   */
  public static async lineage(projectId: string): Promise<ArchitectureLineagePayload> {
    const { snapshots, bySnapshot, truncated, timeline } = await this.timelineMappedSnapshots(projectId);
    const steps = await this.stepsOf(projectId, snapshots, bySnapshot);
    const tracked = trackLineages(snapshots.map((s, i) => ({ snapshotId: String(s._id), components: this.matchable(s, bySnapshot.get(String(s._id))).components, moves: steps[i].moves })), { evidence: EVIDENCE_RULE });
    const regroupedAt = new Map(snapshots.map((s, i) => [String(s._id), steps[i].regrouped]));
    return {
      snapshots: snapshots.map(s => this.summary(s)),
      lineages: tracked.lineages,
      byComponent: tracked.byComponent,
      steps: tracked.steps.map(st => {
        const regrouped = regroupedAt.get(st.to);
        return { from: st.from, to: st.to, summary: st.matching.summary, changes: regrouped ? [] : st.matching.changes, ...(regrouped ? { regrouped } : {}) };
      }),
      ...(truncated ? { truncated: { window: MAX_LINEAGE_SNAPSHOTS } } : {}),
      timeline: timeline ?? { basis: "latest-date", branch: null, offTimeline: 0 },
    };
  }

  /**
   * The recovered architecture against the directory baseline over the project's snapshots (see
   * domain/architecture/evaluation.ts): agreement with the reference architecture, stability between snapshots, and the
   * structural changes each one shows.
   */
  public static async evaluation(projectId: string, options: EvaluationOptions = {}): Promise<ArchitectureEvaluationPayload> {
    const [{ snapshots: all, bySnapshot }, reference] = await Promise.all([
      this.mappedSnapshots(projectId),
      ArchitectureReferenceModel.findOne({ projectId }).lean(),
    ]);
    const only = options.snapshotIds?.length ? new Set(options.snapshotIds) : null;
    const snapshots = only ? all.filter(s => only.has(String(s._id))) : all;
    const asMatch = (components: { id: string; name: string; memberIds: string[] }[]): MatchComponent[] =>
      components.map(c => ({ id: c.id, name: c.name, memberIds: c.memberIds }));
    const inputs = snapshots.map(s => {
      const mapping = bySnapshot.get(String(s._id))!;
      const graph = this.toGraph(s);
      const meta = { projectId, snapshotId: String(s._id), title: s.title ?? "Snapshot", generator: mapping.generator };
      const view = buildView(meta, graph, mapping.components);
      const variants: Record<string, MatchComponent[]> = {};
      if (options.clustering) {
        // The deterministic clustering alone, with the component range and the version the stored grouping was made with.
        const range = { minComponents: mapping.options?.minComponents ?? 8, maxComponents: mapping.options?.maxComponents ?? 15 };
        const algorithm = mapping.algorithmVersion in CLUSTER_ALGORITHMS ? mapping.algorithmVersion as ClusterAlgorithm : groupingAlgorithm();
        variants.clustering = asMatch(buildView({ ...meta, generator: "cluster-only" }, graph, proposeMapping(graph, range, algorithm).components).components);
      }
      return {
        snapshotId: String(s._id), components: asMatch(view.components), generator: mapping.generator, variants,
        edges: options.anchored ? fileDependencies(graph).edges : [],
      };
    });
    if (options.anchored) {
      const tolerance = typeof options.anchored === "object" ? options.anchored.tolerance : undefined;
      const anchored = anchorSequence(inputs.map(i => ({ components: i.components, edges: i.edges })), tolerance === undefined ? {} : { tolerance });
      inputs.forEach((input, k) => { input.variants.anchored = anchored[k].components; });
    }
    const result = evaluateEvolution(
      inputs.map(({ snapshotId, components, variants }) => ({ snapshotId, components, variants })),
      { reference: reference?.components ?? null, baseline: options.depth ? { depth: options.depth } : {}, withFiles: options.withFiles ?? false,
        ...(options.noEvidence ? { evidence: null } : {}), ...(options.dominance === undefined ? {} : { dominance: options.dominance }) },
    );
    return {
      ...result,
      snapshots: result.snapshots.map((e, i) => ({ ...e, snapshot: this.plainSummary(snapshots[i]), generator: inputs[i].generator })),
      hasReference: !!reference?.components?.length,
    };
  }

  /**
   * The snapshot a commit's change is measured against: the one mining measured it against (its baseHash, the nearest
   * mined commit on its first-parent line; domain/mining/baseline.ts), so the Architecture Map, the Task page and the
   * evidence counts compare the same two graphs. No baseline when there is none, or when it was read by another extractor
   * version ('incompatible'), and 'unavailable' when mining measured it against a snapshot that is no longer stored, which
   * is not the same as having nothing to compare with. Snapshots counted before baseHash was kept fall back to the latest
   * earlier-dated snapshot (the rule of that time), and say so.
   */
  private static async baselineOf(projectId: string, snapshot: any, select?: string): Promise<{ baseline: any | null; status: BaselineStatus | "unavailable"; rule: "first-parent" | "date-fallback"; baseHash: string | null }> {
    if ((snapshot.baseHash === undefined || snapshot.baseHash === null) && !snapshot.baselineStatus) {
      const q = SnapshotModel.findOne({ projectId, date: { $lt: snapshot.date } }).sort({ date: -1 });
      const baseline = await (select ? q.select(select) : q).lean();
      return { baseline, status: baseline ? "compared" : "none", rule: "date-fallback", baseHash: null };
    }
    const status = baselineStatusOf(snapshot);
    if (status !== "compared") return { baseline: null, status, rule: "first-parent", baseHash: status === "incompatible" ? snapshot.incompatibleBase ?? null : null };
    const q = SnapshotModel.findOne({ projectId, fullHash: snapshot.baseHash });
    const baseline = await (select ? q.select(select) : q).lean();
    return { baseline, status: baseline ? "compared" : "unavailable", rule: "first-parent", baseHash: snapshot.baseHash };
  }

  /**
   * What one commit changed, in components (the bridge from evidence to the Architecture Map; see domain/architecture/bridge.ts).
   * The commit's snapshot is found through evidence.fullHash (or, on older records, evidence.commit == snapshot.hash), and
   * the baseline is the one mining measured it against (baselineOf). The change is projected onto the mapping stored for
   * that snapshot. A snapshot without a mapping is answered with the raw file counts and never grouped here: grouping may
   * call an AI.
   */
  public static async evidenceImpact(projectId: string, evidenceId: string): Promise<EvidenceImpactPayload> {
    // The patch and file list are the heavy parts of an evidence record and are not needed here.
    const evidence = await EvidenceModel.findOne({ _id: evidenceId, projectId }).select("-diffBefore -diffAfter -sourceFiles").lean();
    if (!evidence) throw new NotFoundError("Evidence not found");
    const ev = evidence as any;
    const snapshot = await SnapshotModel.findOne(ev.fullHash ? { projectId, fullHash: ev.fullHash } : { projectId, hash: evidence.commit }).sort({ date: -1 }).lean();
    if (!snapshot) throw new NotFoundError("The snapshot of this commit was not found");
    const [{ baseline, status: baselineStatus, rule: baselineRule, baseHash }, mapping] = await Promise.all([
      this.baselineOf(projectId, snapshot),
      ArchitectureMappingModel.findOne({ projectId, snapshotId: String(snapshot._id) }).lean(),
    ]);
    const graph = this.toGraph(snapshot);
    const diff = diffResolved(baseline ? resolveGraph(this.toGraph(baseline)) : null, resolveGraph(graph));
    const head = {
      label: IMPACT_LABEL as typeof IMPACT_LABEL, note: IMPACT_NOTE,
      evidence: {
        id: String(evidence._id), commit: evidence.commit, title: evidence.changeTitle, date: evidence.date, type: evidence.type, depsAdded: evidence.depsAdded, depsRemoved: evidence.depsRemoved,
        scope: ev.scope ?? null, rangeCommits: ev.rangeCommits ?? null,
      },
      snapshot: this.summary(snapshot), baseline: baseline ? this.summary(baseline) : null,
      hasBaseline: diff.hasBaseline, baselineStatus, baselineRule, baseHash, fileChanges: fileChangeTotals(diff),
    };
    if (!mapping) {
      return { ...head, grouped: false, reason: "This commit has not been grouped into components yet. Open it in the Architecture Map and group its files." };
    }
    const { label: _label, hasBaseline: _hasBaseline, fileChanges: _fileChanges, ...rest } = projectImpact(diff, ownerMapOf(mapping.components));
    const { staleness } = await groupingState(projectId, String(snapshot._id), mapping, graph);
    return {
      ...head, grouped: true, ...rest,
      mapping: { generator: mapping.generator, createdAt: (mapping as any).updatedAt ?? (mapping as any).createdAt, ...staleness },
    };
  }

  /**
   * The commits that changed the components of ONE viewed snapshot, newest first (component -> commits). The viewed snapshot's
   * mapping gives the owner map; each of the most recent `limit` evidence records dated at or before the snapshot is turned
   * into a file-level change (its snapshot against its baseline, baselineOf) and projected onto that owner map, so files that
   * no longer exist in the mapping count as unmapped. Without a mapping nothing is computed (grouped: false).
   *
   * Cost: at most `limit` (default 20, max 50) evidence rows read without their patches (served by the { projectId, date }
   * index on evidence, so the query does not scan other projects' documents), one lean query for their snapshots'
   * hashes and dates, one lean baseline lookup per commit, and the node and edge lists of at most 2 x limit snapshots, loaded
   * one at a time. Neighbouring commits share a snapshot, so a run of consecutive commits loads about limit + 1 graphs, and
   * only two resolved graphs are ever held in memory. Nothing is written.
   */
  public static async commitImpacts(projectId: string, snapshotId?: string, limitInput?: unknown): Promise<CommitImpactsPayload> {
    const snapshot = await this.pickSnapshot(projectId, snapshotId, "hash title date projectId");
    const limit = clampInt(limitInput, 1, IMPACT_MAX_LIMIT, IMPACT_DEFAULT_LIMIT);
    const head = { label: IMPACT_LABEL as typeof IMPACT_LABEL, note: IMPACT_NOTE, snapshot: this.summary(snapshot), limit };
    const mapping = await ArchitectureMappingModel.findOne({ projectId, snapshotId: String(snapshot._id) }).lean();
    if (!mapping) {
      return { ...head, grouped: false, reason: "This snapshot has not been grouped into components yet. Open it in the Architecture Map and group its files.", commits: [] };
    }
    const owner = ownerMapOf(mapping.components);
    const evidences = await EvidenceModel.find({ projectId, date: { $lte: snapshot.date } }).sort({ date: -1, _id: -1 }).limit(limit).select("changeTitle commit fullHash date scope rangeCommits baseHash").lean() as any[];
    const hashes = [...new Set(evidences.map(e => e.commit))];
    const snapshots = hashes.length ? await SnapshotModel.find({ projectId, hash: { $in: hashes } }).sort({ date: -1 }).select("hash fullHash date baseHash baselineStatus").lean() as any[] : [];
    const byHash = new Map<string, any>(), byFull = new Map<string, any>();
    for (const s of snapshots) {
      if (!byHash.has(s.hash)) byHash.set(s.hash, s);
      if (s.fullHash) byFull.set(s.fullHash, s);
    }

    // The older commit's snapshot is usually the newer commit's baseline, so the last baseline is kept for the next round.
    let kept: { id: string; graph: ResolvedGraph | null } | null = null;
    const load = async (id: string): Promise<ResolvedGraph | null> => {
      if (kept?.id === id) return kept.graph;
      const row = await SnapshotModel.findOne({ _id: id }).select("nodes edges").lean();
      return row ? resolveGraph(this.toGraph(row)) : null;
    };
    const commits: CommitImpact[] = [];
    let skipped = 0;
    for (const e of evidences) {
      const after = (e.fullHash && byFull.get(e.fullHash)) || byHash.get(e.commit);
      if (!after) { skipped++; continue; }
      const { baseline: base, rule: baselineRule, status: baselineStatus } = await this.baselineOf(projectId, after, "_id");
      const afterGraph = await load(String(after._id));
      const beforeGraph = base ? await load(String(base._id)) : null;
      kept = base ? { id: String(base._id), graph: beforeGraph } : null;
      const comparable = !!afterGraph && !!beforeGraph;
      const projection = projectImpact(diffResolved(comparable ? beforeGraph : null, afterGraph ?? { files: [], pairs: [] }), owner);
      commits.push({
        commit: e.commit, title: e.changeTitle, date: e.date, evidenceId: String(e._id), comparable, baselineRule, baselineStatus,
        scope: e.scope ?? null, rangeCommits: e.rangeCommits ?? null, baseHash: e.baseHash ?? null, ...compactImpact(projection),
      });
    }
    return { ...head, grouped: true, mapping: { generator: mapping.generator, createdAt: (mapping as any).updatedAt ?? (mapping as any).createdAt }, commits, skipped };
  }

  public static async getReference(projectId: string): Promise<ReferenceComponent[]> {
    const ref = await ArchitectureReferenceModel.findOne({ projectId }).lean();
    return ref?.components ?? [];
  }

  public static async saveReference(projectId: string, components: ReferenceComponent[], userId: string): Promise<ReferenceComponent[]> {
    if (!components.length) {
      await ArchitectureReferenceModel.deleteOne({ projectId });
      return [];
    }
    const saved = await ArchitectureReferenceModel.findOneAndUpdate({ projectId }, { $set: { components, updatedBy: userId } }, { upsert: true, new: true }).lean();
    return saved?.components ?? components;
  }
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
