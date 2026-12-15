import type { IMiningJobRepository, MiningJobFilter } from "../../../domain/interfaces/IMiningJobRepository.js";
import { UserRole } from "../../../domain/entities/User.js";
import type { PaginatedResult } from "../../../shared/utils/apiResponse.js";
import type { AccessUser, ProjectAccessPolicy } from "../../services/ProjectAccessPolicy.js";

/**
 * Mining jobs the caller may see: those of projects they can read. System Administrators see every job (they
 * monitor the platform; a job carries metadata, not project content).
 */
export class GetMiningJobsUseCase {
  constructor(private readonly jobs: IMiningJobRepository, private readonly accessPolicy?: Pick<ProjectAccessPolicy, "readableProjects">) {}

  public async execute(
    skip: number,
    limit: number,
    user?: AccessUser,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    const filter: MiningJobFilter = {};
    if (user && this.accessPolicy && user.role !== UserRole.SYSTEM_ADMINISTRATOR) {
      const readable = await this.accessPolicy.readableProjects(user);
      if (readable.length === 0) return { items: [], total: 0 };
      filter.projectIds = readable.map(r => r.project.id);
    }
    return this.jobs.findPage(filter, skip, limit);
  }
}
