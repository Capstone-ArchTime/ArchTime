import mongoose from "mongoose";
import type { IAiModelCatalog } from "../../../domain/interfaces/IAiModelCatalog.js";
import type { IOrganizationAiPolicyRepository } from "../../../domain/interfaces/IOrganizationAiPolicyRepository.js";
import { OrganizationRole } from "../../../domain/entities/Organization.js";
import { BadRequestError } from "../../../shared/errors/AppError.js";
import type { OrganizationUseCases } from "./OrganizationUseCases.js";

const MAX_ALLOWED = 50;

/**
 * Which AI models an organization's projects may use (PO decision, 14/12/2026): an administrator offers models to users and
 * says what each may read; an owner of the organization chooses among them and sets the organization's default. An empty
 * choice leaves every offered model available.
 */
export class OrganizationAiModelUseCases {
  constructor(
    private readonly organizations: Pick<OrganizationUseCases, "requireMember" | "requireOwner">,
    private readonly models: IAiModelCatalog,
    private readonly policies: IOrganizationAiPolicyRepository,
  ) {}

  /** Every member may see the choice; only an owner may change it. */
  async get(organizationId: string, userId: string) {
    const member = await this.organizations.requireMember(organizationId, userId);
    const [models, policy, systemDefaultModelId] = await Promise.all([
      this.models.listOffered(),
      this.policies.find(organizationId),
      this.models.systemDefaultId(),
    ]);
    const offered = new Set(models.map(model => model.id));
    return {
      models,
      // A model the administrator stopped offering drops out of the choice without anyone editing it.
      allowed: (policy?.allowed ?? []).filter(id => offered.has(id)),
      defaultModelId: policy?.defaultModelId && offered.has(policy.defaultModelId) ? policy.defaultModelId : null,
      systemDefaultModelId,
      canEdit: member.role === OrganizationRole.OWNER,
      updatedAt: policy?.updatedAt ?? null,
    };
  }

  /** Body: { allowed: [modelId, ...], defaultModelId?: modelId | null }. An empty list removes the limit. */
  async set(organizationId: string, userId: string, body: unknown) {
    await this.organizations.requireOwner(organizationId, userId);
    const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    if (!Array.isArray(input.allowed)) throw new BadRequestError("allowed must be a list of model IDs.", "VALIDATION_ERROR");
    const allowed = [...new Set(input.allowed)];
    if (allowed.length > MAX_ALLOWED) throw new BadRequestError(`At most ${MAX_ALLOWED} models can be allowed.`, "VALIDATION_ERROR");
    if (allowed.some(id => typeof id !== "string" || !mongoose.isValidObjectId(id))) throw new BadRequestError("Invalid model ID in allowed.", "VALIDATION_ERROR");
    const ids = allowed as string[];
    const known = new Set(await this.models.offeredAmong(ids));
    const unknown = ids.filter(id => !known.has(id));
    if (unknown.length) throw new BadRequestError(`These models are not offered by the administrator: ${unknown.join(", ")}.`, "VALIDATION_ERROR");
    const defaultModelId = input.defaultModelId === undefined || input.defaultModelId === null || input.defaultModelId === "" ? null : input.defaultModelId;
    if (defaultModelId !== null && (typeof defaultModelId !== "string" || !ids.includes(defaultModelId))) {
      throw new BadRequestError("The default model must be one of the allowed models.", "VALIDATION_ERROR");
    }
    if (!ids.length) await this.policies.remove(organizationId);
    else await this.policies.save(organizationId, { allowed: ids, defaultModelId }, userId);
    return { ...(await this.get(organizationId, userId)), changed: { allowed: ids.length, defaultModelId } };
  }
}
