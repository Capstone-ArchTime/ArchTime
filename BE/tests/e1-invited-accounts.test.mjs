// E1 / CF-05 / US-ORG-02: inviting someone without an account creates an invited account (no sign-in), holds a seat,
// e-mails an activation link valid 7 days; activating it sets the password and accepts the invitation.
import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { UserRole, UserStatus } from "../src/domain/entities/User.ts";
import { OrganizationRole } from "../src/domain/entities/Organization.ts";
import { AccountActivationUseCase } from "../src/application/use-cases/AccountActivationUseCase.ts";
import { OrganizationUseCases } from "../src/application/use-cases/organizations/OrganizationUseCases.ts";
import { organizationInvitationAnnouncer } from "../src/application/use-cases/organizations/organizationInvitationAnnouncer.ts";
import { LoginUseCase } from "../src/application/use-cases/LoginUseCase.ts";
import { hasUsablePassword } from "../src/application/use-cases/SignInMethods.ts";
import { MongoUserRepository } from "../src/infrastructure/repositories/MongoUserRepository.ts";
import { UserModel } from "../src/infrastructure/database/models/UserModel.ts";
import { BcryptHasher } from "../src/infrastructure/services/BcryptHasher.ts";
import { AppError } from "../src/shared/errors/AppError.ts";

const fails = (status, code) => (err) => err instanceof AppError && err.statusCode === status && (!code || err.code === code);
const quickHasher = { async hashPassword(p) { return `hashed:${p}`; } };
let seq = 0;
const nextId = (p) => `${p}${++seq}`;

/** In-memory users with the invited-account methods, behaving like MongoUserRepository. */
function userStore() {
  const users = [{ id: "olivia", name: "Olivia Owner", email: "olivia@acme.io", status: UserStatus.ACTIVE, isVerified: true, role: UserRole.USER }];
  return {
    users,
    async findById(id) { return users.find((u) => u.id === id) ?? null; },
    async findByEmail(email) { return users.find((u) => u.email === email) ?? null; },
    async createInvited(d) {
      const u = { id: nextId("u"), name: d.name, email: d.email, language: d.language ?? "en", role: UserRole.USER, status: UserStatus.INVITED, isVerified: false, passwordHash: "!invited:x", activationTokenHash: d.tokenHash, activationExpiresAt: d.expiresAt };
      users.push(u);
      return u;
    },
    async renewActivation(id, tokenHash, expiresAt) {
      const u = users.find((x) => x.id === id && x.status === UserStatus.INVITED);
      if (!u) return false;
      Object.assign(u, { activationTokenHash: tokenHash, activationExpiresAt: expiresAt });
      return true;
    },
    async activateInvited(email, tokenHash, passwordHash, now) {
      const u = users.find((x) => x.email === email && x.status === UserStatus.INVITED && x.activationTokenHash === tokenHash && x.activationExpiresAt > now);
      if (!u) return null;
      Object.assign(u, { passwordHash, status: UserStatus.ACTIVE, isVerified: true, activationTokenHash: undefined, activationExpiresAt: undefined });
      return u;
    },
    async findActivation(email) {
      const u = users.find((x) => x.email === email);
      return u ? { status: u.status, tokenHash: u.activationTokenHash ?? null, expiresAt: u.activationExpiresAt ?? null } : null;
    },
  };
}

function world({ ttlMs } = {}) {
  const users = userStore();
  const orgs = [];
  const orgMembers = [];
  const live = (m) => m.status !== "invited";
  const organizations = {
    async create(d) { const o = { id: nextId("org"), ...d }; orgs.push(o); return o; },
    async findById(id) { return orgs.find((o) => o.id === id) ?? null; },
    async findByIds(ids) { return orgs.filter((o) => ids.includes(o.id)); },
    async addMember(d) { const m = { id: nextId("om"), createdAt: new Date(), ...d }; orgMembers.push(m); return m; },
    async findMember(o, u) { return orgMembers.find((m) => m.organizationId === o && m.userId === u && live(m)) ?? null; },
    async findMemberOrInvitation(o, u) { return orgMembers.find((m) => m.organizationId === o && m.userId === u) ?? null; },
    async listInvited(o) { return orgMembers.filter((m) => m.organizationId === o && !live(m)); },
    async listInvitationsOfUser(u) { return orgMembers.filter((m) => m.userId === u && !live(m)); },
    async activateMember(id) { const m = orgMembers.find((x) => x.id === id && !live(x)); if (m) m.status = "active"; return m ?? null; },
    async listMembers(o) { return orgMembers.filter((m) => m.organizationId === o && live(m)); },
    async listMembershipsOfUser(u) { return orgMembers.filter((m) => m.userId === u && live(m)); },
    async removeMember(id) { const i = orgMembers.findIndex((m) => m.id === id); if (i < 0) return false; orgMembers.splice(i, 1); return true; },
  };
  const notices = [];
  const seatCalls = [];
  const activation = new AccountActivationUseCase(users, quickHasher, ttlMs, (userId) => orgUC.acceptPendingInvitations(userId).then(() => undefined));
  const orgUC = new OrganizationUseCases(organizations, users, { async findByOrganizationId() { return []; } }, {}, undefined,
    async (organizationId, insert) => { seatCalls.push(organizationId); return insert(); }, ttlMs ?? 7 * 86_400_000,
    async (notice) => { notices.push(notice); }, { issue: (email, language) => activation.issue(email, language) });
  return { users, orgs, orgMembers, notices, seatCalls, activation, orgUC };
}
const flush = () => new Promise((r) => setImmediate(r));

test("Inviting an email without an account creates an invited account, holds a seat and sends an activation link (AT-02)", async () => {
  const w = world();
  const org = await w.orgUC.create({ userId: "olivia", name: "Acme" });
  const member = await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "New.Person@Acme.io" });
  await flush();
  const account = w.users.users.find((u) => u.email === "new.person@acme.io");
  assert.equal(account.status, UserStatus.INVITED);
  assert.equal(account.isVerified, false);
  assert.equal(member.userId, account.id);
  assert.equal(member.status, "invited");
  assert.equal(member.role, OrganizationRole.MEMBER);
  assert.deepEqual(w.seatCalls, [org.id], "the invitation went through the seat reservation");
  assert.equal(w.notices.length, 1);
  assert.match(w.notices[0].activationToken, /^[a-f0-9]{64}$/);
  assert.notEqual(account.activationTokenHash, w.notices[0].activationToken, "only a hash of the token is stored");
  const days = (account.activationExpiresAt.getTime() - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7, "the link works for 7 days");
});

test("Activation sets the password, activates the account and accepts the waiting invitation", async () => {
  const w = world();
  const org = await w.orgUC.create({ userId: "olivia", name: "Acme" });
  await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "nina@acme.io" });
  await flush();
  const token = w.notices[0].activationToken;
  await assert.rejects(w.activation.activate({ email: "nina@acme.io", token, password: "short", confirmPassword: "short" }), fails(400));
  await assert.rejects(w.activation.activate({ email: "nina@acme.io", token, password: "Long-Enough-1", confirmPassword: "Other-Pass-1" }), fails(400));
  await assert.rejects(w.activation.activate({ email: "nina@acme.io", token: "f".repeat(64), password: "Long-Enough-1", confirmPassword: "Long-Enough-1" }), fails(400, "TOKEN_INVALID"));
  const result = await w.activation.activate({ email: "nina@acme.io", token, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" });
  assert.equal(result.email, "nina@acme.io");
  const account = w.users.users.find((u) => u.email === "nina@acme.io");
  assert.equal(account.status, UserStatus.ACTIVE);
  assert.equal(account.isVerified, true);
  assert.equal(account.passwordHash, "hashed:Long-Enough-1");
  assert.equal((await w.orgUC.get(org.id, account.id)).myRole, OrganizationRole.MEMBER, "the invitation was accepted");
  await assert.rejects(w.activation.activate({ email: "nina@acme.io", token, password: "Long-Enough-2", confirmPassword: "Long-Enough-2" }), fails(400), "a link works once");
});

test("An activation link older than 7 days is 410 ACTIVATION_EXPIRED and activates nothing", async () => {
  const w = world({ ttlMs: -1 });
  const org = await w.orgUC.create({ userId: "olivia", name: "Acme" });
  await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "late@acme.io" });
  await flush();
  await assert.rejects(
    w.activation.activate({ email: "late@acme.io", token: w.notices[0].activationToken, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" }),
    fails(410, "ACTIVATION_EXPIRED"),
  );
  assert.equal(w.users.users.find((u) => u.email === "late@acme.io").status, UserStatus.INVITED);
});

test("A second organization inviting the same invited person renews the link; activation accepts both invitations", async () => {
  const w = world();
  const a = await w.orgUC.create({ userId: "olivia", name: "Acme" });
  const b = await w.orgUC.create({ userId: "olivia", name: "Beta" });
  await w.orgUC.addMember({ organizationId: a.id, userId: "olivia", email: "sam@acme.io" });
  await w.orgUC.addMember({ organizationId: b.id, userId: "olivia", email: "sam@acme.io" });
  await flush();
  assert.equal(w.users.users.filter((u) => u.email === "sam@acme.io").length, 1, "one account");
  const [first, second] = w.notices.map((n) => n.activationToken);
  await assert.rejects(w.activation.activate({ email: "sam@acme.io", token: first, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" }), fails(400), "the older link stopped working");
  await w.activation.activate({ email: "sam@acme.io", token: second, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" });
  const sam = w.users.users.find((u) => u.email === "sam@acme.io");
  assert.equal((await w.orgUC.listMine(sam.id)).length, 2);
});

test("An existing account is invited as before, without an activation link", async () => {
  const w = world();
  w.users.users.push({ id: "dan", name: "Dan", email: "dan@acme.io", status: UserStatus.ACTIVE, isVerified: true, role: UserRole.USER });
  const org = await w.orgUC.create({ userId: "olivia", name: "Acme" });
  await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "dan@acme.io" });
  await flush();
  assert.equal(w.notices[0].activationToken, undefined);
  await assert.rejects(w.activation.issue("dan@acme.io"), fails(409), "an activated account never gets an activation link");
});

test("The invitation e-mail of a new account links to the activation page; others to the Organizations page", async () => {
  const sent = [];
  const announce = organizationInvitationAnnouncer({ notify: async () => {}, email: { async sendOrganizationInvitation(to, inv) { sent.push(inv.url); } }, appUrl: "https://app.example/" });
  const base = { organizationId: "o", organizationName: "Acme", inviteeUserId: "u", inviteeEmail: "a+b@acme.io", invitedByName: "Olivia", role: "member", expiresInDays: 7 };
  await announce({ ...base, activationToken: "ab".repeat(32) });
  await announce(base);
  assert.equal(sent[0], `https://app.example/activate?email=a%2Bb%40acme.io&token=${"ab".repeat(32)}`);
  assert.equal(sent[1], "https://app.example/organizations");
});

test("An invited account has no usable password and cannot sign in", async () => {
  assert.equal(hasUsablePassword("!invited:abc"), false);
  const users = { async findByEmailOrUsername() { return { id: "u", email: "x@acme.io", passwordHash: "!invited:abc", isVerified: false, status: UserStatus.INVITED, role: UserRole.USER }; } };
  const login = new LoginUseCase(users, new BcryptHasher(), { generateTokens() { throw new Error("must not sign in"); } });
  await assert.rejects(login.execute({ email: "x@acme.io", password: "anything-1" }), fails(401));
});

// ── the real repository (atomic activation needs a real MongoDB) ─────────────

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_invited_${randomUUID().slice(0, 8)}`;
let connected = false;
let unavailable = "MongoDB is not reachable";
before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
    await UserModel.syncIndexes();
    connected = true;
  } catch (error) {
    unavailable = `MongoDB is not usable: ${error.message}`;
  }
});
after(async () => {
  if (connected) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("MongoUserRepository: an invited account activates once, only with its token and before it expires", async (t) => {
  if (!connected) return t.skip(unavailable);
  const repo = new MongoUserRepository();
  const activation = new AccountActivationUseCase(repo, quickHasher);
  const { user, token } = await activation.issue("mongo.invitee@acme.io");
  assert.equal(user.status, UserStatus.INVITED);
  const stored = await UserModel.findById(user.id).select("+activationTokenHash +passwordHash").lean();
  assert.match(stored.activationTokenHash, /^[a-f0-9]{64}$/);
  assert.notEqual(stored.activationTokenHash, token);
  assert.ok(stored.passwordHash.startsWith("!invited:"));
  // Two activations at the same moment: exactly one wins.
  const tries = await Promise.allSettled([1, 2].map((n) => activation.activate({ email: "mongo.invitee@acme.io", token, password: `Long-Enough-${n}`, confirmPassword: `Long-Enough-${n}` })));
  assert.equal(tries.filter((r) => r.status === "fulfilled").length, 1);
  const active = await UserModel.findById(user.id).select("+activationTokenHash").lean();
  assert.equal(active.status, UserStatus.ACTIVE);
  assert.equal(active.isVerified, true);
  assert.equal(active.activationTokenHash, undefined, "the token is removed");
  await assert.rejects(activation.issue("mongo.invitee@acme.io"), fails(409));

  const expired = await new AccountActivationUseCase(repo, quickHasher, -1).issue("mongo.late@acme.io");
  await assert.rejects(activation.activate({ email: "mongo.late@acme.io", token: expired.token, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" }), fails(410, "ACTIVATION_EXPIRED"));
});
