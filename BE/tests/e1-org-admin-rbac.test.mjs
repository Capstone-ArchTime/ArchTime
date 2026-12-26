// E1 (design 03/04/17): the Organization Admin role, OrganizationAccessPolicy and the privilege-escalation rules
// BR-ACC-01/02/05/09/10/11, with the negative cases RB-N of design 04 §6 that belong to this epic.
import { ownedOrganization } from "./organization-fakes.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { UserRole } from "../src/domain/entities/User.ts";
import { RepoVisibility, ProjectStatus } from "../src/domain/entities/Project.ts";
import { MemberStatus, ProjectMemberRole } from "../src/domain/entities/ProjectMember.ts";
import { OrganizationRole } from "../src/domain/entities/Organization.ts";
import { OrganizationUseCases } from "../src/application/use-cases/organizations/OrganizationUseCases.ts";
import { OrganizationCredentialUseCases } from "../src/application/use-cases/organizations/OrganizationCredentialUseCases.ts";
import { RegisterProjectUseCase } from "../src/application/use-cases/projects/RegisterProjectUseCase.ts";
import { TransferProjectUseCase } from "../src/application/use-cases/projects/TransferProjectUseCase.ts";
import { InviteProjectMemberUseCase } from "../src/application/use-cases/members/InviteProjectMemberUseCase.ts";
import { UpdateProjectMemberRoleUseCase } from "../src/application/use-cases/members/UpdateProjectMemberRoleUseCase.ts";
import { ProjectAccessPolicy } from "../src/application/services/ProjectAccessPolicy.ts";
import { organizationActionsOf } from "../src/application/services/OrganizationAccessPolicy.ts";
import { miningOverviewMetadataView, projectMetadataView } from "../src/application/services/metadataView.ts";
import { AppError } from "../src/shared/errors/AppError.ts";

const fails = (status, code) => (err) => err instanceof AppError && err.statusCode === status && (!code || err.code === code);
let seq = 0;
const nextId = (p) => `${p}${++seq}`;

/** Owner "olivia", Admin "adam", Members "mia" and "max", a second Admin "ada", outsider "zed", platform admin "root". */
async function world() {
  const users = [
    { id: "olivia", name: "Olivia Owner", email: "olivia@acme.io" },
    { id: "adam", name: "Adam Admin", email: "adam@acme.io" },
    { id: "ada", name: "Ada Admin", email: "ada@acme.io" },
    { id: "mia", name: "Mia Member", email: "mia@acme.io" },
    { id: "max", name: "Max Member", email: "max@acme.io" },
    { id: "nina", name: "Nina New", email: "nina@acme.io" },
    { id: "zed", name: "Zed Outsider", email: "zed@else.io" },
    { id: "root", name: "Root Operator", email: "root@archtime.io" },
  ];
  const orgs = [];
  const orgMembers = [];
  const projects = [];
  const projectMembers = [];
  const credentials = [];
  const live = (m) => m.status !== "invited" && m.status !== "suspended";
  const invited = (m) => m.status === "invited";

  const organizations = {
    async create(d) { const o = { id: nextId("org"), ...d, createdAt: new Date(), updatedAt: new Date() }; orgs.push(o); return o; },
    async findById(id) { return orgs.find((o) => o.id === id) ?? null; },
    async findByIds(ids) { return orgs.filter((o) => ids.includes(o.id)); },
    async update(id, patch) { const o = orgs.find((x) => x.id === id); if (!o) return null; Object.assign(o, patch); return o; },
    async addMember(d) { const m = { id: nextId("om"), createdAt: new Date(), ...d }; orgMembers.push(m); return m; },
    async findMember(organizationId, userId) { return orgMembers.find((m) => m.organizationId === organizationId && m.userId === userId && live(m)) ?? null; },
    async findMemberOrInvitation(organizationId, userId) { return orgMembers.find((m) => m.organizationId === organizationId && m.userId === userId) ?? null; },
    async listInvited(organizationId) { return orgMembers.filter((m) => m.organizationId === organizationId && invited(m)); },
    async listSuspended(organizationId) { return orgMembers.filter((m) => m.organizationId === organizationId && m.status === "suspended"); },
    async setMemberStatus(id, from, to) {
      const m = orgMembers.find((x) => x.id === id && (from === "active" ? x.status !== "invited" && x.status !== "suspended" : x.status === from));
      if (m) m.status = to;
      return m ?? null;
    },
    async listInvitationsOfUser(userId) { return orgMembers.filter((m) => m.userId === userId && invited(m)); },
    async activateMember(id) { const m = orgMembers.find((x) => x.id === id && invited(x)); if (m) m.status = "active"; return m ?? null; },
    async findMemberById(organizationId, id) { return orgMembers.find((m) => m.organizationId === organizationId && m.id === id) ?? null; },
    async listMembers(organizationId) { return orgMembers.filter((m) => m.organizationId === organizationId && live(m)); },
    async listMembershipsOfUser(userId) { return orgMembers.filter((m) => m.userId === userId && live(m)); },
    async updateMemberRole(id, role) { const m = orgMembers.find((x) => x.id === id); if (m) m.role = role; return m ?? null; },
    async removeMember(id) { const i = orgMembers.findIndex((m) => m.id === id); if (i < 0) return false; orgMembers.splice(i, 1); return true; },
    async countOwners(organizationId) { return orgMembers.filter((m) => m.organizationId === organizationId && m.role === OrganizationRole.OWNER && live(m)).length; },
  };
  const projectRepo = {
    async create(d) { const p = { id: nextId("p"), ...d, createdAt: new Date(), updatedAt: new Date() }; projects.push(p); return p; },
    async findById(id) { return projects.find((p) => p.id === id) ?? null; },
    async findByIds(ids) { return projects.filter((p) => ids.includes(p.id)); },
    async findByUserId(userId) { return projects.filter((p) => p.userId === userId && !p.organizationId); },
    async findByOrganizationId(organizationId) { return projects.filter((p) => p.organizationId === organizationId); },
    async countByCredentialId(credentialId) { return projects.filter((p) => p.credentialId === credentialId).length; },
    async delete(id) { const i = projects.findIndex((p) => p.id === id); if (i < 0) return false; projects.splice(i, 1); return true; },
    async changeOwner(id, organizationId, from, to) { const p = projects.find((x) => x.id === id && x.organizationId === organizationId && x.userId === from); if (!p) return null; p.userId = to; return p; },
    async moveToOrganization(id, ownerId, organizationId) { const p = projects.find((x) => x.id === id && x.userId === ownerId); if (!p) return null; p.organizationId = organizationId; return p; },
  };
  const memberRepo = {
    async addMember(d) { const m = { id: nextId("pm"), ...d }; projectMembers.push(m); return m; },
    async findByProjectAndUserId(projectId, userId) { return projectMembers.find((m) => m.projectId === projectId && m.userId === userId) ?? null; },
    async findByProjectAndEmail(projectId, email) { return projectMembers.find((m) => m.projectId === projectId && m.email === email) ?? null; },
    async findByProjectId(projectId) { return projectMembers.filter((m) => m.projectId === projectId); },
    async findByUserId(userId) { return projectMembers.filter((m) => m.userId === userId); },
    async updateRole(id, role) { const m = projectMembers.find((x) => x.id === id); if (m) m.role = role; return m ?? null; },
    async setOwnershipGrant(id, state) {
      const m = projectMembers.find((x) => x.id === id);
      if (!m) return null;
      m.role = state.role;
      if (state.ownershipGrant) m.ownershipGrant = true; else delete m.ownershipGrant;
      if (state.roleBeforeOwnership) m.roleBeforeOwnership = state.roleBeforeOwnership; else delete m.roleBeforeOwnership;
      if (state.invitedBy) m.invitedBy = state.invitedBy;
      return m;
    },
    async delete(id) { const i = projectMembers.findIndex((m) => m.id === id); if (i < 0) return false; projectMembers.splice(i, 1); return true; },
    async deleteByUserInProjects(userId, projectIds) {
      const before = projectMembers.length;
      for (let i = projectMembers.length - 1; i >= 0; i--) {
        if (projectMembers[i].userId === userId && projectIds.includes(projectMembers[i].projectId)) projectMembers.splice(i, 1);
      }
      return before - projectMembers.length;
    },
  };
  const userRepo = {
    async findById(id) { return users.find((u) => u.id === id) ?? null; },
    async findByEmail(email) { return users.find((u) => u.email === email) ?? null; },
  };
  const credentialRepo = {
    async create(d) { const c = { id: nextId("cred"), organizationId: d.organizationId, name: d.name, provider: d.provider, last4: d.secret.slice(-4), createdBy: d.createdBy }; credentials.push(c); return c; },
    async findById(organizationId, id) { return credentials.find((x) => x.organizationId === organizationId && x.id === id) ?? null; },
    async list(organizationId) { return credentials.filter((c) => c.organizationId === organizationId); },
    async rotate() { return null; },
    async delete(organizationId, id) { const i = credentials.findIndex((c) => c.organizationId === organizationId && c.id === id); if (i < 0) return false; credentials.splice(i, 1); return true; },
  };

  const orgUC = new OrganizationUseCases(organizations, userRepo, projectRepo, memberRepo);
  const credUC = new OrganizationCredentialUseCases(orgUC, credentialRepo, projectRepo);
  const register = new RegisterProjectUseCase(projectRepo, memberRepo, userRepo, {
    requireProjectCreator: (o, u) => orgUC.requireAction(o, u, "org:projects"),
    activeMembership: (o, u) => orgUC.activeMembership(o, u),
    requireCredential: (o, c) => credUC.requireCredential(o, c),
  });
  const policy = new ProjectAccessPolicy(projectRepo, memberRepo, organizations);

  const org = await ownedOrganization(organizations, { userId: "olivia", name: "Acme" });
  const join = async (userId, role) => {
    const email = users.find((u) => u.id === userId).email;
    const invited = await orgUC.addMember({ organizationId: org.id, userId: "olivia", email, role });
    await orgUC.respondToInvitation({ organizationId: org.id, userId, accept: true });
    return invited;
  };
  await join("adam", "admin");
  await join("ada", "admin");
  await join("mia", "member");
  await join("max", "member");
  const memberOf = (userId) => orgMembers.find((m) => m.organizationId === org.id && m.userId === userId);
  const ownerProject = await register.execute({ name: "core", repoUrl: "https://github.com/acme/core", visibility: RepoVisibility.PUBLIC, userId: "olivia", organizationId: org.id });
  return { org, orgs, orgMembers, projects, projectMembers, organizations, projectRepo, memberRepo, userRepo, orgUC, credUC, register, policy, memberOf, ownerProject };
}

const as = (userId, role = UserRole.USER) => ({ userId, role });
const actions = async (w, projectId, user) => [...(await w.policy.accessTo(projectId, user)).access.actions].sort().join(",");
const newOrgProject = (w, userId, extra = {}) => w.register.execute({
  name: `p${++seq}`, repoUrl: `https://github.com/acme/repo${seq}`, visibility: RepoVisibility.PUBLIC, userId, organizationId: w.org.id, ...extra,
});

// ── the policy itself ────────────────────────────────────────────────────────

test("OrganizationAccessPolicy: Owner has every action, Admin the day-to-day ones, Member reads only (design 04 §2.2)", () => {
  const sorted = (role) => [...organizationActionsOf(role)].sort().join(",");
  assert.equal(sorted(OrganizationRole.OWNER), "org:audit,org:billing,org:credentials,org:members,org:owner,org:projects,org:read,org:reports,org:roles,org:units");
  assert.equal(sorted(OrganizationRole.ADMIN), "org:audit,org:credentials,org:members,org:projects,org:read,org:reports,org:units");
  assert.equal(sorted(OrganizationRole.MEMBER), "org:read");
  assert.equal(sorted("future-role"), "org:read", "an unknown role gets read only");
});

test("Organization summary carries myActions for the client to show or hide controls", async () => {
  const w = await world();
  assert.ok((await w.orgUC.get(w.org.id, "adam")).myActions.includes("org:members"));
  assert.ok(!(await w.orgUC.get(w.org.id, "adam")).myActions.includes("org:billing"));
  assert.deepEqual((await w.orgUC.get(w.org.id, "mia")).myActions, ["org:read"]);
  await assert.rejects(w.orgUC.get(w.org.id, "zed"), fails(404), "non-members cannot probe an organization");
});

// ── what an Admin may do ─────────────────────────────────────────────────────

test("Admin: invites, sees pending invitations and removes Members; edits the profile; manages credentials; reads reports", async () => {
  const w = await world();
  const invited = await w.orgUC.addMember({ organizationId: w.org.id, userId: "adam", email: "nina@acme.io" });
  assert.equal(invited.role, OrganizationRole.MEMBER);
  assert.ok((await w.orgUC.listMembers(w.org.id, "adam")).some((m) => m.userId === "nina" && m.status === "invited"));
  assert.ok(!(await w.orgUC.listMembers(w.org.id, "mia")).some((m) => m.status === "invited"), "a Member does not see invitations");
  await w.orgUC.removeMember({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("max").id });
  assert.equal(w.memberOf("max"), undefined);
  await w.orgUC.update({ organizationId: w.org.id, userId: "adam", description: "Run by Adam" });
  await w.credUC.create({ organizationId: w.org.id, userId: "adam", name: "ci", token: "ghp_abcdefghijklmnop1234" });
  assert.equal((await w.credUC.list(w.org.id, "adam")).length, 1);
  await w.orgUC.requireAction(w.org.id, "adam", "org:reports");
  await w.orgUC.requireAction(w.org.id, "adam", "org:audit");
});

test("RB-N01: an Admin cannot manage billing (org:billing is Owner only)", async () => {
  const w = await world();
  await assert.rejects(w.orgUC.requireAction(w.org.id, "adam", "org:billing"), fails(403));
  await w.orgUC.requireAction(w.org.id, "olivia", "org:billing");
});

test("RB-N02: an Admin cannot demote, remove or change an Owner, nor remove another Admin", async () => {
  const w = await world();
  await assert.rejects(w.orgUC.updateMemberRole({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("olivia").id, role: "member" }), fails(403));
  await assert.rejects(w.orgUC.removeMember({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("olivia").id }), fails(403));
  await assert.rejects(w.orgUC.removeMember({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("ada").id }), fails(403));
  assert.equal(w.memberOf("olivia").role, OrganizationRole.OWNER);
  assert.ok(w.memberOf("ada"));
});

test("RB-N24: an Admin cannot change their own role nor raise a Member to Admin; nobody changes their own role", async () => {
  const w = await world();
  await assert.rejects(w.orgUC.updateMemberRole({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("adam").id, role: "owner" }), fails(403));
  await assert.rejects(w.orgUC.updateMemberRole({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("mia").id, role: "admin" }), fails(403));
  await assert.rejects(w.orgUC.updateMemberRole({ organizationId: w.org.id, userId: "olivia", memberId: w.memberOf("olivia").id, role: "admin" }), fails(403, "SELF_GRANT_FORBIDDEN"));
  assert.equal(w.memberOf("adam").role, OrganizationRole.ADMIN);
  assert.equal(w.memberOf("mia").role, OrganizationRole.MEMBER);
  // The Owner may make a Member an Admin, and back.
  await w.orgUC.updateMemberRole({ organizationId: w.org.id, userId: "olivia", memberId: w.memberOf("mia").id, role: "admin" });
  assert.equal(w.memberOf("mia").role, OrganizationRole.ADMIN);
});

test("RB-N29: an Admin inviting with role admin (or owner) is refused and no invitation is stored", async () => {
  const w = await world();
  for (const role of ["admin", "owner"]) {
    await assert.rejects(w.orgUC.addMember({ organizationId: w.org.id, userId: "adam", email: "nina@acme.io", role }), fails(403));
  }
  assert.equal(w.orgMembers.find((m) => m.userId === "nina"), undefined);
  const byOwner = await w.orgUC.addMember({ organizationId: w.org.id, userId: "olivia", email: "nina@acme.io", role: "admin" });
  assert.equal(byOwner.role, OrganizationRole.ADMIN, "an Owner may invite an Admin");
});

test("RB-N14: the last Owner cannot be removed (409 LAST_OWNER)", async () => {
  const w = await world();
  await assert.rejects(w.orgUC.removeMember({ organizationId: w.org.id, userId: "olivia", memberId: w.memberOf("olivia").id }), fails(409, "LAST_OWNER"));
});

test("RB-N17: an invalid organization role is a 400 VALIDATION_ERROR", async () => {
  const w = await world();
  await assert.rejects(w.orgUC.addMember({ organizationId: w.org.id, userId: "olivia", email: "nina@acme.io", role: "superuser" }), fails(400, "VALIDATION_ERROR"));
  await assert.rejects(w.orgUC.updateMemberRole({ organizationId: w.org.id, userId: "olivia", memberId: w.memberOf("mia").id, role: "root" }), fails(400, "VALIDATION_ERROR"));
});

test("A Member cannot manage members, projects or credentials (403)", async () => {
  const w = await world();
  await assert.rejects(w.orgUC.addMember({ organizationId: w.org.id, userId: "mia", email: "nina@acme.io" }), fails(403));
  await assert.rejects(w.orgUC.removeMember({ organizationId: w.org.id, userId: "mia", memberId: w.memberOf("max").id }), fails(403));
  await assert.rejects(newOrgProject(w, "mia", { ownerUserId: "olivia" }), fails(403));
  await assert.rejects(w.credUC.list(w.org.id, "mia"), fails(403));
  // ...but may still leave on their own.
  await w.orgUC.removeMember({ organizationId: w.org.id, userId: "mia", memberId: w.memberOf("mia").id });
  assert.equal(w.memberOf("mia"), undefined);
});

test("A suspended organization refuses every Admin action but org:read (RF-14)", async () => {
  const w = await world();
  w.orgs[0].suspension = { at: new Date(), by: "root", reason: "test" };
  await assert.rejects(w.orgUC.addMember({ organizationId: w.org.id, userId: "adam", email: "nina@acme.io" }), fails(403));
  await assert.rejects(newOrgProject(w, "adam", { ownerUserId: "olivia" }), fails(403));
  await w.orgUC.get(w.org.id, "adam");
});

// ── projects: BR-ACC-09/02 and the metadata-only Admin ──────────────────────

test("RB-N28: an Admin creates an organization project for an Owner, is not added, and cannot read it right away", async () => {
  const w = await world();
  const project = await newOrgProject(w, "adam", { ownerUserId: "olivia", pmUserId: "mia" });
  assert.equal(project.userId, "olivia", "Project.userId is the chosen Org Owner");
  assert.equal(project.createdBy, "adam", "the creator is kept for the audit trail");
  assert.ok(!w.projectMembers.some((m) => m.projectId === project.id && m.userId === "adam"), "the Admin is not a project member");
  assert.ok(w.projectMembers.some((m) => m.projectId === project.id && m.userId === "mia" && m.role === ProjectMemberRole.MAINTAINER), "the first PM is set");
  assert.equal(await actions(w, project.id, as("adam")), "metadata");
  await assert.rejects(w.policy.require(project.id, as("adam"), "read"), fails(403), "RB-N03: metadata only, so read is a 403");
  assert.equal(await actions(w, project.id, as("mia")), "admin,metadata,propose,read,write");
});

test("BR-ACC-09: an Admin must choose an active Org Owner as the project's owner (422 OWNER_REQUIRED)", async () => {
  const w = await world();
  const before = w.projects.length;
  await assert.rejects(newOrgProject(w, "adam"), fails(422, "OWNER_REQUIRED"), "no owner chosen");
  await assert.rejects(newOrgProject(w, "adam", { ownerUserId: "adam" }), fails(422, "OWNER_REQUIRED"), "an Admin cannot own it");
  await assert.rejects(newOrgProject(w, "adam", { ownerUserId: "mia" }), fails(422, "OWNER_REQUIRED"), "a Member cannot own it");
  await assert.rejects(newOrgProject(w, "adam", { ownerUserId: "zed" }), fails(422, "OWNER_REQUIRED"), "an outsider cannot own it");
  assert.equal(w.projects.length, before, "nothing was stored");
});

test("RB-N22: an Admin cannot make themselves the manager, at creation or afterwards (403 SELF_GRANT_FORBIDDEN)", async () => {
  const w = await world();
  const before = w.projects.length;
  await assert.rejects(newOrgProject(w, "adam", { ownerUserId: "olivia", pmUserId: "adam" }), fails(403, "SELF_GRANT_FORBIDDEN"));
  assert.equal(w.projects.length, before, "nothing was stored");
  await assert.rejects(
    w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "adam", projectId: w.ownerProject.id, pmUserId: "adam" }),
    fails(403, "SELF_GRANT_FORBIDDEN"),
  );
  assert.equal(await actions(w, w.ownerProject.id, as("adam")), "metadata");
});

test("assignProjectManager: an Admin makes another active member the manager; outsiders and other organizations' projects are refused", async () => {
  const w = await world();
  const pm = await w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "adam", projectId: w.ownerProject.id, pmUserId: "max" });
  assert.equal(pm.role, ProjectMemberRole.MAINTAINER);
  assert.equal(pm.status, MemberStatus.ACTIVE);
  assert.equal(await actions(w, w.ownerProject.id, as("max")), "admin,metadata,propose,read,write");
  // A member already in the project is promoted rather than duplicated.
  w.projectMembers.push({ id: "pm-mia", projectId: w.ownerProject.id, userId: "mia", role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE });
  await w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "adam", projectId: w.ownerProject.id, pmUserId: "mia" });
  assert.equal(w.projectMembers.filter((m) => m.projectId === w.ownerProject.id && m.userId === "mia").length, 1);
  assert.equal(w.projectMembers.find((m) => m.id === "pm-mia").role, ProjectMemberRole.MAINTAINER);
  await assert.rejects(w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "adam", projectId: w.ownerProject.id, pmUserId: "zed" }), fails(400));
  await assert.rejects(w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "mia", projectId: w.ownerProject.id, pmUserId: "max" }), fails(403), "a Member has no org:projects");
  const other = await ownedOrganization(w.organizations, { userId: "zed", name: "Else" });
  const foreign = await w.register.execute({ name: "x", repoUrl: "https://github.com/else/x", visibility: RepoVisibility.PUBLIC, userId: "zed", organizationId: other.id });
  await assert.rejects(w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "adam", projectId: foreign.id, pmUserId: "max" }), fails(404));
});

test("An Owner creating a project owns it, without access to its content until named its manager (BR-ACC-12)", async () => {
  const w = await world();
  assert.equal(w.ownerProject.userId, "olivia");
  assert.equal(w.ownerProject.createdBy, "olivia");
  assert.ok(w.projectMembers.some((m) => m.projectId === w.ownerProject.id && m.userId === "olivia" && m.role === ProjectMemberRole.MAINTAINER));
  const self = await newOrgProject(w, "olivia", { pmUserId: "olivia" });
  assert.equal(w.projectMembers.filter((m) => m.projectId === self.id && m.userId === "olivia").length, 1, "owner and manager are one membership");
  assert.equal(await actions(w, w.ownerProject.id, as("olivia")), "metadata,owner", "created without a manager: she only administers it");
  assert.equal(await actions(w, self.id, as("olivia")), "admin,metadata,owner,propose,read,write", "she named herself manager while creating it");
});

test("RB-N04: an Org Member who is not a project member does not see an organization project (404)", async () => {
  const w = await world();
  await assert.rejects(w.policy.require(w.ownerProject.id, as("mia"), "metadata"), fails(404));
});

test("An Admin granted a project role by someone else gets the union of the two (design 04 §2.1)", async () => {
  const w = await world();
  await w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "olivia", projectId: w.ownerProject.id, pmUserId: "adam" });
  assert.equal(await actions(w, w.ownerProject.id, as("adam")), "admin,metadata,propose,read,write");
});

// ── project membership: BR-ACC-01 ────────────────────────────────────────────

test("RB-N21: nobody adds themselves to a workspace or changes their own role (403 SELF_GRANT_FORBIDDEN)", async () => {
  const w = await world();
  const invite = new InviteProjectMemberUseCase(w.memberRepo, w.projectRepo, w.userRepo, w.organizations);
  await assert.rejects(
    invite.execute({ projectId: w.ownerProject.id, email: "adam@acme.io", name: "Adam", role: ProjectMemberRole.MAINTAINER, invitedBy: "adam" }),
    fails(403, "SELF_GRANT_FORBIDDEN"),
  );
  assert.ok(!w.projectMembers.some((m) => m.projectId === w.ownerProject.id && m.userId === "adam"));
  // A manager cannot raise or change their own membership either.
  w.projectMembers.push({ id: "pm-max", projectId: w.ownerProject.id, userId: "max", role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE });
  const update = new UpdateProjectMemberRoleUseCase(w.memberRepo, w.projectRepo);
  await assert.rejects(update.execute("pm-max", ProjectMemberRole.MAINTAINER, w.ownerProject.id, "max"), fails(403, "SELF_GRANT_FORBIDDEN"));
  assert.equal(w.projectMembers.find((m) => m.id === "pm-max").role, ProjectMemberRole.MEMBER);
  // Granting someone else still works.
  await update.execute("pm-max", ProjectMemberRole.MAINTAINER, w.ownerProject.id, "olivia");
  assert.equal(w.projectMembers.find((m) => m.id === "pm-max").role, ProjectMemberRole.MAINTAINER);
});

test("RB-N30: an Admin cannot move a workspace into the organization (only an Org Owner can, BR-ACC-11)", async () => {
  const w = await world();
  const personal = await w.register.execute({ name: "mine", repoUrl: "https://github.com/adam/mine", visibility: RepoVisibility.PUBLIC, userId: "adam" });
  const transfer = new TransferProjectUseCase(w.projectRepo, w.organizations, w.memberRepo);
  await assert.rejects(transfer.execute({ projectId: personal.id, organizationId: w.org.id, userId: "adam" }), fails(403));
  const theirs = await w.register.execute({ name: "theirs", repoUrl: "https://github.com/mia/theirs", visibility: RepoVisibility.PUBLIC, userId: "mia" });
  await assert.rejects(transfer.execute({ projectId: theirs.id, organizationId: w.org.id, userId: "adam" }), fails(403), "nor someone else's");
});

// ── the platform operator: Q-03 ──────────────────────────────────────────────

test("RB-N11/RB-N12: a System Administrator sees only metadata, of organization and personal projects alike (Q-03)", async () => {
  const w = await world();
  const personal = await w.register.execute({ name: "private", repoUrl: "https://github.com/mia/private", visibility: RepoVisibility.PRIVATE, token: "t", userId: "mia" });
  const root = as("root", UserRole.SYSTEM_ADMINISTRATOR);
  for (const id of [w.ownerProject.id, personal.id]) {
    assert.equal(await actions(w, id, root), "metadata");
    await assert.rejects(w.policy.require(id, root, "read"), (e) => fails(403)(e) && /content/.test(e.message));
  }
  // Their own personal project works as for anyone.
  const own = await w.register.execute({ name: "ops", repoUrl: "https://github.com/root/ops", visibility: RepoVisibility.PRIVATE, token: "t", userId: "root" });
  assert.equal(await actions(w, own.id, root), "admin,metadata,owner,propose,read,write");
  // A public personal project stays readable, as for any signed-in user.
  const open = await w.register.execute({ name: "open", repoUrl: "https://github.com/mia/open", visibility: RepoVisibility.PUBLIC, userId: "mia" });
  assert.equal(await actions(w, open.id, root), "metadata,read");
  assert.equal(ProjectStatus.PENDING, w.projects.find((p) => p.id === own.id).status);
});

// ── review E1-20261213-01 cycle 1: regressions ───────────────────────────────

test("C-01: an Owner who owns projects cannot be demoted or removed until they are transferred (409 OWNS_PROJECTS)", async () => {
  const w = await world();
  await w.orgUC.addMember({ organizationId: w.org.id, userId: "olivia", email: "nina@acme.io", role: "owner" });
  await w.orgUC.respondToInvitation({ organizationId: w.org.id, userId: "nina", accept: true });
  const olivia = w.memberOf("olivia");
  await assert.rejects(w.orgUC.updateMemberRole({ organizationId: w.org.id, userId: "nina", memberId: olivia.id, role: "admin" }), fails(409, "OWNS_PROJECTS"));
  await assert.rejects(w.orgUC.removeMember({ organizationId: w.org.id, userId: "nina", memberId: olivia.id }), fails(409, "OWNS_PROJECTS"));
  await assert.rejects(w.orgUC.removeMember({ organizationId: w.org.id, userId: "olivia", memberId: olivia.id }), fails(409, "OWNS_PROJECTS"), "nor leave");
  assert.equal(w.memberOf("olivia").role, OrganizationRole.OWNER);

  // Transfer: Admins cannot, the target must be an active Owner.
  await assert.rejects(w.orgUC.transferProjectOwnership({ organizationId: w.org.id, userId: "adam", projectId: w.ownerProject.id, ownerUserId: "adam" }), fails(403));
  await assert.rejects(w.orgUC.transferProjectOwnership({ organizationId: w.org.id, userId: "nina", projectId: w.ownerProject.id, ownerUserId: "mia" }), fails(400, "OWNER_REQUIRED"));
  const moved = await w.orgUC.transferProjectOwnership({ organizationId: w.org.id, userId: "nina", projectId: w.ownerProject.id, ownerUserId: "nina" });
  assert.deepEqual(moved, { projectId: w.ownerProject.id, previousOwnerId: "olivia", ownerUserId: "nina" });
  assert.equal(w.projects.find((p) => p.id === w.ownerProject.id).userId, "nina");
  assert.ok(!w.projectMembers.some((m) => m.projectId === w.ownerProject.id && m.userId === "olivia"), "the creator's own maintainer row went with the ownership");
  assert.ok(w.projectMembers.some((m) => m.projectId === w.ownerProject.id && m.userId === "nina" && m.role === ProjectMemberRole.MAINTAINER));

  // Now Olivia can be demoted, and keeps nothing of the project.
  await w.orgUC.updateMemberRole({ organizationId: w.org.id, userId: "nina", memberId: olivia.id, role: "admin" });
  assert.equal(await actions(w, w.ownerProject.id, as("olivia")), "metadata");
});

test("C-01: Project.userId gives an organization project only to an Org Owner (legacy data, demoted owners)", async () => {
  const w = await world();
  w.projects.find((p) => p.id === w.ownerProject.id).userId = "mia"; // as if Mia had been an owner once
  await assert.rejects(w.policy.require(w.ownerProject.id, as("mia"), "metadata"), fails(404));
  w.projects.find((p) => p.id === w.ownerProject.id).userId = "adam";
  assert.equal(await actions(w, w.ownerProject.id, as("adam")), "metadata", "an Admin named as owner keeps metadata only");
});

test("C-03: owner changes run under the owners lock, so two owners leaving at once leave one owner", async () => {
  const w = await world();
  // A fresh organization with two owners and no projects; the lock below serializes like withOrganizationLock does.
  let tail = Promise.resolve();
  const lock = (_id, work) => { const run = tail.then(work); tail = run.catch(() => undefined); return run; };
  const orgUC = new OrganizationUseCases(w.organizations, w.userRepo, { async findByOrganizationId() { return []; } }, w.memberRepo, undefined, undefined, undefined, undefined, undefined, lock);
  const org = await ownedOrganization(w.organizations, { userId: "ada", name: "Two owners" });
  await orgUC.addMember({ organizationId: org.id, userId: "ada", email: "max@acme.io", role: "owner" });
  await orgUC.respondToInvitation({ organizationId: org.id, userId: "max", accept: true });
  const ownerRows = w.orgMembers.filter((m) => m.organizationId === org.id);
  const results = await Promise.allSettled(ownerRows.map((m) => orgUC.removeMember({ organizationId: org.id, userId: m.userId, memberId: m.id })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.some((r) => r.status === "rejected" && fails(409, "LAST_OWNER")(r.reason)));
  assert.equal(w.orgMembers.filter((m) => m.organizationId === org.id).length, 1);
});

test("C-07: metadata-only callers get an allowlisted project and mining overview", () => {
  const project = { id: "p1", name: "core", status: "completed", repoUrl: "https://github.com/acme/core", description: "secret plans", credentialId: "c1", history: { totalCommits: 9 }, userRole: "organization-admin" };
  const view = projectMetadataView(project);
  assert.deepEqual(Object.keys(view).sort(), ["id", "name", "status", "userRole"]);
  const owned = projectMetadataView({ ...project, userId: "olivia", createdBy: "adam", membersCount: 7 });
  assert.equal(owned.userId, "olivia", "the owner stays visible (Product Owner decision on C-07)");
  assert.equal(owned.createdBy, "adam");
  assert.ok(!("membersCount" in owned), "the member count does not");
  const overview = miningOverviewMetadataView({
    project: { id: "p1", name: "core", status: "completed" }, history: { totalCommits: 9 }, mined: { count: 5, monthly: [{ month: "2026-01", commits: 5 }] }, remaining: 4,
    activeJob: null, lastJob: { status: "completed", error: "token expired for https://x", target: "abc123", createdAt: "2026-12-01" },
  });
  assert.deepEqual(overview, { project: { id: "p1", name: "core", status: "completed" }, mined: { count: 5 }, remaining: 4, activeJob: null, lastJob: { status: "completed", createdAt: "2026-12-01" } });
});

// ── review cycle 2 (R-01..R-04, C-03) ────────────────────────────────────────

const nina = async (w) => {
  await w.orgUC.addMember({ organizationId: w.org.id, userId: "olivia", email: "nina@acme.io", role: "owner" });
  await w.orgUC.respondToInvitation({ organizationId: w.org.id, userId: "nina", accept: true });
};
const rowOf = (w, userId) => w.projectMembers.find((m) => m.projectId === w.ownerProject.id && m.userId === userId);
const transfer = (w, by, to, uc = w.orgUC) => uc.transferProjectOwnership({ organizationId: w.org.id, userId: by, projectId: w.ownerProject.id, ownerUserId: to });

test("R-01: ownership moving A→B→A gives B back exactly the role B had before, and keeps an invited maintainer", async () => {
  const w = await world();
  await nina(w);
  assert.equal(rowOf(w, "olivia").ownershipGrant, true, "the creator's maintainer row is recorded as an ownership grant");
  await w.memberRepo.addMember({ projectId: w.ownerProject.id, userId: "nina", email: "nina@acme.io", name: "Nina New", role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE, invitedBy: "olivia" });
  await transfer(w, "olivia", "nina");
  assert.equal(rowOf(w, "nina").role, ProjectMemberRole.MAINTAINER);
  assert.equal(rowOf(w, "olivia"), undefined);
  await transfer(w, "nina", "olivia");
  assert.equal(rowOf(w, "nina").role, ProjectMemberRole.MEMBER, "B is a developer again, not a maintainer");
  assert.equal(rowOf(w, "nina").ownershipGrant, undefined);
  assert.equal(rowOf(w, "olivia").role, ProjectMemberRole.MAINTAINER);

  // Someone invited as maintainer in their own right keeps it when ownership leaves them.
  rowOf(w, "nina").role = ProjectMemberRole.MAINTAINER;
  await transfer(w, "olivia", "nina");
  await transfer(w, "nina", "olivia");
  assert.equal(rowOf(w, "nina").role, ProjectMemberRole.MAINTAINER);
});

test("R-01: an explicit manager assignment survives ownership moving away", async () => {
  const w = await world();
  await nina(w);
  await transfer(w, "olivia", "nina");
  await w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "olivia", projectId: w.ownerProject.id, pmUserId: "nina" });
  await transfer(w, "olivia", "olivia");
  assert.equal(rowOf(w, "nina").role, ProjectMemberRole.MAINTAINER, "Nina stays the manager she was assigned to be");
});

test("R-02: a transfer whose maintainer write fails changes nothing, and a retry completes it", async () => {
  const w = await world();
  await nina(w);
  const add = w.memberRepo.addMember;
  w.memberRepo.addMember = async () => { throw new Error("write failed"); };
  await assert.rejects(transfer(w, "olivia", "nina"), /write failed/);
  w.memberRepo.addMember = add;
  assert.equal(w.projects.find((p) => p.id === w.ownerProject.id).userId, "olivia", "the owner did not change");
  assert.equal(rowOf(w, "olivia").role, ProjectMemberRole.MAINTAINER, "the project kept its maintainer");
  await transfer(w, "olivia", "nina");
  assert.equal(w.projects.find((p) => p.id === w.ownerProject.id).userId, "nina");
  assert.equal(rowOf(w, "nina").role, ProjectMemberRole.MAINTAINER);
  assert.equal(rowOf(w, "olivia"), undefined);
});

test("R-02: asking again for the current owner repairs what an interrupted transfer left behind", async () => {
  const w = await world();
  await nina(w);
  w.projects.find((p) => p.id === w.ownerProject.id).userId = "nina"; // the owner changed, the memberships did not
  const repaired = await transfer(w, "olivia", "nina");
  assert.deepEqual(repaired, { projectId: w.ownerProject.id, previousOwnerId: "nina", ownerUserId: "nina" });
  assert.equal(rowOf(w, "nina").role, ProjectMemberRole.MAINTAINER, "the owner is a maintainer");
  assert.equal(rowOf(w, "olivia"), undefined, "the stale ownership grant is gone");
});

test("R-02: a transfer losing the race to another one takes back the grant it made", async () => {
  const w = await world();
  await nina(w);
  w.projectRepo.changeOwner = async () => null;
  await assert.rejects(transfer(w, "olivia", "nina"), fails(409, "CONFLICT"));
  assert.equal(rowOf(w, "nina"), undefined);
  assert.equal(rowOf(w, "olivia").role, ProjectMemberRole.MAINTAINER);
});

test("R-04/C-03: the caller is checked again under the owners lock, and every removal takes it", async () => {
  const w = await world();
  await nina(w);
  let before = async () => {};
  let locked = 0;
  const lock = async (_id, work) => { locked++; await before(); return work(); };
  const uc = new OrganizationUseCases(w.organizations, w.userRepo, w.projectRepo, w.memberRepo, undefined, undefined, undefined, undefined, undefined, lock);

  // Nina is demoted while her request waits for the lock: she now acts as an Admin.
  before = async () => { w.memberOf("nina").role = OrganizationRole.ADMIN; };
  await assert.rejects(uc.updateMemberRole({ organizationId: w.org.id, userId: "nina", memberId: w.memberOf("mia").id, role: "admin" }), fails(403));
  assert.equal(w.memberOf("mia").role, OrganizationRole.MEMBER);
  w.memberOf("nina").role = OrganizationRole.OWNER;
  await assert.rejects(transfer(w, "nina", "nina", uc), fails(403));
  assert.equal(w.projects.find((p) => p.id === w.ownerProject.id).userId, "olivia");

  // Adam (Admin) removing a Member: the removal runs under the lock, and Adam demoted meanwhile is refused.
  w.memberOf("nina").role = OrganizationRole.OWNER;
  before = async () => { w.memberOf("adam").role = OrganizationRole.MEMBER; };
  const count = locked;
  await assert.rejects(uc.removeMember({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("mia").id }), fails(403));
  assert.ok(locked > count, "a Member's removal took the owners lock");
  assert.ok(w.memberOf("mia"), "Mia is still a member");

  // A Member promoted while it waited is protected as an Owner would be.
  w.memberOf("adam").role = OrganizationRole.ADMIN;
  before = async () => { w.memberOf("max").role = OrganizationRole.OWNER; };
  await assert.rejects(uc.removeMember({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("max").id }), fails(403));
  assert.ok(w.memberOf("max"));
});

// ── review cycle 3 (N-01..N-03, R-02, C-04) ──────────────────────────────────

test("N-02: a failing owner change takes back the grant only when the owner did not change", async () => {
  const w = await world();
  await nina(w);
  const change = w.projectRepo.changeOwner;
  w.projectRepo.changeOwner = async () => { throw new Error("network"); };
  await assert.rejects(transfer(w, "olivia", "nina"), /network/);
  assert.equal(rowOf(w, "nina"), undefined, "the grant made for the transfer is gone");
  assert.equal(w.projects.find((p) => p.id === w.ownerProject.id).userId, "olivia");

  // The write went through but its answer was lost: Nina owns the project and keeps her maintainer role.
  w.projectRepo.changeOwner = async (...args) => { await change(...args); throw new Error("timeout"); };
  await assert.rejects(transfer(w, "olivia", "nina"), /timeout/);
  assert.equal(w.projects.find((p) => p.id === w.ownerProject.id).userId, "nina");
  assert.equal(rowOf(w, "nina").role, ProjectMemberRole.MAINTAINER);
});

test("R-02: a new owner's membership removed during the transfer stops it before the owner changes (409)", async () => {
  const w = await world();
  await nina(w);
  await w.memberRepo.addMember({ projectId: w.ownerProject.id, userId: "nina", email: "nina@acme.io", name: "Nina New", role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE, invitedBy: "olivia" });
  w.memberRepo.setOwnershipGrant = async () => null;
  await assert.rejects(transfer(w, "olivia", "nina"), fails(409, "CONFLICT"));
  assert.equal(w.projects.find((p) => p.id === w.ownerProject.id).userId, "olivia");
  assert.equal(rowOf(w, "olivia").role, ProjectMemberRole.MAINTAINER);
});

test("N-01: an owner row written before grants were recorded still goes with the ownership; a named manager stays", async () => {
  const w = await world();
  await nina(w);
  const project = await newOrgProject(w, "olivia", { pmUserId: "mia" });
  const olivia = w.projectMembers.find((m) => m.projectId === project.id && m.userId === "olivia");
  delete olivia.ownershipGrant; // as written by b44720c: createdBy set, no marker
  assert.equal(w.projectMembers.find((m) => m.projectId === project.id && m.userId === "mia").invitedBy, "olivia", "the manager records who named them");
  await w.orgUC.transferProjectOwnership({ organizationId: w.org.id, userId: "olivia", projectId: project.id, ownerUserId: "nina" });
  assert.equal(w.projectMembers.find((m) => m.projectId === project.id && m.userId === "olivia"), undefined);
  assert.equal(w.projectMembers.find((m) => m.projectId === project.id && m.userId === "mia").role, ProjectMemberRole.MAINTAINER);
});

test("N-03: assigning a manager takes the owners lock and checks the caller again there", async () => {
  const w = await world();
  let before = async () => {};
  let locked = 0;
  const lock = async (_id, work) => { locked++; await before(); return work(); };
  const uc = new OrganizationUseCases(w.organizations, w.userRepo, w.projectRepo, w.memberRepo, undefined, undefined, undefined, undefined, undefined, lock);
  await uc.assignProjectManager({ organizationId: w.org.id, userId: "adam", projectId: w.ownerProject.id, pmUserId: "mia" });
  assert.equal(locked, 1);
  before = async () => { w.memberOf("adam").role = OrganizationRole.MEMBER; };
  await assert.rejects(uc.assignProjectManager({ organizationId: w.org.id, userId: "adam", projectId: w.ownerProject.id, pmUserId: "max" }), fails(403));
  assert.equal(w.projectMembers.find((m) => m.projectId === w.ownerProject.id && m.userId === "max"), undefined);
});

test("N-03: a manager assigned on an owner's granted row keeps the role when ownership moves", async () => {
  const w = await world();
  await nina(w);
  await w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "nina", projectId: w.ownerProject.id, pmUserId: "olivia" });
  assert.equal(rowOf(w, "olivia").invitedBy, "nina");
  await transfer(w, "olivia", "nina");
  assert.equal(rowOf(w, "olivia").role, ProjectMemberRole.MAINTAINER, "Olivia stays the manager she was named");
});

test("C-04: a duplicate maintainer row that is still an invitation does not count; the project is taken back", async () => {
  const w = await world();
  const add = w.memberRepo.addMember;
  w.memberRepo.addMember = async (d) => {
    await add({ ...d, status: MemberStatus.INVITED });
    throw Object.assign(new Error("duplicate"), { code: 11000 });
  };
  const before = w.projects.length;
  await assert.rejects(newOrgProject(w, "olivia"), /duplicate/);
  assert.equal(w.projects.length, before, "no project left without an active maintainer");
});

// ── A3: suspending members (BR-ORG-01/03/06) ─────────────────────────────────

test("BR-ORG-06: a suspended member loses access to the organization's projects at once and gets it back when reactivated", async () => {
  const w = await world();
  const project = await newOrgProject(w, "olivia");
  await w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "olivia", projectId: project.id, pmUserId: "mia" });
  assert.ok((await actions(w, project.id, as("mia"))).includes("write"));
  const mia = w.memberOf("mia");
  const suspended = await w.orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "adam", memberId: mia.id, suspend: true });
  assert.equal(suspended.status, "suspended");
  await assert.rejects(w.policy.require(project.id, as("mia"), "read"), fails(404), "no access while suspended");
  assert.ok(w.projectMembers.some((m) => m.projectId === project.id && m.userId === "mia"), "her project role is kept");
  assert.ok((await w.orgUC.listMembers(w.org.id, "adam")).some((m) => m.userId === "mia" && m.status === "suspended"), "managers see suspended members");
  assert.ok(!(await w.orgUC.listMembers(w.org.id, "max")).some((m) => m.userId === "mia"), "a Member does not");
  await assert.rejects(w.orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "adam", memberId: mia.id, suspend: true }), fails(409, "CONFLICT"));
  await assert.rejects(w.orgUC.addMember({ organizationId: w.org.id, userId: "olivia", email: "mia@acme.io" }), fails(409), "she cannot be invited again");
  await assert.rejects(w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "olivia", projectId: project.id, pmUserId: "mia" }), fails(400), "nor named a manager");

  await w.orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "adam", memberId: mia.id, suspend: false });
  assert.ok((await actions(w, project.id, as("mia"))).includes("write"));
  await assert.rejects(w.orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "adam", memberId: mia.id, suspend: false }), fails(409, "CONFLICT"));
});

test("BR-ORG-03: an Admin suspends Members only, nobody suspends themselves, a Member suspends nobody", async () => {
  const w = await world();
  const run = (userId, target, suspend = true) => w.orgUC.setMemberSuspended({ organizationId: w.org.id, userId, memberId: w.memberOf(target).id, suspend });
  await assert.rejects(run("adam", "ada"), fails(403), "not another Admin");
  await assert.rejects(run("adam", "olivia"), fails(403), "not an Owner");
  await assert.rejects(run("adam", "adam"), fails(403, "SELF_GRANT_FORBIDDEN"));
  await assert.rejects(run("olivia", "olivia"), fails(403, "SELF_GRANT_FORBIDDEN"));
  await assert.rejects(run("mia", "max"), fails(403));
  await run("olivia", "ada");
  assert.equal(w.memberOf("ada").status, "suspended", "an Owner suspends an Admin");
  await assert.rejects(run("adam", "ada", false), fails(403), "and only an Owner reactivates one");
  const invitation = await w.orgUC.addMember({ organizationId: w.org.id, userId: "olivia", email: "nina@acme.io" });
  await assert.rejects(w.orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "olivia", memberId: invitation.id, suspend: true }), fails(404), "an invitation is withdrawn, not suspended");
});

test("BR-ORG-01: the last Owner, or an Owner who still owns projects, cannot be suspended; a suspended Owner can be removed", async () => {
  const w = await world();
  await w.orgUC.addMember({ organizationId: w.org.id, userId: "olivia", email: "nina@acme.io", role: "owner" });
  await w.orgUC.respondToInvitation({ organizationId: w.org.id, userId: "nina", accept: true });
  const olivia = w.memberOf("olivia");
  await assert.rejects(w.orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "nina", memberId: olivia.id, suspend: true }), fails(409, "OWNS_PROJECTS"));
  await w.orgUC.transferProjectOwnership({ organizationId: w.org.id, userId: "nina", projectId: w.ownerProject.id, ownerUserId: "nina" });
  await w.orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "nina", memberId: olivia.id, suspend: true });
  // Nina is now the only active owner: she cannot be suspended, and Olivia, suspended, no longer counts as one.
  const solo = await world();
  const lone = solo.memberOf("olivia");
  await solo.orgUC.addMember({ organizationId: solo.org.id, userId: "olivia", email: "nina@acme.io", role: "owner" });
  await solo.orgUC.respondToInvitation({ organizationId: solo.org.id, userId: "nina", accept: true });
  await solo.orgUC.transferProjectOwnership({ organizationId: solo.org.id, userId: "olivia", projectId: solo.ownerProject.id, ownerUserId: "nina" });
  await solo.orgUC.setMemberSuspended({ organizationId: solo.org.id, userId: "nina", memberId: lone.id, suspend: true });
  await assert.rejects(solo.orgUC.updateMemberRole({ organizationId: solo.org.id, userId: "nina", memberId: solo.memberOf("nina").id, role: "admin" }), fails(403, "SELF_GRANT_FORBIDDEN"));
  await assert.rejects(solo.orgUC.removeMember({ organizationId: solo.org.id, userId: "nina", memberId: solo.memberOf("nina").id }), fails(409, "LAST_OWNER"), "the only active owner cannot leave");
  await solo.orgUC.removeMember({ organizationId: solo.org.id, userId: "nina", memberId: lone.id });
  assert.equal(solo.memberOf("olivia"), undefined, "a suspended owner is removed without counting as the last one");
});

test("Reactivating takes a seat under the seat lock, and is refused when the organization is full", async () => {
  const w = await world();
  let full = false;
  const seats = [];
  const reserveSeat = async (organizationId, insert) => {
    seats.push(organizationId);
    if (full) throw new AppError(402, "SEATS_FULL", "No free seat.");
    return insert();
  };
  const orgUC = new OrganizationUseCases(w.organizations, w.userRepo, w.projectRepo, w.memberRepo, undefined, reserveSeat);
  const max = w.memberOf("max");
  await orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "olivia", memberId: max.id, suspend: true });
  assert.deepEqual(seats, [], "suspending frees a seat and needs none");
  full = true;
  await assert.rejects(orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "olivia", memberId: max.id, suspend: false }), fails(402));
  assert.equal(w.memberOf("max").status, "suspended");
  full = false;
  await orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "olivia", memberId: max.id, suspend: false });
  assert.deepEqual(seats, [w.org.id, w.org.id]);
  assert.equal(w.memberOf("max").status, "active");
});

test("A3: suspensions run under the owners lock and check the caller again there", async () => {
  const w = await world();
  let tail = Promise.resolve();
  const lock = (_id, work) => { const run = tail.then(work); tail = run.catch(() => undefined); return run; };
  const orgUC = new OrganizationUseCases(w.organizations, w.userRepo, w.projectRepo, w.memberRepo, undefined, undefined, undefined, undefined, undefined, lock);
  // Adam is demoted while his suspension waits for the lock: it is refused.
  let release;
  const gate = new Promise((r) => { release = r; });
  tail = tail.then(() => gate);
  const pending = orgUC.setMemberSuspended({ organizationId: w.org.id, userId: "adam", memberId: w.memberOf("max").id, suspend: true });
  await new Promise((r) => setImmediate(r));
  w.memberOf("adam").role = "member";
  release();
  await assert.rejects(pending, fails(403));
  assert.equal(w.memberOf("max").status ?? "active", "active");
});

// ── A1: the organization's projects for Owners and Admins ────────────────────

test("A1: Owners and Admins list the organization's projects with owner and managers; Members cannot; nothing inside a project", async () => {
  const w = await world();
  const project = await newOrgProject(w, "adam", { ownerUserId: "olivia" });
  await w.orgUC.assignProjectManager({ organizationId: w.org.id, userId: "adam", projectId: project.id, pmUserId: "mia" });
  const list = await w.orgUC.listProjects(w.org.id, "adam");
  const row = list.find((p) => p.id === project.id);
  assert.deepEqual(row.owner, { userId: "olivia", name: "Olivia Owner" });
  assert.deepEqual(row.managers, [{ userId: "mia", name: "Mia Member" }]);
  assert.deepEqual(Object.keys(row).sort(), ["createdAt", "id", "managers", "name", "owner", "status"]);
  assert.ok(list.some((p) => p.id === w.ownerProject.id && p.managers.length === 0), "the owner is not listed among the managers");
  assert.equal((await w.orgUC.listProjects(w.org.id, "olivia")).length, list.length);
  await assert.rejects(w.orgUC.listProjects(w.org.id, "mia"), fails(403));
  await assert.rejects(w.orgUC.listProjects(w.org.id, "zed"), fails(404));
});

// ── BR-ACC-12: administration and technical work are separate ────────────────

const ALL = "admin,metadata,owner,propose,read,write";
const assign = (w, userId, projectId, pmUserId) => w.orgUC.assignProjectManager({ organizationId: w.org.id, userId, projectId, pmUserId });
const unassign = (w, userId, projectId, pmUserId) => w.orgUC.unassignProjectManager({ organizationId: w.org.id, userId, projectId, pmUserId });

test("BR-ACC-12: an Owner names themselves manager on purpose, and gives the role back; ownership stays", async () => {
  const w = await world();
  const id = w.ownerProject.id;
  await assert.rejects(w.policy.require(id, as("olivia"), "read"), (e) => fails(403)(e) && /Assign a project manager, or yourself/.test(e.message));
  assert.deepEqual((await w.policy.readableProjects(as("olivia"))).map((e) => e.project.id), []);

  await assign(w, "olivia", id, "olivia");
  assert.equal(await actions(w, id, as("olivia")), ALL);
  assert.deepEqual((await w.policy.readableProjects(as("olivia"))).map((e) => e.project.id), [id]);
  const row = (await w.orgUC.listProjects(w.org.id, "olivia")).find((p) => p.id === id);
  assert.deepEqual(row.managers, [{ userId: "olivia", name: "Olivia Owner" }], "an owner named manager is listed as one");

  await unassign(w, "olivia", id, "olivia");
  assert.equal(await actions(w, id, as("olivia")), "metadata,owner");
  assert.equal(w.ownerProject.userId, "olivia");
  assert.equal(w.projectMembers.filter((m) => m.projectId === id && m.userId === "olivia").length, 1, "the owner's mark stays");
  await assert.rejects(unassign(w, "olivia", id, "olivia"), fails(404), "she is not a manager any more");
});

test("BR-ACC-12: another Owner of the organization has no access to the content either", async () => {
  const w = await world();
  w.memberOf("ada").role = OrganizationRole.OWNER;
  assert.equal(await actions(w, w.ownerProject.id, as("ada")), "metadata,owner");
  w.projectMembers.push({ id: "x1", projectId: w.ownerProject.id, userId: "ada", role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE, invitedBy: "mia" });
  assert.equal(await actions(w, w.ownerProject.id, as("ada")), "metadata,owner,propose,read", "a member's role adds reading and proposing, nothing more");
  w.projectMembers.at(-1).status = MemberStatus.INVITED;
  assert.equal(await actions(w, w.ownerProject.id, as("ada")), "metadata,owner", "an invitation not accepted yet adds nothing");
});

test("BR-ACC-12: an owner's row written before ownership was marked is not a role; naming them makes it one", async () => {
  const w = await world();
  const row = w.projectMembers.find((m) => m.projectId === w.ownerProject.id && m.userId === "olivia");
  delete row.ownershipGrant;
  assert.equal(await actions(w, w.ownerProject.id, as("olivia")), "metadata,owner");
  await assign(w, "olivia", w.ownerProject.id, "olivia");
  assert.equal(row.invitedBy, "olivia");
  assert.equal(await actions(w, w.ownerProject.id, as("olivia")), ALL);
});

test("BR-ACC-12: receiving a project's ownership opens nothing, and a role held before it is kept", async () => {
  const w = await world();
  w.memberOf("ada").role = OrganizationRole.OWNER;
  const id = w.ownerProject.id;
  await assign(w, "olivia", id, "olivia");
  await w.orgUC.transferProjectOwnership({ organizationId: w.org.id, userId: "olivia", projectId: id, ownerUserId: "ada" });
  assert.equal(await actions(w, id, as("ada")), "metadata,owner", "the new owner administers it");
  assert.equal(await actions(w, id, as("olivia")), ALL, "the previous owner was named manager, so she stays one");

  const other = await newOrgProject(w, "olivia");
  w.projectMembers.push({ id: "x2", projectId: other.id, userId: "ada", role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE, invitedBy: "mia" });
  await w.orgUC.transferProjectOwnership({ organizationId: w.org.id, userId: "olivia", projectId: other.id, ownerUserId: "ada" });
  assert.equal(await actions(w, other.id, as("ada")), "metadata,owner,propose,read", "the member's role she had still counts, no more than it");
});

test("BR-ACC-12: who may take the manager role back", async () => {
  const w = await world();
  const id = w.ownerProject.id;
  await assign(w, "olivia", id, "mia");
  await assign(w, "olivia", id, "olivia");
  await assert.rejects(unassign(w, "mia", id, "mia"), fails(403), "a Member of the organization, project manager or not");
  await assert.rejects(unassign(w, "adam", id, "olivia"), fails(403), "an Admin does not remove an Owner");
  await assert.rejects(unassign(w, "olivia", id, "max"), fails(404), "not a manager");
  await assert.rejects(unassign(w, "olivia", "nope", "mia"), fails(404));
  await unassign(w, "adam", id, "mia");
  await assert.rejects(w.policy.require(id, as("mia"), "metadata"), fails(404), "the person has left the project");
});

test("BR-ACC-12: naming a manager while creating a project is audited, and says when it is oneself", async () => {
  const w = await world();
  const log = [];
  const register = new RegisterProjectUseCase(w.projectRepo, w.memberRepo, w.userRepo, {
    requireProjectCreator: (o, u) => w.orgUC.requireAction(o, u, "org:projects"),
    activeMembership: (o, u) => w.orgUC.activeMembership(o, u),
    requireCredential: async () => ({}),
  }, undefined, async (e) => { log.push(e); });
  const create = (extra) => register.execute({ name: "x", repoUrl: `https://github.com/acme/x${++seq}`, visibility: RepoVisibility.PUBLIC, userId: "olivia", organizationId: w.org.id, ...extra });
  await create({});
  await create({ pmUserId: "olivia" });
  await create({ pmUserId: "mia" });
  assert.deepEqual(log.map((e) => [e.action, e.userId, e.details.pmUserId, e.details.self]), [["PROJECT_MANAGER_ASSIGN", "olivia", "olivia", true], ["PROJECT_MANAGER_ASSIGN", "olivia", "mia", false]]);
});
