import test from "node:test";
import assert from "node:assert/strict";
import { OrganizationUseCases } from "../src/application/use-cases/organizations/OrganizationUseCases.ts";
import { organizationInvitationAnnouncer, ORGANIZATION_INVITATIONS_PATH } from "../src/application/use-cases/organizations/organizationInvitationAnnouncer.ts";
import { organizationInvitationMail } from "../src/infrastructure/services/email-templates.ts";

// UC-28: an invitation to an organization tells the invited person by e-mail and in the bell.

function fixture(announce) {
  const members = [{ id: "m-alice", organizationId: "acme", userId: "alice", role: "owner", status: "active", createdAt: new Date() }];
  const people = {
    alice: { id: "alice", name: "Alice Owner", email: "alice@acme.io" },
    dora: { id: "dora", name: "Dora Beta", email: "dora@beta.io", language: "vi" },
  };
  const users = {
    findByEmail: async email => Object.values(people).find(p => p.email === email) ?? null,
    findById: async id => people[id] ?? null,
  };
  const organizations = {
    findById: async id => ({ id, name: "Acme <Corp>", createdBy: "alice" }),
    findMember: async (org, userId) => members.find(m => m.userId === userId && m.status === "active") ?? null,
    findMemberOrInvitation: async (org, userId) => members.find(m => m.userId === userId) ?? null,
    addMember: async data => { const m = { id: `m-${data.userId}`, createdAt: new Date(), ...data }; members.push(m); return m; },
    removeMember: async () => true,
  };
  const uc = new OrganizationUseCases(organizations, users, {}, {}, undefined, undefined, 7 * 86_400_000, announce);
  return { uc, members };
}
const settle = () => new Promise(r => setTimeout(r, 20)); // the announcement runs after addMember returns

test("UC-28: inviting someone announces it with the organization, the inviter, the role and the 7-day window", async () => {
  const notices = [];
  const { uc } = fixture(async n => { notices.push(n); });
  const view = await uc.addMember({ organizationId: "acme", userId: "alice", email: "dora@beta.io", role: "member" });
  assert.equal(view.status, "invited");
  await settle();
  assert.deepEqual(notices, [{
    organizationId: "acme", organizationName: "Acme <Corp>", inviteeUserId: "dora", inviteeEmail: "dora@beta.io",
    inviteeLanguage: "vi", invitedByName: "Alice Owner", role: "member", expiresInDays: 7,
  }]);
});

test("UC-28: an announcement that fails (mail server down) never fails or undoes the invitation", async () => {
  const warn = console.warn; const warnings = []; console.warn = (...a) => warnings.push(a.join(" "));
  try {
    const { uc, members } = fixture(async () => { throw new Error("SMTP 535 bad credentials"); });
    const view = await uc.addMember({ organizationId: "acme", userId: "alice", email: "dora@beta.io" });
    await settle();
    assert.equal(view.status, "invited");
    assert.ok(members.some(m => m.userId === "dora" && m.status === "invited"));
    assert.ok(warnings.some(w => /not announced/.test(w) && /535/.test(w)));
  } finally { console.warn = warn; }
});

test("UC-28: the announcer stores a bell notification and sends an e-mail, each even when the other fails", async () => {
  const notice = { organizationId: "acme", organizationName: "Acme", inviteeUserId: "dora", inviteeEmail: "dora@beta.io", inviteeLanguage: "vi", invitedByName: "Alice Owner", role: "member", expiresInDays: 7 };
  const stored = []; const mails = [];
  await organizationInvitationAnnouncer({
    notify: async list => { stored.push(...list); return list; },
    email: { sendOrganizationInvitation: async (to, inv, lang) => { mails.push({ to, inv, lang }); } },
    appUrl: "http://localhost:5173/",
  })(notice);
  assert.deepEqual(stored, [{ userId: "dora", kind: "organization.invitation", link: ORGANIZATION_INVITATIONS_PATH, params: { organizationId: "acme", organizationName: "Acme", invitedByName: "Alice Owner", role: "member" } }]);
  assert.deepEqual(mails, [{ to: "dora@beta.io", lang: "vi", inv: { organizationName: "Acme", invitedByName: "Alice Owner", role: "member", url: "http://localhost:5173/organizations", expiresInDays: 7 } }]);

  const warn = console.warn; console.warn = () => {};
  try {
    const stored2 = [];
    await organizationInvitationAnnouncer({
      notify: async list => { stored2.push(...list); return list; },
      email: { sendOrganizationInvitation: async () => { throw new Error("SMTP down"); } },
      appUrl: "http://x",
    })(notice);
    assert.equal(stored2.length, 1, "the bell notification is stored although the e-mail failed");
    const mails2 = [];
    await organizationInvitationAnnouncer({
      notify: async () => { throw new Error("db down"); },
      email: { sendOrganizationInvitation: async to => { mails2.push(to); } },
      appUrl: "http://x",
    })(notice);
    assert.deepEqual(mails2, ["dora@beta.io"], "the e-mail is sent although the notification failed");
  } finally { console.warn = warn; }
});

test("UC-28: the invitation e-mail reads in the invitee's language and escapes names", () => {
  const inv = { organizationName: "Acme <Corp>", invitedByName: "Alice & Bob", role: "owner", url: "http://localhost:5173/organizations?a=1&b=2", expiresInDays: 7 };
  const en = organizationInvitationMail(inv, "en");
  assert.equal(en.subject, "ArchTime — Acme <Corp> invited you to join");
  assert.match(en.html, /<strong>Alice &amp; Bob<\/strong> invited you to join the organization <strong>Acme &lt;Corp&gt;<\/strong> as an <strong>owner<\/strong>/);
  assert.match(en.html, /href="http:\/\/localhost:5173\/organizations\?a=1&amp;b=2"/);
  assert.match(en.text, /Alice & Bob invited you to join the organization Acme <Corp> as an owner\./);
  assert.match(en.text, /7 days/);
  const vi = organizationInvitationMail({ ...inv, role: "member" }, "vi");
  assert.equal(vi.subject, "ArchTime — Acme <Corp> mời bạn tham gia");
  assert.match(vi.html, /với vai trò <strong>thành viên<\/strong>/);
  assert.match(vi.text, /trong 7 ngày/);
});
