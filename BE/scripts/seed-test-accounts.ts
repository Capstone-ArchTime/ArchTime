/**
 * Test accounts, organizations and workspaces for manual testing (docs/manual-test-guide.md).
 *
 *   npm run seed:test            create them, or put them back to their starting state (safe to re-run)
 *   npm run seed:test -- --remove delete everything this script created, and the data made in its workspaces
 *
 * Only touches accounts whose email ends in @archtime.test and what belongs to them. It creates no mined data:
 * workspaces start empty and are scanned and mined from the app, so what you test is real.
 */
import mongoose from "mongoose";
import { connectDb } from "../src/config/db.js";
import { BcryptHasher } from "../src/infrastructure/services/BcryptHasher.js";
import { UserModel } from "../src/infrastructure/database/models/UserModel.js";
import { OrganizationModel } from "../src/infrastructure/database/models/OrganizationModel.js";
import { OrganizationMemberModel } from "../src/infrastructure/database/models/OrganizationMemberModel.js";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.js";
import { ProjectMemberModel } from "../src/infrastructure/database/models/ProjectMemberModel.js";
import { OnboardingPathModel } from "../src/infrastructure/database/models/OnboardingPathModel.js";
import { SpaceAccountModel } from "../src/infrastructure/database/models/BillingModels.js";
import { MongoMaterialStore } from "../src/infrastructure/repositories/MongoMaterialStore.js";
import { spaceKeyOf } from "../src/domain/billing/billing.js";
import { UserRole, UserStatus } from "../src/domain/entities/User.js";
import { OrganizationRole } from "../src/domain/entities/Organization.js";
import { MemberStatus, ProjectMemberRole } from "../src/domain/entities/ProjectMember.js";
import { ProjectStatus, RepoVisibility } from "../src/domain/entities/Project.js";

export const PASSWORD = "Test@12345";
const DOMAIN = "@archtime.test";
const SEED_NOTE = "[test seed] created by scripts/seed-test-accounts.ts";

// Named after the actor each account plays, so whoever watches a demo knows the role from the e-mail and the name.
const USERS = [
  { key: "sysadmin", name: "System Admin", role: UserRole.SYSTEM_ADMINISTRATOR },
  { key: "orgowner", name: "Org Owner" },               // owner of organization Acme
  { key: "mentor", name: "Mentor" },                    // Acme member; maintainer (mentor) of acme-api
  { key: "newcomer", name: "Newcomer" },                // Acme member; member (newcomer) of acme-api
  { key: "newcomer2", name: "Newcomer 2" },             // no organization yet: a second newcomer, invited during a demo
  { key: "orgmember", name: "Org Member" },             // Acme member; maintainer of acme-web; to be removed in a test
  { key: "betaowner", name: "Beta Org Owner" },         // owner of organization Beta
  { key: "owner", name: "Project Owner" },              // no organization; owns personal workspaces
  { key: "viewer", name: "Viewer" },                    // nobody's member: a viewer of public personal workspaces
  { key: "suspended", name: "Suspended User", status: UserStatus.SUSPENDED },
] as const;
type Key = (typeof USERS)[number]["key"];
const email = (key: Key) => `${key}${DOMAIN}`;

/** Earlier names of the accounts and workspaces: re-seeding renames them in place, so what was made in them is kept. */
const RENAMED_USERS: Record<string, Key> = {
  admin: "sysadmin", alice: "orgowner", bob: "mentor", carl: "newcomer", frank: "orgmember", dora: "betaowner", eve: "owner", gina: "viewer", sam: "suspended",
};
const RENAMED_PROJECTS: Record<string, string> = {
  "eve-public (test)": "owner-public (test)", "eve-private (test)": "owner-private (test)", "frank-own (test)": "member-own (test)",
};

const ORGS = [
  // Acme has four members, one more than the Free plan holds: it gets a Team plan, so inviting someone works.
  { key: "acme", name: "Acme (test)", owner: "orgowner", members: ["mentor", "newcomer", "orgmember"], teamSeats: 10 },
  { key: "beta", name: "Beta (test)", owner: "betaowner", members: [] },
] as const;

/** Accounts whose personal space runs on the Pro plan for a year (more workspaces and AI credit). */
const PRO_USERS: readonly Key[] = ["owner"];

/** Public repositories, so they can be scanned and mined without a token. */
const PROJECTS = [
  { name: "acme-api (test)", repoUrl: "https://github.com/axios/axios.git", owner: "orgowner", org: "acme", visibility: RepoVisibility.PUBLIC,
    members: [["mentor", ProjectMemberRole.MAINTAINER], ["newcomer", ProjectMemberRole.MEMBER]], path: { by: "mentor" } },
  { name: "acme-web (test)", repoUrl: "https://github.com/koajs/koa.git", owner: "orgowner", org: "acme", visibility: RepoVisibility.PUBLIC,
    members: [["orgmember", ProjectMemberRole.MAINTAINER]] },
  { name: "beta-core (test)", repoUrl: "https://github.com/expressjs/express.git", owner: "betaowner", org: "beta", visibility: RepoVisibility.PUBLIC, members: [] },
  { name: "owner-public (test)", repoUrl: "https://github.com/expressjs/express.git", owner: "owner", visibility: RepoVisibility.PUBLIC, members: [] },
  // Private without a token: opening it is enough to test who may see it; it cannot be mined.
  { name: "owner-private (test)", repoUrl: "https://github.com/koajs/koa.git", owner: "owner", visibility: RepoVisibility.PRIVATE, members: [] },
  { name: "member-own (test)", repoUrl: "https://github.com/koajs/koa.git", owner: "orgmember", visibility: RepoVisibility.PUBLIC,
    members: [["newcomer", ProjectMemberRole.MEMBER]] },
] as const;

/** Moves accounts and workspaces seeded under their earlier names to the current ones (skipped when both exist). */
async function renameEarlierSeed() {
  let renamed = 0;
  for (const [before, key] of Object.entries(RENAMED_USERS)) {
    const [from, to] = [`${before}${DOMAIN}`, email(key)];
    if (await UserModel.exists({ email: to })) continue;
    if ((await UserModel.updateOne({ email: from }, { $set: { email: to } })).modifiedCount) {
      await ProjectMemberModel.updateMany({ email: from }, { $set: { email: to } });
      renamed++;
    }
  }
  for (const [from, to] of Object.entries(RENAMED_PROJECTS)) {
    if (await ProjectModel.exists({ name: to, description: SEED_NOTE })) continue;
    renamed += (await ProjectModel.updateMany({ name: from, description: SEED_NOTE }, { $set: { name: to } })).modifiedCount;
  }
  if (renamed) console.log(`Renamed ${renamed} account(s) and workspace(s) seeded under their earlier names.`);
}

async function seed() {
  await renameEarlierSeed();
  const hash = await new BcryptHasher().hashPassword(PASSWORD);
  const ids = {} as Record<Key, string>;
  for (const u of USERS) {
    const doc = await UserModel.findOneAndUpdate(
      { email: email(u.key) },
      {
        $set: {
          name: u.name, email: email(u.key), passwordHash: hash, isVerified: true,
          role: "role" in u ? u.role : UserRole.USER, status: "status" in u ? u.status : UserStatus.ACTIVE,
        },
        $inc: { tokenVersion: 1 }, // re-seeding signs every test account out, so old sessions do not linger
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    ids[u.key] = String(doc._id);
  }

  const orgIds: Record<string, string> = {};
  for (const o of ORGS) {
    const org = await OrganizationModel.findOneAndUpdate(
      { name: o.name, createdBy: ids[o.owner] },
      { $set: { description: SEED_NOTE } },
      { upsert: true, new: true },
    );
    orgIds[o.key] = String(org._id);
    for (const [key, role] of [[o.owner, OrganizationRole.OWNER], ...o.members.map(m => [m, OrganizationRole.MEMBER] as const)] as const) {
      await OrganizationMemberModel.updateOne(
        { organizationId: orgIds[o.key], userId: ids[key as Key] },
        { $set: { role, addedBy: ids[o.owner] } },
        { upsert: true },
      );
    }
  }

  for (const p of PROJECTS) {
    const project = await ProjectModel.findOneAndUpdate(
      { name: p.name, userId: ids[p.owner] },
      {
        $set: { repoUrl: p.repoUrl, visibility: p.visibility, description: SEED_NOTE, ...("org" in p ? { organizationId: orgIds[p.org] } : {}) },
        $setOnInsert: { status: ProjectStatus.PENDING },
      },
      { upsert: true, new: true },
    );
    for (const [key, role] of p.members) {
      await ProjectMemberModel.updateOne(
        { projectId: String(project._id), email: email(key) },
        { $set: { userId: ids[key], name: USERS.find(u => u.key === key)!.name, role, status: MemberStatus.ACTIVE, invitedBy: ids[p.owner] } },
        { upsert: true },
      );
    }
    if ("path" in p && p.path) await seedPath(String(project._id), ids[p.path.by]);
  }

  for (const o of ORGS) {
    if (!("teamSeats" in o)) continue;
    await SpaceAccountModel.updateOne(
      { spaceKey: spaceKeyOf({ kind: "organization", organizationId: orgIds[o.key] }) },
      { $set: { plan: "team", seats: o.teamSeats, validUntil: new Date(Date.now() + 365 * 86_400_000), period: "year" }, $setOnInsert: { topupCredits: 0 } },
      { upsert: true },
    );
  }

  for (const key of PRO_USERS) {
    await SpaceAccountModel.updateOne(
      { spaceKey: spaceKeyOf({ kind: "personal", userId: ids[key] }) },
      { $set: { plan: "pro", seats: 0, validUntil: new Date(Date.now() + 365 * 86_400_000), period: "year" }, $setOnInsert: { topupCredits: 0 } },
      { upsert: true },
    );
  }

  console.log(`Ready. Password for every account: ${PASSWORD}`);
  console.table(USERS.map(u => ({ email: email(u.key), name: u.name, system_role: "role" in u ? u.role : UserRole.USER, status: "status" in u ? u.status : UserStatus.ACTIVE })));
  console.table(PROJECTS.map(p => ({ workspace: p.name, owner: email(p.owner), organization: "org" in p ? ORGS.find(o => o.key === p.org)!.name : "(personal)", visibility: p.visibility, repo: p.repoUrl })));
}

/**
 * A short published learning path, so an invitation can give one and a newcomer has something to follow before a
 * mentor writes their own. Only check questions: they need no mined data. Put back as it was on every run.
 */
const WELCOME_PATH = "Welcome to acme-api (test seed)";
async function seedPath(projectId: string, by: string) {
  const revision = { commit: null, snapshotId: null, workspaceRevision: null, pinnedAt: new Date() };
  const steps = [
    { id: "seed-q1", kind: "question", title: "Where do you start?", body: "Open the workspace and go to the Start here tab.",
      question: { prompt: "Which tab lists the components in the order to read them?", options: ["Start here", "Compare", "Reports"], correctIndex: 0,
        explanation: "Start here has the reading order, the containers and who to ask." }, revision },
    { id: "seed-q2", kind: "question", title: "Asking the AI", body: "Every diagram has an Ask AI button.",
      question: { prompt: "What does an AI answer cite?", options: ["Nothing", "The workspace's own evidence (commits, files)", "Web pages"], correctIndex: 1,
        explanation: "Answers come from the mined snapshots and evidence; each claim is labelled FACT, INFERENCE or UNKNOWN." }, revision },
  ];
  await OnboardingPathModel.updateOne(
    { projectId, title: WELCOME_PATH },
    // Given by itself to whoever joins (newcomer2, invited during a demo).
    { $set: { description: SEED_NOTE, status: "published", autoAssign: true, steps, updatedBy: by },$setOnInsert: { createdBy: by, revision: 1 } },
    { upsert: true },
  );
}

async function remove() {
  const users = await UserModel.find({ email: { $regex: `${DOMAIN.replace(".", "\\.")}$` } }).select("_id").lean();
  const userIds = users.map(u => String(u._id));
  const projects = await ProjectModel.find({ userId: { $in: userIds } }).select("_id").lean();
  const projectIds = projects.map(p => String(p._id));
  const orgs = await OrganizationModel.find({ createdBy: { $in: userIds } }).select("_id").lean();
  const orgIds = orgs.map(o => String(o._id));

  // Everything made inside the test workspaces (snapshots, evidence, jobs, maps, paths, chats...), whatever collection it is in.
  const db = mongoose.connection.db!;
  let related = 0;
  for (const { name } of await db.listCollections().toArray()) {
    if (projectIds.length) related += (await db.collection(name).deleteMany({ projectId: { $in: projectIds } })).deletedCount;
    if (orgIds.length) related += (await db.collection(name).deleteMany({ organizationId: { $in: orgIds } })).deletedCount;
  }
  // Uploaded learning documents name their workspace in the file's metadata.
  for (const id of projectIds) await new MongoMaterialStore().removeByProject(id);
  await SpaceAccountModel.deleteMany({ spaceKey: { $in: [
    ...orgIds.map(organizationId => spaceKeyOf({ kind: "organization", organizationId })),
    ...userIds.map(userId => spaceKeyOf({ kind: "personal", userId })),
  ] } });
  await ProjectModel.deleteMany({ _id: { $in: projectIds } });
  await OrganizationModel.deleteMany({ _id: { $in: orgIds } });
  await UserModel.deleteMany({ _id: { $in: userIds } });
  console.log(`Removed ${userIds.length} accounts, ${orgIds.length} organizations, ${projectIds.length} workspaces and ${related} records inside them.`);
  console.log("Cached clones stay in BE/mining-cache/<workspace id>; delete them if you need the disk space.");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(a => a !== "--remove")) throw new Error("Use no argument to seed, or --remove to delete the test data.");
  await connectDb();
  try {
    await (args.includes("--remove") ? remove() : seed());
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
