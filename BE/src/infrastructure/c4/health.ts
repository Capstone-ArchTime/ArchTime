import { projectHealth, type HealthView } from "../../domain/c4/health.js";
import type { ComponentView, C4Result } from "../../domain/c4/types.js";
import { confirmationOf } from "../../domain/architecture/canonical.js";
import { hotspotWindow } from "../../domain/onboarding/guide.js";
import type { IWorkspace } from "../../domain/entities/Workspace.js";
import type { IConformanceFinding } from "../../domain/entities/ConformanceFinding.js";
import { conformanceFingerprint } from "../../application/use-cases/conformance/ConformanceUseCases.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { CommitChangeModel } from "../database/models/CommitChangeModel.js";
import { TaskCommitModel } from "../database/models/TaskModels.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { ConformanceCheckModel, ConformanceFindingModel } from "../database/models/ConformanceModels.js";

type Step = { date: Date; fullHash?: string; timelineIndex?: number; missingSince?: Date };
async function sample(projectId: string, step: Step) {
  const {from,to,days} = hotspotWindow(step.date);
  if (typeof step.timelineIndex !== "number" || step.missingSince) return { days, partial:true, changes:[] };
  const snapshots = await SnapshotModel.find({projectId,missingSince:null,timelineIndex:{$gte:0,$lte:step.timelineIndex},
    date:{$gt:from,$lte:to}}).sort({timelineIndex:-1}).limit(501).select("fullHash").lean<Step[]>();
  const hashes = snapshots.slice(0,500).flatMap(s=>s.fullHash?[s.fullHash]:[]);
  const commits = await CommitChangeModel.find({projectId,hash:{$in:hashes}}).select("files filesTruncated")
    .lean<{files:string[];filesTruncated?:boolean}[]>();
  return {days,partial:commits.length!==snapshots.length || commits.some(c=>c.filesTruncated),changes:commits.map(c=>c.files)};
}

export async function health(projectId:string,snapshotId:string,view:ComponentView):Promise<C4Result<HealthView>> {
  const scope = {projectId,snapshotId};
  const step = await SnapshotModel.findOne({projectId,_id:snapshotId}).select("date fullHash timelineIndex missingSince").lean<Step|null>();
  if (!step) return {status:"unavailable",reason:"snapshot-unavailable"};
  const [workspace,check,tasks,history] = await Promise.all([
    WorkspaceModel.findOne({projectId}).select("diagram rules").lean<Pick<IWorkspace,"diagram"|"rules">|null>(),
    ConformanceCheckModel.findOne(scope).select("fingerprint").lean<{fingerprint:string}|null>(),
    step.fullHash ? TaskCommitModel.find({projectId,fullHash:step.fullHash}).select("taskKey").lean<{taskKey:string}[]>() : [],
    sample(projectId,step)
  ]);
  const current = check && workspace && confirmationOf(workspace.diagram).confirmedAt && check.fingerprint===conformanceFingerprint(workspace);
  const rows = current ? await ConformanceFindingModel.find({...scope,outdated:{$ne:true},resolvedByHash:null,$or:[{decision:null},{"decision.kind":"fix"}]})
    .select("type ruleName severity source target sourceName targetName imports importCount files")
    .lean<(IConformanceFinding & {_id:unknown})[]>() : [];
  const mapped = projectHealth(view,workspace?.diagram?.components??[],rows.map(f=>({...f,id:String(f._id)})),history.changes);
  return {status:"ready",data:{...mapped,containerId:view.container.id,snapshotId,hash:step.fullHash??view.provenance.snapshot.hash,
    check:!check?"unchecked":current?"current":"stale",skipped:rows.length-mapped.findings.length,
    tasks:[...new Set(tasks.map(t=>t.taskKey))],history:{days:history.days,sampled:history.changes.length,partial:history.partial}}};
}
