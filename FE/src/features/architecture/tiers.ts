// Readability helpers for the component map: two-line card titles, the folder a component mostly lives in, and tiers
// (the rows of the layered layout) that can be folded into one box while another part of the map is studied.
import type { ComponentRole } from './types.ts';
import type { GraphLayout } from './layout.ts';
import type { Scene, SceneEdge, SceneNode } from './scene.ts';

/** Ids of folded-tier boxes; never a component id (those come from the server's id alphabet). */
export const TIER_PREFIX = 'tier:';

const BREAK_AFTER = /[\s/_\-.]/;

/**
 * True for the id of an arrow drawn into or out of a folded row (collapseTiers names it `source->target`, one or both
 * ends a row's box) while that row is folded. Such an arrow is not in the unfolded scene, so the viewer accepts it from
 * the URL through this check; once its row opens, the id no longer passes and the selection lapses.
 */
export function isFoldedEdgeId(id: string, folded: Iterable<number>, components: Pick<ReadonlySet<string>, 'has'>): boolean {
  const rows = new Set([...folded].map(r => `${TIER_PREFIX}${r}`));
  const cut = id.indexOf('->');
  if (cut < 0 || !rows.size) return false;
  const ends = [id.slice(0, cut), id.slice(cut + 2)];
  return ends[0] !== ends[1] && ends.some(e => rows.has(e)) && ends.every(e => rows.has(e) || components.has(e));
}

/**
 * A title on at most two lines of `max` characters. It breaks after a space or separator, or between a lower-case
 * letter and an upper-case one (OrderController -> Order / Controller); without such a point it cuts at `max`. Only the
 * second line is shortened with "…".
 */
export function wrapTitle(text: string, max: number): [string] | [string, string] {
  const room = Math.max(2, Math.floor(max));
  if (text.length <= room) return [text];
  let cut = -1;
  for (let i = 1; i <= room && i < text.length; i++) {
    const prev = text[i - 1], ch = text[i];
    if (BREAK_AFTER.test(prev) || (/[a-z0-9]/.test(prev) && /[A-Z]/.test(ch))) cut = i;
  }
  if (cut < Math.ceil(room / 3)) cut = room; // a break this early would waste the first line
  const first = text.slice(0, cut).trimEnd();
  const rest = text.slice(cut).trimStart();
  if (!rest) return [first];
  return [first, rest.length > room ? `${rest.slice(0, room - 1)}…` : rest];
}

/** The folder holding most of these files ('.' for the repository root); ties go to the shorter, then alphabetical. '' for none. */
export function mainFolder(paths: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const p of paths) {
    const at = p.lastIndexOf('/');
    const dir = at < 0 ? '.' : p.slice(0, at);
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  let best = '';
  let bestCount = 0;
  for (const [dir, n] of counts) {
    if (n > bestCount || (n === bestCount && (dir.length < best.length || (dir.length === best.length && dir < best)))) { best = dir; bestCount = n; }
  }
  return best;
}

/** Which row of the layout each node sits in. */
export function tierOf(layout: GraphLayout): Map<string, number> {
  return new Map(layout.nodes.map(n => [n.id, n.layer]));
}

export interface TierBand {
  index: number;
  /** The most common roles in the row, most frequent first (at most two); empty for a folded row. */
  roles: ComponentRole[];
  /** Components in the row (for a folded row: how many the box stands for). */
  count: number;
  collapsed: boolean;
}

/** One band per row of the drawn layout, described by what is in it. */
export function tierBands(scene: Scene, layout: GraphLayout): TierBand[] {
  const byId = new Map(scene.nodes.map(n => [n.id, n]));
  return layout.layers.map(({ index }) => {
    const nodes = layout.nodes.filter(p => p.layer === index).map(p => byId.get(p.id)).filter((n): n is SceneNode => !!n);
    const folded = nodes.find(n => n.kind === 'tier');
    if (folded) return { index, roles: [], count: folded.members ?? 0, collapsed: true };
    const counts = new Map<ComponentRole, number>();
    for (const n of nodes) if (n.role) counts.set(n.role, (counts.get(n.role) ?? 0) + 1);
    const roles = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 2).map(([r]) => r);
    return { index, roles, count: nodes.length, collapsed: false };
  });
}

export interface TierText { title: string; subtitle: string; aria: string; hint: string }

/**
 * The component map with the given rows folded: each folded row becomes one box, edges to its components are merged
 * into one edge per pair (weights added), and edges inside it disappear. Every node keeps its row as a layer hint so
 * the rest of the map does not move. Edges between unfolded components keep their ids, so selections stay valid.
 */
export function collapseTiers(scene: Scene, rows: ReadonlyMap<string, number>, collapsed: ReadonlySet<number>, text: (row: number, count: number) => TierText): Scene {
  if (!collapsed.size || scene.mode !== 'components') return scene;
  const owner = (id: string) => {
    const row = rows.get(id);
    return row !== undefined && collapsed.has(row) ? `${TIER_PREFIX}${row}` : id;
  };
  const nodes: SceneNode[] = [];
  const folded = new Map<number, number>();
  for (const n of scene.nodes) {
    const row = rows.get(n.id);
    if (row !== undefined && collapsed.has(row)) folded.set(row, (folded.get(row) ?? 0) + 1);
    else nodes.push({ ...n, layer: row ?? n.layer });
  }
  for (const [row, count] of [...folded].sort((a, b) => a[0] - b[0])) {
    const t = text(row, count);
    nodes.push({ id: `${TIER_PREFIX}${row}`, kind: 'tier', title: t.title, subtitle: t.subtitle, aria: t.aria, hint: t.hint, width: 196, height: 52, layer: row, members: count });
  }
  const edges = new Map<string, SceneEdge>();
  for (const e of scene.edges) {
    const source = owner(e.source), target = owner(e.target);
    if (source === target) continue;
    if (source === e.source && target === e.target) { edges.set(e.id, e); continue; }
    const id = `${source}->${target}`;
    const merged = edges.get(id) ?? { id, source, target, weight: 0, evidence: [], kinds: {} };
    merged.weight += e.weight;
    merged.evidence = [...merged.evidence, ...e.evidence];
    const kinds = { ...merged.kinds };
    for (const [k, v] of Object.entries(e.kinds) as [keyof SceneEdge['kinds'], number][]) kinds[k] = (kinds[k] ?? 0) + v;
    merged.kinds = kinds;
    edges.set(id, merged);
  }
  return { ...scene, nodes, edges: [...edges.values()] };
}
