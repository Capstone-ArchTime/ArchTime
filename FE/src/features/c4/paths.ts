// Path Explorer of the C4 views: routes from one element to another, and what an element depends on or is used by,
// over the relationships the analysis drew. No line is made up here: every step is a relationship of a view (C2, or
// C3 of a container) or a component's HTTP call matched to a route declared in another container's component (read
// from the component interfaces). A path is a chain of static dependencies in the code, not an order of execution.
import { reach, type GraphEdge, type ReachDirection } from '../architecture/queries.ts';
import type { C4ElementKind, ComponentView, ContainerView } from './types.ts';

const APP_KINDS = new Set<string>(['web-app', 'api', 'worker']);

/** What a step is: an HTTP call matched to a route, a runtime or type-only import, a data store or an external system used. */
export type PathKind = 'http' | 'import' | 'type-import' | 'data' | 'external' | 'other';
export const PATH_KINDS: PathKind[] = ['http', 'import', 'type-import', 'data', 'external', 'other'];
/** Type-only imports run no code of their target: left out until asked for. */
export const DEFAULT_KINDS: PathKind[] = ['http', 'import', 'data', 'external', 'other'];

export interface PathNode {
  /** `container/component` for a component, the element id for a C2 element: two containers' components never share a key. */
  key: string;
  id: string;
  name: string;
  kind: C4ElementKind | 'component';
  /** The container a component belongs to. */
  container?: string;
  /**
   * An end only, never a step in between: at C3 a container stands for all its code, so a line into it and a line out
   * of it may come from two components that have nothing to do with each other (A → B → C would be made up).
   */
  endOnly?: boolean;
}
export interface HttpRoute { method: string; path: string; calls: number; file: string; line: number; declared: { file: string; line: number } }
export interface PathEdge extends GraphEdge {
  kind: PathKind;
  /** The relationship it is (its evidence can be read), or none for a call matched through component interfaces. */
  relId?: string;
  label: string;
  /** File pairs (imports), matched calls (HTTP), evidence items (others). */
  count: number;
  /** The routes a component-to-component HTTP step calls, with where they are called and declared (the first listed). */
  routes?: HttpRoute[];
  /** How many routes the step calls in all: `routes` may hold only the first of them. */
  routesTotal?: number;
  /**
   * Where a call between components of two containers has its evidence: the calling component's line to the other
   * container (`relId`), only the items reaching `targets`, the route files of the component called. Never the whole line.
   */
  scope?: { relId: string; targets: string[] };
}
export interface PathGraph {
  nodes: Map<string, PathNode>; edges: PathEdge[];
  /** Containers whose components' HTTP links to other containers may be missing (an interface listed in part, with no
   * whole list of the files it calls): a search over the graph cannot rule a path out. */
  partial?: string[];
}

export const componentKey = (container: string, component: string) => `${container}/${component}`;

function kindOf(type: string, target?: { kind: string }): PathKind {
  if (type === 'http-request') return 'http';
  if (type === 'import') return 'import';
  if (type === 'type-import') return 'type-import';
  if (target?.kind === 'datastore') return 'data';
  if (target?.kind === 'external') return 'external';
  return 'other';
}
const metric = (r: { metrics: { key: string; value: number }[]; evidenceCount?: number }, key: string) => r.metrics.find(x => x.key === key)?.value ?? r.evidenceCount ?? 0;

/** C2: the containers, stores and external systems, with the relationships between them. Expects the view as served (not translated). */
export function containerGraph(view: ContainerView): PathGraph {
  const nodes = new Map<string, PathNode>(view.elements.map(e => [e.id, { key: e.id, id: e.id, name: e.name, kind: e.kind }]));
  const edges: PathEdge[] = view.relationships.filter(r => r.type !== "service-candidate" && nodes.has(r.source) && nodes.has(r.target) && r.source !== r.target).map(r => {
    const kind = kindOf(r.type, nodes.get(r.target));
    return { id: r.id, source: r.source, target: r.target, kind, relId: r.id, label: r.label, count: kind === 'http' ? metric(r, 'uniqueMatches') + metric(r, 'resolvedByRules') : r.evidenceCount ?? 0 };
  });
  return { nodes, edges };
}

/**
 * C3: the components of `views` (one per container), the C2 elements their lines reach, and, when more than one
 * container is given, the HTTP calls of a component matched to a route declared in a component of another container.
 * A call whose route is declared in no component (an unassigned file) stays a line to the container.
 */
export function componentGraph(views: ComponentView[], c2: ContainerView): PathGraph {
  const nodes = new Map<string, PathNode>(c2.elements.map(e => [e.id, { key: e.id, id: e.id, name: e.name, kind: e.kind, ...(APP_KINDS.has(e.kind) ? { endOnly: true } : {}) }]));
  const edges: PathEdge[] = [];
  const partial = new Set<string>();
  const byContainer = new Map(views.map(v => [v.container.id, v]));
  for (const v of views) {
    const container = v.container.id;
    const own = new Set(v.components.map(c => c.id));
    for (const c of v.components) nodes.set(componentKey(container, c.id), { key: componentKey(container, c.id), id: c.id, name: c.name, kind: 'component', container });
    // A neighbour whose id met a component's was drawn as "ctx-<id>": back to the C2 element.
    const elementOf = (id: string) => c2.elements.some(e => e.id === id) ? id : id.startsWith('ctx-') && c2.elements.some(e => e.id === id.slice(4)) ? id.slice(4) : undefined;
    const keyOf = (id: string) => own.has(id) ? componentKey(container, id) : elementOf(id);
    for (const r of v.relationships) {
      if (r.type === "service-candidate") continue;
      const source = keyOf(r.source), target = keyOf(r.target);
      if (!source || !target || source === target) continue;
      const kind = kindOf(r.type, nodes.get(target));
      const count = kind === 'import' || kind === 'type-import' ? metric(r, kind === 'import' ? 'filePairs' : 'typeOnlyPairs') : r.evidenceCount ?? 0;
      edges.push({ id: r.id, source, target, kind, relId: r.id, label: r.label, count });
    }
    // Calls matched to a route of another container whose view is here: to the component declaring the route. The links
    // come from the whole list of declaring files (`targets`), the routes shown from the list cut for display.
    const ownerOf = (target: string, file: string) => byContainer.get(target)?.components.find(d => d.members.some(f => f.path === file));
    for (const c of v.components) {
      const iface = c.interface;
      if (!iface) continue;
      const to = new Map<string, { calls: number; routes: number; list: HttpRoute[]; container: string; files: Set<string> }>();
      const add = (target: string, file: string, calls: number, routes: number) => {
        const owner = ownerOf(target, file);
        if (!owner) return undefined;
        const key = componentKey(target, owner.id);
        const seen = to.get(key) ?? { calls: 0, routes: 0, list: [], container: target, files: new Set<string>() };
        seen.calls += calls; seen.routes += routes; seen.files.add(file);
        to.set(key, seen);
        return seen;
      };
      if (iface.targets) for (const t of iface.targets) add(t.container, t.file, t.calls, t.routes);
      else if (iface.requires.length < iface.requiresTotal) partial.add(container);
      for (const q of iface.requires) {
        if (!q.declared) continue;
        const owner = ownerOf(q.target, q.declared.file);
        const seen = owner ? (iface.targets ? to.get(componentKey(q.target, owner.id)) : add(q.target, q.declared.file, q.calls, 1)) : undefined;
        seen?.list.push({ method: q.method, path: q.path, calls: q.calls, file: q.file, line: q.line, declared: q.declared });
      }
      for (const [key, x] of to) {
        const source = componentKey(container, c.id);
        const line = v.relationships.find(r => r.type === 'http-request' && r.source === c.id && (r.target === x.container || r.target === `ctx-${x.container}`));
        edges.push({ id: `http:${source}>${key}`, source, target: key, kind: 'http', label: 'HTTP', count: x.calls, routes: x.list, routesTotal: x.routes,
          ...(line ? { scope: { relId: line.id, targets: [...x.files].sort() } } : {}) });
      }
    }
  }
  return { nodes, edges, ...(partial.size ? { partial: [...partial].sort() } : {}) };
}

const only = (graph: PathGraph, kinds: Iterable<PathKind>) => { const k = new Set(kinds); return graph.edges.filter(e => k.has(e.kind)); };
/** The edges a walk may take: out of an end-only node only where the walk starts, into one only where it may stop. */
function bridgeFree(graph: PathGraph, edges: PathEdge[], start: string | undefined, end: (key: string) => boolean): PathEdge[] {
  const endOnly = (key: string) => !!graph.nodes.get(key)?.endOnly;
  return edges.filter(e => (!endOnly(e.source) || e.source === start) && (!endOnly(e.target) || end(e.target)));
}

/** Hops from `from` along edges (or against them), breadth first. */
function distances(edges: GraphEdge[], from: string, against = false): Map<string, number> {
  const next = new Map<string, string[]>();
  for (const e of edges) { const [a, b] = against ? [e.target, e.source] : [e.source, e.target]; next.set(a, [...(next.get(a) ?? []), b]); }
  const dist = new Map([[from, 0]]);
  const queue = [from];
  while (queue.length) {
    const v = queue.shift()!;
    for (const w of next.get(v) ?? []) if (!dist.has(w)) { dist.set(w, dist.get(v)! + 1); queue.push(w); }
  }
  return dist;
}

export interface PathResult { routes: { nodes: string[]; edges: PathEdge[] }[]; reachable: boolean; shortest?: number }

/**
 * Simple routes from `from` to `to` over the edges of the kinds asked for, shortest first: all routes of the shortest
 * length, then one step longer, up to `maxRoutes` and `maxHops`. A step is taken only when the target can still be
 * reached within the length looked for, so a dense graph stays quick and no short route is missed. (queries.routes
 * stops after a number of routes found depth first, which on a dense C3 graph can leave the shortest one out.)
 */
export function findPaths(graph: PathGraph, from: string, to: string, kinds: Iterable<PathKind> = DEFAULT_KINDS, options: { maxRoutes?: number; maxHops?: number } = {}): PathResult {
  const { maxRoutes = 8, maxHops = 8 } = options;
  const edges = bridgeFree(graph, only(graph, kinds), from, key => key === to);
  const behind = distances(edges, to, true);
  const shortest = behind.get(from);
  if (from === to || shortest === undefined) return { routes: [], reachable: false };
  const out = new Map<string, PathEdge[]>();
  for (const e of [...edges].sort((a, b) => (a.id < b.id ? -1 : 1))) out.set(e.source, [...(out.get(e.source) ?? []), e]);
  const found: PathResult['routes'] = [];
  for (let length = shortest; length <= maxHops && found.length < maxRoutes; length++) {
    const walk = (v: string, nodes: string[], used: PathEdge[]) => {
      if (found.length >= maxRoutes) return;
      if (used.length === length) { if (v === to) found.push({ nodes: [...nodes], edges: [...used] }); return; }
      for (const e of out.get(v) ?? []) {
        if (nodes.includes(e.target) || used.length + 1 + (behind.get(e.target) ?? Infinity) > length) continue;
        if (e.target === to && used.length + 1 < length) continue;
        walk(e.target, [...nodes, e.target], [...used, e]);
      }
    };
    walk(from, [from], []);
  }
  return { routes: found, reachable: true, shortest };
}

/**
 * What a route search can say. FOUND: paths are listed. EXCEEDED_LIMIT: a path exists, longer than the paths listed.
 * INCOMPLETE: none found in the data searched, but part of the data is missing, so none existing is not shown.
 * NOT_FOUND: none, every container in scope having been searched.
 */
export type PathSearchStatus = 'FOUND' | 'NOT_FOUND' | 'INCOMPLETE' | 'EXCEEDED_LIMIT';
export function pathSearchStatus(result: PathResult, maxHops: number, complete: boolean): PathSearchStatus {
  if (result.routes.length) return 'FOUND';
  if (result.reachable && result.shortest !== undefined && result.shortest > maxHops) return 'EXCEEDED_LIMIT';
  return complete ? 'NOT_FOUND' : 'INCOMPLETE';
}

/** The containers a C3 search covered: those eligible (with components), loaded, failed, left out past the limit, and
 * those whose links to other containers may be missing (`partial`). Complete only when nothing is missing. */
export interface PathScope { eligible: number; loaded: number; failed: string[]; limited: string[]; partial: string[]; loading: boolean; across: boolean }
export const scopeComplete = (s: PathScope | undefined) => !s || (!s.loading && !s.failed.length && !s.limited.length && !s.partial.length);

/** What `key` depends on (downstream) or what depends on it (upstream), with the fewest steps to each (queries.reach). */
export function reachFrom(graph: PathGraph, key: string, direction: ReachDirection, kinds: Iterable<PathKind> = DEFAULT_KINDS): { nodes: { key: string; steps: number }[]; edges: Set<string> } {
  // Downstream a container reached is listed but not walked out of; upstream, not walked into.
  const all = only(graph, kinds);
  const edges = direction === 'downstream' ? bridgeFree(graph, all, key, () => true) : bridgeFree(graph, all.map(e => ({ ...e, source: e.target, target: e.source })), key, () => true).map(e => ({ ...e, source: e.target, target: e.source }));
  const found = reach(edges, key, direction);
  const steps = distances(edges, key, direction === 'upstream');
  return {
    nodes: [...found.nodes].filter(n => n !== key).map(n => ({ key: n, steps: steps.get(n) ?? 0 })).sort((a, b) => a.steps - b.steps || a.key.localeCompare(b.key)),
    edges: found.edges,
  };
}

/**
 * A step's line on a drawing: the relationship the step is (`exact`), or, when the step is not drawn there (a call
 * between components of two containers, a relationship of another container's view), the line between the two boxes
 * the step's ends are drawn in. That line is broader than the step (all the calls of a container, say): `count` is its
 * own, so it is never shown as the step's.
 */
export interface DrawnStep { id: string; exact: boolean; label: string; count: number }

/** Where a path's nodes and steps are on a C3 drawing: the view's components, its context boxes and its lines. */
export function pathOnView(path: { nodes: string[]; edges: PathEdge[] }, graph: PathGraph, view: Pick<ComponentView, 'container' | 'components' | 'neighbors' | 'relationships'>) {
  const neighbor = (id: string) => view.neighbors.find(x => x.id === id || x.id === `ctx-${id}`)?.id;
  const boxOf = (key: string) => {
    const n = graph.nodes.get(key);
    if (!n) return undefined;
    if (n.kind !== 'component') return neighbor(n.id);
    return n.container === view.container.id ? (view.components.some(c => c.id === n.id) ? n.id : undefined) : neighbor(n.container!);
  };
  const steps = new Map<string, DrawnStep>();
  for (const e of path.edges) {
    const own = e.relId ? view.relationships.find(r => r.id === e.relId) : undefined;
    const a = boxOf(e.source), b = boxOf(e.target);
    const rel = own ?? (a && b && a !== b ? view.relationships.find(r => r.source === a && r.target === b) : undefined);
    if (rel) steps.set(e.id, { id: rel.id, exact: rel === own, label: rel.label, count: rel.evidenceCount ?? 0 });
  }
  const boxes = [...new Set(path.nodes.flatMap(k => { const id = boxOf(k); return id ? [id] : []; }))];
  return {
    components: boxes.filter(id => view.components.some(c => c.id === id)),
    neighbors: boxes.filter(id => !view.components.some(c => c.id === id)),
    steps,
  };
}

/** The Path Explorer's state, kept in the address: mode, the two ends, whether other containers' components are in, the kinds of step. */
export interface PathQuery { mode: 'route' | 'upstream' | 'downstream'; from?: string; to?: string; across: boolean; kinds: PathKind[] }
const LETTER: Record<PathKind, string> = { http: 'h', import: 'i', 'type-import': 't', data: 'd', external: 'e', other: 'o' };
export function readPathQuery(value: string | null | undefined): PathQuery | null {
  if (!value) return null;
  const [mode, from, to, across = '', letters] = value.split('~');
  if (mode !== 'route' && mode !== 'upstream' && mode !== 'downstream') return null;
  const kinds = letters === undefined ? DEFAULT_KINDS : PATH_KINDS.filter(k => letters.includes(LETTER[k]));
  return { mode, ...(from ? { from } : {}), ...(to ? { to } : {}), across: across === 'x', kinds };
}
export const writePathQuery = (q: PathQuery) => [q.mode, q.from ?? '', q.to ?? '', q.across ? 'x' : '', PATH_KINDS.filter(k => q.kinds.includes(k)).map(k => LETTER[k]).join('')].join('~');
