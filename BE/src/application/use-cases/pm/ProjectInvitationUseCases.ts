import { randomBytes } from "node:crypto";
import type { IProjectInvitationRepository } from "../../../domain/interfaces/IProjectInvitationRepository.js";
import {
  InvitationStatus,
  type IProjectInvitation,
} from "../../../domain/entities/ProjectInvitation.js";
import type { NewNotification } from "../../../domain/entities/Notification.js";
import { ProjectMemberRole, MemberStatus } from "../../../domain/entities/ProjectMember.js";
import type { IProjectMemberRepository } from "../../../domain/interfaces/IProjectMemberRepository.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import type { IUserRepository } from "../../../domain/interfaces/IUserRepository.js";
import type { IEmailService } from "../../../domain/interfaces/IEmailService.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../../../shared/errors/AppError.js";
import { requireOrganizationMember, type OrganizationMembershipLookup } from "../../services/organizationGate.js";

export interface InviteMemberTokenInput {
  projectId: string;
  email: string;
  role?: ProjectMemberRole;
  invitedBy: string;
}

export class InviteProjectMemberTokenUseCase {
  constructor(
    private readonly invitations: IProjectInvitationRepository,
    private readonly projectRepository: IProjectRepository,
    private readonly memberRepository: IProjectMemberRepository,
    private readonly userRepository: IUserRepository,
    private readonly emailService?: IEmailService,
    /** Where the frontend runs; the email links to its /invitations/accept page. */
    private readonly frontendUrl = "http://localhost:5173",
    private readonly organizations?: OrganizationMembershipLookup,
    /** Tells an invited person who has an account in the app too (the bell), with the same link as the e-mail. */
    private readonly notify?: (notifications: NewNotification[]) => Promise<unknown>,
  ) {}

  async execute(input: InviteMemberTokenInput): Promise<IProjectInvitation> {
    const project = await this.projectRepository.findById(input.projectId);
    if (!project) throw new NotFoundError("Workspace not found.");

    const email = input.email?.trim().toLowerCase();
    if (!email) throw new BadRequestError("Recipient email is required.");

    // Check if already a member
    const existingUser = await this.userRepository.findByEmail(email);
    // BR-ACC-01: nobody invites themselves; a grant always comes from someone else.
    if (existingUser && existingUser.id === input.invitedBy) {
      throw new ForbiddenError("You cannot invite yourself to a workspace. Ask its owner or project manager.", "SELF_GRANT_FORBIDDEN");
    }
    await requireOrganizationMember(project, existingUser?.id, this.organizations);
    if (existingUser) {
      const isMember = await this.memberRepository.findByProjectAndUserId(input.projectId, existingUser.id);
      if (isMember) {
        throw new ConflictError("User is already a member of this workspace.");
      }
    }

    // Cancel previous pending invitation for this email on this project
    await this.invitations.deletePending(input.projectId, email);

    const token = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

    const invitation = await this.invitations.create({
      projectId: input.projectId,
      email,
      role: input.role ?? ProjectMemberRole.MEMBER,
      token,
      invitedBy: input.invitedBy,
      status: InvitationStatus.PENDING,
      expiresAt,
    });

    // The e-mail and the bell do not depend on each other: a mail server that is down never hides the invitation from
    // someone with an account, and neither failure undoes it.
    const acceptPath = `/invitations/accept?token=${encodeURIComponent(token)}`;
    const inviter = await Promise.resolve(this.userRepository.findById(input.invitedBy)).catch(() => null);
    if (existingUser && this.notify) {
      this.notify([{
        userId: existingUser.id, kind: "workspace.invitation", link: acceptPath,
        params: { projectId: project.id, projectName: project.name, invitedByName: inviter?.name ?? "", role: invitation.role },
      }]).catch((err: unknown) => {
        console.warn("[InviteProjectMemberToken] notification not stored:", err instanceof Error ? err.message : err);
      });
    }

    if (this.emailService?.sendProjectInvitation) {
      const inviteUrl = `${this.frontendUrl.replace(/\/+$/, "")}${acceptPath}`;
      // In the invitee's language when they have an account, otherwise in the language of whoever invited them.
      const language = existingUser?.language ?? inviter?.language;
      this.emailService
        .sendProjectInvitation(email, project.name, invitation.role, inviteUrl, language)
        .catch((err: any) => {
          console.warn("[InviteProjectMemberToken] Failed to send email:", err);
        });
    }

    return invitation;
  }
}

export class GetProjectInvitationsUseCase {
  constructor(private readonly invitations: IProjectInvitationRepository) {}

  /** Pending invitations that have not expired. */
  async execute(projectId: string): Promise<IProjectInvitation[]> {
    return this.invitations.findActiveByProject(projectId);
  }
}

export class CancelProjectInvitationUseCase {
  constructor(private readonly invitations: IProjectInvitationRepository) {}

  async execute(projectId: string, invitationId: string): Promise<void> {
    if (!(await this.invitations.deleteInProject(invitationId, projectId))) {
      throw new NotFoundError("Invitation not found.");
    }
  }
}

/** What the invitation page shows before the person answers. */
export interface InvitationPreview {
  projectId: string;
  projectName: string;
  /** Who sent it; null when that account no longer exists. */
  inviterName: string | null;
  role: ProjectMemberRole;
  expiresAt: Date;
  expired: boolean;
  /** The invited address with most of its name hidden ("n•••@example.com"), so the person signs in with the right one. */
  emailHint: string;
}

/** "newcomer@example.com" -> "n•••@example.com"; the domain stays readable. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "•••";
  return `${email[0]}•••${email.slice(at)}`;
}

/**
 * The invitation behind an emailed link, for the page that asks the person to accept or decline. Read only: mail scanners
 * open links on their own, so looking changes nothing. The token is the secret; the page shows what the email already said
 * (the workspace and who invited) and never the full invited address.
 */
export class PreviewProjectInvitationUseCase {
  constructor(
    private readonly invitations: Pick<IProjectInvitationRepository, "findPendingByToken">,
    private readonly projectRepository: Pick<IProjectRepository, "findById">,
    private readonly userRepository: Pick<IUserRepository, "findById">,
  ) {}

  async execute(token: string): Promise<InvitationPreview> {
    const invitation = token?.trim() ? await this.invitations.findPendingByToken(token.trim()) : null;
    if (!invitation) throw new NotFoundError("Invitation not found. It may have been accepted, declined or cancelled already.");
    const project = await this.projectRepository.findById(invitation.projectId);
    if (!project) throw new NotFoundError("Invitation not found. It may have been accepted, declined or cancelled already.");
    const inviter = await this.userRepository.findById(invitation.invitedBy).catch(() => null);
    return {
      projectId: invitation.projectId,
      projectName: project.name,
      inviterName: inviter?.name ?? null,
      role: invitation.role,
      expiresAt: invitation.expiresAt,
      expired: new Date() > invitation.expiresAt,
      emailHint: maskEmail(invitation.email),
    };
  }
}

export class AcceptProjectInvitationUseCase {
  constructor(
    private readonly invitations: IProjectInvitationRepository,
    private readonly memberRepository: IProjectMemberRepository,
    private readonly userRepository: IUserRepository,
    private readonly projectRepository?: Pick<IProjectRepository, "findById">,
    private readonly organizations?: OrganizationMembershipLookup,
  ) {}

  async execute(token: string, userId?: string): Promise<{ success: boolean; projectId: string; role: string }> {
    // Only the signed-in owner of the invited address may accept: the emailed link alone must not add an account to a
    // workspace (links get forwarded, logged and opened by mail scanners).
    if (!userId) throw new UnauthorizedError("Sign in with the invited email address to accept this invitation.");

    const answered = await this.invitations.respond(token, async (invitation) => {
      // An expired invitation is marked so, then refused.
      if (new Date() > invitation.expiresAt) return { status: InvitationStatus.EXPIRED };

      const user = await this.userRepository.findById(userId);
      if (!user) {
        throw new UnauthorizedError("Sign in with the invited email address to accept this invitation.");
      }
      if (user.email.trim().toLowerCase() !== invitation.email.trim().toLowerCase()) {
        throw new ForbiddenError(
          "This invitation was sent to a different email address. Sign in with that address to accept it.",
        );
      }

      // An invitation sent before the person left (or was removed from) the workspace's organization grants nothing.
      if (this.projectRepository) {
        const project = await this.projectRepository.findById(invitation.projectId);
        if (!project) throw new NotFoundError("Workspace not found.");
        await requireOrganizationMember(project, user.id, this.organizations,
          "You are not a member of the organization that owns this workspace, so this invitation can no longer be accepted.");
      }

      // Add to project membership
      const alreadyMember = await this.memberRepository.findByProjectAndUserId(invitation.projectId, user.id);
      if (!alreadyMember) {
        // Older versions stored an "invited" row for an address without an account; it would block the membership (one row
        // per address), and this acceptance is what it was waiting for.
        const waiting = await this.memberRepository.findByProjectAndEmail(invitation.projectId, user.email);
        if (waiting && !waiting.userId && waiting.status === MemberStatus.INVITED) {
          await this.memberRepository.deleteByProjectAndId(invitation.projectId, waiting.id);
        }
        await this.memberRepository.addMember({
          projectId: invitation.projectId,
          userId: user.id,
          email: user.email,
          name: user.name,
          role: invitation.role,
          status: MemberStatus.ACTIVE,
        });
      }

      return { status: InvitationStatus.ACCEPTED, acceptedAt: new Date() };
    });

    if (!answered) {
      throw new NotFoundError("Invitation not found or has already been accepted.");
    }
    if (answered.status === InvitationStatus.EXPIRED) {
      throw new BadRequestError("Invitation has expired.");
    }

    return {
      success: true,
      projectId: answered.projectId,
      role: answered.role,
    };
  }
}

export class DeclineProjectInvitationUseCase {
  constructor(private readonly invitations: IProjectInvitationRepository) {}

  async execute(token: string): Promise<void> {
    const declined = await this.invitations.respond(token, async () => ({ status: InvitationStatus.DECLINED }));
    if (!declined) {
      throw new NotFoundError("Invitation not found.");
    }
  }
}
