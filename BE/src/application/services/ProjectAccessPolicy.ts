import type { IProject } from "../../domain/entities/Project.js";
import { RepoVisibility, viewerAccessOf } from "../../domain/entities/Project.js";
import { UserRole } from "../../domain/entities/User.js";
import { MemberStatus, ProjectMemberRole, explicitProjectRole } from "../../domain/entities/ProjectMember.js";
import { OrganizationRole, isSuspended } from "../../domain/entities/Organization.js";
import type { IProjectRepository } from "../../domain/interfaces/IProjectRepository.js";
import type { IProjectMemberRepository } from "../../domain/interfaces/IProjectMemberRepository.js";
import type { IOrganizationRepository } from "../../domain/interfaces/IOrganizationRepository.js";
import { ForbiddenError, NotFoundError } from "../../shared/errors/AppError.js";

/**
 * metadata – name, status, mining progress; what a platform operator may see of any project
 * read     – history, snapshots, evidence, maps, ADRs, the mentor
 * propose  – ask the project managers for an architecture change (an approval request); members, not viewers
 * write    – project manager work: scan, mine, cluster, refine, ADRs, rules, diagram
 * admin    – manage the project's members, invitations and approvals
 * owner    – delete the project; says nothing about its content
 */
export type ProjectAction = "metadata" | "read" | "propose" | "write" | "admin" | "owner";

export type ProjectAccessRole =
  | "owner"
  | "organization-owner"
  | "organization-admin"
  | "project-maintainer"
  | "developer-analyst"
  | "system-administrator"
  | "viewer";

export interface ProjectAccess {
  role: ProjectAccessRole | null;
  actions: ReadonlySet<ProjectAction>;
  /** The membership role to expose on the request, as before this policy existed. */
  memberRole?: ProjectMemberRole | "owner";
  /** True when access is closed because the workspace's organization is suspended (RF-14). */
  suspended?: boolean;
}

const set = (...a: ProjectAction[]): ReadonlySet<ProjectAction> => new Set(a);
const EVERYTHING = set("metadata", "read", "propose", "write", "admin", "owner");
const MAINTAINER = set("metadata", "read", "propose", "write", "admin");
/** A project member: reads, and proposes changes that a project manager approves or rejects (WF-04, DS-04a). */
const MEMBER = set("metadata", "read", "propose");
const MEMBER_AND_OWNER = set("metadata", "read", "propose", "owner");
const READER = set("metadata", "read");
const METADATA = set("metadata");
/** BR-ACC-12: what an Organization Owner has on each of its projects, before any role they were given in it. */
const GOVERNANCE = set("metadata", "owner");
const NOTHING = set();

export interface AccessUser { userId: string; role: UserRole | string }

/**
 * Who may do what in a project (system overview §4):
 * 1. System Administrator: operates the platform and sees the metadata of any project, never its content (Q-03,
 *    CONFIRMED BY PRODUCT OWNER: personal projects too). Their own personal projects and those they were invited to
 *    work as for anyone else.
 * 2. Organization projects are visible to members of their organization only; leaving the organization ends access,
 *    project ownership included.
 * 3. Administration and technical work are separate in an organization (BR-ACC-12). Organization Owner: metadata of every
 *    project of the organization, and may delete or transfer them; reading or changing the content needs a project role
 *    given on purpose (OrganizationUseCases.assignProjectManager, which an Owner may use for themselves and which is
 *    audited), also in a project they own. Organization Admin: metadata of every project of the organization; anything
 *    more only through a project role someone else granted them (BR-ACC-01/09/10).
 * 4. Owner of a personal project: everything.
 * 5. Project Manager (role id "project-maintainer"): read, propose, write, admin. Project Member: read, propose.
 * 6. Public personal projects: read for any signed-in user (viewer), unless the owner turned viewing off (BR-17).
 */
export class ProjectAccessPolicy {
  constructor(
    private readonly projects: Pick<IProjectRepository, "findById" | "findByUserId" | "findByIds">,
    private readonly members: Pick<IProjectMemberRepository, "findByProjectAndUserId" | "findByUserId">,
    // findById is optional for stores written before suspension existed; without it no organization counts as suspended.
    private readonly organizations?: Pick<IOrganizationRepository, "findMember"> & Partial<Pick<IOrganizationRepository, "findById">>,
  ) {}

  async evaluate(project: IProject, user: AccessUser): Promise<ProjectAccess> {
    if (user.role === UserRole.SYSTEM_ADMINISTRATOR) {
      const SYSTEM: ProjectAccess = { role: "system-administrator", actions: METADATA };
      // Organization projects: metadata only, whatever else they are (platform operators never read customer content).
      if (project.organizationId) return SYSTEM;
      // Personal projects: their own work and what they were invited to as any user; anyone else's only its metadata.
      const asUser = await this.evaluateAsUser(project, user);
      return asUser.actions.has("read") ? asUser : SYSTEM;
    }
    return this.evaluateAsUser(project, user);
  }

  private async evaluateAsUser(project: IProject, user: AccessUser): Promise<ProjectAccess> {
    let organizationAdmin = false;
    if (project.organizationId) {
      const orgMember = this.organizations ? await this.organizations.findMember(project.organizationId, user.userId) : null;
      if (!orgMember) return { role: null, actions: NOTHING };
      // RF-14, UC-25: a suspended organization's workspaces are closed to their members, owners included, until it is
      // reactivated. Their data is kept as it is.
      const organization = this.organizations?.findById ? await this.organizations.findById(project.organizationId) : null;
      if (isSuspended(organization)) return { role: null, actions: NOTHING, suspended: true };
      if (orgMember.role === OrganizationRole.OWNER) {
        const given = explicitProjectRole(await this.members.findByProjectAndUserId(project.id, user.userId), project);
        return {
          role: project.userId === user.userId ? "owner" : "organization-owner",
          actions: given === ProjectMemberRole.MAINTAINER ? EVERYTHING : given ? MEMBER_AND_OWNER : GOVERNANCE,
          ...(given ? { memberRole: given } : {}),
        };
      }
      organizationAdmin = orgMember.role === OrganizationRole.ADMIN;
    }

    // Organization projects: Project.userId counts only while that person is an Org Owner (handled above). Someone
    // demoted from Owner, or removed and invited back, gets nothing from having owned it (BR-ACC-09/11, review C-01).
    if (!project.organizationId && project.userId === user.userId) return { role: "owner", actions: EVERYTHING, memberRole: "owner" };

    const member = await this.members.findByProjectAndUserId(project.id, user.userId);
    // In an organization a row left by ownership is no role either; in a personal project every active row counts.
    const role = project.organizationId ? explicitProjectRole(member, project) : member?.status === MemberStatus.ACTIVE ? member.role : null;
    if (role) {
      return role === ProjectMemberRole.MAINTAINER
        ? { role: "project-maintainer", actions: MAINTAINER, memberRole: role }
        : { role: "developer-analyst", actions: MEMBER, memberRole: role };
    }

    if (!project.organizationId && project.visibility === RepoVisibility.PUBLIC && viewerAccessOf(project).publicRead) {
      return { role: "viewer", actions: READER };
    }
    if (organizationAdmin) return { role: "organization-admin", actions: METADATA };
    return { role: null, actions: NOTHING };
  }

  /** The project and the caller's access to it; null when the project does not exist. */
  async accessTo(projectId: string, user: AccessUser): Promise<{ project: IProject; access: ProjectAccess } | null> {
    const project = await this.projects.findById(projectId);
    return project ? { project, access: await this.evaluate(project, user) } : null;
  }

  /**
   * Throws 404 when the project does not exist or the caller has no access to it at all (N-05: a foreign workspace looks
   * the same as a missing one), and 403 when the caller has access but not for this action.
   */
  async require(projectId: string, user: AccessUser, action: ProjectAction): Promise<{ project: IProject; access: ProjectAccess }> {
    const found = await this.accessTo(projectId, user);
    if (!found || isForeign(found.access)) throw new NotFoundError("Workspace not found.");
    if (!found.access.actions.has(action)) throw new ForbiddenError(deniedMessage(found.access, action));
    return found;
  }

  /**
   * Every project the user may read, with their access: their personal projects and those they have a role in. Projects of
   * an organization they own but have no role in are not here (BR-ACC-12): those are listed, as metadata, on the
   * organization. Public projects of other people are not listed either (they are opened by link).
   */
  async readableProjects(user: AccessUser): Promise<{ project: IProject; access: ProjectAccess }[]> {
    const [owned, memberships] = await Promise.all([
      this.projects.findByUserId(user.userId),
      this.members.findByUserId(user.userId),
    ]);
    const joined = await this.projects.findByIds(memberships.filter(m => m.status === MemberStatus.ACTIVE).map(m => m.projectId));
    const unique = new Map<string, IProject>();
    for (const p of [...owned, ...joined]) unique.set(p.id, p);
    const evaluated = await Promise.all([...unique.values()].map(async project => ({ project, access: await this.evaluate(project, user) })));
    return evaluated.filter(e => e.access.actions.has("read"));
  }
}

/**
 * N-05: the caller has no relation to the workspace at all, so it must look the same as one that does not exist (404).
 * Members of a suspended organization are not foreign: they are told why they are shut out (403).
 */
export function isForeign(access: ProjectAccess): boolean {
  return !access.actions.has("metadata") && !access.suspended;
}

export function deniedMessage(access: ProjectAccess, action: ProjectAction): string {
  if (access.suspended) return "Forbidden: this workspace's organization is suspended by a System Administrator.";
  if (!access.actions.has("metadata")) return "Forbidden: you do not have permission to access this workspace.";
  if (access.role === "system-administrator") {
    return action === "owner"
      ? "Forbidden: only the workspace owner or an owner of its organization can delete it."
      : "Forbidden: System Administrators cannot read the content of a customer's workspace.";
  }
  if (access.role === "organization-admin") {
    return action === "owner"
      ? "Forbidden: only the workspace owner or an owner of its organization can delete it."
      : "Forbidden: organization admins see only a workspace's metadata; ask its project manager or an organization owner for access.";
  }
  if (access.actions.has("owner")) {
    return access.actions.has("read")
      ? "Forbidden: only project managers can perform this action. An organization owner can assign one, themselves included, in the organization's workspaces."
      : "Forbidden: owning the organization does not open its workspaces' content. Assign a project manager, or yourself, in the organization's workspaces first.";
  }
  if (action === "owner") return "Forbidden: only the workspace owner or an owner of its organization can delete it.";
  if (action === "propose") return "Forbidden: only members of this workspace can propose a change.";
  return "Forbidden: only project managers can perform this action.";
}
