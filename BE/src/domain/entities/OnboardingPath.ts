import type { StepRevision } from "../onboarding/stepRevision.js";

export const ONBOARDING_STEP_KINDS = ["component", "commit", "adr", "question", "tour", "material"] as const;
export type OnboardingStepKind = (typeof ONBOARDING_STEP_KINDS)[number];

export const ONBOARDING_PATH_STATUSES = ["draft", "published"] as const;
export type OnboardingPathStatus = (typeof ONBOARDING_PATH_STATUSES)[number];

/** A multiple-choice check question. The answer key stays on the server until a learner has answered correctly. */
export interface IOnboardingQuestion {
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface TourTarget {
  snapshotId: string;
  level: "containers" | "components" | "flows";
  container?: string;
  type: "overview" | "node" | "edge" | "entry";
  id?: string;
  label: string;
  signature: string;
}

export const MATERIAL_TYPES = ["pdf", "docx", "pptx", "link"] as const;
export type MaterialType = (typeof MATERIAL_TYPES)[number];

/** A document to read: a file uploaded to the project, or an https address outside ArchTime (never fetched by the server). */
export interface OnboardingMaterial {
  source: "link" | "upload";
  url?: string;
  fileId?: string;
  name: string;
  type: MaterialType;
  /** Bytes, for an uploaded file. */
  size?: number;
}

export interface IOnboardingStep {
  tour?: TourTarget;
  /** kind "material". */
  material?: OnboardingMaterial;
  id: string;
  kind: OnboardingStepKind;
  title: string;
  /** What to read or look at, in the mentor's words. */
  body: string;
  /** kind "component": id of a component in the project's workspace diagram. */
  componentId?: string;
  /** kind "adr": id of a design decision in the project's workspace. */
  adrId?: string;
  /** kind "commit": what the commit was called when the step was written (its hash is in `revision`). */
  commitTitle?: string;
  /** kind "question". */
  question?: IOnboardingQuestion;
  /** What the step was written against, so it can be flagged once that no longer holds. */
  revision: StepRevision;
}

/** When a learner is shown the right answer of a question (F2). */
export const REVEAL_ANSWERS = ["after_correct", "after_final", "never"] as const;
export type RevealAnswers = (typeof REVEAL_ANSWERS)[number];

/**
 * F2: how the check questions of a path are scored. The defaults are what paths did before scoring existed: answer as
 * often as you like, see the answer once you got it right, no pass mark.
 */
export interface IAssessmentSettings {
  /** Percent of the questions to get right (first time or within the attempts) to pass; null: no pass mark. */
  passingScore: number | null;
  /** Answers allowed per question; null: no limit. Once used up, the question is finished, answered wrong. */
  maxAttempts: number | null;
  /** after_correct: once answered right. after_final: once finished, right or out of attempts. never: not to learners. */
  revealAnswers: RevealAnswers;
}

export const DEFAULT_ASSESSMENT: IAssessmentSettings = { passingScore: null, maxAttempts: null, revealAnswers: "after_correct" };

/** A learning path a mentor wrote for one project: ordered steps about components, commits, decisions and check questions. */
export interface IOnboardingPath {
  id: string;
  projectId: string;
  title: string;
  description: string;
  /** Learners see published paths only. */
  status: OnboardingPathStatus;
  steps: IOnboardingStep[];
  /** F2: scoring of the path's questions; absent on paths saved before it existed (DEFAULT_ASSESSMENT then). */
  assessment?: IAssessmentSettings;
  /** Whether people who join the project as members are given the path on their own, while it is published. */
  autoAssign?: boolean;
  /** F1: the number of the latest plan version (published copy); absent until the path is first published. */
  publishedVersion?: number | null;
  /** Counts saves, so two mentors editing at the same time cannot overwrite each other. */
  revision: number;
  createdBy: string;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
  /**
   * The steps whose writers were already told they need attention (outdated or gone), so a step is announced once
   * when it goes wrong, not after every mine. A step that is fixed leaves the list, and is announced again if it breaks
   * again.
   */
  alertedSteps?: string[];
}

/**
 * F1: what a learner is given when a path is published: a copy of the path that is never changed afterwards. Learners
 * learn the version they were given until a mentor moves them to a newer one.
 */
export interface IPlanVersion {
  id: string;
  projectId: string;
  pathId: string;
  /** 1, 2, 3, … per path. */
  version: number;
  title: string;
  description: string;
  steps: IOnboardingStep[];
  assessment: IAssessmentSettings;
  publishedBy: string;
  publishedAt: Date;
}

/** One learner's state on one step; the step is done once `completedAt` is set. */
export interface IStepProgress {
  attempts?: number;
  lastChoice?: number;
  completedAt?: Date;
  /** F2, question steps: whether the question was finished with the right answer (false: out of attempts). */
  correct?: boolean;
  /** F1: the plan version the progress was recorded on. */
  version?: number;
}

/**
 * F1: the states of an assignment (see domain/onboarding/assignmentState.ts). ASSUMPTION until the PO gives the list:
 * assigned, in_progress, completed, and paused (by a mentor).
 */
export const ASSIGNMENT_STATES = ["assigned", "in_progress", "completed", "paused"] as const;
export type AssignmentState = (typeof ASSIGNMENT_STATES)[number];

/** F2: one answer to one question, kept apart from the progress so mentors can see every attempt. */
export interface IAssessmentAttempt {
  projectId: string;
  pathId: string;
  version: number | null;
  userId: string;
  stepId: string;
  choice: number;
  correct: boolean;
  /** 1 for the first answer to this question, and so on. */
  attempt: number;
  at: Date;
}

/** A path given to one person. Only that person (and the project's mentors) can read the progress on it. */
export interface IOnboardingAssignment {
  id: string;
  projectId: string;
  pathId: string;
  userId: string;
  /** Who gave the path, and hears when it is done; for one given on joining, who last edited the path. */
  assignedBy: string;
  /** Given on joining the project (`autoAssign`), not by hand. */
  auto?: boolean;
  assignedAt: Date;
  /** Progress by step id. */
  progress: Record<string, IStepProgress>;
  /** F1: the plan version this person learns; absent on assignments made before versions (they follow the path itself). */
  version?: number | null;
  /** F1: absent on assignments made before states; worked out from the progress then. */
  state?: AssignmentState;
  updatedAt: Date;
}
