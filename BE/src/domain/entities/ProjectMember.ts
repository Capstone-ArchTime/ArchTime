export enum ProjectMemberRole {
  MAINTAINER = "project-maintainer",
  MEMBER = "developer-analyst",
}

export enum MemberStatus {
  ACTIVE = "active",
  INVITED = "invited",
}

export interface IProjectMember {
  id: string;
  projectId: string;
  userId?: string;
  email: string;
  name: string;
  role: ProjectMemberRole;
  status: MemberStatus;
  invitedBy?: string;
  /**
   * Set when this membership exists because the person owns the project (creator or transfer target), not by invitation.
   * In an organization's project it only marks the owner: it gives no right to the content (explicitProjectRole).
   */
  ownershipGrant?: boolean;
  /** The role the person had before ownership raised it to project manager; restored when ownership moves away. */
  roleBeforeOwnership?: ProjectMemberRole;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * The role somebody gave this person in an organization's project (BR-ACC-12), or null. Owning the project is not such a
 * role: a row that only marks ownership counts for the role it replaced, if any. Rows written before ownership was
 * marked are recognised by their shape: the owner's own project manager row, with nobody recorded as having named them.
 */
export function explicitProjectRole(
  member: Pick<IProjectMember, "userId" | "role" | "status" | "invitedBy" | "ownershipGrant" | "roleBeforeOwnership"> | null | undefined,
  project: { userId: string },
): ProjectMemberRole | null {
  if (!member || member.status !== MemberStatus.ACTIVE) return null;
  if (member.ownershipGrant) return member.roleBeforeOwnership ?? null;
  if (member.role === ProjectMemberRole.MAINTAINER && !member.invitedBy && !!member.userId && member.userId === project.userId) return null;
  return member.role;
}
