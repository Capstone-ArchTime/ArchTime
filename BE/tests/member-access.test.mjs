// What a member of a project may do beyond reading the map: see the Jira tasks (read only) and hold personal agent tokens.
// The whole back end on a throwaway MongoDB.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { startWorkflowApp } from "./workflow-harness.mjs";
import { ProjectMemberModel } from "../src/infrastructure/database/models/ProjectMemberModel.ts";
import { UserModel } from "../src/infrastructure/database/models/UserModel.ts";
import { MemberStatus, ProjectMemberRole } from "../src/domain/entities/ProjectMember.ts";
import { UserStatus } from "../src/domain/entities/User.ts";

let h, id, P;
const people = {}, as = {};
before(async () => {
  h = await startWorkflowApp("member_access");
  if (h.unavailable) return;
  for (const key of ["owner", "pm", "dev", "dev2", "visitor"]) { people[key] = await h.user(key); as[key] = await h.tokenOf(people[key]); }
  id = await h.project(people.owner, { members: [[people.pm, ProjectMemberRole.MAINTAINER], [people.dev, ProjectMemberRole.MEMBER], [people.dev2, ProjectMemberRole.MEMBER]] });
  P = `/projects/${id}`;
});
after(async () => { if (!h.unavailable) await h.stop(); });
const create = (who, body = {}) => h.call(as[who], "POST", `${P}/agent-tokens`, { name: `${who}'s agent`, ...body });
const list = async who => (await h.call(as[who], "GET", `${P}/agent-tokens`)).body.data.tokens;
// The project has no confirmed diagram yet, so a good token is answered 409; a refused one 401.
const WORKS = 409;
const useToken = token => h.call(token, "GET", "/agent/agents-md");

test("members read the tasks; importing, linking, deleting and the Jira connection stay with managers; visitors see none", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  assert.equal((await h.call(as.dev, "GET", `${P}/tasks`)).status, 200);
  for (const [method, path] of [["POST", "/tasks/import"], ["POST", "/tasks/link"], ["DELETE", "/tasks"], ["GET", "/tasks/jira"], ["POST", "/tasks/jira/sync"]]) {
    assert.equal((await h.call(as.dev, method, P + path, method === "POST" ? {} : undefined)).status, 403, `${method} ${path}`);
  }
  assert.equal((await h.call(as.visitor, "GET", `${P}/tasks`)).status, 403, "a public project does not publish its tasks");
});

test("a member manages their own tokens only; a manager sees and revokes every one but cannot read a personal value", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  assert.equal((await create("visitor")).status, 403);
  const mine = (await create("dev")).body.data, other = (await create("dev2")).body.data, shared = (await create("pm")).body.data;
  assert.deepEqual([mine.record.personal, shared.record.personal], [true, false]);

  assert.deepEqual((await list("dev")).map(x => [x.id, x.mine, x.ownerId, x.ownerName, x.blockedReason]), [[mine.record.id, true, people.dev.id, "dev", null]]);
  for (const [method, path] of [["POST", "/reveal"], ["DELETE", ""], ["DELETE", "/record"]]) {
    for (const target of [other, shared]) assert.equal((await h.call(as.dev, method, `${P}/agent-tokens/${target.record.id}${path}`)).status, 404, `${method} ${path}`);
  }
  assert.equal((await h.call(as.dev, "POST", `${P}/agent-tokens/${mine.record.id}/reveal`)).body.data.token, mine.token);

  assert.equal((await list("pm")).length, 3);
  assert.equal((await h.call(as.pm, "POST", `${P}/agent-tokens/${mine.record.id}/reveal`)).status, 403);
  assert.equal((await h.call(as.owner, "POST", `${P}/agent-tokens/${shared.record.id}/reveal`)).status, 200, "a workspace token is for every manager");
  assert.equal((await useToken(other.token)).status, WORKS);
  assert.equal((await h.call(as.pm, "DELETE", `${P}/agent-tokens/${other.record.id}`)).status, 200);
  assert.equal((await useToken(other.token)).status, 401);

  // Cleaning up touches the caller's own only.
  assert.equal((await h.call(as.dev, "DELETE", `${P}/agent-tokens?status=inactive`)).body.data.deleted, 0);
  assert.equal((await h.call(as.dev2, "DELETE", `${P}/agent-tokens?status=inactive`)).body.data.deleted, 1);
});

test("a person holds at most three personal tokens, whatever the others hold", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  for (let i = 0; i < 3; i++) assert.equal((await create("dev2")).status, 200);
  assert.equal((await create("dev2")).status, 409);
  assert.equal((await create("pm")).status, 200, "the workspace's own count is separate");
});

test("a token stops as soon as its creator leaves the project or is locked, and says so in the list", async t => {
  if (h.unavailable) return t.skip(h.unavailable);
  const { token, record } = (await create("dev")).body.data;
  assert.equal((await useToken(token)).status, WORKS);
  await ProjectMemberModel.updateOne({ projectId: id, userId: people.dev.id }, { status: MemberStatus.INVITED });
  const refused = await useToken(token);
  assert.equal(refused.status, 401);
  assert.match(refused.text, /no longer has access/);
  assert.equal((await list("pm")).find(x => x.id === record.id).blockedReason, "creator-lost-access");
  await ProjectMemberModel.updateOne({ projectId: id, userId: people.dev.id }, { status: MemberStatus.ACTIVE });
  assert.equal((await useToken(token)).status, WORKS, "back in the project, the token works again");
  await UserModel.updateOne({ _id: people.dev.id }, { status: Object.values(UserStatus).find(s => s !== UserStatus.ACTIVE) });
  assert.equal((await useToken(token)).status, 401);
});
