import type { IWorkspaceRepository } from "../../../domain/interfaces/IWorkspaceRepository.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import type { IUserRepository } from "../../../domain/interfaces/IUserRepository.js";
import type {
  IWorkspace,
  IWorkspaceDiagram,
  IWorkspaceRule,
  IWorkspaceDecision,
} from "../../../domain/entities/Workspace.js";
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "../../../shared/errors/AppError.js";
import { LOCKED_DIAGRAM_MESSAGE, editsLockedDiagram, requestedConfirmation, settleConfirmation } from "../../../domain/architecture/canonical.js";
import type { LatestCommitLookup } from "../../../domain/interfaces/ILatestCommit.js";
import { settleComponentPaths } from "./SetComponentPathsUseCase.js";

export interface SaveWorkspaceRequest {
  projectId: string;
  expectedRevision?: number;
  diagram: IWorkspaceDiagram;
  rules?: IWorkspaceRule[];
  decisions?: IWorkspaceDecision[];
  userId?: string;
}

/**
 * The whole-workspace save carries ADR text but not provenance: origin, sources and authorship are taken from the stored
 * ADR (sources are only changed through the ADR endpoints, which verify them). A status change is added to the history.
 */
function keepProvenance(
  incoming: IWorkspaceDecision[],
  stored: IWorkspaceDecision[],
  userId?: string,
): IWorkspaceDecision[] {
  const byId = new Map(stored.map((d) => [d.id, d]));
  const now = new Date();
  return incoming.map((d) => {
    const before = byId.get(d.id);
    if (!before) {
      return {
        ...d,
        origin: d.origin === "reconstructed" ? "reconstructed" : "recorded",
        sources: [],
        statusHistory: [{ status: d.status, at: now, by: userId }],
        createdBy: userId,
        updatedBy: userId,
      };
    }
    const history = before.statusHistory?.length
      ? before.statusHistory
      : [{ status: before.status, at: before.createdAt ?? now }];
    return {
      ...d,
      origin: before.origin ?? "recorded",
      sources: before.sources ?? [],
      statusHistory: d.status === before.status ? history : [...history, { status: d.status, at: now, by: userId }],
      createdBy: before.createdBy,
      updatedBy: userId ?? before.updatedBy,
    };
  });
}

const MAX_COORDINATE = 5000;
/**
 * A box position (CF-10) is kept only as a pair of numbers on the canvas, rounded; anything else is dropped so the
 * default grid applies. Positions are layout, so they never touch the confirmed content (canonical.ts).
 */
export function layoutOnly<T extends { x?: unknown; y?: unknown }>(component: T): T {
  const { x, y, ...rest } = component;
  const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
  if (!ok(x) || !ok(y)) return rest as T;
  const clamp = (v: number) => Math.round(Math.min(Math.max(v, 0), MAX_COORDINATE));
  return { ...rest, x: clamp(x), y: clamp(y) } as T;
}

export class SaveProjectWorkspaceUseCase {
  constructor(
    private readonly workspaceRepository: IWorkspaceRepository,
    private readonly projectRepository: IProjectRepository,
    /** Names the confirmer in the answer, as a read does, so the page shows who confirmed without reloading. */
    private readonly users?: Pick<IUserRepository, "findById">,
    /** Baseline of a confirmation (BR-32); without it a confirmation has no baseline. */
    private readonly latestCommit?: LatestCommitLookup,
    /** Told after every save (the map, rules or decisions changed); not awaited, and its errors never fail the save. */
    private readonly afterSave?: (projectId: string) => Promise<unknown>,
  ) {}

  async execute(req: SaveWorkspaceRequest): Promise<IWorkspace> {
    const { projectId, expectedRevision, diagram, rules, decisions, userId } =
      req;

    if (!projectId) {
      throw new BadRequestError("Workspace ID is required.", "VALIDATION_ERROR");
    }

    if (!diagram || !Array.isArray(diagram.components) || !Array.isArray(diagram.dependencies)) {
      throw new BadRequestError(
        "Invalid diagram payload: components and dependencies arrays are required.",
        "VALIDATION_ERROR",
      );
    }

    const project = await this.projectRepository.findById(projectId);
    if (!project) {
      throw new NotFoundError("Workspace not found.");
    }

    const current = await this.workspaceRepository.findByProjectId(projectId);
    // Path prefixes are checked (BR-27, MSG24) before anything else is decided; components sent without them keep theirs.
    const components = settleComponentPaths(diagram.components, current?.diagram?.components).map(layoutOnly);
    if (editsLockedDiagram(current?.diagram, diagram)) throw new ConflictError(LOCKED_DIAGRAM_MESSAGE, "DIAGRAM_LOCKED");

    // The confirmation is decided here, never copied from the request: see domain/architecture/canonical.ts.
    const request = requestedConfirmation(current?.diagram, diagram);
    if (request === "confirm" && diagram.components.length === 0) {
      throw new BadRequestError("Add at least one component before confirming the diagram.", "VALIDATION_ERROR");
    }
    // A confirmation names the revision it writes, so it is only made against a known revision.
    const baseRevision = expectedRevision ?? (request === "confirm" ? current?.revision ?? 1 : undefined);
    const confirmation = settleConfirmation({
      stored: current?.diagram, incoming: diagram, request, userId, now: new Date(),
      nextRevision: (baseRevision ?? current?.revision ?? 1) + 1,
      baselineCommit: request === "confirm" && this.latestCommit ? await this.latestCommit(projectId) : null,
    });

    try {
      const saved = await this.workspaceRepository.save(
        {
          projectId,
          revision: baseRevision ?? 1,
          diagram: { components, dependencies: diagram.dependencies, revision: diagram.revision, ...confirmation },
          rules: rules ?? [],
          decisions: keepProvenance(decisions ?? [], current?.decisions ?? [], userId),
          updatedBy: userId,
        },
        baseRevision,
      );
      if (this.afterSave) {
        void this.afterSave(projectId).catch(error => console.warn(`[workspace] after-save of project ${projectId} failed:`, error instanceof Error ? error.message : error));
      }

      const by = saved.diagram?.confirmedAt && saved.diagram.confirmedBy && this.users
        ? await this.users.findById(saved.diagram.confirmedBy).catch(() => null)
        : null;
      return { ...saved, diagram: { ...saved.diagram, confirmedByName: by?.name ?? null } };
    } catch (err: any) {
      if (err.isConflict) {
        throw new ConflictError(
          `Workspace revision conflict: expected revision ${err.expectedRevision}, but current revision on server is ${err.currentRevision}. Please reload to avoid overwriting newer changes.`,
          "CONFLICT",
        );
      }
      throw err;
    }
  }
}
