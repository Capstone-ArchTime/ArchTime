import type { OnboardingGuide, OnboardingGuideDraft } from "../onboarding/guideView.js";
import type { DraftLanguage } from "../onboarding/draft.js";

/** Reads a newcomer's guide of a snapshot (default: the latest) from the mapping and the clone; changes nothing. */
export type OnboardingGuideLoader = (projectId: string, snapshotId?: string, options?: { days?: number }) => Promise<OnboardingGuide>;
/** A first draft of a learning path for a mentor to edit; nothing is saved. */
export type OnboardingGuideDrafter = (projectId: string, language: DraftLanguage) => Promise<OnboardingGuideDraft>;
