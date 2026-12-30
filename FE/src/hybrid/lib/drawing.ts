// What a Hybrid drawing holds: cards and wires made from one C4 view, or from a pair of them laid on one shared
// arrangement (so a part stands in the same place before and after). A card says nothing the analysis did not.
import type { Change, Pair } from '@/features/c4/compare';
import type { C4Component, C4Element, C4Relationship, ComponentView, ContainerView } from '@/features/c4/types';
import { artOf, type ArtName } from '../assets/registry.ts';
import { arrange, wayColumns, componentColumns, containerColumns, heaviest, narrowColumns, seated, type Arrangement, type Seats } from './arrange.ts';

export interface Card {
  id: string; name: string; sub: string; mono: boolean; art: ArtName; outside: boolean; change: Change; kind?: C4Element['kind']; drill?: string;
  /** What the analysis found. A group has none of its own: it is only its members, drawn together. */
  node?: C4Element | C4Component; group?: Card[];
  /** Linked to more parts than any other: how many. */
  hub?: number;
  /** Drawn for what is around: not a part of what the view is about. */
  around?: boolean;
  /** The same part as the earlier view of a pair found it: what `sideOf` draws before. */
  was?: Card;
}
export interface Wire { id: string; source: string; target: string; label: string; change: Change; weight: number; rel: C4Relationship; /** Its id in the view it was read from, and which side that is. */ from: 'before' | 'after'; /** The links it stands for, when it leads to a group. */ group?: Wire[]; /** The same link as the earlier view of a pair found it. */ was?: Pick<Wire, 'rel' | 'label' | 'weight' | 'from'> }
export interface Drawing { cards: Card[]; wires: Wire[]; plan: Arrangement; size: CardSize; parts: { shown: number; total: number }; links: { shown: number; total: number } }
/** `tall`: the picture over the name, for the parts of an application, where a way through several has to fit side by side. */
export type CardSize = 'large' | 'small' | 'tall';
export const SIZES: Record<CardSize, { w: number; h: number; art: number }> = { large: { w: 250, h: 96, art: 70 }, small: { w: 208, h: 68, art: 44 }, tall: { w: 172, h: 158, art: 78 } };
const HUB = { w: 268, h: 128 }, GROUP_ROW = 30;
export const boxOf = (c: Card, size: CardSize) => (c.group ? { w: 264, h: 46 + c.group.length * GROUP_ROW } : c.hub && size === 'large' ? HUB : SIZES[size]);

/** From this many files on, a component is pictured as a stack of blocks rather than one: the picture says its size, nothing else. */
const LARGE = 30;
const isComponent = (n: C4Element | C4Component): n is C4Component => 'members' in n;
export type Say = { files: (n: number) => string; kind: (k: C4Element['kind']) => string; outside: (n: number) => string };

export function cardOf(node: C4Element | C4Component, say: Say, id = node.id, change: Change = 'same'): Card {
  if (isComponent(node)) return { id, name: node.name, sub: say.files(node.members.length), mono: false, art: node.members.length >= LARGE ? 'module' : 'component', outside: false, change, node };
  const tech = node.technology.slice(0, 2).join(' · ');
  return { id, name: node.name, sub: tech || say.kind(node.kind), mono: !!tech, art: artOf(node), outside: node.outside, change, kind: node.kind, node, drill: node.drillable ? node.id : undefined };
}
const wireOf = (r: C4Relationship): Wire => ({ id: r.id, source: r.source, target: r.target, label: r.label, change: 'same', weight: r.evidenceCount, rel: r, from: 'after' });

/** The id of the card that stands for the systems outside. */
export const OUTSIDE = 'group:outside';
const MANY = 4;
/**
 * The systems outside as one card, when there are many: the simple view's first look. The card is a frame round parts the
 * analysis found, each named on it; the lines to it are their lines, drawn once per part they leave from. Nothing is
 * added and nothing is lost: taken apart, the same parts and links are there. `apart`: what is being looked at, which stays by itself.
 */
export function gathered(cards: Card[], wires: Wire[], say: Say, apart: readonly (string | undefined)[] = []): { cards: Card[]; wires: Wire[] } {
  const out = cards.filter(c => c.outside);
  if (out.length < MANY || out.some(c => apart.includes(c.id))) return { cards, wires };
  const ids = new Set(out.map(c => c.id)), into = new Map<string, Wire[]>();
  // One that starts a call inwards is not only something used: it keeps its place.
  if (wires.some(w => ids.has(w.source))) return { cards, wires };
  for (const w of wires) if (ids.has(w.target)) into.set(w.source, [...(into.get(w.source) ?? []), w]);
  const group: Card = { id: OUTSIDE, name: say.outside(out.length), sub: '', mono: false, art: 'external-api', outside: true, change: 'same', kind: 'external', group: out };
  return {
    cards: [...cards.filter(c => !ids.has(c.id)), group],
    wires: [...wires.filter(w => !ids.has(w.target)), ...[...into].map(([source, list]): Wire => ({ ...list[0], id: `${OUTSIDE}<${source}`, source, target: OUTSIDE, label: '', weight: list.reduce((n, w) => n + w.weight, 0), group: list }))],
  };
}
/** The part linked to the most others, when there is one: the middle of the picture, by the links alone. */
export function hubOf(cards: readonly Card[], wires: readonly Wire[]): { id: string; links: number } | undefined {
  const near = new Map(cards.map(c => [c.id, new Set<string>()]));
  for (const w of wires) if (w.source !== w.target) { near.get(w.source)?.add(w.target); near.get(w.target)?.add(w.source); }
  const [first, second] = [...near].map(([id, to]) => ({ id, links: to.size })).sort((a, b) => b.links - a.links);
  return first && first.links >= 3 && first.links > (second?.links ?? 0) ? first : undefined;
}

/** Rows per column that keep the drawing near the shape of the space it is given. */
export const rowsFor = (n: number, size: CardSize, aspect: number) => Math.max(2, Math.min(n, Math.round(Math.sqrt(n * (SIZES[size].w + 80) / (SIZES[size].h + 24) / Math.max(0.5, aspect)))));

/** Where the parts of a scene (a workspace, a level) stood last, so the next snapshot of it is drawn in the same places. */
const scenes = new Map<string, { seats: Seats; tops: Map<number, number> }>();
/**
 * Every part a scene has shown so far. All of them keep room in the arrangement, also at a commit that does not have them,
 * so moving along the timeline neither moves a part nor changes the zoom: what appears, appears where it will stay.
 */
const casts = new Map<string, Map<string, Card>>();
function castOf(scene: string | undefined): Map<string, Card> {
  if (!scene) return new Map();
  const cast = casts.get(scene) ?? new Map<string, Card>();
  casts.delete(scene); casts.set(scene, cast);
  if (casts.size > 12) casts.delete(casts.keys().next().value!);
  return cast;
}
/** Arranges the whole cast, then leaves in the drawing only the parts this commit (or pair) has. */
function staged(cards: Card[], cast: Map<string, Card>, draw: (all: Card[]) => Drawing): Drawing {
  for (const c of cards) cast.set(c.id, c);
  const d = draw([...cast.values()]), here = new Set(cards.map(c => c.id));
  // What lies around an application is drawn for context: "6 of 34 parts" counts the parts.
  const parts = cards.filter(c => c.node && isComponent(c.node));
  return { ...d, cards, plan: { ...d.plan, cards: d.plan.cards.filter(c => here.has(c.id)) }, parts: { ...d.parts, shown: (parts.length ? parts : cards).length } };
}

function finish(cards: Card[], wires: Wire[], containers: boolean, size: CardSize, aspect: number, total: { parts: number; links: number }, maxWires: number, scene?: string, align?: 'top', wanted?: ReadonlySet<string>, way?: readonly string[], column = false): Drawing {
  const shown = heaviest(wires, maxWires, wanted);
  const kinds = containers ? cards.map(c => ({ id: c.id, kind: c.kind! })) : [], narrow = containers && aspect < 2;
  const along = !containers && way ? wayColumns(cards.map(c => c.id), way, rowsFor(cards.length, size, aspect)) : undefined;
  const cols = column ? new Map(cards.map(c => [c.id, 0])) : along ? along.cols : narrow ? narrowColumns(kinds) : containers ? containerColumns(kinds)
    : componentColumns(cards.map(c => c.id), wires, rowsFor(cards.length, size, aspect));
  let order = (along ? along.order.map(id => cards.find(c => c.id === id)!) : cards).map(c => ({ id: c.id, ...boxOf(c, size), col: cols.get(c.id) ?? 0 }));
  const rank = ['person', 'web-app', 'api', 'worker', 'app', 'datastore', 'external'];
  if (containers && !column) { const of = new Map(kinds.map(k => [k.id, rank.indexOf(k.kind)])); order = order.sort((a, b) => of.get(a.id)! - of.get(b.id)!); }
  const before = scene ? scenes.get(scene) : undefined, seats = seated(order.map(o => o.id), cols, before?.seats, containers || along || column ? Infinity : rowsFor(cards.length, size, aspect));
  order = order.map(o => ({ ...o, col: seats.get(o.id)!.col })).sort((a, b) => a.col - b.col || seats.get(a.id)!.row - seats.get(b.id)!.row);
  const plan = arrange(order, shown, size !== 'small' ? { colGap: size === 'tall' ? 60 : 88, rowGap: size === 'tall' ? 30 : 24, padding: 22, align: along ? 'top' : undefined, edge: !!scene, tops: before?.tops } : { colGap: containers ? 56 : 68, rowGap: 22, padding: containers ? 20 : 12, align: align ?? (containers && !narrow ? 'middle' : 'top'), edge: align === 'top' || !!scene, tops: before?.tops });
  if (scene) {
    const tops = new Map<number, number>();
    for (const c of plan.cards) { const col = seats.get(c.id)!.col; tops.set(col, Math.min(tops.get(col) ?? Infinity, c.y)); }
    scenes.delete(scene); scenes.set(scene, { seats, tops }); if (scenes.size > 12) scenes.delete(scenes.keys().next().value!);
  }
  return { cards, wires: shown, plan, size, parts: { shown: cards.length, total: total.parts }, links: { shown: shown.length, total: total.links } };
}

/** The parts of one view to draw first: the ones the others are linked to most. */
export function leading(view: ComponentView, limit: number): Set<string> {
  const weight = new Map(view.components.map(c => [c.id, 0]));
  for (const r of view.relationships) for (const id of [r.source, r.target]) if (weight.has(id)) weight.set(id, weight.get(id)! + r.evidenceCount);
  return new Set([...weight].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([id]) => id));
}

export interface ViewOptions { aspect: number; maxParts: number; maxWires: number; /** Every part. */ all: boolean; /** Every link between the parts drawn. */ allLinks?: boolean; /** Drawings of one scene keep the places of their parts. */ scene?: string; /** The parts being looked at: always among those drawn, and taken out of a group. */ keep?: string | readonly string[]; /** What lies around an application (other applications, stores, systems) to draw with its parts, by id. */ around?: ReadonlySet<string>; /** How large the parts of an application are drawn. */ size?: CardSize; /** The link being looked at. */ wire?: string; /** Links that are drawn whatever the limit. */ wires?: ReadonlySet<string>; /** The parts of an application in the order of a way through them: laid out so it reads from left to right. */ way?: readonly string[]; /** Gather the systems outside. */ gather?: boolean }
export function drawingOf(view: ContainerView | ComponentView, say: Say, o: ViewOptions): Drawing {
  const held = typeof o.keep === 'string' ? [o.keep] : o.keep ?? [];
  if ('elements' in view) {
    const eye = view.relationships.find(r => r.id === o.wire);
    const each = view.elements.map(e => cardOf(e, say)), lines = view.relationships.map(wireOf), hub = hubOf(each, lines);
    const { cards, wires } = o.gather ? gathered(each.map(c => (c.id === hub?.id ? { ...c, hub: hub.links } : c)), lines, say, [...held, eye?.source, eye?.target]) : { cards: each, wires: lines };
    return staged(cards, castOf(o.scene && `${o.scene}|${cards.some(c => c.group)}`), all => finish(all, wires, true, 'large', o.aspect, { parts: cards.length, links: wires.length }, Infinity, o.scene && `${o.scene}|${cards.some(c => c.group)}`));
  }
  const keep = o.all || view.components.length <= o.maxParts ? new Set(view.components.map(c => c.id)) : leading(view, o.maxParts);
  const own = new Set(view.components.map(c => c.id)), eye = view.relationships.find(r => r.id === o.wire);
  for (const id of [...held, eye?.source, eye?.target]) if (id && own.has(id)) keep.add(id);
  // Links to the applications around it belong to the map one level up, unless they are asked for.
  const near = view.neighbors.filter(n => o.around?.has(n.id)), beside = new Set(near.map(n => n.id)), here = (id: string) => own.has(id) || beside.has(id);
  const inside = view.relationships.filter(r => here(r.source) && here(r.target) && (own.has(r.source) || own.has(r.target)));
  const cast = castOf(o.scene);
  for (const id of cast.keys()) if (own.has(id)) keep.add(id);
  for (const id of beside) keep.add(id);
  return staged([...view.components.filter(c => keep.has(c.id)).map(c => cardOf(c, say)), ...near.map(n => ({ ...cardOf(n, say), around: true }))], cast, all => finish(all, inside.filter(r => keep.has(r.source) && keep.has(r.target)).map(wireOf),
    false, o.size ?? 'small', o.aspect, { parts: view.components.length, links: inside.length }, o.allLinks ? Infinity : o.maxWires, o.scene, undefined, new Set([...(o.wire ? [o.wire] : []), ...(o.wires ?? [])]), o.way));
}

/**
 * Names that hold while the later commit moves: compareC4 numbers its rows afresh for each pair, so a part is known here
 * by its id in the earlier view (a part that is new, by its own id).
 */
export function keysOf(pair: Pair): (rowId: string) => string {
  const rows = new Map(pair.diff.rows.map(r => [r.id, r]));
  const node = (id: string) => { const r = rows.get(id)!; return r.before ? r.before.id : `+${r.after!.id}`; };
  const link = new Map(pair.diff.links.map(l => { const r = rows.get(l.id)!; return [l.id, `${node(l.source)}>${node(l.target)}#${(r.before ?? r.after)!.id}`]; }));
  return id => link.get(id) ?? node(id);
}

/**
 * Both sides of a comparison on one arrangement. `ids` are the row ids of the parts to draw (see partsShown). `told` is the
 * row being told or whose evidence is open: a part, or a link with both its ends, is drawn whatever the limits say.
 * `column`: one under the other, what is told first, where two do not fit side by side at a size that is read.
 */
export function pairDrawing(pair: Pair, ids: ReadonlySet<string>, say: Say, o: { aspect: number; maxWires: number; scene?: string; told?: string; column?: boolean }): Drawing {
  const eye = pair.diff.links.find(l => l.id === o.told), always = new Set(eye ? [eye.source, eye.target] : o.told ? [o.told] : []);
  const nodes = pair.diff.rows.filter(r => r.type === 'node'), edges = new Map(pair.diff.rows.map(r => [r.id, r])), key = keysOf(pair);
  // The first drawing of a scene picks its parts; after it, only a part that came or went joins them.
  const cast = castOf(o.scene), first = !cast.size;
  const cards = nodes.filter(r => cast.has(key(r.id)) || always.has(r.id) || (ids.has(r.id) && (first || r.change === 'added' || r.change === 'removed'))).map(r => {
    const card = (n: C4Element | C4Component) => cardOf(n, say, key(r.id), r.change), now = card((r.after ?? r.before) as C4Element | C4Component);
    return r.before && r.after ? { ...now, was: card(r.before as C4Element | C4Component) } : now;
  });
  if (o.column) { const ends = eye ? [key(eye.source), key(eye.target)] : [...always].map(key), at = (c: Card) => (ends.indexOf(c.id) + 1 || ends.length + 1); cards.sort((a, b) => at(a) - at(b)); }
  const all: Wire[] = pair.diff.links.map(l => { const r = edges.get(l.id)!; return { id: key(l.id), source: key(l.source), target: key(l.target), label: l.label, change: r.change, weight: l.evidenceCount, rel: (r.after ?? r.before) as C4Relationship, from: r.after ? 'after' : 'before',
    ...(r.before && r.after ? { was: { rel: r.before as C4Relationship, label: (r.before as C4Relationship).label, weight: (r.before as C4Relationship).evidenceCount, from: 'before' as const } } : {}) }; });
  const has = new Set(cards.map(c => c.id)), drawn = all.filter(w => has.has(w.source) && has.has(w.target));
  // A link that came or went is why the drawing is looked at: it goes before those that stayed, and the one being told
  // before all of them. It comes on top of the limit: going from one change to the next takes no other line away.
  const moved = drawn.filter(w => w.change === 'added' || w.change === 'removed').sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id)).slice(0, o.maxWires);
  const rest = heaviest(drawn.filter(w => !moved.includes(w)), Math.max(0, o.maxWires - moved.length)), wanted = eye && key(eye.id);
  const kept = drawn.filter(w => moved.includes(w) || rest.includes(w) || w.id === wanted);
  return staged(cards, cast, every => finish(every, kept, 'elements' in pair.b, 'small', o.aspect, { parts: 'elements' in pair.b ? nodes.length : nodes.filter(r => isComponent((r.after ?? r.before) as C4Element | C4Component)).length, links: all.length }, Infinity, o.scene, 'top', undefined, undefined, o.column));
}
/** The side of a shared drawing that existed before, or after, each saying what that commit has. Places stay. */
export const sideOf = (d: Drawing, side: 'before' | 'after'): Drawing => {
  const gone: Change = side === 'before' ? 'added' : 'removed';
  const then = side === 'before';
  const cards = d.cards.filter(c => c.change !== gone).map(c => (then && c.was ? c.was : c)), has = new Set(cards.map(c => c.id));
  const wires = d.wires.filter(w => w.change !== gone && has.has(w.source) && has.has(w.target)).map(w => (then && w.was ? { ...w, ...w.was } : w)), kept = new Set(wires.map(w => w.id));
  return { ...d, cards, wires, plan: { ...d.plan, cards: d.plan.cards.filter(c => has.has(c.id)), routes: d.plan.routes.filter(r => kept.has(r.id)) } };
};
