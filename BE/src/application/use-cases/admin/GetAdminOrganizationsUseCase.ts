import { OrganizationRole, isSuspended, type IOrganization } from "../../../domain/entities/Organization.js";
import type { IProject, ProjectStatus, RepoVisibility } from "../../../domain/entities/Project.js";
import type { IOrganizationRepository } from "../../../domain/interfaces/IOrganizationRepository.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";
import type { OrganizationUseCases } from "../organizations/OrganizationUseCases.js";
import type { IUserRepository } from "../../../domain/interfaces/IUserRepository.js";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/errors/AppError.js";
import { buildPaginationMeta, type PaginationMeta } from "../../../shared/utils/apiResponse.js";

/**
 * Organizations as a System Administrator sees them: who runs each one and how big it is. Metadata only. A project
 * appears with what an operator may see of any organization project (ProjectAccessPolicy "metadata": name, status,
 * mining progress), never its repository address, description, token, code, evidence, maps or decisions.
 */

export interface AdminPerson { userId: string; name: string | null; email: string | null }

export interface AdminOrganizationSummary {
  id: string;
  name: string;
  description: string | null;
  createdAt: Date;
  createdBy: AdminPerson;
  owners: AdminPerson[];
  /** Asked to own it and not answered yet (BR-ACC-14); expired = the link no longer works, invite again. */
  invitedOwners: (AdminPerson & { expiresAt: Date; expired: boolean })[];
  memberCount: number;
  projectCount: number;
  /** RF-14: active, or suspended by a System Administrator (with when, by whom and why). */
  status: "active" | "suspended";
  suspension: { at: Date; by: AdminPerson; reason: string } | null;
}

export interface AdminOrganizationProject {
  id: string;
  name: string;
  status: ProjectStatus;
  visibility: RepoVisibility;
  totalCommits: number | null;
  createdAt: Date;
}

export interface AdminOrganizationDetail extends AdminOrganizationSummary {
  members: (AdminPerson & { role: OrganizationRole; joinedAt: Date })[];
  projects: AdminOrganizationProject[];
}

const MAX_LIMIT = 50;

/** The fields of a project an operator may see; everything else is left out on purpose, not by accident. */
export function projectMetadata(p: IProject): AdminOrganizationProject {
  return { id: p.id, name: p.name, status: p.status, visibility: p.visibility, totalCommits: p.history?.totalCommits ?? null, createdAt: p.createdAt };
}

export class GetAdminOrganizationsUseCase {
  constructor(
    private readonly organizations: Pick<IOrganizationRepository, "findPaginated" | "findById" | "listMembers" | "listInvited">,
    private readonly projects: Pick<IProjectRepository, "findByOrganizationId">,
    private readonly users: Pick<IUserRepository, "findById">,
    private readonly invitationTtlMs: number = 7 * 86_400_000,
  ) {}

  private async person(userId: string, cache: Map<string, Promise<AdminPerson>>): Promise<AdminPerson> {
    let found = cache.get(userId);
    if (!found) {
      found = this.users.findById(userId).then(u => ({ userId, name: u?.name ?? null, email: u?.email ?? null }), () => ({ userId, name: null, email: null }));
      cache.set(userId, found);
    }
    return found;
  }

  private async describe(org: IOrganization, cache: Map<string, Promise<AdminPerson>>) {
    const [members, invited, projects] = await Promise.all([this.organizations.listMembers(org.id), this.organizations.listInvited(org.id), this.projects.findByOrganizationId(org.id)]);
    const [createdBy, owners, invitedOwners] = await Promise.all([
      this.person(org.createdBy, cache),
      Promise.all(members.filter(m => m.role === OrganizationRole.OWNER).map(m => this.person(m.userId, cache))),
      Promise.all(invited.filter(m => m.role === OrganizationRole.OWNER).map(async m => {
        const expiresAt = new Date(new Date(m.createdAt).getTime() + this.invitationTtlMs);
        return { ...(await this.person(m.userId, cache)), expiresAt, expired: expiresAt.getTime() <= Date.now() };
      })),
    ]);
    const summary: AdminOrganizationSummary = {
      id: org.id, name: org.name, description: org.description ?? null, createdAt: org.createdAt, createdBy, owners, invitedOwners,
      memberCount: members.length, projectCount: projects.length,
      status: isSuspended(org) ? "suspended" : "active",
      suspension: org.suspension ? { at: org.suspension.at, by: await this.person(org.suspension.by, cache), reason: org.suspension.reason } : null,
    };
    return { summary, members, projects };
  }

  async list(input: { page?: unknown; limit?: unknown; search?: unknown }): Promise<{ organizations: AdminOrganizationSummary[]; meta: PaginationMeta }> {
    const page = Math.max(1, Math.floor(Number(input.page)) || 1);
    const limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(Number(input.limit)) || 10));
    const search = typeof input.search === "string" ? input.search.slice(0, 100) : undefined;
    const { items, total } = await this.organizations.findPaginated({ page, limit, search });
    const cache = new Map<string, Promise<AdminPerson>>();
    const organizations = await Promise.all(items.map(async org => (await this.describe(org, cache)).summary));
    return { organizations, meta: buildPaginationMeta(total, page, limit) };
  }

  async get(organizationId: string): Promise<AdminOrganizationDetail> {
    const org = await this.organizations.findById(organizationId);
    if (!org) throw new NotFoundError("Organization not found.");
    const cache = new Map<string, Promise<AdminPerson>>();
    const { summary, members, projects } = await this.describe(org, cache);
    return {
      ...summary,
      members: await Promise.all(members.map(async m => ({ ...(await this.person(m.userId, cache)), role: m.role, joinedAt: m.createdAt }))),
      projects: projects.map(projectMetadata),
    };
  }
}

export const SUSPENSION_REASON_MIN = 5;
export const SUSPENSION_REASON_MAX = 500;

export type OrganizationAudit = (entry: { action: "ORGANIZATION_CREATE" | "ORGANIZATION_OWNER_INVITE" | "ORGANIZATION_SUSPEND" | "ORGANIZATION_REACTIVATE"; userId: string; targetId: string; details: Record<string, unknown>; ipAddress?: string }) => Promise<void>;

/**
 * BR-ACC-14: only a System Administrator opens an organization, naming by e-mail the person who will own it; nobody
 * opens one for themselves. Both steps are audited, and answer with the same metadata view as the rest of this page.
 */
export class OpenOrganizationUseCase {
  constructor(
    private readonly organizations: Pick<OrganizationUseCases, "createForOwner" | "inviteFirstOwner">,
    private readonly view: Pick<GetAdminOrganizationsUseCase, "get">,
    private readonly audit: OrganizationAudit,
  ) {}

  async open(input: { adminId: string; name: unknown; description?: unknown; ownerEmail: unknown; ipAddress?: string }): Promise<AdminOrganizationDetail> {
    const { organization, ownerUserId } = await this.organizations.createForOwner(input);
    await this.audit({ action: "ORGANIZATION_CREATE", userId: input.adminId, targetId: organization.id, details: { name: organization.name, ownerUserId }, ipAddress: input.ipAddress });
    return this.view.get(organization.id);
  }

  async inviteOwner(input: { organizationId: string; adminId: string; email: unknown; ipAddress?: string }): Promise<AdminOrganizationDetail> {
    const { ownerUserId } = await this.organizations.inviteFirstOwner(input);
    const detail = await this.view.get(input.organizationId);
    await this.audit({ action: "ORGANIZATION_OWNER_INVITE", userId: input.adminId, targetId: detail.id, details: { name: detail.name, ownerUserId }, ipAddress: input.ipAddress });
    return detail;
  }
}

/**
 * Temporary suspension of an organization by a System Administrator (RF-14, UC-25). While suspended its workspaces are
 * closed to everyone (ProjectAccessPolicy) and its owners cannot change it (OrganizationUseCases.requireOwner); nothing
 * is deleted, and reactivating restores access as it was. The administrator still sees metadata only.
 */
export class SuspendOrganizationUseCase {
  constructor(
    private readonly organizations: Pick<IOrganizationRepository, "findById" | "setSuspension">,
    private readonly view: Pick<GetAdminOrganizationsUseCase, "get">,
    private readonly audit: OrganizationAudit,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async suspend(input: { organizationId: string; adminId: string; reason: unknown; ipAddress?: string }): Promise<AdminOrganizationDetail> {
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (reason.length < SUSPENSION_REASON_MIN || reason.length > SUSPENSION_REASON_MAX) {
      throw new ValidationError(`Give the reason for the suspension (${SUSPENSION_REASON_MIN}–${SUSPENSION_REASON_MAX} characters): it is recorded in the audit log and shown to administrators.`, { reason: "required" });
    }
    const org = await this.organizations.findById(input.organizationId);
    if (!org) throw new NotFoundError("Organization not found.");
    if (isSuspended(org)) throw new ConflictError("The organization is already suspended.");
    const updated = await this.organizations.setSuspension(org.id, { at: this.now(), by: input.adminId, reason });
    if (!updated) throw new ConflictError("The organization is already suspended.");
    await this.audit({ action: "ORGANIZATION_SUSPEND", userId: input.adminId, targetId: org.id, details: { name: org.name, reason }, ipAddress: input.ipAddress });
    return this.view.get(org.id);
  }

  async reactivate(input: { organizationId: string; adminId: string; ipAddress?: string }): Promise<AdminOrganizationDetail> {
    const org = await this.organizations.findById(input.organizationId);
    if (!org) throw new NotFoundError("Organization not found.");
    if (!isSuspended(org)) throw new ConflictError("The organization is not suspended.");
    const updated = await this.organizations.setSuspension(org.id, null);
    if (!updated) throw new ConflictError("The organization is not suspended.");
    await this.audit({ action: "ORGANIZATION_REACTIVATE", userId: input.adminId, targetId: org.id, details: { name: org.name, suspendedSince: org.suspension?.at ?? null }, ipAddress: input.ipAddress });
    return this.view.get(org.id);
  }
}
