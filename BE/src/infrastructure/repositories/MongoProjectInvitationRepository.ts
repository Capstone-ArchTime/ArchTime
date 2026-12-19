import { InvitationStatus, type IProjectInvitation } from "../../domain/entities/ProjectInvitation.js";
import type { InvitationResponse, IProjectInvitationRepository } from "../../domain/interfaces/IProjectInvitationRepository.js";
import { ProjectInvitationModel } from "../database/models/ProjectInvitationModel.js";

type InvitationDocument = Omit<IProjectInvitation, "id"> & { _id?: unknown; id?: string; save(): Promise<unknown> };

/** The invitation's fields as stored, for decisions; responses use the model's JSON form. */
function current(doc: InvitationDocument): IProjectInvitation {
  return {
    id: String(doc._id ?? doc.id),
    projectId: doc.projectId,
    email: doc.email,
    role: doc.role,
    token: doc.token,
    invitedBy: doc.invitedBy,
    status: doc.status,
    expiresAt: doc.expiresAt,
    acceptedAt: doc.acceptedAt,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoProjectInvitationRepository implements IProjectInvitationRepository {
  async deletePending(projectId: string, email: string): Promise<void> {
    await ProjectInvitationModel.deleteMany({ projectId, email, status: InvitationStatus.PENDING });
  }

  async create(invitation: Omit<IProjectInvitation, "id" | "createdAt" | "updatedAt" | "acceptedAt">): Promise<IProjectInvitation> {
    return (await ProjectInvitationModel.create(invitation)).toJSON() as IProjectInvitation;
  }

  async findActiveByProject(projectId: string): Promise<IProjectInvitation[]> {
    const docs = await ProjectInvitationModel.find({
      projectId,
      status: InvitationStatus.PENDING,
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });
    return docs.map((d) => d.toJSON() as IProjectInvitation);
  }

  async findPendingByToken(token: string): Promise<IProjectInvitation | null> {
    const doc = (await ProjectInvitationModel.findOne({ token, status: InvitationStatus.PENDING })) as unknown as InvitationDocument | null;
    return doc ? current(doc) : null;
  }

  async deleteInProject(invitationId: string, projectId: string): Promise<boolean> {
    const res = await ProjectInvitationModel.deleteOne({ _id: invitationId, projectId });
    return res.deletedCount !== 0;
  }

  async respond(token: string, decide: (current: IProjectInvitation) => Promise<InvitationResponse>): Promise<IProjectInvitation | null> {
    const doc = (await ProjectInvitationModel.findOne({ token, status: InvitationStatus.PENDING })) as unknown as InvitationDocument | null;
    if (!doc) return null;
    const response = await decide(current(doc));
    doc.status = response.status;
    if (response.acceptedAt) doc.acceptedAt = response.acceptedAt;
    await doc.save();
    return current(doc);
  }
}
