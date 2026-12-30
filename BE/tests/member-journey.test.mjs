// Joining a workspace and learning in it: one kind of invitation, the learning path given on joining, documents, and who
// hears about a proposal. The whole back end on a throwaway MongoDB; no mail leaves (the sender is replaced).
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { NodemailerEmailService } from "../src/infrastructure/services/NodemailerEmailService.ts";
import { ProjectMemberModel } from "../src/infrastructure/database/models/ProjectMemberModel.ts";
import { ProjectInvitationModel } from "../src/infrastructure/database/models/ProjectInvitationModel.ts";
import { OrganizationMemberModel } from "../src/infrastructure/database/models/OrganizationMemberModel.ts";
import { SpaceAccountModel } from "../src/infrastructure/database/models/BillingModels.ts";
import { MongoMaterialStore } from "../src/infrastructure/repositories/MongoMaterialStore.ts";
import { MAX_MATERIAL_BYTES } from "../src/domain/onboarding/materialFile.ts";

NodemailerEmailService.prototype.sendProjectInvitation = async () => {};
const PM = "project-maintainer", MEMBER = "developer-analyst";

let h, n = 0;
before(async () => { h = await startWorkflowApp("journey"); });
after(async () => { if (!h.unavailable) await h.stop(); });

const person = async key => { const user = await h.user(`${key}${++n}`); return { ...user, token: await h.tokenOf(user) }; };
const bell = async (who, prefix) => (await h.call(who.token, "GET", "/notifications?limit=50")).body.data.items.filter(x => x.kind.startsWith(prefix));
const ok = (res, status = 200) => { assert.equal(res.status, status, res.text); return res.body.data; };
/** The direct route, then the person's own acceptance. */
async function join(owner, projectId, who, role = MEMBER) {
  ok(await h.call(owner.token, "POST", `/projects/${projectId}/members`, { email: who.email, name: "New", role }), 201);
  const { token } = await ProjectInvitationModel.findOne({ projectId, email: who.email, status: "pending" }).lean();
  return h.call(who.token, "POST", `/invitations/${token}/accept`);
}
const LINK = { kind: "material", title: "Read this", body: "", material: { source: "link", url: "https://docs.example.com/guide.pdf", name: "Guide", type: "pdf" } };
const newPath = async (who, projectId, extra = {}) => ok(await h.call(who.token, "POST", `/projects/${projectId}/onboarding-paths`, { title: "Start here", status: "published", steps: [LINK], ...extra }), 201).path;
const mine = async who => ok(await h.call(who.token, "GET", "/onboarding/me")).paths;

test("adding a member sends an invitation: nobody is in before accepting, and an old waiting row does not block it", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const owner = await person("owner"), guest = await person("guest"), projectId = await h.project(owner);
  await ProjectMemberModel.create({ projectId, email: guest.email, name: "old", role: MEMBER, status: "invited" });

  const { member } = ok(await h.call(owner.token, "POST", `/projects/${projectId}/members`, { email: guest.email, name: "Guest" }), 201);
  assert.deepEqual([member.status, member.email, member.token], ["invited", guest.email, undefined]);
  assert.equal(await ProjectMemberModel.countDocuments({ projectId, userId: guest.id }), 0);
  assert.equal((await h.call(guest.token, "GET", `/projects/${projectId}/tasks`)).status, 403);
  assert.equal((await bell(guest, "workspace.invitation")).length, 1);
  assert.equal(ok(await h.call(owner.token, "GET", `/projects/${projectId}/invitations`)).invitations.length, 1);

  const { token } = await ProjectInvitationModel.findOne({ projectId, email: guest.email }).lean();
  ok(await h.call(guest.token, "POST", `/invitations/${token}/accept`));
  assert.deepEqual((await ProjectMemberModel.find({ projectId, email: guest.email }).lean()).map(m => [m.userId, m.status]), [[guest.id, "active"]]);
  assert.equal((await h.call(guest.token, "GET", `/projects/${projectId}/tasks`)).status, 200);
  assert.equal((await h.call(owner.token, "POST", `/projects/${projectId}/members`, { email: guest.email, name: "Guest" })).status, 409);
});

test("a published path marked for new members is given once on joining; drafts, unmarked paths and managers are left out", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const owner = await person("owner"), early = await person("early"), late = await person("late"), manager = await person("manager");
  const projectId = await h.project(owner, { members: [[early, MEMBER]] });
  const auto = await newPath(owner, projectId, { title: "Auto", autoAssign: true });
  assert.equal(auto.autoAssign, true);
  await newPath(owner, projectId, { title: "Draft", autoAssign: true, status: "draft" });
  const manual = await newPath(owner, projectId, { title: "By hand" });
  assert.equal(manual.autoAssign, false);
  assert.deepEqual(await mine(early), [], "those already there are not given it");

  ok(await join(owner, projectId, late));
  assert.deepEqual((await mine(late)).map(p => [p.title, p.assignedBy]), [["Auto", "auto"]]);
  assert.equal((await bell(late, "onboarding.assigned")).length, 1);
  ok(await join(owner, projectId, manager, PM));
  assert.deepEqual(await mine(manager), []);

  // By hand it still works, and giving an automatic one again keeps a single assignment.
  ok(await h.call(owner.token, "POST", `/projects/${projectId}/onboarding-paths/${manual.id}/assignments`, { userIds: [late.id] }));
  ok(await h.call(owner.token, "POST", `/projects/${projectId}/onboarding-paths/${auto.id}/assignments`, { userIds: [late.id] }));
  assert.deepEqual((await mine(late)).map(p => p.title).sort(), ["Auto", "By hand"]);
  assert.equal((await bell(late, "onboarding.assigned")).length, 2);

  // Leaving and coming back does not start a second copy.
  await ProjectMemberModel.deleteOne({ projectId, userId: late.id });
  ok(await join(owner, projectId, late));
  assert.equal((await mine(late)).filter(p => p.title === "Auto").length, 1);
});

// ── Documents ────────────────────────────────────────────────────────────────

const zip = (...parts) => Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from(["[Content_Types].xml", ...parts].join("\0"))]);
const pdf = Buffer.from("%PDF-1.7\nhello");
const upload = async (who, projectId, bytes, name = "Tài liệu.pdf", type = "application/pdf") => {
  const res = await fetch(`${h.base}/projects/${projectId}/onboarding-materials`, { method: "POST", body: bytes, headers: { Authorization: `Bearer ${who.token}`, "Content-Type": type, "X-File-Name": encodeURIComponent(name) } });
  const text = await res.text();
  return { status: res.status, text, body: JSON.parse(text) };
};
const download = (who, projectId, fileId) => fetch(`${h.base}/projects/${projectId}/onboarding-materials/${fileId}`, { headers: { Authorization: `Bearer ${who.token}` } });

test("documents: managers upload, members download, visitors neither; the type comes from the bytes", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const owner = await person("owner"), dev = await person("dev"), visitor = await person("visitor");
  const projectId = await h.project(owner, { members: [[dev, MEMBER]] }), other = await h.project(owner, { name: "other" });

  const { material } = ok(await upload(owner, projectId, pdf), 201);
  assert.deepEqual([material.source, material.type, material.name, material.size], ["upload", "pdf", "Tài liệu.pdf", pdf.length]);
  assert.equal(ok(await upload(owner, projectId, zip("word/document.xml"), "a.docx", "text/html"), 201).material.type, "docx", "the declared type is ignored");
  assert.equal(ok(await upload(owner, projectId, zip("ppt/presentation.xml"), "../../b.pdf"), 201).material.name, "b.pdf.pptx");
  for (const [what, bytes] of [["html", Buffer.from("<script>")], ["macros", zip("word/document.xml", "word/vbaProject.bin")], ["a plain zip", zip("x")], ["empty", Buffer.alloc(0)]]) {
    assert.equal((await upload(owner, projectId, bytes)).status, 400, what);
  }
  const large = Buffer.alloc(MAX_MATERIAL_BYTES + 1); pdf.copy(large);
  assert.equal((await upload(owner, projectId, large)).status, 413);
  for (const who of [dev, visitor]) assert.equal((await upload(who, projectId, pdf)).status, 403);

  const got = await download(dev, projectId, material.fileId);
  assert.equal(got.status, 200);
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), pdf);
  assert.match(got.headers.get("content-disposition"), /^attachment; filename="T_i li_u\.pdf"; filename\*=UTF-8''T%C3%A0i/);
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await download(visitor, projectId, material.fileId)).status, 403);
  assert.equal((await download(owner, other, material.fileId)).status, 404, "another project's file");

  // In a path: stored facts win over what the editor sends, and a file of another project is refused.
  const step = { ...LINK, material: { source: "upload", fileId: material.fileId, name: "renamed.exe", type: "pptx" } };
  const path = await newPath(owner, projectId, { steps: [step] });
  assert.deepEqual([path.steps[0].material.name, path.steps[0].material.type], ["Tài liệu.pdf", "pdf"]);
  assert.equal((await h.call(owner.token, "POST", `/projects/${other}/onboarding-paths`, { title: "x", steps: [step] })).status, 400);

  // A day later the files no path uses go; the one in use stays.
  assert.equal(await new MongoMaterialStore().removeUnused(projectId, new Date()), 0);
  assert.equal(await new MongoMaterialStore().removeUnused(projectId, new Date(Date.now() + 25 * 3_600_000)), 2);
  assert.equal((await download(dev, projectId, material.fileId)).status, 200);
});

test("document links are plain https addresses", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const owner = await person("owner"), projectId = await h.project(owner);
  for (const url of ["http://a.example/x", "javascript:alert(1)", "https://user:pw@a.example/x", "file:///etc/passwd", ""]) {
    const res = await h.call(owner.token, "POST", `/projects/${projectId}/onboarding-paths`, { title: "x", steps: [{ ...LINK, material: { source: "link", url } }] });
    assert.equal(res.status, 400, url);
  }
});

// ── Proposals ────────────────────────────────────────────────────────────────

const propose = async (who, projectId) => ok(await h.call(who.token, "POST", `/projects/${projectId}/approvals`, { title: "Split the API", type: "architecture_change", data: { diagram: { components: [{ id: "api", name: "api", kind: "Service", description: "", pathPrefixes: ["src/api/"] }], dependencies: [] } } }), 201).approval;

test("a proposal rings for the owner and managers, its decision for the author with the reason", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const owner = await person("owner"), pm = await person("pm"), dev = await person("dev"), peer = await person("peer");
  const projectId = await h.project(owner, { members: [[pm, PM], [dev, MEMBER], [peer, MEMBER]] });
  const approval = await propose(dev, projectId);
  for (const who of [owner, pm]) {
    const [notice] = await bell(who, "approval.");
    assert.equal(notice.kind, "approval.requested");
    assert.deepEqual([notice.params.approvalId, notice.params.title, notice.params.requestedByName], [approval.id, "Split the API", dev.email.split("@")[0]]);
  }
  for (const who of [dev, peer]) assert.equal((await bell(who, "approval.")).length, 0);
  ok(await h.call(pm.token, "POST", `/projects/${projectId}/approvals/${approval.id}/reject`, { reviewNote: "too early" }));
  const [decided] = await bell(dev, "approval.");
  assert.deepEqual([decided.kind, decided.params.status, decided.params.reason], ["approval.decided", "rejected", "too early"]);

  const second = await propose(dev, projectId);
  ok(await h.call(owner.token, "POST", `/projects/${projectId}/approvals/${second.id}/approve`, {}));
  assert.equal((await bell(dev, "approval.decided"))[0].params.status, "approved");
});

test("with no manager in an organization's workspace, its owners are asked to name one, without the proposal's title", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const boss = await person("boss"), dev = await person("dev"), colleague = await person("colleague");
  const organizationId = await h.organization(boss, "Acme", [dev, colleague]);
  const projectId = await h.project(boss, { organizationId, visibility: "private", members: [[dev, MEMBER]] });
  await propose(dev, projectId);
  const [notice] = await bell(boss, "approval.");
  assert.deepEqual([notice.kind, notice.link, notice.params.organizationId], ["approval.needs-manager", `/organizations/${organizationId}`, organizationId]);
  assert.ok(!JSON.stringify(notice).includes("Split the API"));
  assert.equal((await bell(colleague, "approval.")).length, 0);
});

// ── Plans ────────────────────────────────────────────────────────────────────

test("a Team plan that ran out removes nobody: members keep working, only new people are refused", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const boss = await person("boss"), extra = await person("extra"), staff = [];
  for (let i = 0; i < 4; i++) staff.push(await person("staff"));
  const organizationId = await h.organization(boss, "Lapsed", staff);
  const projectId = await h.project(boss, { organizationId, visibility: "private", members: staff.map(s => [s, MEMBER]) });
  await SpaceAccountModel.create({ spaceKey: `org:${organizationId}`, plan: "team", seats: 5, validUntil: new Date(Date.now() - 86_400_000), topupCredits: 0 });

  assert.equal((await h.call(boss.token, "POST", `/organizations/${organizationId}/members`, { email: extra.email })).status, 402);
  for (const who of staff) assert.equal((await h.call(who.token, "GET", `/projects/${projectId}/tasks`)).status, 200);
  assert.equal(await OrganizationMemberModel.countDocuments({ organizationId }), 5);
  assert.equal(await ProjectMemberModel.countDocuments({ projectId }), 4);
});
