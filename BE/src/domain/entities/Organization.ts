export enum OrganizationRole {
  /** Manages the organization, its members and credentials; has project manager rights on every project of the organization. */
  OWNER = "owner",
  /**
   * Runs the organization day to day (BR-ACC-05/10): invites, suspends and removes Members, creates projects and
   * assigns their manager (never themselves), manages credentials. Sees only the metadata of a project unless a
   * project role was granted to them by someone else; never manages Owners or other Admins, billing or roles.
   */
  ADMIN = "admin",
  /** Belongs to the organization; what they may do in a project comes from their project role. */
  MEMBER = "member",
}

export interface IOrganization {
  id: string;
  name: string;
  description?: string;
  createdBy: string;
  /**
   * Set while a System Administrator has suspended the organization (RF-14, UC-25): its workspaces are closed to
   * everyone and its owners cannot change it, until it is reactivated. Null or absent: active.
   */
  suspension?: OrganizationSuspension | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrganizationSuspension {
  at: Date;
  /** The System Administrator who suspended it. */
  by: string;
  reason: string;
}

export const isSuspended = (org: Pick<IOrganization, "suspension"> | null | undefined): boolean => !!org?.suspension;

/** An invited person is not a member yet: they get no access until they accept (UC-28). */
export enum OrganizationMemberStatus {
  INVITED = "invited",
  ACTIVE = "active",
  /**
   * BR-ORG-06: kept in the organization with its data and history, but with no access to any of its projects and
   * holding no seat. Reactivating needs a free seat. Never counts as a member for access checks or owner counts.
   */
  SUSPENDED = "suspended",
}

/**
 * A workspace the invitation also opens (N5): accepting the organization invitation makes the person a member of it,
 * with this role, and gives them the learning path when one was chosen. One invitation, one e-mail, one answer.
 */
export interface InvitedWorkspace {
  projectId: string;
  /** A ProjectMemberRole: "project-maintainer" or "developer-analyst". */
  role: string;
  pathId?: string;
}

export interface IOrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  role: OrganizationRole;
  /** Missing on memberships created before invitations existed: those are active. */
  status: OrganizationMemberStatus;
  addedBy?: string;
  /** Invitations only: the workspaces accepting it also joins (N5). */
  workspaces?: InvitedWorkspace[];
  createdAt: Date;
  updatedAt: Date;
}

export enum CredentialProvider {
  GITHUB = "github",
  GITLAB = "gitlab",
  BITBUCKET = "bitbucket",
  OTHER = "other",
}

/**
 * A repository access token owned by the organization rather than by an employee, so projects keep working when the
 * person who added it leaves. The token itself is stored encrypted and never leaves the server; only its last four
 * characters are shown.
 */
export interface IOrganizationCredential {
  id: string;
  organizationId: string;
  name: string;
  provider: CredentialProvider;
  last4: string;
  createdBy: string;
  rotatedAt?: Date;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}
