import {
  OrganizationMemberStatus,
  OrganizationRole,
  isSuspended,
  type IOrganization,
  type IOrganizationMember,
} from "../../../domain/entities/Organization.js";
import type { IOrganizationRepository } from "../../../domain/interfaces/IOrganizationRepository.js";
import type { IProjectMemberRepository } from "../../../domain/interfaces/IProjectMemberRepository.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import type { IUserRepository } from "../../../domain/interfaces/IUserRepository.js";
import { MemberStatus, ProjectMemberRole, type IProjectMember } from "../../../domain/entities/ProjectMember.js";
import { UserStatus } from "../../../domain/entities/User.js";
import type { IssuedActivation } from "../AccountActivationUseCase.js";
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../../shared/errors/AppError.js";
import {
  OrganizationAccessPolicy,
  SUSPENDED_MESSAGE,
  organizationActionsOf,
  type OrganizationAction,
} from "../../services/OrganizationAccessPolicy.js";

const NAME_MIN = 2;
const NAME_MAX = 100;
const DESCRIPTION_MAX = 500;

export interface OrganizationSummary extends IOrganization {
  myRole: OrganizationRole;
  /** What the caller may do here (OrganizationAccessPolicy), for showing or hiding controls; the server still decides. */
  myActions: OrganizationAction[];
  memberCount: number;
}

const LAST_OWNER_MESSAGE = "An organization needs at least one owner. Make someone else an owner first.";
const OWNS_PROJECTS_MESSAGE = "This owner still owns projects of the organization. Transfer them to another owner first.";

export interface OrganizationMemberView extends IOrganizationMember {
  name: string;
  email: string;
}

export interface OrganizationInvitationView {
  organizationId: string;
  organizationName: string;
  role: OrganizationRole;
  invitedBy: string | null;
  invitedAt: Date;
}

function parseName(value: unknown): string {
  if (typeof value !== "string" || value.trim().length < NAME_MIN || value.trim().length > NAME_MAX) {
    throw new BadRequestError(`Organization name must be ${NAME_MIN}–${NAME_MAX} characters.`, "VALIDATION_ERROR");
  }
  return value.trim();
}

function parseDescription(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || value.length > DESCRIPTION_MAX) {
    throw new BadRequestError(`Description must be text of at most ${DESCRIPTION_MAX} characters.`, "VALIDATION_ERROR");
  }
  return value.trim();
}

function parseRole(value: unknown): OrganizationRole {
  if (value === undefined) return OrganizationRole.MEMBER;
  if (!Object.values(OrganizationRole).includes(value as OrganizationRole)) {
    throw new BadRequestError(`Role must be one of: ${Object.values(OrganizationRole).join(", ")}.`, "VALIDATION_ERROR");
  }
  return value as OrganizationRole;
}

/** What the invited person is told once an invitation is stored (organizationInvitationAnnouncer: e-mail and bell). */
export interface OrganizationInvitationNotice {
  organizationId: string;
  organizationName: string;
  inviteeUserId: string;
  inviteeEmail: string;
  inviteeLanguage?: "en" | "vi";
  invitedByName: string;
  role: OrganizationRole;
  /** How long the invitation can be accepted (and holds its seat). */
  expiresInDays: number;
  /**
   * Set when the person had no account: the invitation created one in status "invited", and the e-mail must carry the
   * link to activate it with this one-time token instead of the link to the Organizations page.
   */
  activationToken?: string;
}

/** Creates or renews invited accounts for people without one (AccountActivationUseCase). */
export interface InvitedAccountIssuer {
  issue(email: string, language?: "en" | "vi"): Promise<IssuedActivation>;
  /** Deletes an account that is still invited (one created for an invitation that could not be stored). */
  discard(userId: string): Promise<void>;
}

/** Pending project invitations; removing someone from an organization withdraws the ones sent to them for its projects. */
export interface PendingInvitationStore {
  cancelPending(projectIds: string[], email: string): Promise<number>;
}

/**
 * Organizations, their members and who may manage them. Only members see an organization; what each may change is
 * decided by OrganizationAccessPolicy (Owner, Admin, Member). A System Administrator is not a member and gets no access here: platform operators do not read organization content.
 */
export class OrganizationUseCases {
  constructor(
    private readonly organizations: IOrganizationRepository,
    private readonly users: IUserRepository,
    private readonly projects: IProjectRepository,
    private readonly projectMembers: IProjectMemberRepository,
    private readonly invitations?: PendingInvitationStore,
    /**
     * FE-17 seat reservation: runs insert only if a seat is free, while holding the organization's seat lock, so two
     * invitations at the same moment take one free seat each and never more seats than were bought.
     */
    private readonly reserveSeat?: <T>(organizationId: string, insert: () => Promise<T>) => Promise<T>,
    /** How long an invitation holds its seat and can be accepted (ms); expired invitations count for nothing. */
    private readonly invitationTtlMs: number = 7 * 86_400_000,
    /**
     * Tells the invited person (e-mail and bell). Runs after the invitation is stored and is not awaited by the caller:
     * a mail server that is down never undoes or delays an invitation.
     */
    private readonly announceInvitation?: (notice: OrganizationInvitationNotice) => Promise<void>,
    /**
     * CF-05: lets an invitation reach someone without an account by creating an invited account with an activation
     * link. Without it, an email with no account is refused (404), as before.
     */
    private readonly invitedAccounts?: InvitedAccountIssuer,
    /**
     * Serializes owner changes per organization (review C-03), so "at least one owner" and "owns no project" are checked
     * and written while nobody else changes the owners. Without it the work runs directly (tests, single process).
     */
    private readonly lockOwners: <T>(organizationId: string, work: () => Promise<T>) => Promise<T> = (_id, work) => work(),
  ) {
    this.access = new OrganizationAccessPolicy(organizations);
  }

  private readonly access: OrganizationAccessPolicy;

  /** The caller's membership; 404 rather than 403 for non-members so organization ids cannot be probed. */
  async requireMember(organizationId: string, userId: string): Promise<IOrganizationMember> {
    return this.access.membership(organizationId, userId);
  }

  /** 404 for non-members, 403 without the action or (except org:read) while the organization is suspended (RF-14). */
  async requireAction(organizationId: string, userId: string, action: OrganizationAction): Promise<IOrganizationMember> {
    return this.access.require(organizationId, userId, action);
  }

  /** Owner-only work: owners, transfer, deleting the organization (org:owner). */
  async requireOwner(organizationId: string, userId: string): Promise<IOrganizationMember> {
    return this.access.require(organizationId, userId, "org:owner");
  }

  async create(input: { userId: string; name: unknown; description?: unknown }): Promise<OrganizationSummary> {
    const name = parseName(input.name);
    const description = parseDescription(input.description);
    const organization = await this.organizations.create({ name, description, createdBy: input.userId });
    await this.organizations.addMember({ organizationId: organization.id, userId: input.userId, role: OrganizationRole.OWNER, status: OrganizationMemberStatus.ACTIVE });
    return { ...organization, myRole: OrganizationRole.OWNER, myActions: [...organizationActionsOf(OrganizationRole.OWNER)], memberCount: 1 };
  }

  async listMine(userId: string): Promise<OrganizationSummary[]> {
    const memberships = await this.organizations.listMembershipsOfUser(userId);
    const roleOf = new Map(memberships.map(m => [m.organizationId, m.role]));
    const organizations = await this.organizations.findByIds([...roleOf.keys()]);
    return Promise.all(organizations.map(async org => ({
      ...org,
      myRole: roleOf.get(org.id)!,
      myActions: await this.access.actionsOf(org.id, userId),
      memberCount: (await this.organizations.listMembers(org.id)).length,
    })));
  }

  async get(organizationId: string, userId: string): Promise<OrganizationSummary> {
    const membership = await this.requireMember(organizationId, userId);
    const organization = (await this.organizations.findById(organizationId))!;
    const memberCount = (await this.organizations.listMembers(organizationId)).length;
    return { ...organization, myRole: membership.role, myActions: await this.access.actionsOf(organizationId, userId), memberCount };
  }

  async update(input: { organizationId: string; userId: string; name?: unknown; description?: unknown }): Promise<IOrganization> {
    // The profile (name, description) is kept by the people who run the organization: Owners and Admins (design 04 §4).
    await this.requireAction(input.organizationId, input.userId, "org:members");
    const patch: { name?: string; description?: string } = {};
    if (input.name !== undefined) patch.name = parseName(input.name);
    if (input.description !== undefined) patch.description = parseDescription(input.description) ?? "";
    if (Object.keys(patch).length === 0) throw new BadRequestError("Nothing to update: send name and/or description.", "VALIDATION_ERROR");
    const updated = await this.organizations.update(input.organizationId, patch);
    if (!updated) throw new NotFoundError("Organization not found.");
    return updated;
  }

  /** Active members; those who manage members (Owners, Admins) also see invitations still waiting for an answer. */
  async listMembers(organizationId: string, userId: string): Promise<OrganizationMemberView[]> {
    const caller = await this.requireMember(organizationId, userId);
    const members = [
      ...(await this.organizations.listMembers(organizationId)),
      ...(organizationActionsOf(caller.role).has("org:members") ? await this.organizations.listInvited(organizationId) : []),
    ];
    return Promise.all(members.map(async m => {
      const user = await this.users.findById(m.userId);
      return { ...m, name: user?.name ?? "(deleted account)", email: user?.email ?? "" };
    }));
  }

  /**
   * Invites by email (UC-28). The membership stays `invited`, with no access, until the person accepts. Someone without
   * an account gets an invited account and an activation link (CF-05); activating it accepts the invitation.
   * BR-ACC-10: an Admin's invitation is always for a Member; asking for any other role is refused (403), so personnel
   * work can never hand out a privileged role. Only an Owner invites an Admin or another Owner.
   */
  async addMember(input: { organizationId: string; userId: string; email: unknown; role?: unknown }): Promise<OrganizationMemberView> {
    const caller = await this.requireAction(input.organizationId, input.userId, "org:members");
    if (typeof input.email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
      throw new BadRequestError("A valid email address is required.", "VALIDATION_ERROR");
    }
    const role = parseRole(input.role);
    if (role !== OrganizationRole.MEMBER && !organizationActionsOf(caller.role).has("org:roles")) {
      throw new ForbiddenError("Only organization owners can invite someone as an owner or admin.");
    }
    if (role === OrganizationRole.OWNER && !organizationActionsOf(caller.role).has("org:owner")) {
      throw new ForbiddenError("Only organization owners can invite another owner.");
    }
    const email = input.email.trim().toLowerCase();
    const found = await this.users.findByEmail(email);
    const needsActivation = !found || found.status === UserStatus.INVITED;
    if (!found && !this.invitedAccounts) throw new NotFoundError("No account uses this email. Ask the person to register first.");
    if (found) await this.clearOrRefuseExisting(input.organizationId, found.id);
    // The invitation reserves a seat: it counts as taken until it is accepted (then occupied), declined, withdrawn or
    // expired. An account for someone without one is created under the same seat lock, so a full organization creates none.
    type Invitee = { id: string; name: string; email: string; language?: "en" | "vi" };
    let invitee: Invitee | null = found;
    let activationToken: string | undefined;
    const insert = async () => {
      // Checked again under the seat lock: a second invitation for the same person may have been stored meanwhile (C-05).
      if (found) await this.clearOrRefuseExisting(input.organizationId, found.id);
      let account: Invitee | null = found;
      let token: string | undefined;
      let created = false;
      if (!found && this.invitedAccounts) {
        const issued = await this.invitedAccounts.issue(email);
        account = issued.user;
        token = issued.token;
        created = true;
      }
      if (!account) throw new NotFoundError("No account uses this email. Ask the person to register first.");
      let stored: IOrganizationMember;
      try {
        stored = await this.organizations.addMember({
          organizationId: input.organizationId, userId: account.id, role, addedBy: input.userId, status: OrganizationMemberStatus.INVITED,
        });
      } catch (error) {
        // No account without an invitation: the one just created for it is taken back.
        if (created) await this.invitedAccounts!.discard(account.id).catch(() => undefined);
        throw error;
      }
      // An account that is still invited gets a new link only once its new invitation is stored, so a failed
      // invitation never invalidates the link the person already has.
      if (found && needsActivation && this.invitedAccounts) {
        try {
          token = (await this.invitedAccounts.issue(email, found.language)).token;
        } catch (error) {
          await this.organizations.removeMember(stored.id).catch(() => undefined);
          throw error;
        }
      }
      invitee = account;
      activationToken = token;
      return stored;
    };
    const member = this.reserveSeat ? await this.reserveSeat(input.organizationId, insert) : await insert();
    const person = invitee as Invitee | null; // set before the insert, or by it
    if (!person) throw new NotFoundError("No account uses this email. Ask the person to register first.");
    if (this.announceInvitation) void this.announce(input.organizationId, input.userId, person, role, activationToken);
    return { ...member, name: person.name, email: person.email };
  }

  /** An expired invitation is cleared so the person can be invited again; a live one, or a membership, is a 409. */
  private async clearOrRefuseExisting(organizationId: string, userId: string): Promise<void> {
    let existing = await this.organizations.findMemberOrInvitation(organizationId, userId);
    if (existing && this.isExpired(existing)) {
      await this.organizations.removeMember(existing.id); // an expired invitation no longer holds a seat: invite again
      existing = null;
    }
    if (existing) {
      throw new ConflictError(existing.status === OrganizationMemberStatus.INVITED
        ? "This person has already been invited and has not answered yet."
        : "This person is already a member of the organization.");
    }
  }

  /** Builds the notice of a new invitation and hands it to announceInvitation; failures are logged, never thrown. */
  private async announce(organizationId: string, inviterId: string, invitee: { id: string; email: string; language?: "en" | "vi" }, role: OrganizationRole, activationToken?: string): Promise<void> {
    try {
      const [organization, inviter] = await Promise.all([this.organizations.findById(organizationId), this.users.findById(inviterId)]);
      await this.announceInvitation!({
        organizationId, organizationName: organization?.name ?? "", inviteeUserId: invitee.id, inviteeEmail: invitee.email,
        inviteeLanguage: invitee.language, invitedByName: inviter?.name ?? "", role,
        expiresInDays: Math.round(this.invitationTtlMs / 86_400_000),
        ...(activationToken ? { activationToken } : {}),
      });
    } catch (error) {
      console.warn(`[organizations] invitation to ${organizationId} not announced:`, error instanceof Error ? error.message : error);
    }
  }

  /**
   * Changes a member's organization role: Owners only (org:roles), and nobody changes their own role (BR-ACC-05),
   * so a role can never be raised by the person who holds it.
   */
  async updateMemberRole(input: { organizationId: string; userId: string; memberId: string; role: unknown }): Promise<IOrganizationMember> {
    await this.requireAction(input.organizationId, input.userId, "org:roles");
    if (input.role === undefined) throw new BadRequestError("Field required: role.", "VALIDATION_ERROR");
    const role = parseRole(input.role);
    const member = await this.organizations.findMemberById(input.organizationId, input.memberId);
    if (!member) throw new NotFoundError("Member not found.");
    if (member.userId === input.userId) {
      throw new ForbiddenError("You cannot change your own role in the organization. Ask another owner.", "SELF_GRANT_FORBIDDEN");
    }
    if (member.role === role) return member;
    return this.lockOwners(input.organizationId, async () => {
      // Read again under the lock: another request may have changed this member or the other owners meanwhile.
      const current = await this.organizations.findMemberById(input.organizationId, input.memberId);
      if (!current) throw new NotFoundError("Member not found.");
      if (current.role === role) return current;
      await this.assertOwnerMayGo(input.organizationId, current);
      const updated = await this.organizations.updateMemberRole(current.id, role);
      if (!updated) throw new NotFoundError("Member not found.");
      return updated;
    });
  }

  /** 409 when removing or demoting this member would leave no owner (LAST_OWNER) or orphan their projects (OWNS_PROJECTS). */
  private async assertOwnerMayGo(organizationId: string, member: IOrganizationMember): Promise<void> {
    if (member.status === OrganizationMemberStatus.INVITED || member.role !== OrganizationRole.OWNER) return;
    if ((await this.organizations.countOwners(organizationId)) <= 1) throw new ConflictError(LAST_OWNER_MESSAGE, "LAST_OWNER");
    if ((await this.ownedProjects(organizationId, member.userId)).length) throw new ConflictError(OWNS_PROJECTS_MESSAGE, "OWNS_PROJECTS");
  }

  /**
   * Owners remove anyone, Admins remove Members only (BR-ACC-05); any member may remove themselves (leave). The person loses every project membership in the
   * organization's projects, invitations to them still waiting for an answer are withdrawn, and project access checks
   * also require organization membership (see ProjectAccessPolicy), so a session that is still open loses access at once.
   */
  async removeMember(input: { organizationId: string; userId: string; memberId: string }): Promise<{ removedProjectMemberships: number; cancelledInvitations: number }> {
    const caller = await this.requireMember(input.organizationId, input.userId);
    const member = await this.organizations.findMemberById(input.organizationId, input.memberId);
    if (!member) throw new NotFoundError("Member not found.");
    if (member.userId !== input.userId) {
      const actions = organizationActionsOf(caller.role);
      if (!actions.has("org:members")) throw new ForbiddenError("Only organization owners and admins can remove other members.");
      if (member.role !== OrganizationRole.MEMBER && !actions.has("org:roles")) {
        throw new ForbiddenError("Organization admins can remove members only, not owners or other admins.");
      }
      // RF-14: while suspended nobody removes anyone else; a member may still leave on their own.
      if (isSuspended(await this.organizations.findById(input.organizationId))) throw new ForbiddenError(SUSPENDED_MESSAGE);
    }
    if (member.role === OrganizationRole.OWNER) {
      await this.lockOwners(input.organizationId, async () => {
        const current = await this.organizations.findMemberById(input.organizationId, input.memberId);
        if (!current) throw new NotFoundError("Member not found.");
        await this.assertOwnerMayGo(input.organizationId, current);
        await this.organizations.removeMember(current.id);
      });
    } else {
      await this.organizations.removeMember(member.id);
    }
    if (member.status === OrganizationMemberStatus.INVITED) return { removedProjectMemberships: 0, cancelledInvitations: 1 };
    const projectIds = (await this.projects.findByOrganizationId(input.organizationId)).map(p => p.id);
    const removedProjectMemberships = await this.projectMembers.deleteByUserInProjects(member.userId, projectIds);
    let cancelledInvitations = 0;
    if (this.invitations && projectIds.length) {
      const email = (await this.users.findById(member.userId))?.email;
      if (email) cancelledInvitations = await this.invitations.cancelPending(projectIds, email.trim().toLowerCase());
    }
    return { removedProjectMemberships, cancelledInvitations };
  }

  private async ownedProjects(organizationId: string, userId: string) {
    return (await this.projects.findByOrganizationId(organizationId)).filter(p => p.userId === userId);
  }

  /**
   * Gives an organization project to another active Org Owner (org:owner, BR-ACC-11): the way out before an Owner who
   * owns projects can be demoted or removed. The previous owner's own maintainer membership, recorded when they
   * created the project (no inviter), goes with the ownership; the new owner becomes a maintainer, as a creator does.
   */
  async transferProjectOwnership(input: { organizationId: string; userId: string; projectId: string; ownerUserId: unknown }): Promise<{ projectId: string; previousOwnerId: string; ownerUserId: string }> {
    await this.requireAction(input.organizationId, input.userId, "org:owner");
    // Under the owners lock: the new owner cannot be demoted halfway through.
    return this.lockOwners(input.organizationId, () => this.transferUnlocked(input));
  }

  private async transferUnlocked(input: { organizationId: string; userId: string; projectId: string; ownerUserId: unknown }): Promise<{ projectId: string; previousOwnerId: string; ownerUserId: string }> {
    const project = await this.projects.findById(input.projectId);
    if (!project || project.organizationId !== input.organizationId) throw new NotFoundError("Workspace not found.");
    const ownerUserId = typeof input.ownerUserId === "string" ? input.ownerUserId.trim() : "";
    if (!ownerUserId) throw new BadRequestError("Field required: ownerUserId.", "VALIDATION_ERROR");
    const target = await this.organizations.findMember(input.organizationId, ownerUserId);
    if (target?.role !== OrganizationRole.OWNER) {
      throw new BadRequestError("The new owner must be an active owner of the organization.", "OWNER_REQUIRED");
    }
    const previousOwnerId = project.userId;
    if (previousOwnerId === ownerUserId) return { projectId: project.id, previousOwnerId, ownerUserId };
    if (!this.projects.changeOwner || !(await this.projects.changeOwner(project.id, input.organizationId, previousOwnerId, ownerUserId))) {
      throw new ConflictError("The project changed while it was being transferred. Reload and try again.", "CONFLICT");
    }
    const previous = await this.projectMembers.findByProjectAndUserId(project.id, previousOwnerId);
    if (previous && !previous.invitedBy && previous.role === ProjectMemberRole.MAINTAINER) await this.projectMembers.delete(previous.id);
    const existing = await this.projectMembers.findByProjectAndUserId(project.id, ownerUserId);
    if (!existing) {
      const user = await this.users.findById(ownerUserId);
      if (user) {
        await this.projectMembers.addMember({
          projectId: project.id, userId: user.id, email: user.email, name: user.name, role: ProjectMemberRole.MAINTAINER, status: MemberStatus.ACTIVE,
        });
      }
    } else if (existing.role !== ProjectMemberRole.MAINTAINER || existing.status !== MemberStatus.ACTIVE) {
      await this.projectMembers.updateRole(existing.id, ProjectMemberRole.MAINTAINER);
    }
    return { projectId: project.id, previousOwnerId, ownerUserId };
  }

  /** The person's active membership (not an invitation), or null. */
  async activeMembership(organizationId: string, userId: string): Promise<IOrganizationMember | null> {
    return this.organizations.findMember(organizationId, userId);
  }

  /**
   * assignProjectManager (BR-ACC-10, org:projects): makes an active member of the organization a manager of one of its
   * projects. Kept apart from project membership management, which only the project's owner, an Org Owner or a
   * manager may do. An Admin can never name themselves (BR-ACC-02: 403 SELF_GRANT_FORBIDDEN).
   */
  async assignProjectManager(input: { organizationId: string; userId: string; projectId: string; pmUserId: unknown }): Promise<IProjectMember> {
    const caller = await this.requireAction(input.organizationId, input.userId, "org:projects");
    const project = await this.projects.findById(input.projectId);
    if (!project || project.organizationId !== input.organizationId) throw new NotFoundError("Workspace not found.");
    const pmUserId = typeof input.pmUserId === "string" ? input.pmUserId.trim() : "";
    if (!pmUserId) throw new BadRequestError("Field required: pmUserId.", "VALIDATION_ERROR");
    if (pmUserId === input.userId && caller.role !== OrganizationRole.OWNER) {
      throw new ForbiddenError("Organization admins cannot make themselves the manager of a project.", "SELF_GRANT_FORBIDDEN");
    }
    if (!(await this.organizations.findMember(input.organizationId, pmUserId))) {
      throw new BadRequestError("The project manager must be an active member of the organization.", "VALIDATION_ERROR");
    }
    const existing = await this.projectMembers.findByProjectAndUserId(project.id, pmUserId);
    if (existing && existing.status === MemberStatus.ACTIVE) {
      if (existing.role === ProjectMemberRole.MAINTAINER) return existing;
      const updated = await this.projectMembers.updateRole(existing.id, ProjectMemberRole.MAINTAINER);
      if (!updated) throw new NotFoundError("Member not found.");
      return updated;
    }
    if (existing) await this.projectMembers.delete(existing.id); // a pending invitation is replaced by the assignment
    const user = await this.users.findById(pmUserId);
    if (!user) throw new BadRequestError("User not found.", "VALIDATION_ERROR");
    return this.projectMembers.addMember({
      projectId: project.id, userId: user.id, email: user.email, name: user.name,
      role: ProjectMemberRole.MAINTAINER, status: MemberStatus.ACTIVE, invitedBy: input.userId,
    });
  }

  /** Invitations created before this moment have expired (and no longer hold a seat). */
  private invitedAfter(): Date {
    return new Date(Date.now() - this.invitationTtlMs);
  }

  /** An invitation not answered within the invitation lifetime (same 7 days as project invitations by default). */
  private isExpired(member: IOrganizationMember): boolean {
    return member.status === OrganizationMemberStatus.INVITED && !!member.createdAt && Date.now() - new Date(member.createdAt).getTime() > this.invitationTtlMs;
  }

  /**
   * Accepts every organization invitation still waiting for a newly activated account (CF-05). Each is checked again:
   * only one still `invited` and not expired (so still holding its seat) becomes a membership; expired ones are removed.
   */
  async acceptPendingInvitations(userId: string): Promise<number> {
    let accepted = 0;
    for (const invitation of await this.organizations.listInvitationsOfUser(userId)) {
      if (this.isExpired(invitation)) {
        await this.organizations.removeMember(invitation.id);
        continue;
      }
      if (await this.organizations.activateMember(invitation.id, this.invitedAfter())) accepted++;
    }
    return accepted;
  }

  /** Invitations waiting for the caller's answer. */
  async myInvitations(userId: string): Promise<OrganizationInvitationView[]> {
    const invitations = (await this.organizations.listInvitationsOfUser(userId)).filter(i => !this.isExpired(i));
    const organizations = new Map((await this.organizations.findByIds(invitations.map(i => i.organizationId))).map(o => [o.id, o]));
    const views: OrganizationInvitationView[] = [];
    for (const i of invitations) {
      const org = organizations.get(i.organizationId);
      if (!org) continue;
      const by = i.addedBy ? await this.users.findById(i.addedBy) : null;
      views.push({ organizationId: org.id, organizationName: org.name, role: i.role, invitedBy: by?.name ?? null, invitedAt: i.createdAt });
    }
    return views;
  }

  /** Accepting makes the membership active; declining deletes the invitation. Only the invited person may answer. */
  async respondToInvitation(input: { organizationId: string; userId: string; accept: boolean }): Promise<OrganizationSummary | null> {
    const invitation = await this.organizations.findMemberOrInvitation(input.organizationId, input.userId);
    if (!invitation || invitation.status !== OrganizationMemberStatus.INVITED) throw new NotFoundError("Invitation not found.");
    if (this.isExpired(invitation)) {
      await this.organizations.removeMember(invitation.id); // releases the seat it held
      throw new NotFoundError("This invitation has expired. Ask an owner to invite you again.");
    }
    if (!input.accept) {
      await this.organizations.removeMember(invitation.id);
      return null;
    }
    if (!(await this.organizations.activateMember(invitation.id, this.invitedAfter()))) throw new NotFoundError("This invitation has expired or was withdrawn. Ask an owner to invite you again.");
    return this.get(input.organizationId, input.userId);
  }
}
