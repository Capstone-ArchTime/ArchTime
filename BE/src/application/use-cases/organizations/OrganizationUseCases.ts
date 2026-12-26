import {
  OrganizationMemberStatus,
  OrganizationRole,
  isSuspended,
  type IOrganization,
  type IOrganizationMember,
  type InvitedWorkspace,
} from "../../../domain/entities/Organization.js";
import type { IOrganizationRepository } from "../../../domain/interfaces/IOrganizationRepository.js";
import type { IProjectMemberRepository } from "../../../domain/interfaces/IProjectMemberRepository.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import type { IUserRepository } from "../../../domain/interfaces/IUserRepository.js";
import { MemberStatus, ProjectMemberRole, explicitProjectRole, type IProjectMember } from "../../../domain/entities/ProjectMember.js";
import { UserRole, UserStatus } from "../../../domain/entities/User.js";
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
  /** Invitations only: when it stops holding a seat and can no longer be accepted. */
  expiresAt?: Date;
  /** Invitations only: true once expiresAt has passed (the person has to be invited again). */
  expired?: boolean;
}

/** A project of the organization as Owners and Admins manage it: who owns it and who manages it, nothing inside it. */
export interface OrganizationProjectView {
  id: string;
  name: string;
  status: string;
  createdAt: Date;
  owner: { userId: string; name: string };
  /** The people named project manager; the owner only when they were named too (BR-ACC-12). */
  managers: { userId: string; name: string }[];
}

export interface OrganizationInvitationView {
  organizationId: string;
  organizationName: string;
  role: OrganizationRole;
  invitedBy: string | null;
  invitedAt: Date;
  /** The workspaces accepting also joins (N5), with the role there and the learning path given, if any. */
  workspaces: { projectId: string; name: string; role: string; pathTitle: string | null }[];
}

/** N5: the most workspaces one organization invitation may open. */
const MAX_INVITED_WORKSPACES = 20;

/** Learning paths for invitations that open workspaces (N5); without them, a path cannot be chosen. */
export interface WorkspaceJoinHooks {
  /** The path of the project, or null when there is none with this id. */
  findPath(projectId: string, pathId: string): Promise<{ title: string; status: string } | null>;
  /** Gives the path to someone who has just joined the workspace (and tells them, as any assignment does). */
  assignPath(projectId: string, pathId: string, userId: string, assignedBy: string): Promise<void>;
}

/** Active, including memberships written before statuses existed (no status at all). */
const isActiveMember = (member: Pick<IOrganizationMember, "status">): boolean =>
  member.status !== OrganizationMemberStatus.INVITED && member.status !== OrganizationMemberStatus.SUSPENDED;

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

function parseEmail(value: unknown): string {
  if (typeof value !== "string" || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
    throw new BadRequestError("A valid email address is required.", "VALIDATION_ERROR");
  }
  return value.trim().toLowerCase();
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
  /** The names of the workspaces accepting also joins (N5); left out when the invitation opens none. */
  workspaceNames?: string[];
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
    /**
     * Serializes invitations to one email across organizations (A5): two organizations inviting the same new address
     * at the same moment create one invited account, and an account created for one is never discarded while the other
     * is storing its invitation. Taken inside the seat lock. Without it the work runs directly.
     */
    private readonly lockInvitee: <T>(email: string, work: () => Promise<T>) => Promise<T> = (_email, work) => work(),
    /** BR-ORG-07: a person leaving the organization leaves its departments and teams (OrgUnitUseCases.memberLeft). */
    private readonly leaveUnits?: (organizationId: string, userId: string) => Promise<number>,
    /** N5: learning paths given with an invitation that opens workspaces. */
    private readonly workspaceJoins?: WorkspaceJoinHooks,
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

  /**
   * BR-ACC-14: an organization is opened by a System Administrator, for the person who will own it. That person gets the
   * usual invitation (an activation link when they have no account) and owns it once they accept; the administrator
   * never becomes a member. Callers check the System Administrator role (admin routes).
   */
  async createForOwner(input: { adminId: string; name: unknown; description?: unknown; ownerEmail: unknown }): Promise<{ organization: IOrganization; ownerUserId: string }> {
    const name = parseName(input.name);
    const description = parseDescription(input.description);
    const email = parseEmail(input.ownerEmail);
    await this.refuseAdministratorAsOwner(email);
    const organization = await this.organizations.create({ name, description, createdBy: input.adminId });
    try {
      const owner = await this.invite({ organizationId: organization.id, inviterId: input.adminId, email, role: OrganizationRole.OWNER, workspaces: [] });
      return { organization, ownerUserId: owner.userId };
    } catch (error) {
      // No organization without somebody asked to own it: trying again must not leave a second one behind.
      await this.organizations.deleteIfEmpty(organization.id).catch(() => undefined);
      throw error;
    }
  }

  /**
   * BR-ACC-14: asks someone (else) to own an organization that nobody owns yet: the first invitation expired, was
   * declined or went to a wrong address. It replaces the owner invitations still open. Once there is an owner, the
   * owners decide who else is one (addMember, updateMemberRole), so an administrator cannot put anyone in charge.
   */
  async inviteFirstOwner(input: { organizationId: string; adminId: string; email: unknown }): Promise<{ ownerUserId: string }> {
    const email = parseEmail(input.email);
    if (!(await this.organizations.findById(input.organizationId))) throw new NotFoundError("Organization not found.");
    await this.refuseAdministratorAsOwner(email);
    return this.lockOwners(input.organizationId, async () => {
      if ((await this.organizations.listMembers(input.organizationId)).some(m => m.role === OrganizationRole.OWNER)) {
        throw new ConflictError("This organization already has an owner. Its owners decide who else owns it.", "CONFLICT");
      }
      for (const open of await this.organizations.listInvited(input.organizationId)) {
        if (open.role === OrganizationRole.OWNER) await this.organizations.removeMember(open.id);
      }
      const owner = await this.invite({ organizationId: input.organizationId, inviterId: input.adminId, email, role: OrganizationRole.OWNER, workspaces: [] });
      return { ownerUserId: owner.userId };
    });
  }

  /** System Administrators run ArchTime and see metadata only; they never own an organization. */
  private async refuseAdministratorAsOwner(email: string): Promise<void> {
    if ((await this.users.findByEmail(email))?.role === UserRole.SYSTEM_ADMINISTRATOR) {
      throw new BadRequestError("A System Administrator cannot own an organization. Use the email of the person who will run it.", "VALIDATION_ERROR");
    }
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

  /**
   * Active members; those who manage members (Owners, Admins) also see invitations and suspended members. Each
   * invitation says when it expires: an expired one holds no seat and cannot be accepted (seat count, activation),
   * so it must not read as "waiting for an answer"; inviting the same email again replaces it.
   */
  async listMembers(organizationId: string, userId: string): Promise<OrganizationMemberView[]> {
    const caller = await this.requireMember(organizationId, userId);
    const members = [
      ...(await this.organizations.listMembers(organizationId)),
      ...(organizationActionsOf(caller.role).has("org:members")
        ? [...await this.organizations.listInvited(organizationId), ...await this.organizations.listSuspended(organizationId)]
        : []),
    ];
    return Promise.all(members.map(async m => {
      const user = await this.users.findById(m.userId);
      return { ...m, name: user?.name ?? "(deleted account)", email: user?.email ?? "", ...this.invitationExpiry(m) };
    }));
  }

  /** When an invitation expires, and whether it has; nothing for a membership. */
  private invitationExpiry(member: IOrganizationMember): { expiresAt?: Date; expired?: boolean } {
    if (member.status !== OrganizationMemberStatus.INVITED || !member.createdAt) return {};
    return { expiresAt: new Date(new Date(member.createdAt).getTime() + this.invitationTtlMs), expired: this.isExpired(member) };
  }

  /**
   * Invites by email (UC-28). The membership stays `invited`, with no access, until the person accepts. Someone without
   * an account gets an invited account and an activation link (CF-05); activating it accepts the invitation.
   * BR-ACC-10: an Admin's invitation is always for a Member; asking for any other role is refused (403), so personnel
   * work can never hand out a privileged role. Only an Owner invites an Admin or another Owner.
   */
  async addMember(input: { organizationId: string; userId: string; email: unknown; role?: unknown; workspaces?: unknown }): Promise<OrganizationMemberView> {
    const caller = await this.requireAction(input.organizationId, input.userId, "org:members");
    const email = parseEmail(input.email);
    const role = parseRole(input.role);
    if (role !== OrganizationRole.MEMBER && !organizationActionsOf(caller.role).has("org:roles")) {
      throw new ForbiddenError("Only organization owners can invite someone as an owner or admin.");
    }
    if (role === OrganizationRole.OWNER && !organizationActionsOf(caller.role).has("org:owner")) {
      throw new ForbiddenError("Only organization owners can invite another owner.");
    }
    // N5: checked before anything is stored, so an invitation never promises a workspace the caller cannot open.
    const workspaces = await this.parseWorkspaces(input.organizationId, input.userId, input.workspaces);
    return this.invite({ organizationId: input.organizationId, inviterId: input.userId, email, role, workspaces });
  }

  /** Stores the invitation, with an invited account for someone without one, and tells the person. Callers authorize it. */
  private async invite(input: { organizationId: string; inviterId: string; email: string; role: OrganizationRole; workspaces: InvitedWorkspace[] }): Promise<OrganizationMemberView> {
    const { email, role, workspaces } = input;
    const found = await this.users.findByEmail(email);
    if (!found && !this.invitedAccounts) throw new NotFoundError("No account uses this email. Ask the person to register first.");
    if (found) await this.clearOrRefuseExisting(input.organizationId, found.id);
    // The invitation reserves a seat: it counts as taken until it is accepted (then occupied), declined, withdrawn or
    // expired. An account for someone without one is created under the same seat lock, so a full organization creates none.
    type Invitee = { id: string; name: string; email: string; language?: "en" | "vi"; status?: UserStatus };
    let invitee: Invitee | null = found;
    let activationToken: string | undefined;
    const insert = async () => {
      // Read again under the seat lock (R-03, C-05): another invitation may have created the account or stored an
      // invitation for this person meanwhile. Only an account created by this call is ever taken back.
      const current: Invitee | null = (await this.users.findByEmail(email)) ?? null;
      if (current) await this.clearOrRefuseExisting(input.organizationId, current.id);
      let account: Invitee | null = current;
      let token: string | undefined;
      let created = false;
      if (!current) {
        if (!this.invitedAccounts) throw new NotFoundError("No account uses this email. Ask the person to register first.");
        const issued = await this.invitedAccounts.issue(email);
        account = issued.user;
        token = issued.token;
        created = issued.created === true;
      }
      if (!account) throw new NotFoundError("No account uses this email. Ask the person to register first.");
      let stored: IOrganizationMember;
      try {
        stored = await this.organizations.addMember({
          organizationId: input.organizationId, userId: account.id, role, addedBy: input.inviterId, status: OrganizationMemberStatus.INVITED,
          ...(workspaces.length ? { workspaces } : {}),
        });
      } catch (error) {
        // No account without an invitation: the one just created for it is taken back.
        // Only when no other organization has invited the account meanwhile (review R-03, across organizations).
        if (created && !(await this.organizations.listInvitationsOfUser(account.id).catch(() => [{}])).length) {
          await this.invitedAccounts!.discard(account.id).catch(() => undefined);
        }
        throw error;
      }
      // An account that is still invited gets a new link only once its new invitation is stored, so a failed
      // invitation never invalidates the link the person already has.
      if (current && current.status === UserStatus.INVITED && this.invitedAccounts) {
        try {
          token = (await this.invitedAccounts.issue(email, current.language)).token;
        } catch (error) {
          await this.organizations.removeMember(stored.id).catch(() => undefined);
          throw error;
        }
      }
      invitee = account;
      activationToken = token;
      return stored;
    };
    const insertForEmail = () => this.lockInvitee(email, insert);
    const member = this.reserveSeat ? await this.reserveSeat(input.organizationId, insertForEmail) : await insertForEmail();
    const person = invitee as Invitee | null; // set before the insert, or by it
    if (!person) throw new NotFoundError("No account uses this email. Ask the person to register first.");
    if (this.announceInvitation) void this.announce(input.organizationId, input.inviterId, person, role, activationToken, workspaces);
    return { ...member, name: person.name, email: person.email, ...this.invitationExpiry(member) };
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
        : existing.status === OrganizationMemberStatus.SUSPENDED
          ? "This person is a suspended member of the organization. Reactivate them instead."
          : "This person is already a member of the organization.");
    }
  }

  /** Builds the notice of a new invitation and hands it to announceInvitation; failures are logged, never thrown. */
  private async announce(organizationId: string, inviterId: string, invitee: { id: string; email: string; language?: "en" | "vi" }, role: OrganizationRole, activationToken?: string, workspaces: InvitedWorkspace[] = []): Promise<void> {
    try {
      const [organization, inviter, projects] = await Promise.all([
        this.organizations.findById(organizationId), this.users.findById(inviterId),
        Promise.all(workspaces.map(w => this.projects.findById(w.projectId))),
      ]);
      await this.announceInvitation!({
        organizationId, organizationName: organization?.name ?? "", inviteeUserId: invitee.id, inviteeEmail: invitee.email,
        inviteeLanguage: invitee.language, invitedByName: inviter?.name ?? "", role,
        ...(workspaces.length ? { workspaceNames: projects.flatMap(p => (p ? [p.name] : [])) } : {}),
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
      // Read again under the lock: another request may have changed the caller, this member or the other owners
      // meanwhile; a caller demoted while waiting acts with the role they have now (R-04).
      await this.requireAction(input.organizationId, input.userId, "org:roles");
      const current = await this.organizations.findMemberById(input.organizationId, input.memberId);
      if (!current) throw new NotFoundError("Member not found.");
      if (current.role === role) return current;
      await this.assertOwnerMayGo(input.organizationId, current);
      const updated = await this.organizations.updateMemberRole(current.id, role);
      if (!updated) throw new NotFoundError("Member not found.");
      return updated;
    });
  }

  /**
   * Suspends a member (BR-ORG-06) or reactivates one. A suspended member keeps their data and project roles but loses
   * access to every project of the organization at once (ProjectAccessPolicy needs an active membership) and frees
   * their seat; reactivating takes a free seat again. Owners suspend anyone but themselves; Admins suspend Members only
   * (BR-ORG-03). The last Owner, or an Owner who still owns projects, cannot be suspended (BR-ORG-01, OWNS_PROJECTS).
   */
  async setMemberSuspended(input: { organizationId: string; userId: string; memberId: string; suspend: boolean }): Promise<IOrganizationMember> {
    await this.authorizeSuspension(input);
    const work = () => this.lockOwners(input.organizationId, async () => {
      // Checked again under the lock, where the caller, this member and the owners can no longer change (as for removal).
      const member = await this.authorizeSuspension(input);
      if (input.suspend) {
        if (!isActiveMember(member)) throw new ConflictError("Only an active member can be suspended.", "CONFLICT");
        await this.assertOwnerMayGo(input.organizationId, member);
      } else if (member.status !== OrganizationMemberStatus.SUSPENDED) {
        throw new ConflictError("This member is not suspended.", "CONFLICT");
      }
      const [from, to] = input.suspend
        ? [OrganizationMemberStatus.ACTIVE, OrganizationMemberStatus.SUSPENDED]
        : [OrganizationMemberStatus.SUSPENDED, OrganizationMemberStatus.ACTIVE];
      const changed = await this.organizations.setMemberStatus(member.id, from, to);
      if (!changed) throw new ConflictError("This member changed meanwhile. Reload and try again.", "CONFLICT");
      return changed;
    });
    // Reactivating takes a seat again, so it runs under the seat lock and is refused when the organization is full.
    return !input.suspend && this.reserveSeat ? this.reserveSeat(input.organizationId, work) : work();
  }

  /** The member to suspend or reactivate, after checking the caller may do it now (BR-ORG-03, RF-14). */
  private async authorizeSuspension(input: { organizationId: string; userId: string; memberId: string }): Promise<IOrganizationMember> {
    const caller = await this.requireAction(input.organizationId, input.userId, "org:members");
    const member = await this.organizations.findMemberById(input.organizationId, input.memberId);
    if (!member || member.status === OrganizationMemberStatus.INVITED) throw new NotFoundError("Member not found.");
    if (member.userId === input.userId) throw new ForbiddenError("You cannot suspend or reactivate yourself.", "SELF_GRANT_FORBIDDEN");
    if (member.role !== OrganizationRole.MEMBER && !organizationActionsOf(caller.role).has("org:roles")) {
      throw new ForbiddenError("Organization admins can suspend members only, not owners or other admins.");
    }
    return member;
  }

  /**
   * The organization's projects with their owner and managers, for Owners and Admins (org:projects) to assign managers
   * and transfer ownership. Metadata only: never what is inside a project (design 04 §3.1).
   */
  async listProjects(organizationId: string, userId: string): Promise<OrganizationProjectView[]> {
    await this.requireAction(organizationId, userId, "org:projects");
    const projects = await this.projects.findByOrganizationId(organizationId);
    const names = new Map<string, string>();
    const nameOf = async (id: string) => {
      if (!names.has(id)) names.set(id, (await this.users.findById(id))?.name ?? "(deleted account)");
      return names.get(id)!;
    };
    const views: OrganizationProjectView[] = [];
    for (const project of projects) {
      const managers = (await this.projectMembers.findByProjectId(project.id))
        .filter(m => m.userId && explicitProjectRole(m, project) === ProjectMemberRole.MAINTAINER);
      views.push({
        id: project.id, name: project.name, status: project.status, createdAt: project.createdAt,
        owner: { userId: project.userId, name: await nameOf(project.userId) },
        managers: await Promise.all(managers.map(async m => ({ userId: m.userId!, name: await nameOf(m.userId!) }))),
      });
    }
    return views.sort((a, b) => a.name.localeCompare(b.name));
  }

  /** 409 when removing or demoting this member would leave no owner (LAST_OWNER) or orphan their projects (OWNS_PROJECTS). */
  private async assertOwnerMayGo(organizationId: string, member: IOrganizationMember): Promise<void> {
    // Only an active owner counts: an invited or suspended one is not among the owners the organization keeps.
    if (!isActiveMember(member) || member.role !== OrganizationRole.OWNER) return;
    if ((await this.organizations.countOwners(organizationId)) <= 1) throw new ConflictError(LAST_OWNER_MESSAGE, "LAST_OWNER");
    if ((await this.ownedProjects(organizationId, member.userId)).length) throw new ConflictError(OWNS_PROJECTS_MESSAGE, "OWNS_PROJECTS");
  }

  /**
   * Owners remove anyone, Admins remove Members only (BR-ACC-05); any member may remove themselves (leave). The person loses every project membership in the
   * organization's projects, invitations to them still waiting for an answer are withdrawn, and project access checks
   * also require organization membership (see ProjectAccessPolicy), so a session that is still open loses access at once.
   */
  async removeMember(input: { organizationId: string; userId: string; memberId: string }): Promise<{ removedProjectMemberships: number; cancelledInvitations: number; removedUnitMemberships: number }> {
    // Checked once before waiting for the lock (a quick refusal) and again under it, where the caller's role, the
    // member's role and the owners can no longer change (R-04, C-03): every removal is serialized with role changes.
    await this.authorizeRemoval(input);
    const member = await this.lockOwners(input.organizationId, async () => {
      const current = await this.authorizeRemoval(input);
      await this.assertOwnerMayGo(input.organizationId, current);
      await this.organizations.removeMember(current.id);
      return current;
    });
    if (member.status === OrganizationMemberStatus.INVITED) return { removedProjectMemberships: 0, cancelledInvitations: 1, removedUnitMemberships: 0 };
    const projectIds = (await this.projects.findByOrganizationId(input.organizationId)).map(p => p.id);
    const removedProjectMemberships = await this.projectMembers.deleteByUserInProjects(member.userId, projectIds);
    let cancelledInvitations = 0;
    if (this.invitations && projectIds.length) {
      const email = (await this.users.findById(member.userId))?.email;
      if (email) cancelledInvitations = await this.invitations.cancelPending(projectIds, email.trim().toLowerCase());
    }
    const removedUnitMemberships = this.leaveUnits ? await this.leaveUnits(input.organizationId, member.userId) : 0;
    return { removedProjectMemberships, cancelledInvitations, removedUnitMemberships };
  }

  /** The member to remove, after checking the caller may remove them now (BR-ACC-05, RF-14). */
  private async authorizeRemoval(input: { organizationId: string; userId: string; memberId: string }): Promise<IOrganizationMember> {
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
    return member;
  }

  private async ownedProjects(organizationId: string, userId: string) {
    return (await this.projects.findByOrganizationId(organizationId)).filter(p => p.userId === userId);
  }

  /**
   * Gives an organization project to another active Org Owner (org:owner, BR-ACC-11): the way out before an Owner who
   * owns projects can be demoted or removed. The row that marks the previous owner goes with the ownership, and the new
   * owner gets it. Ownership gives neither of them access to the content (BR-ACC-12): whoever was named project manager,
   * the previous owner included, stays one, and the new owner is not made one.
   */
  async transferProjectOwnership(input: { organizationId: string; userId: string; projectId: string; ownerUserId: unknown }): Promise<{ projectId: string; previousOwnerId: string; ownerUserId: string }> {
    await this.requireAction(input.organizationId, input.userId, "org:owner");
    // Under the owners lock: the new owner cannot be demoted halfway through, and the caller is checked again there.
    return this.lockOwners(input.organizationId, async () => {
      await this.requireAction(input.organizationId, input.userId, "org:owner");
      return this.transferUnlocked(input);
    });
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
    // The new owner is marked first, so the project always has an owner's row (R-02). Asking again for the current owner repairs what an interrupted transfer left behind: it grants the owner and revokes stale grants.
    const granted = await this.grantOwnership(project.id, ownerUserId);
    if (previousOwnerId !== ownerUserId) {
      let changed: boolean;
      try {
        changed = !!this.projects.changeOwner && !!(await this.projects.changeOwner(project.id, input.organizationId, previousOwnerId, ownerUserId));
      } catch (error) {
        // The write may or may not have happened (review N-02): the grant is taken back only if the owner did not change.
        const now = await this.projects.findById(project.id).catch(() => null);
        if (granted && now?.userId !== ownerUserId) await this.revokeOwnership(granted);
        throw error;
      }
      if (!changed) {
        if (granted) await this.revokeOwnership(granted);
        throw new ConflictError("The project changed while it was being transferred. Reload and try again.", "CONFLICT");
      }
    }
    await this.revokeStaleOwnership(project.id, ownerUserId, previousOwnerId);
    return { projectId: project.id, previousOwnerId, ownerUserId };
  }

  /**
   * Marks the owner in the project's members, recording that ownership wrote the row (and the role it replaced, which
   * still counts), so it can be taken back exactly when ownership moves on (R-01). The mark is not a role in an
   * organization's project (explicitProjectRole). Returns the row it changed, or null.
   */
  private async grantOwnership(projectId: string, userId: string): Promise<IProjectMember | null> {
    const existing = await this.projectMembers.findByProjectAndUserId(projectId, userId);
    if (existing && existing.status === MemberStatus.ACTIVE) {
      if (existing.role === ProjectMemberRole.MAINTAINER) return null; // already a project manager in their own right, or granted
      const granted = await this.projectMembers.setOwnershipGrant(existing.id, { role: ProjectMemberRole.MAINTAINER, ownershipGrant: true, roleBeforeOwnership: existing.role });
      // The membership was removed meanwhile (review R-02): stop before the owner changes, rather than leave no project manager.
      if (!granted) throw new ConflictError("The new owner's membership changed while the project was being transferred. Try again.", "CONFLICT");
      return granted;
    }
    if (existing) await this.projectMembers.delete(existing.id); // a pending invitation is replaced by ownership
    const user = await this.users.findById(userId);
    if (!user) throw new BadRequestError("User not found.", "VALIDATION_ERROR");
    return this.projectMembers.addMember({
      projectId, userId: user.id, email: user.email, name: user.name,
      role: ProjectMemberRole.MAINTAINER, status: MemberStatus.ACTIVE, ownershipGrant: true,
    });
  }

  /** Takes back a role that ownership gave: the earlier role comes back, or the membership goes if there was none. */
  private async revokeOwnership(member: IProjectMember): Promise<void> {
    if (member.roleBeforeOwnership) {
      await this.projectMembers.setOwnershipGrant(member.id, { role: member.roleBeforeOwnership, ownershipGrant: false });
    } else {
      await this.projectMembers.delete(member.id);
    }
  }

  /**
   * Revokes every ownership grant held by someone other than the owner. A membership written before grants were
   * recorded (review N-01) is recognised by its shape: the previous owner's project manager row with no inviter and no marker.
   * Every project manager named by someone else (a manager chosen at registration or assigned later) carries an inviter, so it
   * is never taken for a grant.
   */
  private async revokeStaleOwnership(projectId: string, ownerUserId: string, previousOwnerId: string): Promise<void> {
    for (const member of await this.projectMembers.findByProjectId(projectId)) {
      if (!member.userId || member.userId === ownerUserId) continue;
      const legacyGrant = member.userId === previousOwnerId && !member.ownershipGrant && !member.invitedBy && member.role === ProjectMemberRole.MAINTAINER;
      if (member.ownershipGrant || legacyGrant) await this.revokeOwnership(member);
    }
  }

  /** The person's active membership (not an invitation), or null. */
  async activeMembership(organizationId: string, userId: string): Promise<IOrganizationMember | null> {
    return this.organizations.findMember(organizationId, userId);
  }

  /**
   * assignProjectManager (BR-ACC-10, org:projects): makes an active member of the organization a manager of one of its
   * projects. Kept apart from project membership management, which only a manager may do. An Owner may name themselves:
   * that is how someone who both runs the organization and does the technical work gets into a project, on purpose and on
   * record (BR-ACC-12). An Admin can never name themselves (BR-ACC-02: 403 SELF_GRANT_FORBIDDEN).
   */
  async assignProjectManager(input: { organizationId: string; userId: string; projectId: string; pmUserId: unknown }): Promise<IProjectMember> {
    await this.requireAction(input.organizationId, input.userId, "org:projects");
    // Under the owners lock (review N-03): a transfer running at the same time cannot take back the assignment it did
    // not see; the caller is checked again there.
    return this.lockOwners(input.organizationId, () => this.assignUnlocked(input));
  }

  /**
   * Takes the project manager role back (org:projects, BR-ACC-12): the person leaves the project, unless they own it, in
   * which case only the owner's mark stays. An Admin does this to Members only (BR-ORG-03), never to an Owner or Admin.
   * The last manager may go: the organization's owners still see the project and can name another.
   */
  async unassignProjectManager(input: { organizationId: string; userId: string; projectId: string; pmUserId: string }): Promise<{ projectId: string; pmUserId: string }> {
    await this.requireAction(input.organizationId, input.userId, "org:projects");
    return this.lockOwners(input.organizationId, async () => {
      const caller = await this.requireAction(input.organizationId, input.userId, "org:projects");
      const project = await this.projects.findById(input.projectId);
      if (!project || project.organizationId !== input.organizationId) throw new NotFoundError("Workspace not found.");
      const row = await this.projectMembers.findByProjectAndUserId(project.id, input.pmUserId);
      if (!row || explicitProjectRole(row, project) !== ProjectMemberRole.MAINTAINER) throw new NotFoundError("This person is not a project manager of the workspace.");
      if (caller.role !== OrganizationRole.OWNER) {
        const target = await this.organizations.findMember(input.organizationId, input.pmUserId);
        if (target && target.role !== OrganizationRole.MEMBER) {
          throw new ForbiddenError("Organization admins can take the manager role from members only, not from owners or admins.");
        }
      }
      if (project.userId === input.pmUserId) {
        await this.projectMembers.setOwnershipGrant(row.id, { role: ProjectMemberRole.MAINTAINER, ownershipGrant: true });
      } else {
        await this.projectMembers.delete(row.id);
      }
      return { projectId: project.id, pmUserId: input.pmUserId };
    });
  }

  private async assignUnlocked(input: { organizationId: string; userId: string; projectId: string; pmUserId: unknown }): Promise<IProjectMember> {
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
      // An explicit assignment is kept when ownership later moves away: the ownership marker is cleared.
      // So is an owner's row written before the marker existed: it names nobody who gave the role, so it counts for none.
      if (existing.ownershipGrant || (existing.role === ProjectMemberRole.MAINTAINER && !explicitProjectRole(existing, project))) {
        const kept = await this.projectMembers.setOwnershipGrant(existing.id, { role: ProjectMemberRole.MAINTAINER, ownershipGrant: false, invitedBy: input.userId });
        if (!kept) throw new NotFoundError("Member not found.");
        return kept;
      }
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
  async acceptPendingInvitations(userId: string): Promise<{ accepted: number; failed: number; workspaceIds: string[] }> {
    let accepted = 0;
    let failed = 0;
    const workspaceIds: string[] = [];
    // Each invitation on its own (review C-09): one that fails does not hide those already accepted.
    for (const invitation of await this.organizations.listInvitationsOfUser(userId)) {
      try {
        if (this.isExpired(invitation)) {
          await this.organizations.removeMember(invitation.id);
          continue;
        }
        if (await this.organizations.activateMember(invitation.id, this.invitedAfter())) {
          accepted++;
          workspaceIds.push(...await this.joinWorkspaces(invitation));
        }
      } catch (error) {
        failed++;
        console.warn(`[organizations] invitation ${invitation.id} not accepted on activation:`, error instanceof Error ? error.message : error);
      }
    }
    return { accepted, failed, workspaceIds };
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
      const workspaces: OrganizationInvitationView["workspaces"] = [];
      for (const w of i.workspaces ?? []) {
        const project = await this.projects.findById(w.projectId);
        if (!project || project.organizationId !== org.id) continue; // deleted or moved meanwhile: accepting will skip it too
        const path = w.pathId && this.workspaceJoins ? await this.workspaceJoins.findPath(project.id, w.pathId).catch(() => null) : null;
        workspaces.push({ projectId: project.id, name: project.name, role: w.role, pathTitle: path?.title ?? null });
      }
      views.push({ organizationId: org.id, organizationName: org.name, role: i.role, invitedBy: by?.name ?? null, invitedAt: i.createdAt, workspaces });
    }
    return views;
  }

  /** Accepting makes the membership active; declining deletes the invitation. Only the invited person may answer. */
  async respondToInvitation(input: { organizationId: string; userId: string; accept: boolean }): Promise<(OrganizationSummary & { joinedWorkspaceIds: string[] }) | null> {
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
    const joinedWorkspaceIds = await this.joinWorkspaces(invitation);
    return { ...(await this.get(input.organizationId, input.userId)), joinedWorkspaceIds };
  }

  /**
   * N5: the workspaces an invitation is to open, checked as the inviter sends it. Each must belong to the organization
   * (404 otherwise, as for any workspace the caller cannot see) and be one the inviter manages: an Org Owner manages
   * every workspace, anyone else only those where they are project manager (403). A learning path must be published.
   */
  private async parseWorkspaces(organizationId: string, inviterId: string, raw: unknown): Promise<InvitedWorkspace[]> {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw)) throw new BadRequestError("workspaces must be a list.", "VALIDATION_ERROR");
    if (raw.length > MAX_INVITED_WORKSPACES) throw new BadRequestError(`An invitation can open at most ${MAX_INVITED_WORKSPACES} workspaces.`, "VALIDATION_ERROR");
    const roles = Object.values(ProjectMemberRole) as string[];
    const out: InvitedWorkspace[] = [];
    for (const entry of raw as unknown[]) {
      const item = (entry ?? {}) as { projectId?: unknown; role?: unknown; pathId?: unknown };
      const projectId = typeof item.projectId === "string" ? item.projectId.trim() : "";
      if (!projectId) throw new BadRequestError("Each workspace needs a projectId.", "VALIDATION_ERROR");
      if (out.some(w => w.projectId === projectId)) throw new BadRequestError("A workspace is listed twice.", "VALIDATION_ERROR");
      const role = item.role === undefined || item.role === null || item.role === "" ? ProjectMemberRole.MEMBER : item.role;
      if (typeof role !== "string" || !roles.includes(role)) throw new BadRequestError(`Workspace role must be one of: ${roles.join(", ")}.`, "VALIDATION_ERROR");
      const project = await this.projects.findById(projectId);
      if (!project || project.organizationId !== organizationId) throw new NotFoundError("Workspace not found.");
      if (!(await this.managesWorkspace(organizationId, project, inviterId))) {
        throw new ForbiddenError(`You can add people only to workspaces you manage; ask a project manager of ${project.name}.`);
      }
      let pathId: string | undefined;
      if (item.pathId !== undefined && item.pathId !== null && item.pathId !== "") {
        if (typeof item.pathId !== "string") throw new BadRequestError("pathId must be a string.", "VALIDATION_ERROR");
        const path = this.workspaceJoins ? await this.workspaceJoins.findPath(project.id, item.pathId) : null;
        if (!path) throw new NotFoundError("Learning path not found.");
        if (path.status !== "published") throw new BadRequestError("Publish the learning path before giving it with an invitation.", "VALIDATION_ERROR");
        pathId = item.pathId;
      }
      out.push({ projectId: project.id, role, ...(pathId ? { pathId } : {}) });
    }
    return out;
  }

  /** An Org Owner (membership is administration), or a project manager of the workspace: who may add people to it. */
  private async managesWorkspace(organizationId: string, project: { id: string; userId: string }, userId: string): Promise<boolean> {
    const member = await this.organizations.findMember(organizationId, userId);
    if (!member) return false;
    if (member.role === OrganizationRole.OWNER) return true;
    return explicitProjectRole(await this.projectMembers.findByProjectAndUserId(project.id, userId), project) === ProjectMemberRole.MAINTAINER;
  }

  /**
   * N5: once an invitation is accepted, the person joins the workspaces it opens. Each is checked again: one deleted,
   * moved out of the organization, or no longer managed by the inviter is skipped (what the inviter could grant when
   * sending is not enough). A workspace failing never undoes the organization membership or the other workspaces.
   * Returns the workspaces the person is now a member of, in the invitation's order.
   */
  private async joinWorkspaces(invitation: IOrganizationMember): Promise<string[]> {
    const joined: string[] = [];
    if (!invitation.workspaces?.length || !invitation.addedBy) return joined;
    const user = await this.users.findById(invitation.userId);
    if (!user) return joined;
    for (const w of invitation.workspaces) {
      try {
        const project = await this.projects.findById(w.projectId);
        if (!project || project.organizationId !== invitation.organizationId) continue;
        if (!(await this.managesWorkspace(invitation.organizationId, project, invitation.addedBy))) continue;
        const existing = await this.projectMembers.findByProjectAndUserId(project.id, user.id);
        if (!existing || existing.status !== MemberStatus.ACTIVE) {
          if (existing) await this.projectMembers.delete(existing.id); // a pending workspace invitation is replaced
          await this.projectMembers.addMember({
            projectId: project.id, userId: user.id, email: user.email, name: user.name,
            role: w.role as ProjectMemberRole, status: MemberStatus.ACTIVE, invitedBy: invitation.addedBy,
          });
        }
        joined.push(project.id);
        if (w.pathId && this.workspaceJoins) {
          await this.workspaceJoins.assignPath(project.id, w.pathId, user.id, invitation.addedBy).catch(error => {
            console.warn(`[organizations] learning path ${w.pathId} not given on joining ${project.id}:`, error instanceof Error ? error.message : error);
          });
        }
      } catch (error) {
        console.warn(`[organizations] workspace ${w.projectId} not joined on accepting an invitation:`, error instanceof Error ? error.message : error);
      }
    }
    return joined;
  }
}
