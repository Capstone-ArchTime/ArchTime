import type { IOrgUnit, IOrgUnitMembership, OrgUnitRole, OrgUnitType } from "../entities/OrgUnit.js";

/** Units and memberships that are deleted or removed are kept with a date (soft delete) and never returned here. */
export interface IOrgUnitRepository {
  listUnits(organizationId: string): Promise<IOrgUnit[]>;
  findUnit(organizationId: string, unitId: string): Promise<IOrgUnit | null>;
  /** Throws a ConflictError when a unit of the same name exists under the same parent (BR-OU-01). */
  createUnit(input: { organizationId: string; type: OrgUnitType; name: string; parentId: string | null; description: string; createdBy: string }): Promise<IOrgUnit>;
  /** Same conflict rule as createUnit. */
  updateUnit(unitId: string, patch: { name?: string; description?: string; parentId?: string | null }): Promise<IOrgUnit | null>;
  deleteUnit(unitId: string, deletedBy: string): Promise<void>;
  /** Moves every unit under `from` to `to` (BR-OU-02). */
  reparent(organizationId: string, from: string, to: string | null): Promise<number>;

  listMemberships(organizationId: string): Promise<IOrgUnitMembership[]>;
  findMembership(organizationId: string, membershipId: string): Promise<IOrgUnitMembership | null>;
  /** Throws a ConflictError when the person is in the unit already. */
  addMembership(input: { organizationId: string; orgUnitId: string; userId: string; isPrimary: boolean; roleInUnit: OrgUnitRole; addedBy: string }): Promise<IOrgUnitMembership>;
  updateMembership(membershipId: string, patch: { isPrimary?: boolean; roleInUnit?: OrgUnitRole }): Promise<IOrgUnitMembership | null>;
  removeMembership(membershipId: string): Promise<void>;
  removeMembershipsOfUnit(unitId: string): Promise<number>;
  /** BR-ORG-07: everything a person leaving the organization belonged to. */
  removeMembershipsOfUser(organizationId: string, userId: string): Promise<number>;
  /** Clears the primary flag of the person's other memberships in the organization. */
  clearPrimary(organizationId: string, userId: string, exceptMembershipId: string): Promise<void>;
}
