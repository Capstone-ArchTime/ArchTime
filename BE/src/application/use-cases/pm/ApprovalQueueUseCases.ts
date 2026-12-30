import type { IApprovalRequestRepository } from "../../../domain/interfaces/IApprovalRequestRepository.js";
import {
  ApprovalStatus,
  ApprovalType,
  type IApprovalRequest,
} from "../../../domain/entities/ApprovalRequest.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../../shared/errors/AppError.js";
import type { IWorkspaceRepository } from "../../../domain/interfaces/IWorkspaceRepository.js";
import type { IWorkspaceDiagram } from "../../../domain/entities/Workspace.js";
import type { LatestCommitLookup } from "../../../domain/interfaces/ILatestCommit.js";
import { settleConfirmation } from "../../../domain/architecture/canonical.js";
import type { ApprovalEvents } from "../notifications/NotificationUseCases.js";
import { settleComponentPaths } from "../workspace/SetComponentPathsUseCase.js";

/**
 * An architecture change request may carry the diagram it proposes (`data.diagram`: components and dependencies) and the
 * commit that introduced the change (`data.commit`). Approving it applies that diagram, confirms it and moves the baseline
 * to the commit (or the latest mined commit), so a confirmed diagram changes only through an approved request (BR-32).
 */
function proposedDiagram(data: unknown, stored?: IWorkspaceDiagram["components"]): Pick<IWorkspaceDiagram, "components" | "dependencies"> | null {
  const d = (data as { diagram?: unknown } | undefined)?.diagram as { components?: unknown; dependencies?: unknown } | undefined;
  if (!d) return null;
  if (!Array.isArray(d.components) || !Array.isArray(d.dependencies)) {
    throw new BadRequestError("The proposed diagram needs components and dependencies arrays.", "VALIDATION_ERROR");
  }
  // Path prefixes are checked as on a direct save (BR-27, MSG24): normalized, never shared by two components; a component
  // proposed without them keeps the ones it has.
  const components = settleComponentPaths(d.components as IWorkspaceDiagram["components"], stored);
  return { components, dependencies: d.dependencies as IWorkspaceDiagram["dependencies"] };
}

export interface FilterApprovalsInput {
  projectId: string;
  status?: ApprovalStatus;
  type?: ApprovalType;
  page?: number;
  limit?: number;
}

export interface CreateApprovalInput {
  projectId: string;
  title: string;
  description?: string;
  type?: ApprovalType;
  data?: Record<string, unknown>;
  requestedBy: string;
}

export interface ReviewApprovalInput {
  projectId: string;
  approvalId: string;
  reviewerId: string;
  reviewNote?: string;
}

export class GetProjectApprovalsUseCase {
  constructor(private readonly projectRepository: IProjectRepository, private readonly approvals: IApprovalRequestRepository) {}

  async execute(input: FilterApprovalsInput): Promise<{
    approvals: IApprovalRequest[];
    meta: { page: number; limit: number; total: number; totalPages: number };
  }> {
    const project = await this.projectRepository.findById(input.projectId);
    if (!project) throw new NotFoundError("Workspace not found.");

    const page = Math.max(1, input.page ? Number(input.page) : 1);
    const limit = Math.max(1, Math.min(100, input.limit ? Number(input.limit) : 10));
    const skip = (page - 1) * limit;

    const { items: approvals, total } = await this.approvals.findPage({ projectId: input.projectId, status: input.status, type: input.type }, skip, limit);

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      approvals,
      meta: { page, limit, total, totalPages },
    };
  }
}

export class CreateApprovalRequestUseCase {
  constructor(
    private readonly projectRepository: IProjectRepository,
    private readonly approvals: IApprovalRequestRepository,
    /** Tells the people who may answer it. */
    private readonly events?: Pick<ApprovalEvents, "requested">,
  ) {}

  async execute(input: CreateApprovalInput): Promise<IApprovalRequest> {
    const project = await this.projectRepository.findById(input.projectId);
    if (!project) throw new NotFoundError("Workspace not found.");

    if (!input.title?.trim()) {
      throw new BadRequestError("Approval request title is required.");
    }

    if ((input.type ?? ApprovalType.ARCHITECTURE_CHANGE) === ApprovalType.ARCHITECTURE_CHANGE) proposedDiagram(input.data);
    const created = await this.approvals.create({
      projectId: input.projectId,
      title: input.title.trim(),
      description: input.description?.trim() ?? "",
      type: input.type ?? ApprovalType.ARCHITECTURE_CHANGE,
      status: ApprovalStatus.PENDING,
      requestedBy: input.requestedBy,
      data: input.data ?? {},
    });
    await this.events?.requested(created);
    return created;
  }
}

export class GetApprovalDetailUseCase {
  constructor(private readonly approvals: IApprovalRequestRepository) {}

  async execute(projectId: string, approvalId: string): Promise<IApprovalRequest> {
    const approval = await this.approvals.findInProject(approvalId, projectId);
    if (!approval) throw new NotFoundError("Approval request not found.");

    return approval;
  }
}

export class ApproveRequestUseCase {
  constructor(
    private readonly approvals: IApprovalRequestRepository,
    private readonly workspaceRepository?: IWorkspaceRepository,
    private readonly latestCommit?: LatestCommitLookup,
    /** Tells the author. */
    private readonly events?: Pick<ApprovalEvents, "decided">,
  ) {}

  async execute(input: ReviewApprovalInput): Promise<IApprovalRequest> {
    const reviewed = await this.approvals.review(input.approvalId, input.projectId, async (approval) => {
      if (approval.status !== ApprovalStatus.PENDING) {
        throw new BadRequestError(
          `Cannot approve request that is already ${approval.status}.`,
        );
      }
      // BR-ACC-13: a request is approved by someone else than the person who made it, whatever their role. Its author may
      // still reject (withdraw) it, and a project manager can change the diagram directly, in their own name.
      if (approval.requestedBy === input.reviewerId) {
        throw new ForbiddenError("You cannot approve your own request. Ask another project manager.", "SELF_APPROVAL_FORBIDDEN");
      }

      const ws = approval.type === ApprovalType.ARCHITECTURE_CHANGE && this.workspaceRepository ? await this.workspaceRepository.findByProjectId(input.projectId) : null;
      const proposal = approval.type === ApprovalType.ARCHITECTURE_CHANGE ? proposedDiagram(approval.data, ws?.diagram?.components) : null;
      if (proposal && this.workspaceRepository) {
        if (!proposal.components.length) throw new BadRequestError("The proposed diagram has no component.", "VALIDATION_ERROR");
        const commit = (approval.data as { commit?: unknown } | undefined)?.commit;
        const baselineCommit = typeof commit === "string" && commit.trim() ? commit.trim() : this.latestCommit ? await this.latestCommit(input.projectId) : null;
        const revision = ws?.revision ?? 1;
        await this.workspaceRepository.save(
          {
            projectId: input.projectId,
            revision,
            diagram: {
              ...proposal,
              revision: ws?.diagram?.revision ?? revision,
              ...settleConfirmation({ stored: ws?.diagram, incoming: proposal, request: "confirm", userId: input.reviewerId, now: new Date(), nextRevision: revision + 1, baselineCommit }),
            },
            rules: ws?.rules ?? [],
            decisions: ws?.decisions ?? [],
            updatedBy: input.reviewerId,
          },
          ws ? revision : undefined,
        );
      }

      return {
        status: ApprovalStatus.APPROVED,
        reviewedBy: input.reviewerId,
        reviewedAt: new Date(),
        reviewNote: input.reviewNote ? input.reviewNote.trim() : undefined,
      };
    });
    if (!reviewed) throw new NotFoundError("Approval request not found.");
    await this.events?.decided(reviewed);
    return reviewed;
  }
}

export class RejectRequestUseCase {
  constructor(private readonly approvals: IApprovalRequestRepository, private readonly events?: Pick<ApprovalEvents, "decided">) {}

  async execute(input: ReviewApprovalInput): Promise<IApprovalRequest> {
    const reviewed = await this.approvals.review(input.approvalId, input.projectId, async (approval) => {
      if (approval.status !== ApprovalStatus.PENDING) {
        throw new BadRequestError(
          `Cannot reject request that is already ${approval.status}.`,
        );
      }

      if (!input.reviewNote?.trim()) {
        throw new BadRequestError("A rejection note/reason is required.");
      }

      return {
        status: ApprovalStatus.REJECTED,
        reviewedBy: input.reviewerId,
        reviewedAt: new Date(),
        reviewNote: input.reviewNote.trim(),
      };
    });
    if (!reviewed) throw new NotFoundError("Approval request not found.");
    await this.events?.decided(reviewed);
    return reviewed;
  }
}
