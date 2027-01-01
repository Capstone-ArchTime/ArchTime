// Run inside the image (see load.py): makes one account and one workspace in the empty database of this job. Prints the workspace's id.
import mongoose from "mongoose";
const from = process.env.DIST ?? "/app/dist/";
const load = async file => import(new URL(file, from.startsWith("file:") ? from : `file://${from}`).href);
const { UserModel } = await load("infrastructure/database/models/UserModel.js");
const { ProjectModel } = await load("infrastructure/database/models/ProjectModel.js");
const { BcryptHasher } = await load("infrastructure/services/BcryptHasher.js");
await mongoose.connect(process.env.MONGODB_URI);
const user = await UserModel.create({ name: "Load", email: "load@archtime.e2e", passwordHash: await new BcryptHasher().hashPassword("E2e@12345"), isVerified: true, role: "developer-analyst", status: "active" });
const project = await ProjectModel.create({ name: "load", repoUrl: process.env.LOAD_REPO ?? "file:///repo", visibility: "private", status: "COMPLETED", userId: user.id, createdBy: user.id });
console.log(project.id);
await mongoose.disconnect();
