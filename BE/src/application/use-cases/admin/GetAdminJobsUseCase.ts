import { JobKind, JobStatus } from "../../../domain/entities/MiningJob.js";
import type { AdminJobFilter, IAdminJobQuery } from "../../../domain/interfaces/IAdminJobQuery.js";
import { buildPaginationMeta, type PaginationMeta } from "../../../shared/utils/apiResponse.js";

export interface GetAdminJobsInput {
  page?: number;
  limit?: number;
  status?: string;
  projectId?: string;
  kind?: string;
  search?: string;
}

export interface AdminJobItem {
  id: string;
  projectId: string;
  projectName?: string;
  projectRepoUrl?: string;
  requester?: {
    id: string;
    name: string;
    email: string;
  };
  status: JobStatus;
  kind: JobKind;
  stage: string;
  progress: number;
  total: number;
  processed: number;
  failedCommits: number;
  error?: string;
  startedAt?: Date;
  finishedAt?: Date;
  cancelledAt?: Date;
  cancelledBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface GetAdminJobsResult {
  jobs: AdminJobItem[];
  meta: PaginationMeta;
}

export class GetAdminJobsUseCase {
  constructor(private readonly jobQuery: IAdminJobQuery) {}

  async execute(input: GetAdminJobsInput): Promise<GetAdminJobsResult> {
    const page = Math.max(1, input.page ? Number(input.page) : 1);
    const limit = Math.max(1, Math.min(100, input.limit ? Number(input.limit) : 10));
    const skip = (page - 1) * limit;

    const filter: AdminJobFilter = {};
    // An unknown status or kind is ignored, not an error.
    if (input.status && Object.values(JobStatus).includes(input.status as JobStatus)) {
      filter.status = input.status as JobStatus;
    }
    if (input.kind && Object.values(JobKind).includes(input.kind as JobKind)) {
      filter.kind = input.kind as JobKind;
    }
    if (input.projectId) {
      filter.projectId = input.projectId;
    }
    if (input.search && input.search.trim()) {
      filter.search = input.search;
    }

    const { rows, total } = await this.jobQuery.findPage(filter, skip, limit);

    const jobs: AdminJobItem[] = rows.map(({ job: doc, project: proj, requester: user }) => {
      return {
        id: doc.id,
        projectId: String(doc.projectId),
        projectName: proj?.name,
        projectRepoUrl: proj?.repoUrl,
        requester: user,
        status: doc.status as JobStatus,
        kind: doc.kind as JobKind,
        stage: doc.stage,
        progress: doc.progress ?? 0,
        total: doc.total ?? 0,
        processed: doc.processed ?? 0,
        failedCommits: doc.failedCommits ?? 0,
        error: doc.error,
        startedAt: doc.startedAt,
        finishedAt: doc.finishedAt,
        cancelledAt: doc.cancelledAt,
        cancelledBy: doc.cancelledBy,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      };
    });

    const meta = buildPaginationMeta(total, page, limit);

    return { jobs, meta };
  }
}
