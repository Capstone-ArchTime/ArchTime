import mongoose from "mongoose";
import { BadRequestError } from "../../../shared/errors/AppError.js";
import { OnboardingGuideService, type OnboardingGuide } from "../../../infrastructure/services/OnboardingGuideService.js";

/** Reading order and hotspots for a newcomer (read access, checked by the route). Facts only: no AI is asked. */
export class OnboardingGuideUseCase {
  constructor(private readonly load: typeof OnboardingGuideService.get = (...args) => OnboardingGuideService.get(...args)) {}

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
