import type { SnapshotDescriber } from "../../application/use-cases/llm/ProjectChatUseCase.js";
import type { ChatEvidence, ChatSnapshot } from "../../application/use-cases/llm/ProjectChatContext.js";
import { fileDependencies, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import type { FocusComponent } from "../../domain/mentor/focus.js";
import { snapshotViewText } from "../../domain/mentor/snapshotView.js";
import { changeLine } from "../../domain/mentor/workFocus.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { EvidenceModel } from "../database/models/EvidenceModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";

/** As chatFocusSource: a larger snapshot is not read for a question. */
const MAX_FILES = 20_000;

/** The mined commits among `hashes` that are still in the repository, with their change evidence: what an answer may cite. */
export async function citableCommits(projectId: string, hashes: string[]): Promise<{ snapshots: ChatSnapshot[]; evidences: ChatEvidence[] }> {
  const shorts = [...new Set(hashes.map(h => h.slice(0, 7).toLowerCase()))];
  if (!shorts.length) return { snapshots: [], evidences: [] };
  const snapshots = await SnapshotModel.find({ projectId, hash: { $in: shorts }, missingSince: null }).sort({ date: -1 }).select("-nodes -edges").lean<ChatSnapshot[]>();
  const evidences = snapshots.length
    ? await EvidenceModel.find({ projectId, commit: { $in: snapshots.map(s => s.hash) } }).sort({ date: -1 }).select("-diffBefore -diffAfter").lean<ChatEvidence[]>()
    : [];
  return { snapshots, evidences };
}

/** The snapshot the user is viewing. Any snapshot of the project can be viewed, one that left the repository included. */
export const snapshotViewSource: SnapshotDescriber = {
  async describe(projectId, snapshotId) {
    const snapshot = await SnapshotModel.findOne({ _id: snapshotId, projectId })
      .select("hash version title author date timelineIndex missingSince nodes edges")
      .lean<{ hash: string; version?: string; title: string; author: string; date: Date; timelineIndex?: number | null; missingSince?: Date | null; nodes?: SnapshotGraph["nodes"]; edges?: SnapshotGraph["edges"] } | null>();
    if (!snapshot) return null;
    const { nodes = [], edges = [], ...facts } = snapshot;
    const [mapping, cited] = await Promise.all([
      ArchitectureMappingModel.findOne({ projectId, snapshotId }).select("components").lean<{ components?: FocusComponent[] } | null>(),
      snapshot.missingSince ? { snapshots: [], evidences: [] } : citableCommits(projectId, [snapshot.hash]),
    ]);
    return {
      name: snapshot.hash,
      text: snapshotViewText({
        snapshot: facts, graph: nodes.length > MAX_FILES ? null : fileDependencies({ nodes, edges }),
        components: mapping?.components ?? [], changes: cited.evidences.map(changeLine),
      }),
      cited,
    };
  },
};
