// What can be said about a learning path without touching the database: how far someone has got, whether an answer is right,
// and what a learner is allowed to see of a step. Pure, so it is unit-testable.

import { DEFAULT_ASSESSMENT, type IAssessmentSettings, type IOnboardingPath, type IOnboardingQuestion, type IOnboardingStep, type IStepProgress } from "../entities/OnboardingPath.js";
import type { StepRevisionAssessment } from "./stepRevision.js";

export interface ProgressSummary {
  done: number;
  total: number;
  percent: number;
}

/** Counts the steps the path has now: progress on a step that was removed from the path does not count. */
export function summarizeProgress(path: Pick<IOnboardingPath, "steps">, progress: Record<string, IStepProgress> | undefined): ProgressSummary {
  const total = path.steps.length;
  const done = path.steps.filter(step => !!progress?.[step.id]?.completedAt).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

/** Where the learner picks up: the first step of the path not done yet, or null when every step is done (or there are none). */
export function nextStep(path: Pick<IOnboardingPath, "steps">, progress: Record<string, IStepProgress> | undefined) {
  const index = path.steps.findIndex(step => !progress?.[step.id]?.completedAt);
  if (index < 0) return null;
  const step = path.steps[index];
  return { id: step.id, title: step.title, kind: step.kind, index };
}

export const isCorrectAnswer =(question: IOnboardingQuestion, choice: number): boolean => choice === question.correctIndex;

/** The progress of every step of the path, in order, for the person it belongs to (and the mentors who assigned it). */
export function stepProgressList(path: Pick<IOnboardingPath, "steps">, progress: Record<string, IStepProgress> | undefined) {
  return path.steps.map(step => {
    const entry = progress?.[step.id];
    return { stepId: step.id, completed: !!entry?.completedAt, completedAt: entry?.completedAt ?? null, attempts: entry?.attempts ?? 0,
      // A finished question: right, or out of tries. Null while it is open, and for a step without a question.
      correct: step.kind === "question" && entry?.completedAt ? answeredRight(entry) : null };
  });
}

/** F2: answers left on a question; null when there is no limit. */
export function attemptsLeft(settings: IAssessmentSettings, progress: IStepProgress | undefined): number | null {
  return settings.maxAttempts == null ? null : Math.max(0, settings.maxAttempts - (progress?.attempts ?? 0));
}

/** A finished question was got right unless it says otherwise (progress from before F2 only finished on a right answer). */
const answeredRight = (progress: IStepProgress | undefined) => !!progress?.completedAt && progress.correct !== false;

/** F2: whether the learner may now be shown the right answer and the explanation of a question. */
export function mayRevealAnswer(settings: IAssessmentSettings, progress: IStepProgress | undefined): boolean {
  if (settings.revealAnswers === "never") return false;
  if (settings.revealAnswers === "after_final") return !!progress?.completedAt;
  return answeredRight(progress);
}

export interface AssessmentScore {
  questions: number;
  /** Questions finished: answered right, or out of attempts. */
  finished: number;
  correct: number;
  /** Percent of all the questions answered right; null when the path has no question. */
  score: number | null;
  /** Null until every question is finished, or when there is no pass mark. */
  passed: boolean | null;
}

/** F2: how a learner did on the questions of a path. */
export function scoreOf(steps: IOnboardingStep[], progress: Record<string, IStepProgress> | undefined, settings: IAssessmentSettings): AssessmentScore {
  const questions = steps.filter(step => step.kind === "question");
  const finished = questions.filter(step => !!progress?.[step.id]?.completedAt).length;
  const correct = questions.filter(step => answeredRight(progress?.[step.id])).length;
  const score = questions.length ? Math.round((correct / questions.length) * 100) : null;
  const passed = settings.passingScore == null || score == null || finished < questions.length ? null : score >= settings.passingScore;
  return { questions: questions.length, finished, correct, score, passed };
}

/**
 * A step as its learner may see it. The answer key and the explanation of a question are held back until the path's
 * settings allow them (by default: once the learner answered it right), so the page never carries the answer early.
 */
export function stepForLearner(step: IOnboardingStep, progress: IStepProgress | undefined, assessment?: StepRevisionAssessment, settings: IAssessmentSettings = DEFAULT_ASSESSMENT) {
  const completed = !!progress?.completedAt;
  const { question, ...rest } = step;
  const reveal = mayRevealAnswer(settings, progress);
  return {
    ...rest,
    ...(question
      ? { question: { prompt: question.prompt, options: question.options, ...(reveal ? { correctIndex: question.correctIndex, explanation: question.explanation } : {}) } }
      : {}),
    progress: {
      completed, completedAt: progress?.completedAt ?? null, attempts: progress?.attempts ?? 0,
      ...(question ? { attemptsLeft: attemptsLeft(settings, progress), correct: completed ? progress?.correct !== false : null } : {}),
    },
    ...(assessment ? { assessment } : {}),
  };
}
