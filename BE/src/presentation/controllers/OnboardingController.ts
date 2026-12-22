import type { Request, Response, NextFunction } from "express";
import type { OnboardingPathUseCases } from "../../application/use-cases/onboarding/OnboardingPathUseCases.js";
import type { OnboardingLearningUseCases } from "../../application/use-cases/onboarding/OnboardingLearningUseCases.js";
import { OnboardingGuideUseCase } from "../../application/use-cases/onboarding/OnboardingGuideUseCase.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";
import { OnboardingGuideService } from "../../infrastructure/services/OnboardingGuideService.js";
import { OnboardingProseService } from "../../infrastructure/services/OnboardingProseService.js";
import { pathArchitecture } from "../../infrastructure/services/OnboardingArchitecture.js";
import { NotFoundError, UnauthorizedError } from "../../shared/errors/AppError.js";

export class OnboardingController {
  constructor(
    private readonly mentors: OnboardingPathUseCases,
    private readonly learners: OnboardingLearningUseCases,
    private readonly guide: OnboardingGuideUseCase = new OnboardingGuideUseCase(
      (...args) => OnboardingGuideService.get(...args),
      (...args) => OnboardingGuideService.draft(...args),
      (...args) => OnboardingGuideService.changes(...args),
      (...args) => OnboardingProseService.write(...args),
      projectId => pathArchitecture(projectId),
    ),
  ) {}

  /** The signed-in user and the project the route guard has already checked. */
  private scope(req: Request): { userId: string; projectId: string } {
    const userId = req.user?.userId;
    if (!userId) throw new UnauthorizedError();
    if (!req.project) throw new NotFoundError("Workspace not found.");
    return { userId, projectId: req.project.id };
  }

  private handle(action: (req: Request, res: Response) => Promise<void>) {
    return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        await action(req, res);
      } catch (error) {
        next(error);
      }
    };
  }

  // ── Everyone who can read the workspace: facts for a guide ──

  public guideFacts = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, { guide: await this.guide.get(projectId, { snapshotId: req.query.snapshotId, days: req.query.days }) });
  });

  public architecture = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, { architecture: await this.guide.architecture(projectId) });
  });

  public snapshotChanges = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, { changes: await this.guide.changes(projectId, { snapshotId: req.query.snapshotId, days: req.query.days }) });
  });

  // ── Mentors: the project's paths ──

  public pathDraft = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, { draft: await this.guide.draft(projectId, { language: req.query.language }) });
  });

  /** J2: the draft written by an AI; the request to the model stops if the mentor leaves. */
  public aiPathDraft = this.handle(async (req, res) => {
    const { userId, projectId } = this.scope(req);
    const abort = new AbortController();
    res.on("close", () => { if (!res.writableEnded) abort.abort(); });
    sendSuccess(res, { draft: await this.guide.aiDraft(projectId, userId, req.body ?? {}, abort.signal) });
  });

  public list = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, { paths: await this.mentors.list(projectId) });
  });

  public create = this.handle(async (req, res) => {
    const { userId, projectId } = this.scope(req);
    sendSuccess(res, { path: await this.mentors.create(projectId, userId, req.body) }, { statusCode: 201 });
  });

  public get = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, { path: await this.mentors.get(projectId, req.params.pathId) });
  });

  public update = this.handle(async (req, res) => {
    const { userId, projectId } = this.scope(req);
    sendSuccess(res, { path: await this.mentors.update(projectId, userId, req.params.pathId, req.body) });
  });

  public remove = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    await this.mentors.remove(projectId, req.params.pathId);
    sendSuccess(res, { deleted: true });
  });

  // ── Mentors: giving a path to people and seeing how far they have got ──

  public progress = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, await this.mentors.progress(projectId, req.params.pathId));
  });

  public assign = this.handle(async (req, res) => {
    const { userId, projectId } = this.scope(req);
    sendSuccess(res, await this.mentors.assign(projectId, req.params.pathId, userId, req.body?.userIds));
  });

  public unassign = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    await this.mentors.unassign(projectId, req.params.pathId, req.params.userId);
    sendSuccess(res, { unassigned: true });
  });

  /** F1: what moving a person to a newer plan version would do, before it is done. */
  public migrationPreview = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, { preview: await this.mentors.migrationPreview(projectId, req.params.pathId, req.params.userId, req.query.to) });
  });

  /** F1: moves a person to a newer plan version, as previewed. */
  public migrate = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, await this.mentors.migrate(projectId, req.params.pathId, req.params.userId, req.body));
  });

  /** F1: pauses or resumes a person's path. */
  public setState = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, await this.mentors.setState(projectId, req.params.pathId, req.params.userId, req.body?.action));
  });

  /** F2: every answer given on the path, for the mentors. */
  public attempts = this.handle(async (req, res) => {
    const { projectId } = this.scope(req);
    sendSuccess(res, await this.mentors.attempts(projectId, req.params.pathId, typeof req.query.userId === "string" ? req.query.userId : undefined));
  });

  // ── Learners: only ever their own paths and progress ──

  public myPaths = this.handle(async (req, res) => {
    const userId = req.user?.userId;
    if (!userId) throw new UnauthorizedError();
    sendSuccess(res, { paths: await this.learners.myPaths(userId) });
  });

  public mine = this.handle(async (req, res) => {
    const { userId, projectId } = this.scope(req);
    sendSuccess(res, await this.learners.view(projectId, req.params.pathId, userId));
  });

  public complete = this.handle(async (req, res) => {
    const { userId, projectId } = this.scope(req);
    sendSuccess(res, await this.learners.complete(projectId, req.params.pathId, req.params.stepId, userId));
  });

  public reopen = this.handle(async (req, res) => {
    const { userId, projectId } = this.scope(req);
    sendSuccess(res, await this.learners.reopen(projectId, req.params.pathId, req.params.stepId, userId));
  });

  public answer = this.handle(async (req, res) => {
    const { userId, projectId } = this.scope(req);
    sendSuccess(res, await this.learners.answer(projectId, req.params.pathId, req.params.stepId, userId, req.body?.choice));
  });
}
