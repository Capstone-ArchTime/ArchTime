// How a comparison is told: which changes are gone through one by one, and which one is being told. A change is known by
// its name in keysOf (the part's id in the earlier view, or its own when it is new), never by its place in a list: the
// list is shorter in the simple view, so a place in it would name another change after switching.
import type { Pair, Row } from '@/features/c4/compare';
import { structural, type ChangeItem } from './changes.ts';

/** The changes to go through. Expert: all of them. Simple: what came or went, without the links a new part brings along; when nothing did, the parts changed inside. */
export function stepsOf(pair: Pair, items: readonly ChangeItem[], expert: boolean, keyOf: (rowId: string) => string, told?: string): ChangeItem[] {
  if (expert) return [...items];
  const shape = structural(items), ends = new Map(pair.diff.links.map(l => [l.id, l]));
  const moved = new Set(items.filter(i => i.row.type === 'node' && i.change !== 'modified').map(i => i.row.id));
  const bare = (r: Row) => { const l = ends.get(r.id); return !l || !(moved.has(l.source) || moved.has(l.target)); };
  const nodes = items.filter(i => i.row.type === 'node');
  const list = new Set(shape.length ? shape.filter(i => i.row.type === 'node' || bare(i.row)) : nodes.length ? nodes : items);
  // What was being told in the expert view stays in the story, also when the simple one would not have picked it.
  return items.filter(i => list.has(i) || (told !== undefined && keyOf(i.row.id) === told));
}

/** Where in the steps the change being told is; -1 when none is, or when this pair does not have it. */
export const toldAt = (steps: readonly ChangeItem[], keyOf: (rowId: string) => string, told: string | undefined): number =>
  told === undefined ? -1 : steps.findIndex(i => keyOf(i.row.id) === told);
