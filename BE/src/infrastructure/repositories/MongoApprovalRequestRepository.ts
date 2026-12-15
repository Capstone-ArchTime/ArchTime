import type { ApprovalStatus, IApprovalRequest } from "../../domain/entities/ApprovalRequest.js";
import type { ApprovalFilter, ApprovalReview, IApprovalRequestRepository } from "../../domain/interfaces/IApprovalRequestRepository.js";
import { ApprovalRequestModel, type IApprovalRequestDocument } from "../database/models/ApprovalRequestModel.js";

/** The request's fields as stored, for decisions; responses use the model's JSON form. */
function current(doc: IApprovalRequestDocument): IApprovalRequest {
  return {
    id: String(doc._id ?? doc.id),
    projectId: doc.projectId,
    title: doc.title,
    description: doc.description,
    type: doc.type,
    status: doc.status,
    requestedBy: doc.requestedBy,
    reviewedBy: doc.reviewedBy,
    reviewedAt: doc.reviewedAt,
    reviewNote: doc.reviewNote,
    data: doc.data,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoApprovalRequestRepository implements IApprovalRequestRepository {
  async findPage(filter: ApprovalFilter, skip: number, limit: number): Promise<{ items: IApprovalRequest[]; total: number }> {
    const query: Record<string, unknown> = { projectId: filter.projectId };
    if (filter.status) query.status = filter.status;
    if (filter.type) query.type = filter.type;
    const [docs, total] = await Promise.all([
      ApprovalRequestModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      ApprovalRequestModel.countDocuments(query),
    ]);
    return { items: docs.map((d) => d.toJSON() as IApprovalRequest), total };
  }

  async create(request: Omit<IApprovalRequest, "id" | "createdAt" | "updatedAt" | "reviewedBy" | "reviewedAt" | "reviewNote">): Promise<IApprovalRequest> {
    return (await ApprovalRequestModel.create(request)).toJSON() as IApprovalRequest;
  }

  async countInProject(projectId: string, status?: ApprovalStatus): Promise<number> {
    return ApprovalRequestModel.countDocuments(status ? { projectId, status } : { projectId });
  }

  async findInProject(approvalId: string, projectId: string): Promise<IApprovalRequest | null> {
    const doc = await ApprovalRequestModel.findOne({ _id: approvalId, projectId });
    return doc ? (doc.toJSON() as IApprovalRequest) : null;
  }

  async review(approvalId: string, projectId: string, decide: (current: IApprovalRequest) => Promise<ApprovalReview>): Promise<IApprovalRequest | null> {
    const doc = await ApprovalRequestModel.findOne({ _id: approvalId, projectId });
    if (!doc) return null;
    const review = await decide(current(doc));
    doc.status = review.status;
    doc.reviewedBy = review.reviewedBy;
    doc.reviewedAt = review.reviewedAt;
    if (review.reviewNote !== undefined) doc.reviewNote = review.reviewNote;
    await doc.save();
    return doc.toJSON() as IApprovalRequest;
  }
}
