import type { OnboardingGuide } from '@/features/onboarding-guide';
import type { Step } from '@/features/c4/timeline';

/** Two names of one commit, either of which may be shortened (never under seven characters, which would fit too many). */
export const sameCommit = (a: string | undefined, b: string | undefined): boolean => {
  if (!a || !b || a.length < 7 || b.length < 7) return false;
  const n = Math.min(a.length, b.length);
  return a.slice(0, n).toLowerCase() === b.slice(0, n).toLowerCase();
};

/** The guide is about this snapshot: its id, and its commit against the full hash of the commit on view (the server shortens its own). */
export const guideFits = (guide: Pick<OnboardingGuide, 'snapshot'>, step: Pick<Step, 'id' | 'hash' | 'fullHash'>): boolean =>
  guide.snapshot?.id === step.id && sameCommit(guide.snapshot.hash, step.fullHash ?? step.hash);

/** `failed`: it could not be read; `other`: the server answered with another snapshot's, which is not shown; without `why`: nothing to ask about. */
export type GuideState = { status: 'loading' } | { status: 'ready'; guide: OnboardingGuide } | { status: 'none'; why?: 'failed' | 'other' };

/** An answer, once checked against the snapshot it was asked for. */
export const checkedGuide = (answer: Promise<OnboardingGuide>, step: Parameters<typeof guideFits>[1]): Promise<GuideState> =>
  answer.then((guide): GuideState => guideFits(guide, step) ? { status: 'ready', guide } : { status: 'none', why: 'other' }, () => ({ status: 'none', why: 'failed' }));

/** What may be shown for a question: only its own answer. With no question (the snapshot is not known yet), nothing. */
export const guideOf = (key: string, held: { key: string; value: GuideState } | undefined): GuideState => !key ? { status: 'none' } : held?.key === key ? held.value : { status: 'loading' };
