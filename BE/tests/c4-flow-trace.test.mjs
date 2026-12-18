// Feature Flow v0: an endpoint's calls traced with the TypeScript compiler over files held in memory (never run).
// Steps only through resolved symbols; an interface to its one implementation (INFERENCE) or AMBIGUOUS; a database
// step only for a model's operation; unresolved calls end as UNKNOWN; an import alone is never a step.
import test from "node:test";
import assert from "node:assert/strict";
import { buildFlowProgram, traceRoute } from "../src/infrastructure/c4/flowTrace.ts";
import { entryIdOf, flowCoverage, redactCode } from "../src/domain/c4/flow.ts";

const files = (o) => new Map(Object.entries(o).map(([k, v]) => [k, v.replace(/^\n/, "")]));
const neighbours = [{ id: "store-mongodb", name: "MongoDB", kind: "datastore" }, { id: "ext-llm", name: "LLM Provider", kind: "external" }];
const trace = (texts, route, extra = {}) => traceRoute(buildFlowProgram(texts), { route, containerId: "api", neighbours, ...extra });
const edge = (r, from, to) => r.edges.find((e) => r.nodes.find((n) => n.id === e.source)?.name === from && r.nodes.find((n) => n.id === e.target)?.name === to);

const CLEAN = files({
  "src/routes/project.routes.ts": `
import { Router } from "express";
import { ProjectController } from "../controllers/ProjectController.js";
import { checkRole } from "../middleware/auth.js";
import { asyncHandler } from "../utils/asyncHandler.js";
export function projectRoutes(controller: ProjectController) {
  const router = Router();
  router.post("/:id/mine", checkRole("write"), asyncHandler(controller.mine));
  return router;
}`,
  "src/controllers/ProjectController.ts": `
import type { IMineProject } from "../application/IMineProject.js";
export class ProjectController {
  constructor(private readonly mineProject: IMineProject) {}
  mine = async (req: any, res: any) => {
    const result = await this.mineProject.execute(req.params.id);
    res.json(result);
  };
}`,
  "src/application/IMineProject.ts": `export interface IMineProject { execute(id: string): Promise<unknown> }`,
  "src/application/use-cases/MineProjectUseCase.ts": `
import type { IMineProject } from "../IMineProject.js";
import { MiningService } from "../../infrastructure/MiningService.js";
import { ProjectModel } from "../../infrastructure/models/ProjectModel.js";
import { OrderModel } from "../../infrastructure/models/OrderModel.js";
export class MineProjectUseCase implements IMineProject {
  constructor(private readonly mining: MiningService) {}
  async execute(id: string) {
    if (!id) throw new Error("missing");
    void this.mining.start(id);
    setTimeout(() => this.mining.cleanup(), 10);
    return ProjectModel.findById(id);
  }
}`,
  "src/infrastructure/MiningService.ts": `
import OpenAI from "openai";
import { SnapshotModel } from "./models/SnapshotModel.js";
export class MiningService {
  private ai = new OpenAI({ apiKey: "sk-abcdefghijklmnop1234" });
  async start(id: string) {
    await SnapshotModel.create({ id });
    await this.ai.chat.completions.create({ model: "x" });
    if (id === "again") this.start(id);
  }
  cleanup() {}
}`,
  "src/infrastructure/models/ProjectModel.ts": `import mongoose from "mongoose";\nexport const ProjectModel = mongoose.model("Project", new mongoose.Schema({}));`,
  "src/infrastructure/models/SnapshotModel.ts": `import mongoose from "mongoose";\nexport const SnapshotModel = mongoose.model("Snapshot", new mongoose.Schema({}));`,
  "src/infrastructure/models/OrderModel.ts": `import mongoose from "mongoose";\nexport const OrderModel = mongoose.model("Order", new mongoose.Schema({}));`,
  "src/middleware/auth.ts": `export function checkRole(role: string) { return (req: any, res: any, next: any) => next(); }`,
  "src/utils/asyncHandler.ts": `export const asyncHandler = (fn: any) => (req: any, res: any, next: any) => Promise.resolve(fn(req, res, next)).catch(next);`,
});
const MINE = { method: "POST", path: "/api/projects/:id/mine", file: "src/routes/project.routes.ts", line: 7 };

test("Feature Flow: route → wrapped handler → interface → its one implementation → service, model and external client", () => {
  const r = trace(CLEAN, MINE, { componentOf: (f) => (f.includes("MiningService") ? { id: "auto-mining", name: "Mining" } : undefined) });
  assert.equal(r.entryFound, true);
  const handler = edge(r, "POST /api/projects/:id/mine", "ProjectController.mine");
  assert.deepEqual([handler.kind, handler.basis, handler.via], ["ROUTE_HANDLER", "FACT", "asyncHandler"], "reached through its wrapper");
  const mw = edge(r, "POST /api/projects/:id/mine", 'checkRole("write")');
  assert.deepEqual([mw.kind, r.nodes.find((n) => n.id === mw.target).kind], ["MIDDLEWARE", "middleware"]);
  const impl = edge(r, "ProjectController.mine", "MineProjectUseCase.execute");
  assert.deepEqual([impl.kind, impl.basis, impl.timing, impl.via], ["METHOD_CALL", "INFERENCE", "await", "IMineProject.execute → its one implementation"]);
  assert.equal(r.nodes.find((n) => n.name === "MineProjectUseCase.execute").role, "use-case");
  const start = edge(r, "MineProjectUseCase.execute", "MiningService.start");
  assert.deepEqual([start.basis, start.timing], ["FACT", "fire-and-forget"], "void on an async method: started, not awaited");
  assert.equal(edge(r, "MineProjectUseCase.execute", "MiningService.cleanup").timing, "deferred", "run later by a timer");
  const read = edge(r, "MineProjectUseCase.execute", "Project");
  assert.deepEqual([read.kind, read.basis, read.via], ["DATABASE_READ", "INFERENCE", "Mongoose: findById()"]);
  const write = edge(r, "MiningService.start", "Snapshot");
  assert.deepEqual([write.kind, write.timing], ["DATABASE_WRITE", "await"]);
  assert.ok(edge(r, "Snapshot", "MongoDB"), "a Mongoose model to the container's MongoDB store (C2)");
  const llm = edge(r, "MiningService.start", "LLM Provider");
  assert.deepEqual([llm.kind, llm.at.line], ["EXTERNAL_API", 7]);
  const again = edge(r, "MiningService.start", "MiningService.start");
  assert.deepEqual([again.condition, again.timing], ['if (id === "again")', "fire-and-forget"], "recursion is a step, not followed again (an async method called without await)");
  assert.ok(!r.nodes.some((n) => n.name === "Order"), "OrderModel is imported, never called: no step");
  assert.equal(r.nodes.find((n) => n.name === "MiningService.start").componentName, "Mining");
  const cov = flowCoverage(r.nodes, r.edges, r.truncated);
  assert.deepEqual([cov.handler, cov.useCase, cov.dataAccess, cov.external, cov.data, cov.ambiguous, cov.unresolved], [true, true, true, true, "reached", 0, 0]);
});

const CJS = files({
  "routes/userRoute.js": `
const express = require("express");
const router = express.Router();
const userController = require("../controllers/userController");
const { protect } = require("../middleware/auth");
router.get("/:id", protect, userController.getUser);
module.exports = router;`,
  "controllers/userController.js": `
const userService = require("../services/userService");
exports.getUser = async (req, res) => { const u = await userService.findUser(req.params.id); res.json(u); };`,
  "services/userService.js": `
const User = require("../models/User");
const findUser = async (id) => {
  const user = await User.findById(id);
  if (user) { await user.save(); }
  return user;
};
module.exports = { findUser };`,
  "models/User.js": `const mongoose = require("mongoose");\nconst s = new mongoose.Schema({});\nmodule.exports = mongoose.model("User", s);`,
  "middleware/auth.js": `exports.protect = (req, res, next) => next();`,
});

test("Feature Flow: JavaScript with require and module.exports, a document saved only in a branch", () => {
  const r = trace(CJS, { method: "GET", path: "/api/users/:id", file: "routes/userRoute.js", line: 5 });
  assert.ok(edge(r, "GET /api/users/:id", "getUser"), "exports.getUser");
  assert.equal(edge(r, "GET /api/users/:id", "protect").kind, "MIDDLEWARE");
  assert.equal(edge(r, "getUser", "findUser").basis, "FACT", "a function of an object exported with module.exports");
  assert.equal(edge(r, "findUser", "User").kind, "DATABASE_READ");
  const saves = r.edges.filter((e) => e.kind === "DATABASE_WRITE");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].condition, "if (user)", "a document of the model, saved only when found");
});

test("Feature Flow: two implementations are AMBIGUOUS; a method is chosen by type, never by name; an untyped receiver is UNKNOWN", () => {
  const r = trace(files({
    "src/r.ts": `
import { C } from "./c.js";
const c = new C();
app.get("/x", c.handle);`,
    "src/c.ts": `
import type { Notifier } from "./n.js";
import { A } from "./a.js";
export class C {
  constructor(private readonly n: Notifier, private readonly a: A, private readonly repo: any) {}
  handle = async () => { await this.n.notify(); this.a.run(); await this.repo.save({}); };
}`,
    "src/n.ts": `export interface Notifier { notify(): Promise<void> }\nexport class Email implements Notifier { async notify() {} }\nexport class Sms implements Notifier { async notify() {} }`,
    "src/a.ts": `export class A { run() {} }\nexport class B { run() {} }`,
  }), { method: "GET", path: "/x", file: "src/r.ts", line: 3 });
  const amb = r.nodes.find((n) => n.basis === "AMBIGUOUS");
  assert.deepEqual([amb.name, amb.candidates.map((c) => c.name)], ["Notifier.notify", ["Email.notify", "Sms.notify"]]);
  assert.ok(!r.nodes.some((n) => n.name === "Email.notify" || n.name === "Sms.notify"), "neither candidate is followed");
  assert.ok(r.nodes.some((n) => n.name === "A.run") && !r.nodes.some((n) => n.name === "B.run"), "the method of the receiver's type");
  const unknown = r.nodes.find((n) => n.name === "this.repo.save()");
  assert.deepEqual([unknown.kind, unknown.basis], ["unresolved", "UNKNOWN"], "save() on an untyped field: not a database write");
  assert.ok(!r.edges.some((e) => e.kind === "DATABASE_WRITE"));
  const cov = flowCoverage(r.nodes, r.edges, r.truncated);
  assert.deepEqual([cov.data, cov.ambiguous, cov.unresolved], ["not-determined", 1, 1], "no database found, with branches open: not 'none'");
});

test("Feature Flow: bindings made in the composition root: object literals, functions passed in, spread middleware", () => {
  const r = trace(files({
    "src/routes.ts": `
import { Router } from "express";
import type { RequestHandler } from "express";
import type { BillingUseCases } from "./billing.js";
export function billingRoutes(uc: BillingUseCases, roleOf: (a: string) => RequestHandler, auth: RequestHandler) {
  const router = Router();
  const read = [auth, roleOf("read")];
  router.get("/:id/plan", ...read, async (req: any, res: any) => res.json(await uc.plan(req.params.id)));
  return router;
}`,
    "src/billing.ts": `
import type { AuditLogger } from "./ports.js";
export interface BillingDeps { now: () => Date; settings: SettingsStore; sendMail(to: string): Promise<void>; audit: AuditLogger }
export interface SettingsStore { get(): Promise<{ price: number }> }
const ORIGINS = ["a", "b"] as const;
export class BillingUseCases {
  constructor(private readonly deps: BillingDeps, private readonly clock: () => number) {}
  async plan(id: string) {
    if (!ORIGINS.includes(id as "a")) throw new Error(ORIGINS.join(", "));
    const s = await this.deps.settings.get();
    const at = this.deps.now();
    this.clock();
    await this.deps.sendMail(id);
    await this.deps.audit.log(id);
    const v = (s as { toFixed(): string })?.toFixed();
    return { s, at, v };
  }
}`,
    "src/ports.ts": `export interface AuditLogger { log(what: string): Promise<void> }`,
    "src/stores.ts": `
import type { SettingsStore } from "./billing.js";
import type { AuditLogger } from "./ports.js";
import { SettingsModel } from "./models.js";
export const mongoSettingsStore: SettingsStore = { get: () => SettingsModel.findOne() as any };
export const auditLogger: AuditLogger = { async log(what) { await SettingsModel.create({ what }); } };`,
    "src/models.ts": `import mongoose from "mongoose";\nexport const SettingsModel = mongoose.model("Settings", new mongoose.Schema({}));`,
    "src/mail.ts": `export async function sendNotification(to: string) {}\nexport async function sendDigest(to: string) {}`,
    "src/auth.ts": `export const authenticate = (req: any, res: any, next: any) => next();\nexport function projectRole(a: string) { return (req: any, res: any, next: any) => next(); }`,
    "src/container.ts": `
import { BillingUseCases } from "./billing.js";
import { billingRoutes } from "./routes.js";
import { mongoSettingsStore, auditLogger } from "./stores.js";
import { sendNotification, sendDigest } from "./mail.js";
import { authenticate, projectRole } from "./auth.js";
const uc = new BillingUseCases({ now: () => new Date(), settings: mongoSettingsStore, sendMail: (to) => sendNotification(to), audit: auditLogger }, Date.now);
export const router = billingRoutes(uc, projectRole, authenticate);
export const other = new BillingUseCases({ now: () => new Date(), settings: mongoSettingsStore, sendMail: (to) => sendDigest(to), audit: auditLogger }, () => 1);`,
  }), { method: "GET", path: "/:id/plan", file: "src/routes.ts", line: 7 });
  const names = r.nodes.map((n) => n.name);
  // Spread middleware: both elements of \`read\`, each through the function the composition root passes in.
  const mws = r.edges.filter((e) => e.kind === "MIDDLEWARE").map((e) => r.nodes.find((n) => n.id === e.target));
  assert.deepEqual(mws.map((n) => [n.name, n.basis]), [["authenticate", "INFERENCE"], ['roleOf("read")', "INFERENCE"]]);
  assert.equal(mws[1].file, "src/auth.ts", "the factory bound to roleOf");
  // An object literal typed as the port: its one property is the implementation, then the model read.
  assert.ok(edge(r, "BillingUseCases.plan", "mongoSettingsStore.get"), names.join(" | "));
  assert.ok(r.edges.some((e) => e.kind === "DATABASE_READ") && r.edges.some((e) => e.kind === "DATABASE_WRITE"), "read through the store, write through the audit literal");
  assert.ok(edge(r, "BillingUseCases.plan", "auditLogger.log"));
  // Bound differently by two constructions: AMBIGUOUS with both candidates, none followed.
  const amb = r.nodes.filter((n) => n.basis === "AMBIGUOUS").map((n) => n.name).sort();
  assert.deepEqual(amb, ["BillingDeps.now", "BillingDeps.sendMail", "this.clock"].sort(), names.join(" | "));
  assert.ok(!names.includes("sendNotification") && !names.includes("sendDigest"));
  // The language's own methods and a method of an inline cast type: not steps, not unresolved.
  assert.ok(!r.nodes.some((n) => n.basis === "UNKNOWN"), names.join(" | "));
  assert.ok(!names.some((n) => /includes|join|toFixed/.test(n)));
});

test("Feature Flow: an arrow's expression body is a step; a property of an object a function builds is followed", () => {
  const r = trace(files({
    "src/r.ts": `
import { makeLimits } from "./limits.js";
import { queue } from "./queue.js";
const limit = makeLimits(3);
app.post("/mine", limit.mine, async (req: any, res: any) => res.json(await queue.start(req.body)));`,
    "src/limits.ts": `
function rate(n: number) { return (req: any, res: any, next: any) => next(); }
export function makeLimits(n: number): Record<"mine", (req: any, res: any, next: any) => void> { return { mine: rate(n) }; }`,
    "src/queue.ts": `
import { JobModel } from "./m.js";
export interface Queue { start(body: unknown): Promise<unknown> }
export class Mining { static enqueue(body: unknown) { return JobModel.create({ body }); } }
export const queue: Queue = { start: (body) => Mining.enqueue(body) };`,
    "src/m.ts": `import mongoose from "mongoose";\nexport const JobModel = mongoose.model("Job", new mongoose.Schema({}));`,
  }), { method: "POST", path: "/mine", file: "src/r.ts", line: 4 });
  const mw = r.nodes.find((n) => n.kind === "middleware");
  assert.deepEqual([mw.name, mw.basis, mw.file], ["limit.mine", "FACT", "src/limits.ts"]);
  assert.ok(edge(r, "queue.start", "Mining.enqueue"), r.edges.map((e) => e.id).join("\n"));
  assert.ok(r.edges.some((e) => e.kind === "DATABASE_WRITE"));
});

test("Feature Flow: a function parameter is bound by the call the flow came through", () => {
  const r = trace(files({
    "src/r.ts": `
import { a, b } from "./h.js";
app.get("/a", a);
app.get("/b", b);`,
    "src/h.ts": `
import { UserModel } from "./m.js";
function withRetry<T>(fn: () => Promise<T>) { return fn(); }
export async function a() { return withRetry(() => UserModel.find()); }
export async function b() { return withRetry(() => UserModel.create({})); }`,
    "src/m.ts": `import mongoose from "mongoose";\nexport const UserModel = mongoose.model("User", new mongoose.Schema({}));`,
  }), { method: "GET", path: "/a", file: "src/r.ts", line: 2 });
  assert.deepEqual(r.edges.filter((e) => e.kind.startsWith("DATABASE_") && e.kind !== "DATABASE_ACCESS").map((e) => e.kind), ["DATABASE_READ"], "only the callback a() passes");
  assert.ok(!r.nodes.some((n) => n.basis === "AMBIGUOUS" || n.basis === "UNKNOWN"));
});

test("Feature Flow: functions of the language or of a package are not steps; package middleware and handlers are named", () => {
  const texts = files({
    "src/r.ts": `
import express from "express";
import passport from "passport";
import rateLimit from "express-rate-limit";
import { createRouter } from "./routes.js";
import { makeRole } from "./role.js";
const limit = { login: rateLimit({ max: 5 }) };
const role = makeRole({ strict: true });
app.post("/login", express.json(), limit.login, createRouter(role));
app.get("/oauth", passport.authenticate("github"));`,
    "src/role.ts": `export function makeRole(o: { strict: boolean }) { return (a: string) => (req: any, res: any, next: any) => next(); }`,
    "src/routes.ts": `
export function createRouter(role: (a: string) => unknown) { role("read"); return async function login(req: any, res: any) { return pick(); }; }
function pick(random: () => number = Math.random) {
  return new Promise((resolve, reject) => { if (random() > 2) reject(new Error("x")); else resolve(1); });
}`,
  });
  const r = trace(texts, { method: "POST", path: "/login", file: "src/r.ts", line: 8 });
  const mws = r.edges.filter((e) => e.kind === "MIDDLEWARE").map((e) => r.nodes.find((n) => n.id === e.target));
  assert.deepEqual(mws.map((n) => [n.name, n.basis, /package (\S+);/.exec(n.note)?.[1]]), [["express.json()", "FACT", "express"], ["limit.login", "FACT", "express-rate-limit"]]);
  assert.ok(r.nodes.some((n) => n.name === "pick"), r.nodes.map((n) => n.name).join(" | "));
  assert.ok(!r.nodes.some((n) => n.basis === "UNKNOWN" || n.basis === "AMBIGUOUS"), "Math.random, resolve and reject: not unresolved");
  const o = trace(texts, { method: "GET", path: "/oauth", file: "src/r.ts", line: 9 });
  const h = o.nodes.find((n) => n.kind === "handler");
  assert.deepEqual([h.basis, o.limitations.some((l) => l.startsWith("handler-in-package (passport)")), o.limitations.includes("handler-not-resolved")], ["FACT", true, false]);
});

test("Feature Flow: NestJS controller method, its guard, and a model injected with @InjectModel", () => {
  const r = trace(files({
    "src/users/users.controller.ts": `
import { Controller, Post, Body, UseGuards } from "@nestjs/common";
import { UsersService } from "./users.service";
import { JwtGuard } from "../auth/jwt.guard";
@Controller("users")
export class UsersController {
  constructor(private readonly users: UsersService) {}
  @UseGuards(JwtGuard)
  @Post()
  create(@Body() dto: any) { return this.users.create(dto); }
}`,
    "src/users/users.service.ts": `
import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { Model } from "mongoose";
import { User } from "./user.schema";
@Injectable()
export class UsersService {
  constructor(@InjectModel(User.name) private readonly model: Model<User>) {}
  async create(dto: any) { return this.model.create(dto); }
}`,
    "src/users/user.schema.ts": `export class User { name!: string }`,
    "src/auth/jwt.guard.ts": `export class JwtGuard { canActivate() { return true; } }`,
  }), { method: "POST", path: "/users", file: "src/users/users.controller.ts", line: 7 });
  assert.equal(r.entryFound, true);
  assert.ok(edge(r, "POST /users", "UsersController.create"));
  assert.equal(edge(r, "POST /users", "JwtGuard.canActivate").kind, "MIDDLEWARE");
  assert.equal(edge(r, "UsersController.create", "UsersService.create").basis, "FACT");
  assert.deepEqual([edge(r, "UsersService.create", "User").kind, r.nodes.find((n) => n.name === "User").note], ["DATABASE_WRITE", "Mongoose model"]);
});

test("Feature Flow: events reach the listeners registered under the same name; limits are said; nothing found is not 'none'", () => {
  const texts = files({
    "src/r.ts": `
import { EventEmitter } from "events";
const bus = new EventEmitter();
bus.on("mined", onMined);
function onMined(id: string) { audit(id); }
function audit(id: string) {}
function a() { b(); } function b() { c(); } function c() {}
app.post("/run", (req: any, res: any) => { bus.emit("mined", 1); a(); res.end(); });`,
  });
  const r = trace(texts, { method: "POST", path: "/run", file: "src/r.ts", line: 7 });
  assert.equal(edge(r, "(inline handler)", 'event "mined"').kind, "EVENT_EMIT");
  assert.equal(edge(r, 'event "mined"', "onMined").kind, "EVENT_HANDLER");
  assert.ok(edge(r, "onMined", "audit"));
  const cut = trace(texts, { method: "POST", path: "/run", file: "src/r.ts", line: 7 }, { limits: { depth: 2 } });
  assert.equal(cut.truncated, true);
  assert.ok(cut.limitations.includes("truncated (depth 2 reached: some calls were not followed)"), cut.limitations.join(" | "));
  const few = trace(texts, { method: "POST", path: "/run", file: "src/r.ts", line: 7 }, { limits: { nodes: 3 } });
  assert.ok(few.limitations.some((l) => l.startsWith("truncated (3 nodes")), "the limit reached is named");
  assert.equal(flowCoverage(cut.nodes, cut.edges, cut.truncated).data, "not-determined");
  const full = flowCoverage(r.nodes, r.edges, r.truncated);
  assert.equal(full.data, "none-found", "every branch followed and no database operation: the endpoint needs none (statically)");
  const missing = trace(texts, { method: "GET", path: "/nope", file: "src/r.ts", line: 2 });
  assert.equal(missing.entryFound, false);
  assert.ok(missing.limitations.some((l) => l.startsWith("route-registration-not-found")));
});

test("Feature Flow: code lines never carry what looks like a secret; entry ids are stable", () => {
  assert.equal(redactCode(`  private ai = new OpenAI({ apiKey: "sk-abcdefghijklmnop1234" });`), `private ai = new OpenAI({ apiKey: "[redacted]" });`);
  assert.equal(redactCode(`const token = "abc123def456";`), `const token = "[redacted]";`);
  assert.equal(redactCode(`router.get("/api/users/:id", protect, getUser);`), `router.get("/api/users/:id", protect, getUser);`);
  assert.equal(redactCode(`res.status(401).json({ message: "Invalid token" });`), `res.status(401).json({ message: "Invalid token" });`, "prose is kept");
  const id = entryIdOf(MINE);
  assert.match(id, /^post-[0-9a-f]{16}$/);
  assert.equal(entryIdOf({ ...MINE }), id);
  assert.notEqual(entryIdOf({ ...MINE, line: 8 }), id);
});
