import { miningOverviewMetadataView, projectMetadataView } from "../../application/services/metadataView.js";
import type { Request, Response, NextFunction } from "express";
import type { RegisterProjectUseCase } from "../../application/use-cases/projects/RegisterProjectUseCase.js";
import type { GetAllProjectsUseCase } from "../../application/use-cases/projects/GetAllProjectsUseCase.js";
import type { GetProjectByIdUseCase } from "../../application/use-cases/projects/GetProjectByIdUseCase.js";
import type { DeleteProjectUseCase } from "../../application/use-cases/projects/DeleteProjectUseCase.js";
import type { MineProjectUseCase } from "../../application/use-cases/projects/MineProjectUseCase.js";
import type { GetSnapshotsUseCase } from "../../application/use-cases/projects/GetSnapshotsUseCase.js";
import type { GetMiningJobsUseCase } from "../../application/use-cases/projects/GetMiningJobsUseCase.js";
import type { CompareSnapshotsUseCase } from "../../application/use-cases/projects/CompareSnapshotsUseCase.js";
import { MiningWorkflowUseCase } from "../../application/use-cases/projects/MiningWorkflowUseCase.js";
import { ArchitectureUseCase } from "../../application/use-cases/projects/ArchitectureUseCase.js";
import type { GetEvidencesUseCase } from "../../application/use-cases/projects/GetEvidencesUseCase.js";
import type { RepositoryTokenUseCase } from "../../application/use-cases/projects/RepositoryTokenUseCase.js";
import type { ViewerAccessUseCase } from "../../application/use-cases/projects/ViewerAccessUseCase.js";
import { BadRequestError, NotFoundError, UnauthorizedError } from "../../shared/errors/AppError.js";
import { AuditAction } from "../../domain/entities/AuditLog.js";
import { AuditService } from "../../infrastructure/services/AuditService.js";
import { sendSuccess, parsePaginationParams, buildPaginationMeta } from "../../shared/utils/apiResponse.js";
import { MongoSystemSettingsRepository } from "../../infrastructure/repositories/MongoSystemSettingsRepository.js";
import { MongoProjectLookup } from "../../infrastructure/repositories/MongoProjectLookup.js";
import { MongoMiningJobRepository } from "../../infrastructure/repositories/MongoMiningJobRepository.js";
import { miningJobQueue } from "../../infrastructure/services/MiningService.js";
import { architectureDependencies } from "../../infrastructure/services/architecturePorts.js";

export class ProjectController {
  constructor(
    private readonly registerProjectUseCase: RegisterProjectUseCase,
    private readonly getAllProjectsUseCase: GetAllProjectsUseCase,
    private readonly deleteProjectUseCase: DeleteProjectUseCase,
    private readonly mineProjectUseCase: MineProjectUseCase,
    private readonly getSnapshotsUseCase: GetSnapshotsUseCase,
    private readonly getMiningJobsUseCase: GetMiningJobsUseCase,
    private readonly compareSnapshotsUseCase: CompareSnapshotsUseCase,
    private readonly getEvidencesUseCase: GetEvidencesUseCase,
    private readonly getProjectByIdUseCase: GetProjectByIdUseCase | undefined,
    private readonly miningWorkflowUseCase: MiningWorkflowUseCase = new MiningWorkflowUseCase(new MongoProjectLookup(), miningJobQueue, new MongoMiningJobRepository()),
    private readonly architectureUseCase: ArchitectureUseCase = new ArchitectureUseCase(new MongoSystemSettingsRepository(), architectureDependencies()),
    private readonly viewerAccessUseCase?: ViewerAccessUseCase,
    private readonly repositoryToken?: RepositoryTokenUseCase,
  ) {}

  /** UC-16, BR-17: what viewers of a public personal workspace may do. Read by its readers, changed by its owner. */
  public getViewerAccess = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!this.viewerAccessUseCase) throw new NotFoundError("Not available.");
      sendSuccess(res, { viewerAccess: await this.viewerAccessUseCase.get(req.params.id) });
    } catch (error) { next(error); }
  };

  public updateViewerAccess = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!this.viewerAccessUseCase) throw new NotFoundError("Not available.");
      const viewerAccess = await this.viewerAccessUseCase.update(req.params.id, req.body ?? {});
      sendSuccess(res, { viewerAccess }, { message: "Viewer settings saved." });
    } catch (error) { next(error); }
  };

  /** The owner of a private personal workspace gives its repository token again. The token is in no answer and no log. */
  public replaceRepositoryToken = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!this.repositoryToken || !req.project || !req.user) throw new NotFoundError("Not available.");
      sendSuccess(res, await this.repositoryToken.replace(req.project, req.projectAccess, req.user.userId, req.body?.token), { message: "The repository token was checked and saved." });
    } catch (error) { next(error); }
  };

  public registerProject = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { name, description, repoUrl, visibility, token, organizationId, credentialId, ownerUserId, pmUserId } = req.body;

      const project = await this.registerProjectUseCase.execute({
        name,
        description,
        repoUrl,
        visibility,
        token,
        userId,
        organizationId,
        credentialId,
        ownerUserId,
        pmUserId,
      });

      sendSuccess(res, { project }, {
        statusCode: 201,
        message: "Workspace registered successfully.",
      });
    } catch (error) {
      next(error);
    }
  };

  public getProjects = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { page, limit, skip } = parsePaginationParams(req.query);
      const scope = req.query.scope as any;
      const search = (req.query.search ?? req.query.q) as string | undefined;

      const { items, total } = await this.getAllProjectsUseCase.execute({
        userId,
        userRole: req.user?.role,
        scope,
        search,
        skip,
        limit,
      });

      sendSuccess(res, { projects: items }, {
        meta: buildPaginationMeta(total, page, limit),
      });
    } catch (error) {
      next(error);
    }
  };

  public getProjectById = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { id } = req.params;
      if (this.getProjectByIdUseCase) {
        const project = await this.getProjectByIdUseCase.execute(
          id,
          userId,
          req.user?.role,
          req.projectAccess,
        );
        // Metadata only (an Organization Admin without a project role, a System Administrator): no repository details.
        const repositoryToken = req.project ? await this.repositoryToken?.view(req.project, req.projectAccess) : null;
        sendSuccess(res, { project: req.projectAccess && !req.projectAccess.actions.has("read") ? projectMetadataView(project) : { ...project, ...(repositoryToken ? { repositoryToken } : {}) } });
      } else {
        // Fallback to repository
        const project = req.project;
        if (!project) throw new NotFoundError("Workspace not found.");
        sendSuccess(res, { project });
      }
    } catch (error) {
      next(error);
    }
  };

  public deleteProject = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      // checkRole("owner") has already allowed only the project owner or an owner of its organization.
      const { id } = req.params;
      const deleted = await this.deleteProjectUseCase.execute(id);

      if (!deleted) throw new NotFoundError("Workspace not found or unauthorized.");

      sendSuccess(res, null, { message: "Workspace deleted successfully." });
    } catch (error) {
      next(error);
    }
  };

  public mineProject = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { id } = req.params;
      const jobId = await this.mineProjectUseCase.execute(id, userId, req.body);

      sendSuccess(res, { jobId }, { message: "Mining job started." });
    } catch (error) {
      next(error);
    }
  };

  public getSnapshots = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { id } = req.params;
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const summary = req.query.summary === "1" || req.query.summary === "true";
      const hasPagination = req.query.page !== undefined || req.query.limit !== undefined;

      if (hasPagination) {
        const { page, limit, skip } = parsePaginationParams(req.query);
        const result = (await this.getSnapshotsUseCase.execute(id, userId, {
          summary,
          skip,
          limit,
        })) as { items: any[]; total: number };

        sendSuccess(res, { snapshots: result.items }, {
          meta: buildPaginationMeta(result.total, page, limit),
        });
      } else {
        const snapshots = (await this.getSnapshotsUseCase.execute(
          id,
          userId,
          summary,
        )) as any[];
        sendSuccess(res, { snapshots });
      }
    } catch (error) {
      next(error);
    }
  };

  public getMiningJobs = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { page, limit, skip } = parsePaginationParams(req.query);
      const { items, total } = await this.getMiningJobsUseCase.execute(
        skip,
        limit,
        req.user ? { userId: req.user.userId, role: req.user.role } : undefined,
      );

      sendSuccess(res, { jobs: items }, {
        meta: buildPaginationMeta(total, page, limit),
      });
    } catch (error) {
      next(error);
    }
  };

  public compareSnapshots = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { baseId, targetId } = req.query;
      if (
        !baseId || !targetId ||
        typeof baseId !== "string" ||
        typeof targetId !== "string"
      ) {
        throw new BadRequestError(
          "Missing required query parameters: baseId, targetId.",
          "VALIDATION_ERROR",
        );
      }

      const result = await this.compareSnapshotsUseCase.execute(baseId, targetId, req.params.id);
      sendSuccess(res, result);
    } catch (error) {
      next(error);
    }
  };

  public getEvidences = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    try {
      const { id } = req.params;
      const { page, limit, skip } = parsePaginationParams(req.query);
      const { items, total } = await this.getEvidencesUseCase.execute(
        id,
        skip,
        limit,
      );

      sendSuccess(res, { evidences: items }, {
        meta: buildPaginationMeta(total, page, limit),
      });
    } catch (error) {
      next(error);
    }
  };

  public scanProject = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      const jobId = await this.miningWorkflowUseCase.scan(req.params.id, userId);
      res.status(202).json({ success: true, data: { jobId } });
    } catch (error: any) {
      next(error);
    }
  };

  public getMiningOverview = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      const overview = await this.miningWorkflowUseCase.overview(req.params.id, userId);
      const metadataOnly = req.projectAccess && !req.projectAccess.actions.has("read");
      res.status(200).json({ success: true, data: metadataOnly ? miningOverviewMetadataView(overview) : overview });
    } catch (error: any) {
      next(error);
    }
  };

  public estimateMining = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      const estimate = await this.miningWorkflowUseCase.estimate(req.params.id, userId, req.query);
      res.status(200).json({ success: true, data: estimate });
    } catch (error: any) {
      next(error);
    }
  };

  public cancelMiningJob = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      const job = await this.miningWorkflowUseCase.cancel(req.params.jobId, { userId, role: req.user!.role });
      res.status(200).json({ success: true, data: { job } });
    } catch (error: any) {
      next(error);
    }
  };

  public getArchitectureOverview = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      const data = await this.architectureUseCase.overview(req.params.id, userId, req.query.snapshotId, req.query.depth);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  public getArchitecture = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      const data = await this.architectureUseCase.get(req.params.id, userId, req.query.snapshotId);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  public generateArchitecture = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      const data = await this.architectureUseCase.generate(req.params.id, userId, req.body);
      res.status(200).json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  public refineArchitecture = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      const jobId = await this.architectureUseCase.refine(req.params.id, userId, req.body);
      res.status(202).json({ success: true, data: { jobId } });
    } catch (error: any) {
      next(error);
    }
  };

  public getRefinePreview = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user!.userId as string;
      sendSuccess(res, await this.architectureUseCase.refinePreview(req.params.id, userId, req.query));
    } catch (error) { next(error); }
  };

  public getRefinements = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try { sendSuccess(res, { refinements: await this.architectureUseCase.refinements(req.params.id, req.query) }); } catch (error) { next(error); }
  };

  public getRefinement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try { sendSuccess(res, await this.architectureUseCase.refinement(req.params.id, req.params.refinementId)); } catch (error) { next(error); }
  };

  public applyRefinement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try { sendSuccess(res, await this.architectureUseCase.decideRefinement(req.params.id, (req as any).user!.userId, req.params.refinementId, "apply", req.body)); } catch (error) { next(error); }
  };

  public discardRefinement = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try { sendSuccess(res, await this.architectureUseCase.decideRefinement(req.params.id, (req as any).user!.userId, req.params.refinementId, "discard")); } catch (error) { next(error); }
  };

  public getArchitectureAiReading = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user!.userId as string;
      sendSuccess(res, { reading: await this.architectureUseCase.aiReading(req.params.id, userId, req.query.snapshotId) });
    } catch (error) { next(error); }
  };

  public readArchitectureWithAi = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user!.userId as string;
      sendSuccess(res, { reading: await this.architectureUseCase.readWithAi(req.params.id, userId, req.body) });
    } catch (error) { next(error); }
  };

  public getArchitectureReference = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      res.status(200).json({ success: true, data: { components: await this.architectureUseCase.getReference(req.params.id, userId) } });
    } catch (error: any) {
      next(error);
    }
  };

  /** CF-07: GET /:id/architecture/versions. */
  public getArchitectureVersions = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      sendSuccess(res, { versions: await this.architectureUseCase.versions(req.params.id) });
    } catch (error) { next(error); }
  };

  /** CF-07: PUT /:id/architecture/versions/:snapshotId { milestone?, confirmed?, note? } (project managers). */
  public setArchitectureVersion = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user!.userId as string;
      const version = await this.architectureUseCase.setVersion(req.params.id, userId, req.params.snapshotId, req.body);
      await AuditService.log({ action: AuditAction.ARCHITECTURE_VERSION_UPDATE, userId, targetType: "project", targetId: req.params.id,
        details: { snapshotId: version.snapshotId, kind: version.kind, confirmed: version.confirmed }, ipAddress: req.ip, userAgent: req.get("user-agent") });
      sendSuccess(res, { version });
    } catch (error) { next(error); }
  };

  /** CF-07: GET /:id/architecture/change-reviews?before=&after=. */
  public getChangeReviews = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      sendSuccess(res, { reviews: await this.architectureUseCase.changeReviews(req.params.id, req.query) });
    } catch (error) { next(error); }
  };

  /** CF-07: PUT /:id/architecture/change-reviews { before, after, changeKey, status, note? } (project managers). */
  public reviewChange = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user!.userId as string;
      const review = await this.architectureUseCase.reviewChange(req.params.id, userId, req.body);
      await AuditService.log({ action: AuditAction.ARCHITECTURE_CHANGE_REVIEW, userId, targetType: "project", targetId: req.params.id,
        details: { changeKey: review.changeKey, status: review.status, before: req.body?.before, after: req.body?.after }, ipAddress: req.ip, userAgent: req.get("user-agent") });
      sendSuccess(res, { review });
    } catch (error) { next(error); }
  };

  public getArchitecturePackages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      sendSuccess(res, await this.architectureUseCase.packageChanges(req.params.id, (req as any).user!.userId as string, req.query));
    } catch (error) { next(error); }
  };

  public getArchitectureMatch = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      res.status(200).json({ success: true, data: await this.architectureUseCase.match(req.params.id, userId, req.query) });
    } catch (error: any) {
      next(error);
    }
  };

  public getArchitectureLineage = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      res.status(200).json({ success: true, data: await this.architectureUseCase.lineage(req.params.id, userId) });
    } catch (error: any) {
      next(error);
    }
  };

  public getArchitectureEvaluation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      res.status(200).json({ success: true, data: await this.architectureUseCase.evaluation(req.params.id, userId, req.query) });
    } catch (error: any) {
      next(error);
    }
  };

  public saveArchitectureReference = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      res.status(200).json({ success: true, data: { components: await this.architectureUseCase.saveReference(req.params.id, userId, req.body) } });
    } catch (error: any) {
      next(error);
    }
  };

  public getEvidenceImpact = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      res.status(200).json({ success: true, data: await this.architectureUseCase.evidenceImpact(req.params.id, userId, req.params.evidenceId) });
    } catch (error: any) {
      next(error);
    }
  };

  public getArchitectureImpact = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      res.status(200).json({ success: true, data: await this.architectureUseCase.commitImpacts(req.params.id, userId, req.query) });
    } catch (error: any) {
      next(error);
    }
  };

  public getArchitectureRuns = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = (req as any).user?.userId;
      if (!userId) {
        res.status(401).json({ success: false, message: "Unauthorized" });
        return;
      }
      // Project managers and owners (who may write to the project) see every user's runs; anyone else, only their own.
      const { runs, totals, meta } = await this.architectureUseCase.runs(req.params.id, userId, req.query, req.projectAccess?.actions.has("write") === true);
      res.status(200).json({ success: true, data: { runs, totals }, meta });
    } catch (error: any) {
      next(error);
    }
  };
}
