import { OrganizationRole, isSuspended } from "../../domain/entities/Organization.js";
import type { IProject } from "../../domain/entities/Project.js";
import type { UserRole } from "../../domain/entities/User.js";
import type { IOrganizationRepository } from "../../domain/interfaces/IOrganizationRepository.js";
import type { IProjectRepository } from "../../domain/interfaces/IProjectRepository.js";
import type { IUserRepository } from "../../domain/interfaces/IUserRepository.js";
import { NotFoundError } from "../../shared/errors/AppError.js";
import type { OrganizationAccessPolicy, OrganizationAction } from "../services/OrganizationAccessPolicy.js";
import type { ProjectAccess, ProjectAccessPolicy, ProjectAccessRole, ProjectAction } from "../services/ProjectAccessPolicy.js";

export interface MyOrganizationContext {
  id: string;
  name: string;
  role: OrganizationRole;
  /** Suspended by a System Administrator (RF-14): its workspaces are closed and only org:read is left. */
  suspended: boolean;
  actions: OrganizationAction[];
}

export interface MyProjectContext {
  id: string;
  name: string;
  organizationId: string | null;
  role: ProjectAccessRole;
  actions: ProjectAction[];
}

/** GET /api/me/context: who the caller is in every organization and project, in one answer. */
export interface MyContextDto {
  user: { id: string; role: UserRole };
  organizations: MyOrganizationContext[];
  projects: MyProjectContext[];
}

const ACTION_ORDER: ProjectAction[] = ["metadata", "read", "propose", "write", "admin", "owner"];
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

/**
 * The organizations the user is an active member of and the projects they have access to, with the actions each one
 * allows, so a client can show or hide controls without asking every page. It only reports what OrganizationAccessPolicy
 * and ProjectAccessPolicy decide; every request is still checked on its own route.
 *
 * Invited and suspended memberships are not active (IOrganizationRepository), so a person suspended in an organization or
 * removed from it sees neither the organization nor its projects, project roles included. Projects listed: those the
 * user may read (ProjectAccessPolicy.readableProjects) and, for an Organization Owner or Admin, every project of that
 * organization, at metadata level unless they have a role in it (BR-ACC-12). Public projects of other people are not listed: they are opened by link.
 */
export class GetMyContextUseCase {
  constructor(
    private readonly users: Pick<IUserRepository, "findById">,
    private readonly organizations: Pick<IOrganizationRepository, "listMembershipsOfUser" | "findByIds">,
    private readonly projects: Pick<IProjectRepository, "findByOrganizationId">,
    private readonly organizationAccess: Pick<OrganizationAccessPolicy, "actionsOf">,
    private readonly projectAccess: Pick<ProjectAccessPolicy, "readableProjects" | "evaluate">,
  ) {}

  async execute(input: { userId: string }): Promise<MyContextDto> {
    const user = await this.users.findById(input.userId);
    if (!user) throw new NotFoundError("User not found.");
    const caller = { userId: user.id, role: user.role };

    const memberships = await this.organizations.listMembershipsOfUser(user.id);
    const organizationsById = new Map((await this.organizations.findByIds(memberships.map(m => m.organizationId))).map(o => [o.id, o]));
    const organizations: MyOrganizationContext[] = [];
    for (const membership of memberships) {
      const organization = organizationsById.get(membership.organizationId);
      if (!organization) continue;
      organizations.push({
        id: organization.id,
        name: organization.name,
        role: membership.role,
        suspended: isSuspended(organization),
        actions: await this.organizationAccess.actionsOf(organization.id, user.id),
      });
    }

    const found = new Map<string, { project: IProject; access: ProjectAccess }>();
    for (const entry of await this.projectAccess.readableProjects(caller)) found.set(entry.project.id, entry);
    const governed = organizations.filter(o => (o.role === OrganizationRole.OWNER || o.role === OrganizationRole.ADMIN) && !o.suspended);
    for (const organization of governed) {
      for (const project of await this.projects.findByOrganizationId(organization.id)) {
        if (found.has(project.id)) continue;
        const access = await this.projectAccess.evaluate(project, caller);
        if (access.actions.size > 0) found.set(project.id, { project, access });
      }
    }

    const projects = [...found.values()]
      .filter(({ access }) => access.role !== null)
      .map(({ project, access }): MyProjectContext => ({
        id: project.id,
        name: project.name,
        organizationId: project.organizationId ?? null,
        role: access.role!,
        actions: ACTION_ORDER.filter(a => access.actions.has(a)),
      }));

    return {
      user: { id: user.id, role: user.role },
      organizations: organizations.sort(byName),
      projects: projects.sort(byName),
    };
  }
}
