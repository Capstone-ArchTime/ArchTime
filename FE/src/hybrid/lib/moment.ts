// One moment of the architecture beside the one before it on the timeline: whether the two can be set side by side, and the
// later drawing with what came, what went and what changed in it marked. compareC4 decides what changed; nothing here does.
import type { Change, Pair, Row, Side } from '@/features/c4/compare';
import type { C4Component, C4Element, C4Relationship, ComponentView, ContainerView } from '@/features/c4/types';
import type { Step } from '@/features/c4/timeline';
import { pairOf, sameGrouping } from './changes.ts';
import type { Drawing } from './drawing.ts';

/** By which method the files were gathered into parts. */
export const groupingOf = (v: Side): string => ('components' in v && v.mapping ? [v.mapping.source, v.mapping.generator, v.mapping.algorithmVersion].join('/') : '');

/** `version`: read by two versions of the analysis. `mixed`: the parts were gathered by two methods. Neither says anything about the code. */
export type Beside = { status: 'ok'; pair: Pair } | { status: 'version' } | { status: 'mixed' };
export function beside(before: Side, after: Side): Beside {
  if (before.provenance.analysisVersion !== after.provenance.analysisVersion) return { status: 'version' };
  if ('components' in before && 'components' in after && !sameGrouping(before, after)) return { status: 'mixed' };
  return { status: 'ok', pair: pairOf(before, after) };
}

export interface Marked<V extends Side = Side> {
  /** The later view, with the parts and links that went still on it. */
  view: V;
  /** By the id it is drawn with. What is not named stayed as it was. */
  change: Map<string, Exclude<Change, 'same'>>;
  /** What went and has no place on this drawing, whole, so the page can say it and lead to where both sides are shown. */
  left: Row[];
}
/**
 * The later view with what went put back, to be drawn faded. Something that went and shares its id with something that is
 * there (compareC4 did not take them for one) is not drawn, nor are its links: a drawing has one card to an id. It is
 * listed in `left`.
 */
export function marked(pair: Pair): Marked {
  const b = pair.b, change: Marked['change'] = new Map(), left: Row[] = [], here = new Map<string, string>(), nodes: (C4Element | C4Component)[] = [], links: C4Relationship[] = [];
  const own = new Set([...('elements' in b ? b.elements : [...b.components, ...b.neighbors]), ...b.relationships].map(x => x.id));
  for (const r of pair.diff.rows) if (r.type === 'node') {
    const it = r.after ?? r.before!;
    if (!r.after && own.has(it.id)) { left.push(r); continue; }
    here.set(r.id, it.id);
    if (r.change !== 'same') change.set(it.id, r.change);
    if (!r.after) nodes.push(it as C4Element | C4Component);
  }
  const ends = new Map(pair.diff.links.map(l => [l.id, l]));
  for (const r of pair.diff.rows) if (r.type === 'edge' && r.change !== 'same') {
    const it = (r.after ?? r.before) as C4Relationship, source = here.get(ends.get(r.id)!.source), target = here.get(ends.get(r.id)!.target);
    if (r.after) change.set(it.id, r.change);
    else if (!own.has(it.id) && source && target) { change.set(it.id, 'removed'); links.push({ ...it, source, target }); }
    else left.push(r);
  }
  const relationships = [...b.relationships, ...links], isPart = (n: C4Element | C4Component): n is C4Component => 'members' in n;
  const view: ContainerView | ComponentView = 'elements' in b ? { ...b, elements: [...b.elements, ...nodes.filter((n): n is C4Element => !isPart(n))], relationships }
    : { ...b, components: [...b.components, ...nodes.filter(isPart)], neighbors: [...b.neighbors, ...nodes.filter((n): n is C4Element => !isPart(n))], relationships };
  return { view, change, left };
}
/** The marks put on a drawing of such a view. */
export const withMarks = (d: Drawing, change: Marked['change']): Drawing => ({ ...d, cards: d.cards.map(c => ({ ...c, change: change.get(c.id) ?? 'same', group: c.group?.map(g => ({ ...g, change: change.get(g.id) ?? 'same' })) })), wires: d.wires.map(w => ({ ...w, change: change.get(w.id) ?? 'same', group: w.group?.map(g => ({ ...g, change: change.get(g.id) ?? 'same' })) })) });

/** Where a snapshot is on the line; when it is not on it (another branch), the last commit of the line before it. */
export function placeOf(line: readonly Step[], points: readonly Pick<Step, 'id' | 'hash' | 'date' | 'title'>[], snapshotId: string | undefined): { at: number; near?: number; point?: Pick<Step, 'id' | 'hash' | 'date' | 'title'> } {
  const at = line.findIndex(s => s.id === snapshotId);
  if (at >= 0) return { at, point: line[at] };
  const point = points.find(p => p.id === snapshotId), day = point ? Date.parse(point.date) : NaN;
  let near = line.length - 1;
  while (near > 0 && Date.parse(line[near].date) > day) near--;
  return { at: -1, point, near: line.length ? near : undefined };
}
/** Commits of the branch between two moments of the line that were not analysed: known when both say where they are on it. */
export const missedBetween = (a: Pick<Step, 'timelineIndex'> | undefined, b: Pick<Step, 'timelineIndex'> | undefined): number =>
  typeof a?.timelineIndex === 'number' && typeof b?.timelineIndex === 'number' ? Math.max(0, b.timelineIndex - a.timelineIndex - 1) : 0;

/**
 * The two moments an address asks to compare, in the order they happened. With one named, it is the later one and the
 * commit it was mined against (else the one before it on the line) is the earlier. None named: the page chooses. One
 * moment named twice is no pair: that is said, and no other moment is put beside it.
 */
export function askedPair(line: readonly Step[], base: string | null | undefined, target: string | null | undefined): { a?: Step; b?: Step; turned?: boolean; first?: boolean; same?: Step } {
  const x = line.findIndex(s => s.id === base), y = line.findIndex(s => s.id === target);
  if (x >= 0 && x === y) return { same: line[x] };
  if (x >= 0 && y >= 0) return x < y ? { a: line[x], b: line[y] } : { a: line[y], b: line[x], turned: true };
  if (x >= 0 && y < 0) return x < line.length - 1 ? { a: line[x], b: line[line.length - 1] } : { a: line[x - 1], b: line[x] };
  if (y < 0) return {};
  return y === 0 ? { first: true } : { a: line.find(s => s.id === line[y].baseline?.id) ?? line[y - 1], b: line[y] };
}
