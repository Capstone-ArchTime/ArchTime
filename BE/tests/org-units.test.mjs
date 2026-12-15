import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { OrgUnitUseCases } from "../src/application/use-cases/organizations/OrgUnitUseCases.ts";
import { MongoOrgUnitRepository } from "../src/infrastructure/repositories/MongoOrgUnitRepository.ts";
import { OrgUnitMembershipModel, OrgUnitModel } from "../src/infrastructure/database/models/OrgUnitModels.ts";
import { organizationActionsOf } from "../src/application/services/OrganizationAccessPolicy.ts";
import { ForbiddenError, NotFoundError } from "../src/shared/errors/AppError.ts";

// A4 (design 03 §OrgUnit BR-OU-01..05, BR-ORG-07), on a real MongoDB: the partial unique indexes are part of the rules.

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_orgunits_${randomUUID().slice(0, 8)}`;
let connected = false;
let unavailable = "MongoDB is not reachable";
before(async () => {
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
    await Promise.all([OrgUnitModel.syncIndexes(), OrgUnitMembershipModel.syncIndexes()]);
    connected = true;
  } catch (error) {
    unavailable = `MongoDB is not usable: ${error.message}`;
  }
});
after(async () => {
  if (connected) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

function world() {
  const org = `org-${randomUUID().slice(0, 8)}`;
  const roles = { owner: "owner", admin: "admin", member: "member", bob: "member", carol: "member" };
  const suspended = new Set(["carol"]);
  const requireAction = async (organizationId, userId, action) => {
    if (organizationId !== org || !roles[userId]) throw new NotFoundError("Organization not found.");
    if (!organizationActionsOf(roles[userId]).has(action)) throw new ForbiddenError("no");
    return { id: userId, userId, role: roles[userId] };
  };
  const activeMember = async (organizationId, userId) => (organizationId === org && roles[userId] && !suspended.has(userId) ? { userId } : null);
  const repo = new MongoOrgUnitRepository();
  const units = new OrgUnitUseCases(repo, requireAction, activeMember, async id => id.toUpperCase());
  const as = userId => ({ organizationId: org, userId });
  return { org, units, repo, as };
}

test("A4: owners and admins manage units, every member reads them, outsiders get 404", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { units, as } = world();
  const dept = await units.create({ ...as("admin"), type: "department", name: " Engineering " });
  assert.equal(dept.name, "Engineering");
  await assert.rejects(units.create({ ...as("member"), type: "team", name: "x" }), ForbiddenError);
  await assert.rejects(units.list("other-org", "member"), NotFoundError);
  const seen = await units.list(as("member").organizationId, "member");
  assert.deepEqual(seen.units.map(u => u.name), ["Engineering"]);
});

test("BR-OU-01: one name per parent (case ignored); a team sits only in a department; a unit never inside itself", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { units, as } = world();
  const eng = await units.create({ ...as("owner"), type: "department", name: "Engineering" });
  await assert.rejects(units.create({ ...as("owner"), type: "department", name: "engineering" }), { statusCode: 409 });
  const platform = await units.create({ ...as("owner"), type: "department", name: "Platform", parentId: eng.id });
  const sameNameElsewhere = await units.create({ ...as("owner"), type: "team", name: "Engineering", parentId: platform.id });
  assert.equal(sameNameElsewhere.parentId, platform.id, "the same name under another parent is fine");
  await assert.rejects(units.create({ ...as("owner"), type: "team", name: "Inside a team", parentId: sameNameElsewhere.id }), { statusCode: 400 });
  await assert.rejects(units.update({ ...as("owner"), unitId: eng.id, parentId: platform.id }), /inside itself/);
});

test("BR-OU-05 / BR-OU-02: a team moves by its parent only; dissolving a department lifts its units and ends its memberships", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { units, as, org } = world();
  const eng = await units.create({ ...as("owner"), type: "department", name: "Engineering" });
  const backend = await units.create({ ...as("owner"), type: "department", name: "Backend", parentId: eng.id });
  const api = await units.create({ ...as("owner"), type: "team", name: "API", parentId: backend.id });
  const moved = await units.update({ ...as("owner"), unitId: api.id, parentId: eng.id });
  assert.equal(moved.parentId, eng.id);
  await units.update({ ...as("owner"), unitId: api.id, parentId: backend.id });
  await units.addMember({ ...as("owner"), unitId: backend.id, memberUserId: "bob" });
  const result = await units.remove({ ...as("owner"), unitId: backend.id });
  assert.deepEqual(result, { movedUnits: 1, removedMemberships: 1 });
  const after = await units.list(org, "owner");
  assert.deepEqual(after.units.map(u => [u.name, u.parentId]), [["API", eng.id], ["Engineering", null]]);
  assert.equal(after.memberships.length, 0);
  assert.equal(await OrgUnitModel.countDocuments({ _id: backend.id, deletedAt: { $ne: null } }), 1, "kept as history");
});

test("memberships: active members only, once per unit, first department is primary, one primary per person", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { units, as, org } = world();
  const eng = await units.create({ ...as("owner"), type: "department", name: "Engineering" });
  const sales = await units.create({ ...as("owner"), type: "department", name: "Sales" });
  const team = await units.create({ ...as("owner"), type: "team", name: "API", parentId: eng.id });
  await assert.rejects(units.addMember({ ...as("owner"), unitId: eng.id, memberUserId: "carol" }), /active members/);
  const inTeam = await units.addMember({ ...as("owner"), unitId: team.id, memberUserId: "bob" });
  assert.equal(inTeam.isPrimary, false, "a team is never primary");
  const first = await units.addMember({ ...as("owner"), unitId: eng.id, memberUserId: "bob" });
  assert.equal(first.isPrimary, true);
  await assert.rejects(units.addMember({ ...as("owner"), unitId: eng.id, memberUserId: "bob" }), { statusCode: 409 });
  const second = await units.addMember({ ...as("owner"), unitId: sales.id, memberUserId: "bob" });
  assert.equal(second.isPrimary, false);
  await units.updateMember({ ...as("owner"), membershipId: second.id, isPrimary: true });
  const primaries = (await units.list(org, "owner")).memberships.filter(m => m.userId === "bob" && m.isPrimary);
  assert.deepEqual(primaries.map(m => m.orgUnitId), [sales.id]);
  assert.equal(primaries[0].name, "BOB");
  await assert.rejects(units.updateMember({ ...as("owner"), membershipId: inTeam.id, isPrimary: true }), /Only a department/);
  await units.removeMember({ ...as("owner"), membershipId: second.id });
  const left = (await units.list(org, "owner")).memberships.filter(m => m.userId === "bob" && m.isPrimary);
  assert.deepEqual(left.map(m => m.orgUnitId), [eng.id], "the remaining department becomes primary");
});

test("BR-OU-04: a transfer ends the old membership and starts the new one, keeping the primary department", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { units, as, org } = world();
  const eng = await units.create({ ...as("owner"), type: "department", name: "Engineering" });
  const ops = await units.create({ ...as("owner"), type: "department", name: "Operations" });
  const m = await units.addMember({ ...as("admin"), unitId: eng.id, memberUserId: "bob", roleInUnit: "lead" });
  const moved = await units.transfer({ ...as("admin"), membershipId: m.id, toUnitId: ops.id });
  assert.equal(moved.orgUnitId, ops.id);
  assert.equal(moved.isPrimary, true);
  assert.equal(moved.roleInUnit, "lead");
  const now = (await units.list(org, "owner")).memberships;
  assert.deepEqual(now.map(x => x.orgUnitId), [ops.id]);
  await assert.rejects(units.transfer({ ...as("admin"), membershipId: moved.id, toUnitId: ops.id }), { statusCode: 409 });
});

test("BR-ORG-07: leaving the organization ends every unit membership of that person only", async (t) => {
  if (!connected) return t.skip(unavailable);
  const { units, as, org } = world();
  const eng = await units.create({ ...as("owner"), type: "department", name: "Engineering" });
  const team = await units.create({ ...as("owner"), type: "team", name: "API", parentId: eng.id });
  await units.addMember({ ...as("owner"), unitId: eng.id, memberUserId: "bob" });
  await units.addMember({ ...as("owner"), unitId: team.id, memberUserId: "bob" });
  await units.addMember({ ...as("owner"), unitId: eng.id, memberUserId: "member" });
  assert.equal(await units.memberLeft(org, "bob"), 2);
  assert.deepEqual((await units.list(org, "owner")).memberships.map(x => x.userId), ["member"]);
});
