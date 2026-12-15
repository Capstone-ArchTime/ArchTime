import mongoose, { type Model, Schema } from "mongoose";

/**
 * Which AI models the projects of one organization may use, chosen by an owner of the organization among the models an
 * administrator offers to users. No document, or an empty list, leaves every offered model available, as before.
 */
export interface IOrganizationAiPolicy {
  organizationId: string;
  /** Registry ids of the models the organization's projects may use. */
  allowed: string[];
  /** The model used when nobody picks one; one of `allowed`, or null for the system default (when allowed). */
  defaultModelId: string | null;
  updatedBy: string;
  createdAt: Date;
  updatedAt: Date;
}

const OrganizationAiPolicySchema = new Schema<IOrganizationAiPolicy>(
  {
    organizationId: { type: String, required: true, unique: true, ref: "Organization" },
    allowed: { type: [String], default: [] },
    defaultModelId: { type: String, default: null },
    updatedBy: { type: String, required: true },
  },
  { timestamps: true },
);

export const OrganizationAiPolicyModel: Model<IOrganizationAiPolicy> = mongoose.model<IOrganizationAiPolicy>(
  "OrganizationAiPolicy",
  OrganizationAiPolicySchema,
);
