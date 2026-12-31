import type { IProjectMemberRepository } from "../../../domain/interfaces/IProjectMemberRepository.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import type { IUserRepository } from "../../../domain/interfaces/IUserRepository.js";
import {
  MemberStatus,
  ProjectMemberRole,
  type IProjectMember,
} from "../../../domain/entities/ProjectMember.js";
import type { IProjectInvitation } from "../../../domain/entities/ProjectInvitation.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../shared/errors/AppError.js";
import { requireOrganizationMember, type OrganizationMembershipLookup } from "../../services/organizationGate.js";

export interface InviteProjectMemberRequest {
  projectId: string;
  email: string;
  name: string;
  role?: ProjectMemberRole;
  invitedBy?: string;
}

export class InviteProjectMemberUseCase {
  constructor(
    private readonly memberRepository: IProjectMemberRepository,
    private readonly projectRepository: IProjectRepository,
    private readonly userRepository: IUserRepository,
    private readonly organizations?: OrganizationMembershipLookup,
    /**
     * Sends the invitation the person has to accept, the same one POST /members/invite sends. With it nobody is added
     * without agreeing, and no membership row is stored for an address that has not answered.
     */
    private readonly sendInvitation?: (input: { projectId: string; email: string; role: ProjectMemberRole; invitedBy: string }) => Promise<IProjectInvitation>,
  ) {}

  async execute(req: InviteProjectMemberRequest): Promise<IProjectMember> {
    const email = req.email?.trim().toLowerCase();
    const name = req.name?.trim();

    if (!email || !name || !req.projectId) {
      throw new BadRequestError(
        "Missing required fields: projectId, email, name.",
        "VALIDATION_ERROR",
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      throw new BadRequestError(
        "Invalid email address format.",
        "VALIDATION_ERROR",
      );
    }

    const project = await this.projectRepository.findById(req.projectId);
    if (!project) {
      throw new NotFoundError("Workspace not found.");
    }

    const existingMember = await this.memberRepository.findByProjectAndEmail(
      req.projectId,
      email,
    );
    // A row left "invited" by an older version can never be accepted, so it does not stand in the way of a real invitation.
    if (existingMember && !(this.sendInvitation && existingMember.status === MemberStatus.INVITED)) {
      throw new ConflictError(
        "A member with this email already exists in this workspace.",
        "ALREADY_EXISTS",
      );
    }

    // Check if the user already exists in the system
    const existingUser = await this.userRepository.findByEmail(email);
    // BR-ACC-01: nobody adds themselves to a workspace; a grant always comes from someone else.
    if (existingUser && req.invitedBy && existingUser.id === req.invitedBy) {
      throw new ForbiddenError("You cannot add yourself to a workspace. Ask its owner or project manager.", "SELF_GRANT_FORBIDDEN");
    }
    await requireOrganizationMember(project, existingUser?.id, this.organizations);

    const role = req.role ?? ProjectMemberRole.MEMBER;
    if (this.sendInvitation && req.invitedBy) {
      const sent = await this.sendInvitation({ projectId: req.projectId, email, role, invitedBy: req.invitedBy });
      return {
        id: sent.id, projectId: sent.projectId, email, name, role: sent.role, status: MemberStatus.INVITED,
        invitedBy: req.invitedBy, createdAt: sent.createdAt, updatedAt: sent.createdAt,
      };
    }
    const status = existingUser ? MemberStatus.ACTIVE : MemberStatus.INVITED;

    return await this.memberRepository.addMember({
      projectId: req.projectId,
      userId: existingUser?.id,
      email,
      name,
      role,
      status,
      invitedBy: req.invitedBy,
    });
  }
}
