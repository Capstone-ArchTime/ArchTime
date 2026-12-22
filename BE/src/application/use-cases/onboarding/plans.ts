import { ConflictError } from "../../../shared/errors/AppError.js";
import { DEFAULT_ASSESSMENT, type AssignmentState, type IAssessmentSettings, type IOnboardingAssignment, type IOnboardingPath, type IOnboardingStep, type IPlanVersion } from "../../../domain/entities/OnboardingPath.js";
import { InvalidTransitionError, currentState, nextState, type AssignmentEvent } from "../../../domain/onboarding/assignmentState.js";
import { summarizeProgress } from "../../../domain/onboarding/path.js";
import type { PathStore } from "./OnboardingPorts.js";

/** What a learner learns: the steps and scoring of the plan version they were given, or of the path itself before F1. */
export interface Plan {
  /** Null for an assignment made before plan versions: it follows the path as it is now. */
  version: number | null;
  title: string;
  description: string;
  steps: IOnboardingStep[];
  assessment: IAssessmentSettings;
}

export const assessmentOf = (path: Pick<IOnboardingPath, "assessment">): IAssessmentSettings => path.assessment ?? DEFAULT_ASSESSMENT;

const fromPath = (path: IOnboardingPath): Plan => ({
  version: null, title: path.title, description: path.description, steps: path.steps, assessment: assessmentOf(path),
});

const fromVersion = (version: IPlanVersion): Plan => ({
  version: version.version, title: version.title, description: version.description, steps: version.steps, assessment: version.assessment ?? DEFAULT_ASSESSMENT,
});

/** The plan one assignment learns. */
export async function planOf(paths: PathStore, path: IOnboardingPath, assignment: Pick<IOnboardingAssignment, "version">): Promise<Plan> {
  if (assignment.version == null) return fromPath(path);
  const version = await paths.findVersion(path.id, assignment.version);
  return version ? fromVersion(version) : fromPath(path);
}

/** The plans of many assignments at once: a lookup by path id and version (no query when none of them has a version). */
export async function plansOf(paths: PathStore, pathsById: Map<string, IOnboardingPath>, assignments: readonly Pick<IOnboardingAssignment, "version" | "pathId">[]): Promise<(path: IOnboardingPath, assignment: Pick<IOnboardingAssignment, "version">) => Plan> {
  const pinned = [...new Set(assignments.filter(a => a.version != null).map(a => a.pathId))].filter(id => pathsById.has(id));
  const versions = pinned.length ? await paths.findVersions(pinned) : [];
  const byKey = new Map(versions.map(v => [`${v.pathId}#${v.version}`, v]));
  return (path, assignment) => {
    if (assignment.version == null) return fromPath(path);
    const version = byKey.get(`${path.id}#${assignment.version}`);
    return version ? fromVersion(version) : fromPath(path);
  };
}

/** Whether there was any activity at all: a step done or a question answered. */
export const anyActivity = (assignment: Pick<IOnboardingAssignment, "progress">) =>
  Object.values(assignment.progress ?? {}).some(entry => !!entry?.completedAt || (entry?.attempts ?? 0) > 0);

/** The assignment's state now (worked out from the progress for one made before states). */
export const stateOf = (plan: Plan, assignment: Pick<IOnboardingAssignment, "state" | "progress">): AssignmentState =>
  currentState(assignment.state, summarizeProgress(plan, assignment.progress), anyActivity(assignment));

/** The state after `event`, or a 409 for a move the state machine does not have. */
export function transition(from: AssignmentState, event: AssignmentEvent, plan: Plan, after: Pick<IOnboardingAssignment, "progress">): AssignmentState {
  try {
    return nextState(from, event, summarizeProgress(plan, after.progress), anyActivity(after));
  } catch (error) {
    if (error instanceof InvalidTransitionError) {
      const learnerBlocked = from === "paused" && (event === "progress" || event === "reopen");
      throw new ConflictError(
        learnerBlocked ? "A mentor paused this learning path. Nothing can be recorded on it until it is resumed." : error.message,
        learnerBlocked ? "ASSIGNMENT_PAUSED" : "INVALID_TRANSITION",
      );
    }
    throw error;
  }
}
