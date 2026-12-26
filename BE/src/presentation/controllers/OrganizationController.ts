import type { Request, Response, NextFunction } from "express";
import type { OrganizationUseCases } from "../../application/use-cases/organizations/OrganizationUseCases.js";
import type { OrganizationCredentialUseCases } from "../../application/use-cases/organizations/OrganizationCredentialUseCases.js";
import { OrganizationAiModelUseCases } from "../../application/use-cases/organizations/OrganizationAiModelUseCases.js";
import { AuditAction } from "../../domain/entities/AuditLog.js";
import { AuditService } from "../../infrastructure/services/AuditService.js";
import { MongoAiModelCatalog } from "../../infrastructure/repositories/MongoAiModelCatalog.js";
import { MongoOrganizationAiPolicyRepository } from "../../infrastructure/repositories/MongoOrganizationAiPolicyRepository.js";
import { LlmRunService } from "../../infrastructure/services/LlmRunService.js";
import { BadRequestError } from "../../shared/errors/AppError.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";

export class OrganizationController {
  constructor(
    private readonly organizations: OrganizationUseCases,
    private readonly credentials: OrganizationCredentialUseCases,
    /** UC-34: onboarding progress of every workspace of an organization. */
    private readonly onboardingProgress?: (organizationId: string) => Promise<unknown>,
  ) {}

  /** UC-34: how far every learner has got on every path in the organization's workspaces (owners and admins, org:reports). */
  onboarding = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.organizations.requireAction(req.params.orgId, req.user!.userId, "org:reports");
      if (!this.onboardingProgress) throw new BadRequestError("Onboarding progress is not available.");
      sendSuccess(res, await this.onboardingProgress(req.params.orgId));
    } catch (error) {
      next(error);
    }
  };

  private aiModelsCache?: OrganizationAiModelUseCases;
  private get aiModelUseCases() { return (this.aiModelsCache ??= new OrganizationAiModelUseCases(this.organizations, new MongoAiModelCatalog(), new MongoOrganizationAiPolicyRepository())); }

  /** The AI models the organization's projects may use (every member reads; owners change). */
  aiModels = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      sendSuccess(res, await this.aiModelUseCases.get(req.params.orgId, req.user!.userId));
    } catch (error) { next(error); }
  };

  setAiModels = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { changed, ...data } = await this.aiModelUseCases.set(req.params.orgId, req.user!.userId, req.body);
      await this.audit(req, AuditAction.ORGANIZATION_AI_MODELS_UPDATE, "organization", req.params.orgId, changed);
      sendSuccess(res, data);
    } catch (error) { next(error); }
  };

  private audit(req: Request, action: AuditAction, targetType: string, targetId: string, details?: Record<string, unknown>) {
    return AuditService.log({
      action, userId: req.user!.userId, targetType, targetId, details,
      ipAddress: req.ip, userAgent: req.get("user-agent"),
    });
  }

  listMine = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organizations = await this.organizations.listMine(req.user!.userId);
      sendSuccess(res, { organizations });
    } catch (err) { next(err); }
  };

  get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const organization = await this.organizations.get(req.params.orgId, req.user!.userId);
      sendSuccess(res, { organization });
    } catch (err) { next(err); }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, description } = req.body ?? {};
      const organization = await this.organizations.update({ organizationId: req.params.orgId, userId: req.user!.userId, name, description });
      sendSuccess(res, { organization }, { message: "Organization updated." });
    } catch (err) { next(err); }
  };

  /** UC-30: owners and admins (org:reports) see AI tokens and cost per project of the organization for a period; there is no per-member view. */
  aiCost = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.organizations.requireAction(req.params.orgId, req.user!.userId, "org:reports");
      const parse = (v: unknown, name: string) => {
        if (v === undefined || v === "") return undefined;
        const d = new Date(String(v));
        if (Number.isNaN(d.getTime())) throw new BadRequestError(`${name} must be a date (YYYY-MM-DD).`, "VALIDATION_ERROR");
        return d;
      };
      const from = parse(req.query.from, "from");
      const to = parse(req.query.to, "to");
      if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to))) to.setUTCHours(23, 59, 59, 999);
      if (from && to && from > to) throw new BadRequestError("from must not be after to.", "VALIDATION_ERROR");
      const report = await LlmRunService.costByProject(req.params.orgId, { from, to });
      sendSuccess(res, { period: { from: from ?? null, to: to ?? null }, ...report });
    } catch (err) { next(err); }
  };

  myInvitations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const invitations = await this.organizations.myInvitations(req.user!.userId);
      sendSuccess(res, { invitations });
    } catch (err) { next(err); }
  };

  acceptInvitation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const answered = await this.organizations.respondToInvitation({ organizationId: req.params.orgId, userId: req.user!.userId, accept: true });
      const { joinedWorkspaceIds = [], ...organization } = answered ?? {};
      await this.audit(req, AuditAction.ORGANIZATION_MEMBER_ADD, "organization", req.params.orgId, { memberUserId: req.user!.userId, accepted: true, workspaceIds: joinedWorkspaceIds });
      // N5: the workspaces the invitation opened; the page goes on to the first one's "Start here".
      sendSuccess(res, { organization, workspaceIds: joinedWorkspaceIds }, { message: "You joined the organization." });
    } catch (err) { next(err); }
  };

  declineInvitation = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.organizations.respondToInvitation({ organizationId: req.params.orgId, userId: req.user!.userId, accept: false });
      sendSuccess(res, { declined: true }, { message: "Invitation declined." });
    } catch (err) { next(err); }
  };

  listMembers = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const members = await this.organizations.listMembers(req.params.orgId, req.user!.userId);
      sendSuccess(res, { members });
    } catch (err) { next(err); }
  };

  addMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { email, role, workspaces } = req.body ?? {};
      const member = await this.organizations.addMember({ organizationId: req.params.orgId, userId: req.user!.userId, email, role, workspaces });
      await this.audit(req, AuditAction.ORGANIZATION_MEMBER_ADD, "organization", req.params.orgId, { memberUserId: member.userId, role: member.role, workspaceIds: member.workspaces?.map(w => w.projectId) ?? [] });
      sendSuccess(res, { member }, { statusCode: 201, message: "Invitation sent. The person becomes a member after accepting it." });
    } catch (err) { next(err); }
  };

  updateMemberRole = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const member = await this.organizations.updateMemberRole({
        organizationId: req.params.orgId, userId: req.user!.userId, memberId: req.params.memberId, role: req.body?.role,
      });
      await this.audit(req, AuditAction.ORGANIZATION_MEMBER_ROLE_CHANGE, "organization", req.params.orgId, { memberId: req.params.memberId, role: member.role });
      sendSuccess(res, { member }, { message: "Member role updated." });
    } catch (err) { next(err); }
  };

  transferProjectOwnership = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.organizations.transferProjectOwnership({
        organizationId: req.params.orgId, userId: req.user!.userId, projectId: req.params.projectId, ownerUserId: req.body?.ownerUserId,
      });
      await this.audit(req, AuditAction.PROJECT_OWNER_TRANSFER, "project", req.params.projectId, { organizationId: req.params.orgId, ...result });
      sendSuccess(res, result, { message: "Project ownership transferred." });
    } catch (err) { next(err); }
  };

  assignProjectManager = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const member = await this.organizations.assignProjectManager({
        organizationId: req.params.orgId, userId: req.user!.userId, projectId: req.params.projectId, pmUserId: req.body?.pmUserId,
      });
      await this.audit(req, AuditAction.PROJECT_MANAGER_ASSIGN, "project", req.params.projectId, {
        organizationId: req.params.orgId, pmUserId: member.userId, self: member.userId === req.user!.userId,
      });
      sendSuccess(res, { member }, { message: "Project manager assigned." });
    } catch (err) { next(err); }
  };

  unassignProjectManager = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.organizations.unassignProjectManager({
        organizationId: req.params.orgId, userId: req.user!.userId, projectId: req.params.projectId, pmUserId: req.params.pmUserId,
      });
      await this.audit(req, AuditAction.PROJECT_MANAGER_UNASSIGN, "project", req.params.projectId, {
        organizationId: req.params.orgId, pmUserId: result.pmUserId, self: result.pmUserId === req.user!.userId,
      });
      sendSuccess(res, result, { message: "Project manager removed." });
    } catch (err) { next(err); }
  };

  /** BR-ORG-06: suspend (POST …/suspend) or reactivate (POST …/reactivate) a member; owners and admins (org:members). */
  setMemberSuspended = (suspend: boolean) => async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const member = await this.organizations.setMemberSuspended({
        organizationId: req.params.orgId, userId: req.user!.userId, memberId: req.params.memberId, suspend,
      });
      await this.audit(req, suspend ? AuditAction.ORGANIZATION_MEMBER_SUSPEND : AuditAction.ORGANIZATION_MEMBER_REACTIVATE,
        "organization", req.params.orgId, { memberId: member.id, memberUserId: member.userId });
      sendSuccess(res, { member }, { message: suspend ? "Member suspended." : "Member reactivated." });
    } catch (err) { next(err); }
  };

  /** The organization's projects with owner and managers (org:projects); metadata only. */
  listProjects = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projects = await this.organizations.listProjects(req.params.orgId, req.user!.userId);
      sendSuccess(res, { projects });
    } catch (err) { next(err); }
  };

  removeMember = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const result = await this.organizations.removeMember({ organizationId: req.params.orgId, userId: req.user!.userId, memberId: req.params.memberId });
      await this.audit(req, AuditAction.ORGANIZATION_MEMBER_REMOVE, "organization", req.params.orgId, { memberId: req.params.memberId, ...result });
      sendSuccess(res, result, { message: "Member removed from the organization and its projects." });
    } catch (err) { next(err); }
  };

  listCredentials = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const credentials = await this.credentials.list(req.params.orgId, req.user!.userId);
      sendSuccess(res, { credentials });
    } catch (err) { next(err); }
  };

  createCredential = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { name, provider, token } = req.body ?? {};
      const credential = await this.credentials.create({ organizationId: req.params.orgId, userId: req.user!.userId, name, provider, token });
      await this.audit(req, AuditAction.ORGANIZATION_CREDENTIAL_CREATE, "organization-credential", credential.id, { organizationId: req.params.orgId, name: credential.name });
      sendSuccess(res, { credential }, { statusCode: 201, message: "Credential saved." });
    } catch (err) { next(err); }
  };

  rotateCredential = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const credential = await this.credentials.rotate({
        organizationId: req.params.orgId, userId: req.user!.userId, credentialId: req.params.credentialId, token: req.body?.token,
      });
      await this.audit(req, AuditAction.ORGANIZATION_CREDENTIAL_ROTATE, "organization-credential", credential.id, { organizationId: req.params.orgId });
      sendSuccess(res, { credential }, { message: "Credential token replaced." });
    } catch (err) { next(err); }
  };

  deleteCredential = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.credentials.delete({ organizationId: req.params.orgId, userId: req.user!.userId, credentialId: req.params.credentialId });
      await this.audit(req, AuditAction.ORGANIZATION_CREDENTIAL_DELETE, "organization-credential", req.params.credentialId, { organizationId: req.params.orgId });
      sendSuccess(res, null, { message: "Credential deleted." });
    } catch (err) { next(err); }
  };
}
