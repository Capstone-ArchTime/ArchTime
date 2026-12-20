// N5: one invitation for the organization and its workspaces. The inviter picks the workspaces (with a role and an
// optional learning path) when inviting to the organization; one e-mail names them, and one answer joins them all.
import test from "node:test";
import assert from "node:assert/strict";
import { MemberStatus, ProjectMemberRole } from "../src/domain/entities/ProjectMember.ts";
import { OrganizationRole } from "../src/domain/entities/Organization.ts";
import { OrganizationUseCases } from "../src/application/use-cases/organizations/OrganizationUseCases.ts";
import { organizationInvitationMail } from "../src/infrastructure/services/email-templates.ts";
import { AppError } from "../src/shared/errors/AppError.ts";

const rejectsWith = (status) => (err) => err instanceof AppError && err.statusCode === status;
let seq = 0;
const nextId = (p) => `${p}${++seq}`;
const settle = () => new Promise((resolve) => setImmediate(resolve));

function world() {
  const users = [
    { id: "olivia", name: "Olivia Owner", email: "olivia@acme.io" },
    { id: "adam", name: "Adam Admin", email: "adam@acme.io" },
    { id: "nina", name: "Nina Newcomer", email: "nina@acme.io" },
  ];
  const orgs = [{ id: "acme", name: "Acme" }, { id: "else", name: "Elsewhere" }];
  const orgMembers = [
    { id: "m1", organizationId: "acme", userId: "olivia", role: OrganizationRole.OWNER, status: "active" },
    { id: "m2", organizationId: "acme", userId: "adam", role: OrganizationRole.ADMIN, status: "active" },
  ];
  const projects = [
    { id: "api", name: "acme-api", organizationId: "acme" },
    { id: "cli", name: "acme-cli", organizationId: "acme" },
    { id: "foreign", name: "other-app", organizationId: "else" },
  ];
  const projectMembers = [
    { id: "pm-adam", projectId: "api", userId: "adam", role: ProjectMemberRole.MAINTAINER, status: MemberStatus.ACTIVE },
  ];
  const paths = [
    { projectId: "api", id: "path-1", title: "Your first week", status: "published" },
    { projectId: "api", id: "path-draft", title: "Draft", status: "draft" },
  ];
  const assigned = [];
  const notices = [];

  const active = (m) => m.status !== "invited" && m.status !== "suspended";
  const organizations = {
    async findById(id) { return orgs.find((o) => o.id === id) ?? null; },
    async findByIds(ids) { return orgs.filter((o) => ids.includes(o.id)); },
    async addMember(d) { const m = { id: nextId("om"), createdAt: new Date(), ...d }; orgMembers.push(m); return m; },
    async findMember(organizationId, userId) { return orgMembers.find((m) => m.organizationId === organizationId && m.userId === userId && active(m)) ?? null; },
    async findMemberOrInvitation(organizationId, userId) { return orgMembers.find((m) => m.organizationId === organizationId && m.userId === userId) ?? null; },
    async listInvitationsOfUser(userId) { return orgMembers.filter((m) => m.userId === userId && m.status === "invited"); },
    async activateMember(id) { const m = orgMembers.find((x) => x.id === id && x.status === "invited"); if (m) m.status = "active"; return m ?? null; },
    async listMembers(organizationId) { return orgMembers.filter((m) => m.organizationId === organizationId && active(m)); },
    async removeMember(id) { const i = orgMembers.findIndex((m) => m.id === id); if (i < 0) return false; orgMembers.splice(i, 1); return true; },
  };
  const projectRepo = { async findById(id) { return projects.find((p) => p.id === id) ?? null; } };
  const memberRepo = {
    async addMember(d) { const m = { id: nextId("pm"), ...d }; projectMembers.push(m); return m; },
    async findByProjectAndUserId(projectId, userId) { return projectMembers.find((m) => m.projectId === projectId && m.userId === userId) ?? null; },
    async delete(id) { const i = projectMembers.findIndex((m) => m.id === id); if (i >= 0) projectMembers.splice(i, 1); return i >= 0; },
  };
  const userRepo = {
    async findById(id) { return users.find((u) => u.id === id) ?? null; },
    async findByEmail(email) { return users.find((u) => u.email === email) ?? null; },
  };
  const joins = {
    async findPath(projectId, pathId) { return paths.find((p) => p.projectId === projectId && p.id === pathId) ?? null; },
    async assignPath(projectId, pathId, userId, assignedBy) { assigned.push({ projectId, pathId, userId, assignedBy }); },
  };
  const orgUC = new OrganizationUseCases(organizations, userRepo, projectRepo, memberRepo, undefined,
    undefined, undefined, async (notice) => { notices.push(notice); }, undefined, undefined, undefined, undefined, joins);
  return { orgUC, orgMembers, projects, projectMembers, assigned, notices };
}

const membershipOf = (w, projectId, userId) => w.projectMembers.find((m) => m.projectId === projectId && m.userId === userId);

test("N5: one invitation opens the chosen workspaces; accepting joins them with their roles and gives the path", async () => {
  const w = world();
  const member = await w.orgUC.addMember({
    organizationId: "acme", userId: "olivia", email: "nina@acme.io",
    workspaces: [{ projectId: "cli" }, { projectId: "api", role: ProjectMemberRole.MAINTAINER, pathId: "path-1" }],
  });
  assert.deepEqual(member.workspaces, [
    { projectId: "cli", role: ProjectMemberRole.MEMBER },
    { projectId: "api", role: ProjectMemberRole.MAINTAINER, pathId: "path-1" },
  ]);
  assert.equal(membershipOf(w, "cli", "nina"), undefined, "nothing is granted before the answer");

  await settle();
  assert.deepEqual(w.notices[0].workspaceNames, ["acme-cli", "acme-api"], "the e-mail and the bell name the workspaces");

  const [invitation] = await w.orgUC.myInvitations("nina");
  assert.equal(invitation.invitedBy, "Olivia Owner");
  assert.deepEqual(invitation.workspaces, [
    { projectId: "cli", name: "acme-cli", role: ProjectMemberRole.MEMBER, pathTitle: null },
    { projectId: "api", name: "acme-api", role: ProjectMemberRole.MAINTAINER, pathTitle: "Your first week" },
  ]);

  const answered = await w.orgUC.respondToInvitation({ organizationId: "acme", userId: "nina", accept: true });
  assert.deepEqual(answered.joinedWorkspaceIds, ["cli", "api"], "in the invitation's order: the page opens the first");
  assert.equal(answered.myRole, OrganizationRole.MEMBER);
  assert.equal(membershipOf(w, "cli", "nina").role, ProjectMemberRole.MEMBER);
  assert.equal(membershipOf(w, "api", "nina").role, ProjectMemberRole.MAINTAINER);
  assert.equal(membershipOf(w, "api", "nina").invitedBy, "olivia");
  assert.deepEqual(w.assigned, [{ projectId: "api", pathId: "path-1", userId: "nina", assignedBy: "olivia" }]);
});

test("N5: an invitation without workspaces works as before", async () => {
  const w = world();
  const member = await w.orgUC.addMember({ organizationId: "acme", userId: "olivia", email: "nina@acme.io" });
  assert.equal(member.workspaces, undefined);
  const answered = await w.orgUC.respondToInvitation({ organizationId: "acme", userId: "nina", accept: true });
  assert.deepEqual(answered.joinedWorkspaceIds, []);
  assert.equal(w.projectMembers.filter((m) => m.userId === "nina").length, 0);
});

test("N5 (negative): only workspaces the inviter manages, of this organization, with a published path; nothing stored otherwise", async () => {
  const w = world();
  const invite = (userId, workspaces) => w.orgUC.addMember({ organizationId: "acme", userId, email: "nina@acme.io", workspaces });
  const before = w.orgMembers.length;
  // An Org Admin manages only the workspaces where they are project manager (BR-ACC-01/10).
  await assert.rejects(invite("adam", [{ projectId: "cli" }]), rejectsWith(403));
  await assert.rejects(invite("olivia", [{ projectId: "foreign" }]), rejectsWith(404), "another organization's workspace looks missing");
  await assert.rejects(invite("olivia", [{ projectId: "nope" }]), rejectsWith(404));
  await assert.rejects(invite("olivia", [{ projectId: "api", role: "owner" }]), rejectsWith(400));
  await assert.rejects(invite("olivia", [{ projectId: "api" }, { projectId: "api" }]), rejectsWith(400));
  await assert.rejects(invite("olivia", [{ projectId: "api", pathId: "path-draft" }]), rejectsWith(400), "a draft path cannot be given");
  await assert.rejects(invite("olivia", [{ projectId: "api", pathId: "missing" }]), rejectsWith(404));
  await assert.rejects(invite("olivia", [{ projectId: "cli", pathId: "path-1" }]), rejectsWith(404), "a path of another workspace");
  await assert.rejects(invite("olivia", "api"), rejectsWith(400));
  await assert.rejects(invite("olivia", [{}]), rejectsWith(400));
  await assert.rejects(invite("olivia", Array.from({ length: 21 }, (_, i) => ({ projectId: `p${i}` }))), rejectsWith(400));
  assert.equal(w.orgMembers.length, before, "a refused invitation stores nothing");
  // The admin's own workspace is fine.
  const ok = await invite("adam", [{ projectId: "api" }]);
  assert.deepEqual(ok.workspaces, [{ projectId: "api", role: ProjectMemberRole.MEMBER }]);
});

test("N5 (negative): accepting checks again; a workspace deleted, moved or no longer managed by the inviter is skipped", async () => {
  const w = world();
  await w.orgUC.addMember({ organizationId: "acme", userId: "adam", email: "nina@acme.io", workspaces: [{ projectId: "api", pathId: "path-1" }] });
  // Adam stops being project manager of acme-api before Nina answers.
  membershipOf(w, "api", "adam").role = ProjectMemberRole.MEMBER;
  const answered = await w.orgUC.respondToInvitation({ organizationId: "acme", userId: "nina", accept: true });
  assert.deepEqual(answered.joinedWorkspaceIds, []);
  assert.equal(membershipOf(w, "api", "nina"), undefined);
  assert.equal(w.assigned.length, 0);
  assert.equal(answered.myRole, OrganizationRole.MEMBER, "the organization membership stands");

  const v = world();
  await v.orgUC.addMember({ organizationId: "acme", userId: "olivia", email: "nina@acme.io", workspaces: [{ projectId: "cli" }, { projectId: "api" }] });
  v.projects.find((p) => p.id === "cli").organizationId = "else"; // moved out of the organization
  v.projects.splice(v.projects.findIndex((p) => p.id === "api"), 1); // deleted
  const none = await v.orgUC.respondToInvitation({ organizationId: "acme", userId: "nina", accept: true });
  assert.deepEqual(none.joinedWorkspaceIds, []);
});

test("N5: a pending workspace invitation is replaced by the membership; declining joins nothing", async () => {
  const w = world();
  w.projectMembers.push({ id: "pending", projectId: "cli", userId: "nina", role: ProjectMemberRole.MEMBER, status: MemberStatus.INVITED });
  await w.orgUC.addMember({ organizationId: "acme", userId: "olivia", email: "nina@acme.io", workspaces: [{ projectId: "cli" }] });
  await w.orgUC.respondToInvitation({ organizationId: "acme", userId: "nina", accept: true });
  const rows = w.projectMembers.filter((m) => m.projectId === "cli" && m.userId === "nina");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].status, MemberStatus.ACTIVE);

  const v = world();
  await v.orgUC.addMember({ organizationId: "acme", userId: "olivia", email: "nina@acme.io", workspaces: [{ projectId: "cli" }] });
  assert.equal(await v.orgUC.respondToInvitation({ organizationId: "acme", userId: "nina", accept: false }), null);
  assert.equal(membershipOf(v, "cli", "nina"), undefined);
});

test("N5: activating an invited account joins the workspaces too, and says which to open first", async () => {
  const w = world();
  await w.orgUC.addMember({ organizationId: "acme", userId: "olivia", email: "nina@acme.io", workspaces: [{ projectId: "api" }, { projectId: "cli" }] });
  const result = await w.orgUC.acceptPendingInvitations("nina");
  assert.deepEqual(result, { accepted: 1, failed: 0, workspaceIds: ["api", "cli"] });
  assert.equal(membershipOf(w, "api", "nina").status, MemberStatus.ACTIVE);
});

test("N5: the invitation e-mail names the workspaces it opens, escaped, in both languages", () => {
  const base = { organizationName: "Acme", invitedByName: "Olivia", role: "member", url: "https://app/organizations", expiresInDays: 7 };
  const en = organizationInvitationMail({ ...base, workspaceNames: ["acme-api", "<b>cli</b>"] }, "en");
  assert.match(en.html, /opens the workspaces <strong>acme-api<\/strong>, <strong>&lt;b&gt;cli&lt;\/b&gt;<\/strong>/);
  assert.match(en.text, /opens the workspaces acme-api, <b>cli<\/b>/);
  const vi = organizationInvitationMail({ ...base, workspaceNames: ["acme-api"] }, "vi");
  assert.match(vi.text, /vào luôn workspace acme-api/);
  const none = organizationInvitationMail(base, "en");
  assert.doesNotMatch(none.text, /workspace/);
});
