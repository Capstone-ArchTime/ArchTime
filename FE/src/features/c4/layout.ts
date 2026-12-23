// Where the boxes and lines of a C4 view go. Pure and deterministic: the same view always gives the same drawing.
//  - C2 (layoutContainers): people above the system boundary, the system's applications in a row inside it (callers on
//    the left), its data stores under the application that uses them, external systems in a column on the right. Lines
//    leave and enter boxes on the side facing the other end, spread along that side so they do not cross at the box.
//  - C3 and files (layoutComponents, layoutFiles): the layered layout of the Architecture Map (layoutGraph), with callers
//    pinned to the top row and data stores and external systems to the bottom row; its lines never cross a box.
import { layoutGraph, orthogonalPath } from '../architecture/layout.ts';
import { bridgedPaths } from '../architecture/bridges.ts';
import type { C4Element, C4ElementKind, C4Relationship, ComponentView, ContainerView, FileView } from './types.ts';

export interface Box { x: number; y: number; width: number; height: number }
/** `drill`: the box opens a level below, and keeps a line at its foot for saying so. */
export interface NodeText { title: string; kindLine: string[]; body: string[]; drill?: boolean }
export interface PlacedNode extends Box { inside?: boolean; layer?: number; name?: string; id: string; kind: C4ElementKind | 'component' | 'file'; text: NodeText }
export interface LabelSpot { x: number; y: number; anchor: 'start' | 'middle' | 'end' }
/** `icon`: a mark drawn before the label's text (`async`: lucide's Zap, as in the Feature Flow legend). */
export interface PlacedEdge { id: string; source: string; target: string; path: string; label: LabelSpot; text: string; icon?: 'async' }
/** `titleAt`: where the boundary's name sits (C2 puts it at the foot, clear of the lines coming down from the people). */
export interface DiagramLayout { width: number; height: number; boundary: (Box & { title: string; subtitle: string; titleAt?: 'top' | 'bottom' }) | null; nodes: PlacedNode[]; edges: PlacedEdge[] }

/** Words of each kind as the drawing writes them ("Container", "Data store"...), in the page's language. */
export type KindWords = Record<C4ElementKind | 'component' | 'file', string>;

/** Mixes two #rrggbb colours: t = 0 gives a, 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  if (!/^#[0-9a-f]{6}$/i.test(a) || !/^#[0-9a-f]{6}$/i.test(b)) return a;
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

const MARGIN = 40;
const PAD = 44;
const TITLE = 40;
export const NODE_WIDTH: Record<C4ElementKind | 'component' | 'file', number> = { person: 204, 'web-app': 252, api: 252, worker: 252, app: 252, datastore: 232, external: 236, component: 236, file: 236 };
const LINE = 15;
const NEIGHBOR_WIDTH = 180;
/** About how many characters fit on a line of `width` at the drawing's 11px detail size (Inter: ~6.3px a character). */
const charsFor = (width: number, px = 6.6) => Math.max(8, Math.floor((width - 32) / px));

/** Splits text into at most `max` lines of `chars` characters, on spaces; the last line ends with an ellipsis if cut. */
export function wrap(text: string, chars: number, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= chars) { line = next; continue; }
    if (line) lines.push(line);
    line = word.length > chars ? `${word.slice(0, chars - 1)}…` : word;
    if (lines.length === max) break;
  }
  if (line && lines.length < max) lines.push(line);
  if (lines.length === max && words.join(' ').length > lines.join(' ').length) lines[max - 1] = `${lines[max - 1].replace(/…$/, '').slice(0, chars - 1)}…`;
  return lines.slice(0, max);
}

/** The lines a box shows: its name, "[Kind: technologies]" and a short description. */
export function nodeText(el: { name: string; kind: C4ElementKind | 'component' | 'file'; technology?: string[]; description?: string; drillable?: boolean }, words: KindWords): NodeText {
  const width = NODE_WIDTH[el.kind];
  const kind = el.technology?.length ? `[${words[el.kind]}: ${el.technology.join(', ')}]` : `[${words[el.kind]}]`;
  return {
    title: wrap(el.name, charsFor(width, 8.2), 1)[0] ?? '',
    kindLine: wrap(kind, charsFor(width), 2),
    body: el.description ? wrap(el.description, charsFor(width), el.kind === 'file' || el.kind === 'external' ? 1 : 2) : [],
    ...(el.drillable ? { drill: true } : {}),
  };
}

/** Room above a box's text: the person's head, the top of the data store's cylinder. */
export const headRoom = (kind: PlacedNode['kind']) => (kind === 'person' ? 26 : kind === 'datastore' ? 14 : 0);
const heightOf = (text: NodeText, kind: PlacedNode['kind']) =>
  headRoom(kind) + 18 + 20 + text.kindLine.length * LINE + (text.body.length ? 6 + text.body.length * LINE : 0) + (text.drill ? 20 : 0) + 16;

const center = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

/** Room an edge's icon takes at the start of its label pill: an 11px mark and a 3px gap. */
export const ICON_ROOM = 14;
export const labelLead = (e: { icon?: PlacedEdge['icon'] }) => (e.icon ? ICON_ROOM : 0);
/** The width of a line's label pill as the canvas draws it (11.5px text), `lead` px wider for an icon. */
export const labelWidth = (text: string, lead = 0) => Math.max(28, text.length * 6.6 + 14 + lead);
/** The pill a label takes on the drawing. */
export function labelBox(spot: LabelSpot, text: string, lead = 0): Box {
  const w = labelWidth(text, lead);
  const x = spot.anchor === 'end' ? spot.x - w + 4 : spot.anchor === 'start' ? spot.x - 4 : spot.x - w / 2;
  return { x, y: spot.y - 12, width: w, height: 18 };
}
/** The space a boundary's title and subtitle take, as the canvas draws them (16px bold title, 11.5px subtitle). */
export function boundaryTitleBox(b: NonNullable<DiagramLayout['boundary']>): Box {
  const top = b.titleAt === 'bottom' ? b.y + b.height - 32 : b.y + 28;
  return { x: b.x + 16, y: top - 16, width: Math.max(b.title.length * 9.2, b.subtitle.length * 6.3) + 14, height: 40 };
}
const hits = (a: Box, b: Box, pad = 0) => a.x < b.x + b.width + pad && b.x < a.x + a.width + pad && a.y < b.y + b.height + pad && b.y < a.y + a.height + pad;
const area = (a: Box, b: Box) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/**
 * Puts every label where it covers no box and no other label: first its preferred spot, then spots along its own line
 * (each segment's middle and quarters, beside vertical runs), each also nudged up and down. When nothing is free, the
 * spot that covers least wins. Labels are placed longest line first, so short labels fill the gaps.
 */
function placeLabels(items: { id: string; text: string; lead?: number; preferred: LabelSpot; points?: { x: number; y: number }[] }[], boxes: Box[]): Map<string, LabelSpot> {
  const out = new Map<string, LabelSpot>();
  const taken: Box[] = [];
  for (const item of items) {
    if (!item.text && !item.lead) { out.set(item.id, item.preferred); continue; }
    const w = labelWidth(item.text, item.lead);
    const spots: LabelSpot[] = [item.preferred];
    const pts = item.points ?? [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const vertical = Math.abs(a.x - b.x) < 1;
      for (const t of [0.5, 0.3, 0.7, 0.15, 0.85]) {
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        spots.push({ x, y: y + 4, anchor: 'middle' });
        if (vertical) { spots.push({ x: x + w / 2 + 6, y: y + 4, anchor: 'middle' }, { x: x - w / 2 - 6, y: y + 4, anchor: 'middle' }); }
      }
    }
    const tried = spots.flatMap(s => [0, -19, 19, -38, 38].map(dy => ({ ...s, y: s.y + dy })));
    let best = tried[0], bestCost = Infinity;
    for (const spot of tried) {
      const box = labelBox(spot, item.text, item.lead);
      const cost = boxes.reduce((c, b) => c + (hits(box, b, 3) ? area(box, b) + 50 : 0), 0) + taken.reduce((c, b) => c + (hits(box, b, 2) ? area(box, b) + 50 : 0), 0);
      if (cost < bestCost) { best = spot; bestCost = cost; }
      if (cost === 0) break;
    }
    out.set(item.id, best);
    taken.push(labelBox(best, item.text, item.lead));
  }
  return out;
}
type Side = 'top' | 'right' | 'bottom' | 'left';

/** The side of `a` that faces `b`. */
function facing(a: Box, b: Box): Side {
  if (b.x >= a.x + a.width + 12) return 'right';
  if (b.x + b.width <= a.x - 12) return 'left';
  return center(b).y >= center(a).y ? 'bottom' : 'top';
}
const opposite: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/** Spreads the ends of the lines on each side of each box, ordered by where their other end is, so they do not cross. */
function ports(nodes: Map<string, Box>, rels: { id: string; source: string; target: string }[]) {
  const ends = new Map<string, { rel: string; end: 'source' | 'target'; side: Side; other: Box }[]>();
  for (const r of rels) {
    const s = nodes.get(r.source)!, t = nodes.get(r.target)!;
    const side = facing(s, t);
    const push = (id: string, end: 'source' | 'target', sd: Side, other: Box) => ends.set(`${id}:${sd}`, [...(ends.get(`${id}:${sd}`) ?? []), { rel: r.id, end, side: sd, other }]);
    push(r.source, 'source', side, t);
    push(r.target, 'target', opposite[side], s);
  }
  const at = new Map<string, { x: number; y: number; side: Side }>();
  for (const [key, list] of ends) {
    const box = nodes.get(key.slice(0, key.lastIndexOf(':')))!;
    const vertical = list[0].side === 'left' || list[0].side === 'right';
    list.sort((a, b) => (vertical ? center(a.other).y - center(b.other).y : center(a.other).x - center(b.other).x) || (a.rel < b.rel ? -1 : 1));
    list.forEach((p, i) => {
      const f = (i + 1) / (list.length + 1);
      const x = p.side === 'left' ? box.x : p.side === 'right' ? box.x + box.width : box.x + 18 + f * (box.width - 36);
      const y = p.side === 'top' ? box.y : p.side === 'bottom' ? box.y + box.height : box.y + 14 + f * (box.height - 28);
      at.set(`${p.rel}:${p.end}`, { x, y, side: p.side });
    });
  }
  return at;
}

/** A smooth line between two ports, leaving and entering square to their sides. */
function curve(a: { x: number; y: number; side: Side }, b: { x: number; y: number; side: Side }): string {
  const pull = (p: typeof a, d: number) => (p.side === 'left' ? { x: p.x - d, y: p.y } : p.side === 'right' ? { x: p.x + d, y: p.y } : p.side === 'top' ? { x: p.x, y: p.y - d } : { x: p.x, y: p.y + d });
  const d = Math.max(36, Math.hypot(b.x - a.x, b.y - a.y) * 0.42);
  const c1 = pull(a, d), c2 = pull(b, d);
  return `M${a.x.toFixed(1)},${a.y.toFixed(1)} C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
}

/** Applications ordered so callers come before what they call (data order breaks ties and cycles). */
function callerOrder(apps: C4Element[], rels: C4Relationship[]): C4Element[] {
  const ids = new Set(apps.map(a => a.id));
  const indegree = new Map(apps.map(a => [a.id, 0]));
  for (const r of rels) if (ids.has(r.source) && ids.has(r.target) && r.source !== r.target) indegree.set(r.target, indegree.get(r.target)! + 1);
  const out: C4Element[] = [];
  const left = [...apps];
  while (left.length) {
    const i = Math.max(0, left.findIndex(a => indegree.get(a.id) === 0));
    const [next] = left.splice(i, 1);
    out.push(next);
    for (const r of rels) if (r.source === next.id && indegree.has(r.target)) indegree.set(r.target, indegree.get(r.target)! - 1);
  }
  return out;
}

/** Moves boxes of one row right as little as needed so they keep `gap` between them, in the given order. */
function spread(boxes: Box[], gap: number) {
  for (let i = 1; i < boxes.length; i++) boxes[i].x = Math.max(boxes[i].x, boxes[i - 1].x + boxes[i - 1].width + gap);
}

export function layoutContainers(view: Pick<ContainerView, 'system' | 'elements' | 'relationships'>, words: KindWords, subtitle: string): DiagramLayout {
  const els = view.elements;
  const text = new Map(els.map(e => [e.id, nodeText(e, words)]));
  const placed = new Map<string, PlacedNode>();
  const place = (e: C4Element, x: number, y: number, height?: number) => {
    const t = text.get(e.id)!;
    const node: PlacedNode = { id: e.id, kind: e.kind, name: e.name, inside: !e.outside && e.kind !== 'person', text: t, x, y, width: NODE_WIDTH[e.kind], height: height ?? heightOf(t, e.kind) };
    placed.set(e.id, node);
    return node;
  };
  const rels = view.relationships.filter(r => r.source !== r.target && els.some(e => e.id === r.source) && els.some(e => e.id === r.target));
  const inside = els.filter(e => !e.outside);
  const apps = callerOrder(inside.filter(e => e.kind !== 'datastore'), rels);
  const stores = inside.filter(e => e.kind === 'datastore');
  const people = els.filter(e => e.kind === 'person');
  const externals = els.filter(e => e.outside && e.kind !== 'person');

  // Inside the boundary: one row of applications (room for a label between two), the data stores under them.
  const APP_GAP = 160;
  const appHeight = Math.max(0, ...apps.map(a => heightOf(text.get(a.id)!, a.kind)));
  const top = 0;
  const rowY = top + PAD;
  apps.forEach((a, i) => place(a, PAD + i * (NODE_WIDTH[a.kind] + APP_GAP), rowY, appHeight));
  const storeY = rowY + appHeight + 96;
  const storeHeight = Math.max(0, ...stores.map(s => heightOf(text.get(s.id)!, s.kind)));
  const storeBoxes = stores.map(s => {
    const user = apps.find(a => rels.some(r => (r.source === a.id && r.target === s.id) || (r.target === a.id && r.source === s.id)));
    const cx = user ? center(placed.get(user.id)!).x : PAD + NODE_WIDTH.datastore / 2;
    return place(s, cx - NODE_WIDTH[s.kind] / 2, storeY, storeHeight);
  }).sort((a, b) => a.x - b.x);
  spread(storeBoxes, 60);
  const insideBoxes = [...placed.values()];
  const right = Math.max(PAD + 200, ...insideBoxes.map(b => b.x + b.width)) + PAD;
  const bottom = Math.max(rowY + 120, ...insideBoxes.map(b => b.y + b.height)) + PAD + TITLE;
  const boundary = { x: 0, y: top, width: right, height: bottom - top, title: view.system.name, subtitle, titleAt: 'bottom' as const };

  // People above the boundary, over what they use.
  const personHeight = Math.max(0, ...people.map(p => heightOf(text.get(p.id)!, p.kind)));
  const personBoxes = people.map(p => {
    const used = rels.filter(r => r.source === p.id).map(r => placed.get(r.target)).filter((b): b is PlacedNode => !!b);
    const cx = used.length ? used.reduce((s, b) => s + center(b).x, 0) / used.length : boundary.width / 2;
    return place(p, cx - NODE_WIDTH.person / 2, top - 70 - personHeight, personHeight);
  }).sort((a, b) => a.x - b.x);
  spread(personBoxes, 40);

  // External systems in a column right of the boundary, ordered by where their partner is, centred on the boundary.
  const EXT_GAP = 20;
  const extX = boundary.x + boundary.width + 190;
  const partnerY = (e: C4Element) => {
    const ys = rels.filter(r => r.target === e.id || r.source === e.id).map(r => placed.get(r.target === e.id ? r.source : r.target)).filter((b): b is PlacedNode => !!b).map(b => center(b).y);
    return ys.length ? Math.min(...ys) : boundary.y + boundary.height / 2;
  };
  const ordered = externals.map((e, i) => ({ e, i, y: partnerY(e) })).sort((a, b) => a.y - b.y || a.i - b.i).map(x => x.e);
  const heights = ordered.map(e => heightOf(text.get(e.id)!, e.kind));
  const extHeight = Math.max(0, ...heights);
  const total = ordered.length * extHeight + Math.max(0, ordered.length - 1) * EXT_GAP;
  // Centred on the boundary, but never above the people nor further down than needed: the drawing stays as short as it can.
  const highest = Math.min(boundary.y, ...personBoxes.map(b => b.y));
  const lowest = boundary.y + boundary.height;
  let y = Math.min(Math.max(boundary.y + boundary.height / 2 - total / 2, highest), Math.max(highest, lowest - total));
  for (const e of ordered) { place(e, extX, y, extHeight); y += extHeight + EXT_GAP; }

  // Lines: from the facing sides, spread along them; labels beside the line, never over a box.
  const boxes = new Map([...placed].map(([id, b]) => [id, b as Box]));
  const port = ports(boxes, rels);
  const edges: PlacedEdge[] = rels.map(r => {
    const a = port.get(`${r.id}:source`)!, b = port.get(`${r.id}:target`)!;
    const toOutside = els.find(e => e.id === r.target)?.outside && b.side === 'left';
    const label: LabelSpot = toOutside ? { x: b.x - 14, y: b.y - 8, anchor: 'end' }
      : a.side === 'left' || a.side === 'right' ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 9, anchor: 'middle' }
      : { x: a.x + (b.x - a.x) * 0.3 + 10, y: a.y + (b.y - a.y) * 0.3 + 4, anchor: 'start' };
    return { id: r.id, source: r.source, target: r.target, path: curve(a, b), label, text: r.label };
  });
  const spots = placeLabels(edges.map(e => ({ id: e.id, text: e.text, preferred: e.label })), [...placed.values(), boundaryTitleBox(boundary)]);
  return normalize({ width: 0, height: 0, boundary, nodes: [...placed.values()], edges: edges.map(e => ({ ...e, label: spots.get(e.id)! })) });
}

/** Moves everything so the drawing (boxes and labels) starts at the margin, and measures it. */
function normalize(layout: DiagramLayout): DiagramLayout {
  const labels = layout.edges.filter(e => e.text || e.icon).map(e => labelBox(e.label, e.text, labelLead(e)));
  const boxes: Box[] = [...layout.nodes, ...(layout.boundary ? [layout.boundary, boundaryTitleBox(layout.boundary)] : []), ...labels];
  // Return lanes can extend beyond all cards and labels, including above a horizontal layout.
  for (const e of layout.edges) {
    const pairs = [...e.path.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)];
    if (!pairs.length) continue;
    const xs = pairs.map(p => Number(p[1])), ys = pairs.map(p => Number(p[2]));
    const x = Math.min(...xs), y = Math.min(...ys);
    boxes.push({ x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y });
  }
  if (!boxes.length) return { ...layout, width: MARGIN * 2, height: MARGIN * 2 };
  const dx = MARGIN - Math.min(...boxes.map(b => b.x)), dy = MARGIN - Math.min(...boxes.map(b => b.y));
  const move = (s: string) => s.replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_, x, y) => `${(Number(x) + dx).toFixed(1)},${(Number(y) + dy).toFixed(1)}`);
  const nodes = layout.nodes.map(n => ({ ...n, x: n.x + dx, y: n.y + dy }));
  const boundary = layout.boundary ? { ...layout.boundary, x: layout.boundary.x + dx, y: layout.boundary.y + dy } : null;
  const edges = layout.edges.map(e => ({ ...e, path: move(e.path), label: { ...e.label, x: e.label.x + dx, y: e.label.y + dy } }));
  return {
    nodes, boundary, edges,
    width: Math.max(...boxes.map(b => b.x + b.width)) + dx + MARGIN,
    height: Math.max(...boxes.map(b => b.y + b.height)) + dy + MARGIN,
  };
}

type Layered = { name?: string; id: string; kind: PlacedNode['kind']; text: NodeText; layer?: number; inside: boolean; width?: number };

/** The layered drawing of `items` (boxes) and `links`, with a boundary around the boxes marked `inside`. */
type Link = { id: string; source: string; target: string; text: string; icon?: PlacedEdge['icon'] };

function layered(items: Layered[], links: Link[], boundary: { title: string; subtitle: string } | null, horizontal = false, compact = false): DiagramLayout {
  // One height for the boxes inside the boundary, one for the context boxes outside it.
  const heightIn = Math.max(0, ...items.filter(i => i.inside).map(i => heightOf(i.text, i.kind)));
  const heightOut = Math.max(0, ...items.filter(i => !i.inside).map(i => heightOf(i.text, i.kind)));
  // Route in layer coordinates. Transpose rectangles before routing so text always stays upright.
  const topContext = boundary && items.some(i => !i.inside && i.layer === -1);
  const layerGap = horizontal
    ? Math.max(98, ...links.map(link => labelWidth(link.text, labelLead(link)) + 16))
    : compact ? (topContext ? 64 : 52) : 78;
  const graph = layoutGraph(items.map(i => {
    const w = i.width ?? NODE_WIDTH[i.kind], h = i.inside ? heightIn : heightOut;
    return { id: i.id, width: horizontal ? h : w, height: horizontal ? w : h, layer: i.layer };
  }),
    links.map(l => ({ id: l.id, source: l.source, target: l.target })), { layerGap, nodeGap: compact ? 20 : 40, padding: 0, laneStep: compact ? 10 : 13 });
  if (horizontal) {
    const swap = ({ x, y }: { x: number; y: number }) => ({ x: y, y: x });
    for (const n of graph.nodes) Object.assign(n, swap(n), { width: n.height, height: n.width });
    for (const e of graph.edges) {
      e.points = e.points.map(swap);
      e.path = orthogonalPath(e.points);
      e.labelAt = swap(e.labelAt);
    }
  }
  const byId = new Map(items.map(i => [i.id, i]));
  const nodes: PlacedNode[] = graph.nodes.map(n => ({ ...byId.get(n.id)!, x: n.x, y: n.y, width: n.width, height: n.height }));
  const inner = nodes.filter(n => byId.get(n.id)!.inside);
  const frame = boundary && inner.length ? (() => {
    const x0 = Math.min(...inner.map(n => n.x)) - PAD, y0 = Math.min(...inner.map(n => n.y)) - (compact ? 60 : PAD + TITLE - 8);
    return { x: x0, y: y0, width: Math.max(...inner.map(n => n.x + n.width)) + PAD - x0, height: Math.max(...inner.map(n => n.y + n.height)) + PAD - y0, ...boundary };
  })() : null;
  const text = new Map(links.map(l => [l.id, l.text]));
  const icon = new Map(links.filter(l => l.icon).map(l => [l.id, l.icon!]));
  const routed = [...graph.edges].sort((a, b) => b.points.length - a.points.length || (a.id < b.id ? -1 : 1));
  const spots = placeLabels(routed.map(e => ({ id: e.id, text: text.get(e.id) ?? '', lead: labelLead({ icon: icon.get(e.id) }), preferred: { x: e.labelAt.x, y: e.labelAt.y + 4, anchor: 'middle' as const }, points: e.points })), frame ? [...nodes, boundaryTitleBox(frame)] : nodes);
  // Where two lines cross, the horizontal one bridges over the other (never a junction that is not there).
  const paths = bridgedPaths(graph.edges.map(e => ({ id: e.id, points: e.points })));
  const edges: PlacedEdge[] = graph.edges.map(e => ({ id: e.id, source: e.source, target: e.target, path: paths.get(e.id) ?? e.path, label: spots.get(e.id)!, text: text.get(e.id) ?? '', ...(icon.has(e.id) ? { icon: icon.get(e.id) } : {}) }));
  return normalize({ width: 0, height: 0, boundary: frame, nodes, edges });
}

/**
 * C3: the container's components inside its boundary; the containers that call them on the top row, the data stores and
 * external systems they use on the bottom row. `only` keeps a focus set (and the neighbours linked to it).
 */
export function layoutComponents(view: Pick<ComponentView, 'container' | 'components' | 'neighbors' | 'relationships'>, words: KindWords, subtitle: string, only?: string[], context = true): DiagramLayout {
  const keep = only ? new Set(only) : new Set(view.components.map(c => c.id));
  const comps = view.components.filter(c => keep.has(c.id));
  // Without context, only the lines between the components drawn remain.
  const rels = view.relationships.filter(r => (context ? keep.has(r.source) || keep.has(r.target) : keep.has(r.source) && keep.has(r.target)) && r.source !== r.target);
  const linked = new Set(rels.flatMap(r => [r.source, r.target]));
  const neighbors = view.neighbors.filter(n => linked.has(n.id));
  const callers = new Set(rels.filter(r => keep.has(r.target) && !keep.has(r.source)).map(r => r.source));
  const items: Layered[] = [
    ...comps.map(c => ({ id: c.id, name: c.name, kind: 'component' as const, text: nodeText({ name: c.name, kind: 'component', description: c.responsibility, drillable: true }, words), inside: true })),
    // Context boxes keep their name and kind only, so the components stay the largest thing drawn.
    ...neighbors.map(n => ({ id: n.id, name: n.name, kind: n.kind, text: nodeText({ ...n, description: undefined, drillable: false }, words), layer: callers.has(n.id) ? -1 : 1000, inside: false, width: NEIGHBOR_WIDTH })),
  ];
  const present = new Set(items.map(i => i.id));
  return layered(items, rels.filter(r => present.has(r.source) && present.has(r.target)).map(r => ({ id: r.id, source: r.source, target: r.target, text: r.label })), { title: view.container.name, subtitle });
}

/** A component's files (inside its boundary) and the files of other components they import or are imported by. */
export function layoutFiles(view: Pick<FileView, 'component' | 'files' | 'edges'>, words: KindWords, subtitle: string, componentName: (id: string) => string): DiagramLayout {
  const members = new Set(view.files.filter(f => f.member).map(f => f.path));
  // Files of other components sit outside the boundary: those importing a member above it, the others below.
  const importsMember = new Set(view.edges.filter(e => members.has(e.to) && !members.has(e.from)).map(e => e.from));
  const items: Layered[] = view.files.map(f => {
    const name = f.path.split('/').pop() ?? f.path;
    const folder = f.path.split('/').slice(0, -1).join('/');
    const text = { title: wrap(name, charsFor(NODE_WIDTH.file, 7.6), 1)[0] ?? name, kindLine: [f.member ? `[${words.file}${f.lines ? ` · ${f.lines}` : ''}]` : `[${componentName(f.componentId)}]`], body: [wrap(folder, charsFor(NODE_WIDTH.file, 6), 1)[0] ?? ''] };
    return { id: f.path, kind: 'file' as const, text, inside: f.member, ...(f.member ? {} : { layer: importsMember.has(f.path) && !view.edges.some(e => e.from !== f.path && members.has(e.from) && e.to === f.path) ? -1 : 1000 }) };
  });
  return layered(items, view.edges.map((e, i) => ({ id: `f${i}`, source: e.from, target: e.to, text: '' })), { title: view.component.name, subtitle });
}

/** A box of a step diagram (Feature Flow): drawn as the C4 kind given, with its own lines of text. */
export interface StepItem { id: string; kind: PlacedNode['kind']; title: string; kindLine: string; body?: string }
/**
 * A Feature Flow: its steps in layers from the endpoint down (callers above what they call), no boundary. The text is
 * the caller's own (name, kind and component, file and line); nothing is added to the steps given.
 */
export function layoutSteps(items: StepItem[], links: Link[]): DiagramLayout {
  const width = NODE_WIDTH.component;
  const present = new Set(items.map(i => i.id));
  return layered(items.map(i => ({
    id: i.id, name: i.title, kind: i.kind, inside: true, width,
    text: { title: wrap(i.title, charsFor(width, 7.6), 1)[0] ?? i.title, kindLine: wrap(i.kindLine, charsFor(width), 1), body: i.body ? wrap(i.body, charsFor(width, 6), 1) : [] },
  })), links.filter(l => present.has(l.source) && present.has(l.target) && l.source !== l.target), null);
}

/** Re-route an already filtered drawing. Keep the IDs used by the inspector and the original context pins. */
export function reflow(base: DiagramLayout, horizontal: boolean, compact: boolean): DiagramLayout {
  const items = base.nodes.map(n => {
    const inside = n.inside ?? true;
    const layer = n.layer ?? (inside ? undefined : n.kind === 'person' ? -1 : 1000);
    const text = compact ? { title: n.text.title, kindLine: n.text.kindLine.slice(0, 1), body: [] } : n.text;
    return { id: n.id, kind: n.kind, name: n.name, text, width: n.width, inside, layer };
  });
  const b = base.boundary;
  return layered(items, base.edges, b && { title: b.title, subtitle: b.subtitle }, horizontal, compact);
}

/** Above this many files, a component's files open on its own files only (a reversible filter, as for C3). */
export const FILES_OVERVIEW = 40;
/** The first filter of a component's files: its own files only when the drawing would be large. */
export function defaultFileFocus(view: Pick<FileView, 'files'>): string {
  return view.files.length > FILES_OVERVIEW && view.files.some(f => !f.member) ? MEMBERS_ONLY : '';
}
export const MEMBERS_ONLY = '@members';

/**
 * Keep the selected file even if it has no imports. Preserve edge order for the inspector. `@members` keeps the component's
 * own files and the imports between them; the files of other components are left out of the drawing, not of the data.
 */
export function focusFiles(view: FileView, path?: string): FileView {
  if (path === MEMBERS_ONLY) {
    const members = new Set(view.files.filter(f => f.member).map(f => f.path));
    return { ...view, files: view.files.filter(f => members.has(f.path)), edges: view.edges.filter(e => members.has(e.from) && members.has(e.to)) };
  }
  if (!path || !view.files.some(f => f.path === path && f.member)) return view;
  const edges = view.edges.filter(e => e.from === path || e.to === path);
  const paths = new Set([path, ...edges.flatMap(e => [e.from, e.to])]);
  return { ...view, files: view.files.filter(f => paths.has(f.path)), edges };
}

/** A reversible initial filter for large automatic diagrams. Never truncate the actual mapping. */
export function overviewIds(view: ComponentView): string[] | undefined {
  if (view.mapping?.source !== 'proposed' || view.components.length <= 15 || view.focus.length) return undefined;
  return [...view.components].sort((a, b) => b.members.length - a.members.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, 6).map(c => c.id);
}
