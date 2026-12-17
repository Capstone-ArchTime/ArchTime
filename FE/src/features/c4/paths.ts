// Path Explorer of the C4 views: routes from one element to another, and what an element depends on or is used by,
// over the relationships the analysis drew. No line is made up here: every step is a relationship of a view (C2, or
// C3 of a container) or a component's HTTP call matched to a route declared in another container's component (read
// from the component interfaces). A path is a chain of static dependencies in the code, not an order of execution.
import { reach, type GraphEdge, type ReachDirection } from '../architecture/queries.ts';
import type { C4ElementKind, ComponentView, ContainerView } from './types.ts';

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
}
export interface HttpRoute { method: string; path: string; calls: number; file: string; line: number; declared: { file: string; line: number } }
export interface PathEdge extends GraphEdge {
  kind: PathKind;
  /** The relationship it is (its evidence can be read), or none for a call matched through component interfaces. */
  relId?: string;
  label: string;
  /** File pairs (imports), matched calls (HTTP), evidence items (others). */
  count: number;
  /** The routes a component-to-component HTTP step calls, with where they are called and declared. */
  routes?: HttpRoute[];
}
export interface PathGraph { nodes: Map<string, PathNode>; edges: PathEdge[] }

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
  const edges: PathEdge[] = view.relationships.filter(r => nodes.has(r.source) && nodes.has(r.target) && r.source !== r.target).map(r => {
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
  const nodes = new Map<string, PathNode>(c2.elements.map(e => [e.id, { key: e.id, id: e.id, name: e.name, kind: e.kind }]));
  const edges: PathEdge[] = [];
  const byContainer = new Map(views.map(v => [v.container.id, v]));
  for (const v of views) {
    const container = v.container.id;
    const own = new Set(v.components.map(c => c.id));
    for (const c of v.components) nodes.set(componentKey(container, c.id), { key: componentKey(container, c.id), id: c.id, name: c.name, kind: 'component', container });
    // A neighbour whose id met a component's was drawn as "ctx-<id>": back to the C2 element.
    const elementOf = (id: string) => c2.elements.some(e => e.id === id) ? id : id.startsWith('ctx-') && c2.elements.some(e => e.id === id.slice(4)) ? id.slice(4) : undefined;
    const keyOf = (id: string) => own.has(id) ? componentKey(container, id) : elementOf(id);
    for (const r of v.relationships) {
      const source = keyOf(r.source), target = keyOf(r.target);
      if (!source || !target || source === target) continue;
      const kind = kindOf(r.type, nodes.get(target));
      const count = kind === 'import' || kind === 'type-import' ? metric(r, kind === 'import' ? 'filePairs' : 'typeOnlyPairs') : r.evidenceCount ?? 0;
      edges.push({ id: r.id, source, target, kind, relId: r.id, label: r.label, count });
    }
    // Calls matched to a route of another container whose view is here: to the component declaring the route.
    for (const c of v.components) {
      const to = new Map<string, HttpRoute[]>();
      for (const q of c.interface?.requires ?? []) {
        const other = byContainer.get(q.target);
        const owner = q.declared && other?.components.find(d => d.members.some(f => f.path === q.declared!.file));
        if (!owner || !q.declared) continue;
        const key = componentKey(q.target, owner.id);
        to.set(key, [...(to.get(key) ?? []), { method: q.method, path: q.path, calls: q.calls, file: q.file, line: q.line, declared: q.declared }]);
      }
      for (const [key, list] of to) {
        const source = componentKey(container, c.id);
        edges.push({ id: `http:${source}>${key}`, source, target: key, kind: 'http', label: 'HTTP', count: list.reduce((s, x) => s + x.calls, 0), routes: list });
      }
    }
  }
  return { nodes, edges };
}

const only = (graph: PathGraph, kinds: Iterable<PathKind>) => { const k = new Set(kinds); return graph.edges.filter(e => k.has(e.kind)); };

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
  const edges = only(graph, kinds);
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

/** What `key` depends on (downstream) or what depends on it (upstream), with the fewest steps to each (queries.reach). */
export function reachFrom(graph: PathGraph, key: string, direction: ReachDirection, kinds: Iterable<PathKind> = DEFAULT_KINDS): { nodes: { key: string; steps: number }[]; edges: Set<string> } {
  const edges = only(graph, kinds);
  const found = reach(edges, key, direction);
  const steps = distances(edges, key, direction === 'upstream');
  return {
    nodes: [...found.nodes].filter(n => n !== key).map(n => ({ key: n, steps: steps.get(n) ?? 0 })).sort((a, b) => a.steps - b.steps || a.key.localeCompare(b.key)),
    edges: found.edges,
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
