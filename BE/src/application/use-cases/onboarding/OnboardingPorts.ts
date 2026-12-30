import type { AssignmentState, IAssessmentAttempt, IOnboardingAssignment, IOnboardingPath, IOnboardingStep, IPlanVersion, IStepProgress, OnboardingMaterial } from "../../../domain/entities/OnboardingPath.js";
import type { StepRevision, StepRevisionAssessment } from "../../../domain/onboarding/stepRevision.js";
import type { ReferenceWorkspace } from "../../../domain/onboarding/stepReference.js";

/** What is needed to judge a step: what it points at and the revision it was pinned to. */
export type AssessedStep = Pick<IOnboardingStep, "kind" | "componentId" | "adrId" | "revision">;

export type NewPath = Omit<IOnboardingPath, "id" | "createdAt" | "updatedAt">;
export type PathContent = Pick<IOnboardingPath, "title" | "description" | "status" | "steps" | "updatedBy" | "assessment" | "autoAssign">;
export type NewPlanVersion = Omit<IPlanVersion, "id">;
/** An answer as written: the assignment after it, and `refused` when no attempt was left (nothing was written then). */
export type AnswerResult = IOnboardingAssignment & { refused?: boolean };

/** Where learning paths are kept: MongoOnboardingStores in production, an in-memory stand-in in tests. */
export interface PathStore {
  count(projectId: string): Promise<number>;
  create(path: NewPath): Promise<IOnboardingPath>;
  /** Newest edit first. */
  list(projectId: string, limit: number): Promise<IOnboardingPath[]>;
  find(projectId: string, pathId: string): Promise<IOnboardingPath | null>;
  findMany(pathIds: string[]): Promise<IOnboardingPath[]>;
  /** Writes the content only if the stored revision is still `expectedRevision`, and raises it by one. Null: it was not, or the path is gone. */
  replace(projectId: string, pathId: string, expectedRevision: number, content: PathContent): Promise<IOnboardingPath | null>;
  remove(projectId: string, pathId: string): Promise<boolean>;
  /** Records which steps' writers were told they need attention; neither the revision nor the edit time changes. */
  markAlerted(projectId: string, pathId: string, stepIds: string[]): Promise<void>;
  /** F1: stores a published copy of the path (never changed afterwards) and makes it the path's latest version. */
  publishVersion(version: NewPlanVersion): Promise<IPlanVersion>;
  findVersion(pathId: string, version: number): Promise<IPlanVersion | null>;
  /** Every version of these paths, any order. */
  findVersions(pathIds: string[]): Promise<IPlanVersion[]>;
}

/** Where the paths given to people, and their progress on them, are kept. */
export interface AssignmentStore {
  listByPaths(projectId: string, pathIds: string[]): Promise<IOnboardingAssignment[]>;
  /** One person's assignments, across projects, most recently touched first. */
  listByUser(userId: string, limit: number): Promise<IOnboardingAssignment[]>;
  find(pathId: string, userId: string): Promise<IOnboardingAssignment | null>;
  /** Gives the path (at plan `version`) to the person; giving it again changes nothing, the version they have included. */
  assign(projectId: string, pathId: string, userId: string, assignedBy: string, version?: number | null, auto?: boolean): Promise<void>;
  unassign(pathId: string, userId: string): Promise<boolean>;
  removeByPath(pathId: string): Promise<void>;
  /** Marks the step done. The first time stays: doing it again changes nothing. Null when the person has no such assignment. */
  complete(pathId: string, userId: string, stepId: string, at: Date, version?: number | null): Promise<IOnboardingAssignment | null>;
  /** Makes the step not done again, so it can be learned again; the attempts already made are kept. Null when there is no such assignment. */
  reopen(pathId: string, userId: string, stepId: string): Promise<IOnboardingAssignment | null>;
  /** Counts an answer to a question step, and marks the step done when the answer was right. Null when there is no such assignment. */
  recordAnswer(pathId: string, userId: string, stepId: string, choice: number, correct: boolean, at: Date, options?: AnswerOptions): Promise<AnswerResult | null>;
  /** F1: sets the state, only if it is one of `from` now (or not set yet). Null when it was not, or there is no assignment. */
  setState(pathId: string, userId: string, state: AssignmentState, from: readonly AssignmentState[]): Promise<IOnboardingAssignment | null>;
  /** F1: moves the person to another plan version, only if they are still on `fromVersion`. Null when they were not. */
  migrate(pathId: string, userId: string, fromVersion: number | null, toVersion: number, progress: Record<string, IStepProgress>, state: AssignmentState): Promise<IOnboardingAssignment | null>;
  /** F2: one answer, kept for the mentors. */
  recordAttempt(attempt: IAssessmentAttempt): Promise<void>;
  /** F2: the answers given on a path, oldest first; one person's only when `userId` is given. */
  listAttempts(projectId: string, pathId: string, userId?: string): Promise<IAssessmentAttempt[]>;
}

export interface AnswerOptions {
  /** F2: refuse the answer once this many were given; null or absent: no limit. */
  maxAttempts?: number | null;
  /** F1: the plan version the answer is given on. */
  version?: number | null;
}

export interface WorkspaceFacts {
  /** The canonical map's revision, or null when the workspace has none yet. */
  revision: number | null;
  componentIds: ReadonlySet<string>;
  adrIds: ReadonlySet<string>;
  /** The components, dependencies and decisions a step's fingerprint is taken from. */
  refs: ReferenceWorkspace;
}

/** What the use cases need to know about the rest of the system. */
export interface OnboardingDeps {
  /** Resolves a commit (or, without one, the latest mined snapshot) to the revision a step is written against. */
  pin(projectId: string, commit?: string, snapshotId?: string): Promise<{ revision: StepRevision; title?: string }>;
  /** Whether each step still holds, in the order given: its commit, and the component or decision it is about. */
  assess(projectId: string, steps: AssessedStep[]): Promise<StepRevisionAssessment[]>;
  workspace(projectId: string): Promise<WorkspaceFacts>;
  /** The uploaded files of the project among these ids; one that is missing or another project's is left out. */
  materials?(projectId: string, fileIds: string[]): Promise<Map<string, Pick<OnboardingMaterial, "name" | "type" | "size">>>;
  /** Whether the person belongs to the project now: its owner or an active member. */
  isMember(projectId: string, userId: string): Promise<boolean>;
  people(userIds: string[]): Promise<Map<string, { name: string; email: string }>>;
  projectNames(projectIds: string[]): Promise<Map<string, string>>;
  now(): Date;
}
