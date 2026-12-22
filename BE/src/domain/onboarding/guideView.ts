import type { HotspotReport, ReadingStep } from "./guide.js";
import type { PathDraftOut } from "./draft.js";

export type HotspotsUnavailable = "no-clone" | "git-failed";

export interface OnboardingGuide {
  snapshot: { id: string; hash: string; version: string; date: string };
  /** Where the components come from: the architecture mapping of the snapshot, else its folders. */
  source: "mapping" | "folders";
  components: { id: string; name: string; files: number }[];
  dependencies: { from: string; to: string; imports: number }[];
  readingOrder: ReadingStep[];
  hotspots: (HotspotReport & { truncated: boolean }) | null;
  /** Why there are no hotspots: the clone is gone (it is needed for the files each commit changed) or git failed. */
  hotspotsUnavailable?: HotspotsUnavailable;
}

/**
 * The files of a snapshot each commit in the window before it changed, for the architecture page to count hotspots on
 * the components it draws (domain/architecture/hotspots.ts). Commits that changed none of the snapshot's files are left out.
 */
export interface SnapshotChanges {
  snapshot: { id: string; hash: string; date: string };
  window: { from: string; to: string; days: number };
  /** The snapshot's files changed at least once in the window. */
  files: string[];
  /** One entry per commit, newest first: indexes into `files`. */
  changes: number[][];
  /** More commits than were read: only the most recent ones are in `changes`. */
  truncated: boolean;
  /** Why there are no changes (then `files` and `changes` are empty). */
  unavailable?: HotspotsUnavailable;
}

export type OnboardingGuideDraft = PathDraftOut & { hotspotsUnavailable?: HotspotsUnavailable; unmappedFiles: number; snapshot: OnboardingGuide["snapshot"] };

/** J2: what the AI added to a draft (OnboardingAiDraft): its model, how its sentences are labelled, and what was dropped. */
export interface AiDraftInfo {
  model: string;
  /** The model runs outside the organization's network. */
  external: boolean;
  labels: { FACT: number; INFERENCE: number; UNKNOWN: number };
  questions: number;
  /** Sentences and questions dropped for naming something the workspace does not have (codes P001-P007). */
  dropped: { code: string; componentId: string | null; text: string | null; reason: string }[];
}

export type OnboardingAiDraft = OnboardingGuideDraft & { ai: AiDraftInfo };
