import mongoose from "mongoose";
import { BadRequestError } from "../../../shared/errors/AppError.js";
import { OnboardingGuideService, type OnboardingGuide } from "../../../infrastructure/services/OnboardingGuideService.js";
import { OnboardingProseService } from "../../../infrastructure/services/OnboardingProseService.js";

/** Reading order and hotspots for a newcomer (read access, checked by the route). Facts only: no AI is asked. */
export class OnboardingGuideUseCase {
  constructor(
    private readonly load: typeof OnboardingGuideService.get = (...args) => OnboardingGuideService.get(...args),
    private readonly drafter: typeof OnboardingGuideService.draft = (...args) => OnboardingGuideService.draft(...args),
    private readonly writer: typeof OnboardingProseService.write = (...args) => OnboardingProseService.write(...args),
  ) {}

  /**
   * J2: the draft with an AI's explanations and suggested questions, each sentence labelled and checked (write access,
   * checked by the route). Charged to the workspace's AI credit; nothing is saved.
   */
  aiDraft(projectId: string, userId: string, body: { language?: unknown; modelId?: unknown }, signal?: AbortSignal) {
    const modelId = typeof body?.modelId === "string" && body.modelId.trim() ? body.modelId.trim() : undefined;
    return this.writer(projectId, userId, { language: body?.language === "vi" ? "vi" : "en", modelId, signal });
  }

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
