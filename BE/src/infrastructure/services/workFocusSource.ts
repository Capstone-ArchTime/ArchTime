import { readMaterial, type PreviewLookup } from "./documentExcerpt.js";
import { checkNumbers, numberCorrection, numberGuidance, numbersAsked, numbersBlank, numbersIn, numbersSettled, type NumberEvidence } from "./documentNumbers.js";
import type { MongoMaterialStore } from "../repositories/MongoMaterialStore.js";
import type { ContextBlock, WorkFocusDescriber } from "../../application/use-cases/llm/ProjectChatUseCase.js";
import { explainData } from "../../application/use-cases/conformance/ConformanceUseCases.js";
import type { OnboardingLearningUseCases } from "../../application/use-cases/onboarding/OnboardingLearningUseCases.js";
import type { OnboardingDeps } from "../../application/use-cases/onboarding/OnboardingPorts.js";
import { TaskImpactUseCase } from "../../application/use-cases/tasks/TaskUseCases.js";
import { fileDependencies, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import type { IConformanceRepository } from "../../domain/interfaces/IConformanceRepository.js";
import type { ICommitArchitectureSource, ITaskRepository } from "../../domain/interfaces/ITaskRepository.js";
import type { IWorkspaceRepository } from "../../domain/interfaces/IWorkspaceRepository.js";
import { changeLine, findingFocus, jiraFocus, learningFocus, TASK_COMMITS, type LearnerPath, type LearnerStep } from "../../domain/mentor/workFocus.js";
import type { WorkFocus } from "../../domain/mentor/focus.js";
import { NotFoundError } from "../../shared/errors/AppError.js";
import { chatFocusSource } from "./chatFocusSource.js";
import { chooseSnapshot } from "./snapshotPolicy.js";
import { citableCommits } from "./snapshotViewSource.js";

export interface WorkFocusDependencies {
  materials?: Pick<MongoMaterialStore, "open">;
  /** Gives a source in a Word or PowerPoint file its page, once the file has a preview. */
  previews?: PreviewLookup;
  learning: Pick<OnboardingLearningUseCases, "view">;
  onboarding: Pick<OnboardingDeps, "workspace">;
  workspaces: Pick<IWorkspaceRepository, "findByProjectId">;
  tasks: Pick<ITaskRepository, "listTasks" | "listSprints" | "listLinks">;
  commits: ICommitArchitectureSource;
  findings: Pick<IConformanceRepository, "findById">;
}

/** The extracts, with the check of the numbers an answer takes from them. */
export function withNumbers<T extends { evidence: NumberEvidence[] }>({ evidence, ...found }: T, question: string) {
  return {
    ...found,
    numbers: {
      guidance: numberGuidance(evidence), of: numbersIn,
      asked: (answer: string) => numbersAsked(evidence, question, answer),
      blank: () => numbersBlank(evidence, question),
      check: (answer: string, before?: Parameters<typeof checkNumbers>[3]) => checkNumbers(evidence, question, answer, before),
      settled: (first: string, second: string, issues: ReturnType<typeof checkNumbers>) => numbersSettled(evidence, question, first, second, issues),
      correction: (issues: ReturnType<typeof checkNumbers>) => numberCorrection(issues, evidence, question),
    },
  };
}

/** What the mentor is told about a learning step, a task or a finding. Reads only, and only within the project. */
export function createWorkFocusSource(deps: WorkFocusDependencies): WorkFocusDescriber {
  /** The code of the component a step is about, at the snapshot in view, else the one the step was written against, else the newest. */
  async function componentCode(projectId: string, step: LearnerStep, inView: string | null): Promise<string | null> {
    if (!step.componentId) return null;
    type Graph = { _id: unknown; nodes?: SnapshotGraph["nodes"]; edges?: SnapshotGraph["edges"] };
    const wanted = inView ?? step.revision?.snapshotId;
    const snapshot = (wanted ? await chooseSnapshot<Graph>(projectId, wanted, "nodes edges") : null) ?? await chooseSnapshot<Graph>(projectId, null, "nodes edges");
    if (!snapshot) return null;
    const drawn = (await deps.workspaces.findByProjectId(projectId))?.diagram?.components.find(c => c.id === step.componentId);
    const prefixes = (drawn?.pathPrefixes ?? []).filter(Boolean);
    const files = prefixes.length
      ? fileDependencies({ nodes: snapshot.nodes ?? [], edges: snapshot.edges ?? [] }).files.filter(f => prefixes.some(p => f === p || f.startsWith(`${p}/`)))
      : undefined;
    const found = await chatFocusSource.describe(projectId, { kind: "component", id: step.componentId, name: drawn?.name, files, snapshotId: String(snapshot._id) });
    return found?.found ? found.text.split("\n").slice(1).join("\n") : null;
  }

  async function learning(projectId: string, { pathId = "", id: stepId, fileId: open, scope }: WorkFocus, userId: string, inView: string | null): Promise<ContextBlock> {
    // The learner's own view: 404 unless the path is published and was given to this person, on the version they learn,
    // and without the answer of a question they may not see yet.
    const { path } = await deps.learning.view(projectId, pathId, userId);
    const learner: LearnerPath = path;
    // The file a browser names must be an upload of this version of the path, and of the step it names with it.
    const holds = (s: LearnerStep) => s.kind === "material" && s.material?.source === "upload" && s.material.fileId === open;
    const step = learner.steps.find(s => (!stepId || s.id === stepId) && (!open || holds(s)));
    if (!step) throw new NotFoundError(open ? "This document is not in the learning path you were given." : "This path has no such step.");
    const commit = step.revision?.commit;
    const [{ refs }, cited, code] = await Promise.all([
      deps.onboarding.workspace(projectId),
      citableCommits(projectId, commit ? [commit] : []),
      step.kind === "component" ? componentCode(projectId, step, inView) : null,
    ]);
    // Resolve the attachment from the learner's assigned version only, never a client file identifier.
    const fileId=step.kind==="material" && step.material?.source==="upload" ? step.material.fileId : undefined;
    const store=deps.materials;
    const attachments=learner.steps.flatMap(s=>s.kind==="material" && s.material?.source==="upload" && s.material.fileId ? [{id:s.material.fileId,name:s.material.name ?? s.title}] : []);
    const file=fileId ? { fileId, name: step.material?.name ?? step.title, stepId: step.id, others: new Set(attachments.map(a=>a.id)).size-1, names: [...new Set(attachments.map(a=>a.name))] } : undefined;
    // Only the open document, unless the person asked for the whole path.
    const document=fileId && store ? async (q:string,signal?:AbortSignal,whole=scope==="path")=>withNumbers(await readMaterial(store,projectId,fileId,q,whole ? attachments : [],deps.previews,signal),q) : undefined;
    return { name: step.title, cited, document, ...(document && file ? { file } : {}), ...learningFocus({ path: learner, step, refs, code, changes: cited.evidences.map(changeLine) }) };
  }

  async function jira(projectId: string, key: string): Promise<ContextBlock> {
    const [tasks, sprints, allLinks] = await Promise.all([deps.tasks.listTasks(projectId), deps.tasks.listSprints(projectId), deps.tasks.listLinks(projectId)]);
    const task = tasks.find(t => t.key === key);
    if (!task) throw new NotFoundError("Task not found in this workspace.");
    const links = allLinks.filter(l => l.taskKey === key);
    // The page's own computation, for the newest commits only: each one reads two graphs.
    const newest = links.slice(0, TASK_COMMITS.analyzed);
    const [impact, cited] = await Promise.all([
      new TaskImpactUseCase({ listTasks: async () => [task], listLinks: async () => newest }, deps.commits, deps.workspaces).execute(projectId, key),
      citableCommits(projectId, links.slice(0, TASK_COMMITS.listed).map(l => l.hash)),
    ]);
    return {
      name: task.summary, cited,
      text: jiraFocus({
        task, links, sprint: sprints.find(s => s.sprintId === task.sprintId) ?? null,
        impact: { commits: impact.commits, mapped: !!impact.diagram }, changes: cited.evidences.map(changeLine),
      }),
    };
  }

  async function finding(projectId: string, findingId: string, inView: string | null): Promise<ContextBlock> {
    const found = await deps.findings.findById(projectId, findingId);
    if (!found) throw new NotFoundError("Finding not found.");
    const [workspace, cited] = await Promise.all([
      deps.workspaces.findByProjectId(projectId),
      citableCommits(projectId, [found.snapshotHash, found.resolvedByHash, found.recurredAfter].filter((h): h is string => !!h)),
    ]);
    return { name: `${found.sourceName} → ${found.targetName}`, cited, text: findingFocus({ finding: found, facts: explainData(found, workspace), snapshotId: inView }) };
  }

  return {
    describe(projectId, focus, asker) {
      if (focus.kind === "learning") return learning(projectId, focus, asker.userId, asker.snapshotId);
      if (focus.kind === "jira") return jira(projectId, focus.id);
      return finding(projectId, focus.id, asker.snapshotId);
    },
  };
}
