// F1: comparing plan versions. What a step asks of a learner is its content; two versions' steps with the same id and the
// same content are the same step, so progress on one counts for the other. Pure, so it is unit-testable.

import type { IAssessmentSettings, IOnboardingStep, IStepProgress } from "../entities/OnboardingPath.js";

/** What a step asks of the learner. Its pin is left out: re-pinning an unchanged step does not make it a new step. */
export function stepContent(step: IOnboardingStep): string {
  const q = step.question;
  return JSON.stringify([
    step.kind, step.title, step.body, step.componentId ?? null, step.adrId ?? null,
    step.kind === "commit" ? step.revision?.commit ?? null : null,
    q ? [q.prompt, q.options, q.correctIndex, q.explanation] : null,
    step.tour ? [step.tour.snapshotId, step.tour.signature] : null,
    step.material ? [step.material.source, step.material.url ?? null, step.material.fileId ?? null, step.material.name] : null,
  ]);
}

export interface PlanContent {
  title: string;
  description: string;
  steps: IOnboardingStep[];
  assessment: IAssessmentSettings;
}

/** Whether publishing `next` would give learners anything a version `last` does not already give them. */
export function samePlan(last: PlanContent | null, next: PlanContent): boolean {
  if (!last) return false;
  return last.title === next.title && last.description === next.description
    && JSON.stringify(last.assessment) === JSON.stringify(next.assessment)
    && last.steps.length === next.steps.length
    && last.steps.every((step, i) => step.id === next.steps[i].id && stepContent(step) === stepContent(next.steps[i]));
}

export interface MigrationStep { stepId: string; title: string }

export interface MigrationPreview {
  /** Done before, the same in the new version: stays done. */
  kept: MigrationStep[];
  /** Done before, but changed in the new version: to learn again. */
  relearn: MigrationStep[];
  /** New in the new version. */
  added: MigrationStep[];
  /** Not in the new version: its progress no longer counts. */
  removed: MigrationStep[];
  /** The progress the learner has once moved, keyed by step id. */
  progress: Record<string, IStepProgress>;
}

/**
 * What moving a learner from the steps of one version to those of another does to their progress. Unchanged steps keep
 * their progress (attempts included, so a question's attempt limit cannot be reset by a new version that left it alone).
 * A changed step, a question included, is a new step and starts afresh.
 */
export function migrationPreview(from: IOnboardingStep[], to: IOnboardingStep[], progress: Record<string, IStepProgress>, version: number): MigrationPreview {
  const before = new Map(from.map(step => [step.id, step]));
  const after = new Set(to.map(step => step.id));
  const out: MigrationPreview = { kept: [], relearn: [], added: [], removed: [], progress: {} };
  for (const step of to) {
    const old = before.get(step.id);
    const entry = progress[step.id];
    const item = { stepId: step.id, title: step.title };
    if (!old) { out.added.push(item); continue; }
    if (stepContent(old) === stepContent(step)) {
      if (entry) out.progress[step.id] = { ...entry, version };
      if (entry?.completedAt) out.kept.push(item);
      continue;
    }
    if (entry?.completedAt) out.relearn.push(item);
  }
  for (const step of from) {
    if (!after.has(step.id) && progress[step.id]?.completedAt) out.removed.push({ stepId: step.id, title: step.title });
  }
  return out;
}
