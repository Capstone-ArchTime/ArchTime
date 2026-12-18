import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { createC4Router } from "../src/presentation/routes/c4.routes.ts";
import { C4Controller } from "../src/presentation/controllers/C4Controller.ts";
import { C4UseCase } from "../src/application/use-cases/projects/C4UseCase.ts";
import { createProjectRoleMiddleware } from "../src/presentation/middlewares/projectRole.ts";
import { errorHandler } from "../src/presentation/middlewares/errorHandler.ts";
import { JwtTokenService } from "../src/infrastructure/services/JwtTokenService.ts";
import { MongoUserRepository } from "../src/infrastructure/repositories/MongoUserRepository.ts";
import { MemberStatus, ProjectMemberRole } from "../src/domain/entities/ProjectMember.ts";
import { RepoVisibility } from "../src/domain/entities/Project.ts";

// Real HTTP requests through the real route guards, with a recording analysis behind them: who may read the C4 views,
// who may analyse again, and that a request only ever reaches the project in its own address.

const PROJECT = "66f0000000000000000000c4";
const OTHER = "66f0000000000000000000c5";
const SNAPSHOT = "66f0000000000000000000a1";
const projects = {
  [PROJECT]: { id: PROJECT, userId: "owner", name: "Shop", visibility: RepoVisibility.PRIVATE },
  [OTHER]: { id: OTHER, userId: "someone-else", name: "Other", visibility: RepoVisibility.PRIVATE },
};
const memberships = [
  { projectId: PROJECT, userId: "maintainer", role: ProjectMemberRole.MAINTAINER, status: MemberStatus.ACTIVE },
  { projectId: PROJECT, userId: "alice", role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE },
];

async function world(t) {
  const users = new Map(["owner", "maintainer", "alice", "outsider"].map((id) => [id, { id, role: "developer-analyst", tokenVersion: 0, status: "active", isVerified: true }]));
  t.mock.method(MongoUserRepository.prototype, "findById", async (id) => users.get(id) ?? null);
  const calls = [];
  const analysis = {
    health: async (...args) => (calls.push(["health", ...args]), { status:"ready",data:{} }),
    timeline: async (...args) => (calls.push(["timeline", ...args]), { status: "ready", data: {} }),
    components: async (...args) => (calls.push(["components", ...args]), { status: "ready", data: { components: [] } }),
    componentFiles: async (...args) => (calls.push(["files", ...args]), { status: "ready", data: { files: [] } }),
    containers: async (projectId, snapshotId) => (calls.push(["containers", projectId, snapshotId]), { status: "ready", data: { projectId } }),
    evidence: async (projectId, relationshipId, snapshotId, page) => (calls.push(["evidence", projectId, relationshipId, snapshotId, page]), { status: "ready", data: [] }),
    analyze: async (projectId, snapshotId) => (calls.push(["analyze", projectId, snapshotId]), { status: "ready", data: { projectId } }),
  };
  const flows = {
    responsibilities: async (...args) => (calls.push(["responsibilities", ...args]), { status: "ready", data: { profiles: [] } }),
    screens: async (...args) => (calls.push(["screens", ...args]), { status: "ready", data: { screens: [] } }),
    entrypoints: async (...args) => (calls.push(["entrypoints", ...args]), { status: "ready", data: { entries: [] } }),
    flow: async (...args) => (calls.push(["flow", ...args]), { status: "ready", data: { nodes: [] } }),
  };
  const jwt = new JwtTokenService("test-jwt-secret", "15m", "7d");
  const role = createProjectRoleMiddleware(
    { findById: async (id) => projects[id] ?? null },
    { findByProjectAndUserId: async (projectId, userId) => memberships.find((m) => m.projectId === projectId && m.userId === userId) ?? null },
  );
  const app = express();
  app.use(express.json());
  app.use("/api/projects", createC4Router(new C4Controller(new C4UseCase(analysis, flows)), jwt, role));
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const call = async (as, method, path, body) => {
    const response = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: `Bearer ${jwt.generateAccessToken(as, "developer-analyst", 0)}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  };
  return { call, calls };
}

const containers = `/projects/${PROJECT}/architecture/containers`;
const evidence = `/projects/${PROJECT}/architecture/relationships/rel-web-app-web-api-api/evidence`;

test("C4 views need signing in", async (t) => {
  const { call, calls } = await world(t);
  for (const [method, path] of [["GET", containers], ["POST", `${containers}/analyze`], ["GET", evidence], ["GET", `${containers}/api-api/components`], ["GET", `${containers}/api-api/components/c1/files`]]) {
    assert.equal((await call(undefined, method, path, method === "POST" ? {} : undefined)).status, 401, `${method} ${path}`);
  }
  assert.equal(calls.length, 0);
});

test("members read the C4 views; only owners and maintainers analyse again; outsiders do not see the project", async (t) => {
  const { call, calls } = await world(t);
  for (const who of ["owner", "maintainer", "alice"]) {
    const r = await call(who, "GET", `${containers}?snapshotId=${SNAPSHOT}`);
    assert.equal(r.status, 200, who);
    assert.deepEqual(r.body.data, { status: "ready", data: { projectId: PROJECT } });
    assert.equal((await call(who, "GET", evidence)).status, 200, who);
  }
  assert.equal((await call("alice", "POST", `${containers}/analyze`, {})).status, 403);
  assert.equal((await call("maintainer", "POST", `${containers}/analyze`, { snapshotId: SNAPSHOT })).status, 200);
  assert.equal((await call("outsider", "GET", containers)).status, 404);
  assert.equal((await call("outsider", "POST", `${containers}/analyze`, {})).status, 404);
  // Every call reached the analysis with the project of its own address, never another one.
  assert.ok(calls.every((c) => c[1] === PROJECT));
  assert.deepEqual(calls.filter((c) => c[0] === "analyze"), [["analyze", PROJECT, SNAPSHOT]]);
});

test("a member of one project cannot read another project's C4 views", async (t) => {
  const { call, calls } = await world(t);
  assert.equal((await call("alice", "GET", `/projects/${OTHER}/architecture/containers`)).status, 404);
  assert.equal((await call("maintainer", "GET", `/projects/${OTHER}/architecture/relationships/rel-x/evidence`)).status, 404);
  assert.equal(calls.length, 0);
});

test("ids are checked before the analysis is asked", async (t) => {
  const { call, calls } = await world(t);
  assert.equal((await call("alice", "GET", `${containers}?snapshotId=not-an-id`)).status, 400);
  assert.equal((await call("alice", "GET", `/projects/${PROJECT}/architecture/relationships/${encodeURIComponent("../../x")}/evidence`)).status, 400);
  assert.equal((await call("alice", "GET", `/projects/${PROJECT}/architecture/relationships/REL%20X/evidence`)).status, 400);
  for (const q of ["offset=-1", "offset=x", "limit=0", "limit=5000", "limit=2.5", "status=nope", "status=unique,bogus", "status=unique&status=weak", `q=${"x".repeat(201)}`]) assert.equal((await call("alice", "GET", `/projects/${PROJECT}/architecture/relationships/rel-a/evidence?${q}`)).status, 400, q);
  assert.equal(calls.length, 0);
});

test("C4-BE-08A: the evidence page, its status filter and its search reach the analysis as read", async (t) => {
  const { call, calls } = await world(t);
  const r = await call("alice", "GET", `${evidence}?offset=200&limit=50&status=ambiguous,weak&q=users`);
  assert.equal(r.status, 200);
  assert.deepEqual(calls.at(-1)[4], { offset: 200, limit: 50, status: ["ambiguous", "weak"], q: "users" });
  await call("alice", "GET", evidence);
  assert.deepEqual(calls.at(-1)[4], {});
  // PATH-02: a step's scope, the files its calls reach.
  await call("alice", "GET", `${evidence}?targets=api/routes/a.ts,api/routes/b.ts`);
  assert.deepEqual(calls.at(-1)[4], { targets: ["api/routes/a.ts", "api/routes/b.ts"] });
  const before = calls.length;
  assert.equal((await call("alice", "GET", `${evidence}?targets=${Array.from({ length: 51 }, (_, i) => `f${i}`).join(",")}`)).status, 400);
  assert.equal((await call("alice", "GET", `${evidence}?targets=a,,b`)).status, 400);
  assert.equal(calls.length, before, "a bad scope never reaches the analysis");
});

test("Health needs a pinned snapshot and an authorized C3 view", async t=>{
  const {call,calls} = await world(t);
  const url = containers + "/api-api/health";
  assert.equal((await call("alice","GET",url)).status,400);
  assert.equal((await call("alice","GET",url.replace(PROJECT,OTHER)+"?snapshotId="+SNAPSHOT)).status,404);
  assert.equal(calls.length,0);
  assert.equal((await call("alice","GET",url+"?snapshotId="+SNAPSHOT)).status,200);
  assert.deepEqual(calls,[["components",PROJECT,"api-api",SNAPSHOT],["health",PROJECT,SNAPSHOT,{components:[]}]]);
});

test("C3 and files carry the container, component, project and requested snapshot through read authorization", async t => {
  const { call, calls } = await world(t);
  const url = containers + "/api-api/components";
  const files = url + "/Group-1/files";
  assert.equal((await call("alice", "GET", url + "?snapshotId=" + SNAPSHOT)).status, 200);
  assert.deepEqual(calls.at(-1), ["components", PROJECT, "api-api", SNAPSHOT]);
  assert.equal((await call("alice", "GET", files + "?snapshotId=" + SNAPSHOT)).status, 200);
  assert.deepEqual(calls.at(-1), ["files", PROJECT, "api-api", "Group-1", SNAPSHOT]);
  assert.equal((await call("alice", "GET", files.replace(PROJECT, OTHER))).status, 404);
  assert.equal((await call("alice", "GET", files + "?snapshotId=bad")).status, 400);
  assert.equal(calls.length, 2);
});

test("Feature Flow: entry points and flows are read like C3, through read authorization, with their ids checked first", async t => {
  const { call, calls } = await world(t);
  const containers = `/projects/${PROJECT}/architecture/containers`;
  const profiles = containers + "/api-be/responsibilities";
  assert.equal((await call("alice", "GET", profiles + "?snapshotId=" + SNAPSHOT)).status, 200);
  assert.deepEqual(calls.at(-1), ["responsibilities", PROJECT, "api-be", SNAPSHOT]);
  assert.equal((await call("alice", "GET", profiles.replace(PROJECT, OTHER))).status, 404);
  assert.equal((await call("alice", "GET", profiles + "?snapshotId=bad")).status, 400);
  assert.equal((await call("alice", "GET", profiles.replace("api-be", "bad!"))).status, 400);
  const screens = containers + "/web-app/screens";
  assert.equal((await call("alice", "GET", screens + "?snapshotId=" + SNAPSHOT)).status, 200);
  assert.deepEqual(calls.at(-1), ["screens", PROJECT, "web-app", SNAPSHOT]);
  assert.equal((await call("alice", "GET", screens.replace(PROJECT, OTHER))).status, 404);
  assert.equal((await call("alice", "GET", screens + "?snapshotId=bad")).status, 400);
  const entries = `${containers}/api-be/entrypoints`;
  const flow = `${containers}/api-be/flows/post-0123456789abcdef`;
  assert.equal((await call("alice", "GET", `${entries}?snapshotId=${SNAPSHOT}`)).status, 200);
  assert.deepEqual(calls.at(-1), ["entrypoints", PROJECT, "api-be", SNAPSHOT]);
  assert.equal((await call("alice", "GET", flow)).status, 200);
  assert.deepEqual(calls.at(-1), ["flow", PROJECT, "api-be", "post-0123456789abcdef", undefined]);
  const before = calls.length;
  assert.equal((await call("outsider", "GET", flow)).status, 404, "the project stays hidden");
  assert.equal((await call(null, "GET", flow)).status, 401);
  assert.equal((await call("alice", "GET", flow.replace(PROJECT, OTHER))).status, 404, "another project, not hers");
  assert.equal((await call("alice", "GET", `${containers}/api-be/flows/not-an-id`)).status, 400);
  assert.equal((await call("alice", "GET", `${containers}/API!/entrypoints`)).status, 400);
  assert.equal((await call("alice", "GET", `${flow}?snapshotId=bad`)).status, 400);
  assert.equal(calls.length, before, "no refused request reaches the flows");
});

test("C4 timeline requires an explicit snapshot and read access to its workspace", async t => {
  const { call, calls } = await world(t);
  const path = '/projects/' + PROJECT + '/architecture/timeline';
  const step = path + '?snapshotId=' + SNAPSHOT;
  assert.equal((await call(undefined, 'GET', step)).status, 401);
  assert.equal((await call("alice", 'GET', path)).status, 400);
  assert.equal((await call("alice", 'GET', path + '?snapshotId=bad')).status, 400);
  assert.ok([403, 404].includes((await call("alice", 'GET', step.replace(PROJECT, OTHER))).status));
  assert.equal((await call("alice", 'GET', step)).status, 200);
  assert.deepEqual(calls, [["timeline", PROJECT, SNAPSHOT]]);
});
