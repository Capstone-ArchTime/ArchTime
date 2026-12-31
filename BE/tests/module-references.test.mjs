import "./setup-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";
import { moduleReferences } from "../src/infrastructure/services/moduleReferences.ts";
import { extractDependencies } from "../src/infrastructure/services/DependencyExtractor.ts";
import { fileDependencies } from "../src/domain/architecture/buildView.ts";
import { extractorLabel } from "../src/config/method.ts";
import { sameExtraction } from "../src/domain/mining/baseline.ts";
import { removalExplained } from "../src/domain/architecture/findingLineage.ts";
import { recurrenceOf } from "../src/domain/entities/ConformanceFinding.ts";

const read = (code, name = "x.ts") => moduleReferences(ts.createSourceFile(name, code, ts.ScriptTarget.Latest));
const said = (code, name) => read(code, name).references.map(r => [r.specifier, r.via ?? "import", ...(r.typeOnly ? ["types"] : [])].join(" "));

test("every written way to name a module is read, types apart from code that runs", () => {
  assert.deepEqual(said(`
    import a from './a'; import * as b from './b'; import './c';
    import type { D } from './d'; import { type E, type F } from './e'; import { type G, h } from './g'; import i, { type J } from './i'; import {} from './k';
    export * from './l'; export * as m from './m'; export { n } from './n'; export type { O } from './o'; export { type P } from './p';
    import q = require('./q'); import type r = require('./r');
    const s = require('./s'); const t = require(\`./t\`);
    async function u() { await import('./u'); await import('./v', { with: { type: 'json' } }); }
    let w: import('./w').W; type X = typeof import('./x');
  `), [
    "./a import", "./b import", "./c import", "./d import types", "./e import types", "./g import", "./i import", "./k import",
    "./l reexport", "./m reexport", "./n reexport", "./o reexport types", "./p reexport types",
    "./q require", "./r require types", "./s require", "./t require", "./u dynamic", "./v dynamic", "./w import-type types", "./x import-type types",
  ]);
});

test("comments, strings, JSX text, regular expressions and look-alikes name nothing", () => {
  assert.deepEqual(read(`
    // import x from './a'; require('./b')
    /* export * from './c' */ /** @type {import('./d').D} */
    const s = "import x from './e'", t = \`require('./f') \${1} import('./g')\`, r = /require\\('.\\/h'\\)/;
    obj.require('./i'); requireX('./j'); load('./k'); obj.import('./l'); const e = <p>import x from './m'</p>;
    require; require(); export const local = 1; export { local as other };
  `, "x.tsx"), { references: [], computed: 0 });
});

test("a path worked out while running is counted, not guessed", () => {
  assert.deepEqual(read("require(name); import(`./${name}`); require('./a' + b); require('./real');"), { references: [{ specifier: "./real", via: "require" }], computed: 3 });
});

test("Node's loader is followed under every name the file gives it", () => {
  for (const code of [
    "module.require('./a');", "module['require']('./a');", "const load = require; load('./a');", "const load = module.require; load('./a');",
    "const { require: load } = module; load('./a');", "const load = createRequire(import.meta.url); load('./a');", "createRequire(import.meta.url)('./a');",
    "import * as m from 'x'; const load = m.createRequire(import.meta.url); load('./a');", "import { createRequire as make } from 'x'; make(import.meta.url)('./a');",
    "const load = require.bind(null); load('./a');", "require.call(null, './a');", "(0, require)('./a');", "require.main.require('./a');", "process.mainModule.require('./a');",
    "const load = typeof require === 'function' ? require : null; load('./a');", "const a = require; const b = a; function f() { return b('./a'); }",
  ]) {
    const { references, computed } = read(code);
    assert.deepEqual([references.filter(r => r.specifier !== "x"), computed], [[{ specifier: "./a", via: "require" }], 0], code);
  }
  // A name of its own is no loader; what another module calls require is not known to be one.
  for (const code of ["function f(module) { module.require('./a'); }", "const load = require; { const load = other; load('./a'); }", "const module = {}; module.require('./a');", "other.require('./a');", "const load = (x) => x; load('./a');"])
    assert.deepEqual(read(code), { references: [], computed: 0 }, code);
});

test("a loader that cannot be followed is counted, looking at it is not", () => {
  for (const code of ["module.require(name);", "const load = require; load('./' + name);", "run(require);", "let load; load = require;", "const o = { load: require };", "const o = { require };", "require.resolve('./a');", "require.apply(null, args);", "const f = () => module.require;"])
    assert.deepEqual(read(code), { references: [], computed: 1 }, code);
  assert.deepEqual(read("if (require.main === module) start(); typeof require; require.resolve('jest'); require.cache; module.exports = { a: 1 }; module.exports.b = 2;"), { references: [], computed: 0 });
});

test("a require of the file's own is not Node's, one from createRequire is", () => {
  assert.deepEqual(said("function f(require) { require('./a'); } require('./b');"), ["./b require"]);
  assert.deepEqual(said("const f = ({ require }) => require('./a');"), []);
  assert.deepEqual(said("function require(x) {} require('./a');"), []);
  assert.deepEqual(said("{ const require = fake; require('./a'); } require('./b');"), ["./b require"]);
  assert.deepEqual(said("import { require } from './mock'; require('./a');"), ["./mock import"]);
  assert.deepEqual(said("import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); require('./a');"), ["node:module import", "./a require"]);
  assert.deepEqual(said("declare const require: any; require('./a');"), ["./a require"]);
});

const repo = (t, files) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "module-references-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); }
  return dir;
};
const PRODUCT = { goModules: true, javaTypes: true, packageImports: true, staticModules: true };

test("two ways to the same file are one edge; types only while all of them are", (t) => {
  const dir = repo(t, {
    "src/a.ts": "import type { B } from './b'; export { c } from './c'; import { c } from './c.js'; const l = import('./lib');",
    "src/a2.ts": "import type { B } from './b'; const b = require('./b.js');",
    "src/b.ts": "export const b = 1;", "src/c.ts": "export const c = 1;", "src/lib/index.mts": "export {};", "src/m.mjs": "import './b.js';",
  });
  assert.deepEqual(fileDependencies(extractDependencies(dir, PRODUCT)).edges, [
    { source: "src/a.ts", target: "src/b.ts", kind: "imports", typeOnly: true },
    { source: "src/a.ts", target: "src/c.ts", kind: "imports", via: ["reexport"] },
    { source: "src/a.ts", target: "src/lib/index.mts", kind: "imports", via: ["dynamic"] },
    { source: "src/a2.ts", target: "src/b.ts", kind: "imports", via: ["require"] },
    { source: "src/m.mjs", target: "src/b.ts", kind: "imports" },
  ]);
});

test("the frozen reading and code with plain imports only stay as they were", (t) => {
  const dir = repo(t, { "src/a.ts": "import { b } from './b';\nimport x from 'express';\nexport * from './c';\n", "src/b.ts": "import './a';\n", "src/c.ts": "export {};\n" });
  const edge = (source, target) => ({ source, target, type: "imports" });
  assert.deepEqual(extractDependencies(dir).edges, [edge("src/a.ts", "src/b.ts"), edge("src/a.ts", "express"), edge("src/b.ts", "src/a.ts")]);
  fs.writeFileSync(path.join(dir, "src/a.ts"), "import { b } from './b';\n");
  const now = extractDependencies(dir, PRODUCT), before = extractDependencies(dir, { ...PRODUCT, staticModules: false });
  assert.deepEqual([now.nodes, now.edges, now.staticLinks], [before.nodes, before.edges, 0]);
});

test("a snapshot says whether it holds what the versions before did not read", () => {
  const nodes = [{ id: "src/a.ts" }], graph = extractor => ({ nodes, extractor });
  assert.equal(extractorLabel("v1", nodes, 1, 1), "v1");
  assert.deepEqual([[0, 0], [1, 0], [0, 1], [1, 1]].map(([p, s]) => extractorLabel("current", nodes, p, s)), ["no-static-links", "no-static-package-links", "static-links", "static-links"]);
  assert.equal(extractorLabel("current", [{ id: "a.mjs" }], 0, 1), "static-links");
  for (const old of ["v1", "current", "package-links", "no-package-links"]) {
    assert.equal(sameExtraction(graph(old), graph("static-links")), false, old);
    assert.equal(sameExtraction(graph("static-links"), graph(old)), false, old);
    assert.equal(sameExtraction(graph(old), graph("no-static-links")), true, old);
  }
  assert.equal(sameExtraction(graph("package-links"), graph("no-static-package-links")), true);
  assert.equal(sameExtraction(graph("current"), graph("no-static-package-links")), false, "alias imports were not read before");
  assert.equal(sameExtraction(graph("static-links"), graph("no-static-links")), true, "the same reading found it gone");
  assert.equal(sameExtraction({ nodes: [{ id: "a.py" }], extractor: "current" }, graph("static-links")), true, "no JavaScript was read in two ways");
});

test("a dependency that may be written so that it is not read is not called removed", () => {
  const finding = { type: "forbidden-dependency", imports: [{ from: "a", to: "b" }], importCount: 1, files: ["a"] };
  assert.equal(removalExplained(finding, new Set(["a"])), true);
});

test("where a problem that is back is, against where it was", () => {
  const at = (files, recurredFiles) => { const r = recurrenceOf({ recurredAfter: "abc1234", recurredFiles, files }); return [r.place, r.filesSame, r.filesNew]; };
  assert.equal(recurrenceOf({ recurredAfter: null, files: ["a"] }), null);
  assert.deepEqual(at(["a"], ["a", "b"]), ["same-files", ["a"], []]);
  assert.deepEqual(at(["c"], ["a"]), ["other-files", [], ["c"]]);
  assert.deepEqual(at(["a", "c"], ["a"]), ["some-files", ["a"], ["c"]]);
  assert.deepEqual(at(["a"], undefined), ["unknown", [], []]);
});
