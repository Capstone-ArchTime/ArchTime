import type { OnboardingGuide, OnboardingGuideDraft, SnapshotChanges } from "../onboarding/guideView.js";
import type { DraftLanguage } from "../onboarding/draft.js";

/** Reads a newcomer's guide of a snapshot (default: the latest) from the mapping and the clone; changes nothing. */
export type OnboardingGuideLoader = (projectId: string, snapshotId?: string, options?: { days?: number }) => Promise<OnboardingGuide>;
/** The files each commit in the window before a snapshot (default: the latest) changed; changes nothing. */
export type SnapshotChangesLoader = (projectId: string, snapshotId?: string, options?: { days?: number }) => Promise<SnapshotChanges>;
/** A first draft of a learning path for a mentor to edit; nothing is saved. */
export type OnboardingGuideDrafter = (projectId: string, language: DraftLanguage) => Promise<OnboardingGuideDraft>;
