import type {
  CredentialProvider,
  IOrganization,
  IOrganizationCredential,
  IOrganizationMember,
  OrganizationMemberStatus,
  OrganizationRole,
  OrganizationSuspension,
  InvitedWorkspace,
} from "../entities/Organization.js";

export interface IOrganizationRepository {
  create(data: { name: string; description?: string; createdBy: string }): Promise<IOrganization>;
  /** Takes back an organization that never had a member or an invitation; anything else is left alone (false). */
  deleteIfEmpty(id: string): Promise<boolean>;
  findById(id: string): Promise<IOrganization | null>;
  findByIds(ids: string[]): Promise<IOrganization[]>;
  update(id: string, patch: { name?: string; description?: string }): Promise<IOrganization | null>;

  addMember(data: { organizationId: string; userId: string; role: OrganizationRole; addedBy?: string; status?: OrganizationMemberStatus; workspaces?: InvitedWorkspace[] }): Promise<IOrganizationMember>;
  /**
   * Active members only: an invitation or a suspension gives no access. The same holds for listMembers,
   * listMembershipsOfUser, countOwners.
   */
  findMember(organizationId: string, userId: string): Promise<IOrganizationMember | null>;
  /** An active membership or a pending invitation. */
  findMemberOrInvitation(organizationId: string, userId: string): Promise<IOrganizationMember | null>;
  listInvited(organizationId: string): Promise<IOrganizationMember[]>;
  /** Suspended members (BR-ORG-06): no access, no seat. */
  listSuspended(organizationId: string): Promise<IOrganizationMember[]>;
  /**
   * Moves a membership from one status to another in one conditional write (suspend: active → suspended, reactivate:
   * suspended → active); null when it is no longer in the `from` status.
   */
  setMemberStatus(memberId: string, from: OrganizationMemberStatus, to: OrganizationMemberStatus): Promise<IOrganizationMember | null>;
  listInvitationsOfUser(userId: string): Promise<IOrganizationMember[]>;
  /**
   * Turns an invitation into a membership in one conditional write. With `invitedAfter`, only an invitation created after
   * that moment (not expired, so still holding its seat) is activated (review C-06).
   */
  activateMember(memberId: string, invitedAfter?: Date): Promise<IOrganizationMember | null>;
  findMemberById(organizationId: string, memberId: string): Promise<IOrganizationMember | null>;
  listMembers(organizationId: string): Promise<IOrganizationMember[]>;
  listMembershipsOfUser(userId: string): Promise<IOrganizationMember[]>;
  updateMemberRole(memberId: string, role: OrganizationRole): Promise<IOrganizationMember | null>;
  removeMember(memberId: string): Promise<boolean>;
  countOwners(organizationId: string): Promise<number>;
  /** Every organization, newest first, for platform administration; `search` matches the name. */
  findPaginated(filter: { page: number; limit: number; search?: string }): Promise<{ items: IOrganization[]; total: number }>;
  /**
   * Suspends (a suspension) or reactivates (null) the organization, only if it is in the other state; null when it
   * does not exist or was already in the requested state (RF-14, UC-25).
   */
  setSuspension(id: string, suspension: OrganizationSuspension | null): Promise<IOrganization | null>;
}

/** Secrets go in as plain text and come back only through resolveSecret; encryption is the repository's concern. */
export interface IOrganizationCredentialRepository {
  create(data: { organizationId: string; name: string; provider: CredentialProvider; secret: string; createdBy: string }): Promise<IOrganizationCredential>;
  findById(organizationId: string, credentialId: string): Promise<IOrganizationCredential | null>;
  list(organizationId: string): Promise<IOrganizationCredential[]>;
  rotate(organizationId: string, credentialId: string, secret: string): Promise<IOrganizationCredential | null>;
  delete(organizationId: string, credentialId: string): Promise<boolean>;
  /** The decrypted token, for cloning only; null when the credential no longer exists. */
  resolveSecret(credentialId: string): Promise<string | null>;
}
