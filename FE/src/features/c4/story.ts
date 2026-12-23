// Feature Journey told as a story. Two pure pieces:
//
// - The feature catalog: what a newcomer can ask about, named from the evidence (a screen's component name, the label
//   of an action, the method and path of the request it sends). Only calls the screen analysis matched to one endpoint
//   are offered from a screen; every endpoint stays reachable on its own.
// - The scenes of a journey: the steps of one way through a Feature Flow (each an edge the server returned) grouped into
//   scenes a reader can follow. A scene only gathers consecutive steps of the same kind of code (at most three); the
//   steps, their edges and their basis stay in it, nothing is joined that the flow does not join, and the order is the
//   order of the calls along this way, not a claim about which call runs first at runtime.
import { isAsyncBoundary, type FeatureFlow, type FlowBasis, type FlowEdge, type FlowEntryPoint, type FlowNode } from './flow.ts';
import type { JourneyStep } from './journey.ts';
import type { ScreenView } from './screens.ts';

// ---- scenes ----

/** What a scene shows, which decides its picture: from the node's kind, then the role its folder gives it. */
export type SceneRole = 'screen' | 'trigger' | 'client' | 'request' | 'handler' | 'use-case' | 'callback' | 'service' | 'code' | 'data' | 'external' | 'async' | 'unresolved';
/** Where a scene sits: in the web application, on the server, or at the data and the systems outside. */
export type Lane = 'web' | 'server' | 'data';
/** Why a scene's reading is not certain; said at the scene it affects. */
export type Doubt = 'http-unverified' | 'http-candidate' | 'call-inferred' | 'call-ambiguous' | 'call-unknown'
  | 'node-inferred' | 'node-ambiguous' | 'callback' | 'async' | 'cut';
export interface Scene {
  index: number;
  role: SceneRole;
  lane: Lane;
  /** The journey's steps it gathers, in order: each keeps its node and the edge that reaches it. */
  steps: JourneyStep[];
  /** Index of its first and last step in the journey. */
  first: number;
  last: number;
  /** The weakest basis among its boxes and the edges that reach them. */
  basis: FlowBasis;
  doubts: Doubt[];
}

const RANK: Record<FlowBasis, number> = { FACT: 0, INFERENCE: 1, AMBIGUOUS: 2, UNKNOWN: 3 };
const weakest = (a: FlowBasis, b: FlowBasis) => (RANK[b] > RANK[a] ? b : a);
/** Kinds told one step per scene: each is a moment of its own (a page, a request, a read, a call outside). */
const ALONE = new Set<SceneRole>(['screen', 'trigger', 'request', 'data', 'external', 'async', 'unresolved', 'callback']);
const MAX_GROUPED = 3;

/** How long each scene stays when a journey plays by itself. */
export const SCENE_MS = 3400;
/** How long a journey of `n` scenes plays, in seconds: the last one is where it stops, not a wait. Said in fives. */
export const playSeconds = (n: number) => Math.max(5, Math.round((n - 1) * SCENE_MS / 5000) * 5);

/** The role of one step: its node's kind first; for code, a function handed in, then the role its folder suggests. */
export function stepRole(step: JourneyStep): SceneRole {
  const n = step.node;
  switch (n.kind) {
    case 'screen': return 'screen';
    case 'action': return 'trigger';
    case 'endpoint': return 'request';
    case 'handler': return 'handler';
    case 'model': case 'datastore': return 'data';
    case 'external': return 'external';
    case 'boundary': return 'async';
    case 'unresolved': return 'unresolved';
    default: break;
  }
  // The web application's own calls, added from the screen analysis (see fromScreen).
  if (n.id.startsWith('ui-')) return 'client';
  if (n.basis === 'AMBIGUOUS' || n.basis === 'UNKNOWN') return 'unresolved';
  if (n.name === '(anonymous)' || step.via?.timing === 'callback') return 'callback';
  switch (n.role) {
    case 'controller': return 'handler';
    case 'use-case': return 'use-case';
    case 'service': case 'repository': case 'gateway': return 'service';
    default: return 'code';
  }
}

export const laneOf = (role: SceneRole): Lane =>
  role === 'screen' || role === 'trigger' || role === 'client' ? 'web' : role === 'data' || role === 'external' ? 'data' : 'server';

function doubtsOf(steps: JourneyStep[]): { basis: FlowBasis; doubts: Doubt[] } {
  let basis: FlowBasis = 'FACT';
  const doubts = new Set<Doubt>();
  for (const { node, via } of steps) {
    basis = weakest(basis, node.basis);
    if (node.basis === 'INFERENCE') doubts.add('node-inferred');
    if (node.basis === 'AMBIGUOUS' || node.basis === 'UNKNOWN') doubts.add('node-ambiguous');
    if (node.truncated) doubts.add('cut');
    if (!via) continue;
    basis = weakest(basis, via.basis);
    if (via.kind === 'HTTP_MATCH') {
      if (via.basis === 'AMBIGUOUS') doubts.add('http-candidate');
      else if (via.basis !== 'FACT') doubts.add('http-unverified');
    } else if (via.kind !== 'UI_EVENT') {
      if (via.basis === 'INFERENCE') doubts.add('call-inferred');
      if (via.basis === 'AMBIGUOUS') doubts.add('call-ambiguous');
      if (via.basis === 'UNKNOWN') doubts.add('call-unknown');
      if (via.timing === 'callback') doubts.add('callback');
      if (isAsyncBoundary(via)) doubts.add('async');
    }
  }
  // The most telling first: a request matched by its address, a choice the code leaves open, then what is concluded.
  const order: Doubt[] = ['http-candidate', 'http-unverified', 'call-ambiguous', 'node-ambiguous', 'call-unknown', 'cut', 'async', 'callback', 'call-inferred', 'node-inferred'];
  return { basis, doubts: order.filter(d => doubts.has(d)) };
}

/**
 * The scenes of a journey's steps (see the top of this file). `breaks` are the steps the reader chose (another call of
 * the box before): each starts a scene of its own, so the call chosen is the one the scene is named after.
 */
export function buildScenes(steps: JourneyStep[], breaks: readonly number[] = []): Scene[] {
  const scenes: Omit<Scene, 'basis' | 'doubts'>[] = [];
  steps.forEach((step, i) => {
    const role = stepRole(step);
    const last = scenes[scenes.length - 1];
    if (last && last.role === role && !ALONE.has(role) && last.steps.length < MAX_GROUPED && !breaks.includes(i)) {
      last.steps.push(step);
      last.last = i;
    } else scenes.push({ index: scenes.length, role, lane: laneOf(role), steps: [step], first: i, last: i });
  });
  return scenes.map(s => ({ ...s, ...doubtsOf(s.steps) }));
}

/** Several calls told as one thing (a branch and its evidence): what the last one is, and every doubt on the way to it. */
export const sceneOf = (steps: JourneyStep[]): Scene => { const role = stepRole(steps[steps.length - 1]); return { index: 0, role, lane: laneOf(role), steps, first: 0, last: steps.length - 1, ...doubtsOf(steps) }; };

/** The scene a journey step belongs to. */
export const sceneOfStep = (scenes: Scene[], step: number) => Math.max(0, scenes.findIndex(s => step >= s.first && step <= s.last));

/** The lanes a journey crosses, top to bottom. */
export const lanesOf = (scenes: Scene[]): Lane[] => (['web', 'server', 'data'] as Lane[]).filter(l => scenes.some(s => s.lane === l));

/** What a box calls next, in the order of its lines: the end of a journey, said without claiming a run order. */
export interface Outline {
  /** The journey step whose box makes the calls. */
  at: number;
  node: FlowNode;
  calls: { edge: FlowEdge; node: FlowNode; onWay: boolean }[];
}

/**
 * The calls of the last box on the way that makes two or more (middleware aside), in the order of the lines they are
 * written on (calls without a line last). This is the order of the code, not an observed order: a call may sit in a
 * condition or a loop (its condition is kept on the edge). Undefined when no box on the way makes two calls.
 */
export function outlineOf(flow: FeatureFlow, steps: JourneyStep[]): Outline | undefined {
  const byId = new Map(flow.nodes.map(n => [n.id, n]));
  for (let i = steps.length - 1; i >= 0; i--) {
    const node = steps[i].node;
    const out = flow.edges.filter(e => e.source === node.id && e.kind !== 'MIDDLEWARE' && byId.has(e.target));
    if (out.length < 2) continue;
    const next = steps[i + 1]?.via?.id;
    const line = (e: FlowEdge) => e.at?.line ?? Number.POSITIVE_INFINITY;
    const calls = out.map((edge, k) => ({ edge, k, node: byId.get(edge.target)!, onWay: edge.id === next }))
      .sort((a, b) => line(a.edge) - line(b.edge) || a.k - b.k)
      .map(({ edge, node: to, onWay }) => ({ edge, node: to, onWay }));
    return { at: i, node, calls };
  }
  return undefined;
}

/**
 * Every call off the way from the boxes of a scene, each with the step it leaves from (a scene can gather 2–3 boxes:
 * the calls of each are there to follow), the scene's last box first. `skip` leaves out calls already said otherwise.
 */
export function sceneBranches(scene: Scene, steps: JourneyStep[], skip?: (edge: FlowEdge, step: number) => boolean): { edge: FlowEdge; from: number }[] {
  const onWay = new Set(steps.slice(0, scene.last + 1).map(s => s.node.id));
  const out: { edge: FlowEdge; from: number }[] = [], seen = new Set<string>();
  for (let i = scene.last; i >= scene.first; i--) for (const edge of steps[i]?.branches ?? []) {
    if (onWay.has(edge.target) || seen.has(edge.id) || skip?.(edge, i)) continue;
    seen.add(edge.id);
    out.push({ edge, from: i });
  }
  return out;
}

/** A list cut to `max` rows, the chosen one always among them (in place of the last row shown). */
export function rowsShown<T>(rows: readonly T[], max: number, chosen: (row: T) => boolean): { shown: T[]; hidden: number } {
  if (rows.length <= max) return { shown: [...rows], hidden: 0 };
  const at = rows.findIndex(chosen);
  const shown = at >= max ? [...rows.slice(0, max - 1), rows[at]] : rows.slice(0, max);
  return { shown, hidden: rows.length - shown.length };
}

/**
 * The branch a call sits in, as the analysis wrote it (see FlowEdge.condition): `if (c)` / `c ?` / `c &&` when c holds,
 * `if (c) else` / `c ? … :` / `c ||` when it does not. Before flow-v0.4 both sides of `?:` read `c ?`: there the side is
 * not known, and nothing is guessed from the names of the functions.
 */
export type ConditionNote =
  | { kind: 'when' | 'unless' | 'nullish'; test: string; raw: string }
  | { kind: 'case'; test: string; raw: string }
  | { kind: 'default' | 'catch' | 'unknown'; raw: string };
const flowAtLeast = (version: string | undefined, minor: number) => { const v = /flow-v0\.(\d+)/.exec(version ?? ''); return !!v && Number(v[1]) >= minor; };
export function conditionNote(raw: string, flowVersion?: string): ConditionNote {
  let x: RegExpExecArray | null;
  if ((x = /^if \((.*)\)( else)?$/s.exec(raw))) return { kind: x[2] ? 'unless' : 'when', test: x[1], raw };
  if ((x = /^(.*) \? … :$/s.exec(raw))) return { kind: 'unless', test: x[1], raw };
  if ((x = /^(.*) \?$/s.exec(raw))) return flowAtLeast(flowVersion, 4) ? { kind: 'when', test: x[1], raw } : { kind: 'unknown', raw };
  if ((x = /^(.*) &&$/s.exec(raw))) return { kind: 'when', test: x[1], raw };
  if ((x = /^(.*) \|\|$/s.exec(raw))) return { kind: 'unless', test: x[1], raw };
  if ((x = /^(.*) \?\?$/s.exec(raw))) return { kind: 'nullish', test: x[1], raw };
  if ((x = /^case (.*)$/s.exec(raw))) return { kind: 'case', test: x[1], raw };
  if (raw === 'default') return { kind: 'default', raw };
  if (raw === 'catch') return { kind: 'catch', raw };
  return { kind: 'unknown', raw };
}

/** A code name shown as a title: the class of a method, the file of an unnamed function. */
export function codeTitle(name: string, file?: string): { title: string; member?: string } {
  if ((name === '(anonymous)' || name === '(inline handler)') && file) return { title: file.split('/').pop()!.replace(/\.[jt]sx?$/, '') };
  const dot = name.lastIndexOf('.');
  if (dot > 0 && !name.includes('(')) return { title: name.slice(0, dot), member: name.slice(dot + 1) };
  return { title: name };
}

// ---- the feature catalog ----

export type FeatureVerb = 'load' | 'send' | 'update' | 'delete' | 'call';
export interface Feature {
  id: string;
  /** From a screen's action (the journey starts on the screen), or from an endpoint alone. */
  from: 'screen' | 'endpoint';
  /** What starts it: the page opening (an effect), something the person does, a navigation, or a request. */
  trigger: 'open' | 'action' | 'navigation' | 'request';
  screen?: { id: string; name: string; path: string; container: string };
  action?: { id: string; name: string; event: string; labelSource: 'text' | 'key' | 'symbol'; file: string; line: number };
  /** The screen's request: how it was matched to the endpoint. */
  call?: { id: string; status: string; agreement?: string };
  entry: { container: string; id: string; method: string; path: string; component?: string };
  /** What the request is about, read from its path ("onboarding guide" for /api/projects/:id/onboarding/guide). */
  resource: string;
  verb: FeatureVerb;
  /**
   * How many screens hold this same action (its file and line): 1 for a page's own action, many for one in the layout
   * every page shares (a header, a notification bell).
   */
  shared: number;
  /** The file the action is written in, for searching ("WhereToStart"). */
  site?: string;
}

const MATCHED = new Set(['unique', 'order', 'specific']);

/** A component or symbol name in words: "ArchitectureWorkspace" → "Architecture workspace". */
export function humanize(name: string): string {
  const words = name.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').trim();
  return words ? words[0].toUpperCase() + words.slice(1).toLowerCase() : name;
}

/** The subject of a request, from its path: its last words that are neither "api", a version nor a parameter. */
export function resourceOf(path: string): string {
  const words = path.split('/').filter(s => s && s !== 'api' && !s.startsWith(':') && !s.startsWith('{') && !/^v\d+$/i.test(s) && !s.startsWith('*'));
  const tail = words.slice(-2).map(w => humanize(w).toLowerCase());
  return tail.join(' ') || path;
}

export const verbOf = (method: string): FeatureVerb => {
  const m = method.toUpperCase();
  return m === 'GET' ? 'load' : m === 'POST' ? 'send' : m === 'PUT' || m === 'PATCH' ? 'update' : m === 'DELETE' ? 'delete' : 'call';
};

/**
 * Every feature the analysis can walk: each request a screen sends that was matched to one endpoint (one per screen,
 * action and endpoint), then each endpoint no screen was matched to. Nothing is offered that the analysis did not find.
 */
export function featureCatalog(views: ScreenView[], apis: { container: string; entries: FlowEntryPoint[] }[]): Feature[] {
  const entries = new Map(apis.flatMap(a => a.entries.map(e => [`${a.container}:${e.id}`, e] as const)));
  const fromScreens: Feature[] = [];
  const seen = new Set<string>();
  // The screens each action site belongs to.
  const sites = new Map<string, Set<string>>();
  const siteKey = (a: { file?: string; line?: number }) => `${a.file}:${a.line}`;
  for (const view of views) for (const screen of view.screens) for (const action of screen.actions) for (const call of action.calls) {
    if (!MATCHED.has(call.status) || !call.target) continue;
    const key = `${screen.name}|${action.name}|${call.target.container}:${call.target.entry}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const entry = entries.get(`${call.target.container}:${call.target.entry}`);
    const method = entry?.method ?? call.method, path = entry?.path ?? call.endpoint;
    fromScreens.push({
      id: `s:${screen.id}:${action.id}:${call.id}`, from: 'screen',
      trigger: action.kind === 'effect' ? 'open' : action.kind === 'navigation' ? 'navigation' : 'action',
      screen: { id: screen.id, name: screen.name, path: screen.path, container: view.containerId },
      action: { id: action.id, name: action.name, event: action.event, labelSource: action.labelSource, file: action.file, line: action.line },
      call: { id: call.id, status: call.status, agreement: call.agreement },
      entry: { container: call.target.container, id: call.target.entry, method, path, component: entry?.componentName },
      resource: resourceOf(path), verb: verbOf(method), shared: 0, site: action.file.split('/').pop()!.replace(/\.[jt]sx?$/, ''),
    });
    sites.set(siteKey(action), (sites.get(siteKey(action)) ?? new Set()).add(screen.name));
  }
  for (const f of fromScreens) f.shared = sites.get(siteKey(f.action!))?.size ?? 1;
  const reached = new Set(fromScreens.map(f => `${f.entry.container}:${f.entry.id}`));
  const fromEndpoints: Feature[] = apis.flatMap(a => a.entries.filter(e => !reached.has(`${a.container}:${e.id}`)).map(e => ({
    id: `e:${a.container}:${e.id}`, from: 'endpoint' as const, trigger: 'request' as const,
    entry: { container: a.container, id: e.id, method: e.method, path: e.path, component: e.componentName },
    resource: resourceOf(e.path), verb: verbOf(e.method), shared: 0,
  })));
  return [...fromScreens, ...fromEndpoints];
}

/** An action in the layout many screens share (more than this many) is not any one page's feature. */
const OWN = 3;

/**
 * A few features to start from, from the evidence of the screens: the pages that send the most requests of their own
 * first (the ones that talk most with the server), one feature each, preferring the page opening (the first question is
 * often "what happens when I open it?"), a target the screen analysis confirmed, an action with a visible label. Actions
 * of the shared layout are left out: they would say every page "does" what its header does. Endpoints alone come after.
 */
export function suggestFeatures(features: Feature[], n = 6): Feature[] {
  const own = features.filter(f => f.from === 'screen' && f.shared <= OWN);
  const perScreen = new Map<string, Feature[]>();
  for (const f of own) perScreen.set(f.screen!.name, [...(perScreen.get(f.screen!.name) ?? []), f]);
  const requests = (list: Feature[]) => new Set(list.map(f => `${f.entry.container}:${f.entry.id}`)).size;
  const best = (a: Feature, b: Feature) => {
    const x = [a.trigger === 'open' ? 0 : a.trigger === 'action' ? 1 : 2, a.call?.agreement === 'agrees' ? 0 : 1, a.action?.labelSource === 'text' ? 0 : 1, a.shared];
    const y = [b.trigger === 'open' ? 0 : b.trigger === 'action' ? 1 : 2, b.call?.agreement === 'agrees' ? 0 : 1, b.action?.labelSource === 'text' ? 0 : 1, b.shared];
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return a.entry.path.localeCompare(b.entry.path);
  };
  const screens = [...perScreen.entries()].sort((a, b) => requests(b[1]) - requests(a[1]) || a[0].localeCompare(b[0]));
  const out: Feature[] = [], endpoints = new Set<string>();
  for (const [, list] of screens) {
    const f = [...list].sort(best).find(x => !endpoints.has(`${x.entry.container}:${x.entry.id}`));
    if (!f) continue;
    endpoints.add(`${f.entry.container}:${f.entry.id}`);
    out.push(f);
    if (out.length === n) return out;
  }
  // No web application (or too few pages): endpoints by their path, the shortest first.
  for (const f of features.filter(x => x.from === 'endpoint').sort((a, b) => a.entry.path.split('/').length - b.entry.path.split('/').length || a.entry.path.localeCompare(b.entry.path))) {
    if (out.length === n) break;
    out.push(f);
  }
  return out;
}

/** Text compared without case or accents: "thu tu doc" finds "thứ tự đọc". */
export const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

/** Whether a feature holds every word of a query, in its names, its request or its words (what the reader sees). */
export function featureMatches(f: Feature, query: string, words: string): boolean {
  const q = fold(query).split(/\s+/).filter(Boolean);
  if (!q.length) return true;
  const text = fold([words, f.screen?.name, f.screen?.name && humanize(f.screen.name), f.screen?.path, f.action?.name, f.site, f.site && humanize(f.site), f.entry.method, f.entry.path, f.entry.component, f.resource].filter(Boolean).join(' '));
  return q.every(w => text.includes(w));
}

/** Every feature a query finds (the count before any cut), in catalog order. */
export function searchFeatures(features: readonly Feature[], query: string, words: (f: Feature) => string): { total: number; found: Feature[] } {
  if (!query.trim()) return { total: 0, found: [] };
  const found = features.filter(f => featureMatches(f, query, words(f)));
  return { total: found.length, found };
}

/** A request's path with its parameters made alike (":id", ":p", "{id}" are one), to compare two paths. */
export const samePath = (a: string, b: string) => {
  const norm = (p: string) => p.replace(/\/+$/, '').split('/').map(s => s.startsWith(':') || /^\{.*\}$/.test(s) ? ':' : s).join('/');
  return norm(a) === norm(b);
};

/**
 * Features that would read the same on one screen (one trigger, one verb, one subject, as `key` says) get the method
 * and as much of the end of their path as tells them apart ("GET …/onboarding/guide"). Others get nothing: the main
 * line already sets them apart. The same features give the same words wherever they are shown.
 */
export function featureSuffixes(features: readonly Feature[], key: (f: Feature) => string): Map<string, string> {
  const groups = new Map<string, Feature[]>();
  for (const f of features) { const k = `${f.screen?.id ?? `${f.entry.container}:${f.entry.id}`}|${key(f)}`; groups.set(k, [...(groups.get(k) ?? []), f]); }
  const out = new Map<string, string>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const parts = list.map(f => f.entry.path.split('/').filter(Boolean));
    const longest = Math.max(...parts.map(p => p.length));
    for (let n = 1; n <= longest; n++) {
      const said = list.map((f, i) => `${f.entry.method} ${n >= parts[i].length ? f.entry.path : `…/${parts[i].slice(-n).join('/')}`}`);
      if (new Set(said).size === said.length || n === longest) { list.forEach((f, i) => out.set(f.id, said[i])); break; }
    }
  }
  return out;
}
