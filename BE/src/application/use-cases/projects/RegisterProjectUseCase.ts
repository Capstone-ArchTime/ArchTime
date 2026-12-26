import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import type { IProjectMemberRepository } from "../../../domain/interfaces/IProjectMemberRepository.js";
import type { IUserRepository } from "../../../domain/interfaces/IUserRepository.js";
import {
  ProjectStatus,
  RepoVisibility,
  type IProject,
} from "../../../domain/entities/Project.js";
import {
  ProjectMemberRole,
  MemberStatus,
} from "../../../domain/entities/ProjectMember.js";
import { BadRequestError, ForbiddenError, UnprocessableEntityError } from "../../../shared/errors/AppError.js";
import { RepoUrlError, validateRepoUrl } from "../../../domain/mining/repoUrl.js";

export interface RegisterProjectRequest {
  name: string;
  description?: string;
  repoUrl: string;
  visibility: RepoVisibility;
  token?: string;
  userId: string;
  /**
   * Registers the project in this organization instead of the caller's personal space; the caller must be allowed to
   * create organization projects (org:projects: an Owner or an Admin).
   */
  organizationId?: string;
  /** An organization credential to clone with, instead of a personal token. */
  credentialId?: string;
  /**
   * Organization projects (BR-ACC-09): the active Org Owner who owns the project. Defaults to the caller when the
   * caller is an Owner; an Admin must choose one (422 OWNER_REQUIRED).
   */
  ownerUserId?: unknown;
  /**
   * Organization projects: an active organization member made the project's first manager. Never the caller, when an
   * Admin. An Owner who will also do the technical work names themselves here: owning the project gives no access to its
   * content (BR-ACC-12). Left out, the project has no manager until one is assigned.
   */
  pmUserId?: unknown;
}

/** What registration needs from the organization module, so it does not depend on its storage. */
export interface ProjectOrganizationAccess {
  /** 404 for non-members, 403 without org:projects; returns the caller's membership. */
  requireProjectCreator(organizationId: string, userId: string): Promise<{ role: string }>;
  /** The person's active membership of the organization, or null. */
  activeMembership(organizationId: string, userId: string): Promise<{ role: string } | null>;
  requireCredential(organizationId: string, credentialId: string): Promise<unknown>;
}

const ORG_OWNER = "owner";
const optionalId = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);

export class RegisterProjectUseCase {
  constructor(
    private readonly projectRepository: IProjectRepository,
    private readonly memberRepository?: IProjectMemberRepository,
    private readonly userRepository?: IUserRepository,
    private readonly organizationAccess?: ProjectOrganizationAccess,
    /** FE-17: refuses a personal workspace beyond what the owner's plan allows. */
    private readonly canAddPersonalWorkspace?: (userId: string) => Promise<void>,
    /** BR-ACC-12: naming a manager while creating an organization project is recorded like naming one later. */
    private readonly audit: (entry: { action: string; userId: string; targetId: string; details: Record<string, unknown> }) => Promise<void> = async () => {},
  ) {}

  async execute(req: RegisterProjectRequest): Promise<IProject> {
    if (!req.name || !req.repoUrl) {
      throw new BadRequestError(
        "Missing required fields: name, repoUrl",
        "VALIDATION_ERROR",
      );
    }
    // Checked here so a missing or unknown value is a 400, not the database's "visibility is required" (a 500).
    if (req.visibility !== RepoVisibility.PUBLIC && req.visibility !== RepoVisibility.PRIVATE) {
      throw new BadRequestError('visibility must be "public" or "private".', "VALIDATION_ERROR");
    }
    let repoUrl: string;
    try {
      repoUrl = validateRepoUrl(req.repoUrl);
    } catch (error) {
      if (error instanceof RepoUrlError) throw new BadRequestError(error.message, "VALIDATION_ERROR");
      throw error;
    }

    const organizationId = typeof req.organizationId === "string" && req.organizationId ? req.organizationId : undefined;
    const credentialId = typeof req.credentialId === "string" && req.credentialId ? req.credentialId : undefined;
    if (!organizationId && this.canAddPersonalWorkspace) await this.canAddPersonalWorkspace(req.userId);
    if (credentialId && !organizationId) {
      throw new BadRequestError("credentialId needs organizationId: credentials belong to an organization.", "VALIDATION_ERROR");
    }
    if (credentialId && req.token) {
      throw new BadRequestError("Send either token or credentialId, not both.", "VALIDATION_ERROR");
    }
    let ownerId = req.userId;
    let managerId: string | undefined;
    if (organizationId) {
      if (!this.organizationAccess) throw new BadRequestError("Organizations are not available.");
      ({ ownerId, managerId } = await this.organizationRoles(organizationId, req));
      if (credentialId) await this.organizationAccess.requireCredential(organizationId, credentialId);
    }

    if (req.visibility === RepoVisibility.PRIVATE && !req.token && !credentialId) {
      throw new BadRequestError(
        "Private repositories require a token or an organization credential",
        "VALIDATION_ERROR",
      );
    }

    const project = await this.projectRepository.create({
      name: req.name,
      description: req.description,
      repoUrl,
      visibility: req.visibility,
      token: req.token,
      status: ProjectStatus.PENDING,
      userId: ownerId,
      createdBy: req.userId,
      ...(organizationId ? { organizationId } : {}),
      ...(credentialId ? { credentialId } : {}),
    });

    // The owner is recorded in project_members: for a personal project as its project manager, for an organization's only as
    // its owner, which opens nothing (BR-ACC-12). The creator is the owner unless an Organization Admin registered the
    // project, and that Admin is deliberately not added (BR-ACC-09): creating a project grants no access to its content.
    // The project and these rows are one unit (BR-ACC-09): if one cannot be written, the project is taken back, so the
    // manager who was asked for is never missing (review C-04). Only "already a member" (duplicate key) is harmless.
    if (this.memberRepository && this.userRepository) {
      for (const maintainerId of managerId && managerId !== ownerId ? [ownerId, managerId] : [ownerId]) {
        try {
          await this.addMaintainer(project.id, maintainerId, maintainerId === ownerId && managerId !== ownerId, req.userId);
        } catch (error) {
          // A duplicate is fine only when the row already stored is the project manager membership asked for.
          if ((error as { code?: number })?.code === 11000
            && isActiveMaintainer(await this.memberRepository!.findByProjectAndUserId(project.id, maintainerId).catch(() => null))) continue;
          await this.projectRepository.delete(project.id).catch(cleanup => {
            console.error(`[projects] could not take back project ${project.id} after a failed project manager write:`, cleanup instanceof Error ? cleanup.message : cleanup);
          });
          throw error;
        }
      }
    }

    if (organizationId && managerId) {
      await this.audit({
        action: "PROJECT_MANAGER_ASSIGN", userId: req.userId, targetId: project.id,
        details: { organizationId, pmUserId: managerId, self: managerId === req.userId, atCreation: true },
      }).catch(() => undefined);
    }
    return project;
  }

  /**
   * BR-ACC-09/02: who owns an organization project and who manages it first. The owner is always an active Org Owner
   * (the caller when they are one; an Admin must name one), so an Admin never gets everything through Project.userId.
   * An Admin cannot make themselves the manager.
   */
  private async organizationRoles(organizationId: string, req: RegisterProjectRequest): Promise<{ ownerId: string; managerId?: string }> {
    const access = this.organizationAccess!;
    const caller = await access.requireProjectCreator(organizationId, req.userId);
    const callerIsOwner = caller.role === ORG_OWNER;
    const requestedOwner = optionalId(req.ownerUserId);
    let ownerId = req.userId;
    if (requestedOwner && requestedOwner !== req.userId) {
      const membership = await access.activeMembership(organizationId, requestedOwner);
      if (membership?.role !== ORG_OWNER) {
        throw new UnprocessableEntityError("The project owner must be an active owner of the organization.", "OWNER_REQUIRED");
      }
      ownerId = requestedOwner;
    } else if (!callerIsOwner) {
      throw new UnprocessableEntityError("Choose an owner of the organization to own this project.", "OWNER_REQUIRED");
    }
    const managerId = optionalId(req.pmUserId);
    if (managerId) {
      if (managerId === req.userId && !callerIsOwner) {
        throw new ForbiddenError("Organization admins cannot make themselves the manager of a project.", "SELF_GRANT_FORBIDDEN");
      }
      if (!(await access.activeMembership(organizationId, managerId))) {
        throw new BadRequestError("The project manager must be an active member of the organization.", "VALIDATION_ERROR");
      }
    }
    return { ownerId, managerId };
  }

  /** The owner's row records that ownership gave it; a manager's row records who named them, so it outlives a transfer. */
  private async addMaintainer(projectId: string, userId: string, ownership: boolean, namedBy: string): Promise<void> {
    const user = await this.userRepository!.findById(userId);
    if (!user) throw new BadRequestError("User not found.", "VALIDATION_ERROR");
    await this.memberRepository!.addMember({
      projectId,
      userId: user.id,
      email: user.email,
      name: user.name,
      role: ProjectMemberRole.MAINTAINER,
      status: MemberStatus.ACTIVE,
      ...(ownership ? { ownershipGrant: true } : { invitedBy: namedBy }),
    });
  }
}

/** A duplicate row counts only when it is the active project manager membership asked for (review C-04). */
function isActiveMaintainer(member: { role?: string; status?: string } | null): boolean {
  return member?.role === ProjectMemberRole.MAINTAINER && member.status === MemberStatus.ACTIVE;
}
