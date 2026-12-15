import mongoose, { type Model, Schema } from "mongoose";
import { OrgUnitType } from "../../../domain/entities/OrgUnit.js";

// A4 (design 16 §3.1–3.2): departments and teams, and who belongs to them. Soft deleted: a dissolved unit or an ended
// membership keeps its row with a date, so history stays (design 16 §5).

export interface IOrgUnitDocument {
  organizationId: string;
  type: OrgUnitType;
  name: string;
  /** Lower-cased name: the unique key of BR-OU-01 (one name per parent, case ignored). */
  nameKey: string;
  parentId: string | null;
  description: string;
  createdBy: string;
  deletedAt: Date | null;
  deletedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const OrgUnitSchema = new Schema<IOrgUnitDocument>(
  {
    organizationId: { type: String, required: true, ref: "Organization" },
    type: { type: String, enum: Object.values(OrgUnitType), required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    nameKey: { type: String, required: true },
    parentId: { type: String, default: null },
    description: { type: String, default: "" },
    createdBy: { type: String, required: true },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: String, default: null },
  },
  { timestamps: true, collection: "orgunits" },
);
OrgUnitSchema.index({ organizationId: 1, type: 1, parentId: 1 });
OrgUnitSchema.index({ organizationId: 1, parentId: 1, nameKey: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });

export const OrgUnitModel: Model<IOrgUnitDocument> = mongoose.model<IOrgUnitDocument>("OrgUnit", OrgUnitSchema);

export interface IOrgUnitMembershipDocument {
  organizationId: string;
  orgUnitId: string;
  userId: string;
  isPrimary: boolean;
  roleInUnit: "member" | "lead";
  addedBy: string;
  removedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const OrgUnitMembershipSchema = new Schema<IOrgUnitMembershipDocument>(
  {
    organizationId: { type: String, required: true, ref: "Organization" },
    orgUnitId: { type: String, required: true, ref: "OrgUnit" },
    userId: { type: String, required: true, ref: "User" },
    isPrimary: { type: Boolean, default: false },
    roleInUnit: { type: String, enum: ["member", "lead"], default: "member" },
    addedBy: { type: String, required: true },
    removedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "orgunit_memberships" },
);
OrgUnitMembershipSchema.index({ orgUnitId: 1, userId: 1 }, { unique: true, partialFilterExpression: { removedAt: null } });
OrgUnitMembershipSchema.index({ organizationId: 1, userId: 1 });

export const OrgUnitMembershipModel: Model<IOrgUnitMembershipDocument> = mongoose.model<IOrgUnitMembershipDocument>("OrgUnitMembership", OrgUnitMembershipSchema);
