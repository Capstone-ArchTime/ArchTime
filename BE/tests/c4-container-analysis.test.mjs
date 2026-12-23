// C4 container analysis (C2): containers, HTTP relationships, data stores and external systems read from a repository's
// source by static analysis. Fixtures are small in-memory repositories; nothing is cloned, run or fetched.
import test from "node:test";
import assert from "node:assert/strict";
import { factsFromTexts } from "../src/infrastructure/c4/repositoryFacts.ts";
import { analyzeFacts } from "../src/infrastructure/c4/analyze.ts";
import { isSkippedPath } from "../src/infrastructure/c4/gitTree.ts";
import { excerpt } from "../src/domain/c4/assemble.ts";
import { matchCalls } from "../src/domain/c4/endpoints.ts";

const json = (o) => JSON.stringify(o, null, 2);
function analyse(files) {
  const { facts, index } = factsFromTexts(Object.keys(files), new Map(Object.entries(files)));
  return analyzeFacts(facts, index, {
    system: { name: "Fixture" },
    snapshot: { fullHash: "a".repeat(40), hash: "aaaaaaa" },
    generatedAt: "2026-12-17T00:00:00.000Z",
    componentsAvailable: false,
  });
}
const ids = (run, kind) => run.view.elements.filter((e) => !kind || e.kind === kind).map((e) => e.id).sort();
const rel = (run, source, target) => run.view.relationships.find((r) => r.source === source && r.target === target);
const metric = (r, key) => r?.metrics?.find((m) => m.key === key)?.value ?? 0;

// ── A full-stack workspace: React + Vite web app, Express API, MongoDB ──────────────────────────────────────────────

const FULLSTACK = {
  "package.json": json({ name: "shop", private: true, workspaces: ["web", "api"] }),
  "web/package.json": json({ name: "web", dependencies: { react: "^19", "react-dom": "^19", axios: "^1" }, devDependencies: { vite: "^6" } }),
  "web/index.html": '<div id="root"></div>\n<script type="module" src="/src/main.tsx"></script>\n',
  "web/src/main.tsx": 'import { createRoot } from "react-dom/client";\nimport App from "./App";\ncreateRoot(document.getElementById("root")!).render(<App />);\n',
  "web/src/http.ts": [
    'import axios from "axios";',
    "export const http = axios.create({ baseURL: import.meta.env.VITE_API_URL });",
    "export function getJson(path: string) {",
    "  return fetch(`${import.meta.env.VITE_API_URL}${path}`).then((r) => r.json());",
    "}",
    "",
  ].join("\n"),
  "web/src/App.tsx": [
    'import { http, getJson } from "./http";',
    'import { MODELS } from "./models";',
    "export default function App({ id }: { id: string }) {",
    '  http.get("/api/users");',
    "  http.get(`/api/users/${id}`);",
    '  http.post("/api/users/me");',
    '  http.get("/api/users/me");',
    '  getJson("/api/health");',
    '  http.delete("/api/nothing-here");',
    "  return <pre>{MODELS.length}</pre>;",
    "}",
    "",
  ].join("\n"),
  // A URL a user can pick in a form: the browser app does not call this service on its own.
  "web/src/models.ts": 'export const MODELS = [{ name: "OpenAI", baseUrl: "https://api.openai.com/v1" }];\n',
  "api/package.json": json({ name: "api", main: "src/server.ts", dependencies: { express: "^5", mongoose: "^8", stripe: "^17" } }),
  "api/src/server.ts": 'import app from "./app";\nimport { connect } from "./db";\nconnect();\napp.listen(3000);\n',
  "api/src/app.ts": [
    'import express from "express";',
    'import users from "./routes/users";',
    "const app = express();",
    "app.use(express.json());",
    'app.use("/api/users", users);',
    'app.get("/api/health", (req, res) => res.json({ ok: true }));',
    "export default app;",
    "",
  ].join("\n"),
  "api/src/routes/users.ts": [
    'import { Router } from "express";',
    "const router = Router();",
    "const auth = (req, res, next) => next();",
    'router.get("/", auth, (req, res) => res.json([]));',
    'router.get("/:id", (req, res) => res.json({}));',
    'router.get("/me", (req, res) => res.json({}));',
    'router.post("/me", auth, (req, res) => res.json({}));',
    "export default router;",
    "",
  ].join("\n"),
  "api/src/db.ts": 'import mongoose from "mongoose";\nexport const connect = () => mongoose.connect(process.env.MONGO_URL!);\n',
  "api/src/users.test.ts": 'import app from "./app";\ntest("x", () => app);\n',
  "api/scripts/seed.ts": 'import mongoose from "mongoose";\nmongoose.connect("mongodb://localhost/shop");\n',
};

test("a full-stack workspace has a web app and an API, and the web app calls the API over HTTP", () => {
  const run = analyse(FULLSTACK);
  assert.deepEqual(ids(run, "web-app"), ["web-app-web"]);
  assert.deepEqual(ids(run, "api"), ["api-api"]);
  const web = run.view.elements.find((e) => e.id === "web-app-web");
  const api = run.view.elements.find((e) => e.id === "api-api");
  assert.equal(web.basis, "INFERENCE");
  assert.ok(web.technology.includes("React"));
  assert.ok(api.technology.includes("Express"));
  assert.ok(api.evidence.some((e) => e.file === "api/src/app.ts"), "the API names the file that creates the server");

  const http = rel(run, "web-app-web", "api-api");
  assert.ok(http, "web app → API relationship");
  assert.match(http.label, /^HTTP \/ JSON/);
  assert.equal(metric(http, "callSites"), 6);
  assert.equal(metric(http, "unmatched"), 1, "DELETE /api/nothing-here has no route");
  assert.equal(metric(http, "uniqueMatches") + metric(http, "resolvedByRules") + metric(http, "ambiguous") + metric(http, "unmatched") + metric(http, "unresolved"), 6);
});

test("a static route registered after a parameter route is reported as shadowed, not matched silently", () => {
  const run = analyse(FULLSTACK);
  const http = rel(run, "web-app-web", "api-api");
  const items = run.evidence[http.id];
  const me = items.find((e) => e.method === "GET" && /\/me$/.test(e.endpoint ?? ""));
  assert.ok(me, "GET /api/users/me is in the evidence");
  assert.equal(me.status, "order", "Express serves the first registered route: /:id");
  assert.match(json(me), /:id/);
  const post = items.find((e) => e.method === "POST");
  assert.equal(post.status, "unique", "POST /me has one route; a middleware before the handler changes nothing");
  // Evidence is ordered by file and line, ids are stable.
  const order = items.map((e) => `${e.source?.file}:${String(e.source?.line).padStart(6, "0")}`);
  assert.deepEqual(order, [...order].sort());
  assert.deepEqual(items.map((e) => e.id), items.map((_, i) => `${http.id}:${i + 1}`));
});

test("a data store needs code that connects to it; a package in the manifest alone makes nothing", () => {
  const run = analyse(FULLSTACK);
  assert.deepEqual(ids(run, "datastore"), ["store-mongodb"]);
  assert.ok(rel(run, "api-api", "store-mongodb"), "API → MongoDB");
  assert.equal(ids(run, "external").includes("ext-payment"), false, "stripe is listed in package.json but never imported");
  assert.equal(ids(run, "external").includes("ext-llm"), false, "a URL in the browser app's form is not a call");
  // The seed script is tooling, the test file is a test: neither is part of the API.
  assert.deepEqual(run.detection.owners.get("api/scripts/seed.ts"), { none: "tooling" });
  assert.deepEqual(run.detection.owners.get("api/src/users.test.ts"), { none: "test" });
});

test("the analysis is deterministic: same input, same view and evidence", () => {
  const a = analyse(FULLSTACK);
  const b = analyse({ ...Object.fromEntries(Object.entries(FULLSTACK).reverse()) });
  assert.equal(JSON.stringify(a.view), JSON.stringify(b.view));
  assert.equal(JSON.stringify(a.evidence), JSON.stringify(b.evidence));
});

test("the view says what it is: static analysis, not runtime, no environment file read", () => {
  const { view } = analyse(FULLSTACK);
  assert.equal(view.provenance.source, "analysis");
  assert.deepEqual([...view.provenance.notes].sort(), ["no-env-read", "not-runtime", "static-analysis"]);
  assert.ok(view.elements.every((e) => e.basis !== "DEMO" && e.basis !== "USER_CONFIRMED"));
});

// ── Other shapes of repository ──────────────────────────────────────────────────────────────────────────────────────

test("a front end alone is one web app with no relationship to invent", () => {
  const run = analyse({
    "package.json": json({ name: "spa", dependencies: { react: "^19", "react-dom": "^19" }, devDependencies: { vite: "^6" } }),
    "index.html": '<script type="module" src="/src/main.tsx"></script>',
    "src/main.tsx": 'import { createRoot } from "react-dom/client";\ncreateRoot(document.body).render(null);\nfetch("/api/x");\n',
  });
  assert.equal(ids(run, "web-app").length, 1);
  assert.equal(ids(run, "api").length, 0);
  assert.equal(run.view.relationships.filter((r) => r.type === "http").length, 0, "no server, so no HTTP edge");
});

test("a library is not a container, and a repository without one says so", () => {
  const run = analyse({
    "package.json": json({ name: "tiny-lib", main: "dist/index.js", files: ["dist"], dependencies: { lodash: "^4" } }),
    "src/index.ts": 'export const add = (a: number, b: number) => a + b;\n',
  });
  assert.equal(run.view.elements.length, 0);
  assert.ok(run.view.limitations.includes("no-application-container"));
  assert.ok(run.view.limitations.some((l) => l.startsWith("package-not-container")));
});

test("without a manifest nothing is guessed", () => {
  const run = analyse({ "src/App.jsx": "export default () => null;\n" });
  assert.equal(run.view.elements.length, 0);
  assert.ok(run.view.limitations.includes("no-manifest"));
});

test("a CommonJS Express server with required routers keeps the mount prefix", () => {
  const run = analyse({
    "package.json": json({ name: "legacy", main: "server.js", dependencies: { express: "^4" } }),
    "server.js": 'const express = require("express");\nconst app = express();\napp.use("/v1", require("./routes/items"));\napp.listen(8080);\n',
    "routes/items.js": 'const router = require("express").Router();\nrouter.get("/items", (req, res) => res.send([]));\nrouter.route("/items/:id").get(h).put(h);\nfunction h() {}\nmodule.exports = router;\n',
  });
  assert.deepEqual(ids(run, "api"), ["api-root"]);
  assert.equal(run.routes["api-root"], 3);
});

test("a call that fits routes of two back ends is ambiguous unless the code says which", () => {
  const routes = (container) => ({ container, routes: [{ method: "GET", path: "/api/status", file: `${container}/app.ts`, line: 3, order: 0 }] });
  const [m] = matchCalls([{ file: "web/a.ts", line: 1, method: "GET", pattern: "{BASE}/api/status", via: "fetch" }], [routes("api-a"), routes("api-b")], null);
  assert.equal(m.kind, "ambiguous");
  assert.equal(m.candidates?.length, 2);
  assert.equal(m.rule, "several-servers");
});

test("one package with two service entries is two containers, and their shared library is nobody's", () => {
  const run = analyse({
    "package.json": json({ name: "services", description: "Monorepo of the shop's services", dependencies: { express: "^5", ioredis: "^5" } }),
    "apps/auth/src/main.ts": 'import express from "express";\nimport { cache } from "../../../libs/cache";\nconst app = express();\napp.get("/login", (q, s) => s.send(cache));\napp.listen(1);\n',
    "apps/orders/src/main.ts": 'import express from "express";\nimport { cache } from "../../../libs/cache";\nconst app = express();\napp.get("/orders", (q, s) => s.send(cache));\napp.listen(2);\n',
    "libs/cache.ts": 'import Redis from "ioredis";\nexport const cache = new Redis();\n',
  });
  assert.deepEqual(ids(run, "api"), ["api-apps-auth", "api-apps-orders"]);
  assert.deepEqual(run.detection.owners.get("libs/cache.ts"), { none: "library" });
  assert.ok(run.view.elements.filter((e) => e.kind === "api").every((e) => !("description" in e)), "the package's description is not one service's");
  assert.deepEqual(run.view.elements.filter((e) => e.kind === "api").map((e) => e.qualifier), ["auth", "orders"]);
  assert.ok(rel(run, "api-apps-auth", "store-redis") && rel(run, "api-apps-orders", "store-redis"), "both reach Redis through the shared library");
});

// ── Nothing secret is read or shown ─────────────────────────────────────────────────────────────────────────────────

test("environment files, keys and credential files are never listed", () => {
  for (const f of [".env", "api/.env.production", "certs/server.key", "deploy/id_rsa", "token.json", "config/credentials.json", "gcp/service-account.json", "app-secrets.yaml", ".npmrc"]) {
    assert.equal(isSkippedPath(f), true, f);
  }
  for (const f of ["api/src/env.ts", "web/src/token.ts", "README.md", "docs/secrets-handling.md"]) assert.equal(isSkippedPath(f), false, f);
  assert.equal(isSkippedPath("web/node_modules/react/index.js"), true);
});

test("a source line that looks like a secret is not shown as evidence", () => {
  assert.equal(excerpt('const apiKey = "sk-live-0123456789abcdef0123456789";'), undefined);
  assert.equal(excerpt("password: process.env.DB_PASSWORD,"), undefined);
  assert.equal(excerpt('http.get("/api/users");'), 'http.get("/api/users");');
  assert.ok((excerpt(`x(${"a, ".repeat(100)})`) ?? "").length <= 161);
});

test("a wrapper that takes an options object ({ url, method }) is read at its call sites", () => {
  const run = analyse({
    "web/package.json": json({ name: "web", dependencies: { react: "^19", "react-dom": "^19" } }),
    "web/src/index.js": 'import ReactDOM from "react-dom";\nimport { polls, vote, login } from "./api";\nReactDOM.render(null, document.getElementById("root"));\npolls(); vote(1); login();\n',
    "web/src/api.js": [
      'const API = "http://localhost:4000/api";',
      "const request = (options) => {",
      "  options = Object.assign({}, { headers: {} }, options);",
      "  return fetch(options.url, options).then((r) => r.json());",
      "};",
      'export function polls() { return request({ url: API + "/polls", method: "GET" }); }',
      'export function vote(id) { return request({ url: API + "/polls/" + id + "/votes", method: "POST" }); }',
      'export function login(method) { return request({ url: API + "/login", method }); }',
      "",
    ].join("\n"),
    "api/package.json": json({ name: "api", dependencies: { express: "^5" } }),
    "api/index.js": 'const express = require("express");\nconst app = express();\napp.get("/api/polls", (q, r) => r.json([]));\napp.post("/api/polls/:id/votes", (q, r) => r.json({}));\napp.listen(4000);\n',
  });
  const line = rel(run, "web-app-web", "api-api") ?? run.view.relationships.find((r) => r.type === "http-request");
  assert.ok(line, "the web app reaches the API");
  assert.equal(metric(line, "endpoints"), 2);
  assert.equal(metric(line, "uniqueMatches"), 2);
});
