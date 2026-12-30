/**
 * Three accounts and one workspace to try the learning-path work by hand (F1 versions, F2 scoring, J2 AI drafts, the
 * draft from the code and "Where to start"):
 *
 *   lp.mentor@archtime.test     owner of "learning-demo (test)": writes paths, gives them, moves people to a new version
 *   lp.newcomer@archtime.test   member, given the demo path on version 1 while the path is at version 2 (one step done)
 *   lp.newcomer2@archtime.test  member, given nothing yet (give them the path: they get version 2)
 *
 * Password for all three: Test@12345. Run again to put the workspace back as it was: it only rewrites the three accounts
 * and what is inside "learning-demo (test)"; nothing else in the database is read or changed. Nothing is mined and no AI
 * is called: the snapshot and the component diagram are written as they would be after a scan.
 *
 *   npm run seed:learning-demo            create or reset
 *   npm run seed:learning-demo -- --remove   delete the three accounts and the workspace
 */
import mongoose from "mongoose";
import { connectDb } from "../src/config/db.js";
import { BcryptHasher } from "../src/infrastructure/services/BcryptHasher.js";
import { UserModel } from "../src/infrastructure/database/models/UserModel.js";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.js";
import { ProjectMemberModel } from "../src/infrastructure/database/models/ProjectMemberModel.js";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.js";
import { WorkspaceModel } from "../src/infrastructure/database/models/WorkspaceModel.js";
import { OnboardingPathModel } from "../src/infrastructure/database/models/OnboardingPathModel.js";
import { OnboardingAssignmentModel } from "../src/infrastructure/database/models/OnboardingAssignmentModel.js";
import { AssessmentAttemptModel, PlanVersionModel } from "../src/infrastructure/database/models/PlanVersionModel.js";
import { MongoMaterialStore } from "../src/infrastructure/repositories/MongoMaterialStore.js";
import { UserRole, UserStatus } from "../src/domain/entities/User.js";
import { MemberStatus, ProjectMemberRole } from "../src/domain/entities/ProjectMember.js";
import { ProjectStatus, RepoVisibility } from "../src/domain/entities/Project.js";

const PASSWORD = "Test@12345";
const NOTE = "[test seed] created by scripts/seed-learning-demo.ts";
const PROJECT = "learning-demo (test)";
const USERS = [
  { key: "mentor", email: "lp.mentor@archtime.test", name: "LP Mentor" },
  { key: "newcomer", email: "lp.newcomer@archtime.test", name: "LP Newcomer" },
  { key: "newcomer2", email: "lp.newcomer2@archtime.test", name: "LP Newcomer 2" },
] as const;

// A small web shop: the API uses the order core, which uses billing and the storage.
const FILES = [
  "src/api/routes.ts", "src/api/orders.ts", "src/api/payments.ts",
  "src/core/orderService.ts", "src/core/billing.ts", "src/core/pricing.ts",
  "src/db/client.ts", "src/db/orderRepo.ts", "src/db/paymentRepo.ts",
];
// As the miner stores them: the imported file's path, not the specifier written in the code.
const IMPORTS: [string, string][] = [
  ["src/api/routes.ts", "src/api/orders.ts"], ["src/api/routes.ts", "src/api/payments.ts"],
  ["src/api/orders.ts", "src/core/orderService.ts"], ["src/api/payments.ts", "src/core/billing.ts"],
  ["src/core/orderService.ts", "src/core/pricing.ts"], ["src/core/orderService.ts", "src/db/orderRepo.ts"],
  ["src/core/billing.ts", "src/db/paymentRepo.ts"], ["src/db/orderRepo.ts", "src/db/client.ts"], ["src/db/paymentRepo.ts", "src/db/client.ts"],
];

async function cleanProject(projectId: string) {
  await Promise.all([
    SnapshotModel.deleteMany({ projectId }), WorkspaceModel.deleteMany({ projectId }), ProjectMemberModel.deleteMany({ projectId }),
    OnboardingPathModel.deleteMany({ projectId }), OnboardingAssignmentModel.deleteMany({ projectId }),
    PlanVersionModel.deleteMany({ projectId }), AssessmentAttemptModel.deleteMany({ projectId }),
    new MongoMaterialStore().removeByProject(projectId),
  ]);
}

async function findProject(mentorId: string | undefined) {
  return mentorId ? ProjectModel.findOne({ name: PROJECT, userId: mentorId, description: NOTE }) : null;
}

async function remove() {
  const mentor = await UserModel.findOne({ email: USERS[0].email }).select("_id").lean();
  const project = await findProject(mentor ? String(mentor._id) : undefined);
  if (project) { await cleanProject(String(project._id)); await project.deleteOne(); }
  const { deletedCount } = await UserModel.deleteMany({ email: { $in: USERS.map(u => u.email) } });
  console.log(`Removed ${deletedCount} account(s)${project ? ` and the workspace "${PROJECT}"` : ""}.`);
}

async function seed() {
  const passwordHash = await new BcryptHasher().hashPassword(PASSWORD);
  const ids = {} as Record<(typeof USERS)[number]["key"], string>;
  for (const u of USERS) {
    const doc = await UserModel.findOneAndUpdate(
      { email: u.email },
      { $set: { name: u.name, email: u.email, passwordHash, isVerified: true, role: UserRole.USER, status: UserStatus.ACTIVE }, $inc: { tokenVersion: 1 } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    ids[u.key] = String(doc._id);
  }

  let project = await findProject(ids.mentor);
  if (project) await cleanProject(String(project._id));
  else {
    project = await ProjectModel.create({
      name: PROJECT, description: NOTE, repoUrl: "https://example.invalid/learning-demo.git", visibility: RepoVisibility.PRIVATE,
      status: ProjectStatus.COMPLETED, userId: ids.mentor, createdBy: ids.mentor,
    });
  }
  const projectId = String(project._id);
  for (const key of ["newcomer", "newcomer2"] as const) {
    const u = USERS.find(x => x.key === key)!;
    await ProjectMemberModel.create({
      projectId, userId: ids[key], email: u.email, name: u.name, role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE, invitedBy: ids.mentor,
    });
  }

  const snapshot = await SnapshotModel.create({
    projectId, hash: "d3m0a1b", fullHash: "d3m0a1b2c3d4e5f60718293a4b5c6d7e8f901234", version: "v1.2.0", tags: ["v1.2.0"],
    title: "Move pricing out of the order service", author: "LP Mentor", date: new Date("2026-12-01T09:00:00Z"), branches: ["main"],
    files: FILES.length, nodes: FILES.map(id => ({ id, name: id.split("/").pop(), type: "module" })),
    edges: IMPORTS.map(([source, target]) => ({ source, target, type: "imports" })),
  });
  await WorkspaceModel.create({
    projectId, updatedBy: ids.mentor,
    diagram: {
      components: [
        { id: "api", name: "Web API", pathPrefixes: ["src/api"], description: "HTTP routes for orders and payments" },
        { id: "core", name: "Order Core", pathPrefixes: ["src/core"], description: "Orders, pricing and billing rules" },
        { id: "db", name: "Storage", pathPrefixes: ["src/db"], description: "Repositories over the database" },
      ],
      dependencies: [{ id: "d1", source: "api", target: "core" }, { id: "d2", source: "core", target: "db" }],
    },
  });

  // Version 1: what the newcomer was given. Version 2 (the path now) adds a step on billing and a second question.
  const revision = { commit: snapshot.hash, snapshotId: String(snapshot._id), workspaceRevision: 1, pinnedAt: new Date() };
  const v1 = [
    { id: "s1", kind: "component", title: "Start with the storage", body: "Read src/db/orderRepo.ts: how an order is saved.", componentId: "db", revision },
    { id: "s2", kind: "component", title: "Then the order core", body: "src/core/orderService.ts uses the storage and the pricing.", componentId: "core", revision },
    { id: "q1", kind: "question", title: "Check: storage", revision,
      question: { prompt: "Which component saves orders?", options: ["Storage", "Web API", "Order Core"], correctIndex: 0, explanation: "src/db/orderRepo.ts is in Storage." } },
  ];
  const v2 = [
    v1[0],
    { ...v1[1], body: "src/core/orderService.ts uses the storage; prices now come from src/core/pricing.ts." },
    { id: "s3", kind: "component", title: "Billing", body: "src/core/billing.ts charges a payment and saves it with src/db/paymentRepo.ts.", componentId: "core", revision },
    v1[2],
    { id: "q2", kind: "question", title: "Check: pricing", revision,
      question: { prompt: "Where is the price of an order worked out?", options: ["src/api/orders.ts", "src/core/pricing.ts", "src/db/orderRepo.ts"], correctIndex: 1, explanation: "Pricing moved out of the order service into src/core/pricing.ts." } },
  ];
  const assessment = { passingScore: 60, maxAttempts: 2, revealAnswers: "after_final" as const };
  const title = "Orders: from storage to the API";
  const description = "Seeded to try versions, scoring and drafts.";

  const path = await OnboardingPathModel.create({
    projectId, title, description, status: "published", steps: v2, assessment, publishedVersion: 2, createdBy: ids.mentor, updatedBy: ids.mentor,
  });
  const pathId = String(path._id);
  await PlanVersionModel.create([
    { projectId, pathId, version: 1, title, description, steps: v1, assessment, publishedBy: ids.mentor, publishedAt: new Date("2026-12-02T09:00:00Z") },
    { projectId, pathId, version: 2, title, description, steps: v2, assessment, publishedBy: ids.mentor, publishedAt: new Date("2026-12-10T09:00:00Z") },
  ]);
  await OnboardingAssignmentModel.create({
    projectId, pathId, userId: ids.newcomer, assignedBy: ids.mentor, version: 1, state: "in_progress",
    progress: { s1: { completedAt: new Date("2026-12-03T10:00:00Z"), version: 1 } },
  });

  console.log(`Ready. Workspace "${PROJECT}" (${projectId}), path "${title}" at version 2. Password for every account: ${PASSWORD}`);
  console.table([
    { email: USERS[0].email, role: "owner (mentor)", path: "writes and gives paths" },
    { email: USERS[1].email, role: "member", path: "given version 1, step 1 done (behind version 2)" },
    { email: USERS[2].email, role: "member", path: "not given yet" },
  ]);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.some(a => a !== "--remove")) throw new Error("Use no argument to seed, or --remove to delete the demo data.");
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
