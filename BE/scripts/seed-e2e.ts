/**
 * Seeds the database the end-to-end tests run against (e2e/, L1). It EMPTIES that database first, so it refuses any
 * MONGODB_URI whose database name does not end in "_e2e". Nothing is mined or cloned and no AI is called: the snapshot,
 * the component diagram and the learning path are written as they would be after a scan.
 *
 *   MONGODB_URI=mongodb://localhost:27017/archtime_e2e JWT_SECRET=x SMTP_USER=x SMTP_PASS=x SMTP_FROM=x npx tsx scripts/seed-e2e.ts
 *
 * Prints the ids as one JSON line on stdout, and writes them to E2E_SEED_OUT when it is set (the tests read that file).
 */
import fs from "node:fs";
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
import { UserRole, UserStatus } from "../src/domain/entities/User.js";
import { MemberStatus, ProjectMemberRole } from "../src/domain/entities/ProjectMember.js";
import { ProjectStatus, RepoVisibility } from "../src/domain/entities/Project.js";

export const E2E_PASSWORD = "E2e@12345";
export const E2E_USERS = { mentor: "mentor@archtime.e2e", newcomer: "newcomer@archtime.e2e" } as const;

const FILES = [
  "src/api/routes.ts", "src/api/orders.ts",
  "src/core/orderService.ts", "src/core/billing.ts",
  "src/db/client.ts", "src/db/orderRepo.ts",
];
// As the miner stores them: the imported file's path in the repository, not the specifier written in the code.
const IMPORTS: [string, string][] = [
  ["src/api/routes.ts", "src/api/orders.ts"], ["src/api/orders.ts", "src/core/orderService.ts"],
  ["src/core/orderService.ts", "src/core/billing.ts"], ["src/core/orderService.ts", "src/db/orderRepo.ts"],
  ["src/db/orderRepo.ts", "src/db/client.ts"],
];

function databaseName(uri: string): string {
  return new URL(uri.replace(/^mongodb(\+srv)?:/, "http:")).pathname.replace(/^\//, "");
}

async function seed() {
  const uri = process.env.MONGODB_URI ?? "";
  if (!/_e2e$/.test(databaseName(uri))) throw new Error(`Refusing to empty "${databaseName(uri) || uri}": the E2E database name must end in "_e2e".`);
  await connectDb();
  await mongoose.connection.db!.dropDatabase();

  const passwordHash = await new BcryptHasher().hashPassword(E2E_PASSWORD);
  const [mentor, newcomer] = await UserModel.create([
    { name: "E2E Mentor", email: E2E_USERS.mentor, passwordHash, isVerified: true, role: UserRole.USER, status: UserStatus.ACTIVE },
    { name: "E2E Newcomer", email: E2E_USERS.newcomer, passwordHash, isVerified: true, role: UserRole.USER, status: UserStatus.ACTIVE },
  ]);
  const mentorId = String(mentor._id), newcomerId = String(newcomer._id);

  const project = await ProjectModel.create({
    name: "orders-api (e2e)", repoUrl: "https://example.invalid/orders-api.git", visibility: RepoVisibility.PRIVATE,
    status: ProjectStatus.COMPLETED, userId: mentorId, createdBy: mentorId,
  });
  const projectId = String(project._id);
  await ProjectMemberModel.create({
    projectId, userId: newcomerId, email: E2E_USERS.newcomer, name: "E2E Newcomer",
    role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE, invitedBy: mentorId,
  });

  const snapshot = await SnapshotModel.create({
    projectId, hash: "a1b2c3d", fullHash: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678", version: "v1.0.0", tags: ["v1.0.0"],
    title: "Split billing from orders", author: "E2E", date: new Date("2026-11-01T10:00:00Z"), branches: ["main"],
    files: FILES.length, nodes: FILES.map(id => ({ id, name: id.split("/").pop(), type: "module" })),
    edges: IMPORTS.map(([source, target]) => ({ source, target, type: "imports" })),
  });

  await WorkspaceModel.create({
    projectId, updatedBy: mentorId,
    diagram: {
      components: [
        { id: "api", name: "Web API", pathPrefixes: ["src/api"] },
        { id: "core", name: "Order Core", pathPrefixes: ["src/core"] },
        { id: "db", name: "Storage", pathPrefixes: ["src/db"] },
      ],
      dependencies: [{ id: "d1", source: "api", target: "core" }, { id: "d2", source: "core", target: "db" }],
    },
  });

  const revision = { commit: snapshot.hash, snapshotId: String(snapshot._id), workspaceRevision: 1, pinnedAt: new Date() };
  const path = await OnboardingPathModel.create({
    projectId, title: "Orders API basics", description: "Seeded for the end-to-end tests.", status: "published",
    createdBy: mentorId, updatedBy: mentorId,
    steps: [
      { id: "s1", kind: "component", title: "Read the storage layer", body: "Start with how orders are saved.", componentId: "db", revision },
      { id: "s2", kind: "question", title: "Check: storage", revision,
        question: { prompt: "Which component saves orders?", options: ["Storage", "Web API"], correctIndex: 0, explanation: "src/db holds the repository." } },
    ],
  });
  await OnboardingAssignmentModel.create({ projectId, pathId: String(path._id), userId: newcomerId, assignedBy: mentorId });

  const ids = JSON.stringify({ projectId, pathId: String(path._id), mentorId, newcomerId });
  if (process.env.E2E_SEED_OUT) fs.writeFileSync(process.env.E2E_SEED_OUT, ids);
  process.stdout.write(ids + "\n");
}

seed()
  .then(() => mongoose.disconnect())
  .catch(async error => {
    console.error(error instanceof Error ? error.message : error);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
