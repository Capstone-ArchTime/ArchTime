// From a step of a journey to the architecture: which application, which part and which line of code it is, and what to
// say when one of them is not known. A place is only what the flow and the C4 view of the same snapshot say; a step that
// has none keeps the place of the code that calls it, and says why.
import type { FeatureFlow, FlowBasis, FlowNode } from '../../features/c4/flow.ts';
import type { C4Element, ComponentView, ContainerView } from '../../features/c4/types';
import type { JourneyStep } from '../../features/c4/journey.ts';
import type { ArtName } from '../assets/registry.ts';
import type { Place } from './journey.ts';

export type LineKind = 'written' | 'called' | 'read' | 'write' | 'use' | 'out' | 'unresolved';
export interface CodeLine { what: LineKind; file: string; line: number; code?: string }
/** One step of the journey, as something with a place. */
export interface Point {
  name: string; kind: FlowNode['kind']; basis: FlowBasis;
  /** The flow's own box and the call that reaches it: what tells two steps in one part apart. */
  node?: string; edge?: string;
  /** The application, the part and the file of its code; of the code that calls it when it is not code of this system. */
  container?: string; component?: string; file?: string;
  /** The data store or outside system it is, by its id among the applications. */
  element?: string;
  /** Nothing on the map stands for it: what is called is not known, or the applications read hold no such system. */
  miss?: 'unresolved' | 'outside';
  lines: CodeLine[];
  /** The call of its own code that the way goes on by. */
  calls?: { name: string; file: string; line: number };
}
/** A scene of the journey: what it was called there, and its steps. `says`: how a branch is known. */
export interface Stop { title: string; art: ArtName; place: Place; points: Point[]; says?: string }
export interface Trip {
  v: 1; question: string;
  /** The snapshot the journey was read at, and its commit. */
  snapshotId: string; hash: string;
  /** The whole of it; one written before 3.3.1 has only the short one. */
  commit?: string;
  stops: Stop[];
  /** The stop looked at; -1: the whole way. */
  at: number;
  /** The step of the stop whose evidence was opened. */
  pick?: Asked;
  /** Evidence of a branch the way does not take: looked at instead of a stop, and never numbered as one. */
  side?: Stop;
  /** Evidence that could be told to no step and no branch. */
  lost?: boolean;
  /** What the way itself does, and the other things the same code does. */
  way?: string; others?: Stop[];
  /** The journey's place in the browser's history, and its address: the way back. */
  idx?: number; back: string;
  /** What its entry kept (the walk, the question): handed back when the way back is a new entry. */
  left?: object;
}

/** A piece of evidence, by its own box and call: a part alone can hold several steps. */
export interface Asked { node: string; edge?: string }
export const isAsked = (p: Point, a: Asked) => p.node === a.node && (a.edge === undefined || p.edge === a.edge);
/** The stop a piece of evidence is. `scene`: the one its page was opened for, when it was a scene of the way. */
export function stopOf(stops: readonly Stop[], a: Asked & { scene?: number }): number | undefined {
  const has = (s?: Stop) => !!s?.points.some(p => isAsked(p, a));
  if (a.scene !== undefined) return has(stops[a.scene]) ? a.scene : undefined;
  const at = stops.findIndex(has);
  return at < 0 ? undefined : at;
}

const LINE: Record<string, LineKind> = { DATABASE_READ: 'read', DATABASE_WRITE: 'write', DATABASE_ACCESS: 'use', EXTERNAL_API: 'out' };

/** The steps of a way, placed. `elements`: the applications, stores and systems of the same snapshot. `next`: the step after these. */
export function pointsOf(steps: readonly JourneyStep[], flow: Pick<FeatureFlow, 'nodes' | 'edges'>, elements: readonly Pick<C4Element, 'id' | 'key'>[], next?: JourneyStep): Point[] {
  const byId = new Map(flow.nodes.map(n => [n.id, n]));
  const named = (id: string) => elements.find(e => e.id === id || e.key === id)?.id;
  /** The store a model is kept in, by the flow's own edge to it. */
  const storeOf = (n: FlowNode) => { const to = n.kind === 'datastore' ? n.id : flow.edges.find(e => e.source === n.id && byId.get(e.target)?.kind === 'datastore')?.target; return to && named(to.replace(/^store:/, '')) || (to && named(to)); };
  let code: FlowNode | undefined;
  return steps.map(({ node: n, via }, i) => {
    const base = { name: n.name, kind: n.kind, basis: n.basis, node: n.id, edge: via?.id }, after = steps[i + 1] ?? next;
    const calls = after?.via?.at && after.via.source === n.id && after.node.kind !== 'unresolved' ? { name: after.node.name, ...after.via.at } : undefined;
    if (n.containerId) {
      code = n;
      const lines: CodeLine[] = n.file && n.startLine ? [{ what: 'written', file: n.file, line: n.startLine }] : [];
      if (via?.at && byId.get(via.source)?.containerId === n.containerId) lines.push({ what: 'called', ...via.at });
      return { ...base, container: n.containerId, component: n.componentId, file: n.file, lines, calls };
    }
    const caller = (via && byId.get(via.source)?.containerId ? byId.get(via.source) : undefined) ?? code;
    const element = n.kind === 'external' ? named(n.id) : n.kind === 'model' || n.kind === 'datastore' ? storeOf(n) : undefined;
    const at = via?.at ?? (n.file && n.startLine ? { file: n.file, line: n.startLine } : undefined);
    return { ...base, container: caller?.containerId, component: caller?.componentId, file: caller?.file, element,
      miss: element ? undefined : n.kind === 'unresolved' ? 'unresolved' as const : 'outside' as const,
      lines: at ? [{ what: n.kind === 'unresolved' ? 'unresolved' as const : LINE[via?.kind ?? ''] ?? 'use', ...at }] : [] };
  });
}

/** Why a step is not the card it is shown at, or has none. */
export type Why = 'unresolved' | 'outside' | 'no-container' | 'not-grouped';
export interface Found { id?: string; why?: Why }
/** The card a step is, in one drawing. With `why`, the card is the code that calls it, not the step itself. */
export function findIn(view: ContainerView | ComponentView, p: Point): Found {
  if ('elements' in view) {
    const has = (id?: string) => (id && view.elements.some(e => e.id === id) ? id : undefined);
    if (p.element && has(p.element)) return { id: p.element };
    const id = has(p.container);
    return { id, why: p.miss ?? (p.element ? 'outside' : id ? undefined : 'no-container') };
  }
  const near = (id?: string) => (id && view.neighbors.some(e => e.id === id) ? id : undefined);
  if (p.element && near(p.element)) return { id: p.element };
  if (p.container !== view.container.id) return near(p.container) ? { id: p.container } : { why: 'no-container' };
  // By its id; a step of the web application names only its file, which one part holds.
  const id = (view.components.find(c => c.id === p.component) ?? view.components.find(c => c.members.some(x => x.path === p.file)))?.id;
  return { id, why: p.miss ?? (p.element ? 'outside' : id ? undefined : 'not-grouped') };
}

/** From one stop to the next, in another card. `wire`: the relation the drawing has for it, in that direction. */
export interface Hop { from: string; to: string; stop: number; wire?: string; /** The drawing only has the opposite one. */ against?: boolean }
/** A step of a stop that is not on the drawing. */
export interface Gap { name: string; why: Why }
export interface RouteOn {
  /** The stops at each card, and those it only makes the call of: where that call goes is not on the drawing. */
  cards: Map<string, number[]>; calls: Map<string, number[]>;
  hops: Hop[]; at: Found[];
  /** Of each stop, the steps that could not be placed. */
  gaps: Gap[][];
}
/**
 * The whole way, on one drawing. Nothing is joined that the drawing does not join, and nothing over a step that is not
 * there: what comes after it starts again. A step only its caller stands for ends the way at the caller.
 */
export function routeOn(view: ContainerView | ComponentView, stops: readonly Stop[]): RouteOn {
  const cards = new Map<string, number[]>(), calls = new Map<string, number[]>(), hops: Hop[] = [], at: Found[] = [], gaps: Gap[][] = [];
  const mark = (to: Map<string, number[]>, id: string, i: number) => { const list = to.get(id) ?? to.set(id, []).get(id)!; if (list.at(-1) !== i) list.push(i); };
  let last: string | undefined;
  stops.forEach((s, i) => {
    const found = s.points.map(p => findIn(view, p));
    at.push(found.find(f => f.id && !f.why) ?? found.find(f => f.id) ?? found[0] ?? {});
    gaps.push(found.flatMap((f, k) => (f.why ? [{ name: s.points[k].name, why: f.why }] : [])));
    if (!found.length) last = undefined;
    for (const { id, why } of found) {
      if (id) mark(why ? calls : cards, id, i);
      if (!id || why) { last = undefined; continue; }
      if (last && last !== id) {
        const wire = view.relationships.find(r => r.source === last && r.target === id)?.id;
        hops.push({ from: last, to: id, stop: i, wire, against: !wire && view.relationships.some(r => r.source === id && r.target === last) });
      }
      last = id;
    }
  });
  return { cards, calls, hops, at, gaps };
}

/** "1–3, 6": the numbers of the stops at one card. */
export function numbersOf(stops: readonly number[]): string {
  const out: string[] = [];
  for (let i = 0; i < stops.length; i++) {
    const from = i;
    while (stops[i + 1] === stops[i] + 1) i++;
    out.push(from === i ? `${stops[i] + 1}` : `${stops[from] + 1}–${stops[i] + 1}`);
  }
  return out.join(', ');
}

/** The application whose inside shows a stop. */
export const homeOf = (s: Stop | undefined) => s?.points.find(p => p.container)?.container;

/** The trip handed to the page (history state), when there is one this version wrote. */
export function tripIn(state: unknown): Trip | undefined {
  const t = (state as { trip?: Trip } | null)?.trip;
  return t && t.v === 1 && Array.isArray(t.stops) && t.stops.length > 0 && typeof t.snapshotId === 'string' && typeof t.back === 'string' ? { ...t, at: Math.max(-1, Math.min(t.stops.length - 1, Math.trunc(t.at) || 0)) } : undefined;
}
/** How to go back: by so many entries when the journey's own is still behind this one, else by opening its address with what it kept. */
export function wayBack(trip: Trip, now: number | null | undefined): number | { to: string; state?: object } {
  return typeof trip.idx === 'number' && typeof now === 'number' && now > trip.idx ? trip.idx - now : { to: trip.back, state: trip.left };
}
/** An address part ("#project=…") that also names the snapshot. */
export function pinned(hash: string, snapshotId: string, projectId: string | undefined): string {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  // The workspace goes with it: an address without one (every link into the workspace) has its snapshot passed over.
  if (projectId) q.set('project', projectId);
  q.set('snapshot', snapshotId);
  return `#${q}`;
}
