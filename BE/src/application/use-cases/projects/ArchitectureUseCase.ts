import mongoose from "mongoose";
import type { IAiModelAccess } from "../../../domain/interfaces/IAiModelAccess.js";
import type { IAiRunLog } from "../../../domain/interfaces/IAiRunLog.js";
import type { IArchitectureAiReading } from "../../../domain/interfaces/IArchitectureAiReading.js";
import type { IArchitectureReviews } from "../../../domain/interfaces/IArchitectureReviews.js";
import type { IArchitectureViews } from "../../../domain/interfaces/IArchitectureViews.js";
import type { IMiningJobQueue } from "../../../domain/interfaces/IMiningJobQueue.js";
import type { IProjectLookup } from "../../../domain/interfaces/IProjectLookup.js";
import type { ISystemSettingsRepository } from "../../../domain/interfaces/ISystemSettingsRepository.js";
import { BadRequestError, ForbiddenError } from "../../../shared/errors/AppError.js";
import { loadProject } from "./loadOwnedProject.js";
import { ReferenceBodyError, parseReferenceBody } from "../../../domain/evaluation/referenceExport.js";

function snapshotIdOf(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new BadRequestError("Invalid snapshot ID");
  return value;
}

function modelIdOf(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new BadRequestError("Invalid model ID");
  return value;
}

function refinementIdOf(value: unknown): string {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new BadRequestError("Invalid refinement ID");
  return value;
}

/** The services behind the architecture pages, as ports (see infrastructure/services/architecturePorts.ts). */
export interface ArchitectureDependencies {
  projects: IProjectLookup;
  mining: Pick<IMiningJobQueue, "startAbstract">;
  views: IArchitectureViews;
  aiReading: IArchitectureAiReading;
  reviews: IArchitectureReviews;
  runs: IAiRunLog;
  models: IAiModelAccess;
}

export class ArchitectureUseCase {
  constructor(private readonly settings: ISystemSettingsRepository, private readonly deps: ArchitectureDependencies) {}

  public async get(projectId: string, userId: string, snapshotId?: unknown) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.views.get(projectId, snapshotIdOf(snapshotId));
  }

  /** Styles with their evidence, layers, and the Folder view of a snapshot (read access; works before any grouping). */
  public async overview(projectId: string, userId: string, snapshotId?: unknown, depth?: unknown) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.views.overview(projectId, snapshotIdOf(snapshotId), depth);
  }

  public async generate(projectId: string, userId: string, body: unknown) {
    await loadProject(this.deps.projects, projectId);
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    return this.deps.views.generate(projectId, snapshotIdOf(input.snapshotId), {
      minComponents: input.minComponents as number | undefined,
      maxComponents: input.maxComponents as number | undefined,
    });
  }

  /** What refine() would do and send with this model, before anything is started or charged. */
  public async refinePreview(projectId: string, userId: string, query: { snapshotId?: unknown; modelId?: unknown }) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.views.refinePreview(projectId, snapshotIdOf(query.snapshotId), modelIdOf(query.modelId));
  }

  /** Starts a background job that groups and then refines with the chosen (else the default) AI model. Returns the job id. */
  public async refine(projectId: string, userId: string, body: unknown): Promise<string> {
    await loadProject(this.deps.projects, projectId);
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const snapshotId = snapshotIdOf(input.snapshotId);
    const modelId = modelIdOf(input.modelId);
    if (modelId) {
      const settings = await this.settings.find();
      if (settings && settings.allowUserModelChoice === false) throw new ForbiddenError("Choosing a model is turned off; the default model is used.");
    }
    // Fails here, before queueing, when the model is unknown, turned off, hidden from users or nothing is configured.
    await this.deps.models.resolveForProject(projectId, modelId, { forUser: true });
    return this.deps.mining.startAbstract(projectId, userId, snapshotId, modelId);
  }

  /** The AI refinements of a snapshot, newest first. */
  public async refinements(projectId: string, query: { snapshotId?: unknown; limit?: unknown }) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.views.refinements(projectId, snapshotIdOf(query.snapshotId), query.limit);
  }

  /** One refinement; a proposal with what it would change. */
  public async refinement(projectId: string, refinementId: unknown) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.views.refinement(projectId, refinementIdOf(refinementId));
  }

  /** Applies a proposal, or closes it and keeps the components (write access, checked by the route). */
  public async decideRefinement(projectId: string, userId: string, refinementId: unknown, decision: "apply" | "discard", body?: unknown) {
    await loadProject(this.deps.projects, projectId);
    const id = refinementIdOf(refinementId);
    if (decision === "discard") return this.deps.views.discardRefinement(projectId, id, userId);
    const { snapshotId, acknowledge } = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    return this.deps.views.applyRefinement(projectId, id, { snapshotId, acknowledge }, userId);
  }

  /** The stored AI reading of a snapshot's architectural pattern, or null (read access). */
  public async aiReading(projectId: string, userId: string, snapshotId?: unknown) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.aiReading.get(projectId, snapshotIdOf(snapshotId));
  }

  /**
   * Asks a model on this server's own network which architectural pattern the snapshot follows, checks the answer against
   * the code and stores it (write access, checked by the route). A product hint, never a research result.
   */
  public async readWithAi(projectId: string, userId: string, body: unknown) {
    await loadProject(this.deps.projects, projectId);
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const modelId = modelIdOf(input.modelId);
    if (modelId) {
      const settings = await this.settings.find();
      if (settings && settings.allowUserModelChoice === false) throw new ForbiddenError("Choosing a model is turned off; the default model is used.");
    }
    return this.deps.aiReading.read(projectId, userId, { snapshotId: snapshotIdOf(input.snapshotId), modelId, language: input.language === "vi" ? "vi" : "en" });
  }

  /** The architecture the project's people say it has, used to score views (adjusted Rand index). */
  public async getReference(projectId: string, userId: string) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.views.getReference(projectId);
  }

  /** Body: { components: [{ name, prefixes: [path prefix, ...] }] }; an empty list removes the reference. */
  public async saveReference(projectId: string, userId: string, body: unknown) {
    await loadProject(this.deps.projects, projectId);
    // Limits and checks are shared with the export tool (domain/evaluation/referenceExport.ts), so a reference prepared
    // by `scripts/reference-export.ts` is exactly what this accepts.
    let components;
    try {
      components = parseReferenceBody(body);
    } catch (error) {
      if (error instanceof ReferenceBodyError) throw new BadRequestError(error.message);
      throw error;
    }
    return this.deps.views.saveReference(projectId, components, userId);
  }

  /** Which component of one snapshot became which of another. Query: { baseId, targetId }. */
  /** CF-07: releases and marked milestones, with the managers' confirmations (read access). */
  public async versions(projectId: string) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.reviews.versions(projectId);
  }

  /** CF-07: a manager marks a milestone or confirms a version (project managers only, checked by the route). */
  public async setVersion(projectId: string, userId: string, snapshotId: unknown, body: unknown) {
    await loadProject(this.deps.projects, projectId);
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    return this.deps.reviews.setVersion(projectId, { snapshotId, milestone: input.milestone, confirmed: input.confirmed, note: input.note }, userId);
  }

  /** CF-07: the managers' decisions on the changes between two snapshots (read access). */
  public async changeReviews(projectId: string, query: { before?: unknown; after?: unknown }) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.reviews.reviews(projectId, query.before, query.after);
  }

  /** CF-07: a manager confirms or rejects one detected change (project managers only, checked by the route). */
  public async reviewChange(projectId: string, userId: string, body: unknown) {
    await loadProject(this.deps.projects, projectId);
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    return this.deps.reviews.review(projectId, { before: input.before, after: input.after, changeKey: input.changeKey, status: input.status, note: input.note }, userId);
  }

  public async match(projectId: string, userId: string, query: { baseId?: unknown; targetId?: unknown }) {
    const { baseId, targetId } = await this.pairIn(projectId, query);
    return this.deps.views.match(projectId, baseId, targetId);
  }

  /** What changed between two snapshots in packages: the folders that are new, gone, moved, merged or split. No stored grouping is needed. */
  public async packageChanges(projectId: string, userId: string, query: { baseId?: unknown; targetId?: unknown }) {
    const { baseId, targetId } = await this.pairIn(projectId, query);
    return this.deps.views.packageChanges(projectId, baseId, targetId);
  }

  private async pairIn(projectId: string, query: { baseId?: unknown; targetId?: unknown }) {
    await loadProject(this.deps.projects, projectId);
    const baseId = snapshotIdOf(query.baseId), targetId = snapshotIdOf(query.targetId);
    if (!baseId || !targetId) throw new BadRequestError("Missing required query parameters: baseId, targetId.");
    if (baseId === targetId) throw new BadRequestError("Choose two different snapshots.");
    return { baseId, targetId };
  }

  /** What one commit's evidence changed, in components of its snapshot's grouping (never creates a grouping). */
  public async evidenceImpact(projectId: string, userId: string, evidenceId: unknown) {
    await loadProject(this.deps.projects, projectId);
    if (typeof evidenceId !== "string" || !mongoose.isValidObjectId(evidenceId)) throw new BadRequestError("Invalid evidence ID");
    return this.deps.views.evidenceImpact(projectId, evidenceId);
  }

  /** The commits that changed the components of one snapshot. Query: { snapshotId?, limit? } (limit 1 to 50, default 20). */
  public async commitImpacts(projectId: string, userId: string, query: { snapshotId?: unknown; limit?: unknown }) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.views.commitImpacts(projectId, snapshotIdOf(query.snapshotId), query.limit);
  }

  /** Every component followed through the snapshots that have components. */
  public async lineage(projectId: string, userId: string) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.views.lineage(projectId);
  }

  /** The recovered architecture against the directory baseline over time. Query: { depth? } (folder levels, 1 to 6). */
  public async evaluation(projectId: string, userId: string, query: { depth?: unknown }) {
    await loadProject(this.deps.projects, projectId);
    let depth: number | undefined;
    if (query.depth !== undefined && query.depth !== "") {
      depth = Number(query.depth);
      if (!Number.isInteger(depth) || depth < 1 || depth > 6) throw new BadRequestError("depth must be a whole number from 1 to 6.");
    }
    return this.deps.views.evaluation(projectId, { depth });
  }

  /**
   * The project's AI runs, newest first, with tokens and cost (and quality for the ones that drew an architecture; chat runs have
   * none). Owners and project managers see everyone's. Anyone else who can read the project sees only their own, as in the system
   * overview: AI cost is shown project-wide to the owner and project managers, and a member sees theirs.
   */
  public async runs(projectId: string, userId: string, query: { page?: unknown; limit?: unknown }, seeEveryone = false) {
    await loadProject(this.deps.projects, projectId);
    return this.deps.runs.listForProject(projectId, { page: Number(query.page) || 1, limit: Number(query.limit) || 20, ...(seeEveryone ? {} : { userId }) });
  }
}
