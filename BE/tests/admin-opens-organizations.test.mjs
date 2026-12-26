// BR-ACC-14, end to end: only a System Administrator opens an organization, for the person who will own it. That person
// is invited (with an activation link when they have no account) and owns it once they accept; nobody opens one for
// themselves. Skipped when no MongoDB is usable; CI starts one.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";

const { startWorkflowApp, PASSWORD } = await import("./workflow-harness.mjs");
const { UserRole, UserStatus } = await import("../src/domain/entities/User.ts");
const { AccountActivationUseCase } = await import("../src/application/use-cases/AccountActivationUseCase.ts");
const { MongoUserRepository } = await import("../src/infrastructure/repositories/MongoUserRepository.ts");
const { AuditLogModel } = await import("../src/infrastructure/database/models/AuditLogModel.ts");
const { OrganizationModel } = await import("../src/infrastructure/database/models/OrganizationModel.ts");
const { OrganizationMemberModel } = await import("../src/infrastructure/database/models/OrganizationMemberModel.ts");
const { UserModel } = await import("../src/infrastructure/database/models/UserModel.ts");

let h, unavailable = null, admin, adminToken;
before(async () => {
  h = await startWorkflowApp("adminorgs");
  if (h.unavailable) { unavailable = h.unavailable; return; }
  admin = await h.user("root", { role: UserRole.SYSTEM_ADMINISTRATOR });
  adminToken = await h.tokenOf(admin);
});
after(async () => { if (!unavailable) await h.stop(); });

const A = "/admin/organizations";
const open = (name, ownerEmail, token = adminToken, extra = {}) => h.call(token, "POST", A, { name, ownerEmail, ...extra });

test("BR-ACC-14: an account cannot open an organization, for itself or through the admin route", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const user = await h.user("selfmade");
  const token = await h.tokenOf(user);
  assert.equal((await h.call(token, "POST", "/organizations", { name: "Mine" })).status, 404, "the old way is gone");
  assert.equal((await open("Mine", user.email, token)).status, 403);
  assert.equal((await open("Mine", user.email, null)).status, 401);
  assert.equal(await OrganizationModel.countDocuments({ name: "Mine" }), 0);
});

test("BR-ACC-14: the administrator names the owner; they own it once they accept, and the administrator is never a member", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const owner = await h.user("olivia");
  const ownerToken = await h.tokenOf(owner);
  const created = await open("Acme", owner.email.toUpperCase(), adminToken, { description: "Payments" });
  assert.equal(created.status, 201, created.text);
  const org = created.body.data.organization;
  assert.deepEqual([org.name, org.description, org.owners.length, org.memberCount], ["Acme", "Payments", 0, 0]);
  assert.deepEqual(org.invitedOwners.map((o) => [o.email, o.expired]), [[owner.email, false]]);

  assert.equal((await h.call(ownerToken, "GET", `/organizations/${org.id}`)).status, 404, "an invitation alone gives no access");
  assert.equal((await h.call(ownerToken, "POST", `/organizations/${org.id}/invitation/accept`)).status, 200);
  const seen = (await h.call(ownerToken, "GET", "/organizations")).body.data.organizations;
  assert.deepEqual(seen.map((o) => [o.name, o.myRole]), [["Acme", "owner"]]);

  const after = (await h.call(adminToken, "GET", `${A}/${org.id}`)).body.data.organization;
  assert.deepEqual([after.owners.map((o) => o.email), after.invitedOwners], [[owner.email], []]);
  assert.equal(await OrganizationMemberModel.countDocuments({ organizationId: org.id, userId: admin.id }), 0);
  assert.equal((await h.call(adminToken, "GET", `/organizations/${org.id}`)).status, 404, "the administrator cannot open it");
  const audit = await AuditLogModel.findOne({ action: "ORGANIZATION_CREATE", targetId: org.id }).lean();
  assert.equal(String(audit.userId), admin.id);
  assert.equal(JSON.stringify(audit.details).includes("@"), false, "the audit log names the owner by id, not by address");

  const other = await h.user("other");
  const taken = await h.call(adminToken, "POST", `${A}/${org.id}/owner`, { email: other.email });
  assert.equal(taken.status, 409, "an administrator cannot put someone in charge of an organization that has an owner");
});

test("BR-ACC-14: someone without an account gets one that only their activation link opens, and owns the organization after it", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const issued = [];
  const issue = AccountActivationUseCase.prototype.issue;
  t.mock.method(AccountActivationUseCase.prototype, "issue", async function (...args) { const r = await issue.apply(this, args); issued.push(r.token); return r; });
  const email = "new.owner@archtime.test";
  const created = await open("Newco", email);
  assert.equal(created.status, 201, created.text);
  assert.equal(created.text.includes(issued[0]), false, "the administrator never sees the activation token");
  assert.equal((await h.signIn({ email })).status !== 200, true, "no sign-in before activation");

  const activated = await h.call(null, "POST", "/auth/activate", { email, token: issued[0], password: PASSWORD, confirmPassword: PASSWORD });
  assert.equal(activated.status, 200, activated.text);
  const token = await h.tokenOf({ email });
  assert.deepEqual((await h.call(token, "GET", "/organizations")).body.data.organizations.map((o) => [o.name, o.myRole]), [["Newco", "owner"]]);
});

test("BR-ACC-14: while nobody owns it, another person can be asked, and the earlier invitation stops working", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const wrong = await h.user("wrong");
  const right = await h.user("right");
  const org = (await open("Typo Ltd", wrong.email)).body.data.organization;
  const again = await h.call(adminToken, "POST", `${A}/${org.id}/owner`, { email: right.email });
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(again.body.data.organization.invitedOwners.map((o) => o.email), [right.email]);
  assert.equal((await h.call(await h.tokenOf(wrong), "POST", `/organizations/${org.id}/invitation/accept`)).status, 404);
  // The same person again (an expired or lost e-mail) is not a conflict either.
  assert.equal((await h.call(adminToken, "POST", `${A}/${org.id}/owner`, { email: right.email })).status, 200);
  assert.equal(await OrganizationMemberModel.countDocuments({ organizationId: org.id }), 1);
  const rightToken = await h.tokenOf(right);
  assert.equal((await h.call(rightToken, "POST", `/organizations/${org.id}/owner`, { email: wrong.email })).status, 404);
  assert.equal((await h.call(rightToken, "POST", `${A}/${org.id}/owner`, { email: wrong.email })).status, 403, "administrators only");
  assert.equal(await AuditLogModel.countDocuments({ action: "ORGANIZATION_OWNER_INVITE", targetId: org.id }), 2);
  assert.equal((await h.call(adminToken, "POST", `${A}/64b000000000000000000000/owner`, { email: right.email })).status, 404);
});

test("BR-ACC-14: a bad name, address or a System Administrator as owner is refused, and leaves no organization or account behind", async (t) => {
  if (unavailable) return t.skip(unavailable);
  const before = await OrganizationModel.countDocuments();
  for (const [name, email] of [["A", "x@archtime.test"], ["Fine name", "not-an-address"], ["Fine name", undefined], ["Fine name", admin.email]]) {
    assert.equal((await open(name, email)).status, 400, `${name} / ${email}`);
  }
  // The invitation itself failing takes the new organization back.
  t.mock.method(MongoUserRepository.prototype, "createInvited", async () => { throw new Error("the database went away"); });
  assert.equal((await open("Half made", "half@archtime.test")).status, 500);
  assert.equal(await OrganizationModel.countDocuments(), before);
  assert.equal(await UserModel.countDocuments({ status: UserStatus.INVITED, email: "half@archtime.test" }), 0);
});
