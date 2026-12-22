// Feature Journey: a walk, step by step, along the edges of one Feature Flow, from where it starts (the screen or the
// endpoint) to a box the reader chose. Every step is an edge the server returned, with its own basis; nothing is joined
// that the flow does not join. A box that calls several others says so, without claiming which call runs first: static
// analysis gives no order between them.
import { isHelper, type FeatureFlow, type FlowEdge, type FlowNode } from './flow.ts';

export type JourneyGroup = 'data' | 'external' | 'code';
export interface JourneyTarget { node: FlowNode; depth: number; group: JourneyGroup }
export interface JourneyStep {
  node: FlowNode;
  /** The edge that reaches this box from the previous step (none for the first box). */
  via?: FlowEdge;
  /** The other calls this box makes, off the path: their order against the next step is not known. */
  branches: FlowEdge[];
}
export interface Journey { target: string; steps: JourneyStep[] }

/** The box a flow starts from: the screen when the flow was opened from one, otherwise the endpoint. */
export const journeyRoot = (flow: Pick<FeatureFlow, 'nodes'>) =>
  flow.nodes.find(n => n.kind === 'screen') ?? flow.nodes.find(n => n.kind === 'endpoint') ?? flow.nodes[0];

const outgoing = (flow: Pick<FeatureFlow, 'edges'>) => {
  const out = new Map<string, FlowEdge[]>();
  for (const e of flow.edges) out.set(e.source, [...(out.get(e.source) ?? []), e]);
  return out;
};

/** Fewer steps first, then fewer steps that are not FACT or that run apart from the call (a callback, later). */
const indirect = (e: FlowEdge) => e.timing === 'callback' || e.timing === 'deferred' || e.timing === 'fire-and-forget';
const weight = (edges: FlowEdge[]) => edges.length * 100 + edges.filter(e => e.basis !== 'FACT').length + edges.filter(indirect).length;

/** How far (in calls) each box is from the start. */
function depths(flow: Pick<FeatureFlow, 'nodes' | 'edges'>): Map<string, number> {
  const root = journeyRoot(flow);
  const out = outgoing(flow);
  const depth = new Map<string, number>();
  if (!root) return depth;
  depth.set(root.id, 0);
  const queue = [root.id];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of out.get(id) ?? []) if (!depth.has(e.target)) { depth.set(e.target, depth.get(id)! + 1); queue.push(e.target); }
  }
  return depth;
}

/**
 * The boxes a journey can lead to: where data is read or written and the systems called first, then the code by how
 * far it lies from the start. Middleware is left out (it is not followed inside), and so is the start itself.
 */
export function journeyTargets(flow: Pick<FeatureFlow, 'nodes' | 'edges'>): JourneyTarget[] {
  const depth = depths(flow);
  const dataTargets = new Set(flow.edges.filter(e => e.kind.startsWith('DATABASE_')).map(e => e.target));
  const group = (n: FlowNode): JourneyGroup => n.kind === 'model' || n.kind === 'datastore' || dataTargets.has(n.id) ? 'data'
    : n.kind === 'external' ? 'external' : 'code';
  const order: Record<JourneyGroup, number> = { data: 0, external: 1, code: 2 };
  return flow.nodes
    .filter(n => depth.get(n.id) && n.kind !== 'middleware' && n.kind !== 'action')
    .map(n => ({ node: n, depth: depth.get(n.id)!, group: group(n) }))
    .sort((a, b) => order[a.group] - order[b.group] || a.depth - b.depth || a.node.name.localeCompare(b.node.name));
}

/**
 * The ways from the start to `target` through the flow's own edges, best first (fewest steps, then fewest steps that
 * are not FACT or not direct), at most `limit`. A box is never visited twice on one way. The search stops after `budget` moves, so a
 * dense flow still answers quickly; it then returns what it found.
 */
export function journeyPaths(flow: Pick<FeatureFlow, 'nodes' | 'edges'>, target: string, limit = 3, budget = 5000): FlowEdge[][] {
  const root = journeyRoot(flow);
  if (!root || !flow.nodes.some(n => n.id === target)) return [];
  if (root.id === target) return [[]];
  const out = outgoing(flow);
  // Only boxes that can still reach the target are worth entering.
  const into = new Map<string, string[]>();
  for (const e of flow.edges) into.set(e.target, [...(into.get(e.target) ?? []), e.source]);
  const leads = new Set<string>([target]);
  const queue = [target];
  while (queue.length) for (const s of into.get(queue.shift()!) ?? []) if (!leads.has(s)) { leads.add(s); queue.push(s); }
  if (!leads.has(root.id)) return [];

  const found: FlowEdge[][] = [];
  let moves = 0;
  const walk = (id: string, path: FlowEdge[], seen: Set<string>) => {
    if (moves++ > budget) return;
    if (id === target) { found.push([...path]); return; }
    for (const e of out.get(id) ?? []) {
      if (seen.has(e.target) || !leads.has(e.target)) continue;
      seen.add(e.target); path.push(e);
      walk(e.target, path, seen);
      path.pop(); seen.delete(e.target);
    }
  };
  walk(root.id, [], new Set([root.id]));
  // The fewest-steps way is always offered, even when the budget ran out before the search came to it.
  const back = new Map<string, FlowEdge>([[root.id, undefined as unknown as FlowEdge]]);
  const bfs = [root.id];
  while (bfs.length && !back.has(target)) {
    const id = bfs.shift()!;
    for (const e of out.get(id) ?? []) if (!back.has(e.target)) { back.set(e.target, e); bfs.push(e.target); }
  }
  const shortest: FlowEdge[] = [];
  for (let id = target; id !== root.id;) { const e = back.get(id)!; shortest.unshift(e); id = e.source; }
  const key = (p: FlowEdge[]) => p.map(e => e.id).join('|');
  if (!found.some(p => key(p) === key(shortest))) found.push(shortest);
  // Ties go by the boxes they pass through, not by where the edges sit in the data.
  const names = (p: FlowEdge[]) => p.map(e => e.target).join('>');
  return found.sort((a, b) => weight(a) - weight(b) || names(a).localeCompare(names(b))).slice(0, limit);
}

/** The steps of one way: each box, the edge that reaches it, and its other calls. */
export function journeySteps(flow: Pick<FeatureFlow, 'nodes' | 'edges'>, path: FlowEdge[]): JourneyStep[] {
  const byId = new Map(flow.nodes.map(n => [n.id, n]));
  const out = outgoing(flow);
  const root = journeyRoot(flow);
  if (!root) return [];
  const boxes = [root.id, ...path.map(e => e.target)];
  return boxes.flatMap((id, i) => {
    const node = byId.get(id);
    if (!node) return [];
    const next = path[i];
    return [{ node, via: i ? path[i - 1] : undefined, branches: (out.get(id) ?? []).filter(e => e !== next && e.kind !== 'MIDDLEWARE') }];
  });
}

/** A journey to `target` along its best way, or undefined when no edge leads there. */
export function startJourney(flow: Pick<FeatureFlow, 'nodes' | 'edges'>, target: string, way = 0): Journey | undefined {
  const paths = journeyPaths(flow, target);
  const path = paths[Math.min(way, paths.length - 1)];
  return path ? { target, steps: journeySteps(flow, path) } : undefined;
}

/**
 * What the drawing needs so every box of the journey is on it: the folds on the way opened (the target's own fold is
 * kept), and the middleware or helper switch turned on when a box of the way would be hidden by it.
 */
export function journeyView(flow: Pick<FeatureFlow, 'edges'>, journey: Journey, collapsed: ReadonlySet<string>) {
  const onWay = journey.steps.map(s => s.node.id);
  const open = new Set(collapsed);
  for (const id of onWay.slice(0, -1)) open.delete(id);
  return {
    collapsed: open,
    middleware: journey.steps.some(s => s.node.kind === 'middleware'),
    helpers: journey.steps.slice(1).some(s => isHelper(s.node, flow)),
  };
}

/** The boxes and edges walked so far (up to and including step `at`), to keep lit on the drawing. */
export function journeyLit(journey: Journey, at: number) {
  const steps = journey.steps.slice(0, at + 1);
  return {
    nodes: new Set(steps.map(s => s.node.id)),
    edges: new Set(steps.flatMap(s => s.via ? [s.via.id] : [])),
  };
}

/** How the address names a journey's box: its name when no other box has it (readable, and kept across snapshots), else its id. */
export function journeyKey(flow: Pick<FeatureFlow, 'nodes'>, id: string): string | undefined {
  const node = flow.nodes.find(n => n.id === id);
  if (!node) return undefined;
  return flow.nodes.filter(n => n.name === node.name).length === 1 ? node.name : node.id;
}

/** The address key of "the data this flow reaches", used by the entries of Start here. */
export const TO_DATA = '@data';

/**
 * The box an address names: an id, a name only one box has, or TO_DATA: the nearest box where data is read or written
 * (else the farthest box the flow reaches, so the journey still goes somewhere).
 */
export function resolveJourney(flow: Pick<FeatureFlow, 'nodes' | 'edges'>, key: string): string | undefined {
  if (key === TO_DATA) {
    const targets = journeyTargets(flow);
    const data = targets.find(t => t.group === 'data');
    const far = [...targets].sort((a, b) => b.depth - a.depth)[0];
    return (data ?? far)?.node.id;
  }
  if (flow.nodes.some(n => n.id === key)) return key;
  const named = flow.nodes.filter(n => n.name === key);
  return named.length === 1 ? named[0].id : undefined;
}
