import { apiDownload, apiRequest } from '@/api/client';
import { canonicalStatus, type CanonicalStatus } from './canonical-map.ts';

// Learning paths: written by a workspace's mentors, given to its members, followed step by step.
// Server: BE/src/presentation/routes/onboarding.routes.ts. Design: docs/onboarding-paths-design.md.

export interface TourTarget {
  snapshotId: string;
  level: "containers" | "components" | "flows";
  container?: string;
  type: "overview" | "node" | "edge" | "entry";
  id?: string;
  label: string;
  signature: string;
}
export type StepKind = 'tour' | 'component' | 'commit' | 'adr' | 'question' | 'material';
/** A document to read: an https link, or a file uploaded to ArchTime (PDF, DOCX, PPTX). */
export type MaterialType = 'pdf' | 'docx' | 'pptx' | 'link';
export type Material = { source: 'link' | 'upload'; url?: string; fileId?: string; name: string; type: MaterialType; size?: number };
export type PathStatus = 'draft' | 'published';

/**
 * Whether what a step was written against still holds: its own component or decision changed (outdated), or the commit,
 * component or decision is gone (missing).
 */
export type StepAssessment = { status: 'current' | 'outdated' | 'missing'; issues: { code: string; message: string }[] };
export type StepRevision = { commit: string | null; snapshotId: string | null; workspaceRevision: number | null; pinnedAt: string; fingerprint?: string | null };

/** The answer key (correctIndex, explanation) is only present for mentors, or for a learner who has answered it right. */
export type Question = { prompt: string; options: string[]; correctIndex?: number; explanation?: string };

export type PathStep = {
  tour?: TourTarget;
  material?: Material;
  id: string; kind: StepKind; title: string; body: string;
  componentId?: string; adrId?: string; commitTitle?: string; question?: Question;
  revision: StepRevision; assessment?: StepAssessment;
};
/** Question steps also say how many answers are left (null: no limit) and, once finished, whether it was got right. */
export type StepProgress = { completed: boolean; completedAt: string | null; attempts: number; attemptsLeft?: number | null; correct?: boolean | null };
export type LearnerStep = PathStep & { progress: StepProgress };
export type Progress = { done: number; total: number; percent: number };

/** F2: how a path's questions are scored. null: no pass mark, or no limit on answers. */
export type RevealAnswers = 'after_correct' | 'after_final' | 'never';
export type AssessmentSettings = { passingScore: number | null; maxAttempts: number | null; revealAnswers: RevealAnswers };
/** F2: how a learner did on the questions; passed is null until every question is finished, or without a pass mark. */
export type Score = { questions: number; finished: number; correct: number; score: number | null; passed: boolean | null };
/** F1: the state of a person's path (the list is an assumption until the PO confirms it). */
export type AssignmentState = 'assigned' | 'in_progress' | 'completed' | 'paused';

// ── Learners ──

/** The first step not done yet; null once the path is finished. */
export type NextStep = { id: string; title: string; kind: StepKind; index: number };
export type MyPath = Progress & {
  pathId: string; projectId: string; projectName: string | null; title: string; description: string; assignedAt: string; lastActivityAt: string;
  nextStep: NextStep | null;
  /** F1: the plan version learned (null: given before versions); its state. */
  version?: number | null; state?: AssignmentState;
  /** How they did on the questions (older servers leave it out); 'auto': given on joining the workspace. */
  score?: Score; assignedBy?: 'auto' | 'manual';
};
export type LearnerPath = {
  id: string; projectId: string; title: string; description: string; steps: LearnerStep[];
  version?: number | null; state?: AssignmentState; assessment?: AssessmentSettings;
};
export type AnswerResult = {
  correct: boolean; attempts: number; completed: boolean; correctIndex?: number; explanation?: string; progress: Progress;
  attemptsLeft?: number | null; score?: Score; state?: AssignmentState;
};

// ── Mentors ──

export type PathSummary = {
  id: string; title: string; description: string; status: PathStatus; revision: number; stepCount: number; updatedAt: string;
  assigned: number; finished: number; outdatedSteps: number; missingSteps: number;
  /** F1: the latest published version, and how many people still learn an older one. */
  publishedVersion?: number | null; onOlderVersion?: number;
  /** Given by itself to everyone who joins the workspace, once published. */
  autoAssign?: boolean;
};
export type MentorPath = {
  id: string; projectId: string; title: string; description: string; status: PathStatus; steps: PathStep[]; revision: number; updatedAt: string;
  assessment?: AssessmentSettings; publishedVersion?: number | null; autoAssign?: boolean;
};
export type LearnerProgress = Progress & {
  userId: string; name: string | null; email: string | null; assignedAt: string; lastActivityAt: string;
  /** `correct` of a finished question; servers that leave it out are read through the score. */
  steps: { stepId: string; completed: boolean; completedAt: string | null; attempts: number; correct?: boolean | null }[];
  version?: number | null; state?: AssignmentState; score?: Score; assignedBy?: 'auto' | 'manual';
};
export type PathProgress = {
  path: { id: string; title: string; status: PathStatus; steps: { id: string; kind: StepKind; title: string }[]; publishedVersion?: number | null; assessment?: AssessmentSettings };
  learners: LearnerProgress[];
};

/** F1: what moving a person to a newer version would do to their progress. */
export type MigrationStep = { stepId: string; title: string };
export type MigrationPreview = {
  userId: string; fromVersion: number | null; toVersion: number;
  kept: MigrationStep[]; relearn: MigrationStep[]; added: MigrationStep[]; removed: MigrationStep[];
  progressBefore: Progress; progressAfter: Progress;
};
/** F2: one answer to one question. */
export type AssessmentAttempt = { userId: string; stepId: string; version: number | null; choice: number; correct: boolean; attempt: number; at: string };

/** The body of a create or save request; see payloadFromDraft in onboarding-view.ts. */
export type PathPayload = Record<string, unknown>;

export type { ProjectSummary as ManagedProject } from './project-data';
export type ProjectMember = { userId: string; name: string; email: string; role: string; status: string };

type Envelope<T> = { data?: T };
const data = <T>(body: Envelope<T> | undefined, what: string): T => {
  if (!body?.data || typeof body.data !== 'object') throw new Error(`The server returned an invalid ${what}.`);
  return body.data;
};
const json = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/onboarding-paths`;
const one = (projectId: string, pathId: string) => `${base(projectId)}/${encodeURIComponent(pathId)}`;

// ── Learners ──

export async function getMyPaths(signal?: AbortSignal): Promise<MyPath[]> {
  const d = data(await apiRequest<Envelope<{ paths: MyPath[] }>>('/onboarding/me', { signal }), 'list of learning paths');
  if (!Array.isArray(d.paths)) throw new Error('The server returned an invalid list of learning paths.');
  return d.paths;
}

export async function getLearnerPath(projectId: string, pathId: string, signal?: AbortSignal) {
  const d = data(await apiRequest<Envelope<{ path: LearnerPath; progress: Progress; score?: Score }>>(`${one(projectId, pathId)}/mine`, { signal }), 'learning path');
  if (!d.path || !Array.isArray(d.path.steps)) throw new Error('The server returned an invalid learning path.');
  return d;
}

export async function completeStep(projectId: string, pathId: string, stepId: string): Promise<Progress> {
  return data(await apiRequest<Envelope<{ progress: Progress }>>(`${one(projectId, pathId)}/steps/${encodeURIComponent(stepId)}/complete`, json('POST')), 'progress').progress;
}

/** Marks a step not done, to learn it again; a question is then asked afresh. */
export async function reopenStep(projectId: string, pathId: string, stepId: string): Promise<Progress> {
  return data(await apiRequest<Envelope<{ progress: Progress }>>(`${one(projectId, pathId)}/steps/${encodeURIComponent(stepId)}/complete`, json('DELETE')), 'progress').progress;
}

export async function answerStep(projectId: string, pathId: string, stepId: string, choice: number): Promise<AnswerResult> {
  return data(await apiRequest<Envelope<AnswerResult>>(`${one(projectId, pathId)}/steps/${encodeURIComponent(stepId)}/answer`, json('POST', { choice })), 'answer');
}

// ── Mentors ──

export { getManagedProjects } from './project-data';

export async function listPaths(projectId: string, signal?: AbortSignal): Promise<PathSummary[]> {
  const d = data(await apiRequest<Envelope<{ paths: PathSummary[] }>>(base(projectId), { signal }), 'list of learning paths');
  if (!Array.isArray(d.paths)) throw new Error('The server returned an invalid list of learning paths.');
  return d.paths;
}

export async function getPath(projectId: string, pathId: string, signal?: AbortSignal): Promise<MentorPath> {
  const d = data(await apiRequest<Envelope<{ path: MentorPath }>>(one(projectId, pathId), { signal }), 'learning path');
  if (!d.path || !Array.isArray(d.path.steps)) throw new Error('The server returned an invalid learning path.');
  return d.path;
}

export async function createPath(projectId: string, body: PathPayload): Promise<MentorPath> {
  return data(await apiRequest<Envelope<{ path: MentorPath }>>(base(projectId), json('POST', body)), 'learning path').path;
}

export async function savePath(projectId: string, pathId: string, body: PathPayload): Promise<MentorPath> {
  return data(await apiRequest<Envelope<{ path: MentorPath }>>(one(projectId, pathId), json('PUT', body)), 'learning path').path;
}

export async function deletePath(projectId: string, pathId: string): Promise<void> {
  await apiRequest(one(projectId, pathId), { method: 'DELETE' });
}

export async function getPathProgress(projectId: string, pathId: string, signal?: AbortSignal): Promise<PathProgress> {
  const d = data(await apiRequest<Envelope<PathProgress>>(`${one(projectId, pathId)}/assignments`, { signal }), 'progress');
  if (!Array.isArray(d.learners)) throw new Error('The server returned invalid progress.');
  return d;
}

export async function assignPath(projectId: string, pathId: string, userIds: string[]): Promise<void> {
  await apiRequest(`${one(projectId, pathId)}/assignments`, json('POST', { userIds }));
}

export async function unassignPath(projectId: string, pathId: string, userId: string): Promise<void> {
  await apiRequest(`${one(projectId, pathId)}/assignments/${encodeURIComponent(userId)}`, { method: 'DELETE' });
}

const materials = (projectId: string) => `/projects/${encodeURIComponent(projectId)}/onboarding-materials`;

/** Uploads a document for the steps of this workspace's paths; the server checks its type and size again. */
export async function uploadMaterial(projectId: string, file: File, type: string): Promise<Material> {
  const body = await apiRequest<Envelope<{ material: Material }>>(materials(projectId), {
    method: 'POST', headers: { 'Content-Type': type, 'X-File-Name': encodeURIComponent(file.name) }, body: file,
  }, 120_000);
  const material = data(body, 'uploaded file').material;
  if (!material || typeof material.fileId !== 'string') throw new Error('The server returned an invalid uploaded file.');
  return material;
}

/** An uploaded document; asked for with the session, so only people of the workspace get it. */
export async function downloadMaterial(projectId: string, fileId: string): Promise<{ blob: Blob; filename: string | null }> {
  return apiDownload(`${materials(projectId)}/${encodeURIComponent(fileId)}`, {}, 120_000);
}

/** The document as pages to read here (a PDF, whatever it was uploaded as), for the same people as the file itself. A Word file or a deck is turned into one the first time, which takes a while. */
export async function previewMaterial(projectId: string, fileId: string, signal?: AbortSignal): Promise<Blob> {
  return (await apiDownload(`${materials(projectId)}/${encodeURIComponent(fileId)}/preview`, { signal }, 300_000)).blob;
}

const person = (projectId: string, pathId: string, userId: string) => `${one(projectId, pathId)}/assignments/${encodeURIComponent(userId)}`;

/** F1: what moving the person to the latest version (or `to`) would do; nothing changes yet. */
export async function getMigrationPreview(projectId: string, pathId: string, userId: string, to?: number, signal?: AbortSignal): Promise<MigrationPreview> {
  const query = to ? `?to=${to}` : '';
  return data(await apiRequest<Envelope<{ preview: MigrationPreview }>>(`${person(projectId, pathId, userId)}/migration${query}`, { signal }), 'preview').preview;
}

/** F1: moves the person as previewed; refused (409) if they were moved from `fromVersion` meanwhile. */
export async function migrateLearner(projectId: string, pathId: string, userId: string, fromVersion: number | null, toVersion: number): Promise<void> {
  await apiRequest(`${person(projectId, pathId, userId)}/migration`, json('POST', { fromVersion, toVersion }));
}

/** F1: pauses or resumes the person's path. */
export async function setLearnerState(projectId: string, pathId: string, userId: string, action: 'pause' | 'resume'): Promise<AssignmentState> {
  return data(await apiRequest<Envelope<{ state: AssignmentState }>>(`${person(projectId, pathId, userId)}/state`, json('POST', { action })), 'state').state;
}

/** F2: every answer given on the path, one person's when `userId` is given. */
export async function getAttempts(projectId: string, pathId: string, userId?: string, signal?: AbortSignal): Promise<AssessmentAttempt[]> {
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  const d = data(await apiRequest<Envelope<{ attempts: AssessmentAttempt[] }>>(`${one(projectId, pathId)}/attempts${query}`, { signal }), 'list of attempts');
  if (!Array.isArray(d.attempts)) throw new Error('The server returned an invalid list of attempts.');
  return d.attempts;
}

/** The people who can be given a path: the active members of the workspace, its owner included. */
export async function getAssignableMembers(projectId: string, signal?: AbortSignal): Promise<ProjectMember[]> {
  const d = data(await apiRequest<Envelope<{ members: ProjectMember[] }>>(`/projects/${encodeURIComponent(projectId)}/members`, { signal }), 'list of members');
  if (!Array.isArray(d.members)) throw new Error('The server returned an invalid list of members.');
  return d.members.filter(m => m.status === 'active' && !!m.userId);
}

/** What an ADR rests on: a commit (full hash), a snapshot, an evidence record or an approval request (ids). */
export type DecisionSource = { kind: 'commit' | 'snapshot' | 'evidence' | 'approval'; ref: string; title: string; date?: string; note?: string };
export type WorkspaceDecision = {
  id: string; number: number; title: string; status: string; context: string; decision: string; alternatives: string; consequences: string;
  componentIds: string[]; sources: DecisionSource[];
};
/**
 * Which architecture a workspace's learning paths are written against: the component diagram a manager drew, else the
 * architecture mined from the repository (one snapshot's mapping), else none yet.
 */
export interface ArchitectureBasis {
  source: 'diagram' | 'mined' | 'none';
  workspace: { id: string; name: string };
  snapshot: { id: string; hash: string; version: string; date: string } | null;
}
export interface PathArchitecture extends ArchitectureBasis {
  components: { id: string; name: string; kind: string; description: string; files: number }[];
  dependencies: { id: string; source: string; target: string; label: string }[];
}

export async function getPathArchitecture(projectId: string, signal?: AbortSignal): Promise<PathArchitecture> {
  const body = await apiRequest<{ data?: { architecture?: PathArchitecture } }>(`/projects/${encodeURIComponent(projectId)}/onboarding/architecture`, { signal });
  const a = body?.data?.architecture;
  if (!a || !Array.isArray(a.components)) throw new Error('The server returned an invalid architecture.');
  return a;
}

/** What a step can point at, read from the workspace the path belongs to (anyone who can read the workspace may). */
export type WorkspaceRefs = {
  components: { id: string; name: string; kind: string; description: string }[];
  dependencies: { id: string; source: string; target: string; label: string }[];
  decisions: WorkspaceDecision[];
  /** Whether these components are the canonical map (confirmed by a project manager) or still a draft. */
  canonical?: CanonicalStatus;
  /** Which workspace and which architecture the components come from (absent when the server could not say). */
  architecture?: ArchitectureBasis;
};
type RawWorkspace = { diagram?: { components?: WorkspaceRefs['components']; dependencies?: WorkspaceRefs['dependencies'] } & Record<string, unknown>; decisions?: Partial<WorkspaceDecision>[] };
export async function getWorkspaceRefs(projectId: string, signal?: AbortSignal): Promise<WorkspaceRefs> {
  const [d, architecture] = await Promise.all([
    apiRequest<Envelope<{ workspace?: RawWorkspace }>>(`/projects/${encodeURIComponent(projectId)}/workspace`, { signal }).then(body => data(body, 'workspace')),
    // Older servers have no such route: the drawn diagram is then all there is.
    getPathArchitecture(projectId, signal).catch(() => null),
  ]);
  // Without a drawn diagram, steps point at the architecture mined from the repository.
  const mined = architecture?.source === 'mined';
  return {
    components: mined ? architecture.components.map(({ id, name, kind, description }) => ({ id, name, kind, description })) : d.workspace?.diagram?.components ?? [],
    dependencies: mined ? architecture.dependencies : d.workspace?.diagram?.dependencies ?? [],
    // Older decisions may lack the newer fields; the pages read them as empty.
    decisions: (d.workspace?.decisions ?? []).map(raw => ({
      id: raw.id ?? '', number: raw.number ?? 0, title: raw.title ?? '', status: raw.status ?? '', context: raw.context ?? '', decision: raw.decision ?? '',
      alternatives: raw.alternatives ?? '', consequences: raw.consequences ?? '', componentIds: raw.componentIds ?? [], sources: raw.sources ?? [],
    })),
    canonical: canonicalStatus(d.workspace?.diagram),
    ...(architecture ? { architecture: { source: architecture.source, workspace: architecture.workspace, snapshot: architecture.snapshot } } : {}),
  };
}

/** The mined commits of a workspace, newest first, without their dependency graphs. */
export type CommitChoice = { hash: string; title: string; date: string };
export async function getCommitChoices(projectId: string, signal?: AbortSignal): Promise<CommitChoice[]> {
  const d = data(await apiRequest<Envelope<{ snapshots: { hash: string; fullHash?: string; title: string; date: string; missingSince?: string | null }[] }>>(`/projects/${encodeURIComponent(projectId)}/snapshots?summary=1&page=1&limit=100`, { signal }), 'list of commits');
  if (!Array.isArray(d.snapshots)) throw new Error('The server returned an invalid list of commits.');
  return d.snapshots.filter(s => !s.missingSince).map(s => ({ hash: s.fullHash ?? s.hash, title: s.title.split('\n')[0], date: s.date }));
}
