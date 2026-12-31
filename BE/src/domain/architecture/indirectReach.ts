// Whether a component still gets to another one although no import between the two is left: through files no component
// owns, or by a path that leads there but cannot be followed. Going through a component of the diagram is no way around: the
// diagram and the rules speak about that dependency themselves. Used before a finding is called resolved (UC-41).
//
// Pure and deterministic, like conformance.ts.

import { isAnalyzable, resolveSpecifier } from "./buildView.js";
import { componentOf, type ConformanceComponent, type ImportRef } from "./conformance.js";

export interface ReachGraph { nodes: readonly { id: string; computed?: number }[]; edges: readonly { source: string; target: string }[] }

export interface Reach {
  /** The imports on the ways from the source to the target, or to a file that hides where it goes. Empty: none is known. */
  ways: ImportRef[];
  /** A way to the target was found. */
  reaches: boolean;
  /** Files on the way that name more modules by a path worked out while running than `seen` says, and how many. */
  blind: Map<string, number>;
  /** The same count for every file the source gets to without passing another component. */
  computed: Map<string, number>;
  /** Every import read, to tell which ones a later commit removed. */
  has(from: string, to: string): boolean;
}

/** `seen`: the computed paths known when the dependency was last there. Without it no file counts as hiding one. */
export function reachOf(graph: ReachGraph, components: ConformanceComponent[], source: string, target: string, seen?: ReadonlyMap<string, number>): Reach {
  const files = new Set(graph.nodes.map(n => n.id));
  const owner = new Map<string, string | null>();
  const ownerOf = (file: string) => {
    if (!owner.has(file)) owner.set(file, componentOf(file, components));
    return owner.get(file)!;
  };
  const out = new Map<string, Set<string>>();
  for (const e of graph.edges) {
    const to = resolveSpecifier(files, e.source, e.target) ?? e.target;
    if (to !== e.source) out.set(e.source, (out.get(e.source) ?? new Set<string>()).add(to));
  }
  const starts = [...files].filter(f => isAnalyzable(f) && ownerOf(f) === source);
  // A file outside the diagram is passed through, and one of the source the check does not look at (a test, build output).
  const reached = new Set(starts), queue = [...starts], ends: ImportRef[] = [];
  const importers = new Map<string, Set<string>>();
  while (queue.length) {
    const from = queue.pop()!;
    for (const to of out.get(from) ?? []) {
      const of = ownerOf(to);
      if (of === target) { ends.push({ from, to }); continue; }
      if (!files.has(to) || (of !== null && of !== source)) continue;
      importers.set(to, (importers.get(to) ?? new Set<string>()).add(from));
      if (!reached.has(to)) { reached.add(to); queue.push(to); }
    }
  }
  const computed = new Map(graph.nodes.filter(n => n.computed && reached.has(n.id)).map(n => [n.id, n.computed!]));
  const blind = new Map([...computed].filter(([file, n]) => seen && n > (seen.get(file) ?? 0)));
  const ways = new Map(ends.map(e => [`${e.from}\u0000${e.to}`, e]));
  const back = [...new Set([...ends.map(e => e.from), ...blind.keys()])], done = new Set(back);
  while (back.length) {
    const to = back.pop()!;
    for (const from of importers.get(to) ?? []) {
      ways.set(`${from}\u0000${to}`, { from, to });
      if (!done.has(from)) { done.add(from); back.push(from); }
    }
  }
  return { ways: [...ways.values()], reaches: ends.length > 0, blind, computed, has: (from, to) => !!out.get(from)?.has(to) };
}

/** Whether the files changed since `before` explain that the ways around it had are closed in `now`. */
export function waysCut(before: Reach, now: Reach, changed: ReadonlySet<string> | null): boolean {
  if (!changed || now.reaches || now.blind.size) return false;
  const removed = before.ways.filter(w => !now.has(w.from, w.to));
  const opened = [...before.blind].filter(([file, n]) => (now.computed.get(file) ?? 0) < n && !removed.some(w => w.to === file)).map(([file]) => file);
  if (!removed.length && !opened.length) return false;
  return removed.every(w => changed.has(w.from) || changed.has(w.to)) && opened.every(f => changed.has(f));
}
