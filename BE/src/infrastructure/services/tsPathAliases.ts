// Path aliases of tsconfig/jsconfig files (`baseUrl`, `paths`, relative `extends`), read as data and never run. Used by
// the C4 analysis (c4/sourceSignals.ts) and by mining (packageImports.ts), so both read an alias the same way. The texts come
// from the mined repository, so every step has a limit that no real project reaches.
import { builtinModules } from 'node:module';
import path from 'node:path';
import ts from 'typescript';

const p = path.posix;

/** Longest name or path looked up, most paths tried for one import, most configs read in one folder, longest chain of `extends`. */
export const MAX_NAME = 500;
const MAX_TRIES = 20, MAX_CONFIGS = 20, MAX_EXTENDS = 20;
/** `fileFor` for as many paths as the largest monorepos need (over a million); after that no file is found any more. */
export function limited(fileFor: (base: string) => string | null): (base: string) => string | null {
  let left = 3e8;
  return base => ((left -= base.length + 100) < 0 ? null : fileFor(base));
}

/** Modules of Node itself. `constants` is left out: nobody imports that one, and front-end code has folders of this name. */
export const BUILT_IN: ReadonlySet<string> = new Set(builtinModules.filter(name => name !== 'constants'));

/** The folders a file is in, the nearest first and the repository root ('') last. */
export function* foldersAbove(file: string): Generator<string> {
  for (let at = file.lastIndexOf('/'); at > 0; at = file.lastIndexOf('/', at - 1)) yield file.slice(0, at);
  yield '';
}

/** Names with at most one `*` (`@/*`, `./icons/*.js`) and the paths each leads to: tsconfig `paths`, `exports` and `imports`. */
export class NameTable {
  private readonly exact = new Map<string, string[]>();
  private readonly starred = new Map<string, { suffix: string; paths: string[] }[]>();
  /** Lengths of the texts before a `*`, the longest first. */
  private readonly lengths: number[];

  constructor(names: Iterable<readonly [string, readonly string[]]>) {
    for (const [name, written] of names) {
      const [prefix, suffix, more] = name.split('*', 3), paths = written.filter(t => t.length <= MAX_NAME).slice(0, MAX_TRIES);
      if (more !== undefined || name.length > MAX_NAME) continue;
      if (suffix === undefined) { this.exact.set(name, paths); continue; }
      const same = this.starred.get(prefix);
      if (!same) this.starred.set(prefix, [{ suffix, paths }]);
      else if (same.length < MAX_TRIES) same.push({ suffix, paths });
    }
    this.lengths = [...new Set([...this.starred.keys()].map(k => k.length))].sort((a, b) => b - a);
  }

  /**
   * The entries a name fits, the best first as in TypeScript: the exact name, then the longest text before the `*`. `start` is how
   * long that text is, `star` what the `*` of the paths stands for.
   */
  *fitting(name: string, shortest = 0): Generator<{ paths: readonly string[]; start: number; star: string }> {
    const exact = this.exact.get(name);
    if (exact) yield { paths: exact, start: name.length, star: '*' };
    for (const length of this.lengths) {
      if (length > name.length) continue;
      if (length < shortest) return;
      for (const { suffix, paths } of this.starred.get(name.slice(0, length)) ?? []) {
        if (name.length < length + suffix.length || !name.endsWith(suffix)) continue;
        yield { paths, start: length, star: name.slice(length, name.length - suffix.length) };
      }
    }
  }
}

/** A path of an entry with its `*` filled in. */
export const filled = (to: string, star: string) => to.replaceAll('*', () => star);

/** What one config says with all it extends: its aliases, the folder their paths start from, and its baseUrl. */
interface Aliases { names: NameTable | null; root: string; baseUrl: string | null }
interface Config extends Aliases { namesDir: string; complete: boolean; onlyRefers: boolean; references: string[] }
/**
 * By folder: the aliases its tsconfig.json or jsconfig.json decides on (null: the folder has neither), those of the configs
 * beside it, and whether the folders above are left out.
 */
export type AliasSets = ReadonlyMap<string, AliasSet>;
interface AliasSet { main: readonly Aliases[] | null; beside: readonly Aliases[]; ends: boolean }

export const isAliasConfig = (file: string) => /^(tsconfig[^/]*|jsconfig)\.json$/.test(p.basename(file));
const dirOf = (file: string) => (p.dirname(file) === '.' ? '' : p.dirname(file));
const under = (dir: string, written: string) => p.join(dir, written).replace(/^\.$/, '');

/** The aliases of the configs (text by repository path). */
export function readAliasSets(configs: ReadonlyMap<string, string>): AliasSets {
  const done = new Map<string, Config>();
  // Each config is read once and shares the names of the one it extends: a monorepo has hundreds that extend one long list.
  const read = (file: string, depth = 0): Config => {
    const known = done.get(file);
    if (known) return known;
    const dir = dirOf(file), config: Config = { names: null, namesDir: dir, root: dir, baseUrl: null, complete: depth < MAX_EXTENDS, onlyRefers: false, references: [] };
    if (!config.complete) return config;
    done.set(file, config); // before the parents are read, so a loop of `extends` ends
    let json: { extends?: unknown; files?: unknown; include?: unknown; references?: unknown; compilerOptions?: { baseUrl?: unknown; paths?: unknown } } | undefined;
    try { json = ts.parseConfigFileTextToJson(file, configs.get(file)!).config; } catch { /* nested so deep that the parser runs out of stack */ }
    if (!json || typeof json !== 'object') { config.complete = false; return config; }
    for (const parent of json.extends === undefined ? [] : [json.extends].flat()) {
      const base = typeof parent === 'string' && parent.startsWith('.') ? [parent, `${parent}.json`].map(f => under(dir, f)).find(f => configs.has(f)) : undefined;
      if (base === undefined) { config.complete = false; continue; }
      const { names, namesDir, baseUrl, complete } = read(base, depth + 1);
      if (names) Object.assign(config, { names, namesDir });
      config.baseUrl = baseUrl ?? config.baseUrl;
      config.complete &&= complete;
    }
    // As TypeScript does: own `paths` replace the extended ones as a whole, and start from the final baseUrl or, without one,
    // from the folder of the config they are written in.
    const { baseUrl, paths } = json.compilerOptions ?? {};
    if (typeof baseUrl === 'string') config.baseUrl = under(dir, baseUrl);
    if (paths && typeof paths === 'object') {
      config.names = new NameTable(Object.entries(paths).flatMap(([name, to]) => (Array.isArray(to) ? [[name, to.filter(t => typeof t === 'string')] as const] : [])));
      config.namesDir = dir;
    }
    config.root = config.baseUrl ?? config.namesDir;
    config.onlyRefers = Array.isArray(json.files) && !json.files.length && ![json.include ?? []].flat().length;
    if (Array.isArray(json.references)) config.references = json.references.flatMap(r => (typeof r?.path === 'string' ? [under(dir, r.path)] : []));
    return config;
  };

  const byDir = new Map<string, Set<string>>();
  for (const file of configs.keys()) byDir.set(dirOf(file), (byDir.get(dirOf(file)) ?? new Set()).add(file));
  const sets = new Map<string, AliasSet>();
  for (const [dir, files] of byDir) {
    const main = [p.join(dir, 'tsconfig.json'), p.join(dir, 'jsconfig.json')].find(f => files.has(f));
    // tsconfig.json decides, then the configs it references, then the others (`tsconfig.e2e.json`) for what neither can name. A
    // tsconfig.json that lists no files and only refers to others comes after those.
    const named = main ? read(main).references.filter(f => files.has(f)) : [];
    const deciding = new Set(main ? (read(main).onlyRefers ? [...named, main] : [main, ...named]) : []);
    const order = [...new Set([...deciding, ...files])].slice(0, MAX_CONFIGS), seen: Aliases[] = [];
    const aliasesOf = (list: string[]) => list.flatMap(f => {
      const { names, root, baseUrl } = read(f);
      if ((!names && baseUrl === null) || seen.some(a => a.names === names && a.root === root && a.baseUrl === baseUrl)) return [];
      seen.push({ names, root, baseUrl });
      return seen.slice(-1);
    });
    const own = aliasesOf(order.filter(f => deciding.has(f))), beside = aliasesOf(order.filter(f => !deciding.has(f)));
    // A folder whose main config names no alias still ends the search, as TypeScript looks no further up. Unless it, or a
    // config it only refers to, extends one that is not in the repository: then its aliases are not known, and those further up
    // are the best guess.
    const known = (f: string) => { const c = read(f); return c.complete || !!c.names || c.baseUrl !== null; };
    const ends = !!main && [main, ...(read(main).onlyRefers && !read(main).names ? named : [])].every(known);
    if (ends || own.length || beside.length) sets.set(dir, { main: main ? own : null, beside, ends });
  }
  return sets;
}

/** How many folders two files have in common, counted from the repository root. */
const sharedFolders = (a: string, b: string) => {
  const x = a.split('/'), y = b.split('/');
  let n = 0;
  while (n < x.length - 1 && n < y.length - 1 && x[n] === y[n]) n++;
  return n;
};

/** The repository file a non-relative specifier names through the aliases nearest above `from`; null when none does. */
export function resolveAlias(sets: AliasSets, from: string, spec: string, fileFor: (base: string) => string | null): string | null {
  if (spec.length > MAX_NAME) return null;
  // `crypto` is Node's own module also where baseUrl or `*` leads to a folder of that name; only an alias that names it wins.
  const builtIn = BUILT_IN.has(spec);
  const near = (root: string, to: string) => sharedFolders(from, p.join(root, `${to.split('*', 1)[0]}x`));
  let tries = MAX_TRIES, asked = 0, missed: { root: string; to: string }[] = [];
  /** Only a path to a folder that has `least` folders in common with the importing file counts. `missed`: paths without a file. */
  const ask = ({ names, root, baseUrl }: Aliases, least = 0): string | null => {
    if (++asked > 2 * MAX_CONFIGS) return null; // over all folders above the file together
    for (const { paths, start, star } of names?.fitting(spec, builtIn ? 1 : 0) ?? []) for (const to of paths) {
      if (tries-- <= 0) return null;
      const hit = !least || near(root, to) >= least ? fileFor(p.join(root, filled(to, star))) : null;
      if (hit) return hit;
      if (start) missed.push({ root, to });
    }
    return baseUrl !== null && !builtIn && (!least || near(baseUrl, '*') >= least) ? fileFor(p.join(baseUrl, spec)) : null;
  };
  let aside: readonly Aliases[] | null = null;
  for (const dir of foldersAbove(from)) {
    const set = sets.get(dir);
    if (!set) continue;
    // A folder with only a tsconfig.build.json is still under the tsconfig.json above it, so that one is asked first.
    if (!set.main) { aside ??= set.beside; continue; }
    missed = [];
    for (const aliases of set.main) { const hit = ask(aliases); if (hit) return hit; }
    // When tsconfig.json has the name and leads to the part of its folder the importing file is in (`./src/*`, a file in `src`),
    // it means a file the graph does not hold, not one of that name in `e2e`: a config beside it must lead nearer to the file.
    const named = missed.length > 0;
    const beside = aside ? [] : set.beside, nearest = beside.length ? Math.max(0, ...missed.map(m => near(m.root, m.to))) : 0;
    const least = nearest > sharedFolders(from, `${dir}/`) ? nearest + 1 : 0;
    for (const aliases of beside) { const hit = ask(aliases, least); if (hit) return hit; }
    // A name this folder defines itself is not one of the same name further up, also when its file is not in the graph.
    if (set.ends || named) break;
  }
  for (const aliases of aside ?? []) { const hit = ask(aliases); if (hit) return hit; }
  return null;
}
