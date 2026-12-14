import { OrgUnitType, type IOrgUnit, type IOrgUnitMembership, type OrgUnitRole } from "../../../domain/entities/OrgUnit.js";
import type { IOrgUnitRepository } from "../../../domain/interfaces/IOrgUnitRepository.js";
import type { IOrganizationMember } from "../../../domain/entities/Organization.js";
import type { OrganizationAction } from "../../services/OrganizationAccessPolicy.js";
import { BadRequestError, ConflictError, NotFoundError, ValidationError } from "../../../shared/errors/AppError.js";

/**
 * Departments and teams (A4; design 03 §OrgUnit BR-OU-01..05, 16 §3.1–3.2). Owners and admins manage them (org:units);
 * every member sees them (org:read). A unit groups people only: it gives no access to any project (Q-13), so nothing
 * here touches project memberships. Team grants (ProjectTeam, BR-OU-03 second half) are FUTURE WORK.
 */
export const UNIT_NAME_MAX = 80;
export const UNIT_DESCRIPTION_MAX = 500;
const MAX_DEPTH = 20;

export interface OrgUnitStructure {
  units: IOrgUnit[];
  memberships: (IOrgUnitMembership & { name: string })[];
}

export class OrgUnitUseCases {
  constructor(
    private readonly units: IOrgUnitRepository,
    /** OrganizationUseCases.requireAction: 404 for non-members, 403 without the action or while the organization is suspended. */
    private readonly requireAction: (organizationId: string, userId: string, action: OrganizationAction) => Promise<IOrganizationMember>,
    /** An active member of the organization (invited and suspended members are not), or null. */
    private readonly activeMember: (organizationId: string, userId: string) => Promise<IOrganizationMember | null>,
    private readonly nameOf: (userId: string) => Promise<string | null>,
  ) {}

  async list(organizationId: string, userId: string): Promise<OrgUnitStructure> {
    await this.requireAction(organizationId, userId, "org:read");
    const [units, memberships] = await Promise.all([this.units.listUnits(organizationId), this.units.listMemberships(organizationId)]);
    const names = new Map<string, string>();
    for (const id of new Set(memberships.map(m => m.userId))) names.set(id, (await this.nameOf(id)) ?? "(former member)");
    return {
      units: [...units].sort((a, b) => a.name.localeCompare(b.name)),
      memberships: memberships.map(m => ({ ...m, name: names.get(m.userId) ?? "(former member)" })),
    };
  }

  async create(input: { organizationId: string; userId: string; type: unknown; name: unknown; parentId?: unknown; description?: unknown }): Promise<IOrgUnit> {
    await this.requireAction(input.organizationId, input.userId, "org:units");
    const type = unitType(input.type);
    const name = unitName(input.name);
    const parentId = await this.validParent(input.organizationId, type, input.parentId ?? null, null);
    return this.units.createUnit({ organizationId: input.organizationId, type, name, parentId, description: description(input.description), createdBy: input.userId });
  }

  /** Rename, describe, or move (BR-OU-05: moving a team only changes its parent; no access changes). */
  async update(input: { organizationId: string; userId: string; unitId: string; name?: unknown; description?: unknown; parentId?: unknown }): Promise<IOrgUnit> {
    await this.requireAction(input.organizationId, input.userId, "org:units");
    const unit = await this.requireUnit(input.organizationId, input.unitId);
    const patch: { name?: string; description?: string; parentId?: string | null } = {};
    if (input.name !== undefined) patch.name = unitName(input.name);
    if (input.description !== undefined) patch.description = description(input.description);
    if (input.parentId !== undefined) patch.parentId = await this.validParent(input.organizationId, unit.type, input.parentId, unit.id);
    const updated = await this.units.updateUnit(unit.id, patch);
    if (!updated) throw new NotFoundError("Unit not found.");
    return updated;
  }

  /**
   * BR-OU-02: dissolving a department moves its units up to its parent and ends its memberships. BR-OU-03: deleting a
   * team ends its memberships (no team grants exist to revoke in the capstone). History is kept (soft delete).
   */
  async remove(input: { organizationId: string; userId: string; unitId: string }): Promise<{ movedUnits: number; removedMemberships: number }> {
    await this.requireAction(input.organizationId, input.userId, "org:units");
    const unit = await this.requireUnit(input.organizationId, input.unitId);
    const movedUnits = await this.units.reparent(input.organizationId, unit.id, unit.parentId);
    const affected = (await this.units.listMemberships(input.organizationId)).filter(m => m.orgUnitId === unit.id);
    const removedMemberships = await this.units.removeMembershipsOfUnit(unit.id);
    await this.units.deleteUnit(unit.id, input.userId);
    for (const m of affected) if (m.isPrimary) await this.promotePrimary(input.organizationId, m.userId);
    return { movedUnits, removedMemberships };
  }

  async addMember(input: { organizationId: string; userId: string; unitId: string; memberUserId: unknown; isPrimary?: unknown; roleInUnit?: unknown }): Promise<IOrgUnitMembership> {
    await this.requireAction(input.organizationId, input.userId, "org:units");
    const unit = await this.requireUnit(input.organizationId, input.unitId);
    if (typeof input.memberUserId !== "string" || !input.memberUserId) throw new ValidationError("Choose a member.", { memberUserId: "Choose a member." });
    if (!(await this.activeMember(input.organizationId, input.memberUserId))) {
      throw new BadRequestError("Only active members of the organization can join its units.", "VALIDATION_ERROR");
    }
    return this.join(unit, input.memberUserId, input.userId, input.isPrimary === true, roleInUnit(input.roleInUnit));
  }

  /** Mark a department membership as the person's primary one, or change their (display-only) role in the unit. */
  async updateMember(input: { organizationId: string; userId: string; membershipId: string; isPrimary?: unknown; roleInUnit?: unknown }): Promise<IOrgUnitMembership> {
    await this.requireAction(input.organizationId, input.userId, "org:units");
    const membership = await this.requireMembership(input.organizationId, input.membershipId);
    const unit = await this.requireUnit(input.organizationId, membership.orgUnitId);
    const patch: { isPrimary?: boolean; roleInUnit?: OrgUnitRole } = {};
    if (input.roleInUnit !== undefined) patch.roleInUnit = roleInUnit(input.roleInUnit);
    if (input.isPrimary === true) {
      if (unit.type !== OrgUnitType.DEPARTMENT) throw new BadRequestError("Only a department can be someone's primary unit.", "VALIDATION_ERROR");
      await this.units.clearPrimary(input.organizationId, membership.userId, membership.id);
      patch.isPrimary = true;
    }
    const updated = await this.units.updateMembership(membership.id, patch);
    if (!updated) throw new NotFoundError("Membership not found.");
    return updated;
  }

  async removeMember(input: { organizationId: string; userId: string; membershipId: string }): Promise<void> {
    await this.requireAction(input.organizationId, input.userId, "org:units");
    const membership = await this.requireMembership(input.organizationId, input.membershipId);
    await this.units.removeMembership(membership.id);
    if (membership.isPrimary) await this.promotePrimary(input.organizationId, membership.userId);
  }

  /** BR-OU-04: moving a person to another unit ends the old membership and starts the new one in one request. */
  async transfer(input: { organizationId: string; userId: string; membershipId: string; toUnitId: string }): Promise<IOrgUnitMembership> {
    await this.requireAction(input.organizationId, input.userId, "org:units");
    const membership = await this.requireMembership(input.organizationId, input.membershipId);
    const target = await this.requireUnit(input.organizationId, input.toUnitId);
    if (target.id === membership.orgUnitId) throw new ConflictError("The person is in this unit already.", "CONFLICT");
    const already = (await this.units.listMemberships(input.organizationId)).some(m => m.orgUnitId === target.id && m.userId === membership.userId);
    if (already) throw new ConflictError("The person is in this unit already.", "CONFLICT");
    await this.units.removeMembership(membership.id);
    const joined = await this.join(target, membership.userId, input.userId, membership.isPrimary, membership.roleInUnit);
    if (membership.isPrimary && !joined.isPrimary) await this.promotePrimary(input.organizationId, membership.userId);
    return joined;
  }

  /** BR-ORG-07: a person leaving the organization leaves all its units. Called by OrganizationUseCases.removeMember. */
  async memberLeft(organizationId: string, userId: string): Promise<number> {
    return this.units.removeMembershipsOfUser(organizationId, userId);
  }

  /** The first department of a person is their primary one; asking for primary moves it from the old one. */
  private async join(unit: IOrgUnit, userId: string, addedBy: string, wantsPrimary: boolean, role: OrgUnitRole): Promise<IOrgUnitMembership> {
    let isPrimary = false;
    if (unit.type === OrgUnitType.DEPARTMENT) {
      const units = new Map((await this.units.listUnits(unit.organizationId)).map(u => [u.id, u]));
      const hasPrimary = (await this.units.listMemberships(unit.organizationId))
        .some(m => m.userId === userId && m.isPrimary && units.get(m.orgUnitId)?.type === OrgUnitType.DEPARTMENT);
      isPrimary = wantsPrimary || !hasPrimary;
    }
    const created = await this.units.addMembership({ organizationId: unit.organizationId, orgUnitId: unit.id, userId, isPrimary, roleInUnit: role, addedBy });
    if (isPrimary) await this.units.clearPrimary(unit.organizationId, userId, created.id);
    return created;
  }

  /** When a primary department membership ends, the person's oldest other department becomes primary. */
  private async promotePrimary(organizationId: string, userId: string): Promise<void> {
    const units = new Map((await this.units.listUnits(organizationId)).map(u => [u.id, u]));
    const departments = (await this.units.listMemberships(organizationId))
      .filter(m => m.userId === userId && units.get(m.orgUnitId)?.type === OrgUnitType.DEPARTMENT)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    if (!departments.length || departments.some(m => m.isPrimary)) return;
    await this.units.updateMembership(departments[0].id, { isPrimary: true });
  }

  /** A department sits under a department or the root; a team under a department or the root; never under itself. */
  private async validParent(organizationId: string, type: OrgUnitType, raw: unknown, unitId: string | null): Promise<string | null> {
    if (raw === null || raw === "") return null;
    if (typeof raw !== "string") throw new ValidationError("The parent is not a unit.", { parentId: "The parent is not a unit." });
    const parent = await this.units.findUnit(organizationId, raw);
    if (!parent) throw new NotFoundError("Parent unit not found.");
    if (parent.type !== OrgUnitType.DEPARTMENT) {
      throw new BadRequestError(`A ${type} can only be placed in a department.`, "VALIDATION_ERROR");
    }
    if (unitId) {
      const all = new Map((await this.units.listUnits(organizationId)).map(u => [u.id, u]));
      let at: IOrgUnit | undefined = parent;
      for (let depth = 0; at && depth < MAX_DEPTH; depth++) {
        if (at.id === unitId) throw new BadRequestError("A unit cannot be placed inside itself.", "VALIDATION_ERROR");
        at = at.parentId ? all.get(at.parentId) : undefined;
      }
    }
    return parent.id;
  }

  private async requireUnit(organizationId: string, unitId: string): Promise<IOrgUnit> {
    const unit = await this.units.findUnit(organizationId, unitId);
    if (!unit) throw new NotFoundError("Unit not found.");
    return unit;
  }

  private async requireMembership(organizationId: string, membershipId: string): Promise<IOrgUnitMembership> {
    const membership = await this.units.findMembership(organizationId, membershipId);
    if (!membership) throw new NotFoundError("Membership not found.");
    return membership;
  }
}

function unitType(raw: unknown): OrgUnitType {
  if (raw === OrgUnitType.DEPARTMENT || raw === OrgUnitType.TEAM) return raw;
  throw new ValidationError("A unit is a department or a team.", { type: "A unit is a department or a team." });
}

function unitName(raw: unknown): string {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name || name.length > UNIT_NAME_MAX) {
    throw new ValidationError(`A unit name has 1 to ${UNIT_NAME_MAX} characters.`, { name: `A unit name has 1 to ${UNIT_NAME_MAX} characters.` });
  }
  return name;
}

function description(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().slice(0, UNIT_DESCRIPTION_MAX) : "";
}

function roleInUnit(raw: unknown): OrgUnitRole {
  return raw === "lead" ? "lead" : "member";
}
