import mongoose from "mongoose";
import { BadRequestError } from "../../../shared/errors/AppError.js";
import type { OnboardingGuideDrafter, OnboardingGuideLoader, OnboardingProseWriter, PathArchitectureLoader, SnapshotChangesLoader } from "../../../domain/interfaces/IOnboardingGuideSource.js";
import type { OnboardingGuide, SnapshotChanges } from "../../../domain/onboarding/guideView.js";

/** Reading order and hotspots for a newcomer (read access, checked by the route). Facts only: no AI is asked. */
export class OnboardingGuideUseCase {
  constructor(
    private readonly load: OnboardingGuideLoader,
    private readonly drafter: OnboardingGuideDrafter,
    private readonly changesOf?: SnapshotChangesLoader,
    private readonly writer?: OnboardingProseWriter,
    private readonly architectureOf?: PathArchitectureLoader,
  ) {}

  /** Which workspace and which architecture (drawn diagram, else mined) the learning paths are written against (read access). */
  architecture(projectId: string) {
    if (!this.architectureOf) throw new Error("No architecture loader was given");
    return this.architectureOf(projectId);
  }

  /**
   * J2: the draft with an AI's explanations and suggested questions, each sentence labelled and checked (write access,
   * checked by the route). Charged to the workspace's AI credit; nothing is saved.
   */
  aiDraft(projectId: string, userId: string, body: { language?: unknown; modelId?: unknown }, signal?: AbortSignal) {
    if (!this.writer) throw new Error("No writer for AI drafts was given");
    const modelId = typeof body?.modelId === "string" && body.modelId.trim() ? body.modelId.trim() : undefined;
    return this.writer(projectId, userId, { language: body?.language === "vi" ? "vi" : "en", modelId, signal });
  }

  /** A first draft of a learning path for a mentor to edit (write access, checked by the route); nothing is saved. */
  draft(projectId: string, query: { language?: unknown }) {
    return this.drafter(projectId, query.language === "vi" ? "vi" : "en");
  }

  async get(projectId: string, query: { snapshotId?: unknown; days?: unknown }): Promise<OnboardingGuide> {
    const { snapshotId, options } = this.parse(query);
    return this.load(projectId, snapshotId, options);
  }

  /** The files each commit in the window before the snapshot changed, for the hotspots of the architecture page (read access). */
  async changes(projectId: string, query: { snapshotId?: unknown; days?: unknown }): Promise<SnapshotChanges> {
    if (!this.changesOf) throw new Error("No source for the changed files was given");
    const { snapshotId, options } = this.parse(query);
    return this.changesOf(projectId, snapshotId, options);
  }

  private parse(query: { snapshotId?: unknown; days?: unknown }): { snapshotId?: string; options: { days?: number } } {
    const { snapshotId, days } = query;
    if (snapshotId !== undefined && snapshotId !== "" && (typeof snapshotId !== "string" || !mongoose.isValidObjectId(snapshotId))) {
      throw new BadRequestError("Invalid snapshot ID");
    }
    let window: number | undefined;
    if (days !== undefined && days !== "") {
      window = Number(days);
      if (!Number.isInteger(window) || window < 7 || window > 365) throw new BadRequestError("days must be a whole number from 7 to 365");
    }
    return { snapshotId: (snapshotId as string) || undefined, options: window ? { days: window } : {} };
  }
}
