import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { extractDependencies } from "../src/infrastructure/services/DependencyExtractor.ts";
import { inWorkspace, packageImportResolver, pnpmPackages } from "../src/infrastructure/services/packageImports.ts";
import { fileDependencies } from "../src/domain/architecture/buildView.ts";
import { extractorLabel } from "../src/config/method.ts";
import { sameExtraction } from "../src/domain/mining/baseline.ts";

const json = (o) => JSON.stringify(o);
const resolver = (files, manifests, configs = {}) => {
  const texts = (o) => new Map(Object.entries(o).map(([k, v]) => [k, typeof v === "string" ? v : json(v)]));
  return packageImportResolver(new Set(files), texts(manifests), texts(configs));
};
const ROOT = { "package.json": { name: "root", workspaces: ["packages/*"] } };

test("a workspace package is linked by name: exports first, then source, types, module and main, then src/index", () => {
  const files = ["packages/a/src/index.ts", "packages/a/src/view.tsx", "packages/b/lib/start.js", "packages/c/index.ts", "packages/d/src/index.ts", "packages/d/src/index.react-server.ts"];
  const resolve = resolver(files, {
    ...ROOT,
    "packages/a/package.json": { name: "@acme/a", exports: { ".": { types: "./dist/index.d.ts", import: "./dist/index.mjs" }, "./view": "./src/view.tsx", "./deep/*": "./dist/*.js" } },
    "packages/b/package.json": { name: "b", main: "./lib/start.js" },
    "packages/c/package.json": { name: "c" },
    "packages/d/package.json": { name: "d", exports: { ".": { "react-server": "./dist/index.react-server.js", default: "./dist/index.js" } } },
  });
  const from = "packages/c/index.ts";
  assert.equal(resolve(from, "@acme/a"), "packages/a/src/index.ts", "build output leads to the source it is built from");
  assert.equal(resolve(from, "@acme/a/view"), "packages/a/src/view.tsx");
  assert.equal(resolve(from, "@acme/a/deep/view"), "packages/a/src/view.tsx", "a pattern of exports");
  assert.equal(resolve(from, "b"), "packages/b/lib/start.js");
  assert.equal(resolve(from, "c"), "packages/c/index.ts");
  assert.equal(resolve(from, "d"), "packages/d/src/index.ts", "the special server build is not what an ordinary import gets");
  assert.equal(resolve(from, "@acme/a/missing"), null, "a file that does not exist is never guessed");
  for (const outside of ["react", "@acme/other", "node:fs", "./a", "/abs"]) assert.equal(resolve(from, outside), null, outside);
});

test("only workspace packages take an import: an example called express does not stand for the library", () => {
  const files = ["examples/express/index.js", "packages/a/index.ts", "packages/old/index.ts", "tools/x/index.ts", "tools/y/index.ts"];
  const manifests = {
    "package.json": { workspaces: { packages: ["packages/**", "!packages/old", "tools/*"] } },
    "examples/express/package.json": { name: "express" }, "packages/a/package.json": { name: "a" }, "packages/old/package.json": { name: "old" },
    "tools/x/package.json": { name: "twin" }, "tools/y/package.json": { name: "twin" },
  };
  const resolve = resolver(files, manifests);
  assert.equal(resolve("packages/a/index.ts", "express"), null);
  assert.equal(resolve("tools/x/index.ts", "a"), "packages/a/index.ts");
  assert.equal(resolve("tools/x/index.ts", "old"), null, "excluded by the workspaces");
  assert.equal(resolve("packages/a/index.ts", "twin"), null, "two packages of one name name neither");
  assert.equal(resolver(files, { "packages/a/package.json": { name: "a" } })("tools/x/index.ts", "a"), null, "no workspaces declared");
});

test("pnpm-workspace.yaml and lerna.json declare workspaces too; unreadable manifests are passed over", () => {
  assert.deepEqual(pnpmPackages("# x\npackages:\n  - 'packages/*' # all\n\n  - \"!**/test/**\"\n  - apps/web\ncatalog:\n  - no\n"), ["packages/*", "!**/test/**", "apps/web"]);
  assert.deepEqual(pnpmPackages("packages: ['a', \"b/*\"]\n"), ["a", "b/*"]);
  assert.deepEqual(pnpmPackages("catalog:\n  react: 19\n"), []);
  assert.deepEqual([["packages/*", "packages/a"], ["packages/*", "packages/a/b"], ["packages/**", "packages/a/b"], ["./apps/web/", "apps/web"], ["a.b", "axb"], ["**/x", "x"]].map(([g, d]) => inWorkspace([g], d)), [true, false, true, true, false, true]);
  const files = ["packages/a/src/index.ts", "web/app.ts"], a = { "packages/a/package.json": { name: "a" } };
  for (const root of [{ "pnpm-workspace.yaml": "packages:\n  - packages/*\n" }, { "lerna.json": { packages: ["packages/*"] } }]) {
    assert.equal(resolver(files, { ...root, ...a, "web/package.json": "{ not json", "x/package.json": "[]" })("web/app.ts", "a"), "packages/a/src/index.ts");
  }
});

test("no manifest or config can stop the server: hostile globs, lists and nesting are read in a moment", () => {
  const files = ["packages/a/src/index.ts", "web/app.ts"], name = "a".repeat(60), spaces = " ".repeat(100_000);
  const started = performance.now();
  assert.equal(inWorkspace([`${"*a".repeat(7)}b`], name), false);
  assert.equal(inWorkspace([`${"**/".repeat(10)}z`], "a/".repeat(24)), false);
  const steps = { left: 1e8 }, long = `*${"x*".repeat(5000)}`;
  inWorkspace([long], "q", steps);
  assert.ok(1e8 - steps.left > 20 * long.length, "every part of a glob counts for what it costs, also when the folder name is short");
  assert.deepEqual(pnpmPackages(`packages:\n  - a${spaces}b\n  - ${spaces}c\u2028d\n  - e # f\n`), [`a${spaces}b`, "c\u2028d", "e"]);
  assert.deepEqual(pnpmPackages(`packages: ${"[".repeat(50_000)}`), []);
  const resolve = resolver(files, { "package.json": { workspaces: ["packages/*", ...Array(2000).fill("*a*a*a*a*a*a*a*b")] }, "packages/a/package.json": { name: "a" }, [`${name}/package.json`]: { name: "b" } },
    { "fixtures/tsconfig.json": `{"files":${"[".repeat(5000)}${"]".repeat(5000)}}`, "web/tsconfig.json": { compilerOptions: { paths: { "~/*": ["./*"] } } } });
  assert.equal(resolve("web/app.ts", "a"), "packages/a/src/index.ts");
  // Forty nested folders, each with configs that do not have the name and one that is not known, so the search goes on upwards.
  const configs = { "tsconfig.names.json": { compilerOptions: { paths: Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`${"b".repeat(i)}*!`, ["x*"]])) } } };
  let dir = "";
  for (let depth = 1; depth <= 40; depth++) {
    dir += "d/";
    configs[`${dir}tsconfig.json`] = { files: [], references: Array.from({ length: 19 }, (_, i) => ({ path: `./tsconfig.p${i}.json` })) };
    configs[`${dir}tsconfig.p0.json`] = { extends: "@none/tsconfig" };
    for (let i = 1; i < 19; i++) configs[`${dir}tsconfig.p${i}.json`] = { extends: `${"../".repeat(depth)}tsconfig.names.json`, compilerOptions: { baseUrl: `${i}` } };
  }
  const nested = resolver([`${dir}app.ts`], {}, configs);
  for (let i = 0; i < 30; i++) assert.equal(nested(`${dir}app.ts`, `${"b".repeat(400)}${i}`), null);
  assert.ok(performance.now() - started < 1000, `${Math.round(performance.now() - started)} ms`);
});

test("tsconfig aliases: a star in the middle of a target, the longest prefix, the nearest config, extends and baseUrl", () => {
  const files = ["packages/shared/src/index.ts", "packages/shared/index.js", "app/special/x.ts", "app/src/special/x.ts", "app/src/y.ts", "lib/z.ts", "deep/own/y.ts"];
  const resolve = resolver(files, {}, {
    "tsconfig.json": '{ // comments are allowed\n "compilerOptions": { "baseUrl": ".", "paths": { "@acme/*": ["./packages/*/src"], "~/*": ["app/src/*"], "~/special/*": ["app/special/*"], "exact": ["lib/z"], } } }',
    "deep/tsconfig.json": { extends: "../tsconfig.json" },
  });
  assert.equal(resolve("app/src/y.ts", "@acme/shared"), "packages/shared/src/index.ts");
  assert.equal(resolve("app/src/y.ts", "~/special/x"), "app/special/x.ts");
  assert.equal(resolve("app/src/y.ts", "~/y"), "app/src/y.ts");
  assert.equal(resolve("app/src/y.ts", "exact"), "lib/z.ts");
  assert.equal(resolve("app/src/y.ts", "lib/z"), "lib/z.ts", "baseUrl");
  assert.equal(resolve("deep/own/y.ts", "~/y"), "app/src/y.ts", "extended aliases");
});

/** The file TypeScript itself resolves an import to, with the nearest tsconfig.json above the importing file; null for none. */
const typescript = (files, configs, from, spec) => {
  const texts = new Map([...files.map((f) => [`/r/${f}`, ""]), ...Object.entries(configs).map(([f, c]) => [`/r/${f}`, json(c)])]);
  const host = { fileExists: (f) => texts.has(f), readFile: (f) => texts.get(f), useCaseSensitiveFileNames: true, getCurrentDirectory: () => "/r", readDirectory: () => [] };
  let dir = path.posix.dirname(`/r/${from}`);
  while (dir !== "/r" && !texts.has(`${dir}/tsconfig.json`)) dir = path.posix.dirname(dir);
  const { options } = ts.parseJsonConfigFileContent(ts.readConfigFile(`${dir}/tsconfig.json`, host.readFile).config, host, dir, {}, `${dir}/tsconfig.json`);
  return ts.resolveModuleName(spec, `/r/${from}`, { ...options, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler }, host).resolvedModule?.resolvedFileName.slice(3) ?? null;
};

test("a config's own aliases come before those it extends and those of the configs beside it, as in TypeScript", () => {
  const at = { "@/*": ["./src/*"] }, options = (compilerOptions, more = {}) => ({ ...more, compilerOptions });
  const web = ["src/utils.ts", "web/src/utils.ts", "web/src/app.ts"], own = ["src/app.ts", "src/utils.ts", "e2e/utils.ts", "old/utils.ts"];
  const base = "../tsconfig.json";
  for (const [name, files, configs, from, spec, expected] of [
    ["own paths replace the extended ones", web, { "tsconfig.json": options({ paths: at }), "web/tsconfig.json": options({ paths: at }, { extends: base }) }, "web/src/app.ts", "@/utils", "web/src/utils.ts"],
    ["as a whole", web, { "tsconfig.json": options({ paths: at }), "web/tsconfig.json": options({ paths: { "~/*": ["./src/*"] } }, { extends: base }) }, "web/src/app.ts", "@/utils", null],
    ["another config of the folder does not come first", own, { "tsconfig.e2e.json": options({ paths: { "@/*": ["./e2e/*"] } }), "tsconfig.json": options({ paths: at }) }, "src/app.ts", "@/utils", "src/utils.ts"],
    ["extended paths start from the final baseUrl", web, { "tsconfig.json": options({ paths: at }), "web/tsconfig.json": options({ baseUrl: "." }, { extends: base }) }, "web/src/app.ts", "@/utils", "web/src/utils.ts"],
    ["and else from the config they are written in", web, { "tsconfig.json": options({ paths: at }), "web/tsconfig.json": { extends: base } }, "web/src/app.ts", "@/utils", "src/utils.ts"],
    ["the last of several extended configs", web, { "tsconfig.json": options({ paths: at }), "tsconfig.web.json": options({ paths: { "@/*": ["./web/src/*"] } }), "web/tsconfig.json": { extends: [base, "../tsconfig.web"] } }, "web/src/app.ts", "@/utils", "web/src/utils.ts"],
  ]) {
    assert.equal(typescript(files, configs, from, spec), expected, `TypeScript: ${name}`);
    assert.equal(resolver(files, {}, configs)(from, spec), expected, name);
  }
  // src/config is not in the graph (generated, or of a type mining does not read): the file of that name in e2e is not the one meant.
  const others = ["src/app.ts", "e2e/config.ts", "e2e/only.ts", "server/app.ts", "server/db.ts"], beside = { "tsconfig.json": options({ paths: at }), "tsconfig.e2e.json": options({ paths: { "@/*": ["./e2e/*"], "e2e/*": ["./e2e/*"] } }), "tsconfig.server.json": options({ paths: { "@/*": ["./server/*"] } }) }, several = resolver(others, {}, beside);
  assert.equal(typescript(others, beside, "src/app.ts", "@/config"), null);
  assert.equal(several("src/app.ts", "@/config"), null, "a name tsconfig.json defines is not taken from a config beside it");
  assert.equal(several("server/app.ts", "@/db"), "server/db.ts", "a file outside src may have that config");
  const api = ["packages/api/src/app.ts", "packages/api/src/db.ts"], inRoot = { "tsconfig.json": options({ paths: { "@/*": ["./packages/web/src/*"] } }), "tsconfig.api.json": options({ paths: { "@/*": ["./packages/api/src/*"] } }) };
  assert.equal(resolver(api, {}, inRoot)(api[0], "@/db"), api[1], "the config beside leads nearer to the file");
  assert.equal(several("src/app.ts", "e2e/only"), "e2e/only.ts", "a name tsconfig.json does not define");
  // Vite writes the aliases in a config tsconfig.json only refers to; the editor uses that one.
  const vite = { "tsconfig.json": { files: [], include: [], references: [{ path: "./tsconfig.app.json" }], compilerOptions: { baseUrl: ".", paths: { "@/*": ["./old/*"] } } }, "tsconfig.app.json": options({ paths: at }), "tsconfig.a.json": options({ paths: { "@/*": ["./e2e/*"], "e2e/*": ["./e2e/*"] } }) };
  assert.equal(resolver(own, {}, vite)("src/app.ts", "@/utils"), "src/utils.ts");
  assert.equal(resolver(own, {}, vite)("src/app.ts", "e2e/utils"), "e2e/utils.ts", "a name only another config has");
});

test("a folder with only a tsconfig.build.json is under the tsconfig.json above it, as in TypeScript", () => {
  const files = ["libs/store/src/index.ts", "utils.ts", "api/utils.ts", "api/gen/db.ts", "api/src/app.ts"], from = "api/src/app.ts";
  const root = { compilerOptions: { paths: { "@libs/*": ["./libs/*/src"], "~/*": ["./*"] } } }, up = { extends: "../tsconfig.json" };
  for (const [name, build] of [["no aliases for the build", { compilerOptions: { paths: {} } }], ["the same with extends", { ...up, compilerOptions: { paths: {} } }], ["an alias of its own", { ...up, compilerOptions: { paths: { "gen/*": ["./gen/*"] } } }], ["its own baseUrl", { ...up, compilerOptions: { baseUrl: "." } }]]) {
    const configs = { "tsconfig.json": root, "api/tsconfig.build.json": build };
    for (const [spec, expected] of [["@libs/store", "libs/store/src/index.ts"], ["~/utils", "utils.ts"]]) {
      assert.equal(typescript(files, configs, from, spec), expected, `TypeScript: ${name}, ${spec}`);
      assert.equal(resolver(files, {}, configs)(from, spec), expected, `${name}, ${spec}`);
    }
    if (name === "an alias of its own") assert.equal(resolver(files, {}, configs)(from, "gen/db"), "api/gen/db.ts", "a name only the build config has");
  }
});

test("aliases, workspaces and baseUrl count only where they are valid", () => {
  const at = { compilerOptions: { paths: { "@/*": ["./src/*"] } } }, files = ["src/utils.ts", "docs/src/utils.ts", "docs/src/app.ts"];
  const docs = (config) => resolver(files, {}, { "tsconfig.json": at, "docs/tsconfig.json": config })("docs/src/app.ts", "@/utils");
  assert.equal(typescript(files, { "tsconfig.json": at, "docs/tsconfig.json": {} }, "docs/src/app.ts", "@/utils"), null);
  assert.equal(docs({}), null, "a folder with its own tsconfig.json is not under the one above");
  assert.equal(docs({ extends: "@acme/tsconfig" }), "src/utils.ts", "what it extends is not known, so the one above is the best guess");
  const refers = (app) => resolver(files, {}, { "tsconfig.json": at, "docs/tsconfig.json": { files: [], references: [{ path: "./tsconfig.app.json" }, { path: "./tsconfig.node.json" }] }, "docs/tsconfig.app.json": app, "docs/tsconfig.node.json": { compilerOptions: { baseUrl: "." } } })("docs/src/app.ts", "@/utils");
  assert.equal(refers({ extends: "@acme/tsconfig" }), "src/utils.ts", "nor when a config it only refers to extends it");
  assert.equal(refers({}), null, "a config it refers to is known and has no alias");
  // The layout create-vue writes: one config it refers to extends a package that is not read, the other has the alias. The file
  // the alias leads to is not in the graph (a .d.ts file), and one of that name further up is not meant.
  const vue = { "tsconfig.json": at, "docs/tsconfig.json": { files: [], references: [{ path: "./tsconfig.node.json" }, { path: "./tsconfig.app.json" }] }, "docs/tsconfig.node.json": { extends: "@tsconfig/node20/tsconfig.json" }, "docs/tsconfig.app.json": { extends: "@vue/tsconfig/tsconfig.dom.json", ...at } };
  assert.equal(resolver(["src/types.ts", "docs/src/app.ts"], {}, vue)("docs/src/app.ts", "@/types"), null);

  const example = "examples/monorepo", packages = ["packages/core/index.js", "packages/a/index.js", `${example}/packages/config/index.js`, `${example}/packages/app/index.js`];
  const inExample = resolver(packages, { ...ROOT, "packages/a/package.json": { name: "a" }, [`${example}/package.json`]: { workspaces: ["packages/*"] }, [`${example}/packages/config/package.json`]: { name: "config" } });
  assert.equal(inExample("packages/core/index.js", "config"), null, "the npm package, not the one of the example");
  assert.equal(inExample(`${example}/packages/app/index.js`, "config"), `${example}/packages/config/index.js`);
  assert.equal(inExample("packages/core/index.js", "a"), "packages/a/index.js");

  const src = ["src/app.ts", "src/crypto/index.ts", "src/constants/index.ts", "src/lib/x.ts", "shims/buffer.ts", "packages/events/index.ts"];
  const builtIn = resolver(src, { ...ROOT, "packages/events/package.json": { name: "events" } }, { "tsconfig.json": { compilerOptions: { baseUrl: "./src", paths: { "*": ["./*"], buffer: ["../shims/buffer"] } } } });
  assert.deepEqual(["crypto", "events", "buffer", "constants", "lib/x"].map((spec) => builtIn("src/app.ts", spec)), [null, null, "shims/buffer.ts", "src/constants/index.ts", "src/lib/x.ts"]);
});

test("hundreds of configs that extend one long list of aliases share it", () => {
  const libs = Array.from({ length: 600 }, (_, i) => `libs/l${i}`), configs = { "tsconfig.base.json": { compilerOptions: { baseUrl: ".", paths: Object.fromEntries(libs.map((l) => [`@acme/${l}`, [`${l}/src/index.ts`]])) } } };
  for (const l of libs) Object.assign(configs, { [`${l}/tsconfig.json`]: { extends: "../../tsconfig.base.json" }, [`${l}/tsconfig.lib.json`]: { extends: "./tsconfig.json" }, [`${l}/tsconfig.spec.json`]: { extends: "./tsconfig.json" } });
  const started = performance.now();
  const resolve = resolver(libs.map((l) => `${l}/src/index.ts`), {}, configs);
  for (let i = 0; i < 20_000; i++) assert.equal(resolve(`${libs[i % 600]}/src/index.ts`, `@acme/${libs[(i * 7) % 600]}`), `${libs[(i * 7) % 600]}/src/index.ts`);
  assert.ok(performance.now() - started < 1500, `${Math.round(performance.now() - started)} ms`);
});

test("#imports are read from the package the importing file is in", () => {
  const files = ["packages/a/src/env.ts", "packages/a/src/x.ts", "packages/b/src/x.ts"];
  const resolve = resolver(files, { ...ROOT, "packages/a/package.json": { name: "a", imports: { "#env": { default: "./src/env.ts" }, "#lib/*": "./src/*.ts" } }, "packages/b/package.json": { name: "b" } });
  assert.equal(resolve("packages/a/src/x.ts", "#env"), "packages/a/src/env.ts");
  assert.equal(resolve("packages/a/src/env.ts", "#lib/x"), "packages/a/src/x.ts");
  assert.equal(resolve("packages/b/src/x.ts", "#env"), null);
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "package-imports-"));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const checkout = (files) => {
  const dir = path.join(tmp, `r${++n}`);
  for (const [file, body] of Object.entries(files)) {
    fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof body === "string" ? body : json(body));
  }
  return dir;
};
const pairs = (graph) => fileDependencies(graph).edges.map((e) => `${e.source} -> ${e.target}`);

test("extractDependencies links them only with packageImports; without it the frozen v1 extractor is unchanged", () => {
  const dir = checkout({
    ...ROOT, "packages/a/package.json": { name: "@acme/a" }, "packages/a/src/index.ts": "export const a = 1;\n",
    "web/tsconfig.json": { compilerOptions: { paths: { "app/*": ["./lib/*"] } } }, "web/lib/x.ts": "import React from 'react';\n",
    "web/src/main.ts": "import { a } from '@acme/a';\nimport x from 'app/x';\nimport y from '@/y';\nimport './z';\n", "web/src/y.ts": "", "web/src/z.ts": "",
  });
  const v1 = extractDependencies(dir);
  assert.equal("packageLinks" in v1, false);
  assert.deepEqual(extractDependencies(dir, { packageImports: false }), v1);
  assert.deepEqual(pairs(v1), ["web/src/main.ts -> web/src/y.ts", "web/src/main.ts -> web/src/z.ts"]);
  const now = extractDependencies(dir, { packageImports: true });
  assert.equal(now.packageLinks, 2, "`@/y` was linked before");
  assert.deepEqual(pairs(now), ["web/src/main.ts -> packages/a/src/index.ts", "web/src/main.ts -> web/lib/x.ts", "web/src/main.ts -> web/src/y.ts", "web/src/main.ts -> web/src/z.ts"]);
  assert.deepEqual(now.edges.map((e) => e.target).sort(), ["@/y", "packages/a/src/index.ts", "react", "web/lib/x.ts", "web/src/z.ts"], "imports read alike stay written alike");
});

test("a snapshot with such links does not compare with one mined before; one without them does", () => {
  const ts = { nodes: [{ id: "a.ts" }] }, py = { nodes: [{ id: "a.py" }] }, java = { nodes: [{ id: "a.ts" }, { id: "B.java" }] };
  const as = (graph, extractor) => ({ ...graph, extractor });
  assert.equal(extractorLabel("current", ts.nodes, 3), "package-links");
  assert.equal(extractorLabel("current", ts.nodes, 0), "no-package-links");
  assert.equal(extractorLabel("current", py.nodes, 0), "current");
  assert.equal(extractorLabel("v1", ts.nodes, 3), "v1");
  for (const before of ["v1", "current", "java-types"]) {
    assert.equal(sameExtraction(as(ts, before), as(ts, "package-links")), false, before);
    assert.equal(sameExtraction(as(ts, "package-links"), as(ts, before)), false, before);
    assert.equal(sameExtraction(as(ts, before), as(ts, "no-package-links")), true, before);
  }
  assert.equal(sameExtraction(as(ts, "no-package-links"), as(ts, "package-links")), true, "the first package import of a project is a real change");
  assert.equal(sameExtraction(as(py, "current"), as(ts, "package-links")), true, "no JavaScript was read in two ways");
  assert.equal(sameExtraction(as(java, "java-types"), as(java, "no-package-links")), true, "both read Java by type");
  assert.equal(sameExtraction(as(java, "current"), as(java, "no-package-links")), false);
});
