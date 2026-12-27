import type { Suitability } from './architecture/overview';
import type { MonthCount } from './mining-coverage';

// The repository at a glance, as the last scan recorded it (BE/src/domain/mining/repositoryOverview.ts).

export type TechnologyKind = 'framework' | 'data' | 'testing' | 'tooling';
export const TECHNOLOGY_KINDS: readonly TechnologyKind[] = ['framework', 'data', 'testing', 'tooling'];
export interface RepositoryOverview {
  languages: { language: string; bytes: number; files: number }[];
  files: number; bytes: number;
  technologies: { name: string; kind: TechnologyKind }[];
  /** SPDX id, "other" for a licence file not recognised, null without one. */
  license: string | null;
  about: { text: string; from: string } | null;
  contributors: { count: number; top: { name: string; commits: number }[] };
  tags: number;
  latestTag: { name: string; date: string | null } | null;
  branch: string | null;
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const list = (v: unknown) => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') as Record<string, unknown>[] : []);

/** Null before a scan recorded it (workspaces scanned by an older version). */
export function parseRepositoryOverview(value: unknown): RepositoryOverview | null {
  const v = value as Record<string, unknown> | null | undefined;
  if (!v || typeof v !== 'object' || !Array.isArray(v.languages)) return null;
  const people = (v.contributors ?? {}) as Record<string, unknown>, tag = (v.latestTag ?? {}) as Record<string, unknown>, tagName = text(tag.name);
  const about = (v.about ?? {}) as Record<string, unknown>, aboutText = text(about.text);
  return {
    languages: list(v.languages).flatMap(l => { const language = text(l.language); return language && count(l.bytes) ? [{ language, bytes: count(l.bytes), files: count(l.files) }] : []; }),
    files: count(v.files), bytes: count(v.bytes),
    technologies: list(v.technologies).flatMap(t => { const name = text(t.name); return name && TECHNOLOGY_KINDS.includes(t.kind as TechnologyKind) ? [{ name, kind: t.kind as TechnologyKind }] : []; }),
    license: text(v.license), about: aboutText ? { text: aboutText, from: text(about.from) ?? 'README' } : null,
    contributors: { count: count(people.count), top: list(people.top).flatMap(p => { const name = text(p.name); return name ? [{ name, commits: count(p.commits) }] : []; }) },
    tags: count(v.tags), latestTag: tagName ? { name: tagName, date: typeof tag.date === 'string' && Number.isFinite(Date.parse(tag.date)) ? tag.date : null } : null,
    branch: text(v.branch),
  };
}

/** The colours GitHub gives these languages, which many readers already know; the name and share always stand beside them. */
const COLORS: Record<string, string> = {
  TypeScript: '#3178c6', JavaScript: '#f1e05a', Java: '#b07219', Kotlin: '#a97bff', Scala: '#c22d40', Groovy: '#4298b8', Gradle: '#02303a',
  'C#': '#178600', 'Visual Basic': '#945db7', 'F#': '#b845fc', Python: '#3572a5', Go: '#00add8', Ruby: '#701516', PHP: '#4f5d95', Rust: '#dea584', Swift: '#f05138', Dart: '#00b4ab',
  C: '#555555', 'C++': '#f34b7d', 'C/C++': '#f34b7d', 'Objective-C': '#438eff', Lua: '#000080', R: '#198ce7', Elixir: '#6e4a7e',
  HTML: '#e34c26', CSS: '#663399', SCSS: '#c6538c', Sass: '#a53b70', Less: '#1d365d', Vue: '#41b883', Svelte: '#ff3e00', Astro: '#ff5a03',
  Shell: '#89e051', PowerShell: '#012456', Batchfile: '#c1f12e', SQL: '#e38c00', HCL: '#844fba', Dockerfile: '#384d54',
};
const NEUTRAL = 'var(--at-line-strong)';

export interface LanguageShare {
  /** Null for the small ones taken together. */
  language: string | null;
  /** 0–1; the shares add up to 1. */
  share: number; bytes: number; files: number; color: string;
}
const NAMED = 6, SMALL = 0.01;

/**
 * The languages of the bar: up to six of at least 1 %, the rest together. By the size of the files; a workspace whose
 * last scan did not record sizes is measured by its number of source files (`by: 'files'`).
 */
export function languageShares(overview: RepositoryOverview | null, suitability: Pick<Suitability, 'languages'> | null): { by: 'size' | 'files'; rows: LanguageShare[] } {
  const by = overview ? 'size' : 'files';
  const all = overview ? overview.languages : (suitability?.languages ?? []).map(l => ({ language: l.language, bytes: 0, files: l.files }));
  const weight = (l: { bytes: number; files: number }) => (by === 'size' ? l.bytes : l.files);
  const total = all.reduce((sum, l) => sum + weight(l), 0);
  if (!total) return { by, rows: [] };
  const sorted = [...all].sort((a, b) => weight(b) - weight(a));
  const named = sorted.filter((l, i) => i < NAMED && weight(l) / total >= SMALL), rest = sorted.slice(named.length);
  const row = (language: string | null, ls: typeof all): LanguageShare => ({
    language, share: ls.reduce((s, l) => s + weight(l), 0) / total, bytes: ls.reduce((s, l) => s + l.bytes, 0), files: ls.reduce((s, l) => s + l.files, 0),
    color: (language && COLORS[language]) || NEUTRAL,
  });
  return { by, rows: [...named.map(l => row(l.language, [l])), ...(rest.length ? [row(rest.length === 1 ? rest[0].language : null, rest)] : [])] };
}

/** Commits per month for the last `months` months of the repository's life, with the quiet months in between. */
export function recentMonths(monthly: readonly MonthCount[], months = 12): MonthCount[] {
  const known = new Map(monthly.filter(m => /^\d{4}-\d{2}$/.test(m.month)).map(m => [m.month, m.commits]));
  const all = [...known.keys()].sort();
  if (!all.length) return [];
  const out: MonthCount[] = [];
  let [year, month] = all[all.length - 1].split('-').map(Number);
  while (out.length < months) {
    const key = `${year}-${String(month).padStart(2, '0')}`;
    out.unshift({ month: key, commits: known.get(key) ?? 0 });
    if (key <= all[0]) break;
    month -= 1; if (!month) { month = 12; year -= 1; }
  }
  return out;
}
