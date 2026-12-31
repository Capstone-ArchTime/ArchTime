/**
 * How far the extractor mining uses today agrees with dependency-cruiser on the sampled files of the evaluation sheets.
 * Agreement of two tools, not accuracy: nobody labelled these pairs. Reads checkouts and sheets; writes one JSON file.
 *
 *   npm run extractor-agreement -- --sheet eval/extractor/<repo>.json --checkout <dir> [--sheet ... --checkout ...]
 *                                  --cruiser <folder> --out <file.json> [--rule <repo>:<from folder>:<to folder> ...]
 *
 * --cruiser is a folder where `npm install dependency-cruiser@18.9.1 typescript@5.9.3` was run: it is no dependency of ArchTime.
 * --checkout must be at the commit of its sheet. It is only read: packages of the repository are found by
 * dependency-cruiser only when the checkout has them linked in node_modules.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractDependencies } from "../src/infrastructure/services/DependencyExtractor.js";
import { fileDependencies, isAnalyzable } from "../src/domain/architecture/buildView.js";
import { cruiserPairs, pairsBetween, toolAgreement, type FilePair } from "../src/domain/evaluation/toolAgreement.js";
import { parseGroundTruth } from "../src/domain/evaluation/extractor.js";

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/i;
/** Files given to dependency-cruiser at a time: a Windows command line holds about 32,000 characters. */
const PART = 250;

function options(argv: string[]): Record<string, string[]> {
  const values: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith("--") || argv[i + 1] === undefined) throw new Error(`Unexpected argument: ${argv[i]}`);
    (values[argv[i].slice(2)] ??= []).push(argv[i + 1]);
  }
  return values;
}

const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").filter(Boolean);

/** The tsconfig.json nearest above a file, relative to the checkout; "" when there is none. */
function tsconfigOf(dir: string, file: string): string {
  for (let folder = path.posix.dirname(file); ; folder = path.posix.dirname(folder)) {
    const candidate = folder === "." ? "tsconfig.json" : `${folder}/tsconfig.json`;
    if (fs.existsSync(path.join(dir, candidate))) return candidate;
    if (folder === ".") return "";
  }
}

function cruise(cruiser: string, dir: string, files: string[], known: ReadonlySet<string>) {
  const groups = new Map<string, string[]>();
  for (const f of files) { const at = tsconfigOf(dir, f); groups.set(at, [...(groups.get(at) ?? []), f]); }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "extractor-agreement-"));
  const pairs: FilePair[] = [], unresolved: { source: string; specifier: string }[] = [], unread: string[] = [], withoutConfig: string[] = [];
  const run = (part: string[], tsconfig: string) => {
    const config = path.join(temp, "config.cjs");
    // No maxDepth: with several files at once, a file first met as somebody's dependency would then lose its own dependencies.
    fs.writeFileSync(config, `module.exports = ${JSON.stringify({ forbidden: [], options: {
      doNotFollow: { path: ["node_modules"] }, moduleSystems: ["cjs", "es6"], tsPreCompilationDeps: true, combinedDependencies: true,
      ...(tsconfig ? { tsConfig: { fileName: tsconfig } } : {}),
      enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["import", "require", "node", "default", "types"], mainFields: ["module", "main", "types", "typings"], extensions: [".ts", ".tsx", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts", ".json"] },
    } })};`);
    const bin = path.join(cruiser, "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs");
    return JSON.parse(execFileSync(process.execPath, [bin, "--config", config, "--output-type", "json", ...part], { cwd: dir, encoding: "utf8", maxBuffer: 1 << 29, stdio: ["ignore", "pipe", "pipe"] })).modules;
  };
  try {
    for (const [tsconfig, list] of groups) for (let i = 0; i < list.length; i += PART) {
      const part = list.slice(i, i + PART);
      let modules;
      try { modules = run(part, tsconfig); } catch { withoutConfig.push(tsconfig); modules = run(part, ""); }
      const got = cruiserPairs(modules, new Set(part), known);
      pairs.push(...got.pairs); unresolved.push(...got.unresolved); unread.push(...got.unread);
    }
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  return { pairs, unresolved, unread, withoutConfig };
}

function main() {
  const o = options(process.argv.slice(2));
  const sheets = o.sheet ?? [], checkouts = o.checkout ?? [], out = o.out?.[0];
  if (!sheets.length || sheets.length !== checkouts.length || !o.cruiser?.[0] || !out) throw new Error("Give one --checkout for each --sheet, --cruiser <folder> and --out <file.json>.");
  const cruiser = path.resolve(o.cruiser[0]);
  const version = JSON.parse(fs.readFileSync(path.join(cruiser, "node_modules/dependency-cruiser/package.json"), "utf8")).version;
  const rules = (o.rule ?? []).map(r => { const [repo, from, to] = r.split(":"); if (!repo || !from || !to) throw new Error(`--rule ${r}: write <repo>:<from>:<to>`); return { repo, from, to }; });
  const repos = [], checked = [];
  for (const [i, sheet] of sheets.entries()) {
    const truth = parseGroundTruth(JSON.parse(fs.readFileSync(sheet, "utf8")), sheet), dir = path.resolve(checkouts[i]);
    if (git(dir, "rev-parse", "HEAD")[0] !== truth.commit) throw new Error(`${dir} is not at ${truth.commit.slice(0, 7)}, the commit of ${sheet}.`);
    const known = new Set(git(dir, "ls-files").filter(f => CODE.test(f) && isAnalyzable(f)));
    const graph = extractDependencies(dir, { goModules: true, javaTypes: true, packageImports: true, staticModules: true });
    const ours = fileDependencies(graph).edges.filter(e => known.has(e.source) && known.has(e.target)).map(e => ({ source: e.source, target: e.target }));
    const sample = new Set(Object.keys(truth.files)), mine = ours.filter(p => sample.has(p.source)), theirs = cruise(cruiser, dir, [...sample], known);
    const result = toolAgreement(mine, theirs.pairs);
    repos.push({ repo: truth.repo, commit: truth.commit, files: sample.size, archtime: mine.length, cruiser: theirs.pairs.length, both: result.both, agreement: result.agreement, onlyArchTime: result.onlyA, onlyCruiser: result.onlyB, unresolved: theirs.unresolved, unread: theirs.unread, withoutConfig: theirs.withoutConfig });
    console.log(`${truth.repo}: ArchTime ${mine.length}, dependency-cruiser ${theirs.pairs.length}, both ${result.both}, agreement ${result.agreement === null ? "n/a" : result.agreement.toFixed(3)}`);
    for (const { from, to } of rules.filter(r => r.repo === truth.repo)) {
      const a = pairsBetween(ours, from, to), b = pairsBetween(cruise(cruiser, dir, [...known].filter(f => f.startsWith(`${from}/`)), known).pairs, from, to), r = toolAgreement(a, b);
      checked.push({ repo: truth.repo, from, to, archtime: a.length, cruiser: b.length, sameVerdict: !a.length === !b.length, onlyArchTime: r.onlyA, onlyCruiser: r.onlyB });
      console.log(`  ${from} -> ${to}: ArchTime ${a.length}, dependency-cruiser ${b.length}`);
    }
  }
  const both = repos.reduce((n, r) => n + r.both, 0), all = repos.reduce((n, r) => n + r.both + r.onlyArchTime.length + r.onlyCruiser.length, 0);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, `${JSON.stringify({ measure: "agreement of two tools, not accuracy", cruiserVersion: version, both, all, agreement: all ? both / all : null, repos, rules: checked }, null, 2)}\n`);
  console.log(`All: ${both} of ${all} pairs found by both tools. Wrote ${out}.`);
}

try { main(); } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
