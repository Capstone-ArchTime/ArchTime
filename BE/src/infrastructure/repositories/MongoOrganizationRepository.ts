import mongoose from "mongoose";
import {
  OrganizationMemberStatus,
  OrganizationRole,
  type IOrganization,
  type IOrganizationMember,
  type OrganizationSuspension,
  type InvitedWorkspace,
} from "../../domain/entities/Organization.js";
import type { IOrganizationRepository } from "../../domain/interfaces/IOrganizationRepository.js";
import { OrganizationModel } from "../database/models/OrganizationModel.js";
import { OrganizationMemberModel } from "../database/models/OrganizationMemberModel.js";

const validId = (id: string) => mongoose.isValidObjectId(id);
/** Memberships written before invitations existed have no status and are active; invited and suspended ones give no access. */
const ACTIVE = { status: { $nin: [OrganizationMemberStatus.INVITED, OrganizationMemberStatus.SUSPENDED] } };
const INVITED = { status: OrganizationMemberStatus.INVITED };
const SUSPENDED = { status: OrganizationMemberStatus.SUSPENDED };
const statusOf = (value: unknown): OrganizationMemberStatus =>
  value === OrganizationMemberStatus.INVITED || value === OrganizationMemberStatus.SUSPENDED ? value : OrganizationMemberStatus.ACTIVE;

export class MongoOrganizationRepository implements IOrganizationRepository {
  private toOrganization(doc: Record<string, unknown>): IOrganization {
    return {
      id: String(doc._id),
      name: doc.name as string,
      description: doc.description as string | undefined,
      createdBy: String(doc.createdBy),
      suspension: doc.suspension ? { ...(doc.suspension as OrganizationSuspension) } : null,
      createdAt: doc.createdAt as Date,
      updatedAt: doc.updatedAt as Date,
    };
  }

  /**
   * Suspends (a suspension) or reactivates (null) in one conditional write: it only applies when the organization is
   * in the other state, so two administrators acting at once cannot both succeed. Null when nothing was changed.
   */
  async setSuspension(id: string, suspension: OrganizationSuspension | null): Promise<IOrganization | null> {
    if (!validId(id)) return null;
    const filter = suspension ? { _id: id, $or: [{ suspension: null }, { suspension: { $exists: false } }] } : { _id: id, suspension: { $ne: null } };
    const doc = await OrganizationModel.findOneAndUpdate(filter, { $set: { suspension } }, { new: true }).lean();
    return doc ? this.toOrganization(doc as Record<string, unknown>) : null;
  }

  private toMember(doc: Record<string, unknown>): IOrganizationMember {
    return {
      id: String(doc._id),
      organizationId: String(doc.organizationId),
      userId: String(doc.userId),
      role: doc.role as OrganizationRole,
      status: statusOf(doc.status),
      addedBy: doc.addedBy ? String(doc.addedBy) : undefined,
      ...(Array.isArray(doc.workspaces) && doc.workspaces.length ? { workspaces: (doc.workspaces as InvitedWorkspace[]).map(w => ({ projectId: String(w.projectId), role: String(w.role), ...(w.pathId ? { pathId: String(w.pathId) } : {}) })) } : {}),
      createdAt: doc.createdAt as Date,
      updatedAt: doc.updatedAt as Date,
    };
  }

  async create(data: { name: string; description?: string; createdBy: string }): Promise<IOrganization> {
    const doc = await OrganizationModel.create(data);
    return this.toOrganization(doc.toObject() as unknown as Record<string, unknown>);
  }

  async deleteIfEmpty(id: string): Promise<boolean> {
    if (!validId(id) || (await OrganizationMemberModel.exists({ organizationId: id }))) return false;
    return (await OrganizationModel.deleteOne({ _id: id })).deletedCount === 1;
  }

  async findById(id: string): Promise<IOrganization | null> {
    if (!validId(id)) return null;
    const doc = await OrganizationModel.findById(id).lean();
    return doc ? this.toOrganization(doc as Record<string, unknown>) : null;
  }

  async findByIds(ids: string[]): Promise<IOrganization[]> {
    const valid = ids.filter(validId);
    if (valid.length === 0) return [];
    const docs = await OrganizationModel.find({ _id: { $in: valid } }).sort({ name: 1 }).lean();
    return docs.map(doc => this.toOrganization(doc as Record<string, unknown>));
  }

  async update(id: string, patch: { name?: string; description?: string }): Promise<IOrganization | null> {
    if (!validId(id)) return null;
    const doc = await OrganizationModel.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean();
    return doc ? this.toOrganization(doc as Record<string, unknown>) : null;
  }

  async addMember(data: { organizationId: string; userId: string; role: OrganizationRole; addedBy?: string; status?: OrganizationMemberStatus; workspaces?: InvitedWorkspace[] }): Promise<IOrganizationMember> {
    const { workspaces, ...rest } = data;
    const doc = await OrganizationMemberModel.create(workspaces?.length ? { ...rest, workspaces } : rest);
    return this.toMember(doc.toObject() as unknown as Record<string, unknown>);
  }

  async findMember(organizationId: string, userId: string): Promise<IOrganizationMember | null> {
    const doc = await OrganizationMemberModel.findOne({ organizationId, userId, ...ACTIVE }).lean();
    return doc ? this.toMember(doc as Record<string, unknown>) : null;
  }

  async findMemberOrInvitation(organizationId: string, userId: string): Promise<IOrganizationMember | null> {
    const doc = await OrganizationMemberModel.findOne({ organizationId, userId }).lean();
    return doc ? this.toMember(doc as Record<string, unknown>) : null;
  }

  async listInvited(organizationId: string): Promise<IOrganizationMember[]> {
    const docs = await OrganizationMemberModel.find({ organizationId, ...INVITED }).sort({ createdAt: 1 }).lean();
    return docs.map(doc => this.toMember(doc as Record<string, unknown>));
  }

  async listSuspended(organizationId: string): Promise<IOrganizationMember[]> {
    const docs = await OrganizationMemberModel.find({ organizationId, ...SUSPENDED }).sort({ createdAt: 1 }).lean();
    return docs.map(doc => this.toMember(doc as Record<string, unknown>));
  }

  async setMemberStatus(memberId: string, from: OrganizationMemberStatus, to: OrganizationMemberStatus): Promise<IOrganizationMember | null> {
    if (!validId(memberId)) return null;
    // An active membership may have no status at all (written before invitations existed).
    const current = from === OrganizationMemberStatus.ACTIVE ? ACTIVE : { status: from };
    const doc = await OrganizationMemberModel.findOneAndUpdate({ _id: memberId, ...current }, { $set: { status: to } }, { new: true }).lean();
    return doc ? this.toMember(doc as Record<string, unknown>) : null;
  }

  async listInvitationsOfUser(userId: string): Promise<IOrganizationMember[]> {
    const docs = await OrganizationMemberModel.find({ userId, ...INVITED }).sort({ createdAt: -1 }).lean();
    return docs.map(doc => this.toMember(doc as Record<string, unknown>));
  }

  async activateMember(memberId: string, invitedAfter?: Date): Promise<IOrganizationMember | null> {
    if (!validId(memberId)) return null;
    const filter = { _id: memberId, ...INVITED, ...(invitedAfter ? { createdAt: { $gt: invitedAfter } } : {}) };
    const doc = await OrganizationMemberModel.findOneAndUpdate(filter, { $set: { status: OrganizationMemberStatus.ACTIVE } }, { new: true }).lean();
    return doc ? this.toMember(doc as Record<string, unknown>) : null;
  }

  async findMemberById(organizationId: string, memberId: string): Promise<IOrganizationMember | null> {
    if (!validId(memberId)) return null;
    const doc = await OrganizationMemberModel.findOne({ _id: memberId, organizationId }).lean();
    return doc ? this.toMember(doc as Record<string, unknown>) : null;
  }

  async listMembers(organizationId: string): Promise<IOrganizationMember[]> {
    const docs = await OrganizationMemberModel.find({ organizationId, ...ACTIVE }).sort({ createdAt: 1 }).lean();
    return docs.map(doc => this.toMember(doc as Record<string, unknown>));
  }

  async listMembershipsOfUser(userId: string): Promise<IOrganizationMember[]> {
    const docs = await OrganizationMemberModel.find({ userId, ...ACTIVE }).lean();
    return docs.map(doc => this.toMember(doc as Record<string, unknown>));
  }

  async updateMemberRole(memberId: string, role: OrganizationRole): Promise<IOrganizationMember | null> {
    if (!validId(memberId)) return null;
    const doc = await OrganizationMemberModel.findByIdAndUpdate(memberId, { $set: { role } }, { new: true }).lean();
    return doc ? this.toMember(doc as Record<string, unknown>) : null;
  }

  async removeMember(memberId: string): Promise<boolean> {
    if (!validId(memberId)) return false;
    return !!(await OrganizationMemberModel.findByIdAndDelete(memberId));
  }

  async countOwners(organizationId: string): Promise<number> {
    return OrganizationMemberModel.countDocuments({ organizationId, role: OrganizationRole.OWNER, ...ACTIVE });
  }

  async findPaginated(filter: { page: number; limit: number; search?: string }): Promise<{ items: IOrganization[]; total: number }> {
    const query: Record<string, unknown> = {};
    const search = filter.search?.trim();
    if (search) query.name = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
    const [docs, total] = await Promise.all([
      OrganizationModel.find(query).sort({ createdAt: -1 }).skip((filter.page - 1) * filter.limit).limit(filter.limit).lean(),
      OrganizationModel.countDocuments(query),
    ]);
    return { items: docs.map(doc => this.toOrganization(doc as Record<string, unknown>)), total };
  }
}
