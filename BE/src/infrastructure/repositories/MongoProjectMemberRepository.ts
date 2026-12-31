import type {
  IProjectMember,
  ProjectMemberRole,
} from "../../domain/entities/ProjectMember.js";
import type { IProjectMemberRepository } from "../../domain/interfaces/IProjectMemberRepository.js";
import { ProjectMemberModel } from "../database/models/ProjectMemberModel.js";

export class MongoProjectMemberRepository implements IProjectMemberRepository {
  /**
   * `joined` is told of every person who becomes an active member, whichever way they came in (added, invited, through an
   * organization): all of those end in addMember. `managerNamed` is told of every person given the project manager role, on
   * joining or later; owning the project is not that role. A failure is logged and never undoes the change.
   */
  constructor(
    private readonly joined?: (member: IProjectMember) => Promise<void>,
    private readonly managerNamed?: (member: IProjectMember) => Promise<void>,
  ) {}

  private async tell(listener: ((member: IProjectMember) => Promise<void>) | undefined, member: IProjectMember | null): Promise<void> {
    if (!listener || !member?.userId || member.status !== "active") return;
    await listener(member).catch(error => console.warn(`[members] after a change in ${member.projectId}:`, error instanceof Error ? error.message : error));
  }

  private toEntity(doc: Record<string, unknown>): IProjectMember {
    return {
      id: ((doc._id as { toString(): string })?.toString() ?? doc.id) as string,
      projectId: doc.projectId as string,
      userId: doc.userId as string | undefined,
      email: doc.email as string,
      name: doc.name as string,
      role: doc.role as ProjectMemberRole,
      status: doc.status as IProjectMember["status"],
      invitedBy: doc.invitedBy as string | undefined,
      ...(doc.ownershipGrant === true ? { ownershipGrant: true } : {}),
      ...(doc.roleBeforeOwnership ? { roleBeforeOwnership: doc.roleBeforeOwnership as ProjectMemberRole } : {}),
      createdAt: doc.createdAt as Date,
      updatedAt: doc.updatedAt as Date,
    };
  }

  async addMember(
    member: Omit<IProjectMember, "id" | "createdAt" | "updatedAt">,
  ): Promise<IProjectMember> {
    const doc = await ProjectMemberModel.create({
      ...member,
      email: member.email.toLowerCase().trim(),
    });
    const added = this.toEntity(doc.toJSON());
    await this.tell(this.joined, added);
    if (added.role === "project-maintainer" && !added.ownershipGrant) await this.tell(this.managerNamed, added);
    return added;
  }

  async findByProjectAndEmail(
    projectId: string,
    email: string,
  ): Promise<IProjectMember | null> {
    const doc = await ProjectMemberModel.findOne({
      projectId,
      email: email.toLowerCase().trim(),
    }).lean();
    return doc ? this.toEntity(doc as Record<string, unknown>) : null;
  }

  async findByProjectAndUserId(
    projectId: string,
    userId: string,
  ): Promise<IProjectMember | null> {
    const doc = await ProjectMemberModel.findOne({
      projectId,
      userId,
    }).lean();
    return doc ? this.toEntity(doc as Record<string, unknown>) : null;
  }

  async findByProjectId(projectId: string): Promise<IProjectMember[]> {
    const docs = await ProjectMemberModel.find({ projectId })
      .sort({ createdAt: -1 })
      .lean();
    return docs.map((doc) => this.toEntity(doc as Record<string, unknown>));
  }

  async findByUserId(userId: string): Promise<IProjectMember[]> {
    const docs = await ProjectMemberModel.find({
      userId,
      status: "active",
    })
      .sort({ createdAt: -1 })
      .lean();
    return docs.map((doc) => this.toEntity(doc as Record<string, unknown>));
  }

  async findAll(filter?: {
    projectId?: string;
    query?: string;
  }): Promise<IProjectMember[]> {
    const conditions: Record<string, unknown> = {};

    if (filter?.projectId && filter.projectId !== "all") {
      conditions.projectId = filter.projectId;
    }

    if (filter?.query?.trim()) {
      const q = filter.query.trim();
      conditions.$or = [
        { name: { $regex: q, $options: "i" } },
        { email: { $regex: q, $options: "i" } },
      ];
    }

    const docs = await ProjectMemberModel.find(conditions)
      .sort({ createdAt: -1 })
      .lean();
    return docs.map((doc) => this.toEntity(doc as Record<string, unknown>));
  }

  async updateRole(
    id: string,
    role: ProjectMemberRole,
  ): Promise<IProjectMember | null> {
    const before = role === "project-maintainer" ? await ProjectMemberModel.findById(id).select("role").lean() : null;
    const doc = await ProjectMemberModel.findByIdAndUpdate(
      id,
      { role },
      { new: true },
    ).lean();
    const updated = doc ? this.toEntity(doc as Record<string, unknown>) : null;
    if (before && before.role !== role) await this.tell(this.managerNamed, updated);
    return updated;
  }

  async setOwnershipGrant(
    id: string,
    state: { role: ProjectMemberRole; ownershipGrant: boolean; roleBeforeOwnership?: ProjectMemberRole; invitedBy?: string },
  ): Promise<IProjectMember | null> {
    const set: Record<string, unknown> = { role: state.role };
    const unset: Record<string, 1> = {};
    if (state.ownershipGrant) set.ownershipGrant = true;
    else unset.ownershipGrant = 1;
    if (state.invitedBy) set.invitedBy = state.invitedBy;
    if (state.roleBeforeOwnership) set.roleBeforeOwnership = state.roleBeforeOwnership;
    else unset.roleBeforeOwnership = 1;
    const doc = await ProjectMemberModel.findByIdAndUpdate(
      id,
      { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
      { new: true },
    ).lean();
    const updated = doc ? this.toEntity(doc as Record<string, unknown>) : null;
    // An owner who is now also named project manager (`invitedBy` says by whom).
    if (state.role === "project-maintainer" && !state.ownershipGrant && state.invitedBy) await this.tell(this.managerNamed, updated);
    return updated;
  }

  async delete(id: string): Promise<boolean> {
    const result = await ProjectMemberModel.findByIdAndDelete(id);
    return !!result;
  }

  async deleteByProjectAndId(
    projectId: string,
    memberId: string,
  ): Promise<boolean> {
    const result = await ProjectMemberModel.deleteOne({
      _id: memberId,
      projectId,
    });
    return result.deletedCount > 0;
  }

  async deleteByUserInProjects(userId: string, projectIds: string[]): Promise<number> {
    if (projectIds.length === 0) return 0;
    const result = await ProjectMemberModel.deleteMany({ userId, projectId: { $in: projectIds } });
    return result.deletedCount;
  }
}
