import type { IProject, IProjectViewerAccess, ProjectStatus, RepoVisibility } from "../../domain/entities/Project.js";
import type { IProjectRepository } from "../../domain/interfaces/IProjectRepository.js";
import mongoose from "mongoose";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { ProjectMemberModel } from "../database/models/ProjectMemberModel.js";
import { ChatConversationModel } from "../database/models/ChatConversationModel.js";
import { OnboardingPathModel } from "../database/models/OnboardingPathModel.js";
import { OnboardingAssignmentModel } from "../database/models/OnboardingAssignmentModel.js";
import { WorkspaceModel } from "../database/models/WorkspaceModel.js";
import { ArchitectureRefinementModel } from "../database/models/ArchitectureRefinementModel.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { ArchitectureReferenceModel } from "../database/models/ArchitectureReferenceModel.js";
import { ApprovalRequestModel } from "../database/models/ApprovalRequestModel.js";
import { ProjectReportModel } from "../database/models/ProjectReportModel.js";
import { ProjectInvitationModel } from "../database/models/ProjectInvitationModel.js";
import { MongoMaterialStore } from "./MongoMaterialStore.js";
import { CredentialUnreadableError } from "../../shared/errors/AppError.js";
import { seal, sealState, SecretUnreadableError, unseal } from "../llm/secrets.js";
import { isTrustedGitHost } from "../../domain/mining/repoUrl.js";

/** The stored form of a repository token: AES-256-GCM, without the last four characters seal() also returns. */
function sealToken(plain: string) {
  const { last4: _last4, ...secret } = seal(plain);
  return secret;
}

/** Whether RepositoryTokenUseCase lets the owner give the token again: a private personal workspace on a trusted host. */
const ownerCanReplace = (p: { visibility?: string; organizationId?: string | null; credentialId?: string | null; repoUrl?: string }): boolean =>
  p.visibility === "private" && !p.organizationId && !p.credentialId && isTrustedGitHost(p.repoUrl ?? "");

export class MongoProjectRepository implements IProjectRepository {
  private toEntity(doc: Record<string, unknown>): IProject {
    return {
      id: String(doc._id),
      name: doc.name as string,
      description: doc.description as string | undefined,
      repoUrl: doc.repoUrl as string,
      visibility: doc.visibility as RepoVisibility,
      // The repository token is deliberately left out: entities reach API responses. Mining reads it with resolveToken.
      status: doc.status as ProjectStatus,
      history: doc.history as IProject["history"],
      ...(doc.suitability ? { suitability: doc.suitability as IProject["suitability"] } : {}),
      ...(doc.overview ? { overview: doc.overview as IProject["overview"] } : {}),
      userId: String(doc.userId),
      ...(doc.organizationId ? { organizationId: String(doc.organizationId) } : {}),
      ...(doc.createdBy ? { createdBy: String(doc.createdBy) } : {}),
      ...(doc.credentialId ? { credentialId: String(doc.credentialId) } : {}),
      ...(doc.viewerAccess ? { viewerAccess: doc.viewerAccess as IProject["viewerAccess"] } : {}),
      createdAt: doc.createdAt as Date,
      updatedAt: doc.updatedAt as Date,
    };
  }

  async updateViewerAccess(id: string, access: IProjectViewerAccess): Promise<IProject | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await ProjectModel.findByIdAndUpdate(id, { $set: { viewerAccess: access } }, { new: true }).lean();
    return doc ? this.toEntity(doc as Record<string, unknown>) : null;
  }

  async changeOwner(id: string, organizationId: string, fromUserId: string, toUserId: string): Promise<IProject | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await ProjectModel.findOneAndUpdate({ _id: id, organizationId, userId: fromUserId }, { $set: { userId: toUserId } }, { new: true }).lean();
    return doc ? this.toEntity(doc as Record<string, unknown>) : null;
  }

  async moveToOrganization(id: string, ownerId: string, organizationId: string): Promise<IProject | null> {
    if (!mongoose.isValidObjectId(id)) return null;
    // One conditional write: only while the project is still personal and still the caller's.
    const doc = await ProjectModel.findOneAndUpdate(
      { _id: id, userId: ownerId, $or: [{ organizationId: null }, { organizationId: { $exists: false } }, { organizationId: "" }] },
      { $set: { organizationId } },
      { new: true },
    ).lean();
    return doc ? this.toEntity(doc as Record<string, unknown>) : null;
  }

  async findByOrganizationId(organizationId: string): Promise<IProject[]> {
    const docs = await ProjectModel.find({ organizationId }).lean();
    return docs.map(doc => this.toEntity(doc as Record<string, unknown>));
  }

  async findByIds(ids: string[]): Promise<IProject[]> {
    const valid = ids.filter(id => mongoose.isValidObjectId(id));
    if (valid.length === 0) return [];
    const docs = await ProjectModel.find({ _id: { $in: valid } }).lean();
    return docs.map(doc => this.toEntity(doc as Record<string, unknown>));
  }

  async countByCredentialId(credentialId: string): Promise<number> {
    return ProjectModel.countDocuments({ credentialId });
  }

  async create(data: Omit<IProject, "id" | "createdAt" | "updatedAt">): Promise<IProject> {
    // The token is encrypted before it reaches the database; the plain text is never stored.
    const { token, ...rest } = data;
    const doc = await ProjectModel.create({ ...rest, ...(token ? { tokenSecret: sealToken(token) } : {}) });
    return this.toEntity(doc.toObject() as unknown as Record<string, unknown>);
  }

  /** The decrypted personal token of a project, for cloning only; undefined when it has none. */
  async resolveToken(projectId: string): Promise<string | undefined> {
    if (!mongoose.isValidObjectId(projectId)) return undefined;
    const doc = await ProjectModel.findById(projectId).select("+tokenSecret +token").lean();
    if (doc?.tokenSecret?.ciphertext) {
      try { return unseal(doc.tokenSecret); } catch (error) {
        if (!(error instanceof SecretUnreadableError)) throw error;
        throw new CredentialUnreadableError("The saved repository token can no longer be read, so the repository cannot be fetched. What was mined is kept. " + (ownerCanReplace(doc)
          ? "The owner of this workspace can replace the token on the workspace page."
          : "Ask a system administrator for help."));
      }
    }
    // Saved before RF-17 and not yet encrypted by encryptLegacyTokens.
    return doc?.token || undefined;
  }

  /** Whether the personal token of a project can be used, without giving it out. */
  async tokenState(projectId: string): Promise<"ok" | "unreadable" | "missing"> {
    if (!mongoose.isValidObjectId(projectId)) return "missing";
    const doc = await ProjectModel.findById(projectId).select("+tokenSecret +token").lean();
    if (doc?.tokenSecret?.ciphertext) return sealState(doc.tokenSecret) === "unreadable" ? "unreadable" : "ok";
    return doc?.token ? "ok" : "missing";
  }

  /** Puts a checked token in the place of the saved one; false when the project is no longer the one it was checked for. */
  async replaceToken(project: Pick<IProject, "id" | "userId" | "repoUrl">, token: string): Promise<boolean> {
    if (!mongoose.isValidObjectId(project.id)) return false;
    const result = await ProjectModel.updateOne(
      { _id: project.id, userId: project.userId, repoUrl: project.repoUrl, visibility: "private", organizationId: { $in: [null, ""] }, credentialId: { $in: [null, ""] } },
      { $set: { tokenSecret: sealToken(token) }, $unset: { token: 1 } },
    );
    return result.matchedCount === 1;
  }

  /**
   * Encrypts the plain-text tokens saved before RF-17 and removes the plain text. Run at start-up and by
   * scripts/encrypt-project-tokens.ts; a project already encrypted is left alone, so running it again changes nothing.
   */
  static async encryptLegacyTokens(): Promise<number> {
    const docs = await ProjectModel.find({ token: { $exists: true } }).select("+token").lean();
    let encrypted = 0;
    for (const doc of docs) {
      const update = doc.token
        ? { $set: { tokenSecret: sealToken(doc.token) }, $unset: { token: 1 } }
        : { $unset: { token: 1 } };
      // Matched on the token read, so a token changed in the meantime is not overwritten with the old one.
      const result = await ProjectModel.updateOne({ _id: doc._id, token: doc.token }, update);
      if (doc.token && result.modifiedCount) encrypted++;
    }
    return encrypted;
  }

  async findById(id: string): Promise<IProject | null> {
    // A malformed id names no project: 404, not a cast error.
    if (!mongoose.isValidObjectId(id)) return null;
    const doc = await ProjectModel.findById(id).lean();
    if (!doc) return null;
    return this.toEntity(doc as Record<string, unknown>);
  }

  async findByUserId(userId: string): Promise<IProject[]> {
    const docs = await ProjectModel.find({ userId }).lean();
    return docs.map(doc => this.toEntity(doc as Record<string, unknown>));
  }

  async findByUserIdPaginated(
    userId: string,
    skip: number,
    limit: number,
  ): Promise<{ items: IProject[]; total: number }> {
    const [docs, total] = await Promise.all([
      ProjectModel.find({ userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      ProjectModel.countDocuments({ userId }),
    ]);
    return {
      items: docs.map(doc => this.toEntity(doc as Record<string, unknown>)),
      total,
    };
  }

  async findAccessibleProjectsPaginated(
    filter: import("../../domain/interfaces/IProjectRepository.js").AccessibleProjectsFilter,
  ): Promise<{ items: IProject[]; total: number }> {
    const conditions: Record<string, unknown>[] = [];

    if (!filter.matchAll) {
      const orClauses: Record<string, unknown>[] = [];
      if (filter.userId) {
        orClauses.push({ userId: filter.userId });
      }
      if (filter.projectIds && filter.projectIds.length > 0) {
        orClauses.push({ _id: { $in: filter.projectIds } });
      }
      if (orClauses.length > 0) {
        conditions.push({ $or: orClauses });
      } else {
        return { items: [], total: 0 };
      }
    }

    if (filter.search?.trim()) {
      const q = filter.search.trim();
      conditions.push({
        $or: [
          { name: { $regex: q, $options: "i" } },
          { description: { $regex: q, $options: "i" } },
        ],
      });
    }

    const query =
      conditions.length > 1
        ? { $and: conditions }
        : conditions.length === 1
          ? conditions[0]
          : {};

    const [docs, total] = await Promise.all([
      ProjectModel.find(query)
        .sort({ createdAt: -1 })
        .skip(filter.skip ?? 0)
        .limit(filter.limit ?? 10)
        .lean(),
      ProjectModel.countDocuments(query),
    ]);

    return {
      items: docs.map((doc) => this.toEntity(doc as Record<string, unknown>)),
      total,
    };
  }


  async delete(id: string, userId?: string): Promise<boolean> {
    const filter: Record<string, unknown> = { _id: id };
    if (userId) filter.userId = userId;
    const result = await ProjectModel.deleteOne(filter);
    if (result.deletedCount > 0) {
      // Clean up project members
      // Everything that describes the project goes with it. AI runs stay: they are the cost record of what was spent.
      // Snapshots, evidence and jobs are removed by MiningService.purgeProject.
      const results = await Promise.allSettled([
        ProjectMemberModel.deleteMany({ projectId: id }),
        ChatConversationModel.deleteMany({ projectId: id }),
        OnboardingPathModel.deleteMany({ projectId: id }),
        OnboardingAssignmentModel.deleteMany({ projectId: id }),
        new MongoMaterialStore().removeByProject(id),
        WorkspaceModel.deleteMany({ projectId: id }),
        ArchitectureMappingModel.deleteMany({ projectId: id }),
        ArchitectureRefinementModel.deleteMany({ projectId: id }),
        ArchitectureReferenceModel.deleteMany({ projectId: id }),
        ApprovalRequestModel.deleteMany({ projectId: id }),
        ProjectReportModel.deleteMany({ projectId: id }),
        ProjectInvitationModel.deleteMany({ projectId: id }),
      ]);
      for (const r of results) {
        if (r.status === "rejected") console.warn(`[projects] cleanup after deleting ${id} failed:`, r.reason);
      }
      return true;
    }
    return false;
  }
}

