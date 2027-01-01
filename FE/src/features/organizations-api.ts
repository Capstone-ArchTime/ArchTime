import { apiRequest } from '../api/client.ts';
import { hx } from './helper-messages.ts';

// Organizations, their members and their repository credentials.
// Server: BE/src/presentation/routes/organization.routes.ts. The server checks every rule below again; the checks here
// only spare a round trip and decide which buttons to show.

export type OrganizationRole = 'owner' | 'admin' | 'member';
/** Unknown values (a newer server) count as member. */
const roleOf = (value: unknown): OrganizationRole => (value === 'owner' || value === 'admin' ? value : 'member');
export type CredentialProvider = 'github' | 'gitlab' | 'bitbucket' | 'other';

/** What a member may do in an organization (BE OrganizationAccessPolicy, design 04 §2.2). */
export type OrganizationAction =
  | 'org:read' | 'org:members' | 'org:roles' | 'org:units' | 'org:projects' | 'org:credentials' | 'org:billing' | 'org:owner' | 'org:audit' | 'org:reports';
const ALL_ACTIONS: readonly OrganizationAction[] = ['org:read', 'org:members', 'org:roles', 'org:units', 'org:projects', 'org:credentials', 'org:billing', 'org:owner', 'org:audit', 'org:reports'];
const ACTIONS_OF_ROLE: Record<OrganizationRole, readonly OrganizationAction[]> = {
  owner: ALL_ACTIONS,
  admin: ['org:read', 'org:members', 'org:units', 'org:projects', 'org:credentials', 'org:audit', 'org:reports'],
  member: ['org:read'],
};

/**
 * `suspension`: set while a System Administrator has suspended the organization (RF-14); its workspaces are closed.
 * `myActions`: what the signed-in account may do here, as the server says (only org:read while suspended); it decides
 * which controls are shown, the server still checks every request.
 */
export type Organization = {
  id: string; name: string; description: string; myRole: OrganizationRole; myActions: OrganizationAction[]; memberCount: number;
  createdAt: string | null; suspension: { at: string | null; reason: string } | null;
};
/**
 * `invited`: the person has not accepted yet and has no access (UC-28). `suspended` (BR-ORG-06): kept with their data,
 * no access, no seat. Only Owners and Admins see invited and suspended rows.
 */
export type MemberStatus = 'invited' | 'active' | 'suspended';
/**
 * `expiresAt` / `expired`: invitations only. An expired invitation holds no seat and can no longer be accepted; inviting
 * the same email again replaces it.
 */
export type OrganizationMember = {
  id: string; userId: string; name: string; email: string; role: OrganizationRole; status: MemberStatus; createdAt: string | null;
  expiresAt: string | null; expired: boolean;
  /** Invitations only: the workspaces accepting also joins (N5). */
  workspaceIds: string[];
};
/** A workspace role: project manager, or member. */
export type WorkspaceRole = 'project-maintainer' | 'developer-analyst';
/** N5: a workspace an organization invitation also opens, with the role there and, optionally, a published learning path. */
export type InvitedWorkspace = { projectId: string; role: WorkspaceRole; pathId?: string };
export type OrganizationInvitation = {
  organizationId: string; organizationName: string; role: OrganizationRole; invitedBy: string | null; invitedAt: string | null;
  /** The workspaces accepting also joins, by name, with the role and the learning path given there. */
  workspaces: { projectId: string; name: string; role: WorkspaceRole; pathTitle: string | null }[];
};
export type Credential = {
  id: string; name: string; provider: CredentialProvider; last4: string; usedBy: number;
  rotatedAt: string | null; lastUsedAt: string | null; createdAt: string | null;
};

export const NAME_MIN = 2;
export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 500;
export const CREDENTIAL_NAME_MAX = 80;
export const TOKEN_MIN = 8;
export const TOKEN_MAX = 1024;
export const PROVIDERS: { value: CredentialProvider; label: string }[] = [
  { value: 'github', label: 'GitHub' }, { value: 'gitlab', label: 'GitLab' }, { value: 'bitbucket', label: 'Bitbucket' }, { value: 'other', get label() { return hx('other'); } },
];

type Envelope<T> = { data?: T };
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const date = (v: unknown) => (typeof v === 'string' && v ? v : null);
const json = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const base = (orgId: string) => `/organizations/${encodeURIComponent(orgId)}`;

function pick<T>(body: Envelope<Record<string, unknown>> | undefined, key: string, what: string): T {
  const value = body?.data?.[key];
  if (value === undefined || value === null) throw new Error(`The server returned an invalid ${what}.`);
  return value as T;
}

/** The server's actions when it sent them; an older server sent only the role, so they are derived from it. */
function actionsOf(value: unknown, role: OrganizationRole, suspended: boolean): OrganizationAction[] {
  const known = Array.isArray(value) ? value.filter((a): a is OrganizationAction => ALL_ACTIONS.includes(a)) : null;
  const actions = known ?? [...ACTIONS_OF_ROLE[role]];
  return suspended ? actions.filter(a => a === 'org:read') : actions;
}

const toOrganization = (o: any): Organization => {
  const suspension = o.suspension && typeof o.suspension === 'object' ? { at: date(o.suspension.at), reason: str(o.suspension.reason) } : null;
  const myRole = roleOf(o.myRole);
  return {
    id: str(o.id), name: str(o.name), description: str(o.description), myRole, myActions: actionsOf(o.myActions, myRole, !!suspension),
    memberCount: Number(o.memberCount) || 0, createdAt: date(o.createdAt), suspension,
  };
};
/** Whether the signed-in account may do this in the organization (to show a control; the server decides). */
export const can = (organization: Pick<Organization, 'myActions'>, action: OrganizationAction) => organization.myActions.includes(action);

const toMember = (m: any): OrganizationMember => ({
  id: str(m.id), userId: str(m.userId), name: str(m.name), email: str(m.email), role: roleOf(m.role),
  status: m.status === 'invited' || m.status === 'suspended' ? m.status : 'active', createdAt: date(m.createdAt),
  expiresAt: m.status === 'invited' ? date(m.expiresAt) : null, expired: m.status === 'invited' && m.expired === true,
  workspaceIds: Array.isArray(m.workspaces) ? m.workspaces.map((w: any) => str(w?.projectId)).filter(Boolean) : [],
});
const workspaceRoleOf = (v: unknown): WorkspaceRole => (v === 'project-maintainer' ? 'project-maintainer' : 'developer-analyst');
const toCredential = (c: any): Credential => ({
  id: str(c.id), name: str(c.name), provider: (PROVIDERS.some(p => p.value === c.provider) ? c.provider : 'other') as CredentialProvider,
  last4: str(c.last4), usedBy: Number(c.usedBy) || 0, rotatedAt: date(c.rotatedAt), lastUsedAt: date(c.lastUsedAt), createdAt: date(c.createdAt),
});

// ── Organizations ──

export async function listOrganizations(signal?: AbortSignal): Promise<Organization[]> {
  const list = pick<unknown[]>(await apiRequest('/organizations', { signal }), 'organizations', 'list of organizations');
  if (!Array.isArray(list)) throw new Error('The server returned an invalid list of organizations.');
  return list.map(toOrganization);
}

export async function getOrganization(orgId: string, signal?: AbortSignal): Promise<Organization> {
  return toOrganization(pick(await apiRequest(base(orgId), { signal }), 'organization', 'organization'));
}

/** Owners only. Returns the organization without the caller's role, so the caller keeps the role it already knows. */
export async function updateOrganization(orgId: string, patch: { name?: string; description?: string }): Promise<Pick<Organization, 'name' | 'description'>> {
  const o = pick<any>(await apiRequest(base(orgId), json('PATCH', patch)), 'organization', 'organization');
  return { name: str(o.name), description: str(o.description) };
}

// ── Members ──

export async function listMembers(orgId: string, signal?: AbortSignal): Promise<OrganizationMember[]> {
  const list = pick<unknown[]>(await apiRequest(`${base(orgId)}/members`, { signal }), 'members', 'list of members');
  return (Array.isArray(list) ? list : []).map(toMember);
}

/** Invites by email; the person becomes a member after accepting. Someone without an account gets an activation link (CF-05). */
export async function addMember(orgId: string, input: { email: string; role: OrganizationRole; workspaces?: InvitedWorkspace[] }): Promise<OrganizationMember> {
  return toMember(pick(await apiRequest(`${base(orgId)}/members`, json('POST', input)), 'member', 'member'));
}

export async function updateMemberRole(orgId: string, memberId: string, role: OrganizationRole): Promise<void> {
  await apiRequest(`${base(orgId)}/members/${encodeURIComponent(memberId)}`, json('PATCH', { role }));
}

/** Removes a member (owners), or leaves (anyone, with their own membership id). Their roles in the organization's workspaces go too. */
export async function removeMember(orgId: string, memberId: string): Promise<{ removedProjectMemberships: number; cancelledInvitations: number }> {
  const body = await apiRequest<Envelope<{ removedProjectMemberships?: number; cancelledInvitations?: number }>>(`${base(orgId)}/members/${encodeURIComponent(memberId)}`, json('DELETE'));
  return {
    removedProjectMemberships: Number(body?.data?.removedProjectMemberships) || 0,
    cancelledInvitations: Number(body?.data?.cancelledInvitations) || 0,
  };
}

/** BR-ORG-06: a suspended member keeps their data but loses access at once and frees their seat. */
export async function suspendMember(orgId: string, memberId: string): Promise<OrganizationMember> {
  return toMember(pick(await apiRequest(`${base(orgId)}/members/${encodeURIComponent(memberId)}/suspend`, json('POST')), 'member', 'member'));
}

/** Takes a seat again: refused when the organization has none free. */
export async function reactivateMember(orgId: string, memberId: string): Promise<OrganizationMember> {
  return toMember(pick(await apiRequest(`${base(orgId)}/members/${encodeURIComponent(memberId)}/reactivate`, json('POST')), 'member', 'member'));
}

// ── The organization's workspaces, as Owners and Admins manage them (org:projects) ──

export type PersonRef = { userId: string; name: string };
export type OrganizationProject = { id: string; name: string; status: string; createdAt: string | null; owner: PersonRef; managers: PersonRef[] };

const toPerson = (p: any): PersonRef => ({ userId: str(p?.userId), name: str(p?.name) });

/** Owner and managers of every workspace of the organization; nothing inside a workspace. */
export async function listOrganizationProjects(orgId: string, signal?: AbortSignal): Promise<OrganizationProject[]> {
  const list = pick<unknown[]>(await apiRequest(`${base(orgId)}/projects`, { signal }), 'projects', 'list of workspaces');
  return (Array.isArray(list) ? list : []).map((p: any) => ({
    id: str(p.id), name: str(p.name), status: str(p.status), createdAt: date(p.createdAt),
    owner: toPerson(p.owner), managers: Array.isArray(p.managers) ? p.managers.map(toPerson) : [],
  }));
}

/** Makes an active member a manager of the workspace (org:projects). An Owner may name themselves (audited), an Admin not. */
export async function assignProjectManager(orgId: string, projectId: string, pmUserId: string): Promise<void> {
  await apiRequest(`${base(orgId)}/projects/${encodeURIComponent(projectId)}/manager`, json('PUT', { pmUserId }));
}

/** Takes the manager role back (org:projects); the owner of the workspace stays its owner. */
export async function unassignProjectManager(orgId: string, projectId: string, pmUserId: string): Promise<void> {
  await apiRequest(`${base(orgId)}/projects/${encodeURIComponent(projectId)}/manager/${encodeURIComponent(pmUserId)}`, json('DELETE'));
}

/** BR-ACC-12: owning a workspace of an organization does not open it; only a role in it does. */
export const managesProject = (project: OrganizationProject, userId: string): boolean => project.managers.some(m => m.userId === userId);

/** Gives the workspace to another active owner of the organization (org:owner). */
export async function transferProjectOwnership(orgId: string, projectId: string, ownerUserId: string): Promise<void> {
  await apiRequest(`${base(orgId)}/projects/${encodeURIComponent(projectId)}/owner`, json('PUT', { ownerUserId }));
}

/**
 * Who can be named manager: active members, the workspace's owner included (owning it gives no access to its content,
 * BR-ACC-12), except current managers and the caller when they are an Admin (BR-ACC-02).
 */
export function managerCandidates(members: OrganizationMember[], project: OrganizationProject, me: { userId: string; role: OrganizationRole }): OrganizationMember[] {
  const taken = new Set(project.managers.map(m => m.userId));
  return members.filter(m => isActive(m) && !taken.has(m.userId) && !(me.role !== 'owner' && m.userId === me.userId));
}

/** Who can receive the workspace: the other active owners. */
export function ownerCandidates(members: OrganizationMember[], project: OrganizationProject): OrganizationMember[] {
  return members.filter(m => isActive(m) && m.role === 'owner' && m.userId !== project.owner.userId);
}

// ── AI cost per workspace (owners, UC-30) ──

export type AiCostRow = { projectId: string; projectName: string; runs: number; inputTokens: number; outputTokens: number; totalTokens: number; cost: number; currency: string; unpricedRuns?: number };
export type AiCostReport = { projects: AiCostRow[]; total: Omit<AiCostRow, 'projectId' | 'projectName'> };

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const toCost = (r: any): Omit<AiCostRow, 'projectId' | 'projectName'> => ({
  runs: num(r?.runs), inputTokens: num(r?.inputTokens), outputTokens: num(r?.outputTokens), totalTokens: num(r?.totalTokens),
  cost: num(r?.cost), currency: str(r?.currency) || 'USD', ...(num(r?.unpricedRuns) > 0 ? { unpricedRuns: num(r.unpricedRuns) } : {}),
});

/** `from` and `to` are days (YYYY-MM-DD); both are optional and inclusive. */
export async function getAiCost(orgId: string, period: { from?: string; to?: string } = {}, signal?: AbortSignal): Promise<AiCostReport> {
  const q = new URLSearchParams();
  if (period.from) q.set('from', period.from);
  if (period.to) q.set('to', period.to);
  const body = await apiRequest<Envelope<{ projects?: unknown[]; total?: unknown }>>(`${base(orgId)}/ai-cost${q.size ? `?${q}` : ''}`, { signal });
  const projects = Array.isArray(body?.data?.projects) ? body.data.projects : [];
  return {
    projects: projects.map((p: any) => ({ projectId: str(p.projectId), projectName: str(p.projectName), ...toCost(p) })),
    total: toCost(body?.data?.total),
  };
}

// ── Invitations to the signed-in account ──

export async function listMyInvitations(signal?: AbortSignal): Promise<OrganizationInvitation[]> {
  const list = pick<unknown[]>(await apiRequest('/organizations/invitations', { signal }), 'invitations', 'list of invitations');
  return (Array.isArray(list) ? list : []).map((i: any) => ({
    organizationId: str(i.organizationId), organizationName: str(i.organizationName), role: roleOf(i.role),
    invitedBy: typeof i.invitedBy === 'string' && i.invitedBy ? i.invitedBy : null, invitedAt: date(i.invitedAt),
    workspaces: (Array.isArray(i.workspaces) ? i.workspaces : []).map((w: any) => ({
      projectId: str(w?.projectId), name: str(w?.name), role: workspaceRoleOf(w?.role), pathTitle: typeof w?.pathTitle === 'string' && w.pathTitle ? w.pathTitle : null,
    })).filter((w: { projectId: string }) => !!w.projectId),
  }));
}

/** Accepting answers with the workspaces the invitation opened (N5), in its order: the page goes on to the first one. */
export async function answerInvitation(orgId: string, accept: boolean): Promise<{ workspaceIds: string[] }> {
  const body = await apiRequest<Envelope<{ workspaceIds?: unknown[] }>>(`${base(orgId)}/invitation/${accept ? 'accept' : 'decline'}`, json('POST'));
  const ids = body?.data?.workspaceIds;
  return { workspaceIds: Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && !!id) : [] };
}

/**
 * N5: the workspaces an invitation from this person may open: every workspace for an Owner, otherwise those they
 * manage (the server checks again). Sorted by name.
 */
export function invitableWorkspaces(projects: OrganizationProject[], me: { userId: string; role: OrganizationRole }): OrganizationProject[] {
  return projects
    .filter(p => me.role === 'owner' || p.owner.userId === me.userId || p.managers.some(x => x.userId === me.userId))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ── Credentials (owners only) ──

export async function listCredentials(orgId: string, signal?: AbortSignal): Promise<Credential[]> {
  const list = pick<unknown[]>(await apiRequest(`${base(orgId)}/credentials`, { signal }), 'credentials', 'list of credentials');
  return (Array.isArray(list) ? list : []).map(toCredential);
}

export async function createCredential(orgId: string, input: { name: string; provider: CredentialProvider; token: string }): Promise<Credential> {
  return toCredential(pick(await apiRequest(`${base(orgId)}/credentials`, json('POST', input)), 'credential', 'credential'));
}

export async function rotateCredential(orgId: string, credentialId: string, token: string): Promise<Credential> {
  return toCredential(pick(await apiRequest(`${base(orgId)}/credentials/${encodeURIComponent(credentialId)}`, json('PUT', { token })), 'credential', 'credential'));
}

export async function deleteCredential(orgId: string, credentialId: string): Promise<void> {
  await apiRequest(`${base(orgId)}/credentials/${encodeURIComponent(credentialId)}`, json('DELETE'));
}

// ── Checks shared with the forms ──

export function checkOrganizationName(value: string): string | null {
  const n = value.trim().length;
  return n < NAME_MIN || n > NAME_MAX ? hx('nameLength', { min: NAME_MIN, max: NAME_MAX }) : null;
}

export function checkDescription(value: string): string | null {
  return value.trim().length > DESCRIPTION_MAX ? hx('atMost', { max: DESCRIPTION_MAX }) : null;
}

export function checkEmail(value: string): string | null {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()) ? null : hx('validEmail');
}

export function checkCredentialName(value: string): string | null {
  const n = value.trim().length;
  return n < 1 || n > CREDENTIAL_NAME_MAX ? hx('nameLength', { min: 1, max: CREDENTIAL_NAME_MAX }) : null;
}

export function checkToken(value: string): string | null {
  const t = value.trim();
  if (/\s/.test(t)) return 'A token has no spaces.';
  return t.length < TOKEN_MIN || value.length > TOKEN_MAX ? hx('nameLength', { min: TOKEN_MIN, max: TOKEN_MAX }) : null;
}

/** The only owner cannot be demoted or removed: an organization always keeps one. */
/** Invited and suspended members are not among the owners an organization keeps. */
const isActive = (member: Pick<OrganizationMember, 'status'>) => member.status !== 'invited' && member.status !== 'suspended';
export const isLastOwner = (members: OrganizationMember[], member: OrganizationMember) =>
  isActive(member) && member.role === 'owner' && members.filter(m => m.role === 'owner' && isActive(m)).length <= 1;

export interface MemberActions { changeRole: boolean; remove: boolean; leave: boolean; reason?: string }

/** What the signed-in account may do to a member row. */
export function memberActions(members: OrganizationMember[], member: OrganizationMember, me: { userId: string; role: OrganizationRole }): MemberActions {
  const self = member.userId === me.userId;
  const last = isLastOwner(members, member);
  const reason = last ? hx('lastOwner') : undefined;
  return {
    // Only owners change roles, and nobody their own (BR-ACC-05); admins remove members only.
    changeRole: me.role === 'owner' && !self && !last,
    remove: !self && !last && (me.role === 'owner' || (me.role === 'admin' && member.role === 'member')),
    leave: self && !last,
    ...(reason ? { reason } : {}),
  };
}

/**
 * Suspend or reactivate a member row (BR-ORG-03/06), or null. Owners act on anyone but themselves, Admins on Members
 * only; the last owner is never suspended (the server also refuses an owner who still owns workspaces).
 */
export function suspensionAction(members: OrganizationMember[], member: OrganizationMember, me: { userId: string; role: OrganizationRole }): 'suspend' | 'reactivate' | null {
  if (member.userId === me.userId || member.status === 'invited') return null;
  if (me.role !== 'owner' && (me.role !== 'admin' || member.role !== 'member')) return null;
  if (member.status === 'suspended') return 'reactivate';
  return isLastOwner(members, member) ? null : 'suspend';
}

/**
 * Where a new workspace can go: the personal space, or an organization where the account creates workspaces
 * (org:projects: Owners and Admins).
 */
export function workspaceSpaces(organizations: Organization[]): { value: string; label: string }[] {
  return [
    { value: '', label: hx('personal') },
    // A suspended organization takes no new workspace (the server refuses it too).
    ...organizations.filter(o => !o.suspension && (o.myActions ?? ACTIONS_OF_ROLE[o.myRole]).includes('org:projects'))
      .sort((a, b) => a.name.localeCompare(b.name)).map(o => ({ value: o.id, label: o.name })),
  ];
}

/** One sentence for the people of suspended organizations: why their workspaces of it are not listed. Null when none is. */
export function suspensionNotice(organizations: readonly Organization[]): string | null {
  const names = organizations.filter(o => o.suspension).map(o => o.name).sort((a, b) => a.localeCompare(b));
  if (!names.length) return null;
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')}${hx('and')}${names[names.length - 1]}`;
  return hx(names.length === 1 ? 'suspendedOne' : 'suspendedMany', { list });
}

export interface RegistrationInput {
  name: string; description: string; repoUrl: string; visibility: 'public' | 'private';
  /** '' for the personal space. */
  organizationId: string;
  /** How a private repository is cloned: a personal token, or one of the organization's credentials. */
  access: 'token' | 'credential';
  token: string;
  credentialId: string;
  /**
   * BR-ACC-09: who owns an organization workspace ('' = the caller, allowed only when they are an owner; an Admin must
   * choose an owner) and who manages it first. An Owner answers that on purpose, themselves included, because owning the
   * workspace does not open it (BR-ACC-12): '' = not answered yet, NO_MANAGER = nobody for now.
   */
  ownerUserId?: string;
  pmUserId?: string;
  /** The caller's role in the chosen organization. */
  myRole?: OrganizationRole;
}

/** The answer "nobody for now" to who manages a new workspace. */
export const NO_MANAGER = 'none';

/**
 * The POST /projects body for the form, or the first problem with it. Mirrors the server: a credential needs an
 * organization, a private repository needs a token or a credential, and never both.
 */
export function buildRegistration(input: RegistrationInput): { body: Record<string, string> } | { problem: string } {
  if (!input.name.trim() || !input.repoUrl.trim()) return { problem: hx('nameAndUrl') };
  const body: Record<string, string> = { name: input.name.trim(), description: input.description.trim(), repoUrl: input.repoUrl.trim(), visibility: input.visibility };
  if (input.organizationId) {
    body.organizationId = input.organizationId;
    const owner = input.ownerUserId?.trim() ?? '';
    if (!owner && input.myRole && input.myRole !== 'owner') return { problem: hx('chooseOwner') };
    if (owner) body.ownerUserId = owner;
    const manager = input.pmUserId?.trim() ?? '';
    if (input.pmUserId !== undefined && !manager && input.myRole === 'owner') return { problem: hx('chooseManager') };
    if (manager && manager !== NO_MANAGER) body.pmUserId = manager;
  }
  if (input.visibility === 'private') {
    if (input.organizationId && input.access === 'credential') {
      if (!input.credentialId) return { problem: hx('chooseCredential') };
      body.credentialId = input.credentialId;
    } else {
      if (!input.token.trim()) return { problem: hx('tokenRequired') };
      body.token = input.token.trim();
    }
  }
  return { body };
}
