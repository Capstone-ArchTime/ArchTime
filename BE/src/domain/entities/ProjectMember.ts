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
  /** Set when this membership exists because the person owns the project (creator or transfer target), not by invitation. */
  ownershipGrant?: boolean;
  /** The role the person had before ownership raised it to project manager; restored when ownership moves away. */
  roleBeforeOwnership?: ProjectMemberRole;
  createdAt: Date;
  updatedAt: Date;
}
