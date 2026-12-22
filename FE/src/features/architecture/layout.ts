// Deterministic layered layout for small dependency graphs (component level: ~8-15 nodes).
// Layers are rows. Edges that span several rows pass through reserved slots ("dummy" nodes) so they never
// cross a node, ports on each node side are spread evenly, and every edge runs straight down, across on a track of its
// own between two rows, and straight down again (orthogonal routing with rounded bends).
// The same input always produces the same output regardless of input order.

import { bridgedPaths } from './bridges.ts';

export interface LayoutNodeInput { id: string; width: number; height: number; layer?: number }
export interface LayoutEdgeInput { id: string; source: string; target: string }
export interface LayoutOptions {
  layerGap?: number;
  nodeGap?: number;
  edgeGap?: number;
  padding?: number;
  portMargin?: number;
  laneStep?: number;
  sweeps?: number;
}
export interface Point { x: number; y: number }
export type Segment =
  | { kind: 'line'; to: Point }
  | { kind: 'curve'; c1: Point; c2: Point; to: Point };
export interface PlacedNode { id: string; x: number; y: number; width: number; height: number; layer: number }
export interface RoutedEdge {
  id: string;
  source: string;
  target: string;
  /** Waypoints in drawing direction (source to target). */
  points: Point[];
  segments: Segment[];
  path: string;
  /** Drawn against the layer direction (target sits above source). */
  reversed: boolean;
  /** Both ends are in the same layer. */
  flat: boolean;
  /** Part of a dependency cycle. */
  inCycle: boolean;
  labelAt: Point;
}
export interface GraphLayout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  edges: RoutedEdge[];
  layers: { index: number; top: number; bottom: number }[];
}

/** Room between a row's bottom and the first track, and between the last track and the next row (its tier label sits there). */
const TRACK_TOP = 16;
const TRACK_BOTTOM = 34;
/** Two runs share a track only with at least this much space between them. */
const TRACK_CLEARANCE = 8;
/** Radius of the rounded bends. */
const CORNER = 6;
/**
 * Above this many items (boxes plus the slots reserved for long edges) the ordering and placement passes run only twice:
 * each pass touches every item, and a graph this big (hundreds of folders with long edges) would otherwise keep the page
 * busy for seconds. Smaller graphs are laid out exactly as before.
 */
export const HEAVY_LAYOUT_ITEMS = 20_000;
const HEAVY_PASSES = 2;
const DEFAULTS: Required<LayoutOptions> = { layerGap: 96, nodeGap: 28, edgeGap: 14, padding: 28, portMargin: 16, laneStep: 12, sweeps: 8 };
const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

export function layoutGraph(nodesIn: LayoutNodeInput[], edgesIn: LayoutEdgeInput[], options: LayoutOptions = {}): GraphLayout {
  const o = { ...DEFAULTS, ...options };
  const nodes = [...nodesIn].sort(byId);
  const ids = new Set(nodes.map(n => n.id));
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  const edges = edgesIn.filter(e => e.source !== e.target && ids.has(e.source) && ids.has(e.target)).sort(byId);
  if (!nodes.length) return { width: o.padding * 2, height: o.padding * 2, nodes: [], edges: [], layers: [] };

  const out = new Map<string, LayoutEdgeInput[]>(nodes.map(n => [n.id, []]));
  for (const e of edges) out.get(e.source)!.push(e);
  for (const list of out.values()) list.sort((a, b) => (a.target < b.target ? -1 : a.target > b.target ? 1 : byId(a, b)));

  // --- cycles: strongly connected components (Tarjan), then DFS to choose which edges point "backwards". Both walk with
  // an explicit stack in the order a recursive walk would take, so a long chain of files cannot overflow the call stack.
  const component = new Map<string, number>();
  {
    const index = new Map<string, number>();
    const low = new Map<string, number>();
    const onStack = new Set<string>();
    const stack: string[] = [];
    let counter = 0;
    let componentCount = 0;
    const open = (v: string) => { index.set(v, counter); low.set(v, counter); counter++; stack.push(v); onStack.add(v); };
    for (const n of nodes) {
      if (index.has(n.id)) continue;
      open(n.id);
      const work: { v: string; next: number }[] = [{ v: n.id, next: 0 }];
      while (work.length) {
        const top = work[work.length - 1];
        const list = out.get(top.v)!;
        if (top.next < list.length) {
          const w = list[top.next++].target;
          if (!index.has(w)) { open(w); work.push({ v: w, next: 0 }); }
          else if (onStack.has(w)) low.set(top.v, Math.min(low.get(top.v)!, index.get(w)!));
          continue;
        }
        work.pop();
        const v = top.v;
        if (low.get(v) === index.get(v)) {
          let w: string;
          do { w = stack.pop()!; onStack.delete(w); component.set(w, componentCount); } while (w !== v);
          componentCount++;
        }
        if (work.length) { const parent = work[work.length - 1].v; low.set(parent, Math.min(low.get(parent)!, low.get(v)!)); }
      }
    }
  }
  const componentSize = new Map<number, number>();
  for (const c of component.values()) componentSize.set(c, (componentSize.get(c) ?? 0) + 1);
  const inCycle = (e: LayoutEdgeInput) => component.get(e.source) === component.get(e.target) && (componentSize.get(component.get(e.source)!) ?? 0) > 1;

  const back = new Set<string>();
  {
    const state = new Map<string, 0 | 1 | 2>();
    const visit = (root: string) => {
      state.set(root, 1);
      const work: { v: string; next: number }[] = [{ v: root, next: 0 }];
      while (work.length) {
        const top = work[work.length - 1];
        const list = out.get(top.v)!;
        if (top.next < list.length) {
          const e = list[top.next++];
          const s = state.get(e.target) ?? 0;
          if (s === 1) back.add(e.id);
          else if (s === 0) { state.set(e.target, 1); work.push({ v: e.target, next: 0 }); }
          continue;
        }
        state.set(top.v, 2);
        work.pop();
      }
    };
    const starts = [...nodes].sort((a, b) => (a.layer ?? Infinity) - (b.layer ?? Infinity) || byId(a, b));
    for (const n of starts) if (!state.has(n.id)) visit(n.id);
  }

  // --- layer assignment: longest path over the acyclic orientation, overridden by explicit hints
  const depth = new Map<string, number>(nodes.map(n => [n.id, 0]));
  {
    const preds = new Map<string, string[]>(nodes.map(n => [n.id, []]));
    const indeg = new Map<string, number>(nodes.map(n => [n.id, 0]));
    const succ = new Map<string, string[]>(nodes.map(n => [n.id, []]));
    for (const e of edges) {
      const [a, b] = back.has(e.id) ? [e.target, e.source] : [e.source, e.target];
      succ.get(a)!.push(b); preds.get(b)!.push(a); indeg.set(b, indeg.get(b)! + 1);
    }
    const ready = nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id).sort();
    while (ready.length) {
      const v = ready.shift()!;
      for (const w of succ.get(v)!.sort()) {
        depth.set(w, Math.max(depth.get(w)!, depth.get(v)! + 1));
        indeg.set(w, indeg.get(w)! - 1);
        if (indeg.get(w) === 0) { ready.push(w); ready.sort(); }
      }
    }
  }
  const rawLayer = new Map(nodes.map(n => [n.id, n.layer ?? depth.get(n.id)!]));
  const distinct = [...new Set(rawLayer.values())].sort((a, b) => a - b);
  const layerOf = new Map(nodes.map(n => [n.id, distinct.indexOf(rawLayer.get(n.id)!)]));
  const layerCount = distinct.length;

  // --- virtual graph: split multi-layer edges into chains through dummy items
  interface Chain { edge: LayoutEdgeInput; items: string[]; reversed: boolean; flat: boolean }
  const chains: Chain[] = [];
  const itemLayer = new Map<string, number>(layerOf);
  const itemWidth = new Map<string, number>(nodes.map(n => [n.id, n.width]));
  const isDummy = (id: string) => !ids.has(id);
  for (const e of edges) {
    const ls = layerOf.get(e.source)!;
    const lt = layerOf.get(e.target)!;
    if (ls === lt) { chains.push({ edge: e, items: [e.source, e.target], reversed: false, flat: true }); continue; }
    const reversed = ls > lt;
    const upper = reversed ? e.target : e.source;
    const lower = reversed ? e.source : e.target;
    const items = [upper];
    for (let k = layerOf.get(upper)! + 1; k < layerOf.get(lower)!; k++) {
      const d = `~${e.id}~${k}`;
      itemLayer.set(d, k); itemWidth.set(d, 0); items.push(d);
    }
    items.push(lower);
    chains.push({ edge: e, items, reversed, flat: false });
  }
  const up = new Map<string, string[]>();
  const down = new Map<string, string[]>();
  for (const id of itemLayer.keys()) { up.set(id, []); down.set(id, []); }
  for (const c of chains) {
    if (c.flat) continue;
    for (let i = 0; i + 1 < c.items.length; i++) { down.get(c.items[i])!.push(c.items[i + 1]); up.get(c.items[i + 1])!.push(c.items[i]); }
  }

  // --- ordering within layers: barycenter sweeps with deterministic tie-breaks
  const layers: string[][] = Array.from({ length: layerCount }, () => []);
  for (const id of [...itemLayer.keys()].sort()) layers[itemLayer.get(id)!].push(id);
  const position = new Map<string, number>();
  const reindex = () => layers.forEach(l => l.forEach((id, i) => position.set(id, i)));
  reindex();
  const reorder = (k: number, neighbours: Map<string, string[]>) => {
    const key = new Map(layers[k].map(id => {
      const ns = neighbours.get(id)!;
      return [id, ns.length ? mean(ns.map(n => position.get(n)!)) : position.get(id)!] as const;
    }));
    layers[k].sort((a, b) => key.get(a)! - key.get(b)! || position.get(a)! - position.get(b)! || (a < b ? -1 : 1));
    layers[k].forEach((id, i) => position.set(id, i));
  };
  const heavy = itemLayer.size > HEAVY_LAYOUT_ITEMS;
  for (let s = 0; s < (heavy ? Math.min(o.sweeps, HEAVY_PASSES) : o.sweeps); s++) {
    if (s % 2 === 0) for (let k = 1; k < layerCount; k++) reorder(k, up);
    else for (let k = layerCount - 2; k >= 0; k--) reorder(k, down);
  }

  // --- horizontal coordinates: neighbour averaging, then an exact order-preserving fix-up per layer (isotonic regression)
  const sep = (a: string, b: string) => (itemWidth.get(a)! + itemWidth.get(b)!) / 2 + (isDummy(a) || isDummy(b) ? o.edgeGap : o.nodeGap);
  const cx = new Map<string, number>();
  const settle = (k: number, desired: Map<string, number>) => {
    const row = layers[k];
    const offset: number[] = [];
    row.forEach((id, i) => offset.push(i === 0 ? 0 : offset[i - 1] + sep(row[i - 1], id)));
    const target = row.map((id, i) => desired.get(id)! - offset[i]);
    const blocks: { sum: number; n: number }[] = [];
    for (const t of target) {
      blocks.push({ sum: t, n: 1 });
      while (blocks.length > 1) {
        const b = blocks[blocks.length - 1];
        const a = blocks[blocks.length - 2];
        if (a.sum / a.n <= b.sum / b.n) break;
        blocks.splice(blocks.length - 2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
      }
    }
    let i = 0;
    for (const b of blocks) for (let j = 0; j < b.n; j++, i++) cx.set(row[i], b.sum / b.n + offset[i]);
  };
  for (let k = 0; k < layerCount; k++) settle(k, new Map(layers[k].map(id => [id, 0] as const)));
  const pull = (k: number, neighbours: Map<string, string[]>) => {
    // Items with nothing to follow drift towards the middle of the drawing instead of staying where they started. The
    // middle is summed only for a row that has such an item (most rows have none, and a long edge adds many items).
    let middle = NaN;
    const centre = () => {
      if (Number.isNaN(middle)) { let sum = 0; for (const x of cx.values()) sum += x; middle = sum / cx.size; }
      return middle;
    };
    settle(k, new Map(layers[k].map(id => {
      const ns = neighbours.get(id)!;
      return [id, ns.length ? mean(ns.map(n => cx.get(n)!)) : centre()] as const;
    })));
  };
  for (let pass = 0; pass < (heavy ? HEAVY_PASSES : 10); pass++) {
    for (let k = 1; k < layerCount; k++) pull(k, up);
    for (let k = layerCount - 2; k >= 0; k--) pull(k, down);
  }
  let minLeft = Infinity;
  for (const [id, x] of cx) minLeft = Math.min(minLeft, x - itemWidth.get(id)! / 2);
  const shiftX = o.padding - minLeft;
  for (const [id, x] of cx) cx.set(id, x + shiftX);

  // --- ports: spread each side's attachment points evenly, ordered by where the edge heads (only x is needed, so this
  // comes before the rows get their heights)
  const leftOf = (id: string) => cx.get(id)! - itemWidth.get(id)! / 2;
  type End = { chain: Chain; side: 'top' | 'bottom'; node: string; neighbourX: number };
  const ends: End[] = [];
  for (const c of chains) {
    if (c.flat) {
      ends.push({ chain: c, side: 'top', node: c.edge.source, neighbourX: cx.get(c.edge.target)! });
      ends.push({ chain: c, side: 'top', node: c.edge.target, neighbourX: cx.get(c.edge.source)! });
    } else {
      const first = c.items[0];
      const last = c.items[c.items.length - 1];
      ends.push({ chain: c, side: 'bottom', node: first, neighbourX: cx.get(c.items[1])! });
      ends.push({ chain: c, side: 'top', node: last, neighbourX: cx.get(c.items[c.items.length - 2])! });
    }
  }
  const portX = new Map<string, number>(); // `${edgeId}|${node}|${side}`
  const groups = new Map<string, End[]>();
  for (const e of ends) {
    const key = `${e.node}|${e.side}`;
    const list = groups.get(key);
    if (list) list.push(e); else groups.set(key, [e]);
  }
  for (const list of groups.values()) {
    list.sort((a, b) => a.neighbourX - b.neighbourX || (a.chain.edge.id < b.chain.edge.id ? -1 : 1));
    const node = list[0].node;
    const usable = Math.max(0, itemWidth.get(node)! - 2 * o.portMargin);
    list.forEach((e, i) => portX.set(`${e.chain.edge.id}|${e.node}|${e.side}`, leftOf(node) + o.portMargin + ((i + 1) / (list.length + 1)) * usable));
  }
  /** Where a chain crosses the row of its i-th item: the ports at its two ends, the reserved slot in between. */
  const xAt = (c: Chain, i: number) => (i === 0 ? portX.get(`${c.edge.id}|${c.items[0]}|bottom`)!
    : i === c.items.length - 1 ? portX.get(`${c.edge.id}|${c.items[i]}|top`)! : cx.get(c.items[i])!);

  // --- tracks: between two rows each edge that has to move sideways gets a horizontal track, shared only with runs it
  // does not overlap. Lines then go straight down, across on their track, and straight down into the target.
  const gapRuns: { key: string; from: number; to: number }[][] = Array.from({ length: Math.max(0, layerCount - 1) }, () => []);
  for (const c of chains) {
    if (c.flat) continue;
    for (let i = 0; i + 1 < c.items.length; i++) {
      const from = xAt(c, i), to = xAt(c, i + 1);
      if (Math.abs(from - to) >= 0.5) gapRuns[itemLayer.get(c.items[i])!].push({ key: `${c.edge.id}|${i}`, from, to });
    }
  }
  const track = new Map<string, number>();
  const trackCount = gapRuns.map(runs => {
    // A run heading right that starts further right takes a higher track (mirrored for runs heading left), so no run's
    // drop cuts across a track used by a run it overlaps.
    const order = [...runs].sort((a, b) => {
      const ra = a.to > a.from, rb = b.to > b.from;
      if (ra !== rb) return ra ? -1 : 1;
      return (ra ? b.from - a.from : a.from - b.from) || (a.key < b.key ? -1 : 1);
    });
    const lanes: { lo: number; hi: number }[][] = [];
    for (const r of order) {
      const lo = Math.min(r.from, r.to), hi = Math.max(r.from, r.to);
      let lane = lanes.findIndex(l => l.every(x => hi + TRACK_CLEARANCE <= x.lo || x.hi + TRACK_CLEARANCE <= lo));
      if (lane < 0) { lane = lanes.length; lanes.push([]); }
      lanes[lane].push({ lo, hi });
      track.set(r.key, lane);
    }
    return lanes.length;
  });
  const gapHeight = trackCount.map(n => Math.max(o.layerGap, TRACK_TOP + TRACK_BOTTOM + Math.max(0, n - 1) * o.laneStep));

  // --- vertical coordinates
  const flatByLayer = new Array<number>(layerCount).fill(0);
  for (const c of chains) if (c.flat) flatByLayer[layerOf.get(c.edge.source)!]++;
  const bandHeight = layers.map(row => row.reduce((h, id) => (isDummy(id) ? h : Math.max(h, nodeById.get(id)!.height)), 0));
  const bandTop: number[] = [];
  const bandBottom: number[] = [];
  let cursor = o.padding;
  for (let k = 0; k < layerCount; k++) {
    cursor += (k === 0 ? 0 : gapHeight[k - 1]) + flatByLayer[k] * o.laneStep;
    bandTop.push(cursor);
    cursor += bandHeight[k];
    bandBottom.push(cursor);
  }
  const placed: PlacedNode[] = nodes.map(n => {
    const k = layerOf.get(n.id)!;
    return { id: n.id, x: leftOf(n.id), y: bandTop[k] + (bandHeight[k] - n.height) / 2, width: n.width, height: n.height, layer: k };
  });
  const placedById = new Map(placed.map(p => [p.id, p]));
  /** The tracks of a gap sit in the middle of the room left above the next row's flat lanes and tier label. */
  const trackY = (k: number, lane: number) => {
    const top = bandBottom[k] + TRACK_TOP;
    const bottom = bandTop[k + 1] - flatByLayer[k + 1] * o.laneStep - TRACK_BOTTOM;
    const used = (trackCount[k] - 1) * o.laneStep;
    return top + Math.max(0, (bottom - top - used) / 2) + lane * o.laneStep;
  };

  // --- routing
  const flatOrder = new Map<string, number>();
  for (let k = 0; k < layerCount; k++) {
    chains.filter(c => c.flat && layerOf.get(c.edge.source) === k)
      .sort((a, b) => Math.abs(cx.get(a.edge.source)! - cx.get(a.edge.target)!) - Math.abs(cx.get(b.edge.source)! - cx.get(b.edge.target)!) || byId(a.edge, b.edge))
      .forEach((c, i) => flatOrder.set(c.edge.id, i));
  }
  const routed: RoutedEdge[] = chains.map(c => {
    const e = c.edge;
    let pts: Point[];
    if (c.flat) {
      const a = placedById.get(e.source)!;
      const b = placedById.get(e.target)!;
      const lane = bandTop[a.layer] - (flatOrder.get(e.id)! + 1) * o.laneStep;
      const ax = portX.get(`${e.id}|${a.id}|top`)!;
      const bx = portX.get(`${e.id}|${b.id}|top`)!;
      pts = [{ x: ax, y: a.y }, { x: ax, y: lane }, { x: bx, y: lane }, { x: bx, y: b.y }];
    } else {
      const upper = placedById.get(c.items[0])!;
      const lower = placedById.get(c.items[c.items.length - 1])!;
      pts = [{ x: xAt(c, 0), y: upper.y + upper.height }];
      for (let i = 0; i + 1 < c.items.length; i++) {
        const lane = track.get(`${e.id}|${i}`);
        if (lane === undefined) continue;
        const y = trackY(itemLayer.get(c.items[i])!, lane);
        pts.push({ x: xAt(c, i), y }, { x: xAt(c, i + 1), y });
      }
      pts.push({ x: xAt(c, c.items.length - 1), y: lower.y });
      if (c.reversed) pts.reverse();
    }
    const segments = segmentsFromPoints(pts);
    return { id: e.id, source: e.source, target: e.target, points: pts, segments, path: orthogonalPath(pts), reversed: c.reversed, flat: c.flat, inCycle: inCycle(e), labelAt: labelPoint(pts) };
  });

  // A loop, not Math.max(...): a big graph has more reserved slots than a call may take arguments.
  let right = -Infinity;
  for (const p of placed) right = Math.max(right, p.x + p.width);
  for (const [id, x] of cx) right = Math.max(right, x + itemWidth.get(id)! / 2);
  const width = right + o.padding;
  const height = bandBottom[layerCount - 1] + o.padding;
  // Where two lines cross, the horizontal one bridges over the other (never a junction that is not there).
  const bridged = bridgedPaths(routed);
  for (const r of routed) r.path = bridged.get(r.id) ?? r.path;
  return { width, height, nodes: placed, edges: routed.sort(byId), layers: bandTop.map((top, index) => ({ index, top, bottom: bandBottom[index] })) };
}

function segmentsFromPoints(pts: Point[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a.x === b.x || a.y === b.y) out.push({ kind: 'line', to: b });
    else { const my = (a.y + b.y) / 2; out.push({ kind: 'curve', c1: { x: a.x, y: my }, c2: { x: b.x, y: my }, to: b }); }
  }
  return out;
}

const round = (n: number) => Math.round(n * 10) / 10;

/** A polyline of straight runs, drawn with small rounded bends. */
export function orthogonalPath(pts: Point[]): string {
  let d = `M${round(pts[0].x)},${round(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], p = pts[i], b = pts[i + 1];
    const l1 = Math.hypot(p.x - a.x, p.y - a.y), l2 = Math.hypot(b.x - p.x, b.y - p.y);
    const turn = (p.x - a.x) * (b.y - p.y) - (p.y - a.y) * (b.x - p.x);
    if (l1 < 0.01 || l2 < 0.01 || Math.abs(turn) < 0.01) { d += `L${round(p.x)},${round(p.y)}`; continue; }
    const r = Math.min(CORNER, l1 / 2, l2 / 2);
    d += `L${round(p.x - ((p.x - a.x) / l1) * r)},${round(p.y - ((p.y - a.y) / l1) * r)}`
      + `Q${round(p.x)},${round(p.y)} ${round(p.x + ((b.x - p.x) / l2) * r)},${round(p.y + ((b.y - p.y) / l2) * r)}`;
  }
  const z = pts[pts.length - 1];
  return `${d}L${round(z.x)},${round(z.y)}`;
}

/** The middle of the longest straight run, where a weight badge has the most room. */
function labelPoint(pts: Point[]): Point {
  let best = 1;
  let bestLength = -1;
  for (let i = 1; i < pts.length; i++) {
    const length = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (length > bestLength) { best = i; bestLength = length; }
  }
  return { x: (pts[best - 1].x + pts[best].x) / 2, y: (pts[best - 1].y + pts[best].y) / 2 };
}

/** Points along an edge for geometric checks and hit tests. */
export function samplePath(edge: RoutedEdge, perCurve = 24): Point[] {
  const out: Point[] = [edge.points[0]];
  let prev = edge.points[0];
  for (const s of edge.segments) {
    if (s.kind === 'line') out.push(s.to);
    else for (let i = 1; i <= perCurve; i++) {
      const t = i / perCurve;
      const u = 1 - t;
      out.push({
        x: u * u * u * prev.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.to.x,
        y: u * u * u * prev.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.to.y,
      });
    }
    prev = s.to;
  }
  return out;
}
