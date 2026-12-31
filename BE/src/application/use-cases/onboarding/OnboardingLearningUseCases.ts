import { BadRequestError, ConflictError, NotFoundError } from "../../../shared/errors/AppError.js";
import type { IOnboardingAssignment, IOnboardingPath } from "../../../domain/entities/OnboardingPath.js";
import { attemptsLeft, isCorrectAnswer, mayRevealAnswer, nextStep, scoreOf, stepForLearner, summarizeProgress } from "../../../domain/onboarding/path.js";
import type { AssignmentStore, OnboardingDeps, PathStore } from "./OnboardingPorts.js";
import type { OnboardingEvents } from "./onboardingAnnouncer.js";
import { planOf, plansOf, stateOf, transition, type Plan } from "./plans.js";

const MAX_MY_PATHS = 100;

/** Tells the bell; a notice that cannot be stored is logged and never fails what the person did. */
async function announce(what: string, send: () => Promise<void>): Promise<void> {
  try { await send(); } catch (error) { console.warn(`[onboarding] ${what} notice not sent:`, error instanceof Error ? error.message : error); }
}

/**
 * What a person does with the paths they were given: see them, read a step, mark it done, answer its question. Everything
 * here is looked up by the signed-in person's own id, so nothing in it can show anyone else's progress.
 *
 * F1: a learner learns the plan version they were given (planOf), not the path as a mentor is editing it now. F2: a
 * question can be answered only as often as the path allows, and its answer is shown only as the path's settings say.
 */
export class OnboardingLearningUseCases {
  constructor(
    private readonly paths: PathStore,
    private readonly assignments: AssignmentStore,
    private readonly deps: OnboardingDeps,
    /** Tells the mentor who gave a path when it is done. */
    private readonly events?: Pick<OnboardingEvents, "finished">,
  ) {}

  /**
   * The mentor who gave the path hears once, on the step that finished it (not on later steps done again). Finished means
   * every step of the plan version the person learns (F1), which may be older than the path as it is now.
   */
  private async announceFinished(path: IOnboardingPath, plan: Plan, before: IOnboardingAssignment, after: IOnboardingAssignment) {
    if (!this.events) return;
    const was = summarizeProgress(plan, before.progress), now = summarizeProgress(plan, after.progress);
    if (now.total === 0 || now.done !== now.total || was.done === was.total) return;
    const events = this.events;
    await announce("finished-path", () => events.finished({ path, userId: after.userId, assignedBy: after.assignedBy }));
  }

  /** The assignment, its published path and the plan it learns, or 404: a path that is not yours, or not published, is simply not there. */
  private async mine(projectId: string, pathId: string, userId: string): Promise<{ path: IOnboardingPath; assignment: IOnboardingAssignment; plan: Plan }> {
    const [path, assignment] = await Promise.all([this.paths.find(projectId, pathId), this.assignments.find(pathId, userId)]);
    if (!path || path.status !== "published" || !assignment || assignment.projectId !== projectId) {
      throw new NotFoundError("You have not been given this learning path.");
    }
    return { path, assignment, plan: await planOf(this.paths, path, assignment) };
  }

  /** Moves the state on after something was recorded; a lost race with a mentor's pause leaves the mentor's state. */
  private async advance(pathId: string, userId: string, plan: Plan, before: IOnboardingAssignment, after: IOnboardingAssignment, event: "progress" | "reopen") {
    const from = stateOf(plan, before);
    const to = transition(from, event, plan, after);
    if (to !== (before.state ?? null)) await this.assignments.setState(pathId, userId, to, [from]);
    return to;
  }

  /** A 409 before anything is written when a mentor paused the path. */
  private refuseWhenPaused(plan: Plan, assignment: IOnboardingAssignment, event: "progress" | "reopen") {
    transition(stateOf(plan, assignment), event, plan, assignment);
  }

  /** Every path given to the person, across projects they still belong to, with the step to pick up at (null when finished). */
  async myPaths(userId: string) {
    const assignments = await this.assignments.listByUser(userId, MAX_MY_PATHS);
    const paths = await this.paths.findMany([...new Set(assignments.map(a => a.pathId))]);
    const byId = new Map(paths.map(path => [path.id, path]));
    const plan = await plansOf(this.paths, byId, assignments);
    const projectIds = [...new Set(assignments.map(a => a.projectId))];
    const names = await this.deps.projectNames(projectIds);
    const stillMember = new Map<string, boolean>();
    for (const projectId of projectIds) stillMember.set(projectId, await this.deps.isMember(projectId, userId));

    return assignments.flatMap(assignment => {
      const path = byId.get(assignment.pathId);
      if (!path || path.status !== "published" || !stillMember.get(assignment.projectId)) return [];
      const learned = plan(path, assignment);
      return [{
        pathId: path.id, projectId: assignment.projectId, projectName: names.get(assignment.projectId) ?? null,
        title: learned.title, description: learned.description, assignedAt: assignment.assignedAt, lastActivityAt: assignment.updatedAt,
        version: learned.version, state: stateOf(learned, assignment),
        assignedBy: assignment.auto ? "auto" as const : "manual" as const,
        ...summarizeProgress(learned, assignment.progress),
        // Every step done is not the same as passed: `score.passed` is null without a pass mark or until every question is finished.
        score: scoreOf(learned.steps, assignment.progress, learned.assessment),
        nextStep: nextStep(learned, assignment.progress),
      }];
    });
  }

  /** The path as its learner reads it: the learner's own progress, no answer keys, and a flag on steps that may be out of date. */
  async view(projectId: string, pathId: string, userId: string) {
    const { path, assignment, plan } = await this.mine(projectId, pathId, userId);
    const assessments = await this.deps.assess(projectId, plan.steps);
    return {
      path: {
        id: path.id, projectId: path.projectId, title: plan.title, description: plan.description,
        version: plan.version, state: stateOf(plan, assignment), assessment: plan.assessment,
        steps: plan.steps.map((step, i) => stepForLearner(step, assignment.progress[step.id], assessments[i], plan.assessment)),
      },
      progress: summarizeProgress(plan, assignment.progress),
      score: scoreOf(plan.steps, assignment.progress, plan.assessment),
    };
  }

  /** Marks a step done: for steps that are read or looked at. A question is done by answering it. */
  async complete(projectId: string, pathId: string, stepId: string, userId: string) {
    const { path, assignment, plan } = await this.mine(projectId, pathId, userId);
    const step = plan.steps.find(s => s.id === stepId);
    if (!step) throw new NotFoundError("This path has no such step.");
    if (step.kind === "question") throw new BadRequestError("Answer the question to finish this step.");
    this.refuseWhenPaused(plan, assignment, "progress");
    const updated = await this.assignments.complete(pathId, userId, stepId, this.deps.now(), plan.version);
    if (!updated) throw new NotFoundError("You have not been given this learning path.");
    const state = await this.advance(pathId, userId, plan, assignment, updated, "progress");
    await this.announceFinished(path, plan, assignment, updated);
    return { progress: summarizeProgress(plan, updated.progress), state };
  }

  /**
   * Marks a step not done, to learn it again. A question is asked afresh: its answer and explanation are hidden again until
   * it is answered right. The attempts already made stay, so the mentor still sees them, and a question with no attempt
   * left cannot be reopened (that would only leave it unfinishable).
   */
  async reopen(projectId: string, pathId: string, stepId: string, userId: string) {
    const { assignment, plan } = await this.mine(projectId, pathId, userId);
    const step = plan.steps.find(s => s.id === stepId);
    if (!step) throw new NotFoundError("This path has no such step.");
    this.refuseWhenPaused(plan, assignment, "reopen");
    if (step.kind === "question" && attemptsLeft(plan.assessment, assignment.progress[stepId]) === 0) {
      throw new ConflictError("This question has no attempts left, so it cannot be asked again.", "NO_ATTEMPTS_LEFT");
    }
    const updated = await this.assignments.reopen(pathId, userId, stepId);
    if (!updated) throw new NotFoundError("You have not been given this learning path.");
    const state = await this.advance(pathId, userId, plan, assignment, updated, "reopen");
    return { progress: summarizeProgress(plan, updated.progress), state };
  }

  /**
   * Checks an answer. The step is done when it is right, or when it was the last attempt the path allows. The answer and
   * its explanation are shown only as the path's settings say (by default: once answered right). Every answer is kept for
   * the mentors (assessment_attempts).
   */
  async answer(projectId: string, pathId: string, stepId: string, userId: string, choice: unknown) {
    const { path, assignment, plan } = await this.mine(projectId, pathId, userId);
    const step = plan.steps.find(s => s.id === stepId);
    if (!step) throw new NotFoundError("This path has no such step.");
    const question = step.question;
    if (step.kind !== "question" || !question) throw new BadRequestError("This step has no question; mark it done instead.");
    if (!Number.isInteger(choice) || (choice as number) < 0 || (choice as number) >= question.options.length) {
      throw new BadRequestError("Choose one of the answers.", "VALIDATION_ERROR");
    }
    this.refuseWhenPaused(plan, assignment, "progress");
    const correct = isCorrectAnswer(question, choice as number);
    const now = this.deps.now();
    const updated = await this.assignments.recordAnswer(pathId, userId, stepId, choice as number, correct, now, {
      maxAttempts: plan.assessment.maxAttempts, version: plan.version,
    });
    if (!updated) throw new NotFoundError("You have not been given this learning path.");
    if (updated.refused) throw new ConflictError("This question has no attempts left.", "NO_ATTEMPTS_LEFT");
    const entry = updated.progress[stepId];
    await this.assignments.recordAttempt({
      projectId, pathId, version: plan.version, userId, stepId, choice: choice as number, correct, attempt: entry?.attempts ?? 1, at: now,
    });
    const state = await this.advance(pathId, userId, plan, assignment, updated, "progress");
    await this.announceFinished(path, plan, assignment, updated);
    return {
      correct,
      attempts: entry?.attempts ?? 1,
      attemptsLeft: attemptsLeft(plan.assessment, entry),
      completed: !!entry?.completedAt,
      ...(mayRevealAnswer(plan.assessment, entry) ? { correctIndex: question.correctIndex, explanation: question.explanation } : {}),
      progress: summarizeProgress(plan, updated.progress),
      score: scoreOf(plan.steps, updated.progress, plan.assessment),
      state,
    };
  }
}
