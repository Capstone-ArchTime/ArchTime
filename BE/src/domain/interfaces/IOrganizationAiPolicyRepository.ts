/** Which offered models an organization's projects may use, and which of them is the organization's default. */
export interface OrganizationAiPolicy {
  allowed: string[];
  defaultModelId: string | null;
  updatedAt: Date | null;
}

export interface IOrganizationAiPolicyRepository {
  find(organizationId: string): Promise<OrganizationAiPolicy | null>;
  save(organizationId: string, policy: { allowed: string[]; defaultModelId: string | null }, updatedBy: string): Promise<void>;
  /** Removes the organization's limit: every offered model is available again. */
  remove(organizationId: string): Promise<void>;
}
