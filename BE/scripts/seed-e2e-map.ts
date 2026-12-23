/**
 * A second workspace for the end-to-end tests of the architecture map (e2e/playwright.map.config.ts). Runs after
 * seed-e2e.ts, on the same "_e2e" database. Its source is a small repository written and committed here, in the server's
 * own clone folder (mining-cache/<project id>): the applications, their parts and the feature flow the tests look at are
 * what the server reads from its commits, none of them is written by hand.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import mongoose from "mongoose";
import { connectDb } from "../src/config/db.js";
import { MiningService } from "../src/infrastructure/services/MiningService.js";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.js";
import { ProjectMemberModel } from "../src/infrastructure/database/models/ProjectMemberModel.js";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.js";
import { UserModel } from "../src/infrastructure/database/models/UserModel.js";
import { MemberStatus, ProjectMemberRole } from "../src/domain/entities/ProjectMember.js";
import { ProjectStatus, RepoVisibility } from "../src/domain/entities/Project.js";

/** Always the same, so a run replaces the clone of the one before. */
const PROJECT = "e2e0000000000000000003a1";
const FILES: Record<string, string> = {
  "api/package.json": JSON.stringify({ name: "orders-api", private: true, type: "module", scripts: { start: "node src/server.js" }, dependencies: { express: "^5.0.0", mongoose: "^8.0.0" } }, null, 2),
  "api/src/server.ts": `import express from "express";\nimport { orderRoutes } from "./http/orderRoutes";\n\nconst app = express();\napp.use(express.json());\napp.use("/api/orders", orderRoutes);\napp.listen(3000);\n`,
  "api/src/http/orderRoutes.ts": `import { Router } from "express";\nimport { OrderController } from "./OrderController";\n\nconst controller = new OrderController();\nexport const orderRoutes = Router();\norderRoutes.get("/:id/receipt", controller.receipt);\n`,
  "api/src/http/OrderController.ts": `import type { Request, Response } from "express";\nimport { GetReceiptUseCase } from "../orders/GetReceiptUseCase";\nimport { renderReceiptPdf } from "../documents/receiptPdf";\n\nexport class OrderController {\n  receipt = async (req: Request, res: Response) => {\n    const order = await new GetReceiptUseCase().execute(req.params.id);\n    const pdf = renderReceiptPdf(order);\n    res.send(pdf);\n  };\n}\n`,
  "api/src/orders/GetReceiptUseCase.ts": `import { OrderPolicy } from "./OrderPolicy";\n\nexport class GetReceiptUseCase {\n  async execute(id: string) {\n    return new OrderPolicy().findAllowed(id);\n  }\n}\n`,
  "api/src/orders/OrderPolicy.ts": `import { OrderRepository } from "../storage/OrderRepository";\n\nexport class OrderPolicy {\n  async findAllowed(id: string) {\n    return new OrderRepository().findPaid(id);\n  }\n}\n`,
  "api/src/storage/OrderRepository.ts": `import { OrderModel } from "./OrderModel";\n\nexport class OrderRepository {\n  async findPaid(id: string) {\n    return OrderModel.findOne({ _id: id, paid: true });\n  }\n}\n`,
  "api/src/storage/OrderModel.ts": `import mongoose from "mongoose";\n\nexport const OrderModel = mongoose.model("Order", new mongoose.Schema({ paid: Boolean, total: Number }));\n`,
  "api/src/documents/receiptPdf.ts": `import { money } from "./money";\n\nexport function renderReceiptPdf(order: unknown) {\n  const { total } = order as { total: number };\n  const lines = ["Receipt", money(total)];\n  return Buffer.from(lines.join("\\n"));\n}\n`,
  "api/src/documents/money.ts": `export function money(value: number) {\n  return new Intl.NumberFormat("en-US").format(value);\n}\n`,
};
/**
 * The same repository before that commit, for the Compare page: first the use case asks the store itself and prints
 * nothing, then the rule in between is added; the last commit adds the receipt's documents. The applications and what
 * joins them (one API and its database) are the same in all three, so only the inside of the API changes.
 */
const without = (files: Record<string, string>, ...gone: string[]) => Object.fromEntries(Object.entries(files).filter(([file]) => !gone.some(g => file.startsWith(g))));
const SECOND: Record<string, string> = {
  ...without(FILES, "api/src/documents/"),
  "api/src/http/OrderController.ts": `import type { Request, Response } from "express";\nimport { GetReceiptUseCase } from "../orders/GetReceiptUseCase";\n\nexport class OrderController {\n  receipt = async (req: Request, res: Response) => {\n    res.json(await new GetReceiptUseCase().execute(req.params.id));\n  };\n}\n`,
};
const FIRST: Record<string, string> = {
  ...without(SECOND, "api/src/orders/OrderPolicy.ts"),
  "api/src/orders/GetReceiptUseCase.ts": `import { OrderRepository } from "../storage/OrderRepository";\n\nexport class GetReceiptUseCase {\n  async execute(id: string) {\n    return new OrderRepository().findPaid(id);\n  }\n}\n`,
};
const HISTORY = [
  { files: FIRST, title: "Orders from the store", date: "2026-10-05T10:00:00Z" },
  { files: SECOND, title: "Who may see an order", date: "2026-10-19T10:00:00Z" },
  { files: FILES, title: "Receipts for paid orders", date: "2026-11-02T10:00:00Z" },
];
const importsOf = (files: Record<string, string>) => Object.entries(files).flatMap(([file, text]) =>
  [...text.matchAll(/from "(\.[^"]+)"/g)].map(([, to]): [string, string] => [file, `${path.posix.join(path.posix.dirname(file), to)}.ts`]));

/** Writes the three commits, one after the other, and gives their ids. */
function commit(dir: string): string[] {
  const git = (at: string, ...args: string[]) => execFileSync("git", ["-c", "core.autocrlf=false", ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "E2E", GIT_AUTHOR_EMAIL: "e2e@example.invalid", GIT_COMMITTER_NAME: "E2E", GIT_COMMITTER_EMAIL: "e2e@example.invalid", GIT_AUTHOR_DATE: at, GIT_COMMITTER_DATE: at } }).trim();
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); git(HISTORY[0].date, "init", "-q", "-b", "main");
  return HISTORY.map(({ files, title, date }) => {
    fs.rmSync(path.join(dir, "api"), { recursive: true, force: true });
    for (const [file, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); }
    git(date, "add", "-A"); git(date, "commit", "-q", "-m", title);
    return git(date, "rev-parse", "HEAD");
  });
}

async function seed() {
  const uri = process.env.MONGODB_URI ?? "";
  if (!/_e2e$/.test(new URL(uri.replace(/^mongodb(\+srv)?:/, "http:")).pathname)) throw new Error('Refusing to write: the E2E database name must end in "_e2e".');
  await connectDb();
  const [mentor, newcomer] = await Promise.all(["mentor", "newcomer"].map(who => UserModel.findOne({ email: `${who}@archtime.e2e` }).orFail()));
  const mentorId = String(mentor._id), commits = commit(MiningService.cloneDir(PROJECT));
  await ProjectModel.create({ _id: PROJECT, name: "receipts (e2e)", repoUrl: "https://example.invalid/receipts.git", visibility: RepoVisibility.PRIVATE, status: ProjectStatus.COMPLETED, userId: mentorId, createdBy: mentorId });
  await ProjectMemberModel.create({ projectId: PROJECT, userId: String(newcomer._id), email: newcomer.email, name: "E2E Newcomer", role: ProjectMemberRole.MEMBER, status: MemberStatus.ACTIVE, invitedBy: mentorId });
  for (const [i, { files, title, date }] of HISTORY.entries()) {
    const code = Object.keys(files).filter(f => f.endsWith(".ts"));
    await SnapshotModel.create({
      projectId: PROJECT, hash: commits[i].slice(0, 7), fullHash: commits[i], title, author: "E2E", date: new Date(date), branches: ["main"], timelineIndex: i, ...(i ? { baseHash: commits[i - 1] } : {}),
      files: code.length, nodes: code.map(id => ({ id, name: path.posix.basename(id), type: "module" })), edges: importsOf(files).map(([source, target]) => ({ source, target, type: "imports" })),
    });
  }
}

seed()
  .then(() => mongoose.disconnect())
  .catch(async error => {
    console.error(error instanceof Error ? error.message : error);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
