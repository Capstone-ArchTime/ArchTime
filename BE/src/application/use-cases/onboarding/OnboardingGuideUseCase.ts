import mongoose from "mongoose";
import { BadRequestError } from "../../../shared/errors/AppError.js";
import type { OnboardingGuideDrafter, OnboardingGuideLoader } from "../../../domain/interfaces/IOnboardingGuideSource.js";
import type { OnboardingGuide } from "../../../domain/onboarding/guideView.js";

/** Reading order and hotspots for a newcomer (read access, checked by the route). Facts only: no AI is asked. */
export class OnboardingGuideUseCase {
  constructor(
    private readonly load: OnboardingGuideLoader,
    private readonly drafter: OnboardingGuideDrafter,
  ) {}

  /** A first draft of a learning path for a mentor to edit (write access, checked by the route); nothing is saved. */
  draft(projectId: string, query: { language?: unknown }) {
    return this.drafter(projectId, query.language === "vi" ? "vi" : "en");
  }

  async get(projectId: string, query: { snapshotId?: unknown; days?: unknown }): Promise<OnboardingGuide> {
    const { snapshotId, days } = query;
    if (snapshotId !== undefined && snapshotId !== "" && (typeof snapshotId !== "string" || !mongoose.isValidObjectId(snapshotId))) {
      throw new BadRequestError("Invalid snapshot ID");
    }
    let window: number | undefined;
    if (days !== undefined && days !== "") {
      window = Number(days);
      if (!Number.isInteger(window) || window < 7 || window > 365) throw new BadRequestError("days must be a whole number from 7 to 365");
    }
    return this.load(projectId, (snapshotId as string) || undefined, window ? { days: window } : {});
  }
}
