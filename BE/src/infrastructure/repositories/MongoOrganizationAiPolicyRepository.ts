import type { IOrganizationAiPolicyRepository, OrganizationAiPolicy } from "../../domain/interfaces/IOrganizationAiPolicyRepository.js";
import { OrganizationAiPolicyModel } from "../database/models/OrganizationAiPolicyModel.js";

export class MongoOrganizationAiPolicyRepository implements IOrganizationAiPolicyRepository {
  async find(organizationId: string): Promise<OrganizationAiPolicy | null> {
    const policy = await OrganizationAiPolicyModel.findOne({ organizationId }).lean();
    return policy ? { allowed: policy.allowed ?? [], defaultModelId: policy.defaultModelId ?? null, updatedAt: policy.updatedAt ?? null } : null;
  }

  async save(organizationId: string, policy: { allowed: string[]; defaultModelId: string | null }, updatedBy: string): Promise<void> {
    await OrganizationAiPolicyModel.findOneAndUpdate(
      { organizationId },
      { $set: { allowed: policy.allowed, defaultModelId: policy.defaultModelId, updatedBy } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  }

  async remove(organizationId: string): Promise<void> {
    await OrganizationAiPolicyModel.deleteOne({ organizationId });
  }
}
