import type { InvitationStatus, IProjectInvitation } from "../entities/ProjectInvitation.js";

/** What happens to an invitation when its link is used. */
export interface InvitationResponse {
  status: InvitationStatus;
  acceptedAt?: Date;
}

export interface IProjectInvitationRepository {
  /** Drops the pending invitations of this e-mail address to the project (a new one replaces them). */
  deletePending(projectId: string, email: string): Promise<void>;
  create(invitation: Omit<IProjectInvitation, "id" | "createdAt" | "updatedAt" | "acceptedAt">): Promise<IProjectInvitation>;
  /** The project's pending invitations that have not expired, newest first. */
  findActiveByProject(projectId: string): Promise<IProjectInvitation[]>;
  /** The pending invitation with this token, expired or not, read without changing it; null when there is none. */
  findPendingByToken(token: string): Promise<IProjectInvitation | null>;
  /** Deletes an invitation of the project; false when there is none. */
  deleteInProject(invitationId: string, projectId: string): Promise<boolean>;
  /**
   * Loads the pending invitation with this token, asks `decide` what becomes of it, records that on the same invitation and
   * returns it as saved. Null when there is no such pending invitation; `decide` may throw to record nothing.
   */
  respond(token: string, decide: (current: IProjectInvitation) => Promise<InvitationResponse>): Promise<IProjectInvitation | null>;
}
