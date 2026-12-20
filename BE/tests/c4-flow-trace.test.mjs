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

// ---------- review of PR #130 (FLOW-01..06): each test fails on 24b95b0 ----------
const names = (r) => r.nodes.map((n) => n.name);

test("FLOW-01: routes registered on one line are told apart by method, path and handler; a router mounted twice keeps its handler", () => {
  const texts = files({
    "src/r.ts": `
import { Router } from "express";
import { first, second } from "./h.js";
const router = Router();
router.get("/a", first); router.get("/b", second);
router.route("/c").get(first).post(second);
router.get("/d", (req: any, res: any) => first(req, res)); router.get("/d2", (req: any, res: any) => second(req, res));
export default router;`,
    "src/h.ts": `export function first(req: any, res: any) { res.end(); }\nexport function second(req: any, res: any) { res.end(); }`,
  });
  const handler = (route) => { const r = trace(texts, route); return r.nodes.find((n) => n.kind === "handler")?.name; };
  assert.equal(handler({ method: "GET", path: "/b", file: "src/r.ts", line: 4, handler: "second" }), "second");
  assert.equal(handler({ method: "GET", path: "/a", file: "src/r.ts", line: 4, handler: "first" }), "first");
  // Mounted twice (two prefixes): the same registration, both times.
  assert.equal(handler({ method: "GET", path: "/v1/b", file: "src/r.ts", line: 4, handler: "second" }), "second");
  assert.equal(handler({ method: "GET", path: "/v2/b", file: "src/r.ts", line: 4, handler: "second" }), "second");
  assert.equal(handler({ method: "POST", path: "/c", file: "src/r.ts", line: 5, handler: "second" }), "second");
  // Inline handlers on one line: told apart by the path, and each followed to its own call.
  const d2 = trace(texts, { method: "GET", path: "/api/d2", file: "src/r.ts", line: 6, handler: "(inline handler)" });
  assert.ok(names(d2).includes("second") && !names(d2).includes("first"), names(d2).join(" | "));
});

test("FLOW-02: a nested function is a step only when it is called or handed to a call; negative controls for database and HTTP", () => {
  const r = trace(files({
    "src/r.ts": `
import axios from "axios";
import { ItemModel } from "./m.js";
function first() {} function second() {} function third() {} function fourth() {} function fifth(x: number) {}
app.get("/x", async (req: any, res: any) => {
  const unused = () => first();
  const unusedDb = async () => ItemModel.find();
  const unusedApi = () => axios.get("https://example.test");
  const later = { run: () => third() };
  second();
  const used = () => fourth();
  used();
  [1].map((x) => fifth(x));
  res.end();
});`,
    "src/m.ts": `import mongoose from "mongoose";\nexport const ItemModel = mongoose.model("Item", new mongoose.Schema({}));`,
  }), { method: "GET", path: "/x", file: "src/r.ts", line: 4 });
  const n = names(r);
  for (const called of ["second", "used", "fourth", "fifth"]) assert.ok(n.includes(called), `${called} is reached: ${n.join(" | ")}`);
  for (const never of ["first", "third", "Item"]) assert.ok(!n.includes(never), `${never} is declared but never called: ${n.join(" | ")}`);
  assert.ok(!r.edges.some((e) => e.kind.startsWith("DATABASE_") || e.kind === "EXTERNAL_API"), "no database or HTTP step from code that is never run");
});

test("FLOW-03: a function entered twice with different functions bound reaches both; contexts are limited and recursion ends", () => {
  const texts = files({
    "src/r.ts": `
function first() {} function second() {} function third() {}
function invoke(fn: () => void) { fn(); }
function loop(fn: () => void, n: number): void { if (n) loop(fn, n - 1); fn(); }
const fns = [first, second, third];
app.get("/x", (req: any, res: any) => { invoke(first); invoke(second); loop(third, 3); });
app.get("/many", (req: any, res: any) => { invoke(first); invoke(second); invoke(third); });`,
  });
  const r = trace(texts, { method: "GET", path: "/x", file: "src/r.ts", line: 5 });
  assert.ok(edge(r, "invoke", "first") && edge(r, "invoke", "second"), r.edges.map((e) => e.id).join(" | "));
  assert.ok(edge(r, "loop", "third"), "recursion through loop ends and its callback is reached");
  const few = trace(texts, { method: "GET", path: "/many", file: "src/r.ts", line: 6 }, { limits: { contexts: 2 } });
  assert.ok(edge(few, "invoke", "first") && edge(few, "invoke", "second") && !edge(few, "invoke", "third"));
  assert.equal(few.truncated, true);
  assert.ok(few.limitations.some((l) => /2 contexts per function/.test(l)), few.limitations.join(" | "));
});

test("FLOW-04: an unresolved or package handler, or no registration, leaves the database not determined and the flow incomplete", () => {
  const texts = files({
    "src/config/passport.ts": `import passport from "passport";\nexport default passport;`,
    "src/r.ts": `
import passport from "./config/passport.js";
import { done } from "./h.js";
app.get("/google", passport.authenticate("google"));
app.get("/lost", handlers.missing);
app.get("/ok", done);`,
    "src/h.ts": `export function done(req: any, res: any) { res.end(); }`,
  });
  const cov = (line, path) => { const r = trace(texts, { method: "GET", path, file: "src/r.ts", line }); return [r, flowCoverage(r.nodes, r.edges, r.truncated)]; };
  const [g, google] = cov(3, "/google");
  assert.equal(g.nodes.find((n) => n.kind === "handler").basis, "FACT", "passport re-exported by a project file is still the package's handler");
  assert.ok(g.limitations.some((l) => l.startsWith("handler-in-package (passport)")), g.limitations.join(" | "));
  assert.deepEqual([google.data, google.complete, google.open], ["not-determined", false, ["handler-in-package"]]);
  const [, lost] = cov(4, "/lost");
  assert.deepEqual([lost.data, lost.complete, lost.open], ["not-determined", false, ["handler-not-resolved"]]);
  const [, nowhere] = cov(9, "/nowhere");
  assert.deepEqual([nowhere.data, nowhere.complete, nowhere.open], ["not-determined", false, ["route-not-found"]]);
  const [, ok] = cov(5, "/ok");
  assert.deepEqual([ok.data, ok.complete, ok.open], ["none-found", true, []]);
});

test("FLOW-06: an event joins only listeners of the same emitter; independent emitters are never joined; unknown identity is not followed", () => {
  const texts = files({
    "src/bus.ts": `import { EventEmitter } from "events";\nexport const shared = new EventEmitter();`,
    "src/a.ts": `
import { EventEmitter } from "events";
import { shared } from "./bus.js";
export const busA = new EventEmitter();
export const busB = new EventEmitter();
busA.on("done", onA);
busB.on("done", onB);
shared.on("saved", onShared);
function onA() {} function onB() {} function onShared() {} function onInjected() {}
export class Worker { constructor(private readonly events: EventEmitter) {} start() { this.events.emit("ping"); } }
busB.on("ping", onInjected);`,
    "src/r.ts": `
import { busA, Worker } from "./a.js";
import { shared } from "./bus.js";
declare const worker: Worker;
app.post("/x", (req: any, res: any) => { busA.emit("done"); shared.emit("saved"); worker.start(); });`,
  });
  const r = trace(texts, { method: "POST", path: "/x", file: "src/r.ts", line: 4 });
  const n = names(r);
  assert.ok(n.includes("onA") && n.includes("onShared"), n.join(" | "));
  assert.ok(!n.includes("onB"), "busB is another EventEmitter: its listener of the same event is not joined");
  assert.ok(!n.includes("onInjected"), "an injected emitter's listeners are candidates, never followed");
  const ping = r.nodes.find((x) => x.kind === "unresolved" && /ping/.test(x.name));
  assert.ok(ping && ["UNKNOWN", "AMBIGUOUS"].includes(ping.basis) && ping.candidates?.some((c) => c.name === "onInjected"), JSON.stringify(ping));
});

test("Feature Flow: walked level by level, so a limit cuts the steps farthest from the handler, never a near one", () => {
  const r = trace(files({
    "src/r.ts": `
import { ItemModel } from "./m.js";
function d1() { d2(); } function d2() { d3(); } function d3() { d4(); } function d4() { d5(); } function d5() { d6(); } function d6() {}
function near() { return ItemModel.find(); }
app.get("/x", (req: any, res: any) => { d1(); near(); });`,
    "src/m.ts": `import mongoose from "mongoose";\nexport const ItemModel = mongoose.model("Item", new mongoose.Schema({}));`,
  }), { method: "GET", path: "/x", file: "src/r.ts", line: 4 }, { limits: { nodes: 7 } });
  assert.ok(r.edges.some((e) => e.kind === "DATABASE_READ"), `the near read is kept: ${names(r).join(" | ")}`);
  assert.equal(r.truncated, true);
  assert.ok(!names(r).includes("d6"), "the deepest step is the one cut");
});

test("Feature Flow: a function named as an argument runs where it is handed: a library's call, an interface, a timer, or the project's own function", () => {
  const r = trace(files({
    "src/r.ts": `
interface Streams { subscribe(id: string, send: (e: string) => void): void }
declare const streams: Streams;
function label(x: number) { return String(x); } function send(e: string) {} function tick() {} function own() {}
function runIt(work: () => void) { work(); }
app.get("/x", (req: any, res: any) => { [1].map(label); streams.subscribe("u", send); setTimeout(tick, 5); runIt(own); });`,
  }), { method: "GET", path: "/x", file: "src/r.ts", line: 5 });
  const via = (to) => r.edges.find((e) => r.nodes.find((n) => n.id === e.target)?.name === to);
  assert.deepEqual([via("label")?.timing, via("send")?.timing, via("tick")?.timing], ["callback", "callback", "deferred"]);
  assert.ok(/handed to/.test(via("label").via));
  assert.ok(edge(r, "runIt", "own") && !/handed to/.test(edge(r, "runIt", "own").via ?? ""), "the project's own function calls it through its parameter");
  // Negative controls: the result of a call that took a callback, and a timer's handle, are values, never functions.
  const v = trace(files({
    "src/v.js": `
const store = require("./store");
app.post("/v", async (req, res) => { const docs = req.body.ids.map((id) => ({ id })); await store.insertMany(docs); const t = setInterval(() => {}, 9); clearInterval(t); });`,
    "src/store.js": `module.exports = { insertMany(docs) { return docs.length; } };`,
  }), { method: "POST", path: "/v", file: "src/v.js", line: 2 });
  assert.ok(!v.edges.some((e) => /handed to (store.insertMany|clearInterval)/.test(e.via ?? "")), v.edges.map((e) => e.via).join(" | "));
});

const MODEL = `import mongoose from "mongoose";\nexport const Item = mongoose.model("Item", new mongoose.Schema({}));`;
const via = (r, to) => r.edges.find((e) => r.nodes.find((n) => n.id === e.target)?.name === to);

test("FLOW-02A: a function stored in an array, a map or a set, or registered as a listener, is not called by the request", () => {
  const stored = trace(files({
    "src/r.ts": `
import { Item } from "./m.js";
import { EventEmitter } from "events";
function second() {} function first() { return Item.create({}); } function third() { return Item.create({}); } function fourth() { return Item.find(); }
const em = new EventEmitter();
router.get("/b", () => { const jobs: Array<() => unknown> = []; jobs.push(() => Item.create({})); const m = new Map<string, () => unknown>(); m.set("later", first); const s = new Set<() => unknown>(); s.add(third); em.on("x", fourth); second(); });`,
    "src/m.ts": MODEL,
  }), { method: "GET", path: "/b", file: "src/r.ts", line: 5 });
  const n = names(stored);
  assert.ok(n.includes("second"), n.join(" | "));
  for (const never of ["first", "third", "fourth", "Item"]) assert.ok(!n.includes(never), `${never} is stored or registered, never called here: ${n.join(" | ")}`);
  assert.ok(!stored.edges.some((e) => e.kind.startsWith("DATABASE_")), stored.edges.map((e) => e.id).join(" | "));
  assert.ok(stored.limitations.some((l) => l.startsWith("callbacks-not-called (4 ")), stored.limitations.join(" | "));
  const c = flowCoverage(stored.nodes, stored.edges, stored.truncated, stored.limitations);
  assert.deepEqual([c.dataAccess, c.data, c.complete], [false, "none-found", true]);
});

test("FLOW-02A: a function handed to a call that runs it (map, filter, forEach, then, a Promise, a timer) is followed; to an unknown package call, it is UNKNOWN", () => {
  const r = trace(files({
    "src/r.ts": `
import { schedule } from "some-scheduler";
import { Item } from "./m.js";
function a(x: number) { return x; } function b(x: number) { return !!x; } function c(x: number) {} function d() {} function e() {} function f() { return Item.find(); }
router.get("/b", async () => { [1].map(a); [1].filter(b); [1].forEach(c); await Promise.resolve().then(d); setTimeout(e, 5); new Promise<void>((resolve) => { resolve(); }); schedule(f); schedule(() => Item.create({})); });`,
    "src/m.ts": MODEL,
  }), { method: "GET", path: "/b", file: "src/r.ts", line: 4 });
  for (const ran of ["a", "b", "c", "d", "e"]) assert.ok(via(r, ran), `${ran} is run by the call it is handed to: ${names(r).join(" | ")}`);
  assert.equal(via(r, "e").timing, "deferred");
  assert.ok(!names(r).includes("f") && !r.edges.some((x) => x.kind.startsWith("DATABASE_")), "a package call is not assumed to run what it is given");
  const unknown = r.nodes.filter((x) => x.kind === "unresolved" && x.basis === "UNKNOWN" && /schedule/.test(x.name));
  assert.equal(unknown.length, 2, JSON.stringify(r.nodes));
  assert.ok(unknown.some((u) => u.candidates?.some((x) => x.name === "f")));
  const cov = flowCoverage(r.nodes, r.edges, r.truncated, r.limitations);
  assert.deepEqual([cov.data, cov.complete, cov.open], ["not-determined", false, ["unresolved"]]);
});

test("FLOW-06A: two instances of one class each hold their own emitter: an event of one never reaches the other's listener", () => {
  const texts = files({
    "src/r.ts": `
import { EventEmitter } from "events";
function second() {} function third() {} function fourth() {}
class Bus { bus = new EventEmitter(); start() { this.bus.on("tick", fourth); } fire() { this.bus.emit("tick"); } }
const a = new Bus(); const b = new Bus();
b.bus.on("done", second);
a.bus.on("same", third);
router.get("/b", () => { a.bus.emit("done"); a.bus.emit("same"); a.fire(); });`,
  });
  const r = trace(texts, { method: "GET", path: "/b", file: "src/r.ts", line: 7 });
  const n = names(r);
  assert.ok(!n.includes("second"), `b.bus is not a.bus: ${n.join(" | ")}`);
  assert.ok(n.includes("third"), "the same instance's emitter is joined");
  assert.ok(n.includes("fourth"), "this.bus within one class is joined");
});

test("FLOW-01A: a registration is told by its position; the same method and path registered again is said, never chosen silently", () => {
  const src = `function first() {} function second() {}\nrouter.get("/b", () => first()); router.get("/b", () => second());\nrouter.get("/a", () => first()); router.get("/c", () => second());`;
  const texts = files({ "src/r.ts": src });
  const at = (needle, from = 0) => src.indexOf(needle, from) + needle.indexOf("get");
  const twice = trace(texts, { method: "GET", path: "/b", file: "src/r.ts", line: 2, handler: "(inline handler)", offset: at('router.get("/b"') });
  assert.ok(edge(twice, "(inline handler)", "first") && !names(twice).includes("second"), names(twice).join(" | "));
  assert.ok(twice.limitations.some((l) => /^route-registered-again \(line 2\b/.test(l)), twice.limitations.join(" | "));
  const second = trace(texts, { method: "GET", path: "/c", file: "src/r.ts", line: 3, handler: "(inline handler)", offset: at('router.get("/c"') });
  assert.ok(edge(second, "(inline handler)", "second") && !names(second).includes("first"), names(second).join(" | "));
  // A route stored before positions were kept: told apart by its path, as before.
  const old = trace(texts, { method: "GET", path: "/c", file: "src/r.ts", line: 3, handler: "(inline handler)" });
  assert.ok(edge(old, "(inline handler)", "second"));
});

test("FLOW-04A: a method called on what a project function returned, untyped, is UNKNOWN; data operations of the language are not", () => {
  const r = trace(files({
    "src/r.ts": `
import { getService, listAll } from "./s.js";
router.get("/b", async () => { const svc: any = getService(); svc.persist(); const rows: any = await listAll(); rows.map((x: any) => x); const name: any = "x"; name.trim(); });`,
    "src/s.ts": `export function getService(): any { return (globalThis as any).x; }\nexport async function listAll(): Promise<any> { return []; }`,
  }), { method: "GET", path: "/b", file: "src/r.ts", line: 2 });
  const u = r.nodes.filter((x) => x.kind === "unresolved");
  assert.deepEqual(u.map((x) => x.name), ["svc.persist()"], JSON.stringify(u));
  const c = flowCoverage(r.nodes, r.edges, r.truncated, r.limitations);
  assert.deepEqual([c.data, c.complete], ["not-determined", false]);
});

test("FLOW-04A: complete means within the scope traced; middleware and mounted middleware are named as not followed", () => {
  const r = trace(files({
    "src/r.ts": `
import passport from "passport";
import { done } from "./h.js";
router.get("/cb", passport.authenticate("google"), done);`,
    "src/h.ts": `export function done(req: any, res: any) { res.end(); }`,
  }), { method: "GET", path: "/cb", file: "src/r.ts", line: 3 });
  const c = flowCoverage(r.nodes, r.edges, r.truncated, r.limitations);
  assert.deepEqual([c.complete, c.data], [true, "none-found"]);
  assert.deepEqual(c.notFollowed, ["route-middleware", "mounted-middleware"]);
});

test("A callback handed to the project's own function through an injected field or an interface is reached there, never UNKNOWN", () => {
  const r = trace(files({
    "src/r.ts": `
import { Item } from "./m.js";
interface Locks { run(id: string, work: () => Promise<unknown>): Promise<unknown> }
class RealLocks implements Locks { async run(id: string, work: () => Promise<unknown>) { return work(); } }
async function withLock(id: string, work: () => Promise<unknown>) { return work(); }
class Svc {
  constructor(private readonly lock: (id: string, work: () => Promise<unknown>) => Promise<unknown>, private readonly locks: Locks, private readonly later?: (work: () => Promise<unknown>) => Promise<unknown>) {}
  async add() { await this.lock("a", async () => Item.create({})); await this.locks.run("b", async () => Item.find()); await this.later!(async () => Item.deleteOne({})); }
}
const svc = new Svc(withLock, new RealLocks(), (work) => work());
router.post("/x", async () => { await svc.add(); });`,
    "src/m.ts": MODEL,
  }), { method: "POST", path: "/x", file: "src/r.ts", line: 10 });
  assert.ok(r.edges.some((e) => e.kind === "DATABASE_WRITE" && e.via === "Mongoose: create()") && r.edges.some((e) => e.kind === "DATABASE_READ"), r.edges.map((e) => e.id).join(" | "));
  assert.ok(r.edges.some((e) => e.via === "Mongoose: deleteOne()"), "an optional field called with ! is the same field");
  assert.deepEqual(r.nodes.filter((n) => n.basis === "UNKNOWN").map((n) => n.name), [], "a callback the project's own code runs is not UNKNOWN");
});

test("CQRS uses the command declaration and follows Redis, with no choice between duplicate handlers",()=>{
 const file="src/worker.ts";
 const code=[
  'import { CommandBus, CommandHandler } from "@nestjs/cqrs";',
  'import type { RedisClientType } from "redis";',
  'class Lookup {}',
  'class Controller { @GrpcMethod("Catalog","Get") get(){ return this.bus.execute(new Lookup()); } constructor(private bus:CommandBus){} }',
  '@CommandHandler(Lookup) class Find { constructor(private client:RedisClientType){} execute(){return this.client.get("key")} }',
 ].join("\n");
 const route={method:"GRPC",file,line:4,offset:code.indexOf("GrpcMethod"),handler:"get",path:"shop.Catalog.Get"};
 const read=more=>trace(files({[file]:code+more}),route);
 const result=read("");
 assert.ok(edge(result,"Controller.get","Find.execute")?.basis==="INFERENCE");
 assert.ok(edge(result,"Find.execute","Redis")?.kind==="DATABASE_READ");
 const multi=read("\n@CommandHandler(Lookup) class Other { execute(){} }");
 assert.ok(multi.nodes.some(n=>n.basis==="AMBIGUOUS"));
 assert.ok(!multi.nodes.some(n=>n.name==="Redis"));
});
test("ClientProxy without a unique binding is not a complete flow",()=>{
 const r=trace(files({"src/msg.ts":'import {ClientProxy} from "@nestjs/microservices"; class A {constructor(private c:ClientProxy){} @Get() go(){return this.c.send(dynamicKey,1)} }'}),
 {method:"GET",path:"/",file:"src/msg.ts",line:1});
 assert.ok(r.nodes.some(n=>n.kind==="unresolved"&&n.name==="ClientProxy.send"));
});
