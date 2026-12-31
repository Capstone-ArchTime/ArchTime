import type { NextFunction, Request, Response } from "express";
import type {
  CheckConformanceUseCase, DecideFindingUseCase, ExplainFindingUseCase, ListConformanceUseCase, ProjectPerson, ReadCodeImportsUseCase, UnreadFindingsUseCase,
} from "../../application/use-cases/conformance/ConformanceUseCases.js";
import { FindingPresenter, type FindingView } from "../../application/use-cases/conformance/FindingView.js";
import type { IConformanceFinding } from "../../domain/entities/ConformanceFinding.js";
import type { FindingNotifier } from "../../application/use-cases/conformance/FindingNotifier.js";
import { ForbiddenError, UnauthorizedError } from "../../shared/errors/AppError.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

export class ConformanceController {
  constructor(
    private readonly check: CheckConformanceUseCase,
    private readonly list: ListConformanceUseCase,
    private readonly decide: DecideFindingUseCase,
    private readonly explain: ExplainFindingUseCase,
    private readonly unreadFindings?: UnreadFindingsUseCase,
    private readonly notifier?: Pick<FindingNotifier, "notify">,
    /** Queues the check as a background job (MiningService); without it the check runs in the request. */
    private readonly startCheckJob?: (projectId: string, userId: string, force: boolean) => Promise<string>,
    private readonly codeImports?: ReadCodeImportsUseCase,
    private readonly presenter: FindingPresenter = new FindingPresenter(async () => new Map()),
    /** Whom a fix can be given to. */
    private readonly people: (projectId: string) => Promise<ProjectPerson[]> = async () => [],
  ) {}

  private async view(req: Request, findings: IConformanceFinding[]): Promise<FindingView[]> {
    return this.presenter.present(findings, { repoUrl: req.project?.repoUrl, people: req.projectAccess?.role !== "viewer" });
  }

  /** GET /api/projects/:id/conformance/assignees — the active people of the project, for the project manager to choose from. */
  assignees = async (req: Request, res: Response, next: NextFunction) => {
    try { sendSuccess(res, { assignees: await this.people(req.params.id) }); } catch (error) { next(error); }
  };

  /**
   * POST /api/projects/:id/conformance/notify — e-mail the new findings now, instead of waiting for the next fetch or
   * mine. Same rules as the automatic e-mail: open, undecided findings nobody was told about, each e-mailed once.
   */
  notify = async (req: Request, res: Response, next: NextFunction) => {
    try {
      this.user(req);
      if (!this.notifier) throw new Error("E-mail notifications are not configured.");
      sendSuccess(res, await this.notifier.notify(req.params.id));
    } catch (error) { next(error); }
  };

  /** GET /api/conformance/unread — MSG26: open findings each project manager has not looked at, per project. */
  unread = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = this.user(req);
      if (!this.unreadFindings) { sendSuccess(res, { total: 0, projects: [] }); return; }
      sendSuccess(res, await this.unreadFindings.unread({ userId, role: req.user?.role ?? "user" }));
    } catch (error) { next(error); }
  };

  /** POST /api/projects/:id/conformance/seen — the person has looked at this project's findings. */
  seen = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = this.user(req);
      await this.unreadFindings?.markSeen(req.params.id, userId);
      sendSuccess(res, { seen: true });
    } catch (error) { next(error); }
  };

  private user(req: Request): string {
    const userId = req.user?.userId;
    if (!userId) throw new UnauthorizedError();
    return userId;
  }

  overview = async (req: Request, res: Response, next: NextFunction) => {
    try { sendSuccess(res, await this.list.overview(req.params.id)); } catch (error) { next(error); }
  };

  /** GET /api/projects/:id/conformance/code — files and imports of the newest mined commit, for the diagram editor. */
  code = async (req: Request, res: Response, next: NextFunction) => {
    try { sendSuccess(res, { code: (await this.codeImports?.execute(req.params.id)) ?? null }); } catch (error) { next(error); }
  };

  findings = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const status = text(req.query.status);
      const findings = await this.list.findings(req.params.id, {
        snapshotId: text(req.query.snapshotId), type: text(req.query.type),
        status: status as "open" | "decided" | "resolved" | undefined,
        limit: req.query.limit ? Number(req.query.limit) || undefined : undefined,
      });
      sendSuccess(res, { findings: await this.view(req, findings) });
    } catch (error) { next(error); }
  };

  /**
   * POST /api/projects/:id/conformance — starts the check as a background job and answers at once with its id (202);
   * the page follows it through the overview. `?wait=1` checks right away and answers with the summary (scripts, tests).
   */
  run = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = this.user(req);
      const force = req.body?.force === true;
      if (req.query.wait === "1" || req.query.wait === "true" || !this.startCheckJob) {
        sendSuccess(res, await this.check.execute(req.params.id, { force }), { message: "Conformance check finished." });
        return;
      }
      // Nothing to check against: say so now rather than through a failed job.
      await this.list.assertCheckable(req.params.id);
      const jobId = await this.startCheckJob(req.params.id, userId, force);
      sendSuccess(res, { jobId }, { statusCode: 202, message: "Conformance check started in the background." });
    } catch (error) { next(error); }
  };

  decision = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const finding = await this.decide.execute({
        projectId: req.params.id, findingId: req.params.findingId, decision: req.body?.decision, note: req.body?.note, assigneeId: req.body?.assigneeId, userId: this.user(req),
      });
      sendSuccess(res, { finding: (await this.view(req, [finding]))[0] });
    } catch (error) { next(error); }
  };

  explanation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const refresh = req.body?.refresh === true;
      // Asking the model again costs money: only people who can change the project may do it. The first answer is shared.
      if (refresh && !req.projectAccess?.actions.has("write")) throw new ForbiddenError("Only project managers can ask for a new explanation.");
      const finding = await this.explain.execute({ projectId: req.params.id, findingId: req.params.findingId, userId: this.user(req), refresh, viewer: !req.projectAccess?.actions.has("propose") });
      sendSuccess(res, { finding: (await this.view(req, [finding]))[0] });
    } catch (error) { next(error); }
  };
}
