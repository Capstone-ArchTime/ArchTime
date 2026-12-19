import { API_BASE_URL } from '../auth/session.ts';
import { apiRequest, ApiError } from '../api/client.ts';
import { startHref } from './workspace-start.ts';

/** What happened to a workspace invitation (BE: POST /api/invitations/:token/accept | decline). */
export type InvitationResult = { projectId: string; role: string };

export class InvitationError extends Error {
  status: number;
  /** The person has to sign in (or create an account) with the invited email address first. */
  needsAccount: boolean;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.needsAccount = status === 401 || status === 403;
  }
}

/** What the invitation link shows before the person answers (BE: GET /api/invitations/:token). */
export type InvitationPreview = {
  projectId: string;
  projectName: string;
  /** Null when the inviting account no longer exists. */
  inviterName: string | null;
  role: string;
  expiresAt: string;
  expired: boolean;
  /** The invited address, mostly hidden ("n•••@example.com"). */
  emailHint: string;
};

/** Reading and declining need no session: the invited person may not have an account, and neither grants anything. */
async function anonymous(token: string, path: '' | '/decline', method: 'GET' | 'POST', signal?: AbortSignal): Promise<unknown> {
  if (!token.trim()) throw new InvitationError('This invitation link is incomplete. Open it again from your email.', 400);
  const timeout = AbortSignal.timeout(15_000);
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/invitations/${encodeURIComponent(token)}${path}`, {
      method, signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    if (timeout.aborted) throw new Error('The request timed out. Check your connection and try again.');
    throw new Error('Cannot reach the server. Check your connection and try again.');
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = typeof body?.error === 'object' && body?.error ? body.error.message : body?.message;
    throw new InvitationError(typeof detail === 'string' && detail.trim() ? detail : response.status === 404
      ? 'This invitation was not found. It may have been accepted, declined or cancelled already.'
      : `Request failed (${response.status}). Please try again.`, response.status);
  }
  return body?.data;
}

/** The workspace and the person who invited, read without answering (opening the link must change nothing). */
export async function previewInvitation(token: string, signal?: AbortSignal): Promise<InvitationPreview> {
  const data = await anonymous(token, '', 'GET', signal) as Partial<InvitationPreview> | null | undefined;
  if (!data || typeof data.projectId !== 'string' || typeof data.projectName !== 'string' || typeof data.role !== 'string') {
    throw new Error('The server returned an invalid response. Please try again.');
  }
  return {
    projectId: data.projectId, projectName: data.projectName, role: data.role,
    inviterName: typeof data.inviterName === 'string' && data.inviterName.trim() ? data.inviterName : null,
    expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : '',
    expired: data.expired === true,
    emailHint: typeof data.emailHint === 'string' ? data.emailHint : '',
  };
}

/** Where a newcomer goes after joining: the workspace's "Start here" page, not the list of every workspace. */
export const joinedWorkspacePath = (projectId: string) => startHref(projectId);

/** Accepting needs the session of the invited address (the server answers 401 signed out, 403 for another account). */
export async function acceptInvitation(token: string, signal?: AbortSignal): Promise<InvitationResult> {
  if (!token.trim()) throw new InvitationError('This invitation link is incomplete. Open it again from your email.', 400);
  let body: { data?: Partial<InvitationResult> | null } | undefined;
  try {
    body = await apiRequest<{ data?: Partial<InvitationResult> | null }>(`/invitations/${encodeURIComponent(token)}/accept`, { method: 'POST', signal });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new InvitationError(error.status === 404 ? 'This invitation was not found. It may have been accepted, declined or cancelled already.' : error.message, error.status);
    }
    throw error;
  }
  const data = body?.data;
  if (!data || typeof data.projectId !== 'string' || typeof data.role !== 'string') throw new Error('The server returned an invalid response. Please try again.');
  return { projectId: data.projectId, role: data.role };
}

export async function declineInvitation(token: string, signal?: AbortSignal): Promise<void> {
  await anonymous(token, '/decline', 'POST', signal);
}

/**
 * False when the signed-in address cannot be the invited one: the hint keeps the first letter and the domain. True when
 * it may be (or the hint says nothing), so the server still has the last word.
 */
export function mayBeInvitedAddress(email: string, hint: string): boolean {
  const at = hint.lastIndexOf('@');
  if (!hint || at <= 0 || !email) return true;
  const address = email.trim().toLowerCase();
  return address.startsWith(hint[0].toLowerCase()) && address.endsWith(hint.slice(at).toLowerCase());
}
