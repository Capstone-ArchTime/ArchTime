import mongoose from "mongoose";
import type { C4Result, ContainerView, RelationshipEvidence } from "../../../domain/c4/types.js";
import type { IContainerAnalysis } from "../../../domain/interfaces/IContainerAnalysis.js";
import { BadRequestError } from "../../../shared/errors/AppError.js";

/** Ids of relationships and evidence are made of lower-case words, digits and - : . _ (see domain/c4/assemble). */
const RELATIONSHIP_ID = /^[a-z0-9][a-z0-9:._-]{0,199}$/;

function snapshotOf(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new BadRequestError("Invalid snapshot ID");
  return value;
}

/**
 * The C4 views of a project (C2 containers now; C3 components next). Who may read or re-run them is decided on the
 * route; this checks the request's ids and passes it to the analysis, which only reads the repository and writes its own cache.
 */
export class C4UseCase {
  constructor(private readonly analysis: IContainerAnalysis) {}

  containers(projectId: string, snapshotId?: unknown): Promise<C4Result<ContainerView>> {
    return this.analysis.containers(projectId, snapshotOf(snapshotId));
  }

  evidence(projectId: string, relationshipId: string, snapshotId?: unknown): Promise<C4Result<RelationshipEvidence[]>> {
    if (!RELATIONSHIP_ID.test(relationshipId)) throw new BadRequestError("Invalid relationship ID");
    return this.analysis.evidence(projectId, relationshipId, snapshotOf(snapshotId));
  }

  analyze(projectId: string, snapshotId?: unknown): Promise<C4Result<ContainerView>> {
    return this.analysis.analyze(projectId, snapshotOf(snapshotId));
  }

  /** C3 is not built yet: the page says so instead of drawing components it cannot trace. */
  components(): C4Result<never> {
    return { status: "unavailable", reason: "not-built" };
  }
}
