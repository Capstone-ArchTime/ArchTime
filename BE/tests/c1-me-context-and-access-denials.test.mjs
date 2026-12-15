import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

// C1: GET /api/me/context (the caller's organizations and projects with their actions in each), and a table of denied
// requests over HTTP: each row is a person, a project action and the answer ProjectAccessPolicy must give through the
// real routes. 404 means the workspace must look as if it did not exist (N-05), 403 that the caller can see it but may
// not do this, 401 that there is no session. Rows marked "allowed" are controls: they prove the route and the person are
// set up, so a 404 from a missing route can never pass for a denial.

const { app } = await import("../src/app.ts");
const { UserModel } = await import("../src/infrastructure/database/models/UserModel.ts");
const { OrganizationModel } = await import("../src/infrastructure/database/models/OrganizationModel.ts");
const { OrganizationMemberModel } = await import("../src/infrastructure/database/models/OrganizationMemberModel.ts");
const { ProjectModel } = await import("../src/infrastructure/database/models/ProjectModel.ts");
const { ProjectMemberModel } = await import("../src/infrastructure/database/models/ProjectMemberModel.ts");
const { JwtTokenService } = await import("../src/infrastructure/services/JwtTokenService.ts");

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_c1_${randomUUID().slice(0, 8)}`;
let connected = false;
let server;
let base;
const people = {};
const projects = {};
const orgs = {};

const jwt = new JwtTokenService("test-jwt-secret", "1h", "7d");
const bearer = (name) => ({ Authorization: `Bearer ${jwt.generateTokens(String(people[name]._id), people[name].role, 0).accessToken}` });

before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
    connected = true;
  } catch {
    connected = false;
    return;
  }
  await UserModel.syncIndexes();

  const person = (key, extra = {}) => UserModel.create({
    name: key, email: `${key}@c1.test`, passwordHash: "$2b$10$abcdefghijklmnopqrstuv", isVerified: true,
    role: "developer-analyst", status: "active", ...extra,
  }).then((u) => { people[key] = u; });
  await Promise.all([
    person("root", { role: "system-administrator" }),
    person("olivia"), // owner of Acme
    person("adam"),   // admin of Acme
    person("pm"),     // Acme member, project manager of acme-api
    person("mia"),    // Acme member, member of acme-api
    person("nora"),   // Acme member with no project role
    person("sam"),    // suspended in Acme; still has an active acme-api membership row
    person("rex"),    // removed from Acme; still has an active acme-api membership row
    person("ivy"),    // invited to Acme, has not accepted
    person("eve"),    // no organization; owns personal workspaces
    person("zed"),    // nobody's member
    person("gil"),    // owner of Beta, which a System Administrator suspended
    person("locked", { status: "suspended" }), // account suspended by a System Administrator
  ]);
  const id = (key) => String(people[key]._id);

  orgs.acme = await OrganizationModel.create({ name: "Acme", createdBy: id("olivia") });
  orgs.beta = await OrganizationModel.create({
    name: "Beta", createdBy: id("gil"), suspension: { at: new Date(), by: id("root"), reason: "unpaid" },
  });
  const acme = String(orgs.acme._id);
  const beta = String(orgs.beta._id);
  await OrganizationMemberModel.create([
    { organizationId: acme, userId: id("olivia"), role: "owner" },
    { organizationId: acme, userId: id("adam"), role: "admin" },
    { organizationId: acme, userId: id("pm"), role: "member" },
    { organizationId: acme, userId: id("mia"), role: "member" },
    { organizationId: acme, userId: id("nora"), role: "member" },
    { organizationId: acme, userId: id("sam"), role: "member", status: "suspended" },
    { organizationId: acme, userId: id("ivy"), role: "member", status: "invited" },
    { organizationId: beta, userId: id("gil"), role: "owner" },
  ]);

  const project = (key, data) => ProjectModel.create({ name: key, repoUrl: `https://github.com/c1/${key}`, status: "COMPLETED", ...data })
    .then((p) => { projects[key] = p; });
  await Promise.all([
    project("acme-api", { userId: id("olivia"), organizationId: acme, visibility: "private" }),
    project("eve-public", { userId: id("eve"), visibility: "public" }),
    project("eve-private", { userId: id("eve"), visibility: "private" }),
    project("beta-core", { userId: id("gil"), organizationId: beta, visibility: "private" }),
  ]);
  const apiId = String(projects["acme-api"]._id);
  const member = (key, role) => ({ projectId: apiId, userId: id(key), name: key, email: `${key}@c1.test`, role, status: "active" });
  await ProjectMemberModel.create([
    member("pm", "project-maintainer"),
    member("mia", "developer-analyst"),
    member("sam", "developer-analyst"),
    member("rex", "developer-analyst"),
  ]);

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); });
  if (connected) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

/**
 * One request per project action, each on a route guarded by checkRole(action). The bodies are empty on purpose: a
 * caller who passes the guard gets a validation error (400) or a read, and nothing is changed.
 */
const ACTIONS = {
  metadata: (p) => ({ method: "GET", path: `/api/projects/${p}` }),
  read: (p) => ({ method: "GET", path: `/api/projects/${p}/rules` }),
  propose: (p) => ({ method: "POST", path: `/api/projects/${p}/approvals`, body: {} }),
  write: (p) => ({ method: "POST", path: `/api/projects/${p}/rules`, body: {} }),
  admin: (p) => ({ method: "GET", path: `/api/projects/${p}/invitations` }),
  owner: (p) => ({ method: "PATCH", path: `/api/projects/${p}/viewer-access`, body: {} }),
};

async function call(who, action, projectKey) {
  const { method, path, body } = ACTIONS[action](String(projects[projectKey]._id));
  const headers = { "Content-Type": "application/json", ...(who ? bearer(who) : {}) };
  const res = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

const ALLOWED = "allowed";
/** [who, action, project, expected, why]; who = null means no Authorization header. */
const TABLE = [
  // No session, or a session that no longer counts.
  [null, "read", "eve-public", 401, "no token"],
  ["locked", "read", "eve-public", 401, "account suspended by a System Administrator"],
  // Strangers: a workspace they have nothing to do with does not exist for them (N-05).
  ["zed", "metadata", "acme-api", 404, "outsider, organization workspace"],
  ["zed", "read", "eve-private", 404, "outsider, private personal workspace"],
  ["zed", "admin", "beta-core", 404, "outsider, workspace of a suspended organization"],
  // Organization membership is required for organization workspaces, whatever project role row is left behind.
  ["nora", "metadata", "acme-api", 404, "organization member without a project role"],
  ["sam", "read", "acme-api", 404, "suspended in the organization, project role still stored"],
  ["rex", "read", "acme-api", 404, "removed from the organization, project role still stored"],
  ["ivy", "read", "acme-api", 404, "invited to the organization, not accepted"],
  // Viewers of a public personal workspace read and nothing else.
  ["zed", "read", "eve-public", ALLOWED, "viewer reads a public personal workspace"],
  ["zed", "propose", "eve-public", 403, "viewer cannot propose"],
  ["zed", "write", "eve-public", 403, "viewer cannot write"],
  ["zed", "admin", "eve-public", 403, "viewer cannot manage members"],
  ["zed", "owner", "eve-public", 403, "viewer cannot change owner settings"],
  // Project members read and propose; project managers do everything but owner actions.
  ["mia", "propose", "acme-api", ALLOWED, "member proposes"],
  ["mia", "write", "acme-api", 403, "member cannot write"],
  ["mia", "admin", "acme-api", 403, "member cannot manage members"],
  ["mia", "owner", "acme-api", 403, "member cannot act as owner"],
  ["pm", "admin", "acme-api", ALLOWED, "project manager manages members"],
  ["pm", "owner", "acme-api", 403, "project manager is not the owner"],
  // Organization Admins see the metadata of the organization's workspaces, nothing more.
  ["adam", "metadata", "acme-api", ALLOWED, "organization admin sees metadata"],
  ["adam", "read", "acme-api", 403, "organization admin cannot read content"],
  ["adam", "write", "acme-api", 403, "organization admin cannot write"],
  ["adam", "owner", "acme-api", 403, "organization admin cannot act as owner"],
  // System Administrators see metadata only, organization and personal workspaces alike (Q-03); a public personal
  // workspace they read as any signed-in viewer does.
  ["root", "metadata", "acme-api", ALLOWED, "system administrator sees metadata"],
  ["root", "read", "acme-api", 403, "system administrator cannot read an organization workspace"],
  ["root", "read", "eve-private", 403, "system administrator cannot read a private personal workspace"],
  ["root", "read", "eve-public", ALLOWED, "system administrator reads a public workspace as a viewer"],
  ["root", "write", "eve-public", 403, "system administrator viewing a public workspace cannot write"],
  ["root", "owner", "eve-private", 403, "system administrator cannot act as owner"],
  // A suspended organization closes its workspaces to everyone, its owner included, and says why (RF-14).
  ["gil", "metadata", "beta-core", 403, "owner of a suspended organization"],
  ["gil", "read", "beta-core", 403, "owner of a suspended organization"],
  // Owners pass every guard.
  ["olivia", "owner", "acme-api", ALLOWED, "organization owner"],
  ["eve", "owner", "eve-private", ALLOWED, "project owner"],
];

for (const [who, action, project, expected, why] of TABLE) {
  test(`${who ?? "anonymous"} → ${action} on ${project}: ${expected} (${why})`, async (t) => {
    if (!connected) return t.skip("MongoDB is not reachable");
    const { status, body } = await call(who, action, project);
    if (expected === ALLOWED) {
      assert.ok(![401, 403, 404].includes(status), `expected to pass the guard, got ${status} ${JSON.stringify(body)}`);
      return;
    }
    assert.equal(status, expected, JSON.stringify(body));
    // The same 404 as a workspace that does not exist, never "route not found".
    if (expected === 404) assert.equal(body.error?.message, "Workspace not found.");
  });
}

test("a workspace of a suspended organization tells its members why they are shut out", async (t) => {
  if (!connected) return t.skip("MongoDB is not reachable");
  const { status, body } = await call("gil", "read", "beta-core");
  assert.equal(status, 403);
  assert.match(body.error.message, /suspended/);
});

async function context(who) {
  const res = await fetch(`${base}/api/me/context`, { headers: who ? bearer(who) : {} });
  return { status: res.status, body: await res.json() };
}
const names = (list) => list.map((x) => x.name).sort();

test("GET /api/me/context needs a live session", async (t) => {
  if (!connected) return t.skip("MongoDB is not reachable");
  assert.equal((await context(null)).status, 401);
  assert.equal((await context("locked")).status, 401);
});

test("me/context: an organization owner sees the organization with every action and its workspaces", async (t) => {
  if (!connected) return t.skip("MongoDB is not reachable");
  const { status, body } = await context("olivia");
  assert.equal(status, 200);
  const [acme] = body.data.organizations;
  assert.deepEqual(names(body.data.organizations), ["Acme"]);
  assert.equal(acme.role, "owner");
  assert.equal(acme.suspended, false);
  assert.ok(acme.actions.includes("org:owner"));
  const api = body.data.projects.find((p) => p.name === "acme-api");
  assert.equal(api.organizationId, String(orgs.acme._id));
  assert.deepEqual(api.actions, ["metadata", "read", "propose", "write", "admin", "owner"]);
});

test("me/context: project roles give their actions; an organization member without a role gets no workspace", async (t) => {
  if (!connected) return t.skip("MongoDB is not reachable");
  const pm = (await context("pm")).body.data;
  assert.deepEqual(pm.projects.map((p) => [p.name, p.role, p.actions]), [["acme-api", "project-maintainer", ["metadata", "read", "propose", "write", "admin"]]]);
  const mia = (await context("mia")).body.data;
  assert.deepEqual(mia.projects.map((p) => [p.name, p.role, p.actions]), [["acme-api", "developer-analyst", ["metadata", "read", "propose"]]]);
  const nora = (await context("nora")).body.data;
  assert.deepEqual(names(nora.organizations), ["Acme"]);
  assert.deepEqual(nora.organizations[0].actions, ["org:read"]);
  assert.deepEqual(nora.projects, []);
});

test("me/context: an organization admin sees the organization's workspaces at metadata level only", async (t) => {
  if (!connected) return t.skip("MongoDB is not reachable");
  const adam = (await context("adam")).body.data;
  assert.equal(adam.organizations[0].role, "admin");
  assert.ok(!adam.organizations[0].actions.includes("org:billing"));
  assert.deepEqual(adam.projects.map((p) => [p.name, p.role, p.actions]), [["acme-api", "organization-admin", ["metadata"]]]);
});

test("me/context: suspended in, removed from or only invited to an organization shows neither it nor its workspaces", async (t) => {
  if (!connected) return t.skip("MongoDB is not reachable");
  for (const who of ["sam", "rex", "ivy"]) {
    const { status, body } = await context(who);
    assert.equal(status, 200, who);
    assert.deepEqual(body.data.organizations, [], `${who}: no organization`);
    assert.deepEqual(body.data.projects, [], `${who}: no workspace, though a project role row is still stored`);
  }
});

test("me/context: a suspended organization is listed as suspended, read only, and its workspaces are not", async (t) => {
  if (!connected) return t.skip("MongoDB is not reachable");
  const gil = (await context("gil")).body.data;
  assert.deepEqual(gil.organizations.map((o) => [o.name, o.role, o.suspended, o.actions]), [["Beta", "owner", true, ["org:read"]]]);
  assert.deepEqual(gil.projects, []);
});

test("me/context: personal owners see their workspaces; others' public workspaces and system admins' reach are not listed", async (t) => {
  if (!connected) return t.skip("MongoDB is not reachable");
  const eve = (await context("eve")).body.data;
  assert.deepEqual(eve.organizations, []);
  assert.deepEqual(eve.projects.map((p) => [p.name, p.role, p.organizationId]), [["eve-private", "owner", null], ["eve-public", "owner", null]]);
  const zed = (await context("zed")).body.data;
  assert.deepEqual(zed, { user: { id: String(people.zed._id), role: "developer-analyst" }, organizations: [], projects: [] });
  const root = (await context("root")).body.data;
  assert.equal(root.user.role, "system-administrator");
  assert.deepEqual(root.projects, [], "metadata of other people's workspaces is not a workspace of theirs");
});
