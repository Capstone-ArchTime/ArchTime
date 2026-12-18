// Regression tests for the correctness of C4 relationships (review of c4-static-v1, findings C4-BE-01..09): the host,
// port and proxy of a call; calls of servers and workers; confidence from evidence quality; drivers used only through a
// shared library; protocols per pair; weak candidates; ambiguous calls kept visible; calls through a shared client
// package. Each case is a small in-memory repository, and most are negative controls: the analysis must not draw a
// line the code does not support. Nothing is cloned, run or fetched.
import test from "node:test";
import assert from "node:assert/strict";
import { factsFromTexts } from "../src/infrastructure/c4/repositoryFacts.ts";
import { analyzeFacts } from "../src/infrastructure/c4/analyze.ts";
import { C4_ANALYSIS_VERSION, httpConfidence, targetCheck } from "../src/domain/c4/assemble.ts";
import { matchCalls, readCallTarget } from "../src/domain/c4/endpoints.ts";

const json = (o) => JSON.stringify(o, null, 2);
function analyse(files) {
  const { facts, index } = factsFromTexts(Object.keys(files), new Map(Object.entries(files)));
  return analyzeFacts(facts, index, {
    system: { name: "Fixture" },
    snapshot: { fullHash: "b".repeat(40), hash: "bbbbbbb" },
    generatedAt: "2026-12-17T00:00:00.000Z",
    componentsAvailable: false,
  });
}
const rel = (run, source, target) => run.view.relationships.find((r) => r.source === source && r.target === target);
const httpLines = (run) => run.view.relationships.filter((r) => r.type === "http-request").map((r) => `${r.source}->${r.target}`).sort();
const metric = (r, key) => r?.metrics?.find((m) => m.key === key)?.value ?? 0;
const reason = (r, code) => r?.confidenceReasons?.find((x) => x.code === code)?.value;
const unplaced = (run, client) => run.view.unplacedCalls?.find((u) => u.client === client);

/** An Express server in its own package: `routes` as [method, path]; `port` written in app.listen (none: not read). */
function server(dir, { port, routes = [], extra = "", deps = {} } = {}) {
  return {
    [`${dir}/package.json`]: json({ name: dir, main: "src/server.ts", dependencies: { express: "^5", ...deps } }),
    [`${dir}/src/server.ts`]: [
      'import express from "express";',
      "const app = express();",
      ...routes.map(([m, p]) => `app.${m.toLowerCase()}("${p}", (req, res) => res.send("ok"));`),
      extra,
      port === undefined ? "app.listen(process.env.PORT);" : `const port = process.env.PORT ?? ${port};\napp.listen(port);`,
      "",
    ].join("\n"),
  };
}
/** A React web application whose App.tsx holds `body` (calls written in it). */
function web(body, { extraFiles = {}, deps = {} } = {}) {
  return {
    "web/package.json": json({ name: "web", dependencies: { react: "^19", "react-dom": "^19", ...deps }, devDependencies: { vite: "^6" } }),
    "web/index.html": '<div id="root"></div>\n<script type="module" src="/src/main.tsx"></script>\n',
    "web/src/main.tsx": 'import { createRoot } from "react-dom/client";\nimport App from "./App";\ncreateRoot(document.getElementById("root")!).render(<App />);\n',
    "web/src/App.tsx": `export default function App({ id, action }: { id: string; action: string }) {\n${body}\n  return null;\n}\n`,
    ...extraFiles,
  };
}

test("the analysis version changed with the semantics, so results of the old rules are recomputed", () => {
  assert.equal(C4_ANALYSIS_VERSION, "c4-static-v6");
});

// ── C4-BE-01: host, port and proxy of a call ──────────────────────────────────────────────────────────────────────────

test("C4-BE-01: a call to an external host never becomes a line to an internal server with the same path", () => {
  const run = analyse({ ...web('  fetch("https://api.example.org/users");'), ...server("api", { port: 3001, routes: [["GET", "/users"]] }) });
  assert.deepEqual(httpLines(run), []);
  assert.deepEqual(unplaced(run, "web-app-web").counts, { external: 1 });
  const [e] = run.evidence["calls-web-app-web"];
  assert.equal(e.status, "external");
  assert.deepEqual(e.targetFit, { fit: "explicit", host: "api.example.org", port: 443, agreement: "none" });
  assert.equal(run.stats.http.external, 1);
});

test("C4-BE-01: two back ends declare /users; the port the call names picks the server", () => {
  const files = {
    ...web('  fetch("http://localhost:3001/users");'),
    ...server("users-a", { port: 3001, routes: [["GET", "/users"]] }),
    ...server("users-b", { port: 3002, routes: [["GET", "/users"]] }),
  };
  const run = analyse(files);
  assert.deepEqual(httpLines(run), ["web-app-web->api-users-a"]);
  const [e] = run.evidence["rel-web-app-web-api-users-a"];
  assert.equal(e.status, "unique");
  assert.equal(e.targetFit.agreement, "agrees");
});

test("C4-BE-01: a call to port 3002 whose path only the 3001 server declares is a conflict, not a match", () => {
  const run = analyse({
    ...web('  fetch("http://localhost:3002/users");'),
    ...server("users", { port: 3001, routes: [["GET", "/users"]] }),
    ...server("orders", { port: 3002, routes: [["GET", "/orders"]] }),
  });
  assert.deepEqual(httpLines(run), []);
  const [e] = run.evidence["calls-web-app-web"];
  assert.equal(e.status, "conflict");
  assert.match(e.detection, /port-differs/);
  assert.deepEqual(e.candidates, ["GET /users (api-users)"]);
});

test("C4-BE-01: the development proxy of the web application tells which server a relative path reaches", () => {
  const run = analyse({
    ...web('  fetch("/api/users");'),
    "web/vite.config.ts": 'import { defineConfig } from "vite";\nexport default defineConfig({ server: { proxy: { "/api": { target: "http://localhost:4002", changeOrigin: true } } } });\n',
    ...server("svc-a", { port: 4001, routes: [["GET", "/api/users"]] }),
    ...server("svc-b", { port: 4002, routes: [["GET", "/api/users"]] }),
  });
  assert.deepEqual(httpLines(run), ["web-app-web->api-svc-b"]);
  // The server's port is the default written after process.env.PORT: the agreement says so.
  assert.deepEqual(run.evidence["rel-web-app-web-api-svc-b"][0].targetFit, { fit: "proxy", host: "localhost", port: 4002, agreement: "agrees", basis: "listen-default" });
});

test("C4-BE-01: a compose service name in the URL names the server built from that folder", () => {
  const run = analyse({
    ...server("gateway", { port: 3000, extra: 'fetch("http://users:3000/users");' }),
    ...server("users", { port: 3000, routes: [["GET", "/users"]] }),
    ...server("orders", { port: 3000, routes: [["GET", "/users"]] }),
    "docker-compose.yml": "services:\n  gateway:\n    build: ./gateway\n  users:\n    build:\n      context: ./users\n  orders:\n    build: ./orders\n",
  });
  assert.deepEqual(httpLines(run), ["api-gateway->api-users"]);
});

test("C4-BE-01: the default after an environment variable keeps its host: a local port picks the server, a public host stays as a hint", () => {
  assert.deepEqual(readCallTarget("{BASE}(http://localhost:4000/api)/users", null), { segs: ["api", "users"], fit: "default-url", host: "localhost", port: 4000 });
  assert.deepEqual(readCallTarget("{BASE}(https://shop.example.com/api)/users", null), { segs: ["api", "users"], fit: "default-url", host: "shop.example.com", port: 443, portImplied: true });
  assert.deepEqual(readCallTarget("{BASE}/users", "/v1"), { segs: ["v1", "users"], fit: "configured" });
  const run = analyse({
    ...web('  const API = import.meta.env.VITE_API ?? "http://localhost:3002";\n  fetch(`${API}/users`);'),
    ...server("users-a", { port: 3001, routes: [["GET", "/users"]] }),
    ...server("users-b", { port: 3002, routes: [["GET", "/users"]] }),
  });
  assert.deepEqual(httpLines(run), ["web-app-web->api-users-b"]);
});

// ── C4-BE-01A: compose host and port; C4-BE-01B: a public fallback URL; C4-BE-01C: proxy rewrites (review of v2) ───────

const FIVE = ["/users", "/users/:id", "/roles", "/teams", "/audit"];
const gatewayCalls = (base) => FIVE.map((p) => `fetch("${base}${p.replace(":id", "1")}");`).join("\n");

test("C4-BE-01A: a compose host on a port the service does not listen on is a conflict, never a high line", () => {
  const run = analyse({
    ...server("gateway", { port: 3000, extra: gatewayCalls("http://users:9000") }),
    ...server("users", { port: 3001, routes: FIVE.map((p) => ["GET", p]) }),
    "docker-compose.yml": "services:\n  gateway:\n    build: ./gateway\n  users:\n    build: ./users\n",
  });
  assert.deepEqual(httpLines(run), []);
  const rest = run.evidence["calls-api-gateway"];
  assert.equal(rest.length, 5);
  assert.ok(rest.every((e) => e.status === "conflict" && /port-differs/.test(e.detection) && e.targetFit.agreement === "differs"));
});

test("C4-BE-01A: inside the compose network the container port agrees; the published host port is for localhost", () => {
  const compose = "services:\n  gateway:\n    build: ./gateway\n  users:\n    build: ./users\n    ports:\n      - \"9000:3001\"\n";
  const inside = analyse({
    ...server("gateway", { port: 3000, extra: gatewayCalls("http://users:3001") }),
    ...server("users", { port: 3001, routes: FIVE.map((p) => ["GET", p]) }),
    "docker-compose.yml": compose,
  });
  const r = rel(inside, "api-gateway", "api-users");
  assert.equal(r.confidence, "high");
  assert.deepEqual(r.targetCheck, { status: "agrees", agrees: 5, unverified: 0, notRead: 0, conflicts: 0, bases: [{ basis: "compose-container-port", calls: 5 }] });
  // The host port 9000 is published on the machine, not reachable as users:9000 from another container.
  const wrong = analyse({
    ...server("gateway", { port: 3000, extra: gatewayCalls("http://users:9000") }),
    ...server("users", { port: 3001, routes: FIVE.map((p) => ["GET", p]) }),
    "docker-compose.yml": compose,
  });
  assert.deepEqual(httpLines(wrong), []);
  assert.ok(wrong.evidence["calls-api-gateway"].every((e) => e.status === "conflict"));
  // From the browser on the developer's machine, localhost:9000 is the published port of the users service.
  const browser = analyse({
    ...web('  fetch("http://localhost:9000/users");'),
    ...server("users", { port: 3001, routes: [["GET", "/users"]] }),
    "docker-compose.yml": "services:\n  users:\n    build: ./users\n    ports:\n      - \"127.0.0.1:9000:3001/tcp\"\n",
  });
  assert.deepEqual(browser.evidence["rel-web-app-web-api-users"][0].targetFit, { fit: "explicit", host: "localhost", port: 9000, agreement: "agrees", basis: "compose-published-port" });
});

test("C4-BE-01A: a compose host whose ports are not known is unverified, not agreed", () => {
  const run = analyse({
    ...server("gateway", { port: 3000, extra: gatewayCalls("http://users:9000") }),
    ...server("users", { routes: FIVE.map((p) => ["GET", p]) }),
    "docker-compose.yml": "services:\n  gateway:\n    build: ./gateway\n  users:\n    build: ./users\n",
  });
  const r = rel(run, "api-gateway", "api-users");
  assert.equal(r.confidence, "high", "five endpoints match: the endpoint match is strong");
  assert.equal(r.targetCheck.status, "unverified", "but nothing ties port 9000 to the service");
  assert.ok(run.evidence["rel-api-gateway-api-users"].every((e) => e.targetFit.agreement === "unverified" && e.targetFit.basis === "compose-service-name"));
});

test("C4-BE-01B: a public fallback after an environment variable keeps its host; the match stays, its target is unverified", () => {
  const calls = FIVE.map((p) => `  fetch(\`\${API}${p.replace(":id", "${id}")}\`);`).join("\n");
  const run = analyse({
    ...web(`  const API = import.meta.env?.VITE_API_URL ?? "https://external.example.org/api";\n${calls}`),
    ...server("api", { routes: FIVE.map((p) => ["GET", `/api${p}`]) }),
  });
  const r = rel(run, "web-app-web", "api-api");
  assert.equal(r.confidence, "high", "endpoint match confidence");
  assert.equal(r.targetCheck.status, "unverified", "a public host may be this repository's deployment or another system: not verified");
  assert.deepEqual(run.evidence["rel-web-app-web-api-api"][0].targetFit, { fit: "default-url", host: "external.example.org", port: 443, agreement: "unverified" });
  // Written as the call's own URL, the same public host is outside the repository.
  const literal = analyse({ ...web('  fetch("https://external.example.org/api/users");'), ...server("api", { routes: [["GET", "/api/users"]] }) });
  assert.deepEqual(httpLines(literal), []);
  assert.deepEqual(unplaced(literal, "web-app-web").counts, { external: 1 });
});

const viteProxy = (inner) => `import { defineConfig } from "vite";\nexport default defineConfig({ server: { proxy: { "/api": { target: "http://localhost:4000", changeOrigin: true, ${inner} } } } });\n`;

test("C4-BE-01C: a proxy that strips /api reaches the server's /users, and never a server that declares /api/users", () => {
  for (const rw of ["rewrite: (path) => path.replace(/^\\/api/, '')", "rewrite: (p) => { return p.replace('/api', ''); }", "pathRewrite: { '^/api': '' }"]) {
    const run = analyse({
      ...web('  fetch("/api/users");'),
      "web/vite.config.ts": viteProxy(rw),
      ...server("svc", { port: 4000, routes: [["GET", "/users"]] }),
      ...server("other", { port: 4001, routes: [["GET", "/api/users"]] }),
    });
    assert.deepEqual(httpLines(run), ["web-app-web->api-svc"], rw);
    assert.equal(run.evidence["rel-web-app-web-api-svc"][0].targetFit.rewritten, "/users", rw);
  }
  const only = analyse({ ...web('  fetch("/api/users");'), "web/vite.config.ts": viteProxy("rewrite: (path) => path.replace(/^\\/api/, '')"), ...server("svc", { port: 4000, routes: [["GET", "/api/users"]] }) });
  assert.deepEqual(httpLines(only), [], "after the rewrite the request is /users, which the server does not declare");
});

test("C4-BE-01C: a rewrite the analysis cannot read leaves the call unresolved and says so", () => {
  const run = analyse({
    ...web('  fetch("/api/users");'),
    "web/vite.config.ts": viteProxy("rewrite: (path) => strip(path)"),
    ...server("svc", { port: 4000, routes: [["GET", "/api/users"], ["GET", "/users"]] }),
  });
  assert.deepEqual(httpLines(run), []);
  const [e] = run.evidence["calls-web-app-web"];
  assert.equal(e.status, "unresolved");
  assert.match(e.detection, /proxy-rewrite-not-read/);
  assert.ok(run.view.limitations.some((l) => l.startsWith("web-app-web: proxy-rewrite-not-read (/api:")));
});

test("target verification: agrees, partial, unverified, not read and conflicting are told apart", () => {
  const m = (agreement, basis) => ({ call: { file: "a", line: 1, method: "GET", pattern: "/x", via: "fetch" }, kind: "unique", target: { fit: "explicit", agreement, ...(basis ? { basis } : {}) } });
  assert.equal(targetCheck([m("agrees", "listen-literal")], []).status, "agrees");
  assert.deepEqual(targetCheck([m("agrees", "listen-default"), m("none")], []), { status: "partial", agrees: 1, unverified: 0, notRead: 1, conflicts: 0, bases: [{ basis: "listen-default", calls: 1 }] });
  assert.equal(targetCheck([m("unverified"), m("none")], []).status, "unverified");
  assert.equal(targetCheck([m("none")], []).status, "not-read");
  assert.equal(targetCheck([m("agrees", "listen-literal")], [{ ...m("differs"), kind: "conflict" }]).status, "conflicting");
});

// ── C4-BE-02: confidence from the quality of the evidence ─────────────────────────────────────────────────────────────

test("C4-BE-02: when the client's base URL is an external host, no call is matched and no high line remains", () => {
  const routes = [["GET", "/api/a"], ["GET", "/api/b"], ["GET", "/api/c"], ["GET", "/api/d"], ["GET", "/api/e"]];
  const calls = routes.map(([, p]) => `  request("${p.replace("/api", "")}");`).join("\n");
  const run = analyse({
    ...web(""),
    "web/src/request.ts": "export function request(path: string) { return fetch(`https://external.example.org/api${path}`); }\n",
    "web/src/App.tsx": `import { request } from "./request";\nexport default function App() {\n${calls}\n  return null;\n}\n`,
    ...server("api", { routes }),
  });
  assert.deepEqual(httpLines(run), []);
  assert.equal(unplaced(run, "web-app-web").counts.external, 5);
});

test("C4-BE-02: many call sites to one endpoint are one endpoint: the line is not high", () => {
  const run = analyse({ ...web('  fetch("/users");\n  fetch("/users");\n  fetch("/users");\n  fetch("/users");'), ...server("api", { routes: [["GET", "/users"]] }) });
  const r = rel(run, "web-app-web", "api-api");
  assert.equal(metric(r, "callSites"), 4);
  assert.equal(metric(r, "endpoints"), 1);
  assert.equal(r.confidence, "low");
  assert.equal(reason(r, "distinct-endpoints"), 1);
  assert.deepEqual(r.targetCheck, { status: "not-read", agrees: 0, unverified: 0, notRead: 4, conflicts: 0 });
});

test("C4-BE-02: endpoint match confidence: endpoints, ambiguity and conflicts each move it, with their reasons", () => {
  const m = (kind, agreement, route = "/x") => ({ call: { file: "a", line: 1, method: "GET", pattern: route, via: "fetch" }, kind, target: { fit: "relative", agreement }, ...(route ? { route: { method: "GET", path: route } } : {}) });
  const five = ["/a", "/b", "/c", "/d", "/e"].map((p) => m("unique", "none", p));
  assert.equal(httpConfidence(five, [], 5).confidence, "high");
  assert.deepEqual(httpConfidence(five, [], 5).reasons, [{ code: "matched-calls", value: 5 }, { code: "distinct-endpoints", value: 5 }]);
  assert.equal(httpConfidence(five.slice(0, 3), [], 3).confidence, "medium"); // 3 endpoints
  // A host and port that agree are target verification, not a better endpoint match: still medium.
  assert.equal(httpConfidence(five.slice(0, 3).map((x) => ({ ...x, target: { fit: "explicit", agreement: "agrees" } })), [], 3).confidence, "medium");
  assert.equal(httpConfidence(five, [m("ambiguous", "none")], 5).confidence, "high"); // 1 of 6 calls could go elsewhere
  assert.equal(httpConfidence(five, [m("ambiguous", "none"), m("weak", "none"), m("ambiguous", "none")], 5).confidence, "medium");
  const conflicted = httpConfidence(five, [m("conflict", "differs")], 5);
  assert.equal(conflicted.confidence, "medium");
  assert.deepEqual(conflicted.reasons.find((r) => r.code === "conflicting-target"), { code: "conflicting-target", value: 1 });
  assert.equal(httpConfidence(five.slice(0, 1), [m("conflict", "differs")], 1).confidence, "low");
});

// ── C4-BE-03: calls of servers and workers ────────────────────────────────────────────────────────────────────────────

test("C4-BE-03: a gateway calling a user service is a line between two back ends; its calls to itself make none", () => {
  const run = analyse({
    ...server("gateway", { port: 3000, routes: [["GET", "/health"]], extra: 'fetch("http://localhost:3001/users");\nfetch("http://localhost:3000/health");\nfetch("/users");' }),
    ...server("users", { port: 3001, routes: [["GET", "/users"]] }),
  });
  assert.deepEqual(httpLines(run), ["api-gateway->api-users"]);
  const r = rel(run, "api-gateway", "api-users");
  assert.equal(r.evidenceCount, 1);
  assert.equal(run.evidence["rel-api-gateway-api-users"][0].targetFit.agreement, "agrees");
  const rest = run.evidence["calls-api-gateway"].map((e) => `${e.status} ${e.endpoint} ${e.detection.match(/rule: ([a-z-]+)/)?.[1]}`);
  assert.deepEqual(rest.sort(), ["unmatched /health self-call", "unresolved /users relative-url-outside-browser"]);
});

test("C4-BE-03: an environment-configured call of a server reaches another server that declares the path", () => {
  const run = analyse({
    ...server("gateway", { extra: "fetch(`${process.env.USERS_URL}/users/${1}`);" }),
    ...server("users", { routes: [["GET", "/users/:id"]] }),
  });
  assert.deepEqual(httpLines(run), ["api-gateway->api-users"]);
  assert.equal(run.evidence["rel-api-gateway-api-users"][0].targetFit.fit, "configured");
});

// ── C4-BE-04: a driver declared in a shared library is not a driver every service uses ────────────────────────────────

const MONOREPO = {
  "package.json": json({ name: "platform", dependencies: { express: "^5", redis: "^4", typeorm: "^0.3", "@nestjs/typeorm": "^10" } }),
  "tsconfig.json": json({ compilerOptions: { baseUrl: ".", paths: { "@app/infra": ["libs/infra/src"], "@app/infra/*": ["libs/infra/src/*"] } } }),
  "libs/infra/src/index.ts": 'export * from "./redis";\nexport * from "./postgres";\nexport * from "./config";\n',
  "libs/infra/src/redis/index.ts": 'export * from "./redis.module";\n',
  "libs/infra/src/redis/redis.module.ts": 'import { createClient } from "redis";\nexport class RedisModule { client = createClient({ url: "redis://cache:6379" }); }\n',
  "libs/infra/src/postgres/index.ts": 'export * from "./postgres.module";\nexport * from "./data-source";\n',
  "libs/infra/src/postgres/postgres.module.ts": 'import { TypeOrmModule } from "@nestjs/typeorm";\nexport const PostgresModule = TypeOrmModule.forRootAsync({ useFactory: () => ({ type: "postgres", autoLoadEntities: true }) });\n',
  "libs/infra/src/postgres/data-source.ts": 'import { DataSource } from "typeorm";\nexport const AppDataSource = new DataSource({ type: "postgres" });\n',
  "libs/infra/src/config.ts": "export const appConfig = { name: 'platform' };\nexport type Settings = { a: string };\n",
  "apps/gateway/src/main.ts": 'import express from "express";\nimport { RedisModule, appConfig } from "@app/infra";\nimport type { Settings } from "@app/infra/postgres";\nconst app = express();\nnew RedisModule();\napp.listen(3000);\n',
  "apps/users/src/main.ts": 'import express from "express";\nimport { PostgresModule } from "@app/infra";\nimport { Repo } from "./repo";\nconst app = express();\nconsole.log(PostgresModule, Repo);\napp.listen(3001);\n',
  "apps/users/src/repo.ts": 'import { Repository } from "typeorm";\nexport class Repo { r?: Repository<unknown>; }\n',
  "apps/audit/src/main.ts": 'import express from "express";\nimport { createClient } from "redis";\nconst app = express();\ncreateClient();\napp.listen(3002);\n',
};

test("C4-BE-04: through a barrel, a service uses only the modules whose names it imports; type-only imports run nothing", () => {
  const run = analyse(MONOREPO);
  const stores = run.view.relationships.filter((r) => r.target.startsWith("store-")).map((r) => `${r.source}->${r.target} ${r.confidence}`).sort();
  assert.deepEqual(stores, [
    "api-apps-audit->store-redis high",
    "api-apps-gateway->store-redis medium",
    "api-apps-users->store-postgresql medium",
  ]);
  assert.ok(!rel(run, "api-apps-gateway", "store-postgresql"), "the gateway never imports the Postgres module");
  assert.ok(!rel(run, "api-apps-users", "store-redis"), "the user service never imports the Redis module");
  assert.ok(!run.view.elements.some((e) => e.id === "store-sql"), "TypeORM configured with type 'postgres' is PostgreSQL, not a generic SQL store");
});

test("C4-BE-04: a driver used only in shared code is medium, says so, and shows the import that brings it in", () => {
  const run = analyse(MONOREPO);
  const r = rel(run, "api-apps-gateway", "store-redis");
  assert.deepEqual(r.confidenceReasons, [{ code: "shared-library", value: 1 }]);
  const items = run.evidence["rel-api-apps-gateway-store-redis"];
  assert.equal(items[0].kind, "import");
  assert.equal(items[0].source.file, "apps/gateway/src/main.ts");
  assert.equal(items[0].source.line, 2);
  assert.ok(items.slice(1).every((e) => e.source.file.startsWith("libs/infra/src/redis/") && e.source.note === "shared code"));
  const own = rel(run, "api-apps-audit", "store-redis");
  assert.deepEqual(own.confidenceReasons, [{ code: "driver-call", value: 1 }]);
  const users = run.evidence["rel-api-apps-users-store-postgresql"].map((e) => `${e.kind} ${e.source.file}`);
  assert.ok(users.includes("driver apps/users/src/repo.ts"), "the service's own TypeORM import counts for PostgreSQL");
  assert.ok(!users.some((e) => e.includes("data-source.ts")), "a data source exported next to the module but never imported is not used");
});

// ── C4-BE-05: protocols of each pair ──────────────────────────────────────────────────────────────────────────────────

test("C4-BE-05: SSE and JSON of one server do not leak onto the line to another server", () => {
  const run = analyse({
    ...web('  fetch("/stream/events");\n  fetch("/plain/items");'),
    "streams/package.json": json({ name: "streams", dependencies: { express: "^5" } }),
    "streams/src/server.ts": 'import express from "express";\nconst app = express();\napp.use(express.json());\napp.get("/stream/events", (req, res) => { res.setHeader("Content-Type", "text/event-stream"); });\napp.listen(5001);\n',
    ...server("plain", { port: 5002, routes: [["GET", "/plain/items"]] }),
  });
  // A GET with no body: the server's JSON body parser says nothing about it; the stream handler does.
  assert.equal(rel(run, "web-app-web", "api-streams").label, "HTTP, SSE");
  assert.equal(rel(run, "web-app-web", "api-plain").label, "HTTP");
  assert.equal(rel(run, "web-app-web", "api-plain").protocol, "HTTP");
});

test("C4-BE-05: a stream asked for through a wrapper (Accept: text/event-stream) marks only the line of the server it reaches", () => {
  const run = analyse({
    ...web("", { extraFiles: {
      "web/src/http.ts": [
        "export function send(path: string, init?: RequestInit) { return fetch(`/api${path}`, init); }",
        "export function stream(path: string) { return send(path, { headers: { Accept: 'text/event-stream' } }); }",
        "",
      ].join("\n"),
    } }),
    "web/src/App.tsx": 'import { send, stream } from "./http";\nexport default function App() { stream("/live/feed"); send("/shop/items"); return null; }\n',
    ...server("live", { port: 6001, routes: [["GET", "/api/live/feed"]] }),
    ...server("shop", { port: 6002, routes: [["GET", "/api/shop/items"]] }),
  });
  assert.equal(rel(run, "web-app-web", "api-live").label, "HTTP, SSE");
  assert.equal(rel(run, "web-app-web", "api-shop").label, "HTTP");
});

test("C4-BE-05A: a stream route next to a plain route in one file marks only the calls that reach the stream", () => {
  const files = (calls) => ({
    ...web(calls),
    "api/package.json": json({ name: "api", dependencies: { express: "^5" } }),
    "api/src/server.ts": [
      'import express from "express";',
      "const app = express();",
      'app.get("/events", (req, res) => res.json([]));',
      'app.get("/stream", (req, res) => { res.setHeader("Content-Type", "text/event-stream"); res.write("data: 1\\n\\n"); });',
      "app.listen(5001);",
      "",
    ].join("\n"),
  });
  assert.equal(rel(analyse(files('  fetch("/events");')), "web-app-web", "api-api").label, "HTTP / JSON");
  assert.equal(rel(analyse(files('  fetch("/stream");')), "web-app-web", "api-api").label, "HTTP, SSE");
});

test("C4-BE-05A: two calls in one client file: the JSON of one does not mark the line of the other", () => {
  const run = analyse({
    ...web('  fetch("http://localhost:7001/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });\n  fetch("http://localhost:7002/files");'),
    ...server("orders", { port: 7001, routes: [["POST", "/orders"]] }),
    ...server("files", { port: 7002, routes: [["GET", "/files"]] }),
  });
  assert.equal(rel(run, "web-app-web", "api-orders").label, "HTTP / JSON");
  assert.equal(rel(run, "web-app-web", "api-files").label, "HTTP");
});

test("C4-BE-05: an EventSource the browser opens makes its line SSE", () => {
  const run = analyse({ ...web('  new EventSource("/events");\n  fetch("/items");'), ...server("api", { routes: [["GET", "/events"], ["GET", "/items"]] }) });
  assert.equal(rel(run, "web-app-web", "api-api").label, "HTTP, SSE");
});

// ── C4-BE-06: weak candidates and paths with no literal ────────────────────────────────────────────────────────────────

test("C4-BE-06: a path made only of a placeholder is unresolved, even when the server has a single route", () => {
  const run = analyse({ ...web('  fetch("/" + action);'), ...server("api", { routes: [["GET", "/users"]] }) });
  assert.deepEqual(httpLines(run), []);
  const [e] = run.evidence["calls-web-app-web"];
  assert.equal(e.status, "unresolved");
  assert.match(e.detection, /no-literal-segment/);
});

test("C4-BE-06: a placeholder landing on a route literal is a weak candidate, never a unique match", () => {
  const segs = [{ container: "api", routes: [{ method: "GET", path: "/users/me", file: "s", line: 1, order: 0 }] }];
  const call = { file: "w", line: 1, method: "GET", pattern: "/users/{id}", via: "fetch" };
  const [weak] = matchCalls([call], segs, null);
  assert.equal(weak.kind, "weak");
  assert.deepEqual(weak.candidates, ["GET /users/me"]);
  assert.equal(weak.container, undefined);
  const [unique] = matchCalls([call], [{ container: "api", routes: [{ method: "GET", path: "/users/:id", file: "s", line: 1, order: 0 }] }], null);
  assert.equal(unique.kind, "unique");
  const run = analyse({ ...web("  fetch(`/users/${id}`);"), ...server("api", { routes: [["GET", "/users/me"]] }) });
  assert.deepEqual(httpLines(run), [], "a weak candidate alone draws no line");
});

// ── C4-BE-07: ambiguous calls stay visible ────────────────────────────────────────────────────────────────────────────

test("C4-BE-07: a call two back ends could answer draws no line, but is kept with its candidates and reason", () => {
  const run = analyse({ ...web('  fetch("/users");'), ...server("svc-a", { routes: [["GET", "/users"]] }), ...server("svc-b", { routes: [["GET", "/users"]] }) });
  assert.deepEqual(httpLines(run), []);
  assert.deepEqual(unplaced(run, "web-app-web"), { client: "web-app-web", evidenceId: "calls-web-app-web", counts: { ambiguous: 1 } });
  const [e] = run.evidence["calls-web-app-web"];
  assert.equal(e.status, "ambiguous");
  assert.deepEqual(e.candidates, ["GET /users (api-svc-a)", "GET /users (api-svc-b)"]);
  assert.match(e.detection, /several-servers/);
});

// ── C4-BE-09: calls through a shared client package ────────────────────────────────────────────────────────────────────

test("C4-BE-09: the calls of a client package the web app imports are the web app's calls", () => {
  const run = analyse({
    ...web("", { deps: { "@shop/client": "*" } }),
    "web/src/App.tsx": 'import { listUsers } from "@shop/client";\nexport default function App() { listUsers(); return null; }\n',
    "web/tsconfig.json": json({ compilerOptions: { paths: { "@shop/client": ["../packages/client/src/index.ts"] } } }),
    "packages/client/package.json": json({ name: "@shop/client", main: "src/index.ts", exports: "./src/index.ts" }),
    "packages/client/src/index.ts": 'export function listUsers() { return fetch("/api/users"); }\nexport function listOrders() { return fetch("/api/orders"); }\n',
    ...server("api", { routes: [["GET", "/api/users"], ["GET", "/api/orders"]] }),
  });
  assert.deepEqual(httpLines(run), ["web-app-web->api-api"]);
  const files = run.evidence["rel-web-app-web-api-api"].map((e) => e.source.file);
  assert.ok(files.every((f) => f === "packages/client/src/index.ts"));
});

test("C4-BE-09: calls in a library no container's imports reach are not attributed, and the view says so", () => {
  const run = analyse({
    ...web('  fetch("/api/health");'),
    "packages/core/package.json": json({ name: "@shop/core", exports: "./src/index.ts" }),
    "packages/core/src/index.ts": 'export function sync() { return fetch("/api/sync"); }\n',
    ...server("api", { routes: [["GET", "/api/health"], ["GET", "/api/sync"]] }),
  });
  assert.equal(metric(rel(run, "web-app-web", "api-api"), "callSites"), 1);
  assert.ok(run.view.limitations.some((l) => l.startsWith("http-calls-in-unreached-code (1 calls in 1 files")));
});

// ── negative controls ─────────────────────────────────────────────────────────────────────────────────────────────────

test("negative control: dynamic URLs, unknown bases and a server with no routes draw no line", () => {
  const run = analyse({
    ...web("  const url = location.hash;\n  fetch(url);\n  fetch(buildUrl());", { extraFiles: {} }),
    ...server("api", {}),
  });
  assert.deepEqual(httpLines(run), []);
  assert.deepEqual(run.view.relationships, []);
});

test("negative control: a variable that may be assigned again (let) is not read as the call's address", () => {
  const run = analyse({ ...web('  let url = "/users";\n  if (id) url = "/admin/" + id;\n  fetch(url);'), ...server("api", { routes: [["GET", "/users"]] }) });
  assert.deepEqual(httpLines(run), []);
  assert.equal(run.evidence["calls-web-app-web"][0].status, "unresolved");
});

test("negative control: a back end's calls to public APIs are external, never lines to its own routes", () => {
  const run = analyse(server("api", { port: 3000, routes: [["GET", "/repos/:id"]], extra: 'fetch("https://api.github.com/repos/1");' }));
  assert.deepEqual(httpLines(run), []);
  assert.deepEqual(unplaced(run, "api-api").counts, { external: 1 });
});
