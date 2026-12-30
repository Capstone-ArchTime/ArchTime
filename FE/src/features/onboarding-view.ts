import type { AnswerResult, AssessmentSettings, AssignmentState, LearnerProgress, Material, MentorPath, MigrationPreview, PathPayload, PathStatus, PathSummary, Progress, Score, StepAssessment, StepKind } from './onboarding-api';

import { lx } from './onboarding-messages.ts';
import { blankMaterial, materialPayload, safeMaterialUrl } from './learning-materials.ts';

/** F2: the scoring of a path that sets none: as before scoring existed (BE DEFAULT_ASSESSMENT). */
export const DEFAULT_ASSESSMENT: AssessmentSettings = { passingScore: null, maxAttempts: null, revealAnswers: 'after_correct' };

// What the learning-path pages show and send, kept out of the components so it can be tested without rendering them.

// Label and hint are read when shown, so they follow the chosen language.
const kind = (k: StepKind, label: 'kindTour' | 'kindComponent' | 'kindCommit' | 'kindAdr' | 'kindQuestion' | 'kindMaterial') => ({
  kind: k, get label() { return lx(label); }, get hint() { return lx(`${label}Hint`); },
});
export const STEP_KINDS: { kind: StepKind; readonly label: string; readonly hint: string }[] = [
  kind('component', 'kindComponent'), kind('commit', 'kindCommit'), kind('adr', 'kindAdr'), kind('question', 'kindQuestion'), kind('material', 'kindMaterial'), kind('tour', 'kindTour'),
];
export const kindLabel = (kind: StepKind): string => STEP_KINDS.find(k => k.kind === kind)?.label ?? kind;

export const QUESTION_LIMITS = { minOptions: 2, maxOptions: 6 } as const;
export const MAX_STEPS = 50;

// ── What the reader is told ──

/** A note for a step that may no longer hold; null when it does. */
export function assessmentNote(assessment: StepAssessment | undefined): { level: 'warning' | 'error'; text: string } | null {
  if (!assessment || assessment.status === 'current') return null;
  if (assessment.status === 'outdated') {
    // The server says what changed: the step's own component or design decision, never just "something in the workspace".
    const changed = assessment.issues.filter(issue => issue.code === 'MAP_CHANGED').map(issue => issue.message);
    return { level: 'warning', text: changed.length ? lx('mayDescribe', { changed: changed.join(' ') }) : lx('changed') };
  }
  const gone = assessment.issues.filter(issue => issue.code !== 'MAP_CHANGED').map(issue => issue.message);
  return { level: 'error', text: gone.length ? gone.join(' ') : lx('gone') };
}

/** The step's component or design decision was removed from the workspace: re-pinning cannot help, only choosing another. */
export const refGone = (assessment: StepAssessment | undefined): boolean => !!assessment?.issues.some(issue => issue.code === 'REF_GONE');

export const progressText = (progress: Progress): string => lx('progress', { done: progress.done, count: progress.total });

/** What a learner is told after answering a question; with a limit on answers, how many are left. */
export function answerFeedback(result: Pick<AnswerResult, 'correct' | 'attempts'> & Partial<Pick<AnswerResult, 'attemptsLeft' | 'completed'>>): { type: 'success' | 'error'; text: string } {
  if (result.correct) return { type: 'success', text: result.attempts === 1 ? lx('correctFirst') : lx('correctAfter', { n: result.attempts }) };
  if (typeof result.attemptsLeft === 'number') return { type: 'error', text: result.attemptsLeft > 0 ? lx('triesLeft', { count: result.attemptsLeft }) : lx('outOfTries') };
  return { type: 'error', text: lx('notQuite') };
}

// ── F1 / F2 ──

const SERVER_STATE = { assigned: 'stateAssigned', in_progress: 'stateInProgress', completed: 'stateCompleted', paused: 'statePaused' } as const;
/** A path's state, as the server says it, in words. */
export const assignmentStateLabel = (state: AssignmentState): string => lx(SERVER_STATE[state]);
export const assignmentStateColor = (state: AssignmentState): string => ({ assigned: 'default', in_progress: 'blue', completed: 'green', paused: 'orange' })[state];
/** What a mentor may do to a person's path now (the server's state machine has the last word). */
export const canPause = (state: AssignmentState | undefined): boolean => state === 'assigned' || state === 'in_progress';
export const canResume = (state: AssignmentState | undefined): boolean => state === 'paused';

export const versionLabel = (version: number | null | undefined): string => (version == null ? lx('beforeVersions') : lx('version', { n: version }));
/** Whether the person learns an older version than the latest published one. */
export const behindVersion = (version: number | null | undefined, latest: number | null | undefined): boolean => !!latest && (version ?? 0) < latest;

/** The scoring settings in one line. */
export function assessmentText(settings: AssessmentSettings | undefined): string {
  const a = settings ?? DEFAULT_ASSESSMENT;
  const reveal = { after_correct: lx('revealAfterCorrect'), after_final: lx('revealAfterFinal'), never: lx('revealNever') }[a.revealAnswers];
  return [
    a.passingScore == null ? lx('noPassMark') : lx('passMark', { n: a.passingScore }),
    a.maxAttempts == null ? lx('anyTries') : lx('triesEach', { count: a.maxAttempts }),
    reveal,
  ].join(' · ');
}

/** How someone did on the questions, in words; empty for a path without questions. */
export function scoreText(score: Score | undefined): string {
  if (!score || score.score == null) return '';
  const base = lx('scoreOf', { correct: score.correct, questions: score.questions, score: score.score });
  return score.passed == null ? base : `${base} · ${score.passed ? lx('scorePassed') : lx('scoreFailed')}`;
}

/** Finishing every step and passing the questions are two things: a path with a pass mark can be completed and not passed. */
export type Outcome = 'open' | 'completed' | 'passed' | 'not_passed';
export function outcomeOf(progress: Pick<Progress, 'done' | 'total'>, score: Score | undefined): Outcome {
  if (!progress.total || progress.done < progress.total) return 'open';
  return score?.passed == null ? 'completed' : score.passed ? 'passed' : 'not_passed';
}
const OUTCOME = { completed: ['outcomeCompleted', 'green'], passed: ['outcomePassed', 'green'], not_passed: ['outcomeNotPassed', 'orange'] } as const;
/** The tag of a finished path; null while it is still open. */
export function outcomeTag(outcome: Outcome): { label: string; color: string } | null {
  return outcome === 'open' ? null : { label: lx(OUTCOME[outcome][0]), color: OUTCOME[outcome][1] };
}

/** What moving someone to a new version does, one line per kind of change (empty kinds left out). */
export function migrationLines(preview: MigrationPreview): string[] {
  const list = (steps: { title: string }[]) => steps.map(s => s.title).join(', ');
  return [
    preview.kept.length ? lx('keptSteps', { list: list(preview.kept) }) : '',
    preview.relearn.length ? lx('relearnSteps', { list: list(preview.relearn) }) : '',
    preview.added.length ? lx('addedSteps', { list: list(preview.added) }) : '',
    preview.removed.length ? lx('removedSteps', { list: list(preview.removed) }) : '',
    lx('progressMove', { before: progressText(preview.progressBefore), after: progressText(preview.progressAfter) }),
  ].filter(Boolean);
}

/** The first step that is not done yet, or -1 when the path is finished. */
export function firstOpenStep(steps: readonly { progress: { completed: boolean } }[]): number {
  return steps.findIndex(step => !step.progress.completed);
}

export function pathStatusTag(status: PathStatus): { color: string; label: string } {
  return status === 'published' ? { color: 'green', label: lx('published') } : { color: 'default', label: lx('draft') };
}

/** How many steps of a path a mentor should look at, in words; empty when none. */
export function attentionText(path: Pick<PathSummary, 'outdatedSteps' | 'missingSteps'>): string {
  const parts: string[] = [];
  if (path.missingSteps) parts.push(lx('missing', { count: path.missingSteps }));
  if (path.outdatedSteps) parts.push(lx('outdated', { n: path.outdatedSteps }));
  return parts.join(', ');
}

/** How a step stands for a mentor. A question can be finished and still be wrong: every try was used up. */
export type StepMark = 'open' | 'done' | 'right' | 'wrong' | 'answered';
export function stepMark(step: { completed: boolean; correct?: boolean | null }, kind: StepKind | undefined, score: Score | undefined): StepMark {
  if (!step.completed) return 'open';
  if (kind !== 'question') return 'done';
  if (typeof step.correct === 'boolean') return step.correct ? 'right' : 'wrong';
  // Without the answer of this question, the score settles it only when all the finished ones went the same way.
  if (score && score.finished > 0 && score.correct === score.finished) return 'right';
  if (score && score.finished > 0 && score.correct === 0) return 'wrong';
  return 'answered';
}
/** The mark of a finished question in words; empty for any other step. */
export function questionMarkText(mark: StepMark, attempts: number): string {
  if (mark === 'right') return attempts <= 1 ? lx('markRight1') : lx('markRightN', { n: attempts });
  if (mark === 'wrong') return lx('markWrong');
  return mark === 'answered' ? lx('markAnswered', { count: attempts }) : '';
}
/** The tries on each question, in the order of the path; empty until one was answered. */
export function triesText(attempts: readonly number[]): string {
  return attempts.some(n => n > 0) ? lx('triesByQuestion', { list: attempts.map(n => n || '–').join(', ') }) : '';
}

export type LearnerState = 'not started' | 'in progress' | 'finished';
export function learnerState(progress: Pick<LearnerProgress, 'done' | 'total'>): LearnerState {
  if (progress.total > 0 && progress.done >= progress.total) return 'finished';
  return progress.done > 0 ? 'in progress' : 'not started';
}

const STATE_KEY = { 'not started': 'notStarted', 'in progress': 'inProgress', finished: 'finished' } as const;
/** The state in words of the chosen language. */
export const learnerStateLabel = (state: LearnerState): string => lx(STATE_KEY[state]);

/** Questions answered wrongly more than once point at a step that may be unclear. */
export const struggled = (attempts: number, completed: boolean): boolean => attempts >= 3 && !completed;

// ── The editor's draft ──

export type DraftQuestion = { prompt: string; options: string[]; correctIndex: number; explanation: string };
export type DraftStep = {
  /** Only for React: it keeps a step's card in place when the steps are moved. */
  key: string;
  /** The step's id on the server; missing for a step that has not been saved yet. */
  id?: string;
  kind: StepKind; title: string; body: string;
  tour?: import('./onboarding-api').TourTarget;
  material?: Material;
  componentId: string; adrId: string; commit: string;
  question: DraftQuestion;
  /** Pin the step to the current revision again when saving. */
  repin: boolean;
};
export type PathDraft = { autoAssign?: boolean; title: string; description: string; status: PathStatus; steps: DraftStep[]; expectedRevision?: number; assessment?: AssessmentSettings };

const blankQuestion = (): DraftQuestion => ({ prompt: '', options: ['', ''], correctIndex: 0, explanation: '' });

export const newDraft = (): PathDraft => ({ title: '', description: '', status: 'draft', steps: [], assessment: { ...DEFAULT_ASSESSMENT } });

export function newStep(kind: StepKind, key: string): DraftStep {
  return { key, kind, title: '', body: '', componentId: '', adrId: '', commit: '', question: blankQuestion(), repin: false, ...(kind === 'material' ? { material: blankMaterial() } : {}) };
}

/** A saved path as an editable draft; saving it sends back the revision it was loaded at. */
export function draftFromPath(path: MentorPath, keyOf: (index: number) => string): PathDraft {
  return {
    title: path.title,
    description: path.description,
    status: path.status,
    expectedRevision: path.revision,
    ...(path.autoAssign === undefined ? {} : { autoAssign: path.autoAssign }),
    assessment: { ...(path.assessment ?? DEFAULT_ASSESSMENT) },
    steps: path.steps.map((step, i) => ({
      key: keyOf(i), id: step.id, kind: step.kind, title: step.title, body: step.body,
      ...(step.tour ? {tour:step.tour}:{}),
      ...(step.material ? { material: step.material } : step.kind === 'material' ? { material: blankMaterial() } : {}),
      componentId: step.componentId ?? '', adrId: step.adrId ?? '',
      commit: step.kind === 'commit' ? step.revision.commit ?? '' : '',
      question: step.question
        ? { prompt: step.question.prompt, options: [...step.question.options], correctIndex: step.question.correctIndex ?? 0, explanation: step.question.explanation ?? '' }
        : blankQuestion(),
      repin: false,
    })),
  };
}

/** The request body for a draft: each step carries only what its kind uses. */
export function payloadFromDraft(draft: PathDraft): PathPayload {
  return {
    title: draft.title.trim(),
    description: draft.description.trim(),
    status: draft.status,
    ...(draft.expectedRevision !== undefined ? { expectedRevision: draft.expectedRevision } : {}),
    ...(draft.assessment ? { assessment: draft.assessment } : {}),
    ...(draft.autoAssign === undefined ? {} : { autoAssign: draft.autoAssign }),
    steps: draft.steps.map(step => ({
      ...(step.id ? { id: step.id } : {}),
      kind: step.kind,
      title: step.title.trim(),
      body: step.body.trim(),
      ...(step.repin ? { repin: true } : {}),
      ...(step.kind === 'tour' ? { tour:step.tour, ...(step.adrId ? {adrId:step.adrId}:{}) } : {}),
      ...(step.kind === 'material' && step.material ? { material: materialPayload(step.material) } : {}),
      ...(step.kind === 'component' ? { componentId: step.componentId } : {}),
      ...(step.kind === 'adr' ? { adrId: step.adrId } : {}),
      ...(step.kind === 'commit' && step.commit.trim() ? { commit: step.commit.trim() } : {}),
      ...(step.kind === 'question'
        ? { question: { prompt: step.question.prompt.trim(), options: step.question.options.map(option => option.trim()), correctIndex: step.question.correctIndex, explanation: step.question.explanation.trim() } }
        : {}),
    })),
  };
}

/** A copy of the list with the step at `from` moved to `to` (both clamped to the list). */
export function moveStep<T>(steps: readonly T[], from: number, to: number): T[] {
  const copy = [...steps];
  if (from < 0 || from >= copy.length) return copy;
  const target = Math.min(Math.max(to, 0), copy.length - 1);
  const [moved] = copy.splice(from, 1);
  copy.splice(target, 0, moved);
  return copy;
}

export function addOption(question: DraftQuestion): DraftQuestion {
  return question.options.length >= QUESTION_LIMITS.maxOptions ? question : { ...question, options: [...question.options, ''] };
}

/** Removes an answer; the right answer stays the same one unless it is the one removed (then the first). */
export function removeOption(question: DraftQuestion, index: number): DraftQuestion {
  if (question.options.length <= QUESTION_LIMITS.minOptions || index < 0 || index >= question.options.length) return question;
  const correctIndex = index === question.correctIndex ? 0 : index < question.correctIndex ? question.correctIndex - 1 : question.correctIndex;
  return { ...question, options: question.options.filter((_, i) => i !== index), correctIndex };
}

// ── Problems, by field, in the same names the server uses ──

const REF_FIELD: Partial<Record<StepKind, 'componentId' | 'adrId'>> = { component: 'componentId', adr: 'adrId' };

/** What is missing in a draft, named like the server's `fields` (for example "steps[2].title"); the server checks everything again. */
export function checkDraft(draft: PathDraft): Record<string, string> {
  const problems: Record<string, string> = {};
  if (!draft.title.trim()) problems.title = lx('needTitle');
  if (draft.status === 'published' && !draft.steps.length) problems.steps = lx('needStep');
  if (draft.steps.length > MAX_STEPS) problems.steps = lx('maxSteps', { n: MAX_STEPS });
  draft.steps.forEach((step, i) => {
    const at = (name: string) => `steps[${i}].${name}`;
    if (!step.title.trim()) problems[at('title')] = lx('stepTitle');
    if (step.kind==='tour' && !step.tour) problems[at('tour')]=lx('chooseTour');
    if (step.kind === 'material') {
      const material = step.material;
      if (material?.source === 'upload' ? !material.fileId : !safeMaterialUrl(material?.url)) problems[at('material')] = lx(material?.source === 'upload' ? 'chooseFile' : 'needLink');
    }
    const ref = REF_FIELD[step.kind];
    if (ref && !step[ref]) problems[at(ref)] = step.kind === 'component' ? lx('chooseComponent') : lx('chooseAdr');
    if (step.kind === 'commit' && !step.commit.trim() && !step.id) problems[at('commit')] = lx('chooseCommit');
    if (step.kind === 'question') {
      const q = step.question;
      if (!q.prompt.trim()) problems[at('question.prompt')] = lx('writeQuestion');
      const options = q.options.map(option => option.trim());
      if (options.some(option => !option)) problems[at('question.options')] = lx('fillAnswers');
      else if (new Set(options.map(option => option.toLowerCase())).size !== options.length) problems[at('question.options')] = lx('sameAnswers');
      if (q.correctIndex < 0 || q.correctIndex >= q.options.length) problems[at('question.correctIndex')] = lx('markRight');
    }
  });
  return problems;
}

export type FieldProblems = { path: Record<string, string>; steps: Record<number, Record<string, string>> };

/** Splits problems named "title", "steps[2].title", "steps[3].question.options[1]" into the path's own and each step's. */
export function problemsByStep(fields: Record<string, string> | undefined): FieldProblems {
  const result: FieldProblems = { path: {}, steps: {} };
  for (const [name, problem] of Object.entries(fields ?? {})) {
    const match = /^steps\[(\d+)\](?:\.(.+))?$/.exec(name);
    if (!match) { result.path[name] = problem; continue; }
    const index = Number(match[1]);
    (result.steps[index] ??= {})[match[2] ?? '_'] = problem;
  }
  return result;
}

/** All the problems of one step in one list, for a summary line on its card. */
export const stepProblemList = (problems: FieldProblems, index: number): string[] => Object.values(problems.steps[index] ?? {});
