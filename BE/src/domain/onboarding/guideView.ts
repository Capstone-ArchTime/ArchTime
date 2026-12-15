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

export type OnboardingGuideDraft = PathDraftOut & { hotspotsUnavailable?: HotspotsUnavailable; unmappedFiles: number; snapshot: OnboardingGuide["snapshot"] };
