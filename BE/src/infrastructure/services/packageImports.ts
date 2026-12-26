// Imports of a JavaScript/TypeScript repository that name a file of the same repository without a relative path:
//  - path aliases of the nearest tsconfig/jsconfig (`@/x`, `~/x`; tsPathAliases.ts);
//  - workspace packages of the repository (npm, Yarn and Bun `workspaces`, pnpm-workspace.yaml, lerna.json), by the name in
//    their package.json (`@acme/core`, `@acme/core/view`), read through `exports`, then `source`, `types`, `module` and
//    `main`. A package.json outside the workspaces (an example called `express`) never takes an import, and one inside takes
//    those of its own workspace only;
//  - `#name` entries of the nearest package.json's `imports`.
// Manifests usually point at build output that is not in a checkout (`dist/index.js`); the source file it is built from is
// looked for in `src` and in the package folder. Only files that exist are named: an import that fits none of these is a
// package from outside, and stays as written. Read as data; nothing is installed, built or run.
import path from 'node:path';
import { resolveImportTarget } from '../../domain/architecture/resolveImport.js';
import { BUILT_IN, MAX_NAME, NameTable, filled, foldersAbove, limited, readAliasSets, resolveAlias } from './tsPathAliases.js';

const p = path.posix;
const BUILD_OUTPUT = /^(dist|lib|build|out|output|esm|cjs|es|umd|types|typings|dist-[^/]+|lib-[^/]+)$/;

interface Manifest { dir: string; json: Record<string, unknown>; exports: NameTable; imports: NameTable }

/** Conditions an ordinary import meets, the closest to the source first; others (`react-server`, `browser`...) come after. */
const CONDITIONS = ['source', 'types', 'import', 'module', 'default', 'require', 'node'];
const rank = (condition: string) => { const at = CONDITIONS.indexOf(condition); return at < 0 ? CONDITIONS.length : at; };

/** Every path a manifest value can lead to: a string, conditions (`import`, `types`...) or a list. */
function pathsOf(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object' || depth > 5) return [];
  const values = Array.isArray(value) ? value : Object.entries(value).sort((a, b) => rank(a[0]) - rank(b[0])).map(e => e[1]);
  return values.flatMap(v => pathsOf(v, depth + 1));
}

/** The entries of an `exports` or `imports` map. An `exports` without subpaths (`./x`) is what the package name alone gets. */
function namesOf(map: unknown): NameTable {
  const isMap = !!map && typeof map === 'object' && !Array.isArray(map) && Object.keys(map).some(k => /^[.#]/.test(k));
  return new NameTable((isMap ? Object.entries(map) : [['.', map] as const]).map(([key, value]) => [key, pathsOf(value)] as const));
}
/** What a name gets from such a map: the best entry decides alone. */
const mapped = (names: NameTable, key: string): string[] => { for (const { paths, star } of names.fitting(key)) return paths.map(t => filled(t, star)); return []; };

/**
 * Whether a folder fits a glob: `**` is any text, `**` before a slash also none, `*` one or more characters without a slash. It
 * keeps every position of the folder the glob can have reached and reads the folder once per part of the glob: manifests come from
 * the mined repository, and with a regular expression a short glob with many stars can take hours.
 */
function globMatches(glob: string, dir: string): boolean {
  let reached = new Uint8Array(dir.length + 1);
  reached[0] = 1;
  for (const part of glob.match(/\*\*\/|\*\*|\*|[^*]/g) ?? []) {
    const next = new Uint8Array(dir.length + 1);
    let open = false; // whether a star that started at an earlier position can still be running
    for (let i = 0; i <= dir.length; i++) {
      const here = reached[i] === 1, before = i > 0 ? dir[i - 1] : '';
      if (part === '*' && before === '/') open = false;
      if (part === '**' ? here || open : part === '**/' ? here || (open && before === '/') : part === '*' ? open : before === part && reached[i - 1] === 1) next[i] = 1;
      open ||= here;
    }
    reached = next;
  }
  return !!reached[dir.length];
}

/** What the globs of one repository may cost together, in characters compared; each part of a glob costs about 20 more. Far more
 *  than a real monorepo needs. */
const GLOB_STEPS = 1e8;

/**
 * Whether a folder is one of the workspace folders a list of globs names (`packages/*`, `apps/**`, `!packages/old`). `steps` is what
 * is left of the repository's limit; once it is used up no folder fits.
 */
export function inWorkspace(globs: readonly string[], dir: string, steps = { left: GLOB_STEPS }): boolean {
  let listed = false;
  for (const written of globs) {
    const not = written.startsWith('!') ? 1 : 0;
    if (!not && listed) continue;
    const glob = written.slice(not + (written.startsWith('./', not) ? 2 : written.startsWith('/', not) ? 1 : 0), written.endsWith('/') ? -1 : undefined);
    const star = glob.indexOf('*'), fits = star < 0 ? glob === dir : dir.startsWith(glob.slice(0, star));
    steps.left -= 20 + (star >= 0 && fits ? glob.length * (dir.length + 20) : 0);
    if (steps.left < 0) return false;
    if (!fits || (star >= 0 && !globMatches(glob, dir))) continue;
    if (not) return false;
    listed = true;
  }
  return listed;
}

/** An item of a YAML list without its comment (a `#` after a space) and its quotes. */
function yamlItem(text: string): string {
  let end = text.indexOf('#');
  while (end >= 0 && !/\s/.test(text[end - 1] ?? '')) end = text.indexOf('#', end + 1);
  return (end < 0 ? text : text.slice(0, end)).trim().replace(/^(['"])(.*)\1$/, '$2');
}

/** The `packages:` list of a pnpm-workspace.yaml, block or inline. */
export function pnpmPackages(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(l => /^packages\s*:/.test(l));
  if (at < 0) return [];
  const open = lines[at].indexOf('['), close = lines[at].lastIndexOf(']');
  if (open >= 0 && close > open) return lines[at].slice(open + 1, close).split(',').map(yamlItem).filter(Boolean);
  const out: string[] = [];
  for (const line of lines.slice(at + 1)) {
    const item = line.trim();
    if (!item || item.startsWith('#')) continue;
    if (!/^-\s/.test(item)) break;
    out.push(yamlItem(item.slice(1)));
  }
  return out.filter(Boolean);
}

export const isManifestFile = (file: string) => ['package.json', 'lerna.json', 'pnpm-workspace.yaml'].includes(p.basename(file));

export type PackageImportResolver = (from: string, spec: string) => string | null;

/**
 * `files`: the source files of the graph; `manifests`: texts of the package.json, lerna.json and pnpm-workspace.yaml files,
 * `configs`: of the tsconfig/jsconfig files, by repository path. A name two packages of a workspace share names neither.
 */
export function packageImportResolver(files: ReadonlySet<string>, manifests: ReadonlyMap<string, string>, configs: ReadonlyMap<string, string>): PackageImportResolver {
  const aliases = readAliasSets(configs);
  const packages = new Map<string, Manifest>(); // by folder, like the two below
  const workspaces = new Map<string, string[][]>();
  const declare = (dir: string, globs: string[]) => { workspaces.set(dir, [...(workspaces.get(dir) ?? []), globs]); };
  for (const [file, text] of manifests) {
    const dir = p.dirname(file) === '.' ? '' : p.dirname(file);
    if (file.endsWith('.yaml')) { declare(dir, pnpmPackages(text)); continue; }
    let json: unknown;
    try { json = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { continue; }
    if (!json || typeof json !== 'object' || Array.isArray(json)) continue;
    const record = json as Record<string, unknown>;
    const own = record.workspaces, listed = Array.isArray(own) ? own : (own as { packages?: unknown } | undefined)?.packages;
    const globs = p.basename(file) === 'lerna.json' ? record.packages : listed;
    if (Array.isArray(globs)) declare(dir, globs.filter((g): g is string => typeof g === 'string'));
    if (p.basename(file) === 'package.json') packages.set(dir, { dir, json: record, exports: namesOf(record.exports), imports: namesOf(record.imports) });
  }
  // The packages each workspace lists, by name. A package takes imports only from files below the folder that lists it: an
  // example with its own workspace may have a package named like one the repository gets from npm.
  const members = new Map<string, Map<string, Manifest | null>>();
  const steps = { left: GLOB_STEPS };
  for (const m of packages.values()) {
    const name = m.json.name;
    if (typeof name !== 'string' || !name) continue;
    for (const root of foldersAbove(m.dir)) {
      const dir = root ? m.dir.slice(root.length + 1) : m.dir;
      if (!workspaces.get(root)?.some(globs => inWorkspace(globs, dir, steps))) continue;
      const byName = members.get(root) ?? new Map<string, Manifest | null>();
      members.set(root, byName.set(name, byName.has(name) ? null : m));
    }
  }
  if (steps.left < 0) members.clear(); // not every package was looked at

  const fileFor = limited(base => (base.startsWith('..') ? null : resolveImportTarget(files, base)));
  /** The source of a path written in a manifest: the path itself, or what it is built from. */
  const sourceOf = (dir: string, written: string): string | null => {
    if (written.length > MAX_NAME) return null;
    const rel = p.normalize(written).replace(/^\.?\//, '');
    const direct = fileFor(p.join(dir, rel));
    if (direct) return direct;
    const bare = rel.replace(/(\.d)?\.[cm]?[jt]sx?$/, '');
    const parts = bare.split('/');
    let built = 0;
    while (built < parts.length - 1 && BUILD_OUTPUT.test(parts[built])) built++;
    const inner = parts.slice(built).join('/');
    for (const c of [bare, ...(built ? [`src/${inner}`, inner] : [`src/${bare}`])]) {
      const hit = fileFor(p.join(dir, c));
      if (hit) return hit;
    }
    return null;
  };
  const first = (dir: string, written: string[]): string | null => {
    for (const w of written) { const hit = sourceOf(dir, w); if (hit) return hit; }
    return null;
  };
  const inPackage = (m: Manifest, sub: string): string | null => {
    const exported = first(m.dir, mapped(m.exports, sub ? `./${sub}` : '.'));
    if (exported) return exported;
    if (sub) return sourceOf(m.dir, sub);
    return first(m.dir, ['source', 'types', 'typings', 'module', 'main'].flatMap(k => (typeof m.json[k] === 'string' ? [m.json[k] as string] : [])))
      ?? first(m.dir, ['src/index', 'index']);
  };

  return (from, spec) => {
    if (!spec || spec.length > MAX_NAME || spec.startsWith('.') || spec.startsWith('/')) return null;
    const alias = resolveAlias(aliases, from, spec, fileFor);
    if (alias) return alias;
    if (spec.startsWith('#')) {
      for (const dir of foldersAbove(from)) { const owner = packages.get(dir); if (owner) return first(dir, mapped(owner.imports, spec)); }
      return null;
    }
    if (BUILT_IN.has(spec)) return null;
    const parts = spec.split('/');
    const size = spec.startsWith('@') ? 2 : 1, name = parts.slice(0, size).join('/');
    for (const root of foldersAbove(from)) {
      const owner = members.get(root)?.get(name);
      if (owner !== undefined) return owner && inPackage(owner, parts.slice(size).join('/'));
    }
    return null;
  };
}
