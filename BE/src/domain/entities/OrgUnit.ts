/**
 * Departments and teams of an organization (design 03 §OrgUnit, 16 §3.1–3.2). Grouping only: a unit grants no access to
 * any project in the capstone (Q-13); team grants (ProjectTeam) are FUTURE WORK.
 */
export enum OrgUnitType {
  DEPARTMENT = "department",
  TEAM = "team",
}

export interface IOrgUnit {
  id: string;
  organizationId: string;
  type: OrgUnitType;
  name: string;
  /** A department may sit in a department; a team only in a department. Null is the organization's root. */
  parentId: string | null;
  description: string;
  createdBy: string;
  createdAt: Date;
  deletedAt?: Date | null;
}

export type OrgUnitRole = "member" | "lead";

export interface IOrgUnitMembership {
  id: string;
  organizationId: string;
  orgUnitId: string;
  userId: string;
  /** One department per person and organization is the primary one (used by reports). */
  isPrimary: boolean;
  /** Shown only; gives nothing. */
  roleInUnit: OrgUnitRole;
  addedBy: string;
  createdAt: Date;
}
