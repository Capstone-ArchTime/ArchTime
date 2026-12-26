// E1 / CF-05 / US-ORG-02: inviting someone without an account creates an invited account (no sign-in), holds a seat,
// e-mails an activation link valid 7 days; activating it sets the password and accepts the invitation.
import "./setup-env.mjs";
import { ownedOrganization } from "./organization-fakes.mjs";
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
import { ResendOtpUseCase } from "../src/application/use-cases/ResendOtpUseCase.ts";
import { VerifyEmailUseCase } from "../src/application/use-cases/VerifyEmailUseCase.ts";
import { RefreshTokenUseCase } from "../src/application/use-cases/RefreshTokenUseCase.ts";
import { RegisterUseCase } from "../src/application/use-cases/RegisterUseCase.ts";
import { OtpCodeService } from "../src/infrastructure/services/OtpCodeService.ts";
import { OrganizationMemberModel } from "../src/infrastructure/database/models/OrganizationMemberModel.ts";
import { MongoOrganizationRepository } from "../src/infrastructure/repositories/MongoOrganizationRepository.ts";
import { hasUsablePassword } from "../src/application/use-cases/SignInMethods.ts";
import { MongoProjectMemberRepository } from "../src/infrastructure/repositories/MongoProjectMemberRepository.ts";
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
    async deleteInvited(id) { const i = users.findIndex((u) => u.id === id && u.status === UserStatus.INVITED); if (i < 0) return false; users.splice(i, 1); return true; },
    async existsByEmail(email) { return users.some((u) => u.email === email); },
    async findActivation(email) {
      const u = users.find((x) => x.email === email);
      return u ? { status: u.status, tokenHash: u.activationTokenHash ?? null, expiresAt: u.activationExpiresAt ?? null } : null;
    },
  };
}

function world({ ttlMs, serialSeats = false, serialEmails = false } = {}) {
  const users = userStore();
  const orgs = [];
  const orgMembers = [];
  const live = (m) => m.status !== "invited" && m.status !== "suspended";
  const invited = (m) => m.status === "invited";
  const organizations = {
    async create(d) { const o = { id: nextId("org"), ...d }; orgs.push(o); return o; },
    async findById(id) { return orgs.find((o) => o.id === id) ?? null; },
    async findByIds(ids) { return orgs.filter((o) => ids.includes(o.id)); },
    async addMember(d) { const m = { id: nextId("om"), createdAt: new Date(), ...d }; orgMembers.push(m); return m; },
    async findMember(o, u) { return orgMembers.find((m) => m.organizationId === o && m.userId === u && live(m)) ?? null; },
    async findMemberOrInvitation(o, u) { return orgMembers.find((m) => m.organizationId === o && m.userId === u) ?? null; },
    async listInvited(o) { return orgMembers.filter((m) => m.organizationId === o && invited(m)); },
    async listSuspended(organizationId) { return orgMembers.filter((m) => m.organizationId === organizationId && m.status === "suspended"); },
    async setMemberStatus(id, from, to) {
      const m = orgMembers.find((x) => x.id === id && (from === "active" ? x.status !== "invited" && x.status !== "suspended" : x.status === from));
      if (m) m.status = to;
      return m ?? null;
    },
    async listInvitationsOfUser(u) { return orgMembers.filter((m) => m.userId === u && invited(m)); },
    async activateMember(id, invitedAfter) { const m = orgMembers.find((x) => x.id === id && invited(x) && (!invitedAfter || x.createdAt > invitedAfter)); if (m) m.status = "active"; return m ?? null; },
    async listMembers(o) { return orgMembers.filter((m) => m.organizationId === o && live(m)); },
    async listMembershipsOfUser(u) { return orgMembers.filter((m) => m.userId === u && live(m)); },
    async removeMember(id) { const i = orgMembers.findIndex((m) => m.id === id); if (i < 0) return false; orgMembers.splice(i, 1); return true; },
  };
  const notices = [];
  const seatCalls = [];
  let seatTail = Promise.resolve();
  const emailLocks = [];
  let emailTail = Promise.resolve();
  const activation = new AccountActivationUseCase(users, quickHasher, ttlMs, (userId) => orgUC.acceptPendingInvitations(userId));
  const orgUC = new OrganizationUseCases(organizations, users, { async findByOrganizationId() { return []; } }, {}, undefined,
    async (organizationId, insert) => {
      seatCalls.push(organizationId);
      if (!serialSeats) return insert();
      const run = seatTail.then(insert); // one insert at a time, like the seat lease of AiCreditService.reserveSeat
      seatTail = run.catch(() => undefined);
      return run;
    }, ttlMs ?? 7 * 86_400_000,
    async (notice) => { notices.push(notice); }, { issue: (email, language) => activation.issue(email, language), discard: (id) => activation.discard(id) },
    undefined,
    async (email, work) => {
      emailLocks.push(email);
      if (!serialEmails) return work();
      const run = emailTail.then(work); // one invitation per email at a time, like withOrganizationLock(…, "invitee")
      emailTail = run.catch(() => undefined);
      return run;
    });
  return { users, orgs, orgMembers, organizations, notices, seatCalls, emailLocks, activation, orgUC };
}
const flush = () => new Promise((r) => setImmediate(r));

test("Inviting an email without an account creates an invited account, holds a seat and sends an activation link (AT-02)", async () => {
  const w = world();
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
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
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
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
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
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
  const a = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  const b = await ownedOrganization(w.organizations, { userId: "olivia", name: "Beta" });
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
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "dan@acme.io" });
  await flush();
  assert.equal(w.notices[0].activationToken, undefined);
  await assert.rejects(w.activation.issue("dan@acme.io"), fails(409), "an activated account never gets an activation link");
});

test("The member list says when each invitation expires; an expired one is marked, and inviting again replaces it", async () => {
  const w = world();
  w.users.users.push({ id: "dan", name: "Dan", email: "dan@acme.io", status: UserStatus.ACTIVE, isVerified: true, role: UserRole.USER });
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  const invited = await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "dan@acme.io" });
  const days = (invited.expiresAt.getTime() - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7, "a new invitation expires after the 7-day lifetime");
  assert.equal(invited.expired, false);

  let rows = await w.orgUC.listMembers(org.id, "olivia");
  const owner = rows.find((r) => r.userId === "olivia");
  assert.equal("expiresAt" in owner, false, "a membership has no expiry");
  assert.equal(rows.find((r) => r.userId === "dan").expired, false);

  w.orgMembers.find((m) => m.userId === "dan").createdAt = new Date(Date.now() - 8 * 86_400_000);
  rows = await w.orgUC.listMembers(org.id, "olivia");
  const late = rows.find((r) => r.userId === "dan");
  assert.equal(late.status, "invited");
  assert.equal(late.expired, true, "an invitation past its lifetime is not shown as waiting for an answer");
  assert.ok(late.expiresAt.getTime() < Date.now());

  const again = await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "dan@acme.io" });
  assert.equal(again.expired, false);
  rows = await w.orgUC.listMembers(org.id, "olivia");
  assert.deepEqual(rows.filter((r) => r.userId === "dan").map((r) => [r.id, r.expired]), [[again.id, false]], "the expired invitation was replaced");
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

// ── review E1-20261213-01 cycle 1: regressions ───────────────────────────────

test("C-02: an invited account gets no sign-up code, cannot verify one, and cannot refresh a session", async () => {
  const w = world();
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "ivy@acme.io" });
  const otps = [];
  const otpRepo = {
    async deleteByEmail() {}, async create(email, codeHash, expiresAt) { const o = { id: `otp${otps.length}`, email, codeHash, expiresAt, attempts: 0 }; otps.push(o); return o; },
    async findLatestByEmail(email) { return otps.filter((o) => o.email === email).at(-1) ?? null; },
    async takeAttempt(id) { const o = otps.find((x) => x.id === id); o.attempts++; return o; },
  };
  const codes = new OtpCodeService("test-secret");
  let mailed = 0;
  await new ResendOtpUseCase(w.users, otpRepo, { async sendOtp() { mailed++; } }, codes).execute({ email: "ivy@acme.io" });
  assert.equal(otps.length, 0, "no code is created for an invited account");
  assert.equal(mailed, 0);
  // Even with a code planted for it (from before the invitation), verifying it is refused and gives no session.
  await otpRepo.create("ivy@acme.io", codes.hash("ivy@acme.io", "123456"), new Date(Date.now() + 60_000));
  const jwt = { generateTokens() { throw new Error("must not sign in"); } };
  await assert.rejects(new VerifyEmailUseCase(w.users, otpRepo, jwt, codes).execute({ email: "ivy@acme.io", otp: "123456" }), fails(400));
  const ivy = w.users.users.find((u) => u.email === "ivy@acme.io");
  assert.equal(ivy.isVerified, false);
  // A session that somehow exists for it is not refreshed.
  ivy.isVerified = true;
  const refresh = new RefreshTokenUseCase(w.users, { verifyRefreshToken: () => ({ userId: ivy.id, version: 0 }), generateAccessToken() { throw new Error("must not refresh"); } });
  await assert.rejects(refresh.execute({ refreshToken: "x" }), fails(401));
});

test("C-08: registering an invited email answers exactly like any registered email", async () => {
  const w = world();
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "ivy@acme.io" });
  const register = new RegisterUseCase(w.users, {}, quickHasher, {}, {});
  const messages = [];
  for (const email of ["ivy@acme.io", "olivia@acme.io"]) {
    await assert.rejects(register.execute({ name: "X", email, password: "Long-Enough-1" }), (e) => { messages.push([e.statusCode, e.code, e.message]); return true; });
  }
  assert.deepEqual(messages[0], messages[1]);
});

test("C-05: a failed invitation never leaves an invited account behind, nor breaks the link the person already has", async () => {
  const w = world();
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  // A new email whose invitation cannot be stored: the account made for it is taken back.
  const addMember = w.organizations.addMember;
  w.organizations.addMember = async () => { throw Object.assign(new Error("write failed"), { code: 11000 }); };
  await assert.rejects(w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "gone@acme.io" }));
  assert.equal(w.users.users.find((u) => u.email === "gone@acme.io"), undefined);
  w.organizations.addMember = addMember;
  // An account still invited by another organization: a failing second invitation keeps its first link working.
  const other = await ownedOrganization(w.organizations, { userId: "olivia", name: "Beta" });
  await w.orgUC.addMember({ organizationId: other.id, userId: "olivia", email: "kept@acme.io" });
  await flush();
  const firstToken = w.notices.at(-1).activationToken;
  w.organizations.addMember = async () => { throw new Error("write failed"); };
  await assert.rejects(w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "kept@acme.io" }));
  w.organizations.addMember = addMember;
  await w.activation.activate({ email: "kept@acme.io", token: firstToken, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" });
});

test("C-06/C-09: activation reports what it accepted; an invitation expired at that moment is not accepted", async () => {
  const w = world();
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  await w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "ivy@acme.io" });
  await flush();
  const joined = await w.activation.activate({ email: "ivy@acme.io", token: w.notices[0].activationToken, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" });
  assert.equal(joined.acceptedInvitations, 1);
  assert.equal(joined.invitationsPending, false);

  const late = world();
  const org2 = await ownedOrganization(late.organizations, { userId: "olivia", name: "Acme" });
  await late.orgUC.addMember({ organizationId: org2.id, userId: "olivia", email: "late@acme.io" });
  await flush();
  late.orgMembers.find((m) => m.status === "invited").createdAt = new Date(Date.now() - 8 * 86_400_000); // the invitation expired, the link not yet
  const result = await late.activation.activate({ email: "late@acme.io", token: late.notices[0].activationToken, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" });
  assert.equal(result.acceptedInvitations, 0, "the expired invitation (and its seat) is not taken");
  assert.ok(!/joined/.test(result.message));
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

test("MongoOrganizationRepository.activateMember refuses an invitation older than invitedAfter in the same write (C-06)", async (t) => {
  if (!connected) return t.skip(unavailable);
  const repo = new MongoOrganizationRepository();
  const old = await OrganizationMemberModel.create({ organizationId: "org-c06", userId: "u-old", role: "member", status: "invited", createdAt: new Date(Date.now() - 8 * 86_400_000) });
  const fresh = await OrganizationMemberModel.create({ organizationId: "org-c06", userId: "u-new", role: "member", status: "invited" });
  const cutoff = new Date(Date.now() - 7 * 86_400_000);
  assert.equal(await repo.activateMember(String(old._id), cutoff), null);
  assert.equal((await repo.activateMember(String(fresh._id), cutoff))?.status, "active");
});

test("MongoOrganizationRepository: a suspended member gives no access and changes status only from the expected one (BR-ORG-06)", async (t) => {
  if (!connected) return t.skip(unavailable);
  const repo = new MongoOrganizationRepository();
  const owner = await OrganizationMemberModel.create({ organizationId: "org-s", userId: "u-owner", role: "owner", status: "active" });
  // A membership written before statuses existed has none at all: it is active and can be suspended.
  const legacy = await OrganizationMemberModel.collection.insertOne({ organizationId: "org-s", userId: "u-legacy", role: "member", createdAt: new Date(), updatedAt: new Date() });
  const legacyId = String(legacy.insertedId);
  const suspended = await repo.setMemberStatus(legacyId, "active", "suspended");
  assert.equal(suspended?.status, "suspended");
  assert.equal(await repo.setMemberStatus(legacyId, "active", "suspended"), null, "only from the expected status");
  assert.equal(await repo.findMember("org-s", "u-legacy"), null, "no access while suspended");
  assert.deepEqual((await repo.listMembers("org-s")).map((m) => m.userId), ["u-owner"]);
  assert.deepEqual((await repo.listSuspended("org-s")).map((m) => m.userId), ["u-legacy"]);
  assert.equal((await repo.findMemberOrInvitation("org-s", "u-legacy"))?.status, "suspended");
  await repo.setMemberStatus(String(owner._id), "active", "suspended");
  assert.equal(await repo.countOwners("org-s"), 0, "a suspended owner is not counted");
  assert.equal((await repo.setMemberStatus(legacyId, "suspended", "active"))?.status, "active");
  assert.ok(await repo.findMember("org-s", "u-legacy"));
});

test("R-03: two invitations to the same new email at once leave one account, one invitation and a working link", async () => {
  const w = world({ serialSeats: true });
  const org = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  const results = await Promise.allSettled([
    w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "twice@acme.io" }),
    w.orgUC.addMember({ organizationId: org.id, userId: "olivia", email: "twice@acme.io" }),
  ]);
  await flush();
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.ok(results.some((r) => r.status === "rejected" && fails(409)(r.reason)), "the second is refused as already invited");
  const accounts = w.users.users.filter((u) => u.email === "twice@acme.io");
  assert.equal(accounts.length, 1, "the account the first invitation created was not deleted");
  const invitations = w.orgMembers.filter((m) => m.organizationId === org.id && m.status === "invited");
  assert.equal(invitations.length, 1);
  assert.equal(invitations[0].userId, accounts[0].id, "no invitation without its account");
  assert.equal(w.notices.length, 1);
  const done = await w.activation.activate({ email: "twice@acme.io", token: w.notices[0].activationToken, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" });
  assert.equal(done.acceptedInvitations, 1, "the link e-mailed by the first invitation still works");
});

test("R-03: issue() reports created only for an account it created, never for a renewal", async () => {
  const w = world();
  const first = await w.activation.issue("renew@acme.io");
  const second = await w.activation.issue("renew@acme.io");
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(first.user.id, second.user.id);
});

test("C-09: an invitation that fails on activation does not hide the ones already accepted", async () => {
  const w = world();
  const a = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  const b = await ownedOrganization(w.organizations, { userId: "olivia", name: "Beta" });
  await w.orgUC.addMember({ organizationId: a.id, userId: "olivia", email: "two@acme.io" });
  await w.orgUC.addMember({ organizationId: b.id, userId: "olivia", email: "two@acme.io" });
  await flush();
  const activate = w.organizations.activateMember;
  let calls = 0;
  w.organizations.activateMember = async (...args) => { if (++calls === 2) throw new Error("write failed"); return activate(...args); };
  const token = w.notices.at(-1).activationToken;
  const result = await w.activation.activate({ email: "two@acme.io", token, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" });
  assert.equal(result.acceptedInvitations, 1);
  assert.equal(result.invitationsPending, true, "the person is told one invitation still waits");
});

test("MongoProjectMemberRepository.setOwnershipGrant records and clears the ownership marker with the role (R-01)", async (t) => {
  if (!connected) return t.skip(unavailable);
  const repo = new MongoProjectMemberRepository();
  const projectId = `p-${randomUUID()}`;
  const row = await repo.addMember({ projectId, userId: "u1", email: "u1@acme.io", name: "U One", role: "developer-analyst", status: "active", invitedBy: "o1" });
  const granted = await repo.setOwnershipGrant(row.id, { role: "project-maintainer", ownershipGrant: true, roleBeforeOwnership: "developer-analyst" });
  assert.equal(granted.role, "project-maintainer");
  assert.equal(granted.ownershipGrant, true);
  assert.equal(granted.roleBeforeOwnership, "developer-analyst");
  const back = await repo.setOwnershipGrant(row.id, { role: "developer-analyst", ownershipGrant: false });
  assert.equal(back.role, "developer-analyst");
  assert.equal(back.ownershipGrant, undefined);
  assert.equal(back.roleBeforeOwnership, undefined);
  assert.equal((await repo.findByProjectAndUserId(projectId, "u1")).invitedBy, "o1");
});

test("R-03: an invitation that fails never deletes an account another organization has invited meanwhile", async () => {
  const w = world();
  const a = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  const b = await ownedOrganization(w.organizations, { userId: "olivia", name: "Beta" });
  const add = w.organizations.addMember;
  w.organizations.addMember = async (d) => {
    if (d.organizationId !== a.id) return add(d);
    // While Acme's write is on its way, Beta invites the account Acme has just created; then Acme's write fails.
    await w.orgUC.addMember({ organizationId: b.id, userId: "olivia", email: "shared@acme.io" });
    throw new Error("write failed");
  };
  await assert.rejects(w.orgUC.addMember({ organizationId: a.id, userId: "olivia", email: "shared@acme.io" }), /write failed/);
  const account = w.users.users.find((u) => u.email === "shared@acme.io");
  assert.ok(account, "the account Beta's invitation uses is kept");
  assert.ok(w.orgMembers.some((m) => m.organizationId === b.id && m.userId === account.id));
});

test("A5: two organizations inviting the same new email at once create one account; each keeps its invitation", async () => {
  const w = world({ serialEmails: true });
  const acme = await ownedOrganization(w.organizations, { userId: "olivia", name: "Acme" });
  const globex = await ownedOrganization(w.organizations, { userId: "olivia", name: "Globex" });
  const results = await Promise.allSettled([
    w.orgUC.addMember({ organizationId: acme.id, userId: "olivia", email: "Shared@Acme.io" }),
    w.orgUC.addMember({ organizationId: globex.id, userId: "olivia", email: "shared@acme.io" }),
  ]);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "fulfilled"]);
  const accounts = w.users.users.filter((u) => u.email === "shared@acme.io");
  assert.equal(accounts.length, 1, "one invited account");
  const invitations = w.orgMembers.filter((m) => m.userId === accounts[0].id && m.status === "invited");
  assert.deepEqual(invitations.map((m) => m.organizationId).sort(), [acme.id, globex.id].sort());
  assert.deepEqual(w.emailLocks, ["shared@acme.io", "shared@acme.io"], "both took the lock of the normalized email");
  await flush();
  // The newest link activates the account, and activation accepts both invitations.
  const token = w.notices.filter((n) => n.inviteeEmail === "shared@acme.io").at(-1).activationToken;
  await w.activation.activate({ email: "shared@acme.io", token, password: "Long-Enough-1", confirmPassword: "Long-Enough-1" });
  assert.equal(w.orgMembers.filter((m) => m.userId === accounts[0].id && m.status === "active").length, 2);
});
