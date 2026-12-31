import mongoose from "mongoose";
import type { IMiningJobQueue } from "../../../domain/interfaces/IMiningJobQueue.js";
import type { IMiningJobRepository } from "../../../domain/interfaces/IMiningJobRepository.js";
import type { IProjectLookup } from "../../../domain/interfaces/IProjectLookup.js";
import { parseMineRequest } from "../../../domain/mining/miningPlan.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../../shared/errors/AppError.js";
import { deniedMessage, type AccessUser, type ProjectAccessPolicy } from "../../services/ProjectAccessPolicy.js";
import { loadProject } from "./loadOwnedProject.js";

export class MiningWorkflowUseCase {
  constructor(
    private readonly projects: IProjectLookup,
    private readonly mining: IMiningJobQueue,
    private readonly jobs: Pick<IMiningJobRepository, "projectOf">,
    private readonly projectAccess?: Pick<ProjectAccessPolicy, "accessTo">,
  ) {}

  public async scan(projectId: string, userId: string): Promise<string> {
    await loadProject(this.projects, projectId);
    return this.mining.startScan(projectId, userId);
  }

  public async overview(projectId: string, userId: string) {
    return this.mining.overview(await loadProject(this.projects, projectId));
  }

  public async estimate(projectId: string, userId: string, query: { mode?: unknown; since?: unknown; until?: unknown; force?: unknown; milestonesOnly?: unknown }) {
    const project = await loadProject(this.projects, projectId);
    try {
      return await this.mining.estimate(project, parseMineRequest({ mode: "range", ...query, force: query.force === "true", milestonesOnly: query.milestonesOnly === "true" }));
    } catch (error: any) {
      if (error?.statusCode) throw error;
      throw new BadRequestError(error.message);
    }
  }

  /** Anyone who may mine the job's project (owner, organization owner, project manager) may cancel its job. */
  public async cancel(jobId: string, user: AccessUser) {
    if (!mongoose.isValidObjectId(jobId)) throw new BadRequestError("Invalid job ID");
    const projectId = await this.jobs.projectOf(jobId);
    if (!projectId) throw new NotFoundError("Job not found");
    if (this.projectAccess) {
      const found = await this.projectAccess.accessTo(projectId, user);
      // Someone who cannot see the project does not learn that the job exists.
      if (!found || !found.access.actions.has("metadata")) throw new NotFoundError("Job not found");
      if (!found.access.actions.has("write")) throw new ForbiddenError(deniedMessage(found.access, "write"));
    } else {
      await loadProject(this.projects, projectId);
    }
    return this.mining.cancel(jobId, { by: user.userId });
  }
}
