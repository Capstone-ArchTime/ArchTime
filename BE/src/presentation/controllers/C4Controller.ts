import type { NextFunction, Request, Response } from "express";
import type { C4UseCase } from "../../application/use-cases/projects/C4UseCase.js";
import { NotFoundError } from "../../shared/errors/AppError.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";

/** The C4 views of a workspace. Every answer is a C4Result: { status, data? | reason? | message? }. */
export class C4Controller {
  constructor(private readonly c4: C4UseCase) {}

  private projectId(req: Request): string {
    if (!req.project) throw new NotFoundError("Workspace not found.");
    return req.project.id;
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

  public timeline = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.timeline(this.projectId(req), req.query.snapshotId));
  });

  public containers = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.containers(this.projectId(req), req.query.snapshotId));
  });

  public analyze = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.analyze(this.projectId(req), req.body?.snapshotId ?? req.query.snapshotId));
  });

  public evidence = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.evidence(this.projectId(req), String(req.params.relationshipId ?? ""), req.query.snapshotId, {
      offset: req.query.offset, limit: req.query.limit, status: req.query.status, q: req.query.q, targets: req.query.targets,
    }));
  });

  public components = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.components(this.projectId(req), String(req.params.containerId ?? ""), req.query.snapshotId));
  });

  public componentFiles = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.componentFiles(this.projectId(req), String(req.params.containerId ?? ""), String(req.params.componentId ?? ""), req.query.snapshotId));
  });

  public health = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.health(this.projectId(req), String(req.params.containerId ?? ""), req.query.snapshotId));
  });
  public responsibilities = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.responsibilities(this.projectId(req), String(req.params.containerId ?? ""), req.query.snapshotId));
  });

  public screens = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.screens(this.projectId(req), String(req.params.containerId ?? ""), req.query.snapshotId));
  });

  public entrypoints = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.entrypoints(this.projectId(req), String(req.params.containerId ?? ""), req.query.snapshotId));
  });

  public flow = this.handle(async (req, res) => {
    sendSuccess(res, await this.c4.flow(this.projectId(req), String(req.params.containerId ?? ""), String(req.params.entryId ?? ""), req.query.snapshotId));
  });
}
