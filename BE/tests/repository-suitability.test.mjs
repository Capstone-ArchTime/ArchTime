// CF-04 (design 06 §6): what ArchTime can show for a repository, read at scan time and refined by coverage.
import test from "node:test";
import assert from "node:assert/strict";
import { assessSuitability, refineWithCoverage, SOURCE_FILE_LIMIT } from "../src/domain/mining/suitability.ts";

const files = (n, ext, dir = "src") => Array.from({ length: n }, (_, i) => `${dir}/f${i}${ext}`);
const codes = (s) => s.reasons.map((r) => r.code);

test("a TypeScript repository with tags is supported, and says why", () => {
  const s = assessSuitability({ files: [...files(40, ".ts"), ...files(5, ".tsx"), "README.md", "package.json"], tags: 3, packageJson: { dependencies: { react: "^19", express: "^5" } } });
  assert.equal(s.level, "supported");
  assert.equal(s.primaryLanguage, "TypeScript");
  assert.equal(s.tsJsShare, 1);
  assert.equal(s.sourceFiles, 45);
  assert.deepEqual(s.frameworks, ["React", "Express"]);
  assert.deepEqual(codes(s), ["ts-js"]);
});

test("generated and vendored folders and type declarations are not counted", () => {
  const s = assessSuitability({ files: [...files(10, ".ts"), ...files(500, ".js", "node_modules/x"), ...files(50, ".js", "dist"), "src/types.d.ts"], tags: 1, packageJson: null });
  assert.equal(s.sourceFiles, 10);
});

test("a repository written mostly in a pattern-read language is limited", () => {
  const s = assessSuitability({ files: [...files(80, ".java"), ...files(10, ".ts")], tags: 2, packageJson: null });
  assert.equal(s.level, "limited");
  assert.equal(s.primaryLanguage, "Java");
  assert.ok(s.tsJsShare < 0.7);
  assert.deepEqual(codes(s), ["regex-language"]);
});

test("no tags, a monorepo or a very large repository make it partial, each with its reason", () => {
  assert.deepEqual(codes(assessSuitability({ files: files(20, ".ts"), tags: 0, packageJson: null })), ["no-tags"]);
  assert.equal(assessSuitability({ files: files(20, ".ts"), tags: 0, packageJson: null }).level, "partial");
  const mono = assessSuitability({ files: [...files(20, ".ts"), "pnpm-workspace.yaml"], tags: 1, packageJson: null });
  assert.equal(mono.level, "partial");
  assert.ok(mono.monorepo);
  assert.ok(assessSuitability({ files: files(5, ".ts"), tags: 1, packageJson: { workspaces: ["packages/*"] } }).monorepo);
  const big = assessSuitability({ files: files(SOURCE_FILE_LIMIT + 1, ".ts"), tags: 1, packageJson: null });
  assert.deepEqual([big.level, codes(big)], ["partial", ["large"]]);
});

test("no readable source file is unsupported", () => {
  const s = assessSuitability({ files: ["README.md", "docs/a.png"], tags: 0, packageJson: null });
  assert.equal(s.level, "unsupported");
  assert.deepEqual(codes(s), ["no-source"]);
  assert.equal(s.primaryLanguage, null);
});

test("coverage refines the level once a snapshot exists (below 40 % limited, below 60 % at most partial)", () => {
  assert.equal(refineWithCoverage("supported", 0.8), "supported");
  assert.equal(refineWithCoverage("supported", 0.5), "partial");
  assert.equal(refineWithCoverage("partial", 0.3), "limited");
  assert.equal(refineWithCoverage("supported", null), "supported");
  assert.equal(refineWithCoverage("unsupported", 0.9), "unsupported", "coverage never raises a level");
  assert.equal(refineWithCoverage("limited", 0.9), "limited");
});
