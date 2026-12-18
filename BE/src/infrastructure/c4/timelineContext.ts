import type { C4TimelineContext } from "../../domain/interfaces/IContainerAnalysis.js";
import type { C4Result } from "../../domain/c4/types.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { CommitChangeModel } from "../database/models/CommitChangeModel.js";
import { EvidenceModel } from "../database/models/EvidenceModel.js";
import { TaskCommitModel } from "../database/models/TaskModels.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { onTimeline, projectTimeline } from "../services/snapshotPolicy.js";
import type { IWorkspaceDecision } from "../../domain/entities/Workspace.js";

type Step = { fullHash?: string; baseHash?: string; timelineIndex: number };
type Proof = { _id: unknown; commit: string; baseHash?: string; sourceFiles?: string[] };

// Read recorded links only. A task on the target commit does not explain every change in a range.
export async function timelineContext(projectId: string, snapshotId: string): Promise<C4Result<C4TimelineContext>> {
  const timeline = await projectTimeline(projectId);
  if (!timeline?.branch) return { status: "unavailable", reason: "unknown-branch" };
  const step = await SnapshotModel.findOne({ ...onTimeline(projectId), _id: snapshotId })
    .select("fullHash baseHash timelineIndex").lean<Step | null>();
  if (!step?.fullHash) return { status: "unavailable", reason: "off-timeline" };
  const hash = step.fullHash;
  const [tasks, evidence, workspace, change] = await Promise.all([
    TaskCommitModel.find({ projectId, fullHash: hash }).select("taskKey source").lean<{ taskKey: string; source: string }[]>(),
    EvidenceModel.find({ projectId, fullHash: hash }).select("commit baseHash sourceFiles").lean<Proof[]>(),
    WorkspaceModel.findOne({ projectId }).select("decisions.id decisions.number decisions.title decisions.decision decisions.status decisions.sources").lean<{ decisions?: IWorkspaceDecision[] } | null>(),
    CommitChangeModel.findOne({ projectId, hash }).select("files filesTruncated").lean<{ files: string[]; filesTruncated?: boolean } | null>(),
  ]);
  const proofs = evidence.filter(e => step.baseHash && e.baseHash === step.baseHash);
  const decisions = (workspace?.decisions ?? []).filter(d => d.sources?.some(s =>
    (s.kind === "snapshot" && s.ref === snapshotId) || (s.kind === "commit" && s.ref === hash) ||
    (s.kind === "evidence" && proofs.some(e => String(e._id) === s.ref))
  )).map(({ id, number, title, status, decision }) => ({ id, number, title, status, decision }));
  const files = proofs.length ? [...new Set(proofs.flatMap(p => p.sourceFiles ?? []))] : change?.files ?? [];
  return { status: "ready", data: {
    branch: timeline.branch, head: timeline.head, snapshotId, hash, baseHash: step.baseHash ?? null, timelineIndex: step.timelineIndex,
    tasks: tasks.map(({ taskKey, source }) => ({ taskKey, source })), decisions,
    evidence: proofs.map(p => ({ id: String(p._id), commit: p.commit })),
    files: files.slice(0, 150), fileScope: proofs.length ? "baseline" : "target",
    truncated: files.length > 150 || (!proofs.length && !!change?.filesTruncated),
  } };
}
