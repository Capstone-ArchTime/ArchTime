// Method v2 (2026-12-03, docs/v2-protocol-draft.md): extractor alias resolution, package-first grouping with co-change,
// change filter and the mentor's FACT support check. v1 behaviour must stay unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { methodVersion } from "../src/config/method.ts";
import { aliasConfigFrom, resolveGraphAliases, workspacePackageDirs } from "../src/domain/architecture/aliasResolver.ts";
import { clusterFiles } from "../src/domain/architecture/cluster.ts";
import { clusterHierarchical, inferPackageDirs, packageOf } from "../src/domain/architecture/clusterV2.ts";
import { coChangeEdges, parseNameOnlyLog } from "../src/domain/architecture/coChange.ts";
import { filterChangeSteps } from "../src/domain/architecture/changeFilter.ts";
import { matchComponents } from "../src/domain/architecture/matching.ts";
import { enforceFactSupport, terms } from "../src/domain/mentor/claimSupport.ts";
import { extractDependencies, extractorOptions } from "../src/infrastructure/services/DependencyExtractor.ts";
import { fileDependencies } from "../src/domain/architecture/buildView.ts";

test("v2 method: v1 is the default and each part can be switched alone", () => {
  assert.equal(methodVersion("grouping", {}), "v1");
  assert.equal(methodVersion("grouping", { ARCHTIME_METHOD: "v2" }), "v2");
  assert.equal(methodVersion("mentor", { ARCHTIME_METHOD: "v2", ARCHTIME_MENTOR_CHECK: "v1" }), "v1");
  assert.equal(methodVersion("extractor", { ARCHTIME_EXTRACTOR: " V2 " }), "v2");
  assert.equal(methodVersion("changes", { ARCHTIME_METHOD: "v3" }), "v1");
  assert.deepEqual(extractorOptions("v1"), {});
  assert.deepEqual(extractorOptions("v2"), { moduleSyntax: "all-static", resolveAliases: true });
});

test("v2 extractor: alias config from a file list resolves tsconfig paths and workspace packages", () => {
  const texts = {
    "tsconfig.json": '{ // comment\n "compilerOptions": { "baseUrl": ".", "paths": { "@app/*": ["src/*"] } }, }',
    "packages/ui/package.json": '{ "name": "@acme/ui", "exports": { ".": "./src/index.ts" } }',
    "package.json": '{ "name": "root" }',
  };
  const config = aliasConfigFrom(Object.keys(texts).concat(["node_modules/x/package.json"]), rel => texts[rel] ?? null);
  assert.deepEqual(workspacePackageDirs(config), ["packages/ui"]);
  const files = new Set(["src/a.ts", "src/lib/b.ts", "packages/ui/src/index.ts"]);
  const { edges, resolved } = resolveGraphAliases(files, config, [
    { source: "src/a.ts", target: "@app/lib/b", type: "imports" },
    { source: "src/a.ts", target: "@acme/ui", type: "imports" },
    { source: "src/a.ts", target: "react", type: "imports" },
    { source: "src/a.ts", target: "src/lib/b", type: "imports" },
  ]);
  assert.equal(resolved, 2);
  assert.deepEqual(edges.map(e => e.target), ["src/lib/b.ts", "packages/ui/src/index.ts", "react", "src/lib/b"]);
});

test("v2 extractor: mining a checkout with resolveAliases stores edges to files and the package folders", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "archtime-v2-"));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  write("tsconfig.json", '{ "compilerOptions": { "paths": { "~/*": ["./app/*"] } } }');
  write("packages/core/package.json", '{ "name": "@x/core", "main": "src/index.ts" }');
  write("packages/core/src/index.ts", "export const core = 1;\n");
  write("app/util.ts", "export const u = 1;\n");
  write("app/main.ts", 'import { u } from "~/util";\nimport { core } from "@x/core";\nexport * from "./util";\n');
  try {
    const v1 = extractDependencies(dir);
    const v2 = extractDependencies(dir, extractorOptions("v2"));
    const deps = g => fileDependencies(g).edges.map(e => `${e.source}>${e.target}`).sort();
    assert.deepEqual(deps(v1), []);
    assert.deepEqual(deps(v2), ["app/main.ts>app/util.ts", "app/main.ts>packages/core/src/index.ts"]);
    assert.deepEqual(v2.packageDirs, ["packages/core"]);
    assert.equal(v1.packageDirs, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Ten folders with two files each and no dependency between folders: v1 cannot fold them below ten groups.
const islands = Array.from({ length: 10 }, (_, i) => [`src/f${i}/a.ts`, `src/f${i}/b.ts`]);
const islandGraph = { files: islands.flat(), edges: islands.map(([a, b]) => ({ source: a, target: b })) };

test("v2 grouping: folderHierarchy 0 keeps v1 exactly; > 0 lets unconnected folders fold into the range", () => {
  const v1 = clusterFiles(islandGraph, { minComponents: 2, maxComponents: 4 });
  const same = clusterFiles(islandGraph, { minComponents: 2, maxComponents: 4, folderHierarchy: 0 });
  assert.deepEqual(same, v1);
  assert.equal(v1.groups.length, 10);
  const v2 = clusterFiles(islandGraph, { minComponents: 2, maxComponents: 4, folderHierarchy: 0.25 });
  assert.ok(v2.groups.length <= 4, `got ${v2.groups.length}`);
});

test("v2 grouping: packages are inferred from paths and found by longest prefix", () => {
  const files = ["packages/a/src/x.ts", "packages/b/y.ts", "apps/web/src/z.ts", "src/root.ts", "packages/readme.ts"];
  assert.deepEqual(inferPackageDirs(files), ["apps/web", "packages/a", "packages/b"]);
  assert.equal(packageOf("packages/a/src/x.ts", ["packages", "packages/a"]), "packages/a");
  assert.equal(packageOf("src/root.ts", ["packages/a"]), "");
});

test("v2 grouping: a cross-package import does not merge packages, and the range is respected", () => {
  const pkg = (p, n) => Array.from({ length: n }, (_, i) => `packages/${p}/src/m${i}.ts`);
  const a = pkg("a", 12), b = pkg("b", 12), c = pkg("c", 3);
  const edges = [];
  for (const g of [a, b]) for (let i = 1; i < g.length; i++) edges.push({ source: g[i], target: g[0] });
  for (const f of a) edges.push({ source: f, target: b[0] }); // every file of a imports b's entry point
  const r = clusterHierarchical({ files: [...a, ...b, ...c], edges }, { minComponents: 3, maxComponents: 5 });
  assert.equal(r.packages, 3);
  assert.ok(r.groups.length >= 3 && r.groups.length <= 5, `got ${r.groups.length}`);
  for (const g of r.groups) assert.ok(new Set(g.map(f => f.split("/")[1])).size === 1 || g.some(f => f.includes("/c/")), `mixed group ${g}`);
  const again = clusterHierarchical({ files: [...c, ...b, ...a], edges: [...edges].reverse() }, { minComponents: 3, maxComponents: 5 });
  assert.deepEqual(again.groups, r.groups, "deterministic regardless of input order");
});

test("v2 grouping: co-change edges join files no import connects", () => {
  const files = ["src/x/route.ts", "src/x/view.ts", "src/y/a.ts", "src/y/b.ts", "src/z/c.ts", "src/z/d.ts"];
  const coChange = [{ source: "src/x/route.ts", target: "src/z/c.ts", weight: 1 }, { source: "src/x/view.ts", target: "src/z/d.ts", weight: 1 }];
  const without = clusterHierarchical({ files, edges: [] }, { minComponents: 2, maxComponents: 2, minSize: 2 });
  const withCc = clusterHierarchical({ files, edges: [], coChange }, { minComponents: 2, maxComponents: 2, minSize: 2, coChangeWeight: 4 });
  const together = r => r.groups.some(g => g.includes("src/x/route.ts") && g.includes("src/z/c.ts"));
  assert.equal(withCc.groups.flat().length + withCc.leftovers.length, files.length);
  assert.ok(together(withCc));
  assert.ok(!together(without) || without.groups.length < 2);
});

test("co-change: Jaccard weights, support and commit-size limits", () => {
  const files = new Set(["a.ts", "b.ts", "c.ts"]);
  const commits = parseNameOnlyLog("\u0000\na.ts\nb.ts\n\u0000\na.ts\nb.ts\nREADME.md\n\u0000\na.ts\nc.ts\n\u0000\nb.ts\n");
  assert.equal(commits.length, 4);
  const edges = coChangeEdges(commits, files);
  assert.deepEqual(edges, [{ source: "a.ts", target: "b.ts", weight: 0.5, support: 2 }]);
  assert.deepEqual(coChangeEdges(commits, files, { maxCommitFiles: 1 }), []);
  assert.equal(coChangeEdges(commits, files, { minSupport: 1, minWeight: 0 }).length, 2);
});

test("change filter: small and transient additions/removals become kept; summaries follow", () => {
  const c = (id, n) => ({ id, name: id, memberIds: Array.from({ length: n }, (_, i) => `${id}/f${i}.ts`) });
  const s0 = [c("core", 10)];
  const s1 = [c("core", 10), c("tiny", 2), c("blip", 6)];
  const s2 = [c("core", 10), c("tiny", 2)];
  const m01 = matchComponents(s0, s1), m12 = matchComponents(s1, s2);
  assert.equal(m01.summary.added, 2);
  const [f01, f12] = filterChangeSteps([{ before: s0, after: s1, matching: m01 }, { before: s1, after: s2, matching: m12 }]);
  assert.equal(f01.summary.added, 0);
  assert.equal(f01.changes.find(x => x.after[0] === "tiny").reason, "minor");
  assert.equal(f01.changes.find(x => x.after[0] === "blip").reason, "transient");
  assert.equal(f12.summary.removed, 0);
  const off = filterChangeSteps([{ before: s0, after: s1, matching: m01 }], { minFiles: 0, suppressFlicker: false });
  assert.deepEqual(off[0].changes, m01.changes);
});

test("mentor v2: a cited FACT with no term in common with its commit becomes INFERENCE", () => {
  const evidence = { a1b2c3d: "Move auth guard into src/auth/guard.ts\nsrc/auth/guard.ts\nsrc/routes/login.ts" };
  const lookup = h => evidence[h.slice(0, 7)] ?? null;
  const answer = [
    "[FACT] The auth guard moved to a folder of its own (`a1b2c3d`).",
    "[FACT] Billing was rewritten in Rust (`a1b2c3d`). [INFERENCE] It may be faster.",
    "[FACT] Something about payments (`ffffff1`).",
  ].join("\n");
  const { text, check } = enforceFactSupport(answer, lookup);
  const lines = text.split("\n");
  assert.ok(lines[0].startsWith("[FACT]"));
  assert.ok(lines[1].startsWith("[INFERENCE] Billing"));
  assert.ok(lines[2].startsWith("[FACT]"), "no known evidence: left as it is");
  assert.deepEqual(check, { unanchored: 1, checked: 2 });
  assert.ok(terms("ProjectChatUseCase in src/application").has("chat"));
  assert.ok(!terms("the commit a1b2c3d changed files").has("a1b2c3d"));
});

test("LLM config: LLM_TEMPERATURE and LLM_MAX_TOKENS are applied when valid and ignored otherwise", async () => {
  const { envClientConfig } = await import("../src/infrastructure/llm/runtime.ts");
  const local = envClientConfig({ LLM_PROVIDER: "openai-compatible", LLM_BASE_URL: "http://localhost:11434/v1", LLM_MODEL: "qwen", LLM_TEMPERATURE: "0.2", LLM_MAX_TOKENS: "4000" });
  assert.equal(local.temperature, 0.2);
  assert.equal(local.maxTokens, 4000);
  const defaults = envClientConfig({ LLM_PROVIDER: "openai-compatible", LLM_BASE_URL: "http://localhost:11434/v1", LLM_MODEL: "qwen", LLM_TEMPERATURE: "hot" });
  assert.equal(defaults.temperature, 0);
  assert.equal(defaults.maxTokens, undefined);
  const gemini = envClientConfig({ LLM_PROVIDER: "gemini", GEMINI_API_KEY: "test-key" });
  assert.equal(gemini.temperature, undefined);
});
