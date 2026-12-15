import type { ISnapshotRepository } from "../../../domain/interfaces/ISnapshotRepository.js";
import type { IProjectLookup } from "../../../domain/interfaces/IProjectLookup.js";
import { loadProject } from "./loadOwnedProject.js";
import type { PaginatedResult } from "../../../shared/utils/apiResponse.js";

export interface GetSnapshotsOptions {
  summary?: boolean;
  skip?: number;
  limit?: number;
}

export class GetSnapshotsUseCase {
  constructor(private readonly snapshots: ISnapshotRepository, private readonly projects: IProjectLookup) {}

  /** `summary` leaves out the dependency graph, which is most of a snapshot's size. */
  public async execute(
    projectId: string,
    userIdOrSkip?: string | number,
    optionsOrLimit?: boolean | number | GetSnapshotsOptions,
  ): Promise<PaginatedResult<Record<string, unknown>> | any[]> {
    let userId: string | undefined;
    let summary = false;
    let skip: number | undefined;
    let limit: number | undefined;

    if (typeof userIdOrSkip === "number") {
      skip = userIdOrSkip;
      if (typeof optionsOrLimit === "number") {
        limit = optionsOrLimit;
      }
    } else {
      userId = userIdOrSkip;
      if (typeof optionsOrLimit === "boolean") {
        summary = optionsOrLimit;
      } else if (typeof optionsOrLimit === "object" && optionsOrLimit !== null) {
        summary = !!optionsOrLimit.summary;
        skip = optionsOrLimit.skip;
        limit = optionsOrLimit.limit;
      }
    }

    if (userId) {
      await loadProject(this.projects, projectId);
    }

    const { items, total } = await this.snapshots.findPage(projectId, { summary, skip, limit });

    if (typeof skip === "number" || typeof limit === "number") {
      return { items, total };
    }

    return items;
  }
}
