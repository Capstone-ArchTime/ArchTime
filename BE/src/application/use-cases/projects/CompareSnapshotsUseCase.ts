import mongoose from "mongoose";
import type { ISnapshotRepository } from "../../../domain/interfaces/ISnapshotRepository.js";
import { BadRequestError, NotFoundError } from "../../../shared/errors/AppError.js";
import { diffResolved, resolveGraph } from "../../../domain/architecture/bridge.js";
import { sameExtraction } from "../../../domain/mining/baseline.js";
import type { SnapshotGraph } from "../../../domain/architecture/buildView.js";

/** At most this many resolved pairs are listed each way; the totals always count them all. */
export const RESOLVED_PAIR_CAP = 500;

export class CompareSnapshotsUseCase {
  constructor(private readonly snapshots: ISnapshotRepository) {}

  /** Both snapshots must belong to `projectId`: the route only checked access to that project. */
  public async execute(baseSnapshotId: string, targetSnapshotId: string, projectId: string) {
    if (!mongoose.isValidObjectId(baseSnapshotId) || !mongoose.isValidObjectId(targetSnapshotId)) {
      throw new BadRequestError("Invalid snapshot ID format", "VALIDATION_ERROR");
    }

    const [baseSnapshot, targetSnapshot] = await Promise.all([
      this.snapshots.findInProject(baseSnapshotId, projectId),
      this.snapshots.findInProject(targetSnapshotId, projectId),
    ]);

    if (!baseSnapshot || !targetSnapshot) {
      throw new NotFoundError("One or both snapshots not found in this workspace");
    }

    const baseNodes = baseSnapshot.nodes || [];
    const targetNodes = targetSnapshot.nodes || [];
    const baseEdges = baseSnapshot.edges || [];
    const targetEdges = targetSnapshot.edges || [];

    const baseNodeIds = new Set(baseNodes.map((n) => n.id));
    const targetNodeIds = new Set(targetNodes.map((n) => n.id));

    const nodesAdded = targetNodes.filter((n) => !baseNodeIds.has(n.id));
    const nodesRemoved = baseNodes.filter((n) => !targetNodeIds.has(n.id));
    const nodesUnchanged = targetNodes.filter((n) => baseNodeIds.has(n.id));

    const edgeId = (e: any) => `${e.source}-${e.target}-${e.type}`;
    const baseEdgeIds = new Set(baseEdges.map(edgeId));
    const targetEdgeIds = new Set(targetEdges.map(edgeId));

    const edgesAdded = targetEdges.filter((e) => !baseEdgeIds.has(edgeId(e)));
    const edgesRemoved = baseEdges.filter((e) => !targetEdgeIds.has(edgeId(e)));
    const edgesUnchanged = targetEdges.filter((e) => baseEdgeIds.has(edgeId(e)));

    // BIZ-03: the dependencies the views read (resolved file-to-file imports; packages, unresolved imports, test files and
    // self imports left out), next to the raw edge diff above, which is kept as it was for the change log of raw imports.
    const graph = (s: { nodes?: unknown; edges?: unknown }) => ({ nodes: s.nodes ?? [], edges: s.edges ?? [] }) as SnapshotGraph;
    const files = diffResolved(resolveGraph(graph(baseSnapshot)), resolveGraph(graph(targetSnapshot)));
    // BIZ-03A: two graphs read by different extractor versions (Go imports) do not have comparable dependencies. The file
    // changes are still real; the dependency diff, raw or resolved, is not given as a result (as mining does: ARCH-07).
    const extraction = {
      comparable: sameExtraction(
        { nodes: baseSnapshot.nodes ?? [], extractor: baseSnapshot.extractor }, { nodes: targetSnapshot.nodes ?? [], extractor: targetSnapshot.extractor }),
      base: baseSnapshot.extractor ?? "v1",
      target: targetSnapshot.extractor ?? "v1",
    };
    const resolved = extraction.comparable
      ? {
        comparable: true,
        totals: { pairsAdded: files.addedPairs.length, pairsRemoved: files.removedPairs.length, filesAdded: files.addedFiles.length, filesRemoved: files.removedFiles.length },
        pairsAdded: files.addedPairs.slice(0, RESOLVED_PAIR_CAP),
        pairsRemoved: files.removedPairs.slice(0, RESOLVED_PAIR_CAP),
        cap: RESOLVED_PAIR_CAP,
      }
      : {
        comparable: false,
        reason: "extractor-version" as const,
        totals: { pairsAdded: null, pairsRemoved: null, filesAdded: files.addedFiles.length, filesRemoved: files.removedFiles.length },
        pairsAdded: [], pairsRemoved: [],
        cap: RESOLVED_PAIR_CAP,
      };

    return {
      baseSnapshot,
      targetSnapshot,
      resolved,
      extraction,
      diff: {
        nodesAdded,
        nodesRemoved,
        nodesUnchanged,
        edgesAdded,
        edgesRemoved,
        edgesUnchanged,
      },
    };
  }
}
