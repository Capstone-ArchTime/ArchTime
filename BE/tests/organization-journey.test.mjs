// How a team starts, only through the API and as the people themselves: an administrator opens the organization, its owner
// accepts and brings in a manager and a developer, names the manager, the manager invites the developer, and the developer
// finds the learning path waiting. A second organization looks on and sees nothing. On a throwaway local MongoDB; mails are
// caught, none is sent.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { NodemailerEmailService } from "../src/infrastructure/services/NodemailerEmailService.ts";
import { ProjectMemberModel } from "../src/infrastructure/database/models/ProjectMemberModel.ts";
import { UserRole } from "../src/domain/entities/User.ts";

const mails = [];
for (const method of Object.getOwnPropertyNames(NodemailerEmailService.prototype).filter(m => m.startsWith("send"))) {
  NodemailerEmailService.prototype[method] = async (to, ...rest) => { mails.push({ method, to, rest }); };
}
const PM = "project-maintainer", MEMBER = "developer-analyst";

let h;
const who = {}, as = {};
before(async () => {
  h = await startWorkflowApp("orgjourney");
  if (h.unavailable) return;
  // The database this file writes to and drops is its own, on this computer.
  assert.match(mongoose.connection.name, /^archtime_test_orgjourney_/);
  assert.ok(["127.0.0.1", "localhost", "::1"].includes(mongoose.connection.host));
  who.admin = await h.user("admin", { role: UserRole.SYSTEM_ADMINISTRATOR });
  for (const key of ["owner", "pm", "dev", "rival"]) who[key] = await h.user(key);
  for (const key of Object.keys(who)) as[key] = await h.tokenOf(who[key]);
});
after(async () => { if (!h.unavailable) await h.stop(); });

const ok = (res, status = 200) => { assert.equal(res.status, status, res.text); return res.body.data; };
const status = async (key, method, path, body) => (await h.call(as[key], method, path, body)).status;
const bell = async (key, kind) => ok(await h.call(as[key], "GET", "/notifications?limit=50")).items.filter(n => n.kind === kind);
/** The administrator opens an organization for someone, who accepts. */
async function organization(name, ownerKey) {
  const { organization } = ok(await h.call(as.admin, "POST", "/admin/organizations", { name, ownerEmail: who[ownerKey].email }), 201);
  assert.equal(await status(ownerKey, "GET", `/organizations/${organization.id}`), 404, "invited is not in yet");
  ok(await h.call(as[ownerKey], "POST", `/organizations/${organization.id}/invitation/accept`));
  return organization.id;
}

test("administrator -> owner -> manager and developer -> invitation -> learning path, closed to everyone else", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const org = await organization("Acme", "owner"), rivalOrg = await organization("Rival", "rival"), O = `/organizations/${org}`;

  // Into the organization: invited, then accepted by the person.
  for (const key of ["pm", "dev"]) {
    ok(await h.call(as.owner, "POST", `${O}/members`, { email: who[key].email }), 201);
    assert.equal((await bell(key, "organization.invitation")).length, 1);
    ok(await h.call(as[key], "POST", `${O}/invitation/accept`));
  }

  // The owner registers a private workspace and names nobody yet: owning it does not open its content (BR-ACC-12).
  const { credential } = ok(await h.call(as.owner, "POST", `${O}/credentials`, { name: "read only", token: "ghp_not_a_real_token_000000000000000000" }), 201);
  const { project } = ok(await h.call(as.owner, "POST", "/projects", { name: "shop", repoUrl: "https://github.com/example/shop", visibility: "private", organizationId: org, credentialId: credential.id }), 201);
  const P = `/projects/${project.id}`;
  for (const key of ["owner", "pm", "dev"]) assert.ok([403, 404].includes(await status(key, "GET", `${P}/tasks`)), `${key} before anybody is named`);

  // The manager: a member of the organization only, named by the owner, once.
  assert.equal(await status("owner", "PUT", `${O}/projects/${project.id}/manager`, { pmUserId: who.rival.id }), 400, "not in this organization");
  assert.equal(await status("pm", "PUT", `${O}/projects/${project.id}/manager`, { pmUserId: who.pm.id }), 403, "nobody names themselves");
  assert.equal(await status("rival", "PUT", `${O}/projects/${project.id}/manager`, { pmUserId: who.rival.id }), 404);
  assert.equal(await status("rival", "PUT", `/organizations/${rivalOrg}/projects/${project.id}/manager`, { pmUserId: who.rival.id }), 404, "through their own organization either");
  for (let i = 0; i < 2; i++) assert.equal(ok(await h.call(as.owner, "PUT", `${O}/projects/${project.id}/manager`, { pmUserId: who.pm.id })).member.role, PM);
  assert.equal(await ProjectMemberModel.countDocuments({ projectId: project.id, userId: who.pm.id }), 1);
  assert.equal(await status("pm", "GET", `${P}/tasks`), 200);
  assert.ok([403, 404].includes(await status("owner", "GET", `${P}/tasks`)), "naming a manager opens nothing for the owner");
  assert.ok([403, 404].includes(await status("dev", "GET", `${P}/tasks`)), "being in the organization is not being in the workspace");

  // The manager writes the path for newcomers and invites the developer, and cannot invite someone from outside.
  const step = { kind: "material", title: "Read the guide", body: "", material: { source: "link", url: "https://docs.example.com/start" } };
  const { path } = ok(await h.call(as.pm, "POST", `${P}/onboarding-paths`, { title: "Welcome", status: "published", autoAssign: true, steps: [step] }), 201);
  assert.equal(await status("pm", "POST", `${P}/members/invite`, { email: who.rival.email, role: MEMBER }), 403);
  mails.length = 0;
  ok(await h.call(as.pm, "POST", `${P}/members/invite`, { email: who.dev.email, role: MEMBER }), 201);
  const [invitation] = await bell("dev", "workspace.invitation");
  assert.equal(invitation.params.invitedByName, "pm");
  assert.deepEqual(mails.map(m => [m.method, m.to]), [["sendProjectInvitation", who.dev.email]]);
  assert.ok([403, 404].includes(await status("dev", "GET", `${P}/tasks`)), "not before accepting");
  assert.deepEqual(ok(await h.call(as.dev, "GET", "/onboarding/me")).paths, []);

  // Only the invited person can use the link, which is the one the bell and the mail carry.
  const token = new URL(invitation.link, "http://web").searchParams.get("token");
  assert.ok(mails[0].rest.some(x => typeof x === "string" && x.includes(token)));
  assert.equal(await status("rival", "POST", `/invitations/${token}/accept`), 403);
  ok(await h.call(as.dev, "POST", `/invitations/${token}/accept`));
  assert.equal(await status("dev", "POST", `/invitations/${token}/accept`), 404, "used once");

  assert.equal(await status("dev", "GET", `${P}/tasks`), 200);
  assert.equal(await status("dev", "POST", `${P}/members/invite`, { email: who.owner.email }), 403, "a developer invites nobody");
  assert.deepEqual(ok(await h.call(as.dev, "GET", "/onboarding/me")).paths.map(p => [p.pathId, p.projectId, p.assignedBy]), [[path.id, project.id, "auto"]]);
  assert.equal((await bell("dev", "onboarding.assigned")).length, 1);
  assert.deepEqual(ok(await h.call(as.pm, "GET", "/onboarding/me")).paths, [], "managers are not given it");

  // Everyone else: another organization's owner and the administrator.
  for (const path of ["", "/tasks", "/members", "/onboarding-paths", "/conformance", "/approvals", "/agent-tokens"]) {
    for (const key of ["rival", "admin"]) {
      const code = await status(key, "GET", P + path);
      assert.ok([403, 404].includes(code) || (key === "admin" && path === "" && code === 200), `${key} ${path}: ${code}`);
    }
  }
  assert.equal(await status("rival", "GET", `${O}/onboarding-progress`), 404);
  for (const kind of ["workspace.invitation", "onboarding.assigned", "approval.requested"]) assert.equal((await bell("rival", kind)).length, 0);
  const { totals } = ok(await h.call(as.owner, "GET", `${O}/onboarding-progress`));
  assert.deepEqual([totals.workspaces, totals.paths, totals.assignments, totals.completed], [1, 1, 1, 0]);
  assert.equal(ok(await h.call(as.rival, "GET", `/organizations/${rivalOrg}/onboarding-progress`)).totals.assignments, 0);
});

test("a proposal waiting without a manager rings for whoever is named: a newcomer, or a member who is promoted, but never its author", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const org = await h.organization(who.owner, "Waiting", [who.pm, who.dev, who.rival]);
  const id = await h.project(who.owner, { organizationId: org, visibility: "private", members: [[who.dev, MEMBER], [who.rival, MEMBER]] });
  const diagram = { components: [{ id: "api", name: "api", kind: "Service", description: "", pathPrefixes: ["src/api/"] }], dependencies: [] };
  const { approval } = ok(await h.call(as.dev, "POST", `/projects/${id}/approvals`, { title: "Split it", type: "architecture_change", data: { diagram } }), 201);
  assert.equal((await bell("owner", "approval.needs-manager")).length, 1);

  const name = key => h.call(as.owner, "PUT", `/organizations/${org}/projects/${id}/manager`, { pmUserId: who[key].id });
  ok(await name("dev"));
  assert.equal((await bell("dev", "approval.requested")).length, 0, "the author does not answer their own");
  for (const key of ["pm", "rival"]) {
    ok(await name(key)); ok(await name(key));
    assert.deepEqual((await bell(key, "approval.requested")).map(n => [n.params.approvalId, n.params.title, n.params.requestedByName]), [[approval.id, "Split it", "dev"]], key);
  }
  ok(await h.call(as.pm, "POST", `/projects/${id}/approvals/${approval.id}/approve`, {}));
  assert.equal((await bell("dev", "approval.decided"))[0].params.status, "approved");

  // An owner who names themselves manages it on purpose; nothing waits any more, so nothing rings.
  ok(await name("owner"));
  assert.equal(await status("owner", "GET", `/projects/${id}/tasks`), 200);
  assert.equal((await bell("owner", "approval.requested")).length, 0);
});
