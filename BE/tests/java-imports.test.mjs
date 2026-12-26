import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractDependencies } from "../src/infrastructure/services/DependencyExtractor.ts";
import { javaCode, javaDependencies, javaImports } from "../src/infrastructure/services/javaDependencies.ts";
import { extractorLabel } from "../src/config/method.ts";
import { sameExtraction } from "../src/domain/mining/baseline.ts";

/** Dependencies of `files` ({ path: source }) as "A -> B" lines, by type name. */
const deps = (files) => [...javaDependencies(new Map(Object.entries(files)))]
  .flatMap(([from, to]) => to.map((t) => `${from} -> ${t}`)).sort();

test("Java imports: single, static, wildcard and several on a line; comments and strings are not code", () => {
  const code = javaCode([
    "package a;",
    "import a.b.C; import a.b.D;",
    "import static a.b.E.max;",
    "  import a.c.*;",
    "// import a.b.Commented;",
    "/* import a.b.Blocked; */",
    "class A { String s = \"x // import a.b.Quoted;\"; char q = '\"'; String t = \"\"\"",
    "import a.b.InTextBlock;",
    "\"\"\"; }",
  ].join("\n"));
  assert.deepEqual(javaImports(code), [
    { name: "a.b.C", isStatic: false, wildcard: false },
    { name: "a.b.D", isStatic: false, wildcard: false },
    { name: "a.b.E.max", isStatic: true, wildcard: false },
    { name: "a.c", isStatic: false, wildcard: true },
  ]);
  assert.doesNotMatch(code, /Commented|Blocked|Quoted|InTextBlock/);
});

test("an import links to the file of the imported type, not to its package or the parent packages", () => {
  assert.deepEqual(deps({
    "shop/App.java": "package shop;\nimport shop.order.Order;\nimport java.util.List;\nclass App {}",
    "shop/Other.java": "package shop;\nclass Other {}",
    "shop/order/Order.java": "package shop.order;\npublic class Order {}",
    "shop/order/OrderLine.java": "package shop.order;\npublic class OrderLine {}",
    "shop/order/tax/Tax.java": "package shop.order.tax;\npublic class Tax {}",
  }), ["shop/App.java -> shop/order/Order.java"]);
});

test("nested types, static members and full names in the code lead to the file of the outer type", () => {
  const model = { "m/Kind.java": "package m;\npublic class Kind { public enum Size { S } public static int max() { return 1; } }" };
  for (const use of [
    "import m.Kind.Size;\nclass U {}", "import static m.Kind.max;\nclass U {}", "import static m.Kind.*;\nclass U {}",
    "import m.Kind.*;\nclass U {}", "class U { m.Kind.Size s; }",
  ]) assert.deepEqual(deps({ ...model, "u/U.java": `package u;\n${use}` }), ["u/U.java -> m/Kind.java"], use);
});

test("types of the same package are linked when the code mentions them, not when only a comment, string or member does", () => {
  assert.deepEqual(deps({
    "p/A.java": "package p;\n/** See {@link C}. */\nclass A extends B { String s = \"D\"; int e = other.E; }",
    "p/B.java": "package p;\nclass B {}", "p/C.java": "package p;\nclass C {}",
    "p/D.java": "package p;\nclass D {}", "p/E.java": "package p;\nclass E {}",
  }), ["p/A.java -> p/B.java"]);
});

test("a wildcard import links only to the types used, and names resolve in Java's order", () => {
  const files = {
    "q/Used.java": "package q;\npublic class Used {}", "q/Unused.java": "package q;\npublic class Unused {}",
    "q/Item.java": "package q;\npublic class Item {}", "p/Item.java": "package p;\nclass Item {}",
  };
  assert.deepEqual(deps({ ...files, "p/A.java": "package p;\nimport q.*;\nclass A { Used u; Item i; }" }),
    ["p/A.java -> p/Item.java", "p/A.java -> q/Used.java"], "the package's own Item hides q.*'s");
  assert.deepEqual(deps({ ...files, "p/A.java": "package p;\nimport q.Item;\nclass A { Item i; }" }),
    ["p/A.java -> q/Item.java"], "an import by name hides the package's own Item");
});

test("a type declared in several modules links to the nearest one; files without a package stay in their folder", () => {
  assert.deepEqual(deps({
    "web/src/x/Conf.java": "package x;\npublic class Conf {}", "api/src/x/Conf.java": "package x;\npublic class Conf {}",
    "api/src/y/Main.java": "package y;\nimport x.Conf;\nclass Main {}",
    "ex1/Main.java": "class Main { Helper h; }", "ex1/Helper.java": "class Helper {}", "ex2/Helper.java": "class Helper {}",
  }), ["api/src/y/Main.java -> api/src/x/Conf.java", "ex1/Main.java -> ex1/Helper.java"]);
});

test("extractDependencies reads Java by type only with javaTypes; without it the frozen v1 extractor is unchanged", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "archtime-java-"));
  try {
    for (const [file, text] of Object.entries({
      "src/shop/App.java": "package shop;\n\nimport shop.order.Order;\n\nclass App {}\n",
      "src/shop/Util.java": "package shop;\n\nclass Util {}\n",
      "src/shop/order/Order.java": "package shop.order;\n\npublic class Order {}\n",
      "src/shop/order/Line.java": "package shop.order;\n\npublic class Line {}\n",
    })) {
      fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    }
    const edges = (options) => extractDependencies(dir, options).edges.map((e) => `${e.source} -> ${e.target}`).sort();
    assert.deepEqual(edges({ javaTypes: true }), ["src/shop/App.java -> src/shop/order/Order.java"]);
    const v1 = ["src/shop/App.java -> src/shop/Util.java", "src/shop/App.java -> src/shop/order/Line.java", "src/shop/App.java -> src/shop/order/Order.java"];
    assert.deepEqual(edges(), v1);
    assert.deepEqual(edges({ goModules: true }), v1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Kotlin links with Java by type and by top-level function, only with javaTypes", () => {
  assert.deepEqual(deps({
    "a/App.kt": "package a\nimport b.Repo\nimport b.helper as h\nclass App(val repo: Repo) { fun go() = h(Same()) /* Other */ }\nval s = \"Other ${1}\"",
    "a/Same.kt": "package a\nclass Same",
    "a/Other.kt": "package a\nclass Other",
    "b/Repo.java": "package b;\nimport a.Same;\npublic class Repo { Same s; }",
    "b/Tools.kt": "package b\nfun helper(x: Any) = x",
  }), ["a/App.kt -> a/Same.kt", "a/App.kt -> b/Repo.java", "a/App.kt -> b/Tools.kt", "b/Repo.java -> a/Same.kt"]);
  const kt = { nodes: [{ id: "a/A.kt" }] }, as = (extractor) => ({ ...kt, extractor });
  assert.equal(extractorLabel("current", kt.nodes), "java-types");
  assert.equal(sameExtraction(as("current"), as("java-types")), false);
  assert.equal(sameExtraction(as("java-types"), as("java-types")), true);
});

test("only graphs with Java files get the new label, and the two Java readings are never diffed", () => {
  const java = { nodes: [{ id: "a/A.java" }] }, ts = { nodes: [{ id: "a.ts" }] }, go = { nodes: [{ id: "a.go" }] };
  assert.equal(extractorLabel("current", java.nodes), "java-types");
  assert.equal(extractorLabel("current", ts.nodes), "no-package-links");
  assert.equal(extractorLabel("v1", java.nodes), "v1");
  const as = (graph, extractor) => ({ ...graph, extractor });
  assert.equal(sameExtraction(as(java, "current"), as(java, "java-types")), false);
  assert.equal(sameExtraction(java, as(java, "java-types")), false, "absent means v1");
  assert.equal(sameExtraction(as(java, "java-types"), as(java, "java-types")), true);
  assert.equal(sameExtraction(as(java, "v1"), as(java, "current")), true, "both hold the old Java reading");
  assert.equal(sameExtraction(as(ts, "current"), as(java, "java-types")), true, "the first Java file of a project is a real change");
  assert.equal(sameExtraction(as(go, "v1"), as(java, "java-types")), false, "Go is still read differently by v1");
  assert.equal(sameExtraction(as(go, "current"), as({ nodes: [...go.nodes, ...java.nodes] }, "java-types")), true);
});
