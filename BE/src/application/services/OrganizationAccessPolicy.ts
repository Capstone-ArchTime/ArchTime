import { OrganizationRole, isSuspended, type IOrganizationMember } from "../../domain/entities/Organization.js";
import type { IOrganizationRepository } from "../../domain/interfaces/IOrganizationRepository.js";
import { ForbiddenError, NotFoundError } from "../../shared/errors/AppError.js";

/**
 * What a member may do in an organization (design 04 §2.2). Organization administration (people, structure,
 * credentials, billing, reports) is a separate domain from a project's technical content: none of these actions
 * reads or changes what is inside a project.
 *
 * org:read        – the organization's name and its member directory
 * org:members     – invite, suspend and remove members (an Admin: Members only, never Owners, Admins or themselves)
 * org:roles       – make someone an Admin or a Member again
 * org:units       – departments and teams
 * org:projects    – create organization projects and assign their manager (never the actor, when an Admin)
 * org:credentials – repository credentials
 * org:billing     – plans, seats, top-ups, payment history
 * org:owner       – owners: add, remove, transfer; delete the organization
 * org:audit       – the organization's audit log
 * org:reports     – onboarding progress and AI cost of the organization
 */
export type OrganizationAction =
  | "org:read"
  | "org:members"
  | "org:roles"
  | "org:units"
  | "org:projects"
  | "org:credentials"
  | "org:billing"
  | "org:owner"
  | "org:audit"
  | "org:reports";

const ALL: readonly OrganizationAction[] = [
  "org:read", "org:members", "org:roles", "org:units", "org:projects", "org:credentials", "org:billing", "org:owner", "org:audit", "org:reports",
];

const ACTIONS_BY_ROLE: Record<OrganizationRole, ReadonlySet<OrganizationAction>> = {
  [OrganizationRole.OWNER]: new Set(ALL),
  [OrganizationRole.ADMIN]: new Set<OrganizationAction>(["org:read", "org:members", "org:units", "org:projects", "org:credentials", "org:audit", "org:reports"]),
  [OrganizationRole.MEMBER]: new Set<OrganizationAction>(["org:read"]),
};

/** The organization actions of a role; an unknown role (a value written by a newer version) gets read only. */
export function organizationActionsOf(role: OrganizationRole | string): ReadonlySet<OrganizationAction> {
  return ACTIONS_BY_ROLE[role as OrganizationRole] ?? ACTIONS_BY_ROLE[OrganizationRole.MEMBER];
}

export const SUSPENDED_MESSAGE = "This organization is suspended by a System Administrator; it cannot be changed until it is reactivated.";

const DENIED: Record<OrganizationAction, string> = {
  "org:read": "Organization not found.",
  "org:members": "Only organization owners and admins can manage members.",
  "org:roles": "Only organization owners can change a member's role.",
  "org:units": "Only organization owners and admins can manage departments and teams.",
  "org:projects": "Only organization owners and admins can create organization projects or assign their manager.",
  "org:credentials": "Only organization owners and admins can manage repository credentials.",
  "org:billing": "Only organization owners can manage the plan and payments.",
  "org:owner": "Only organization owners can do this.",
  "org:audit": "Only organization owners and admins can read the organization's audit log.",
  "org:reports": "Only organization owners and admins can see the organization's reports.",
};

/**
 * The one place that decides what a member may do in an organization, read at request time (BR-ACC-06: nothing is
 * cached, so a role change or a removal counts from the next request). Non-members get 404, so organization ids cannot
 * be probed; members without the action get 403. While a System Administrator has the organization suspended (RF-14)
 * only org:read is allowed.
 */
export class OrganizationAccessPolicy {
  constructor(private readonly organizations: Pick<IOrganizationRepository, "findMember" | "findById">) {}

  async membership(organizationId: string, userId: string): Promise<IOrganizationMember> {
    const membership = await this.organizations.findMember(organizationId, userId);
    if (!membership || !(await this.organizations.findById(organizationId))) {
      throw new NotFoundError("Organization not found.");
    }
    return membership;
  }

  async require(organizationId: string, userId: string, action: OrganizationAction): Promise<IOrganizationMember> {
    const membership = await this.membership(organizationId, userId);
    if (!organizationActionsOf(membership.role).has(action)) throw new ForbiddenError(DENIED[action]);
    if (action !== "org:read" && isSuspended(await this.organizations.findById(organizationId))) {
      throw new ForbiddenError(SUSPENDED_MESSAGE);
    }
    return membership;
  }

  /** The actions the user has in the organization, for the client to show or hide controls (never to decide access). */
  async actionsOf(organizationId: string, userId: string): Promise<OrganizationAction[]> {
    const membership = await this.organizations.findMember(organizationId, userId);
    if (!membership) return [];
    const actions = [...organizationActionsOf(membership.role)];
    return isSuspended(await this.organizations.findById(organizationId)) ? actions.filter(a => a === "org:read") : actions;
  }
}
