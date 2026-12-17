import mongoose from "mongoose";
import type { C4Result, ContainerView, RelationshipEvidence } from "../../../domain/c4/types.js";
import type { EvidencePageRequest, IContainerAnalysis } from "../../../domain/interfaces/IContainerAnalysis.js";
import { BadRequestError } from "../../../shared/errors/AppError.js";

/** Ids of relationships and evidence are made of lower-case words, digits and - : . _ (see domain/c4/assemble). */
const RELATIONSHIP_ID = /^[a-z0-9][a-z0-9:._-]{0,199}$/;

function snapshotOf(value: unknown): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new BadRequestError("Invalid snapshot ID");
  return value;
}

/** A whole number from a query parameter within [min, max], or undefined when absent. */
function intOf(value: unknown, name: string, min: number, max: number): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : typeof value === "number" ? value : NaN;
  if (!Number.isInteger(n) || n < min || n > max) throw new BadRequestError(`Invalid ${name}`);
  return n;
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

  evidence(projectId: string, relationshipId: string, snapshotId?: unknown, offset?: unknown, limit?: unknown): Promise<C4Result<RelationshipEvidence[]>> {
    if (!RELATIONSHIP_ID.test(relationshipId)) throw new BadRequestError("Invalid relationship ID");
    const page: EvidencePageRequest = {};
    const o = intOf(offset, "offset", 0, 1_000_000);
    const l = intOf(limit, "limit", 1, 2000);
    if (o !== undefined) page.offset = o;
    if (l !== undefined) page.limit = l;
    return this.analysis.evidence(projectId, relationshipId, snapshotOf(snapshotId), page);
  }

  analyze(projectId: string, snapshotId?: unknown): Promise<C4Result<ContainerView>> {
    return this.analysis.analyze(projectId, snapshotOf(snapshotId));
  }

  /** C3 is not built yet: the page says so instead of drawing components it cannot trace. */
  components(): C4Result<never> {
    return { status: "unavailable", reason: "not-built" };
  }
}
