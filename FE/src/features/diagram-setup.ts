import { apiRequest } from '../api/client.ts';
import { TEMPLATES, templateDiagram, type DiagramContent, type TemplateKey } from './component-diagram.ts';
import type { Component, Rule } from './workspace-sync.ts';

// Setting up the component diagram without filling in forms: start from the folders of the code or from a template whose
// layers are found in the repository, then decide arrow by arrow what is allowed. Pure (fetchCode aside), tested under
// Node. Which file belongs to which component, and which arrows the code has, follow the server's conformance check
// (BE domain/architecture/conformance.ts); a test compares the two. Nothing here is saved until the manager saves it.

/** The files of the newest mined commit and who imports whom (indexes into `files`): what the conformance check reads. */
export interface Code { hash: string; files: string[]; imports: [number, number][] }

export function parseCode(raw: any): Code | null {
  if (!raw || !Array.isArray(raw.files) || !Array.isArray(raw.imports)) return null;
  const files: string[] = raw.files.map((f: unknown) => (typeof f === 'string' ? f : ''));
  const known = (i: unknown) => Number.isInteger(i) && !!files[i as number];
  const imports = raw.imports.filter((e: unknown): e is [number, number] => Array.isArray(e) && known(e[0]) && known(e[1]));
  return { hash: typeof raw.hash === 'string' ? raw.hash : '', files, imports };
}

/** Null when nothing is mined yet. */
export async function fetchCode(projectId: string, signal?: AbortSignal): Promise<Code | null> {
  const body = await apiRequest<{ data?: { code?: unknown } }>(`/projects/${encodeURIComponent(projectId)}/conformance/code`, { signal });
  return parseCode(body?.data?.code);
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export const arrowKey = (source: string, target: string) => `${source}\u0000${target}`;

// ── Which component a file belongs to, and the arrows of the code ───────────────────────────────────────────────────

type Mapped = Pick<Component, 'id' | 'pathPrefixes'>;

/** The component with the longest path prefix holding `file` (whole path segments); null when none does. */
export function componentOf(file: string, components: readonly Mapped[]): string | null {
  let best: { id: string; length: number } | null = null;
  for (const c of components) for (const p of c.pathPrefixes ?? []) {
    if (!p || (file !== p && !file.startsWith(`${p}/`))) continue;
    if (!best || p.length > best.length || (p.length === best.length && byText(c.id, best.id) < 0)) best = { id: c.id, length: p.length };
  }
  return best?.id ?? null;
}

export interface CodeArrow { source: string; target: string; count: number; /** One import behind it, as an example. */ example: { from: string; to: string } }

/** The dependencies between components the code has, with how many imports make each. */
export function arrowsInCode(code: Code, components: readonly Mapped[]): CodeArrow[] {
  const owner = code.files.map(f => componentOf(f, components));
  const arrows = new Map<string, CodeArrow>();
  for (const [from, to] of code.imports) {
    const source = owner[from], target = owner[to];
    if (!source || !target || source === target) continue;
    const key = arrowKey(source, target);
    const arrow = arrows.get(key);
    if (arrow) arrow.count++;
    else arrows.set(key, { source, target, count: 1, example: { from: code.files[from], to: code.files[to] } });
  }
  return [...arrows.values()].sort((a, b) => b.count - a.count || byText(a.source, b.source) || byText(a.target, b.target));
}

// ── Folders ─────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Folder { path: string; name: string; files: string[]; children: Map<string, Folder>; count: number }

function tree(files: readonly string[]): Folder {
  const root: Folder = { path: '', name: '', files: [], children: new Map(), count: 0 };
  for (const file of [...files].sort(byText)) {
    let at = root;
    at.count++;
    const parts = file.split('/');
    for (const name of parts.slice(0, -1)) {
      let next = at.children.get(name);
      if (!next) at.children.set(name, next = { path: at.path ? `${at.path}/${name}` : name, name, files: [], children: new Map(), count: 0 });
      at = next;
      at.count++;
    }
    at.files.push(file);
  }
  return root;
}
const childrenOf = (f: Folder) => [...f.children.values()].sort((a, b) => b.count - a.count || byText(a.path, b.path));

/** Files no component covers, as the folder (or the loose files) to hand to a component. */
export interface LooseFolder { path: string; files: number; prefixes: string[] }

/** How many files the diagram covers, and the folders it leaves out, largest first. */
export function coverage(files: readonly string[], components: readonly Mapped[]): { total: number; mapped: number; loose: LooseFolder[] } {
  const free = files.filter(f => !componentOf(f, components));
  const freeSet = new Set(free);
  const loose: LooseFolder[] = [];
  const visit = (folder: Folder) => {
    const inFree = folder.files.filter(f => freeSet.has(f));
    const wholly = folder.path !== '' && countFree(folder, freeSet) === folder.count;
    // A folder that holds a large part of the repository says little: its subfolders are offered instead.
    if (wholly && (folder.children.size === 0 || folder.count <= Math.max(5, files.length / 4))) { loose.push({ path: folder.path, files: folder.count, prefixes: [folder.path] }); return; }
    if (inFree.length) loose.push(folder.path ? { path: folder.path, files: inFree.length, prefixes: [folder.path] } : { path: '', files: inFree.length, prefixes: inFree.slice(0, 50) });
    for (const child of folder.children.values()) if (countFree(child, freeSet)) visit(child);
  };
  visit(tree(files));
  return { total: files.length, mapped: files.length - free.length, loose: loose.sort((a, b) => b.files - a.files || byText(a.path, b.path)) };
}
function countFree(folder: Folder, free: ReadonlySet<string>): number {
  let n = folder.files.filter(f => free.has(f)).length;
  for (const child of folder.children.values()) n += countFree(child, free);
  return n;
}

// ── Start from the code ─────────────────────────────────────────────────────────────────────────────────────────────

export type Detail = 'few' | 'medium' | 'many';
export const DETAIL_BOXES: Record<Detail, number> = { few: 6, medium: 12, many: 20 };

const UI = /^(ui|web|views?|pages?|screens?|components?|frontend|fe|client|presentation|widgets?|app)$/i;
const DATA = /^(db|database|persistence|migrations?|dao|repositor(y|ies)|sql)$/i;
const kindOf = (name: string) => (UI.test(name) ? 'UI' : DATA.test(name) ? 'Database' : 'Service');

/**
 * The repository's folders as boxes, at most `boxes` of them. The box with the most files is opened first, again and
 * again, so a large folder never hides its layers in one box while small folders get boxes of their own. What a folder
 * holds beside the subfolders that got a box stays in a box named after it ("src (other)"); a handful of loose files
 * gets none and shows as not covered.
 */
export function codeDiagram(files: readonly string[], boxes: number, newId: () => string, other = 'other'): Component[] {
  const least = Math.max(3, Math.ceil(files.length / 100));
  interface Box { folder: Folder; files: number; rest: boolean }
  const top = childrenOf(tree(files));
  let open: Box[] = (top.some(f => f.count >= least) ? top.filter(f => f.count >= least) : top).slice(0, boxes).map(folder => ({ folder, files: folder.count, rest: false }));
  for (;;) {
    const box = open.filter(b => !b.rest && b.files > files.length / boxes).sort((a, b) => b.files - a.files || byText(a.folder.path, b.folder.path)).find(b => b.folder.children.size);
    if (!box) break;
    const room = boxes - (open.length - 1);
    const large = childrenOf(box.folder).filter(c => c.count >= least);
    let chosen = large.slice(0, room);
    const restOf = (list: Folder[]) => box.folder.count - list.reduce((n, c) => n + c.count, 0);
    if (restOf(chosen) >= least && chosen.length === room) chosen = chosen.slice(0, room - 1);
    // One subfolder and nothing beside it is the same box, one level down; otherwise a split has to separate something.
    const rest = restOf(chosen) >= least;
    if (!chosen.length || (chosen.length === 1 && large.length > 1)) { open = open.map(b => (b === box ? { ...b, rest: true } : b)); continue; }
    open = [...open.filter(b => b !== box), ...chosen.map(folder => ({ folder, files: folder.count, rest: false })), ...(rest ? [{ folder: box.folder, files: restOf(chosen), rest: true }] : [])];
  }
  const named = open.filter(b => b.files >= least || open.length === 1).sort((a, b) => b.files - a.files || byText(a.folder.path, b.folder.path));
  const list = named.length ? named : open;
  const opened = new Set(list.map(b => b.folder.path));
  const isRest = (b: Box) => b.rest && [...opened].some(p => p !== b.folder.path && p.startsWith(`${b.folder.path}/`));
  const names = shortNames(list.map(b => b.folder.path));
  return list.map((b, i) => ({
    id: newId(), name: isRest(b) ? `${names[i]} (${other})` : names[i], kind: kindOf(b.folder.name), description: '', pathPrefixes: [b.folder.path],
  }));
}

/**
 * The last folder of each path that says something ("BE/src" is BE, "com.acme.shop.billing/src/main" is billing), with
 * as many parents as it takes to tell them apart; the whole path when even that is not enough.
 */
function shortNames(paths: string[]): string[] {
  const parts = paths.map(p => {
    const all = p.split('/');
    let end = all.length;
    while (end > 1 && /^(src|lib|main|java|kotlin)$/.test(all[end - 1])) end--;
    return all.slice(0, end).map(s => (s.split('.').length > 2 ? s.slice(s.lastIndexOf('.') + 1) || s : s));
  });
  const depth = paths.map(() => 1);
  const name = (i: number) => parts[i].slice(-depth[i]).join('/');
  const clash = (i: number) => paths.some((_, j) => j !== i && name(j).toLowerCase() === name(i).toLowerCase());
  for (let changed = true; changed;) {
    const deeper = paths.map((_, i) => i).filter(i => clash(i) && depth[i] < parts[i].length);
    deeper.forEach(i => { depth[i]++; });
    changed = deeper.length > 0;
  }
  return paths.map((p, i) => (clash(i) ? p : name(i)).slice(-70));
}

// ── Start from a template ───────────────────────────────────────────────────────────────────────────────────────────

/** Folder names each layer of a template usually has. Only a suggestion: the manager sees and changes what was matched. */
const LAYER_FOLDERS: Record<Exclude<TemplateKey, 'modular-monolith'>, Record<string, string>> = {
  layered: {
    Presentation: 'presentation controller controllers routes router routers web ui view views page pages screen screens component components rest api handler handlers endpoint endpoints servlet servlets',
    'Business logic': 'service services business logic usecase usecases application domain core',
    'Data access': 'repository repositories dao daos data dal persistence infrastructure model models entity entities',
    Database: 'migration migrations schema database db sql',
  },
  clean: {
    Presentation: 'presentation controller controllers routes router routers web ui view views page pages component components api',
    Application: 'application usecase usecases interactor interactors service services',
    Domain: 'domain entity entities core',
    Infrastructure: 'infrastructure infra persistence repository repositories database db external gateway gateways',
  },
  hexagonal: {
    'Inbound adapters': 'in inbound driving primary web rest controller controllers cli presentation',
    'Application core': 'application domain core service services usecase usecases',
    Ports: 'port ports',
    'Outbound adapters': 'out outbound driven secondary persistence infrastructure messaging repository repositories',
  },
  mvc: {
    View: 'view views template templates page pages component components',
    Controller: 'controller controllers routes router routers',
    Model: 'model models entity entities',
    Database: 'migration migrations schema database db',
  },
};
/** Layers that live inside another layer's folder (application/port), so they are looked for there too. */
const INNER = new Set(['Ports']);
const MODULE_ROOTS = new Set(['modules', 'module', 'features', 'packages', 'domains', 'apps', 'services']);
const SHARED = new Set(['shared', 'common', 'kernel', 'sharedkernel', 'lib', 'libs', 'utils', 'core']);
const plain = (name: string) => name.toLowerCase().replace(/[-_. ]/g, '');

export interface TemplateMatch {
  key: TemplateKey;
  diagram: DiagramContent;
  /** Components that should have code (not a database or an external system), and how many of them were found. */
  layers: number;
  found: number;
  mapped: number;
  total: number;
}

/** A template with the folders of this repository already given to its layers, by their names. */
export function matchTemplate(key: TemplateKey, files: readonly string[], newId: () => string): TemplateMatch {
  const root = tree(files);
  const diagram = key === 'modular-monolith' ? modulesOf(root, newId) : layersOf(key, root, newId);
  const coded = diagram.components.filter(needsCode);
  const { mapped, total } = coverage(files, diagram.components);
  return { key, diagram, layers: coded.length, found: coded.filter(c => c.pathPrefixes.length).length, mapped, total };
}
/** Every template, the one whose layers are found best in this repository first. */
export function matchTemplates(files: readonly string[], newId: () => string): TemplateMatch[] {
  // Layers found (four or more count alike), less for the missing ones, times the share of the files they cover.
  const fit = (t: TemplateMatch) => (t.total && t.layers ? Math.min(t.found, 4) * (t.found / t.layers) * (t.mapped / t.total) : 0);
  return (Object.keys(TEMPLATES) as TemplateKey[]).map(key => matchTemplate(key, files, newId)).sort((a, b) => fit(b) - fit(a));
}

/** Enough of a match to point it out: a template that covers a small part of the code is no better than the others. */
export const isClose = (t: TemplateMatch) => t.found >= 2 && t.mapped >= t.total * 0.4;

/** Databases, queues and external systems usually have no files in the repository. */
export const needsCode = (c: Pick<Component, 'kind'>) => c.kind === 'UI' || c.kind === 'Service';

/** A folder of several projects, each with its own src (services/auth/src, services/web/src), is not one layer. */
const holdsProjects = (folder: Folder) => [...folder.children.values()].filter(c => c.children.has('src')).length >= 2;

function layersOf(key: Exclude<TemplateKey, 'modular-monolith'>, root: Folder, newId: () => string): DiagramContent {
  const layerOf = new Map(Object.entries(LAYER_FOLDERS[key]).flatMap(([layer, names]) => names.split(' ').map(n => [n, layer] as const)));
  const found = new Map<string, string[]>();
  const visit = (folder: Folder, inside: string | null) => {
    const layer = holdsProjects(folder) ? undefined : layerOf.get(plain(folder.name));
    const own = layer && (!inside || (INNER.has(layer) && layer !== inside)) ? layer : null;
    if (own) found.set(own, [...(found.get(own) ?? []), folder.path]);
    for (const child of folder.children.values()) visit(child, own ?? inside);
  };
  for (const child of root.children.values()) visit(child, null);
  const diagram = templateDiagram(key, newId);
  return { ...diagram, components: diagram.components.map(c => ({ ...c, pathPrefixes: (found.get(c.name) ?? []).slice(0, 50) })) };
}

/** One box per module folder of the repository, all allowed to use the shared one; the plain template when there are none. */
function modulesOf(root: Folder, newId: () => string): DiagramContent {
  let best: Folder | null = null;
  const visit = (folder: Folder) => {
    const modules = childrenOf(folder).length;
    if (MODULE_ROOTS.has(plain(folder.name)) && modules >= 2 && (!best || folder.count > best.count)) best = folder;
    folder.children.forEach(visit);
  };
  visit(root);
  if (!best) return templateDiagram('modular-monolith', newId);
  const home: Folder = best;
  const folders = childrenOf(home).slice(0, 12);
  const names = shortNames(folders.map(f => f.path));
  const shared: Folder | undefined = folders.find(f => SHARED.has(plain(f.name)));
  const beside = shared ? undefined : findShared(root, home);
  const text = TEMPLATES['modular-monolith'].components[2];
  const components: Component[] = folders.map((f, i) => ({ id: newId(), name: f === shared ? text[0] : names[i], kind: 'Service', description: f === shared ? text[2] : '', pathPrefixes: [f.path] }));
  if (beside) components.push({ id: newId(), name: text[0], kind: 'Service', description: text[2], pathPrefixes: [beside.path] });
  const kernel = components.find(c => c.name === text[0]);
  return { components, dependencies: kernel ? components.filter(c => c !== kernel).map(c => ({ id: newId(), source: c.id, target: kernel.id, label: 'uses' })) : [] };
}
function findShared(folder: Folder, home: Folder): Folder | undefined {
  for (const child of folder.children.values()) {
    if (child === home) continue;
    if (SHARED.has(plain(child.name)) && !home.path.startsWith(`${child.path}/`)) return child;
    const deeper = home.path.startsWith(`${child.path}/`) ? findShared(child, home) : undefined;
    if (deeper) return deeper;
  }
  return undefined;
}

// ── Deciding the arrows ─────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The arrows that close a circle: within each circle the one with the fewest imports is taken out until none is left.
 * Few imports against many the other way is what a slipped-in dependency looks like, so these are left to the manager
 * instead of being allowed with the rest. A hint, not a verdict.
 */
export function circleArrows(arrows: readonly Pick<CodeArrow, 'source' | 'target' | 'count'>[]): Set<string> {
  let left = [...arrows].sort((a, b) => a.count - b.count || byText(a.source, b.source) || byText(a.target, b.target));
  const out = new Set<string>();
  const reaches = (from: string, to: string) => {
    const seen = new Set([from]), todo = [from];
    while (todo.length) {
      const at = todo.pop()!;
      if (at === to) return true;
      for (const e of left) if (e.source === at && !seen.has(e.target)) { seen.add(e.target); todo.push(e.target); }
    }
    return false;
  };
  // Taking an arrow out never makes a new circle, so one pass from the weakest arrow up is enough.
  for (const e of [...left]) if (reaches(e.target, e.source)) { out.add(arrowKey(e.source, e.target)); left = left.filter(x => x !== e); }
  return out;
}

export type ArrowState = 'allowed' | 'forbidden' | 'undecided';
export interface ReviewedArrow extends CodeArrow { state: ArrowState; circle: boolean }

type Draft = DiagramContent;
/** The component a rule end names: its id, or its name ignoring case, as the server reads it. */
const ruleEnd = (value: string, components: readonly Component[]) =>
  components.find(c => c.id === value.trim())?.id ?? components.find(c => c.name.trim().toLowerCase() === value.trim().toLowerCase())?.id ?? null;
const forbids = (rule: Rule, source: string, target: string, components: readonly Component[]) =>
  rule.constraint === 'forbidden' && ruleEnd(rule.source, components) === source && ruleEnd(rule.target, components) === target;

/** Every arrow of the code with what the draft says about it; what needs a decision first. */
export function reviewArrows(code: Code, draft: Draft, rules: readonly Rule[]): ReviewedArrow[] {
  const arrows = arrowsInCode(code, draft.components);
  const circle = circleArrows(arrows);
  const declared = new Set(draft.dependencies.map(d => arrowKey(d.source, d.target)));
  const order: Record<ArrowState, number> = { undecided: 0, forbidden: 1, allowed: 2 };
  return arrows.map((a): ReviewedArrow => ({
    ...a, circle: circle.has(arrowKey(a.source, a.target)),
    state: rules.some(r => r.enabled && forbids(r, a.source, a.target, draft.components)) ? 'forbidden' : declared.has(arrowKey(a.source, a.target)) ? 'allowed' : 'undecided',
  })).sort((a, b) => order[a.state] - order[b.state] || Number(b.circle) - Number(a.circle) || b.count - a.count);
}

export interface Decided { draft: Draft; rules: Rule[] }

/** Draws the arrow. A rule that forbade it is switched off, or dropped when it was made here and never saved. */
export function allowArrow(draft: Draft, rules: readonly Rule[], saved: ReadonlySet<string>, source: string, target: string, newId: () => string): Decided {
  const has = draft.dependencies.some(d => d.source === source && d.target === target);
  return {
    draft: has ? draft : { ...draft, dependencies: [...draft.dependencies, { id: newId(), source, target, label: 'uses' }] },
    rules: rules.filter(r => saved.has(r.id) || !forbids(r, source, target, draft.components)).map(r => (r.enabled && forbids(r, source, target, draft.components) ? { ...r, enabled: false } : r)),
  };
}

/** Takes the arrow out of the diagram and forbids it with a rule, so the next commit that has it is an error. */
export function forbidArrow(draft: Draft, rules: readonly Rule[], source: string, target: string, newId: () => string, rationale: string): Decided {
  const existing = rules.find(r => forbids(r, source, target, draft.components));
  return {
    draft: { ...draft, dependencies: draft.dependencies.filter(d => d.source !== source || d.target !== target) },
    rules: existing ? rules.map(r => (r === existing ? { ...r, enabled: true } : r))
      : [...rules, { id: newId(), name: '', source, target, constraint: 'forbidden', severity: 'error', rationale, enabled: true }],
  };
}

/** Takes back what was decided about an arrow, either way: it is neither drawn nor forbidden, as if never touched. */
export function clearArrow(draft: Draft, rules: readonly Rule[], saved: ReadonlySet<string>, source: string, target: string): Decided {
  return {
    draft: { ...draft, dependencies: draft.dependencies.filter(d => d.source !== source || d.target !== target) },
    rules: allowArrow(draft, rules, saved, source, target, () => '').rules,
  };
}

/** Turns a drawn arrow round, for one pulled the wrong way; its label stays. An arrow already there that way is kept. */
export function reverseArrow(draft: Draft, rules: readonly Rule[], saved: ReadonlySet<string>, source: string, target: string, newId: () => string): Decided {
  const label = draft.dependencies.find(d => d.source === source && d.target === target)?.label;
  const had = draft.dependencies.some(d => d.source === target && d.target === source);
  const next = allowArrow({ ...draft, dependencies: draft.dependencies.filter(d => d.source !== source || d.target !== target) }, rules, saved, target, source, newId);
  return had || !label ? next : { ...next, draft: { ...next.draft, dependencies: next.draft.dependencies.map(d => (d.source === target && d.target === source ? { ...d, label } : d)) } };
}

/** Arrows a rule forbids that the code does not have today: drawn too, so forbidding one does not make it vanish. */
export function forbiddenAhead(draft: Draft, rules: readonly Rule[], arrows: readonly Pick<CodeArrow, 'source' | 'target'>[]): { source: string; target: string }[] {
  const seen = new Set(arrows.map(a => arrowKey(a.source, a.target)));
  return rules.flatMap(r => {
    const source = ruleEnd(r.source, draft.components), target = ruleEnd(r.target, draft.components);
    if (r.constraint !== 'forbidden' || !r.enabled || !source || !target || source === target || seen.has(arrowKey(source, target))) return [];
    seen.add(arrowKey(source, target));
    return [{ source, target }];
  });
}

/** Rules made here get their name when they are saved, from what the components are called by then; names stay unique. */
export function nameNewRules(rules: readonly Rule[], saved: ReadonlySet<string>, components: readonly Component[], name: (source: string, target: string) => string): Rule[] {
  const nameOf = (id: string) => components.find(c => c.id === id)?.name ?? '';
  const taken = new Set(rules.filter(r => saved.has(r.id)).map(r => r.name.toLowerCase()));
  return rules
    // A component removed since takes the unsaved rules about it along.
    .filter(r => saved.has(r.id) || (nameOf(r.source) && nameOf(r.target)))
    .map(r => {
      if (saved.has(r.id)) return r;
      const base = name(nameOf(r.source), nameOf(r.target)).slice(0, 94);
      let unique = base;
      for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${base} (${n})`;
      taken.add(unique.toLowerCase());
      return { ...r, name: unique };
    });
}

// ── Changing the boxes ──────────────────────────────────────────────────────────────────────────────────────────────

/** Gives folders to a component; another component that had exactly the same path loses it (one path, one component). */
export function giveFolders(components: readonly Component[], id: string, prefixes: readonly string[]): Component[] {
  return components.map(c => (c.id === id
    ? { ...c, pathPrefixes: [...new Set([...c.pathPrefixes, ...prefixes])].slice(0, 50) }
    : { ...c, pathPrefixes: c.pathPrefixes.filter(p => !prefixes.includes(p)) }));
}

/** Puts one box into another: its folders, arrows and rules follow. A forbidden arrow stays forbidden. */
export function mergeComponents(draft: Draft, rules: readonly Rule[], from: string, into: string): Decided {
  const move = (id: string) => (id === from ? into : id);
  const paths = draft.components.find(c => c.id === from)?.pathPrefixes ?? [];
  const seen = new Set<string>();
  const moved = rules.map(r => {
    const source = ruleEnd(r.source, draft.components) ?? r.source, target = ruleEnd(r.target, draft.components) ?? r.target;
    // A rule between the two boxes has nothing left to say; it stays as it was and shows as naming a removed component.
    return (source !== from && target !== from) || move(source) === move(target) ? r : { ...r, source: move(source), target: move(target) };
  });
  const components = giveFolders(draft.components.filter(c => c.id !== from), into, paths);
  const dependencies = draft.dependencies.map(d => ({ ...d, source: move(d.source), target: move(d.target) })).filter(d => {
    const key = arrowKey(d.source, d.target);
    if (d.source === d.target || seen.has(key) || moved.some(r => r.enabled && forbids(r, d.source, d.target, components))) return false;
    seen.add(key);
    return true;
  });
  return { draft: { components, dependencies }, rules: moved };
}

const ROWS = 4, COLUMNS = 4;
/** Places for the boxes: who depends on others above what they depend on, four to a row; arrows of a circle are ignored. */
export function layered(components: readonly Component[], arrows: readonly Pick<CodeArrow, 'source' | 'target' | 'count'>[]): Component[] {
  const circle = circleArrows(arrows);
  const down = arrows.filter(a => !circle.has(arrowKey(a.source, a.target)));
  const level = new Map(components.map(c => [c.id, 0]));
  for (let i = 0, moved = true; moved && i < components.length; i++) {
    moved = false;
    for (const a of down) if (level.get(a.target)! <= level.get(a.source)!) { level.set(a.target, level.get(a.source)! + 1); moved = true; }
  }
  const joined = new Set(arrows.flatMap(a => [a.source, a.target]));
  const last = Math.max(0, ...level.values());
  // Boxes nothing is joined to go last, below the others.
  const levelOf = (c: Component) => (joined.has(c.id) ? level.get(c.id)! : last + 1);
  const rows = Array.from({ length: last + 2 }, (_, l) => components.filter(c => levelOf(c) === l)).filter(r => r.length);
  // Many short rows would make a tall thin drawing with tiny text: the shortest neighbours share a row, in their order.
  while (rows.length > ROWS) {
    const sizes = rows.slice(1).map((r, i) => r.length + rows[i].length);
    const at = sizes.indexOf(Math.min(...sizes));
    if (sizes[at] > COLUMNS) break;
    rows.splice(at, 2, [...rows[at], ...rows[at + 1]]);
  }
  let y = 40;
  const placed = new Map<string, { x: number; y: number }>();
  for (const row of rows) {
    row.forEach((c, i) => placed.set(c.id, { x: 30 + (i % COLUMNS) * 250 + (Math.floor(i / COLUMNS) % 2) * 40, y: y + Math.floor(i / COLUMNS) * 140 }));
    y += Math.ceil(row.length / COLUMNS) * 140 + 20;
  }
  return components.map(c => ({ ...c, ...placed.get(c.id)! }));
}

/** A draft from the code: its boxes and every arrow the code has, except the ones that close a circle. */
export function startFromCode(code: Code, detail: Detail, newId: () => string, other?: string): DiagramContent {
  const boxes = codeDiagram(code.files, DETAIL_BOXES[detail], newId, other);
  const arrows = arrowsInCode(code, boxes);
  const circle = circleArrows(arrows);
  return {
    components: layered(boxes, arrows),
    dependencies: arrows.filter(a => !circle.has(arrowKey(a.source, a.target))).map(a => ({ id: newId(), source: a.source, target: a.target, label: 'uses' })),
  };
}
