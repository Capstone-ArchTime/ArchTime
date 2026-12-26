// Imports of a JavaScript/TypeScript repository that name a file of the same repository without a relative path:
//  - path aliases of the nearest tsconfig/jsconfig (`@/x`, `~/x`; tsPathAliases.ts);
//  - workspace packages of the repository (npm, Yarn and Bun `workspaces`, pnpm-workspace.yaml, lerna.json), by the name in
//    their package.json (`@acme/core`, `@acme/core/view`), read through `exports`, then `source`, `types`, `module` and
//    `main`. A package.json outside the workspaces (an example called `express`) never takes an import;
//  - `#name` entries of the nearest package.json's `imports`.
// Manifests usually point at build output that is not in a checkout (`dist/index.js`); the source file it is built from is
// looked for in `src` and in the package folder. Only files that exist are named: an import that fits none of these is a
// package from outside, and stays as written. Read as data; nothing is installed, built or run.
import path from 'node:path';
import { resolveImportTarget } from '../../domain/architecture/resolveImport.js';
import { readAliasSets, resolveAlias } from './tsPathAliases.js';

const p = path.posix;
const BUILD_OUTPUT = /^(dist|lib|build|out|output|esm|cjs|es|umd|types|typings|dist-[^/]+|lib-[^/]+)$/;

interface Manifest { dir: string; name: string | null; json: Record<string, unknown> }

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

/** The value of an `exports`/`imports` map for a key; a `*` in a pattern is put back into the paths it leads to. */
function mapped(map: Record<string, unknown>, key: string): string[] {
  if (key in map) return pathsOf(map[key]);
  const patterns = Object.keys(map).filter(k => k.includes('*')).sort((a, b) => b.indexOf('*') - a.indexOf('*'));
  for (const pattern of patterns) {
    const [head, tail] = pattern.split('*');
    if (key.length < head.length + tail.length || !key.startsWith(head) || !key.endsWith(tail)) continue;
    const star = key.slice(head.length, key.length - tail.length);
    return pathsOf(map[pattern]).map(t => t.replaceAll('*', star));
  }
  return [];
}

/** Whether a folder is one of the workspace folders a list of globs names (`packages/*`, `apps/**`, `!packages/old`). */
export function inWorkspace(globs: readonly string[], dir: string): boolean {
  const matches = (glob: string) => new RegExp(`^${glob.replace(/^\.?\//, '').replace(/\/$/, '').split(/(\*\*\/|\*\*|\*)/)
    .map(part => (part === '**/' ? '(?:.*/)?' : part === '**' ? '.*' : part === '*' ? '[^/]+' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`).test(dir);
  return globs.some(g => !g.startsWith('!') && matches(g)) && !globs.some(g => g.startsWith('!') && matches(g.slice(1)));
}

/** The `packages:` list of a pnpm-workspace.yaml, block or inline. */
export function pnpmPackages(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(l => /^packages\s*:/.test(l));
  if (at < 0) return [];
  const clean = (s: string) => s.replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2');
  const inline = /\[(.*)\]/.exec(lines[at]);
  if (inline) return inline[1].split(',').map(clean).filter(Boolean);
  const out: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = /^\s*-\s+(.+)$/.exec(line);
    if (!item) break;
    out.push(clean(item[1]));
  }
  return out;
}

export const isManifestFile = (file: string) => ['package.json', 'lerna.json', 'pnpm-workspace.yaml'].includes(p.basename(file));

export type PackageImportResolver = (from: string, spec: string) => string | null;

/**
 * `files`: the source files of the graph; `manifests`: texts of the package.json, lerna.json and pnpm-workspace.yaml files,
 * `configs`: of the tsconfig/jsconfig files, by repository path. A name two workspace packages share names neither.
 */
export function packageImportResolver(files: ReadonlySet<string>, manifests: ReadonlyMap<string, string>, configs: ReadonlyMap<string, string>): PackageImportResolver {
  const aliases = readAliasSets(configs);
  const packages: Manifest[] = [];
  const workspaces: { dir: string; globs: string[] }[] = [];
  for (const [file, text] of manifests) {
    const dir = p.dirname(file) === '.' ? '' : p.dirname(file);
    if (file.endsWith('.yaml')) { workspaces.push({ dir, globs: pnpmPackages(text) }); continue; }
    let json: unknown;
    try { json = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { continue; }
    if (!json || typeof json !== 'object' || Array.isArray(json)) continue;
    const record = json as Record<string, unknown>;
    const own = record.workspaces, listed = Array.isArray(own) ? own : (own as { packages?: unknown } | undefined)?.packages;
    const globs = p.basename(file) === 'lerna.json' ? record.packages : listed;
    if (Array.isArray(globs)) workspaces.push({ dir, globs: globs.filter((g): g is string => typeof g === 'string') });
    if (p.basename(file) === 'package.json') packages.push({ dir, name: typeof record.name === 'string' && record.name ? record.name : null, json: record });
  }
  packages.sort((a, b) => b.dir.length - a.dir.length || (a.dir < b.dir ? -1 : 1));
  const member = (dir: string) => workspaces.some(w => (w.dir === '' || dir.startsWith(`${w.dir}/`)) && inWorkspace(w.globs, w.dir ? dir.slice(w.dir.length + 1) : dir));
  const byName = new Map<string, Manifest | null>();
  for (const m of packages) if (m.name && member(m.dir)) byName.set(m.name, byName.has(m.name) ? null : m);

  const fileFor = (base: string) => {
    const clean = p.normalize(base).replace(/^\.\//, '');
    return clean.startsWith('..') ? null : resolveImportTarget(files, clean);
  };
  /** The source of a path written in a manifest: the path itself, or what it is built from. */
  const sourceOf = (dir: string, written: string): string | null => {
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
    const exported = m.json.exports;
    const key = sub ? `./${sub}` : '.';
    if (exported !== undefined && exported !== null) {
      const isMap = typeof exported === 'object' && !Array.isArray(exported) && Object.keys(exported).some(k => k.startsWith('.'));
      const hit = first(m.dir, isMap ? mapped(exported as Record<string, unknown>, key) : sub ? [] : pathsOf(exported));
      if (hit) return hit;
    }
    if (sub) return sourceOf(m.dir, sub);
    return first(m.dir, ['source', 'types', 'typings', 'module', 'main'].flatMap(k => (typeof m.json[k] === 'string' ? [m.json[k] as string] : [])))
      ?? first(m.dir, ['src/index', 'index']);
  };

  return (from, spec) => {
    if (!spec || spec.startsWith('.') || spec.startsWith('/')) return null;
    const alias = resolveAlias(aliases, from, spec, fileFor);
    if (alias) return alias;
    if (spec.startsWith('#')) {
      const owner = packages.find(m => m.dir === '' || from.startsWith(`${m.dir}/`));
      const map = owner?.json.imports;
      return owner && map && typeof map === 'object' ? first(owner.dir, mapped(map as Record<string, unknown>, spec)) : null;
    }
    const parts = spec.split('/');
    const size = spec.startsWith('@') ? 2 : 1;
    const owner = byName.get(parts.slice(0, size).join('/'));
    return owner ? inPackage(owner, parts.slice(size).join('/')) : null;
  };
}
