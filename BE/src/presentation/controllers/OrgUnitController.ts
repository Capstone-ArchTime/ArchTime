import type { Request, Response, NextFunction } from "express";
import type { OrgUnitUseCases } from "../../application/use-cases/organizations/OrgUnitUseCases.js";
import { AuditAction } from "../../domain/entities/AuditLog.js";
import { AuditService } from "../../infrastructure/services/AuditService.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";

/** A4: departments and teams of an organization. Access is checked in OrgUnitUseCases (org:read to see, org:units to change). */
export class OrgUnitController {
  constructor(private readonly units: OrgUnitUseCases) {}

  private audit(req: Request, action: AuditAction, details: Record<string, unknown>) {
    return AuditService.log({
      action, userId: req.user!.userId, targetType: "organization", targetId: req.params.orgId, details,
      ipAddress: req.ip, userAgent: req.get("user-agent"),
    });
  }

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      sendSuccess(res, await this.units.list(req.params.orgId, req.user!.userId));
    } catch (err) { next(err); }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { type, name, parentId, description } = req.body ?? {};
      const unit = await this.units.create({ organizationId: req.params.orgId, userId: req.user!.userId, type, name, parentId, description });
      await this.audit(req, AuditAction.ORG_UNIT_CREATE, { unitId: unit.id, type: unit.type, name: unit.name });
      sendSuccess(res, { unit }, { message: "Unit created.", statusCode: 201 });
    } catch (err) { next(err); }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, parentId, description } = req.body ?? {};
      const unit = await this.units.update({ organizationId: req.params.orgId, userId: req.user!.userId, unitId: req.params.unitId, name, parentId, description });
      await this.audit(req, AuditAction.ORG_UNIT_UPDATE, { unitId: unit.id, name: unit.name, parentId: unit.parentId });
      sendSuccess(res, { unit }, { message: "Unit updated." });
    } catch (err) { next(err); }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.units.remove({ organizationId: req.params.orgId, userId: req.user!.userId, unitId: req.params.unitId });
      await this.audit(req, AuditAction.ORG_UNIT_DELETE, { unitId: req.params.unitId, ...result });
      sendSuccess(res, result, { message: "Unit removed." });
    } catch (err) { next(err); }
  };

  addMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { userId: memberUserId, isPrimary, roleInUnit } = req.body ?? {};
      const membership = await this.units.addMember({ organizationId: req.params.orgId, userId: req.user!.userId, unitId: req.params.unitId, memberUserId, isPrimary, roleInUnit });
      await this.audit(req, AuditAction.ORG_UNIT_MEMBER_ADD, { unitId: membership.orgUnitId, memberUserId: membership.userId });
      sendSuccess(res, { membership }, { message: "Added to the unit.", statusCode: 201 });
    } catch (err) { next(err); }
  };

  updateMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { isPrimary, roleInUnit } = req.body ?? {};
      const membership = await this.units.updateMember({ organizationId: req.params.orgId, userId: req.user!.userId, membershipId: req.params.membershipId, isPrimary, roleInUnit });
      await this.audit(req, AuditAction.ORG_UNIT_MEMBER_UPDATE, { membershipId: membership.id, isPrimary: membership.isPrimary, roleInUnit: membership.roleInUnit });
      sendSuccess(res, { membership }, { message: "Membership updated." });
    } catch (err) { next(err); }
  };

  removeMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.units.removeMember({ organizationId: req.params.orgId, userId: req.user!.userId, membershipId: req.params.membershipId });
      await this.audit(req, AuditAction.ORG_UNIT_MEMBER_REMOVE, { membershipId: req.params.membershipId });
      sendSuccess(res, null, { message: "Removed from the unit." });
    } catch (err) { next(err); }
  };

  transfer = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const membership = await this.units.transfer({ organizationId: req.params.orgId, userId: req.user!.userId, membershipId: req.params.membershipId, toUnitId: String(req.body?.toUnitId ?? "") });
      await this.audit(req, AuditAction.ORG_UNIT_MEMBER_TRANSFER, { from: req.params.membershipId, to: membership.id, unitId: membership.orgUnitId });
      sendSuccess(res, { membership }, { message: "Moved to the unit." });
    } catch (err) { next(err); }
  };
}
