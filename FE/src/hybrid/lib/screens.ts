// The screens of an application, read as a picture: what each one does by itself, what a person does on it, and which
// part of the server that reaches. Pure. Everything comes from the screen analysis (ScreenView): nothing is named, joined
// or left out that the evidence does not say, and what is left out of the drawing is counted.
import type { Screen, ScreenAction, ScreenCall, ScreenSite, ScreenView } from '../../features/c4/screens.ts';
import { fold, humanize, resourceOf, verbOf, type FeatureVerb } from '../../features/c4/story.ts';

/** One component shown at one or more addresses. */
export interface Page { id: string; name: string; /** Two pages would read the same: the address sets them apart. */ twin: boolean; area: string; screens: Screen[]; main: Screen }
export interface Area { id: string; name: string; pages: Page[] }

const siteOf = (a: ScreenSite) => `${a.file}:${a.line}:${a.name}`;
const pageOf = (s: Screen) => `${s.file}#${s.name}`;
const statics = (path: string) => path.split('/').filter(s => s && s !== 'api' && !/^[:{*]/.test(s) && !/^v\d+$/i.test(s));
export const requestOf = (c: Pick<ScreenCall, 'method' | 'endpoint'>) => `${c.method} ${c.endpoint}`;

/**
 * The code places every page carries (the menu, the bell): on more than a third of the pages, and on more than three. One
 * component at two addresses is one page.
 */
export function frameOf(view: Pick<ScreenView, 'screens'>): Set<string> {
  const on = new Map<string, Set<string>>();
  for (const s of view.screens) for (const a of s.actions) { const k = siteOf(a); on.set(k, (on.get(k) ?? new Set()).add(pageOf(s))); }
  const pages = new Set(view.screens.map(pageOf)).size;
  return new Set([...on].filter(([, p]) => p.size > Math.max(3, pages / 3)).map(([k]) => k));
}

export interface Job {
  /** Of its first action: what the address names. */
  id: string; ids: string[];
  kind: 'auto' | 'does';
  action: ScreenAction;
  /** Each request once. */
  calls: ScreenCall[];
  parts: string[];
}
/** What a set of requests is about, by the words of their paths. */
export interface Part { id: string; name: string; path: string; requests: string[] }
export interface Board {
  auto: Job[]; does: Job[]; parts: Part[];
  /** Own actions the analysis found no request for, and those that only go to another page. */
  quiet: ScreenAction[]; goes: ScreenAction[];
  /** Of the frame every page carries. */
  frame: ScreenAction[];
  incomplete: boolean;
}

/** Requests of more than this many kinds under one word are told apart by the next word of their path. */
const CROWD = 4;
/** The requests by subject. A word that only one request has stays with the subject above it. */
export function partsOf(requests: readonly string[]): Part[] {
  const out: Part[] = [];
  const split = (list: string[], depth: number, prefix: string[]) => {
    const by = new Map<string, string[]>();
    for (const r of list) { const w = statics(r.slice(r.indexOf(' ') + 1))[depth] ?? ''; by.set(w, [...(by.get(w) ?? []), r]); }
    const rest = [...(by.get('') ?? [])], at = out.length;
    for (const [word, of] of by) {
      if (!word) continue;
      if (depth && of.length < 2) rest.push(...of);
      else if (of.length > CROWD && depth < 2) split(of, depth + 1, [...prefix, word]);
      else out.push({ id: [...prefix, word].join('/'), name: humanize(word), path: [...prefix, word].join('/'), requests: of });
    }
    // The subject itself stands before what is under it.
    if (rest.length) out.splice(at, 0, { id: prefix.join('/') || '/', name: prefix.length ? humanize(prefix[prefix.length - 1]) : '/', path: prefix.join('/'), requests: rest });
  };
  split([...new Set(requests)], 0, []);
  // Two subjects of one word ("projects" and "organizations/projects") say what they are under.
  const said = out.map(p => p.name);
  return out.map(p => said.filter(n => n === p.name).length > 1 && p.path.includes('/') ? { ...p, name: p.path.split('/').slice(-2).map(humanize).join(' · ') } : p);
}

/** The name an action has in the code, in words; none when only its event is known (an inline onClick). */
export function labelOf(a: Pick<ScreenAction, 'name' | 'labelSource' | 'kind'>): string | undefined {
  if (a.labelSource === 'text') return a.name;
  if (a.kind === 'effect' || /^(on[A-Z]|use[A-Z]|\(|to$|Link$|NavLink$)/.test(a.name)) return undefined;
  return humanize(a.labelSource === 'key' ? a.name.split('.').pop()! : a.name);
}
/** What a job asks of the server, each thing once; what changes something first. */
export function askedBy(calls: readonly ScreenCall[]): { verb: FeatureVerb; what: string; method: string; path: string }[] {
  const seen = new Set<string>();
  return calls.map(c => ({ verb: verbOf(c.method), what: resourceOf(c.endpoint), method: c.method, path: c.endpoint }))
    .sort((a, b) => Number(a.verb === 'load') - Number(b.verb === 'load')).filter(x => { const k = `${x.verb}|${x.what}`; return !seen.has(k) && !!seen.add(k); });
}

/** One screen, as what it does and what that reaches. */
export function boardOf(screen: Screen, frame: ReadonlySet<string>): Board {
  const own = screen.actions.filter(a => !frame.has(siteOf(a))), jobs = new Map<string, Job>();
  for (const a of own) {
    if (!a.calls.length) continue;
    const calls = [...new Map(a.calls.map(c => [requestOf(c), c])).values()], kind = a.kind === 'effect' ? 'auto' : 'does';
    const key = `${kind}|${labelOf(a) ?? ''}|${calls.map(requestOf).sort().join('|')}`, same = jobs.get(key);
    if (same) same.ids.push(a.id); else jobs.set(key, { id: a.id, ids: [a.id], kind, action: a, calls, parts: [] });
  }
  const found = partsOf([...jobs.values()].flatMap(j => j.calls.map(requestOf))), at = new Map(found.flatMap((p, i) => p.requests.map(r => [r, i] as const)));
  for (const j of jobs.values()) j.parts = [...new Set(j.calls.map(c => at.get(requestOf(c))!))].sort((a, b) => a - b).map(i => found[i].id);
  // Beside each other: the jobs that reach the same part, so that the lines cross as little as they can.
  const first = (j: Job) => found.findIndex(p => p.id === j.parts[0]), of = (kind: Job['kind']) => [...jobs.values()].filter(j => j.kind === kind).map((j, i) => ({ j, i })).sort((x, y) => first(x.j) - first(y.j) || x.i - y.i).map(x => x.j);
  return {
    auto: of('auto'), does: of('does'), parts: found, incomplete: screen.incomplete,
    quiet: own.filter(a => !a.calls.length && a.kind !== 'navigation'), goes: own.filter(a => !a.calls.length && a.kind === 'navigation'),
    frame: screen.actions.filter(a => frame.has(siteOf(a))),
  };
}
export const jobOf = (b: Board, actionId?: string) => actionId ? [...b.auto, ...b.does].find(j => j.ids.includes(actionId)) : undefined;

/** The screens by where their code is kept; where that says nothing, by the first word of their address. Never by a guess of what they are for. */
export function areasOf(view: Pick<ScreenView, 'screens'>): Area[] {
  const pages = new Map<string, Screen[]>();
  for (const s of view.screens) pages.set(pageOf(s), [...(pages.get(pageOf(s)) ?? []), s]);
  const names = new Map<string, number>();
  for (const list of pages.values()) names.set(list[0].name, (names.get(list[0].name) ?? 0) + 1);
  const dir = (s: Screen) => s.file.split('/').slice(0, -1), dirs = [...pages.values()].map(l => dir(l[0]));
  let base = dirs[0]?.length ?? 0;
  for (const d of dirs) { let i = 0; while (i < base && d[i] === dirs[0][i]) i++; base = i; }
  // A folder that holds the others ("pages") is where the rest is, not an area.
  const over = (d: string[]) => dirs.some(x => x.length > d.length && d.every((w, i) => x[i] === w));
  const folder = (s: Screen) => over(dir(s)) ? '' : dir(s).slice(base).pop() ?? '', word = (s: Screen) => statics(s.path)[0] ?? '';
  const several = (by: (s: Screen) => string) => { const n = new Map<string, number>(); for (const [l] of pages.values()) n.set(by(l), (n.get(by(l)) ?? 0) + 1); return [...n.values()].filter(x => x > 1).length > 1; };
  const by = several(folder) ? folder : word, areas = new Map<string, Page[]>();
  for (const [id, screens] of pages) {
    // The address with the most behind it speaks for the page; the longer one when they are alike.
    const calls = (s: Screen) => s.actions.reduce((n, a) => n + a.calls.length, 0), main = [...screens].sort((a, b) => calls(b) - calls(a) || b.path.length - a.path.length || a.path.localeCompare(b.path))[0];
    const area = by(main);
    areas.set(area, [...(areas.get(area) ?? []), { id, name: humanize(main.name), twin: names.get(main.name)! > 1, area, screens, main }]);
  }
  // An area of one page is no area.
  const loose = [...areas].filter(([k, l]) => !k || l.length < 2).flatMap(([, l]) => l), out = [...areas].filter(([k, l]) => k && l.length > 1).map(([k, l]) => ({ id: k, name: humanize(k), pages: l }));
  for (const a of out) a.pages.sort((x, y) => x.name.localeCompare(y.name));
  out.sort((a, b) => b.pages.length - a.pages.length || a.name.localeCompare(b.name));
  return loose.length ? [...out, { id: '', name: '', pages: loose.sort((x, y) => x.name.localeCompare(y.name)) }] : out;
}

/** The first word of the paths a board reaches: what the overview can be read by. */
export const topicsOf = (b: Board) => [...new Set([...b.auto, ...b.does].flatMap(j => j.calls.map(c => statics(c.endpoint)[0] ?? '')).filter(Boolean))];

/** Whether a page holds every word looked for, in its names, its addresses, its jobs or its requests. */
export function pageMatches(p: Page, b: Board, query: string, words = ''): boolean {
  const q = fold(query).split(/\s+/).filter(Boolean);
  if (!q.length) return true;
  const text = fold([words, p.name, p.main.name, ...p.screens.map(s => s.path), ...[...b.auto, ...b.does].flatMap(j => [j.action.name, labelOf(j.action) ?? '', ...j.calls.map(requestOf)])].join(' '));
  return q.every(w => text.includes(w));
}

export const ROW = 38, GAP = 8, HEAD = 34, BLOCK = 18;
/** Where each row and each part stands: rows of one height, the parts in their own order, spread beside them. */
export function layBoard(auto: readonly Job[], does: readonly Job[], parts: readonly Part[], tall = 58) {
  const rows = new Map<string, number>(); let y = 0;
  const heads: { kind: Job['kind']; y: number }[] = [];
  for (const [kind, list] of [['auto', auto], ['does', does]] as const) {
    if (!list.length) continue;
    if (y) y += BLOCK;
    heads.push({ kind, y }); y += HEAD;
    for (const j of list) { rows.set(j.id, y); y += ROW + GAP; }
  }
  const n = parts.length, height = Math.max(y - GAP, n * (tall + 14) - 14, 0), step = Math.max(tall + 14, Math.min(132, (height + 14) / Math.max(1, n))), top = Math.max(0, (height - step * (n - 1) - tall) / 2);
  return { rows, heads, parts: new Map(parts.map((p, i) => [p.id, top + i * step])), height, tall };
}
