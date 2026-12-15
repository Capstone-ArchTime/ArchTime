import mongoose from "mongoose";
import type { IOrgUnit, IOrgUnitMembership, OrgUnitRole, OrgUnitType } from "../../domain/entities/OrgUnit.js";
import type { IOrgUnitRepository } from "../../domain/interfaces/IOrgUnitRepository.js";
import { ConflictError } from "../../shared/errors/AppError.js";
import { OrgUnitMembershipModel, OrgUnitModel } from "../database/models/OrgUnitModels.js";

const DUPLICATE_KEY = 11000;
const LIVE_UNIT = { deletedAt: null };
const LIVE_MEMBERSHIP = { removedAt: null };
const valid = (id: string) => mongoose.isValidObjectId(id);

const unitOf = (d: any): IOrgUnit => ({
  id: String(d._id), organizationId: d.organizationId, type: d.type, name: d.name, parentId: d.parentId ?? null,
  description: d.description ?? "", createdBy: d.createdBy, createdAt: d.createdAt, deletedAt: d.deletedAt ?? null,
});
const membershipOf = (d: any): IOrgUnitMembership => ({
  id: String(d._id), organizationId: d.organizationId, orgUnitId: d.orgUnitId, userId: d.userId, isPrimary: !!d.isPrimary,
  roleInUnit: d.roleInUnit === "lead" ? "lead" : "member", addedBy: d.addedBy, createdAt: d.createdAt,
});
const duplicate = (error: unknown, message: string): never => {
  if ((error as { code?: number }).code === DUPLICATE_KEY) throw new ConflictError(message, "CONFLICT");
  throw error;
};
const NAME_TAKEN = "A unit with this name already exists here.";

export class MongoOrgUnitRepository implements IOrgUnitRepository {
  async listUnits(organizationId: string): Promise<IOrgUnit[]> {
    return (await OrgUnitModel.find({ organizationId, ...LIVE_UNIT }).lean()).map(unitOf);
  }

  async findUnit(organizationId: string, unitId: string): Promise<IOrgUnit | null> {
    if (!valid(unitId)) return null;
    const d = await OrgUnitModel.findOne({ _id: unitId, organizationId, ...LIVE_UNIT }).lean();
    return d ? unitOf(d) : null;
  }

  async createUnit(input: { organizationId: string; type: OrgUnitType; name: string; parentId: string | null; description: string; createdBy: string }): Promise<IOrgUnit> {
    try {
      return unitOf((await OrgUnitModel.create({ ...input, nameKey: input.name.toLowerCase() })).toObject());
    } catch (error) {
      return duplicate(error, NAME_TAKEN);
    }
  }

  async updateUnit(unitId: string, patch: { name?: string; description?: string; parentId?: string | null }): Promise<IOrgUnit | null> {
    if (!valid(unitId)) return null;
    const set: Record<string, unknown> = { ...patch };
    if (patch.name !== undefined) set.nameKey = patch.name.toLowerCase();
    try {
      const d = await OrgUnitModel.findOneAndUpdate({ _id: unitId, ...LIVE_UNIT }, { $set: set }, { new: true }).lean();
      return d ? unitOf(d) : null;
    } catch (error) {
      return duplicate(error, NAME_TAKEN);
    }
  }

  async deleteUnit(unitId: string, deletedBy: string): Promise<void> {
    if (!valid(unitId)) return;
    await OrgUnitModel.updateOne({ _id: unitId, ...LIVE_UNIT }, { $set: { deletedAt: new Date(), deletedBy } });
  }

  async reparent(organizationId: string, from: string, to: string | null): Promise<number> {
    try {
      return (await OrgUnitModel.updateMany({ organizationId, parentId: from, ...LIVE_UNIT }, { $set: { parentId: to } })).modifiedCount;
    } catch (error) {
      return duplicate(error, "A unit moving up has the same name as a unit already there; rename one of them first.");
    }
  }

  async listMemberships(organizationId: string): Promise<IOrgUnitMembership[]> {
    return (await OrgUnitMembershipModel.find({ organizationId, ...LIVE_MEMBERSHIP }).sort({ createdAt: 1 }).lean()).map(membershipOf);
  }

  async findMembership(organizationId: string, membershipId: string): Promise<IOrgUnitMembership | null> {
    if (!valid(membershipId)) return null;
    const d = await OrgUnitMembershipModel.findOne({ _id: membershipId, organizationId, ...LIVE_MEMBERSHIP }).lean();
    return d ? membershipOf(d) : null;
  }

  async addMembership(input: { organizationId: string; orgUnitId: string; userId: string; isPrimary: boolean; roleInUnit: OrgUnitRole; addedBy: string }): Promise<IOrgUnitMembership> {
    try {
      return membershipOf((await OrgUnitMembershipModel.create(input)).toObject());
    } catch (error) {
      return duplicate(error, "The person is in this unit already.");
    }
  }

  async updateMembership(membershipId: string, patch: { isPrimary?: boolean; roleInUnit?: OrgUnitRole }): Promise<IOrgUnitMembership | null> {
    if (!valid(membershipId)) return null;
    const d = await OrgUnitMembershipModel.findOneAndUpdate({ _id: membershipId, ...LIVE_MEMBERSHIP }, { $set: patch }, { new: true }).lean();
    return d ? membershipOf(d) : null;
  }

  async removeMembership(membershipId: string): Promise<void> {
    if (!valid(membershipId)) return;
    await OrgUnitMembershipModel.updateOne({ _id: membershipId, ...LIVE_MEMBERSHIP }, { $set: { removedAt: new Date(), isPrimary: false } });
  }

  async removeMembershipsOfUnit(unitId: string): Promise<number> {
    return (await OrgUnitMembershipModel.updateMany({ orgUnitId: unitId, ...LIVE_MEMBERSHIP }, { $set: { removedAt: new Date(), isPrimary: false } })).modifiedCount;
  }

  async removeMembershipsOfUser(organizationId: string, userId: string): Promise<number> {
    return (await OrgUnitMembershipModel.updateMany({ organizationId, userId, ...LIVE_MEMBERSHIP }, { $set: { removedAt: new Date(), isPrimary: false } })).modifiedCount;
  }

  async clearPrimary(organizationId: string, userId: string, exceptMembershipId: string): Promise<void> {
    await OrgUnitMembershipModel.updateMany({ organizationId, userId, _id: { $ne: exceptMembershipId }, ...LIVE_MEMBERSHIP }, { $set: { isPrimary: false } });
  }
}
