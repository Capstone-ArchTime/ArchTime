// The C4 container analysis service on a real MongoDB and a real (temporary) git repository: it reads the snapshot's
// commit from git objects, stores one finished result per snapshot and analysis version, serves it again without the
// clone, and writes nothing but its own collection.
import "./setup-env.mjs";
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { BSON } from "mongodb";
import { ContainerAnalysisService, browsableRepoUrl, fitEvidence } from "../src/infrastructure/c4/ContainerAnalysisService.ts";
import { ArchitectureContainerAnalysisModel } from "../src/infrastructure/database/models/ArchitectureContainerAnalysisModel.ts";
import { SnapshotModel } from "../src/infrastructure/database/models/SnapshotModel.ts";
import { ProjectModel } from "../src/infrastructure/database/models/ProjectModel.ts";
import { ArchitectureMappingModel } from "../src/infrastructure/database/models/ArchitectureMappingModel.ts";
import { MiningJobModel, JobKind, JobStatus } from "../src/infrastructure/database/models/MiningJobModel.ts";
import { C4_ANALYSIS_VERSION } from "../src/domain/c4/assemble.ts";

const SECRET = "SUPERSECRET-c4-test-value";
const FILES = {
  "package.json": JSON.stringify({ name: "shop", private: true, workspaces: ["web", "api"] }),
  "web/package.json": JSON.stringify({ name: "web", dependencies: { react: "^19", "react-dom": "^19" }, devDependencies: { vite: "^6" } }),
  "web/index.html": '<script type="module" src="/src/main.tsx"></script>\n',
  "web/src/main.tsx": 'import { createRoot } from "react-dom/client";\nimport { load } from "./api";\ncreateRoot(document.body).render(null);\nload();\n',
  "web/src/api.ts": 'export const load = () => fetch(`${import.meta.env.VITE_API}/api/items`).then((r) => r.json());\n',
  "api/package.json": JSON.stringify({ name: "api", dependencies: { express: "^5", mongoose: "^8" } }),
  "api/src/server.ts": 'import express from "express";\nimport mongoose from "mongoose";\nconst app = express();\napp.get("/api/items", (q, s) => s.json([]));\nmongoose.connect(process.env.DB!);\napp.listen(3000);\n',
  // Never listed, never read, never stored.
  ".env": `DB=mongodb://admin:${SECRET}@db/shop\n`,
  "api/token.json": JSON.stringify({ token: SECRET }),
};

const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@test.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@test.invalid" } }).trim();
let repoDir;
let commit;

const uri = process.env.MONGODB_TEST_URI ?? "mongodb://127.0.0.1:27017";
const dbName = `archtime_test_c4_${randomUUID().slice(0, 8)}`;
let connected = false;
let unavailable = "MongoDB is not reachable";
before(async () => {
  repoDir = fs.mkdtempSync(path.join(os.tmpdir(), "archtime-c4-"));
  git(repoDir, "init", "-q");
  for (const [file, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(repoDir, file)), { recursive: true });
    fs.writeFileSync(path.join(repoDir, file), text);
  }
  git(repoDir, "add", "-A");
  git(repoDir, "commit", "-q", "-m", "shop");
  commit = git(repoDir, "rev-parse", "HEAD");
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 1500 });
    await ArchitectureContainerAnalysisModel.syncIndexes();
    connected = true;
  } catch (error) {
    unavailable = `MongoDB is not usable: ${error.message}`;
  }
});
after(async () => {
  if (connected) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  if (repoDir) fs.rmSync(repoDir, { recursive: true, force: true });
});

async function project(fields = {}) {
  const p = await ProjectModel.create({ name: "Shop", repoUrl: "https://someone:hidden@github.com/acme/shop.git", visibility: "private", userId: "owner", ...fields });
  return String(p._id);
}
async function snapshot(projectId, fields = {}) {
  const s = await SnapshotModel.create({ projectId, hash: commit.slice(0, 7), fullHash: commit, title: "shop", author: "t", date: new Date("2026-12-01"), graphHash: "g1", timelineIndex: 0, ...fields });
  return String(s._id);
}
const service = (dir = repoDir, options = {}) => new ContainerAnalysisService({ cloneDir: () => dir, reanalyzeIntervalMs: 60_000, ...options });

test("a repository web address for links keeps no credentials and no .git", () => {
  assert.equal(browsableRepoUrl("https://someone:hidden@github.com/acme/shop.git"), "https://github.com/acme/shop");
  assert.equal(browsableRepoUrl("file:///d/repos/shop"), undefined);
  assert.equal(browsableRepoUrl("git@github.com:acme/shop.git"), undefined);
});

test("the first request analyses the snapshot's commit and stores one finished result", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const snapshotId = await snapshot(projectId);
  const result = await service().containers(projectId, snapshotId);
  assert.equal(result.status, "ready", JSON.stringify(result));
  const kinds = result.data.elements.map((e) => e.id).sort();
  assert.deepEqual(kinds, ["api-api", "store-mongodb", "web-app-web"]);
  assert.equal(result.data.provenance.repository.url, "https://github.com/acme/shop");
  assert.equal(result.data.provenance.repository.commit, commit);
  assert.equal(result.data.system.name, "Shop");

  const docs = await ArchitectureContainerAnalysisModel.find({ projectId }).lean();
  assert.equal(docs.length, 1);
  assert.equal(docs[0].analysisVersion, C4_ANALYSIS_VERSION);
  assert.equal(docs[0].fullHash, commit);
  assert.equal(docs[0].graphHash, "g1");
  const stored = JSON.stringify(docs[0]);
  assert.equal(stored.includes(SECRET), false, "nothing of .env or token.json is stored");
  assert.equal(stored.includes("hidden"), false, "the clone address's credentials are not stored");

  const http = result.data.relationships.find((r) => r.source === "web-app-web" && r.target === "api-api");
  const evidence = await service().evidence(projectId, http.id, snapshotId);
  assert.equal(evidence.status, "ready");
  assert.equal(evidence.data.length, 1);
  assert.equal(evidence.data[0].status, "unique");
  assert.equal(evidence.data[0].source.file, "web/src/api.ts");
  assert.equal(evidence.data[0].target.file, "api/src/server.ts");
  assert.equal((await service().evidence(projectId, "rel-nope", snapshotId)).reason, "relationship-not-found");
});

test("C4-BE-08: evidence lists are shortened by their BSON size, longest first, and the record says how many were found", () => {
  const item = (i) => ({ id: `rel-a:${i}`, kind: "http-call", source: { file: `web/src/f${i}.ts`, line: i, code: "x".repeat(150) }, status: "unique", detection: "d", snapshot: "s", analysisVersion: "v" });
  const long = Array.from({ length: 3000 }, (_, i) => item(i + 1));
  const short = [item(1), item(2)];
  const budget = 120_000;
  const { evidence, truncated } = fitEvidence([["rel-a", long], ["rel-b", short]], budget);
  assert.ok(BSON.calculateObjectSize({ e: evidence }) <= budget);
  assert.deepEqual(truncated, [["rel-a", 3000]]);
  assert.equal(evidence[1][1].length, 2, "a short list is kept whole");
  assert.ok(evidence[0][1].length < 3000 && evidence[0][1][0].id === "rel-a:1", "the first items are kept, in order");
  assert.deepEqual(fitEvidence([["rel-b", short]], budget).truncated, []);
  assert.throws(() => fitEvidence([["rel-a", long]], 100), /analysis-too-large/);
});

test("C4-BE-08: evidence is served by pages; an analysis of the previous version is not served again", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const snapshotId = await snapshot(projectId);
  // A result stored by the previous rules for this very snapshot: never answered, the snapshot is analysed again.
  await ArchitectureContainerAnalysisModel.create({ projectId, snapshotId, analysisVersion: "c4-static-v1", fullHash: commit, graphHash: "g1", status: "ready", view: { elements: [{ id: "stale" }], relationships: [], limitations: [] }, computedAt: new Date() });
  const result = await service().containers(projectId, snapshotId);
  assert.equal(result.status, "ready");
  assert.ok(!result.data.elements.some((e) => e.id === "stale"));
  const http = result.data.relationships.find((r) => r.type === "http-request");
  const all = await service().evidence(projectId, http.id, snapshotId);
  // No limit named: a default page (200), never the whole list.
  assert.equal(all.page.limit, 200);
  assert.deepEqual({ ...all.page, topTargets: undefined }, { offset: 0, limit: 200, stored: 1, total: 1, matched: 1, counts: { unique: 1 }, topTargets: undefined });
  assert.equal(all.page.topTargets.length, 1);
  const none = await service().evidence(projectId, http.id, snapshotId, { offset: 1, limit: 10 });
  assert.deepEqual(none.data, []);
  assert.equal(none.page.matched, 1);
  const filtered = await service().evidence(projectId, http.id, snapshotId, { status: ["conflict"] });
  assert.deepEqual([filtered.data.length, filtered.page.matched, filtered.page.counts], [0, 0, { unique: 1 }]);
});

test("a stored result is served without the clone, until the snapshot's graph or commit changes", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const snapshotId = await snapshot(projectId);
  const first = await service().containers(projectId, snapshotId);
  const gone = service(path.join(repoDir, "does-not-exist"));
  const again = await gone.containers(projectId, snapshotId);
  assert.equal(again.status, "ready");
  assert.equal(again.data.analysis.computedAt, first.data.analysis.computedAt, "the stored result, not a new run");

  await SnapshotModel.updateOne({ _id: snapshotId }, { graphHash: "g2" });
  assert.deepEqual(await gone.containers(projectId, snapshotId), { status: "unavailable", reason: "source-not-available" });
  assert.equal((await gone.evidence(projectId, "rel-web-app-web-api-api", snapshotId)).reason, "not-analyzed");
});

test("a snapshot whose commit is not in the clone is unavailable, and nothing is stored", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const snapshotId = await snapshot(projectId, { hash: "1234567", fullHash: "1234567".padEnd(40, "0") });
  assert.deepEqual(await service().containers(projectId, snapshotId), { status: "unavailable", reason: "commit-not-in-clone" });
  assert.equal(await ArchitectureContainerAnalysisModel.countDocuments({ projectId }), 0);
});

test("without a snapshot there is nothing to analyse; another project's snapshot is not found", async (t) => {
  if (!connected) return t.skip(unavailable);
  const empty = await project();
  assert.deepEqual(await service().containers(empty), { status: "empty", reason: "no-snapshot" });
  const other = await project({ name: "Other" });
  const foreign = await snapshot(other);
  assert.deepEqual(await service().containers(empty, foreign), { status: "unavailable", reason: "snapshot-not-found" });
  assert.equal((await service().evidence(empty, "rel-web-app-web-api-api", foreign)).reason, "snapshot-not-found");
});

test("requests for one snapshot share one run; a long run is reported as analyzing", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const snapshotId = await snapshot(projectId);
  const s = service();
  const [a, b] = await Promise.all([s.containers(projectId, snapshotId), s.containers(projectId, snapshotId)]);
  assert.equal(a.status, "ready");
  assert.equal(a.data.analysis.computedAt, b.data.analysis.computedAt);
  assert.equal(await ArchitectureContainerAnalysisModel.countDocuments({ projectId }), 1);

  const other = await snapshot(projectId, { graphHash: "g-other" });
  const impatient = service(repoDir, { waitMs: 0 });
  assert.deepEqual(await impatient.containers(projectId, other), { status: "analyzing" });
  // The run goes on and finishes; the next request finds it.
  for (let i = 0; i < 100 && !(await ArchitectureContainerAnalysisModel.exists({ projectId, snapshotId: other })); i++) await new Promise((r) => setTimeout(r, 50));
  assert.equal((await service(path.join(repoDir, "none")).containers(projectId, other)).status, "ready");
});

test("analysing again waits for mining to finish and is not repeated within the interval", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const snapshotId = await snapshot(projectId);
  const job = await MiningJobModel.create({ projectId, requestedBy: "owner", status: JobStatus.RUNNING, kind: JobKind.MINE });
  const s = service();
  assert.deepEqual(await s.analyze(projectId, snapshotId), { status: "unavailable", reason: "mining-in-progress" });
  await MiningJobModel.updateOne({ _id: job._id }, { status: JobStatus.COMPLETED });
  const first = await s.analyze(projectId, snapshotId);
  assert.equal(first.status, "ready");
  assert.deepEqual(await s.analyze(projectId, snapshotId), { status: "unavailable", reason: "reanalyze-too-soon" });
});

test("the analysis writes nothing but its own collection: snapshots and mappings are untouched", async (t) => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const snapshotId = await snapshot(projectId);
  const before = await SnapshotModel.findById(snapshotId).lean();
  const mappings = await ArchitectureMappingModel.countDocuments({});
  await service().containers(projectId, snapshotId);
  const s = new ContainerAnalysisService({ cloneDir: () => repoDir, reanalyzeIntervalMs: 0 });
  await s.analyze(projectId, snapshotId);
  assert.deepEqual(await SnapshotModel.findById(snapshotId).lean(), before);
  assert.equal(await ArchitectureMappingModel.countDocuments({}), mappings);
  assert.equal(await ArchitectureContainerAnalysisModel.countDocuments({ projectId }), 1, "analysing again replaces the result");
});

test("C3 projects the saved grouping onto the chosen container, reads evidence and files from cache, and leaves history alone", async t => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const [main, api, server] = ["web/src/main.tsx", "web/src/api.ts", "api/src/server.ts"];
  const graph = { nodes: [main, api, server].map(id => ({ id })), edges: [{ source: main, target: "web/src/api", type: "imports" }] };
  const snapshotId = await snapshot(projectId, graph);
  const scope = { projectId, snapshotId };
  const before = await SnapshotModel.findById(snapshotId).lean();
  const s = service();
  const web = "web-app-web";
  const first = await s.components(projectId, web, snapshotId);
  assert.equal(first.status, "ready", JSON.stringify(first));
  assert.equal(first.data.mapping.source, "proposed");
  assert.equal(first.data.mapping.generator, "container-louvain");
  assert.equal(first.data.mapping.signals.files, 2);
  // The frozen research mode groups with the frozen algorithm; the proposal kept from the other mode is not reused.
  const method = process.env.ARCHTIME_METHOD;
  process.env.ARCHTIME_METHOD = "v1";
  try { assert.equal((await s.components(projectId, web, snapshotId)).data.mapping.algorithmVersion, "adaptive-v2"); }
  finally { if (method === undefined) delete process.env.ARCHTIME_METHOD; else process.env.ARCHTIME_METHOD = method; }
  assert.equal(first.data.mapping.algorithmVersion, "adaptive-v3");
  const apiResult = await s.components(projectId, "api-api", snapshotId);
  assert.equal(apiResult.data.mapping.signals.files, 1);
  assert.equal(apiResult.data.components.length, 0);
  assert.equal(first.data.mapping.stale, false);
  assert.equal(await ArchitectureMappingModel.countDocuments(scope), 0);
  const { ALGORITHM_VERSION, graphHash } = await import("../src/domain/architecture/buildView.ts");
  const group = (id, memberIds) => ({ id, name: id, label: "UNKNOWN", role: "service", memberIds });
  await ArchitectureMappingModel.create({ ...scope, generator: "manual", algorithmVersion: ALGORITHM_VERSION, graphHash: graphHash(graph),
    components: [group("Main", [main, server]), group("Client", [api])] });
  const cached = service(repoDir + "-missing");
  const result = await cached.components(projectId, web, snapshotId);
  assert.equal(result.status, "ready");
  const v = result.data;
  assert.equal(v.mapping.source, "saved");
  assert.equal(v.mapping.stale, false);
  assert.equal(v.coverage.assigned, 2);
  assert.deepEqual(v.components[0].members.map(m => m.path), [main]);
  assert.deepEqual(v.components[0].elsewhere, [{ owner: "api-api", files: 1 }]);
  const rel = v.relationships.find(r => r.source === "Main" && r.target === "Client");
  assert.equal(rel.evidenceCount, 1);
  const ev = await cached.evidence(projectId, rel.id, snapshotId);
  assert.equal(ev.data[0].source.file, main);
  assert.equal(ev.data[0].target.file, api);
  assert.equal(ev.data[0].source.line, 2);
  assert.ok(v.relationships.some(r => r.source === "Client" && r.target === "api-api"));
  // HTTP interfaces, read from the stored routes and evidence: the web client calls the route the server's file declares.
  assert.deepEqual(v.components.find(c => c.id === "Client").interface.requires.map(r => [r.method, r.path, r.target, r.calls, r.file]), [["GET", "/api/items", "api-api", 1, api]]);
  const served = (await cached.components(projectId, "api-api", snapshotId)).data.components.find(c => c.id === "Main").interface;
  assert.deepEqual(served.provides.map(r => [r.method, r.path, r.file, r.line, r.calls]), [["GET", "/api/items", server, 4, 1]]);
  assert.deepEqual(v.components.find(c => c.id === "Main").interface, { provides: [], requires: [], providesTotal: 0, requiresTotal: 0, complete: true, targets: [] });
  const files = await cached.componentFiles(projectId, web, "Main", snapshotId);
  assert.deepEqual(files.data.edges, [{ from: main, to: api, line: 2, typeOnly: false }]);
  assert.equal((await cached.componentFiles(projectId, "api-api", "Client", snapshotId)).reason, "component-not-found");
  assert.equal((await cached.components(await project(), web, snapshotId)).reason, "snapshot-not-found");
  assert.equal((await cached.components(projectId, "store-mongodb", snapshotId)).reason, "container-not-found");
  await ArchitectureMappingModel.updateOne(scope, { $set: { graphHash: "old", components: [group("Main", [main])] } });
  const stale = (await cached.components(projectId, web, snapshotId)).data;
  assert.equal(stale.mapping.stale, true);
  assert.deepEqual(stale.coverage.unassignedFiles, [api]);
  assert.equal(stale.relationships.length, 0);
  assert.equal((await cached.evidence(projectId, rel.id, snapshotId)).reason, "relationship-not-found");
  // Only the grouping algorithm is newer: old until a manager confirms the components, by the rule of the Architecture Map.
  await ArchitectureMappingModel.updateOne(scope, { $set: { generator: "cluster+llm", algorithmVersion: "cluster-louvain-1", graphHash: graphHash(graph) } });
  const state = async () => { const { stale, staleReasons, confirmed } = (await cached.components(projectId, web, snapshotId)).data.mapping; return [stale, staleReasons, confirmed?.by]; };
  assert.deepEqual(await state(), [true, ["algorithm-changed"], undefined]);
  const { ArchitectureVersionModel } = await import("../src/infrastructure/database/models/ArchitectureReviewModels.ts");
  await ArchitectureVersionModel.create({ ...scope, confirmedBy: "pm", confirmedAt: new Date() });
  assert.deepEqual(await state(), [false, undefined, "pm"]);
  assert.deepEqual(await SnapshotModel.findById(snapshotId).lean(), before);
  assert.equal(await ArchitectureContainerAnalysisModel.countDocuments(scope), 1);
});

test("C3 reports a missing dependency graph and does not create a grouping", async t => {
  if (!connected) return t.skip(unavailable);
  const projectId = await project();
  const snapshotId = await snapshot(projectId);
  const result = await service().components(projectId, "web-app-web", snapshotId);
  assert.equal(result.reason, "no-dependency-graph");
  assert.equal(await ArchitectureMappingModel.countDocuments({ projectId, snapshotId }), 0);
});

// C3-02 (Codex review of PR #128): the record keeps call statistics counted over all the evidence; the component
// interface reads them, so shortening the stored evidence to fit the record does not lower the counts.
test("C3-02: call statistics are taken before the evidence is shortened; interfaces keep the full counts", async t => {
  if (!connected) return t.skip(unavailable);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "archtime-c4-many-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const calls = Array.from({ length: 30 }, (_, i) => `export const load${i} = () => fetch(\`\${import.meta.env.VITE_API}/api/items\`);`).join("\n") + "\n";
  for (const [file, text] of Object.entries({ ...FILES, "web/src/api.ts": calls, ".env": "", "api/token.json": "{}" })) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  git(dir, "init", "-q");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "many calls");
  const head = git(dir, "rev-parse", "HEAD");
  const projectId = await project();
  const files = ["web/src/main.tsx", "web/src/api.ts", "api/src/server.ts"];
  const snapshotId = await snapshot(projectId, { hash: head.slice(0, 7), fullHash: head, nodes: files.map(id => ({ id })), edges: [] });
  // A first run at full size gives the record's size without its evidence, and the evidence's size at 20 and 30 items.
  const full = await service(dir).containers(projectId, snapshotId);
  assert.equal(full.status, "ready");
  const doc = await ArchitectureContainerAnalysisModel.findOne({ projectId, snapshotId, analysisVersion: C4_ANALYSIS_VERSION }).lean();
  const http = doc.view.relationships.find(r => r.type === "http-request");
  const items = doc.evidence.find(([id]) => id === http.id)[1];
  assert.equal(items.length, 30);
  assert.deepEqual(doc.calls, [[http.id, [["web/src/api.ts", 1, 0, "GET", "/api/items", "api/src/server.ts", 4, 30]]]]);
  const rest = BSON.calculateObjectSize({ view: doc.view, owners: doc.owners, shared: doc.shared, files: doc.files, routes: doc.routes, calls: doc.calls, stats: doc.stats }) + 4096;
  const others = doc.evidence.filter(([id]) => id !== http.id);
  const size = n => BSON.calculateObjectSize({ e: [...others, [http.id, items.slice(0, n)]] });
  // The same snapshot analysed again with a record that holds only 20 items of this list.
  const small = service(dir, { maxRecordBytes: rest + Math.floor((size(20) + size(30)) / 2) });
  const again = await small.analyze(projectId, snapshotId);
  assert.equal(again.status, "ready");
  const cut = await ArchitectureContainerAnalysisModel.findOne({ projectId, snapshotId, analysisVersion: C4_ANALYSIS_VERSION }).lean();
  assert.deepEqual(cut.evidenceTruncated, [[http.id, 30]]);
  assert.equal(cut.evidence.find(([id]) => id === http.id)[1].length, 20);
  assert.deepEqual(cut.calls, doc.calls, "counted before the evidence was cut");
  const { ALGORITHM_VERSION, graphHash } = await import("../src/domain/architecture/buildView.ts");
  await ArchitectureMappingModel.create({ projectId, snapshotId, generator: "manual", algorithmVersion: ALGORITHM_VERSION, graphHash: graphHash({ nodes: files.map(id => ({ id })), edges: [] }),
    components: [{ id: "Server", name: "Server", label: "UNKNOWN", role: "service", memberIds: ["api/src/server.ts"] }, { id: "Client", name: "Client", label: "UNKNOWN", role: "service", memberIds: ["web/src/api.ts"] }] });
  const served = (await small.components(projectId, "api-api", snapshotId)).data.components.find(c => c.id === "Server").interface;
  assert.deepEqual([served.provides[0].calls, served.complete], [30, true]);
  const client = (await small.components(projectId, "web-app-web", snapshotId)).data.components.find(c => c.id === "Client").interface;
  assert.deepEqual(client.requires.map(r => [r.path, r.calls]), [["/api/items", 30]]);
  // A record without statistics (written before they were kept) gives counts from what is stored, said to be incomplete.
  await ArchitectureContainerAnalysisModel.updateOne({ _id: cut._id }, { $set: { calls: null } });
  const older = (await service(dir).components(projectId, "api-api", snapshotId)).data.components.find(c => c.id === "Server").interface;
  assert.deepEqual([older.provides[0].calls, older.complete], [20, false]);
});
