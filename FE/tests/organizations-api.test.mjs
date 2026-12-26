import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMember, buildRegistration, checkCredentialName, checkEmail, checkOrganizationName, checkToken, createCredential, isLastOwner,
  answerInvitation, listCredentials, listMyInvitations, listOrganizations, memberActions, removeMember, workspaceSpaces,
  assignProjectManager, can, listOrganizationProjects, managerCandidates, managesProject, NO_MANAGER, unassignProjectManager, ownerCandidates, reactivateMember, suspendMember, suspensionAction,
  transferProjectOwnership,
} from '../src/features/organizations-api.ts';
import { mockGlobal } from './mock-global.mjs';
Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: undefined });
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: undefined });
function storage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
const signedIn = t => {
  mockGlobal(t, 'sessionStorage', storage({ accessToken: 'token' }));
  mockGlobal(t, 'localStorage', storage());
};
const member = (id, role, userId = `u-${id}`) => ({ id, userId, name: id, email: `${id}@x.test`, role, createdAt: null });

test('form checks match the server limits', () => {
  assert.equal(checkOrganizationName(' A '), 'Use 2 to 100 characters.');
  assert.equal(checkOrganizationName('Acme'), null);
  assert.equal(checkEmail('nope'), 'Enter a valid email address.');
  assert.equal(checkEmail(' a@b.co '), null);
  assert.equal(checkCredentialName(''), 'Use 1 to 80 characters.');
  assert.equal(checkToken('short'), 'Use 8 to 1024 characters.');
  assert.equal(checkToken('ghp_abc def'), 'A token has no spaces.');
  assert.equal(checkToken('ghp_1234567890'), null);
});

test('the last owner can be neither demoted nor removed, and cannot leave', () => {
  const owner = member('o', 'owner', 'me'), m = member('m', 'member');
  const members = [owner, m];
  assert.equal(isLastOwner(members, owner), true);
  assert.deepEqual(memberActions(members, owner, { userId: 'me', role: 'owner' }), {
    changeRole: false, remove: false, leave: false, reason: 'An organization needs at least one owner. Make someone else an owner first.',
  });
  assert.deepEqual(memberActions(members, m, { userId: 'me', role: 'owner' }), { changeRole: true, remove: true, leave: false });
});

test('a member can only leave; an owner with a co-owner can leave but not change their own role (BR-ACC-05)', () => {
  const a = member('a', 'owner', 'me'), b = member('b', 'owner'), c = member('c', 'member', 'c-user');
  const members = [a, b, c];
  assert.deepEqual(memberActions(members, c, { userId: 'c-user', role: 'member' }), { changeRole: false, remove: false, leave: true });
  assert.deepEqual(memberActions(members, b, { userId: 'c-user', role: 'member' }), { changeRole: false, remove: false, leave: false });
  assert.deepEqual(memberActions(members, a, { userId: 'me', role: 'owner' }), { changeRole: false, remove: false, leave: true });
  assert.deepEqual(memberActions(members, b, { userId: 'me', role: 'owner' }), { changeRole: true, remove: true, leave: false });
});

test('an admin removes members only and changes no role', () => {
  const o = member('o', 'owner'), ad = member('ad', 'admin', 'me'), ad2 = member('ad2', 'admin'), mm = member('mm', 'member');
  const members = [o, ad, ad2, mm];
  assert.deepEqual(memberActions(members, mm, { userId: 'me', role: 'admin' }), { changeRole: false, remove: true, leave: false });
  assert.deepEqual(memberActions(members, ad2, { userId: 'me', role: 'admin' }), { changeRole: false, remove: false, leave: false });
  assert.deepEqual(memberActions(members, o, { userId: 'me', role: 'admin' }), {
    changeRole: false, remove: false, leave: false, reason: 'An organization needs at least one owner. Make someone else an owner first.',
  });
  assert.deepEqual(memberActions(members, ad, { userId: 'me', role: 'admin' }), { changeRole: false, remove: false, leave: true });
});

test('new workspaces go to the personal space or an organization the account owns', () => {
  const orgs = [
    { id: 'z', name: 'Zeta', description: '', myRole: 'owner', memberCount: 1, createdAt: null },
    { id: 'm', name: 'Member Only', description: '', myRole: 'member', memberCount: 3, createdAt: null },
    { id: 'a', name: 'Acme', description: '', myRole: 'owner', memberCount: 2, createdAt: null },
  ];
  assert.deepEqual(workspaceSpaces(orgs), [{ value: '', label: 'Personal space' }, { value: 'a', label: 'Acme' }, { value: 'z', label: 'Zeta' }]);
});

test('the registration body follows the server rules for tokens and credentials', () => {
  const base = { name: ' Shop ', description: '', repoUrl: 'https://github.com/a/b', visibility: 'public', organizationId: '', access: 'token', token: '', credentialId: '' };
  assert.deepEqual(buildRegistration(base), { body: { name: 'Shop', description: '', repoUrl: 'https://github.com/a/b', visibility: 'public' } });
  assert.deepEqual(buildRegistration({ ...base, name: '' }), { problem: 'Workspace name and repository URL are required.' });
  assert.match(buildRegistration({ ...base, visibility: 'private' }).problem, /personal access token/);
  assert.equal(buildRegistration({ ...base, visibility: 'private', token: ' ghp_x ' }).body.token, 'ghp_x');
  // A credential is only for organization workspaces, and replaces the token.
  const org = { ...base, visibility: 'private', organizationId: 'o1', access: 'credential', token: 'leftover' };
  assert.match(buildRegistration(org).problem, /Choose one of the organization/);
  assert.deepEqual(buildRegistration({ ...org, credentialId: 'c1' }).body, { name: 'Shop', description: '', repoUrl: 'https://github.com/a/b', visibility: 'private', organizationId: 'o1', credentialId: 'c1' });
  assert.equal(buildRegistration({ ...base, visibility: 'private', access: 'credential', credentialId: 'c1', token: 'ghp_y' }).body.credentialId, undefined, 'personal space ignores credentials');
  // A public organization workspace needs neither.
  assert.deepEqual(buildRegistration({ ...base, organizationId: 'o1', access: 'credential', credentialId: 'c1' }).body.credentialId, undefined);
});

test('API calls use the organization routes and read their envelopes', async t => {
  signedIn(t);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(`${options.method ?? 'GET'} ${new URL(url).pathname}${options.body ? ' ' + options.body : ''}`);
    if (url.endsWith('/organizations')) return Response.json({ success: true, data: { organizations: [{ id: 'o1', name: 'Acme', myRole: 'owner', memberCount: 2 }] } });
    if (url.endsWith('/members') && options.method === 'POST') return Response.json({ success: true, data: { member: { id: 'm9', userId: 'u9', name: 'Lan', email: 'lan@x.test', role: 'member' } } });
    if (url.endsWith('/credentials') && options.method === 'POST') return Response.json({ success: true, data: { credential: { id: 'c1', name: 'CI', provider: 'github', last4: 'abcd', usedBy: 0 } } });
    if (url.endsWith('/credentials')) return Response.json({ success: true, data: { credentials: [{ id: 'c1', name: 'CI', provider: 'weird', last4: 'abcd', usedBy: 2 }] } });
    return Response.json({ success: true, data: { removedProjectMemberships: 3 } });
  });
  assert.equal((await listOrganizations())[0].myRole, 'owner');
  assert.equal((await addMember('o1', { email: 'lan@x.test', role: 'member' })).name, 'Lan');
  const created = await createCredential('o1', { name: 'CI', provider: 'github', token: 'ghp_secret123' });
  assert.equal(created.last4, 'abcd');
  assert.equal('token' in created, false, 'the token never comes back');
  assert.equal((await listCredentials('o1'))[0].provider, 'other', 'unknown providers are shown as Other');
  assert.deepEqual(await removeMember('o1', 'm9'), { removedProjectMemberships: 3, cancelledInvitations: 0 }, 'an older server that does not report invitations reads as none');
  assert.deepEqual(calls.map(c => c.split(' ').slice(0, 2).join(' ')), [
    'GET /api/organizations', 'POST /api/organizations/o1/members', 'POST /api/organizations/o1/credentials',
    'GET /api/organizations/o1/credentials', 'DELETE /api/organizations/o1/members/m9',
  ]);
});

test('server problems surface with their message', async t => {
  signedIn(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: false, error: { code: 'NOT_FOUND', message: 'No account uses this email. Ask the person to register first.' } }, { status: 404 }));
  await assert.rejects(addMember('o1', { email: 'x@y.co', role: 'member' }), /Ask the person to register first/);
});

test('an invited owner does not count as the organization owner, and invitations are read and answered (UC-28)', async t => {
  const owner = { id: 'a', userId: 'a', name: 'A', email: 'a@x', role: 'owner', status: 'active', createdAt: null };
  const invitedOwner = { id: 'b', userId: 'b', name: 'B', email: 'b@x', role: 'owner', status: 'invited', createdAt: null };
  assert.equal(isLastOwner([owner, invitedOwner], owner), true);
  assert.equal(isLastOwner([owner, invitedOwner], invitedOwner), false);

  signedIn(t);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    calls.push(`${options.method ?? 'GET'} ${url}`);
    if (String(url).endsWith('/organizations/invitations')) {
      return Response.json({ success: true, data: { invitations: [{ organizationId: 'o1', organizationName: 'Acme', role: 'member', invitedBy: 'Olivia', invitedAt: '2026-11-14T00:00:00Z' }] } });
    }
    return Response.json({ success: true, data: {} });
  });
  const [inv] = await listMyInvitations();
  assert.deepEqual(inv, { organizationId: 'o1', organizationName: 'Acme', role: 'member', invitedBy: 'Olivia', invitedAt: '2026-11-14T00:00:00Z', workspaces: [] });
  await answerInvitation('o1', true);
  await answerInvitation('o1', false);
  assert.ok(calls.some(c => c.startsWith('POST') && c.endsWith('/organizations/o1/invitation/accept')));
  assert.ok(calls.some(c => c.startsWith('POST') && c.endsWith('/organizations/o1/invitation/decline')));
});

// ── N5: one invitation for the organization and its workspaces ───────────────
import { invitableWorkspaces } from '../src/features/organizations-api.ts';

test('N5: an invitation lists the workspaces it opens, and accepting says which were joined', async (t) => {
  signedIn(t);
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    if (options.body) sent.push(JSON.parse(options.body));
    if (String(url).endsWith('/organizations/invitations')) {
      return Response.json({ success: true, data: { invitations: [{ organizationId: 'o1', organizationName: 'Acme', role: 'member', invitedBy: 'Olivia', invitedAt: null,
        workspaces: [{ projectId: 'api', name: 'acme-api', role: 'project-maintainer', pathTitle: 'First week' }, { projectId: 'cli', name: 'acme-cli', role: 'odd', pathTitle: '' }, { name: 'no id' }] }] } });
    }
    if (String(url).endsWith('/invitation/accept')) return Response.json({ success: true, data: { organization: {}, workspaceIds: ['api', 7, ''] } });
    if (String(url).endsWith('/members')) return Response.json({ success: true, data: { member: { id: 'm', userId: 'u', status: 'invited', workspaces: [{ projectId: 'api', role: 'developer-analyst' }] } } });
    return Response.json({ success: true, data: {} });
  });
  const [inv] = await listMyInvitations();
  assert.deepEqual(inv.workspaces, [
    { projectId: 'api', name: 'acme-api', role: 'project-maintainer', pathTitle: 'First week' },
    { projectId: 'cli', name: 'acme-cli', role: 'developer-analyst', pathTitle: null },
  ]);
  assert.deepEqual(await answerInvitation('o1', true), { workspaceIds: ['api'] });
  assert.deepEqual(await answerInvitation('o1', false), { workspaceIds: [] });
  const added = await addMember('o1', { email: 'n@x.io', role: 'member', workspaces: [{ projectId: 'api', role: 'developer-analyst', pathId: 'p1' }] });
  assert.deepEqual(added.workspaceIds, ['api']);
  assert.deepEqual(sent.at(-1).workspaces, [{ projectId: 'api', role: 'developer-analyst', pathId: 'p1' }]);
});

test('N5: an owner may open every workspace; anyone else only those they own or manage', () => {
  const p = (id, owner, managers = []) => ({ id, name: id, status: 'ready', createdAt: null, owner: { userId: owner, name: owner }, managers: managers.map(userId => ({ userId, name: userId })) });
  const projects = [p('zeta', 'o'), p('beta', 'o', ['adam']), p('alpha', 'adam')];
  assert.deepEqual(invitableWorkspaces(projects, { userId: 'olivia', role: 'owner' }).map(x => x.id), ['alpha', 'beta', 'zeta']);
  assert.deepEqual(invitableWorkspaces(projects, { userId: 'adam', role: 'admin' }).map(x => x.id), ['alpha', 'beta']);
  assert.deepEqual(invitableWorkspaces(projects, { userId: 'nina', role: 'member' }), []);
});

// ── RF-14: a suspended organization, as its members see it ───────────────────
import { listOrganizations as listOrgs, suspensionNotice, workspaceSpaces as spaces } from '../src/features/organizations-api.ts';

test('a suspended organization is read as such, explained once, and offered no new workspace', async (t) => {
  mockGlobal(t, 'sessionStorage', { getItem: k => (k === 'accessToken' ? 'token' : null), setItem() {}, removeItem() {} });
  mockGlobal(t, 'localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, data: { organizations: [
    { id: 'a', name: 'Acme', myRole: 'owner', memberCount: 4, suspension: { at: '2026-11-16T06:36:51Z', by: 'admin', reason: 'Security review' } },
    { id: 'b', name: 'Beta', myRole: 'owner', memberCount: 1, suspension: null },
  ] } }));
  const orgs = await listOrgs();
  assert.deepEqual(orgs.map(o => [o.name, o.suspension?.reason ?? null]), [['Acme', 'Security review'], ['Beta', null]]);
  assert.match(suspensionNotice(orgs), /^Acme is suspended by a System Administrator\..*nothing was deleted/);
  assert.equal(suspensionNotice(orgs.filter(o => o.id === 'b')), null);
  assert.match(suspensionNotice([{ ...orgs[0], name: 'Zeta' }, orgs[0]]), /^Acme and Zeta are suspended/);
  assert.deepEqual(spaces(orgs).map(s => s.label), ['Personal space', 'Beta'], 'no new workspace in a suspended organization');
});

// ── A1/A2/A3: workspaces of an organization, owners chosen at creation, suspensions ──

test('myActions come from the server, or from the role for an older server, and only org:read while suspended', async t => {
  signedIn(t);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, data: { organizations: [
    { id: 'a', name: 'A', myRole: 'admin', myActions: ['org:read', 'org:projects', 'bogus'] },
    { id: 'b', name: 'B', myRole: 'admin' },
    { id: 'c', name: 'C', myRole: 'owner', myActions: ['org:read', 'org:owner'], suspension: { at: null, reason: 'x' } },
  ] } }));
  const [a, b, c] = await listOrganizations();
  assert.deepEqual(a.myActions, ['org:read', 'org:projects'], 'unknown actions are dropped');
  assert.ok(can(b, 'org:members') && can(b, 'org:projects') && !can(b, 'org:roles') && !can(b, 'org:owner'));
  assert.deepEqual(c.myActions, ['org:read']);
  assert.deepEqual(workspaceSpaces([a, b, c]).map(x => x.value), ['', 'a', 'b'], 'Admins add workspaces too; a suspended organization takes none');
});

test('suspensionAction: Owners act on anyone but themselves and the last owner, Admins on Members only', () => {
  const owner = { ...member('o', 'owner', 'me'), status: 'active' };
  const other = { ...member('o2', 'owner'), status: 'active' };
  const admin = { ...member('a', 'admin', 'adm'), status: 'active' };
  const mem = { ...member('m', 'member'), status: 'active' };
  const off = { ...member('s', 'member'), status: 'suspended' };
  const inv = { ...member('i', 'member'), status: 'invited' };
  const all = [owner, other, admin, mem, off, inv];
  assert.equal(suspensionAction(all, owner, { userId: 'me', role: 'owner' }), null, 'not yourself');
  assert.equal(suspensionAction(all, other, { userId: 'me', role: 'owner' }), 'suspend');
  assert.equal(suspensionAction([owner, admin], owner, { userId: 'adm', role: 'admin' }), null);
  assert.equal(suspensionAction(all, admin, { userId: 'me', role: 'owner' }), 'suspend');
  assert.equal(suspensionAction(all, mem, { userId: 'adm', role: 'admin' }), 'suspend');
  assert.equal(suspensionAction(all, other, { userId: 'adm', role: 'admin' }), null, 'an Admin never acts on an Owner');
  assert.equal(suspensionAction(all, off, { userId: 'adm', role: 'admin' }), 'reactivate');
  assert.equal(suspensionAction(all, inv, { userId: 'me', role: 'owner' }), null, 'an invitation is withdrawn instead');
  assert.equal(suspensionAction(all, mem, { userId: 'x', role: 'member' }), null);
  const suspendedOwner = { ...member('o3', 'owner'), status: 'suspended' };
  assert.equal(isLastOwner([owner, suspendedOwner], owner), true, 'a suspended owner does not count');
  assert.equal(suspensionAction([owner, other], other, { userId: 'me', role: 'owner' }), 'suspend');
  assert.equal(suspensionAction([{ ...owner, userId: 'zz' }, { ...other, userId: 'me' }], { ...owner, userId: 'zz' }, { userId: 'me', role: 'owner' }), 'suspend');
});

test('managerCandidates and ownerCandidates: never current managers, invited or suspended people; the owner may be named (BR-ACC-12); an Admin never names themselves', () => {
  const people = [
    { ...member('o', 'owner', 'o'), status: 'active' }, { ...member('o2', 'owner', 'o2'), status: 'active' },
    { ...member('adm', 'admin', 'adm'), status: 'active' }, { ...member('m', 'member', 'm'), status: 'active' },
    { ...member('pm', 'member', 'pm'), status: 'active' }, { ...member('s', 'member', 's'), status: 'suspended' },
    { ...member('i', 'owner', 'i'), status: 'invited' },
  ];
  const project = { id: 'p', name: 'P', status: '', createdAt: null, owner: { userId: 'o', name: 'o' }, managers: [{ userId: 'pm', name: 'pm' }] };
  assert.deepEqual(managerCandidates(people, project, { userId: 'adm', role: 'admin' }).map(x => x.userId), ['o', 'o2', 'm']);
  assert.deepEqual(managerCandidates(people, project, { userId: 'o2', role: 'owner' }).map(x => x.userId), ['o', 'o2', 'adm', 'm']);
  assert.deepEqual(ownerCandidates(people, project).map(x => x.userId), ['o2']);
});

test('buildRegistration: an Admin must choose an owner for an organization workspace; owner and manager are sent', () => {
  const base = { name: 'Shop', description: '', repoUrl: 'https://github.com/a/b', visibility: 'public', organizationId: 'o1', access: 'token', token: '', credentialId: '' };
  assert.match(buildRegistration({ ...base, myRole: 'admin' }).problem, /Choose an owner/);
  assert.deepEqual(buildRegistration({ ...base, myRole: 'admin', ownerUserId: 'own', pmUserId: 'pm' }).body,
    { name: 'Shop', description: '', repoUrl: 'https://github.com/a/b', visibility: 'public', organizationId: 'o1', ownerUserId: 'own', pmUserId: 'pm' });
  assert.equal(buildRegistration({ ...base, myRole: 'owner' }).body.ownerUserId, undefined, 'an Owner owns it by default');
  assert.equal(buildRegistration({ ...base, organizationId: '', ownerUserId: 'own', pmUserId: 'pm', myRole: 'admin' }).body.ownerUserId, undefined, 'a personal workspace ignores them');
});

test('buildRegistration: an Owner says who manages the workspace: someone, themselves, or nobody for now (BR-ACC-12)', () => {
  const base = { name: 'Shop', description: '', repoUrl: 'https://github.com/a/b', visibility: 'public', organizationId: 'o1', access: 'token', token: '', credentialId: '', myRole: 'owner', ownerUserId: '' };
  assert.match(buildRegistration({ ...base, pmUserId: '' }).problem, /Choose who manages/);
  assert.equal(buildRegistration({ ...base, pmUserId: 'me' }).body.pmUserId, 'me');
  assert.equal('pmUserId' in buildRegistration({ ...base, pmUserId: NO_MANAGER }).body, false);
  assert.equal('problem' in buildRegistration({ ...base, organizationId: '', pmUserId: '' }), false, 'a personal workspace is not asked');
  assert.equal('problem' in buildRegistration({ ...base, myRole: 'admin', ownerUserId: 'o', pmUserId: '' }), false, 'an Admin may leave it to the owner');
});

test('workspace and suspension calls use their routes and read their envelopes', async t => {
  signedIn(t);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(`${options.method ?? 'GET'} ${new URL(url).pathname}${options.body ? ' ' + options.body : ''}`);
    if (url.endsWith('/projects')) return Response.json({ success: true, data: { projects: [{ id: 'p1', name: 'Core', status: 'COMPLETED', owner: { userId: 'o', name: 'Olivia' }, managers: [{ userId: 'm', name: 'Mia' }] }] } });
    if (url.endsWith('/suspend')) return Response.json({ success: true, data: { member: { id: 'm1', userId: 'u', name: 'Lan', role: 'member', status: 'suspended' } } });
    if (url.endsWith('/reactivate')) return Response.json({ success: true, data: { member: { id: 'm1', userId: 'u', name: 'Lan', role: 'member', status: 'active' } } });
    return Response.json({ success: true, data: {} });
  });
  const [p] = await listOrganizationProjects('o1');
  assert.deepEqual(p.owner, { userId: 'o', name: 'Olivia' });
  assert.deepEqual([managesProject(p, 'm'), managesProject(p, 'o')], [true, false], 'owning a workspace is not managing it');
  assert.deepEqual(p.managers, [{ userId: 'm', name: 'Mia' }]);
  assert.equal((await suspendMember('o1', 'm1')).status, 'suspended');
  assert.equal((await reactivateMember('o1', 'm1')).status, 'active');
  await assignProjectManager('o1', 'p1', 'm');
  await unassignProjectManager('o1', 'p1', 'm');
  await transferProjectOwnership('o1', 'p1', 'o2');
  assert.deepEqual(calls.map(c => c.replace(/^(\w+) \/api/, '$1 ')), [
    'GET /organizations/o1/projects',
    'POST /organizations/o1/members/m1/suspend',
    'POST /organizations/o1/members/m1/reactivate',
    'PUT /organizations/o1/projects/p1/manager {"pmUserId":"m"}',
    'DELETE /organizations/o1/projects/p1/manager/m',
    'PUT /organizations/o1/projects/p1/owner {"ownerUserId":"o2"}',
  ]);
});
