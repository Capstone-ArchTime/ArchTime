import type { TeamMember } from '@/features/pm-api';

/** One person in one workspace: every action on a row goes to that workspace and that membership. */
export interface TeamRow {
  key: string;
  memberId: string;
  projectId: string;
  name: string;
  email: string;
  /** "owner", "project-maintainer" or "developer-analyst". */
  role: string;
  status: 'active' | 'invited';
  /** The owner's row cannot be removed or have its role changed. */
  isOwner: boolean;
}

/** Splits the server's people (grouped by email) into one row per member × workspace. */
export function teamRows(members: readonly TeamMember[]): TeamRow[] {
  return members.flatMap(m =>
    (m.memberships ?? []).map(ms => ({
      key: `${ms.projectId}:${ms.memberId}`,
      memberId: ms.memberId,
      projectId: ms.projectId,
      name: m.name,
      email: m.email,
      role: ms.role,
      status: ms.status,
      isOwner: ms.role === 'owner',
    })),
  );
}

/** Rows matching a name/email search and a workspace ("all" for every workspace). */
export function filterTeamRows(rows: readonly TeamRow[], query: string, projectId: string): TeamRow[] {
  const q = query.trim().toLowerCase();
  return rows.filter(r => `${r.name} ${r.email}`.toLowerCase().includes(q) && (projectId === 'all' || r.projectId === projectId));
}

/** Someone of the workspace's organization who could be invited to it. */
export interface InviteCandidate { email: string; name: string; /** Already invited and not answered yet: inviting again sends a new link. */ waiting: boolean }

/**
 * Who to suggest in the invitation of one workspace: active members of its organization who are not in it yet and are not
 * the person inviting (nobody invites themselves, BR-ACC-01), by name.
 */
export function inviteCandidates(
  people: readonly { userId: string; name: string; email: string; status: string }[],
  rows: readonly TeamRow[], projectId: string, selfId: string | undefined, waiting: readonly string[] = [],
): InviteCandidate[] {
  const key = (email: string) => email.trim().toLowerCase();
  // Its owner is in the rows too: they take the manager role on the organization page, not through an invitation (BR-ACC-12).
  const inside = new Set(rows.filter(r => r.projectId === projectId).map(r => key(r.email)));
  const asked = new Set(waiting.map(key));
  return people.filter(p => p.status === 'active' && p.email && p.userId !== selfId && !inside.has(key(p.email)))
    .map(p => ({ email: p.email, name: p.name, waiting: asked.has(key(p.email)) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.email.localeCompare(b.email));
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[đĐ]/g, 'd').toLowerCase();
/** A name or address matches what was typed, with or without Vietnamese accents. */
export const matchesCandidate = (candidate: InviteCandidate, typed: string): boolean => plain(`${candidate.name} ${candidate.email}`).includes(plain(typed.trim()));
