// Path aliases of tsconfig/jsconfig files (`baseUrl`, `paths`, relative `extends`), read as data and never run. Used by
// the C4 analysis (c4/sourceSignals.ts) and by mining (packageImports.ts), so both read an alias the same way.
import path from 'node:path';
import ts from 'typescript';

const p = path.posix;

// Path aliases of one tsconfig/jsconfig folder ("@/*" -> "src/*", "@acme/*" -> "packages/*/src"), and its baseUrl. A name fits
// an alias when it starts with `prefix` and ends with `suffix`; what is between them replaces the `*` of a target.
export interface AliasSet { dir: string; baseUrl: string | null; paths: { prefix: string; suffix: string; targets: string[]; exact: boolean }[] }

export const isAliasConfig = (file: string) => /^(tsconfig[^/]*|jsconfig)\.json$/.test(p.basename(file));

/** The alias sets of the configs (text by repository path), the deepest folder first. */
export function readAliasSets(configs: ReadonlyMap<string, string>): AliasSet[] {
  const sets: AliasSet[] = [];
  const read = (file: string, text: string, depth: number, into?: AliasSet): void => {
    const parsed = ts.parseConfigFileTextToJson(file, text).config as { extends?: string; compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | undefined;
    if (!parsed) return;
    const dir = p.dirname(file) === '.' ? '' : p.dirname(file);
    const set = into ?? { dir, baseUrl: null, paths: [] };
    if (typeof parsed.extends === 'string' && parsed.extends.startsWith('.') && depth < 3) {
      const base = p.normalize(p.join(dir, parsed.extends.endsWith('.json') ? parsed.extends : `${parsed.extends}.json`));
      const baseText = configs.get(base);
      if (baseText) read(base, baseText, depth + 1, set);
    }
    const opts = parsed.compilerOptions ?? {};
    if (typeof opts.baseUrl === 'string') set.baseUrl = p.normalize(p.join(dir, opts.baseUrl)).replace(/^\.$/, '');
    for (const [key, targets] of Object.entries(opts.paths ?? {})) {
      if (!Array.isArray(targets)) continue;
      const root = set.baseUrl ?? dir;
      const star = key.indexOf('*');
      set.paths.push({
        prefix: star < 0 ? key : key.slice(0, star), suffix: star < 0 ? '' : key.slice(star + 1), exact: star < 0,
        targets: targets.filter(t => typeof t === 'string').map(t => p.normalize(p.join(root, t))),
      });
    }
    if (!into && (set.paths.length || set.baseUrl !== null)) {
      const same = sets.find(a => a.dir === set.dir);
      if (same) { same.paths.push(...set.paths); same.baseUrl ??= set.baseUrl; } else sets.push(set);
    }
  };
  for (const [file, text] of configs) read(file, text, 0);
  // As TypeScript does: an exact name before a pattern, the longest prefix first.
  for (const set of sets) set.paths.sort((a, b) => Number(b.exact) - Number(a.exact) || b.prefix.length - a.prefix.length);
  return sets.sort((a, b) => b.dir.length - a.dir.length);
}

/** The repository file a non-relative specifier names through the aliases nearest above `from`; null when none does. */
export function resolveAlias(sets: readonly AliasSet[], from: string, spec: string, fileFor: (base: string) => string | null): string | null {
  const set = sets.find(a => a.dir === '' || from.startsWith(`${a.dir}/`));
  if (!set) return null;
  for (const alias of set.paths) {
    if (alias.exact ? spec !== alias.prefix : spec.length < alias.prefix.length + alias.suffix.length || !spec.startsWith(alias.prefix) || !spec.endsWith(alias.suffix)) continue;
    const star = spec.slice(alias.prefix.length, spec.length - alias.suffix.length);
    for (const t of alias.targets) { const hit = fileFor(alias.exact ? t : p.normalize(t.replace('*', () => star))); if (hit) return hit; }
  }
  if (set.baseUrl !== null) return fileFor(p.join(set.baseUrl, spec));
  return null;
}
