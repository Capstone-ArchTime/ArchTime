import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractDependencies, goImports, goPackages } from "../src/infrastructure/services/DependencyExtractor.ts";
import { extractorVersion } from "../src/config/method.ts";

test("Go imports: single, aliased, dot, blank and block imports; comments are not imports", () => {
  assert.deepEqual(goImports([
    "package main",
    "",
    "import \"fmt\"",
    "import db \"example.com/app/internal/db\"",
    "// import \"example.com/app/commented\"",
    "/* import \"example.com/app/blocked\" */",
    "import (",
    "  \"context\"",
    "  . \"example.com/app/domain\"",
    "  _ \"example.com/app/driver\" // registers itself",
    "  rest \"example.com/app/internal/rest\"",
    "  // \"example.com/app/old\"",
    ")",
    "",
    "func main() { fmt.Println(\"import \\\"not/this\\\"\") }",
  ].join("\n")).sort(), [
    "context", "example.com/app/domain", "example.com/app/driver", "example.com/app/internal/db",
    "example.com/app/internal/rest", "fmt",
  ]);
});

test("Go packages: a folder below a go.mod is <module>/<folder>, the nearest go.mod wins, test files are left out", () => {
  const packages = goPackages(
    ["main.go", "domain/article.go", "domain/article_test.go", "internal/rest/handler.go", "tools/gen/main.go", "tools/gen/sub/x.go"],
    [{ dir: "", path: "example.com/app" }, { dir: "tools/gen", path: "example.com/gen" }],
  );
  assert.deepEqual(Object.fromEntries(packages), {
    "example.com/app": ["main.go"],
    "example.com/app/domain": ["domain/article.go"],
    "example.com/app/internal/rest": ["internal/rest/handler.go"],
    "example.com/gen": ["tools/gen/main.go"],
    "example.com/gen/sub": ["tools/gen/sub/x.go"],
  });
});

function goRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "archtime-go-"));
  const write = (file, text) => {
    fs.mkdirSync(path.join(dir, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  write("go.mod", "module github.com/acme/shop\n\ngo 1.22\n");
  write("cmd/main.go", "package main\n\nimport (\n  \"net/http\"\n  \"github.com/acme/shop/internal/rest\"\n  \"github.com/acme/shop/order\"\n)\n");
  write("internal/rest/order.go", "package rest\n\nimport \"github.com/acme/shop/domain\"\n");
  write("order/service.go", "package order\n\nimport \"github.com/acme/shop/domain\"\n");
  write("order/service_test.go", "package order\n\nimport \"testing\"\n");
  write("domain/order.go", "package domain\n");
  write("domain/errors.go", "package domain\n");
  return dir;
}

test("with goModules, a Go import gets an edge to every file of the imported package in the checkout", () => {
  const dir = goRepo();
  try {
    const edges = extractDependencies(dir, { goModules: true }).edges.map(e => `${e.source} -> ${e.target}`).sort();
    assert.deepEqual(edges, [
      "cmd/main.go -> internal/rest/order.go",
      "cmd/main.go -> order/service.go",
      "internal/rest/order.go -> domain/errors.go",
      "internal/rest/order.go -> domain/order.go",
      "order/service.go -> domain/errors.go",
      "order/service.go -> domain/order.go",
    ]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("without goModules the frozen v1 extractor is unchanged: Go import paths find no package by name", () => {
  const dir = goRepo();
  try {
    assert.deepEqual(extractDependencies(dir).edges, []);
    assert.deepEqual(extractDependencies(dir, { goModules: false }).edges, []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("extractor version: current by default; ARCHTIME_EXTRACTOR=v1, or else ARCHTIME_METHOD=v1, runs the frozen one", () => {
  assert.equal(extractorVersion({}), "current");
  assert.equal(extractorVersion({ ARCHTIME_EXTRACTOR: "v1" }), "v1");
  assert.equal(extractorVersion({ ARCHTIME_EXTRACTOR: " V1 " }), "v1");
  assert.equal(extractorVersion({ ARCHTIME_METHOD: "v1" }), "v1");
  assert.equal(extractorVersion({ ARCHTIME_METHOD: "v1", ARCHTIME_EXTRACTOR: "current" }), "current");
  assert.equal(extractorVersion({ ARCHTIME_EXTRACTOR: "v1", ARCHTIME_METHOD: "v2" }), "v1");
  assert.equal(extractorVersion({ ARCHTIME_METHOD: "v2" }), "current");
  assert.equal(extractorVersion({ ARCHTIME_EXTRACTOR: "", ARCHTIME_METHOD: "" }), "current");
});
