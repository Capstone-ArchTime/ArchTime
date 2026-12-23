// What changed between two snapshots, read for a person: the parts and links that appeared or went away first, then the
// parts whose content changed. compareC4 is the one source of what is added, removed, modified or the same, and of how
// many: this module orders and words its rows, and never joins, drops or reclassifies one. evolution (the same as in
// Compare) names splits, merges and renames.
import { compareC4, type Change, type Pair, type Row, type Side } from '../../features/c4/compare.ts';
import { evolution, type Evolution } from '../../features/c4/timeline.ts';
import type { C4Component, C4Relationship, ComponentView } from '@/features/c4/types';

/** Two views compared, whole: also what lies around an application, so the counts are those of the Compare page. */
export const pairOf = (a: Side, b: Side): Pair => ({ a, b, diff: compareC4(a, b) });

/** The same comparison with the words of `say` on it. What changed was decided before, so a translated label is never taken for a change. */
export function wordedPair(pair: Pair, say: (view: Side) => Side): Pair {
  const a = say(pair.a), b = say(pair.b);
  const all = (v: Side) => new Map([...('elements' in v ? v.elements : [...v.components, ...v.neighbors]), ...v.relationships].map(x => [x.id, x]));
  const left = all(a), right = all(b), names = new Map<string, string>();
  const rows = pair.diff.rows.map((r): Row => {
    const before = r.before && (left.get(r.before.id) ?? r.before) as Row['before'], after = r.after && (right.get(r.after.id) ?? r.after) as Row['after'];
    if (r.type === 'node') { const name = (after ?? before) as { name: string }; names.set(r.id, name.name); return { ...r, before, after, name: name.name }; }
    return { ...r, before, after };
  });
  const words = new Map(rows.map(r => [r.id, r]));
  const links = pair.diff.links.map(l => { const r = words.get(l.id)!, rel = (r.after ?? r.before) as C4Relationship; return { ...l, label: rel.label }; });
  for (const l of links) words.get(l.id)!.name = `${names.get(l.source)} → ${names.get(l.target)}`;
  return { a, b, diff: { rows, links } };
}

/**
 * `new`: a part none of whose predecessors is known. `regrouped`: it has no match either, but most of its files were
 * already there, in other parts: the code was gathered differently, it was not written between the two snapshots.
 * `near`, `far`: something around the application is, or is no longer, tied to one of its parts; it says nothing about
 * whether the thing itself came or went.
 */
export type Reading = 'new' | 'regrouped' | 'split' | 'merge' | 'rename' | 'gone' | 'near' | 'far' | 'link-new' | 'link-gone' | 'link-edited' | 'edited';
export interface ChangeItem { row: Row; reading: Reading; change: Exclude<Change, 'same'>; names?: string[] }

export const isComponent = (n: unknown): n is C4Component => !!n && typeof n === 'object' && 'members' in n;

/**
 * Two C3 views group files comparably only when the same method made both: a grouping saved by a project manager set
 * against one worked out by clustering differs because of who grouped, not because the code changed.
 */
export function sameGrouping(a: Pick<ComponentView, 'mapping'>, b: Pick<ComponentView, 'mapping'>): boolean {
  const x = a.mapping, y = b.mapping;
  if (!x || !y) return false;
  return x.source === y.source && x.generator === y.generator && x.algorithmVersion === y.algorithmVersion;
}

function readingOf(row: Row, pair: Pair, events: readonly Evolution[]): { reading: Reading; names?: string[] } {
  if (row.type === 'edge') return { reading: row.change === 'added' ? 'link-new' : row.change === 'removed' ? 'link-gone' : 'link-edited' };
  if ('components' in pair.b && !isComponent(row.after ?? row.before)) return { reading: row.change === 'added' ? 'near' : row.change === 'removed' ? 'far' : 'edited' };
  const event = events.find(e => (isComponent(row.after) && e.after.some(n => n.id === row.after!.id)) || (isComponent(row.before) && e.before.some(n => n.id === row.before!.id)));
  if (event && row.change !== 'same') return { reading: event.type, names: (event.type === 'merge' || row.after ? event.before : event.after).map(n => n.name) };
  if (row.change === 'removed') return { reading: 'gone' };
  if (row.change === 'added') {
    if (isComponent(row.after) && 'components' in pair.a) {
      const had = new Set(pair.a.components.flatMap(c => c.members.map(m => m.path)));
      const files = row.after.members;
      if (files.length && files.filter(f => had.has(f.path)).length * 2 > files.length) return { reading: 'regrouped' };
    }
    return { reading: 'new' };
  }
  return { reading: 'edited' };
}

const ORDER: Reading[] = ['new', 'split', 'merge', 'rename', 'regrouped', 'gone', 'near', 'far', 'link-new', 'link-gone', 'edited', 'link-edited'];
const size = (r: Row) => { const n = r.after ?? r.before; return isComponent(n) ? n.members.length : n && 'evidenceCount' in n ? n.evidenceCount : 0; };

export function changesOf(pair: Pair): ChangeItem[] {
  const events = 'components' in pair.a && 'components' in pair.b ? evolution(pair.a, pair.b) : [];
  return pair.diff.rows.filter(r => r.change !== 'same').map(row => ({ row, change: row.change as ChangeItem['change'], ...readingOf(row, pair, events) }))
    .sort((x, y) => ORDER.indexOf(x.reading) - ORDER.indexOf(y.reading) || size(y.row) - size(x.row) || x.row.name.localeCompare(y.row.name));
}

/** Changes to the shape of the drawing: parts or links that came or went (not a part whose content was edited). */
export const structural = (items: readonly ChangeItem[]) => items.filter(i => i.change !== 'modified' || i.reading === 'rename' || i.reading === 'split' || i.reading === 'merge');

interface Moved { added: number; removed: number; modified: number }
/** How many rows of compareC4 changed, by what they are: the parts, what lies around the application, the links. */
export interface Counts { parts: Moved; around: Moved; links: Moved }
export function countsOf(pair: Pair): Counts {
  const inside = 'components' in pair.b, none = (): Moved => ({ added: 0, removed: 0, modified: 0 });
  const out: Counts = { parts: none(), around: none(), links: none() };
  for (const r of pair.diff.rows) if (r.change !== 'same') out[r.type === 'edge' ? 'links' : inside && !isComponent(r.after ?? r.before) ? 'around' : 'parts'][r.change]++;
  return out;
}
/**
 * The three things a comparison can say. `structure`: a part or a link came or went. `inside`: none did, but some row
 * changed (a file joined a part, a link rests on other code). `none`: compareC4 found no difference in what it compares.
 */
export type Verdict = 'structure' | 'inside' | 'none';
export function verdictOf(c: Counts): Verdict {
  const all = [c.parts, c.around, c.links];
  return all.some(x => x.added + x.removed) ? 'structure' : all.some(x => x.modified) ? 'inside' : 'none';
}

/**
 * The other row of the same name when one went and one came: how many files the two share, of how many in all. Said
 * beside them, so a person can judge; compareC4 did not take them for one part, and neither does this.
 */
export function sameName(pair: Pair, row: Row): { row: Row; shared: number; total: number } | undefined {
  if (row.type !== 'node' || (row.change !== 'added' && row.change !== 'removed')) return undefined;
  const other = row.change === 'added' ? 'removed' : 'added', twins = pair.diff.rows.filter(r => r.type === 'node' && r.change === other && r.name === row.name);
  const a = row.after ?? row.before, b = twins[0]?.after ?? twins[0]?.before;
  if (twins.length !== 1 || !isComponent(a) || !isComponent(b)) return undefined;
  const files = new Set(a.members.map(m => m.path)), shared = b.members.filter(m => files.has(m.path)).length;
  return { row: twins[0], shared, total: a.members.length + b.members.length - shared };
}

/** Uses of something around the application that sit in files belonging to no part: why a tie may be missing here. */
export function unplaced(view: Side, neighbor: string): number {
  return 'components' in view ? (view.unattributed ?? []).filter(u => u.neighbor === neighbor).reduce((n, u) => n + u.items, 0) : 0;
}

/**
 * Ties to things around the application that are not on the later drawing. The map ties a service to a part through the
 * part's own files, so a tie that is gone says only that: `used` counts the places that still use the service, in files
 * that belong to no part. Nothing here says a service was taken out of the code.
 */
export function tiesGone(pair: Pair): { ties: number; used: number } {
  if (!('components' in pair.b)) return { ties: 0, used: 0 };
  const gone = pair.diff.rows.filter(r => r.type === 'node' && r.change === 'removed' && !isComponent(r.before));
  return { ties: gone.length, used: gone.reduce((n, r) => n + unplaced(pair.b, r.before!.id), 0) };
}

/**
 * The parts to draw first when there are many: every part that came or went, by size, then the parts they are linked to
 * most. `total` says how many there are, so the page can say what it left out.
 */
export function partsShown(pair: Pair, items: readonly ChangeItem[], limit: number, all: boolean | 'around' = false): { ids: Set<string>; total: number; changed: number } {
  const rows = pair.diff.rows.filter(r => r.type === 'node'), inside = 'components' in pair.b;
  // What lies around the application is on the map one level up; here it is drawn when a change is about it.
  const nodes = inside ? rows.filter(r => isComponent(r.after ?? r.before)) : rows;
  // Every link needs both its ends: the whole drawing holds what lies around as well.
  if (all === 'around') return { ids: new Set(rows.map(r => r.id)), total: nodes.length, changed: items.filter(i => i.row.type === 'node' && i.change !== 'modified').length };
  const changed = items.filter(i => i.row.type === 'node' && i.change !== 'modified').map(i => i.row.id);
  const around = changed.filter(id => !nodes.some(n => n.id === id));
  if (all || nodes.length <= limit) return { ids: new Set([...nodes.map(n => n.id), ...around]), total: nodes.length, changed: changed.length };
  const ids = new Set(changed.slice(0, Math.max(1, limit - 2)));
  if (!ids.size) for (const i of items) { if (ids.size >= limit - 2) break; if (i.row.type === 'node') ids.add(i.row.id); }
  const weight = new Map<string, number>();
  for (const l of pair.diff.links) {
    if (ids.has(l.source) && !ids.has(l.target)) weight.set(l.target, (weight.get(l.target) ?? 0) + l.evidenceCount);
    if (ids.has(l.target) && !ids.has(l.source)) weight.set(l.source, (weight.get(l.source) ?? 0) + l.evidenceCount);
  }
  const own = new Map(nodes.map(n => [n.id, n]));
  const near = [...weight].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).filter(([id]) => own.has(id) && own.get(id)!.change !== 'removed');
  for (const [id] of near) { if (ids.size >= limit) break; ids.add(id); }
  for (const n of [...nodes].sort((a, b) => size(b) - size(a))) { if (ids.size >= limit) break; ids.add(n.id); }
  return { ids, total: nodes.length, changed: changed.length };
}
