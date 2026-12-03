/**
 * Alias resolution for module specifiers that are not relative paths (extractor v2, 2026-12-03).
 *
 * The frozen extractor (v1: DependencyExtractor 'es-import' + buildView.fileDependencies) resolves relative specifiers and
 * `@/`/`~/` under the importer's nearest `src/` folder only. On the C11 test sample it missed most dependencies written through
 * - TypeScript `compilerOptions.paths` (`@server/*`, `~/*`, `@shared/*`),
 * - package.json `imports` (`#hooks/*`, `#server/*`),
 * - the names of the monorepo's own workspace packages (`@actual-app/components/button`, `@docusaurus/theme-common`).
 *
 * Origin: written post hoc on 2026-11-28 for scripts/extractor-eval.ts (branch docs/research-audit), after the test-set
 * misses had been seen. It is now also used by mining when ARCHTIME_EXTRACTOR=v2 (see config/method.ts). Its accuracy
 * must be measured on the independent Phase 1 sample (seed 2027, docs/phase1-extractor-protocol.md), not on the C11
 * sample it was written against. Every v1 result keeps the frozen extractor.
 *
 * Pure: configurations are passed in (see `AliasConfig`), so the rules are unit-testable without a checkout.
 */
import { fileDependencies, isAnalyzable, type SnapshotGraph } from "./buildView.js";
import { resolveImportTarget } from "./resolveImport.js";

/** One tsconfig with `paths`: `dir` is the folder of the tsconfig, `base` the folder `paths` are relative to. */
export interface TsPaths { dir: string; base: string; paths: Record<string, string[]> }
/** One package.json: its folder, name, `imports` and `exports` fields as written. */
export interface PackageInfo { dir: string; name?: string; imports?: unknown; exports?: unknown; main?: string; module?: string; source?: string }
export interface AliasConfig { tsconfigs: TsPaths[]; packages: PackageInfo[] }

const join = (...parts: string[]) => {
  const out: string[] = [];
  for (const seg of parts.join("/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") out.pop(); else out.push(seg);
  }
  return out.join("/");
};
const within = (file: string, dir: string) => dir === "" || file.startsWith(`${dir}/`);
const nearest = <T extends { dir: string }>(items: T[], file: string) =>
  items.filter(i => within(file, i.dir)).sort((a, b) => b.dir.length - a.dir.length)[0];

/** Matches `spec` against a pattern with at most one `*`; returns the text the `*` stands for, or null. */
function match(pattern: string, spec: string): string | null {
  const star = pattern.indexOf("*");
  if (star < 0) return pattern === spec ? "" : null;
  const pre = pattern.slice(0, star), post = pattern.slice(star + 1);
  return spec.length >= pre.length + post.length && spec.startsWith(pre) && spec.endsWith(post) ? spec.slice(pre.length, spec.length - post.length) : null;
}

/** Condition objects of `imports`/`exports`: the first usable string, preferring source-like conditions over build output. */
const CONDITIONS = ["source", "development", "import", "module", "default", "require", "node", "browser"];
function pick(target: unknown): string[] {
  if (typeof target === "string") return [target];
  if (Array.isArray(target)) return target.flatMap(pick);
  if (target && typeof target === "object") {
    const o = target as Record<string, unknown>;
    const keys = [...CONDITIONS.filter(k => k in o), ...Object.keys(o).filter(k => !CONDITIONS.includes(k) && k !== "types")];
    return keys.flatMap(k => pick(o[k]));
  }
  return [];
}

/** Candidate repository paths for a package-relative target, mapping build output (`lib/`, `dist/...`) back to `src/`. */
function candidates(dir: string, rel: string): string[] {
  const p = join(dir, rel);
  const out = [p];
  const inPkg = p.slice(dir ? dir.length + 1 : 0);
  const src = inPkg.replace(/^(lib|dist|build|esm|cjs)\/((production|development|esm|cjs)\/)?/, "src/");
  if (src !== inPkg) out.push(join(dir, src), join(dir, src.replace(/^src\//, "")));
  return out;
}

function resolveAll(files: ReadonlySet<string>, paths: string[]): string | null {
  for (const p of paths) {
    const hit = resolveImportTarget(files, p) ?? resolveImportTarget(files, p.replace(/\.(d\.ts|js|mjs|cjs)$/, ""));
    if (hit && isAnalyzable(hit)) return hit;
  }
  return null;
}

/** A `{ pattern: target }` map (package `imports`, or `exports` subpaths) applied to `sub`. */
function viaMap(files: ReadonlySet<string>, dir: string, map: Record<string, unknown>, sub: string): string | null {
  const keys = Object.keys(map).sort((a, b) => b.replace("*", "").length - a.replace("*", "").length);
  for (const k of keys) {
    const m = match(k, sub);
    if (m === null) continue;
    const hit = resolveAll(files, pick(map[k]).flatMap(t => candidates(dir, t.replace("*", m))));
    if (hit) return hit;
  }
  return null;
}

/** A workspace package imported by name, with an optional subpath. */
function viaPackage(files: ReadonlySet<string>, pkg: PackageInfo, subpath: string): string | null {
  const exp = pkg.exports;
  if (exp !== undefined && exp !== null) {
    const map: Record<string, unknown> = typeof exp === "string" || Array.isArray(exp) || !Object.keys(exp as object).some(k => k.startsWith("."))
      ? { ".": exp } : exp as Record<string, unknown>;
    const hit = viaMap(files, pkg.dir, map, subpath ? `./${subpath}` : ".");
    if (hit) return hit;
  }
  if (subpath) return resolveAll(files, [join(pkg.dir, subpath), join(pkg.dir, "src", subpath), ...candidates(pkg.dir, subpath)]);
  return resolveAll(files, [pkg.source, pkg.module, pkg.main].filter((x): x is string => !!x).flatMap(t => candidates(pkg.dir, t))
    .concat([join(pkg.dir, "index"), join(pkg.dir, "src/index")]));
}

/** Resolves a non-relative specifier written in `importer` to a repository file, or null. */
export function resolveAlias(files: ReadonlySet<string>, config: AliasConfig, importer: string, spec: string): string | null {
  if (spec.startsWith("#")) {
    const pkg = nearest(config.packages, importer);
    const map = pkg?.imports;
    return pkg && map && typeof map === "object" ? viaMap(files, pkg.dir, map as Record<string, unknown>, spec) : null;
  }
  const ts = nearest(config.tsconfigs, importer);
  if (ts) {
    const keys = Object.keys(ts.paths).sort((a, b) => b.replace("*", "").length - a.replace("*", "").length);
    for (const k of keys) {
      const m = match(k, spec);
      if (m === null) continue;
      const hit = resolveAll(files, ts.paths[k].map(t => join(ts.base, t.replace("*", m))));
      if (hit) return hit;
    }
  }
  const owner = config.packages.filter(p => p.name && (spec === p.name || spec.startsWith(`${p.name}/`)))
    .sort((a, b) => b.name!.length - a.name!.length)[0];
  return owner ? viaPackage(files, owner, spec.slice(owner.name!.length + 1)) : null;
}

/**
 * The frozen file dependencies plus every non-relative specifier that `resolveAlias` maps to an analyzable file. A superset
 * of `fileDependencies(graph).edges` by construction: frozen edges are never removed.
 */
export function fileDependenciesWithAliases(graph: SnapshotGraph, config: AliasConfig) {
  const frozen = fileDependencies(graph);
  const set = new Set(frozen.files);
  const key = (s: string, t: string) => `${s}\u0000${t}`;
  const seen = new Set(frozen.edges.map(e => key(e.source, e.target)));
  const edges = [...frozen.edges];
  for (const e of graph.edges) {
    if (!set.has(e.source) || e.target.startsWith(".") || set.has(e.target) || /^[a-z]:|^\//i.test(e.target)) continue;
    const target = resolveAlias(set, config, e.source, e.target);
    if (!target || target === e.source || seen.has(key(e.source, target))) continue;
    seen.add(key(e.source, target));
    edges.push({ source: e.source, target, kind: "imports" as const });
  }
  return { files: frozen.files, edges: edges.sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target)) };
}

/** Parses JSON with comments and trailing commas (tsconfig), keeping `//` inside strings. */
export function parseJsonc(text: string): unknown {
  let out = "", inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inStr) { out += c; if (c === "\\") out += text[++i] ?? ""; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; out += "\n"; continue; }
    if (c === "/" && text[i + 1] === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++; i++; continue; }
    out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

/**
 * The alias configuration of a checkout from its file list and a reader, so mining (from disk) and the evaluation scripts
 * (from `git show <commit>:<path>`) build it the same way. Follows relative `extends` of tsconfig files up to five levels.
 * Files under node_modules are ignored.
 */
export function aliasConfigFrom(listed: string[], read: (rel: string) => string | null): AliasConfig {
  const files = listed.filter(f => f && !f.includes("node_modules/"));
  const has = new Set(files);
  const json = (rel: string): Record<string, unknown> | null => {
    if (!has.has(rel)) return null;
    try { const text = read(rel); return text === null ? null : (parseJsonc(text) as Record<string, unknown>); } catch { return null; }
  };
  const dirOf = (f: string) => { const i = f.lastIndexOf("/"); return i < 0 ? "" : f.slice(0, i); };
  const tsPaths = (rel: string, depth = 0): { base: string; paths: Record<string, string[]> } | null => {
    const j = json(rel);
    if (!j || depth > 5) return null;
    const dir = dirOf(rel);
    const co = (j.compilerOptions ?? {}) as { paths?: Record<string, string[]>; baseUrl?: string };
    if (co.paths) return { base: join(dir, co.baseUrl ?? "."), paths: co.paths };
    const ext = typeof j.extends === "string" && j.extends.startsWith(".") ? join(dir, j.extends) : null;
    return ext ? tsPaths(ext.endsWith(".json") ? ext : `${ext}.json`, depth + 1) : null;
  };
  const base = (f: string) => f.slice(f.lastIndexOf("/") + 1);
  const tsconfigs = files.filter(f => base(f) === "tsconfig.json").flatMap(f => { const p = tsPaths(f); return p ? [{ dir: dirOf(f), ...p }] : []; });
  const packages = files.filter(f => base(f) === "package.json").flatMap(f => {
    const j = json(f);
    if (!j) return [];
    return [{ dir: dirOf(f), name: j.name as string | undefined, imports: j.imports, exports: j.exports,
      main: j.main as string | undefined, module: j.module as string | undefined, source: j.source as string | undefined }];
  });
  return { tsconfigs, packages };
}

/** Folders of the repository's own named packages below the root: the workspace packages of a monorepo. */
export function workspacePackageDirs(config: AliasConfig): string[] {
  return [...new Set(config.packages.filter(p => p.name && p.dir !== "").map(p => p.dir))].sort();
}

/**
 * Rewrites the targets of graph edges that only an alias resolves into the repository file they name, so the stored graph
 * needs no configuration later: buildView.fileDependencies then resolves them like any other path. Edges that already
 * resolve, or that name npm packages, are left as they are.
 */
export function resolveGraphAliases<E extends { source: string; target: string }>(files: ReadonlySet<string>, config: AliasConfig, edges: E[]): { edges: E[]; resolved: number } {
  let resolved = 0;
  const out = edges.map(e => {
    if (!files.has(e.source) || resolveImportTarget(files, e.target) || /^[a-z]:|^\//i.test(e.target)) return e;
    const hit = resolveAlias(files, config, e.source, e.target);
    if (!hit || hit === e.source) return e;
    resolved++;
    return { ...e, target: hit };
  });
  return { edges: out, resolved };
}
