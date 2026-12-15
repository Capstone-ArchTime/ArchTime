import type { ApprovalStatus, ApprovalType, IApprovalRequest } from "../entities/ApprovalRequest.js";

export interface ApprovalFilter {
  projectId: string;
  status?: ApprovalStatus | string;
  type?: ApprovalType | string;
}

/** What a reviewer decided about a request. */
export interface ApprovalReview {
  status: ApprovalStatus;
  reviewedBy: string;
  reviewedAt: Date;
  reviewNote?: string;
}

export interface IApprovalRequestRepository {
  /** A project's requests, newest first, and how many match in all. */
  findPage(filter: ApprovalFilter, skip: number, limit: number): Promise<{ items: IApprovalRequest[]; total: number }>;
  create(request: Omit<IApprovalRequest, "id" | "createdAt" | "updatedAt" | "reviewedBy" | "reviewedAt" | "reviewNote">): Promise<IApprovalRequest>;
  /** How many requests the project has, of one status when given. */
  countInProject(projectId: string, status?: ApprovalStatus): Promise<number>;
  /** A request, only when it belongs to the project. */
  findInProject(approvalId: string, projectId: string): Promise<IApprovalRequest | null>;
  /**
   * Loads the request (only when it belongs to the project), asks `decide` what to record, records it on that same request
   * and returns the request as saved. Null when there is no such request; `decide` may throw to record nothing.
   */
  review(approvalId: string, projectId: string, decide: (current: IApprovalRequest) => Promise<ApprovalReview>): Promise<IApprovalRequest | null>;
}
