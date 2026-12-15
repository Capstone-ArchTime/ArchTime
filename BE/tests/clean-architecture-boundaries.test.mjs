// Clean Architecture dependency rule for the back end: source code only depends inwards.
// - domain imports nothing from application, infrastructure or presentation;
// - application imports nothing from infrastructure or presentation; it uses the interfaces in domain/interfaces, and
//   container.ts hands it the implementations.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

const walk = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".ts") ? [path.join(dir, e.name)] : []));

/** Modules below src/ that a file imports with a relative path: static, type-only, side-effect, re-export and dynamic imports. */
function importsOf(file) {
  const rel = path.relative(SRC, file).replace(/\\/g, "/");
  const text = readFileSync(file, "utf8");
  const targets = new Set();
  for (const m of text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    targets.add(path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])).replace(/\.(js|ts)$/, ""));
  }
  return { rel, targets: [...targets].sort() };
}

const layerFiles = (layer) => walk(path.join(SRC, layer)).map(importsOf);

test("the domain depends on no outer layer", () => {
  const offending = layerFiles("domain").flatMap(({ rel, targets }) =>
    targets.filter((t) => /^(application|infrastructure|presentation)\//.test(t)).map((t) => `${rel} -> ${t}`));
  assert.deepEqual(offending, []);
});

test("the application layer never imports presentation", () => {
  const offending = layerFiles("application").flatMap(({ rel, targets }) =>
    targets.filter((t) => t.startsWith("presentation/")).map((t) => `${rel} -> ${t}`));
  assert.deepEqual(offending, []);
});

test("the application layer never imports infrastructure", () => {
  const offending = layerFiles("application").flatMap(({ rel, targets }) =>
    targets.filter((t) => t.startsWith("infrastructure/")).map((t) => `${rel} -> ${t}`));
  assert.deepEqual(offending, [], "Depend on an interface in domain/interfaces (or a port the use case declares) instead.");
});
