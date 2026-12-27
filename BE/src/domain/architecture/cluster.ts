// Deterministic grouping of source files into components.
// Louvain modularity optimisation on the dependency graph (plus a light pull towards files that share a folder),
// followed by rules that keep the component count inside a target range. No randomness: the same graph always
// produces the same groups, whatever order the input arrives in.

export interface ClusterGraph {
  files: string[];
  /** Directed dependencies; direction is ignored for grouping. */
  edges: { source: string; target: string; weight?: number }[];
}
export interface ClusterOptions {
  minComponents: number;
  maxComponents: number;
  /** Groups with fewer files than this are folded into a neighbour. */
  minSize: number;
  /** Strength of the pull between files in the same folder (a dependency counts as 1). */
  folderAffinity: number;
  /**
   * Also links every folder to the folder it lies in, with the same strength. Without it, parts of the code that import
   * nothing from each other (the packages of a monorepo, a language whose imports are not read) stay apart whatever their
   * number, so the count of components misses the range and one group can end up with most of the files.
   */
  folderTree: boolean;
  /** Splits a group with more than a quarter of the files, and folds groups so that none passes a quarter unless the smallest one fits nowhere else (foldTo). */
  splitFirst: boolean;
}

/**
 * The versions of the grouping. A stored mapping keeps the name of the one it was computed with.
 * cluster-louvain-1 is the method frozen for the research evaluation (ARCHTIME_METHOD=v1, config/method.ts).
 */
export type ClusterAlgorithm = 'cluster-louvain-1' | 'cluster-louvain-2';
export const CLUSTER_ALGORITHMS: Record<ClusterAlgorithm, Pick<ClusterOptions, 'folderTree' | 'splitFirst'>> = {
  'cluster-louvain-1': { folderTree: false, splitFirst: false },
  'cluster-louvain-2': { folderTree: true, splitFirst: true },
};
export interface ClusterResult {
  groups: string[][];
  /** Files that connect to nothing else and could not be placed with confidence. */
  leftovers: string[];
  resolution: number;
}

export const DEFAULT_CLUSTER_OPTIONS: ClusterOptions = { minComponents: 8, maxComponents: 15, minSize: 2, folderAffinity: 0.5, ...CLUSTER_ALGORITHMS['cluster-louvain-2'] };

type Adj = Map<number, number>[];

function louvain(n: number, links: Adj, gamma: number): number[] {
  let adj: Adj = links.map(m => new Map(m));
  let self: number[] = new Array(n).fill(0);
  let size = n;
  let membership = Array.from({ length: n }, (_, i) => i);

  for (let level = 0; level < 20; level++) {
    const degree = adj.map((m, i) => [...m.values()].reduce((s, w) => s + w, 0) + 2 * self[i]);
    const m2 = degree.reduce((s, d) => s + d, 0);
    if (m2 === 0) break;
    const comm = Array.from({ length: size }, (_, i) => i);
    const total = [...degree];
    let moved = false;
    for (let pass = 0; pass < 100; pass++) {
      let changed = false;
      for (let i = 0; i < size; i++) {
        const ci = comm[i];
        total[ci] -= degree[i];
        const to = new Map<number, number>();
        for (const [j, w] of adj[i]) { if (j !== i) to.set(comm[j], (to.get(comm[j]) ?? 0) + w); }
        let best = ci;
        let bestGain = (to.get(ci) ?? 0) - (gamma * total[ci] * degree[i]) / m2;
        for (const c of [...to.keys()].sort((a, b) => a - b)) {
          const gain = to.get(c)! - (gamma * total[c] * degree[i]) / m2;
          if (gain > bestGain + 1e-12) { best = c; bestGain = gain; }
        }
        total[best] += degree[i];
        comm[i] = best;
        if (best !== ci) { changed = true; moved = true; }
      }
      if (!changed) break;
    }
    if (!moved) break;

    const renumber = new Map<number, number>();
    for (const c of comm) if (!renumber.has(c)) renumber.set(c, renumber.size);
    membership = membership.map(m => renumber.get(comm[m])!);
    const next: Adj = Array.from({ length: renumber.size }, () => new Map());
    const nextSelf: number[] = new Array(renumber.size).fill(0);
    for (let i = 0; i < size; i++) {
      const ci = renumber.get(comm[i])!;
      nextSelf[ci] += self[i];
      for (const [j, w] of adj[i]) {
        const cj = renumber.get(comm[j])!;
        if (ci === cj) { if (j > i) nextSelf[ci] += w; }
        else next[ci].set(cj, (next[ci].get(cj) ?? 0) + w);
      }
    }
    adj = next; self = nextSelf; size = renumber.size;
    if (size === 1) break;
  }
  const renumber = new Map<number, number>();
  return membership.map(c => { if (!renumber.has(c)) renumber.set(c, renumber.size); return renumber.get(c)!; });
}

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));

/** The deepest folder that holds both of these folders. */
function sharedFolder(a: string, b: string): string {
  while (a && b !== a && !b.startsWith(`${a}/`)) a = parentOf(a);
  return a;
}

/** The deepest folder that holds nine tenths of the files (src, BE/src), so that a config file in the root does not hide it. */
function mainFolder(files: Set<string>): string {
  const count = new Map<string, number>();
  for (const f of files) for (let d = parentOf(f); d; d = parentOf(d)) count.set(d, (count.get(d) ?? 0) + 1);
  let main = '';
  for (const [d, n] of count) if (n >= files.size * 0.9 && d.length > main.length) main = d;
  return main;
}

/**
 * Files with no dependency and no other file in the same top-level folder: with folderTree only the root would hold them,
 * which says nothing. The main folder is no top-level folder, the folders in it are, unless that would make many files
 * lonely: then the folders are all there is to go by.
 */
function lonelyFiles(graph: ClusterGraph): Set<string> {
  const files = new Set(graph.files), linked = new Set<string>();
  for (const e of graph.edges) if (e.source !== e.target && files.has(e.source) && files.has(e.target)) linked.add(e.source).add(e.target);
  const beside = (main: string) => {
    const top = (f: string) => { const on = sharedFolder(main, parentOf(f)), at = on ? on.length + 1 : 0; return f.slice(0, Math.max(at, f.indexOf('/', at))); };
    const perTop = new Map<string, number>();
    for (const f of files) perTop.set(top(f), (perTop.get(top(f)) ?? 0) + 1);
    return new Set([...files].filter(f => !linked.has(f) && perTop.get(top(f)) === 1));
  };
  const lonely = beside(mainFolder(files));
  return lonely.size <= Math.max(1, files.size * 0.1) ? lonely : beside('');
}

interface Model {
  /** Node ids: real files first, then virtual folder hubs. */
  ids: string[];
  realCount: number;
  adj: Adj;
}

function buildModel(graph: ClusterGraph, folderAffinity: number, folderTree: boolean): Model {
  const files = [...new Set(graph.files)].sort();
  const index = new Map(files.map((f, i) => [f, i]));
  const used = new Set(files.map(parentOf));
  if (folderTree) for (const d of [...used]) for (let up = d; up; up = parentOf(up)) used.add(parentOf(up));
  const folders = [...used].sort();
  const ids = [...files, ...folders.map(d => `folder:${d}`)];
  const adj: Adj = ids.map(() => new Map());
  const link = (a: number, b: number, w: number) => {
    if (a === b || w <= 0) return;
    adj[a].set(b, (adj[a].get(b) ?? 0) + w);
    adj[b].set(a, (adj[b].get(a) ?? 0) + w);
  };
  // A file that depends on, or is used by, everything (a composition root, a barrel) says little about which
  // files belong together, so each dependency is scaled down by how connected its two ends are.
  const degree = new Map<string, number>();
  for (const e of graph.edges) for (const f of [e.source, e.target]) degree.set(f, (degree.get(f) ?? 0) + 1);
  for (const e of graph.edges) {
    const a = index.get(e.source), b = index.get(e.target);
    if (a !== undefined && b !== undefined) link(a, b, (e.weight ?? 1) / Math.sqrt((degree.get(e.source) ?? 1) * (degree.get(e.target) ?? 1)));
  }
  const folderIndex = new Map(folders.map((d, i) => [d, files.length + i]));
  files.forEach((f, i) => link(i, folderIndex.get(parentOf(f))!, folderAffinity));
  if (folderTree) folders.forEach((d, i) => { if (d) link(files.length + i, folderIndex.get(parentOf(d))!, folderAffinity); });
  return { ids, realCount: files.length, adj };
}

/** Sizes count real files only. */
function groupsOf(model: Model, comm: number[]): number[][] {
  const map = new Map<number, number[]>();
  comm.forEach((c, i) => { const g = map.get(c); if (g) g.push(i); else map.set(c, [i]); });
  return [...map.values()].sort((a, b) => a[0] - b[0]);
}
const realSize = (model: Model, g: number[]) => g.filter(i => i < model.realCount).length;

function connection(model: Model, a: number[], b: number[]): number {
  const inB = new Set(b);
  let sum = 0;
  for (const i of a) for (const [j, w] of model.adj[i]) if (inB.has(j)) sum += w;
  return sum;
}

function mergeInto(groups: number[][], from: number, to: number) {
  groups[to] = [...groups[to], ...groups[from]].sort((x, y) => x - y);
  groups.splice(from, 1);
  groups.sort((a, b) => a[0] - b[0]);
}

/** Folds groups that are too small into the neighbour they are most connected to (cluster-louvain-1; foldTo does it since). */
function foldSmall(model: Model, groups: number[][], minSize: number) {
  for (;;) {
    const order = groups.map((g, k) => ({ k, size: realSize(model, g), first: g[0] })).filter(x => x.size < minSize).sort((a, b) => a.size - b.size || a.first - b.first);
    let merged = false;
    for (const { k } of order) {
      let best = -1, bestW = 0;
      groups.forEach((other, o) => {
        if (o === k) return;
        const w = connection(model, groups[k], other);
        if (w > bestW + 1e-12) { best = o; bestW = w; }
      });
      if (best >= 0) { mergeInto(groups, k, best); merged = true; break; }
    }
    if (!merged) return;
  }
}

function partition(model: Model, gamma: number, o: ClusterOptions): number[][] {
  const groups = groupsOf(model, louvain(model.ids.length, model.adj, gamma));
  if (o.splitFirst) return foldTo(model, groups, o);
  foldSmall(model, groups, o.minSize);
  return groups;
}

const LADDER_UP = [1.4, 2, 3, 5, 8];

export function clusterFiles(graph: ClusterGraph, options: Partial<ClusterOptions> = {}): ClusterResult {
  const o = { ...DEFAULT_CLUSTER_OPTIONS, ...options };
  const lonely = o.folderTree ? lonelyFiles(graph) : new Set<string>();
  const model = buildModel(lonely.size ? { ...graph, files: graph.files.filter(f => !lonely.has(f)) } : graph, o.folderAffinity, o.folderTree);
  if (model.realCount === 0) return { groups: [], leftovers: [...lonely].sort(), resolution: 1 };

  // Start at the standard resolution. Lowering it would glue whole subsystems together, so too many groups are
  // folded together afterwards instead; too few are first retried at a finer resolution.
  const effective = (gs: number[][]) => gs.filter(g => realSize(model, g) >= o.minSize).length;
  let gamma = 1;
  let groups = partition(model, gamma, o);
  if (effective(groups) < o.minComponents) {
    let best = { gamma, groups, distance: distance(effective(groups), o) };
    for (const g of LADDER_UP) {
      const trial = partition(model, g, o);
      const d = distance(effective(trial), o);
      if (d < best.distance) best = { gamma: g, groups: trial, distance: d };
      if (d === 0) break;
    }
    gamma = best.gamma; groups = best.groups;
  }

  const giant = quarter(model, o);
  if (o.splitFirst) {
    const whole = new Set<number>();
    for (;;) {
      const top = groups.map((g, k) => ({ k, size: realSize(model, g), first: g[0] })).filter(x => x.size > giant && !whole.has(x.first)).sort((a, b) => b.size - a.size || a.first - b.first)[0];
      if (!top) break;
      const parts = split(model, groups[top.k], o);
      if (parts.length < 2) { whole.add(top.first); continue; }
      groups.splice(top.k, 1, ...parts);
      groups.sort((a, b) => a[0] - b[0]);
    }
  }

  // Too many: fold the smallest group into its closest neighbour.
  if (o.splitFirst) groups = foldTo(model, groups, o, o.maxComponents);
  else while (effective(groups) > o.maxComponents) {
    const order = groups.map((g, k) => ({ k, size: realSize(model, g), first: g[0] })).sort((a, b) => a.size - b.size || a.first - b.first);
    let done = false;
    for (const { k } of order) {
      let best = -1, bestW = 0;
      groups.forEach((other, i) => { if (i !== k) { const w = connection(model, groups[k], other); if (w > bestW + 1e-12) { best = i; bestW = w; } } });
      if (best >= 0) { mergeInto(groups, k, best); done = true; break; }
    }
    if (!done) break;
  }

  // Too few, or one group holds a quarter of all files: split the largest group that can be split into useful parts.
  const unsplittable = new Set<number>();
  for (;;) {
    const count = effective(groups);
    const candidates = groups.map((g, k) => ({ k, size: realSize(model, g), first: g[0] })).filter(x => x.size >= o.minSize * 2 && !unsplittable.has(x.first)).sort((a, b) => b.size - a.size || a.first - b.first);
    const top = candidates[0];
    if (!top || count >= o.maxComponents || (count >= o.minComponents && top.size <= giant)) break;
    let parts = split(model, groups[top.k], o);
    const room = o.maxComponents - (count - 1);
    // More parts than fit: as many as the minimum asks for, instead of leaving the group whole.
    if (o.splitFirst && parts.length > room && room >= 2) parts = foldTo(model, parts, o, Math.max(2, Math.min(room, o.minComponents - (count - 1))));
    if (parts.length < 2 || parts.length > room) { unsplittable.add(top.first); continue; }
    groups.splice(top.k, 1, ...parts);
    groups.sort((a, b) => a[0] - b[0]);
  }

  const kept: string[][] = [];
  const leftovers: string[] = [...lonely];
  for (const g of groups) {
    const files = g.filter(i => i < model.realCount).map(i => model.ids[i]).sort();
    if (!files.length) continue;
    if (files.length < o.minSize) leftovers.push(...files); else kept.push(files);
  }
  kept.sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
  return { groups: kept, leftovers: leftovers.sort(), resolution: gamma };
}

/** No group should hold more files than this: a quarter of all. */
const quarter = (model: Model, o: ClusterOptions) => Math.max(o.minSize * 2, Math.ceil(model.realCount * 0.25));

/**
 * Folds the smallest group into another one until none is below the minimum size and at most `target` are left: into the one
 * it is most connected to (dependencies, and files of one folder) that stays below a quarter of the files. When there is none,
 * into its neighbour in path order, on the side that shares the deeper folder: that one is near in the folder tree, and a new
 * package elsewhere does not change it. A merge that passes a quarter is made only when the smallest group fits nowhere.
 * The links from folder to folder do not count here: the group that happens to hold a parent folder would be the neighbour
 * of every package below it and take them all.
 */
function foldTo(model: Model, groups: number[][], o: ClusterOptions, target = Infinity): number[][] {
  interface Part { ids: number[]; size: number; first: number; home: string; near: Map<Part, number> }
  const limit = quarter(model, o), isFile = (i: number) => i < model.realCount;
  const all: Part[] = groups.map(ids => ({ ids, size: realSize(model, ids), first: ids[0], home: ids.filter(isFile).map(i => parentOf(model.ids[i])).reduce((a, b) => sharedFolder(a, b), parentOf(model.ids[ids[0]])), near: new Map() }));
  const parts = all.filter(p => p.size > 0).sort((a, b) => a.first - b.first); // in path order; the others hold folders only
  let count = parts.filter(p => p.size >= o.minSize).length;
  if (count === parts.length && count <= target) return groups;
  const owner = new Map<number, Part>(parts.flatMap(p => p.ids.map(i => [i, p] as const)));
  for (const p of parts) for (const i of p.ids) for (const [j, w] of model.adj[i]) {
    const other = owner.get(j);
    if ((isFile(i) || isFile(j)) && other && other !== p) p.near.set(other, (p.near.get(other) ?? 0) + w);
  }
  const depth = (a: Part, b: Part) => { const f = sharedFolder(a.home, b.home); return f ? f.split('/').length : 0; };
  const choose = (at: number, max: number): Part | undefined => {
    const from = parts[at], fits = (p: Part) => from.size + p.size <= max;
    let best: Part | undefined, bestW = 0;
    for (const [p, w] of from.near) if (fits(p) && (w > bestW + 1e-12 || (best && w > bestW - 1e-12 && p.first < best.first))) { best = p; bestW = w; }
    if (best) return best;
    let l = at - 1, r = at + 1;
    while (l >= 0 && !fits(parts[l])) l--;
    while (r < parts.length && !fits(parts[r])) r++;
    const left = parts[l], right = parts[r];
    if (!left || !right) return left ?? right;
    return (depth(from, right) - depth(from, left) || left.size - right.size) > 0 ? right : left;
  };
  while (parts.length > 1) {
    let at = 0;
    for (let i = 1; i < parts.length; i++) if (parts[i].size < parts[at].size) at = i;
    const from = parts[at];
    if (from.size >= o.minSize && count <= target) break;
    // The smallest group has the most room: when it fits nowhere, no other one does.
    const to = choose(at, limit) ?? choose(at, Infinity)!;
    for (const [p, w] of from.near) { p.near.delete(from); if (p !== to) { p.near.set(to, (p.near.get(to) ?? 0) + w); to.near.set(p, (to.near.get(p) ?? 0) + w); } }
    count -= [from.size, to.size].filter(n => n >= o.minSize).length - (from.size + to.size >= o.minSize ? 1 : 0);
    for (const i of from.ids) to.ids.push(i);
    to.home = sharedFolder(to.home, from.home); to.size += from.size;
    parts.splice(at, 1);
    if (from.first < to.first) { to.first = from.first; parts.splice(parts.indexOf(to), 1); parts.splice(at, 0, to); }
  }
  return [...parts, ...all.filter(p => !p.size)].map(p => p.ids.sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
}

const distance = (count: number, o: ClusterOptions) => (count < o.minComponents ? o.minComponents - count : count > o.maxComponents ? count - o.maxComponents : 0);

function split(model: Model, group: number[], o: ClusterOptions): number[][] {
  const local = new Map(group.map((id, i) => [id, i]));
  const adj: Adj = group.map(() => new Map());
  for (const id of group) for (const [j, w] of model.adj[id]) { const lj = local.get(j); if (lj !== undefined) adj[local.get(id)!].set(lj, w); }
  const sub: Model = { ids: group.map(id => model.ids[id]), realCount: 0, adj };
  // Real files are not contiguous here, so size is checked against the original model.
  for (const gamma of [1.5, 2, 3, 5, 8]) {
    const comm = louvain(group.length, adj, gamma);
    const parts = groupsOf(sub, comm).map(p => p.map(i => group[i]));
    const sized = parts.filter(p => realSize(model, p) >= o.minSize);
    if (sized.length >= 2 && sized.length === parts.length) return parts;
    if (sized.length >= 2 && o.splitFirst) return foldTo(model, parts, o).filter(p => realSize(model, p) > 0);
    if (sized.length >= 2) { // fold the stragglers into the closest part
      const small = parts.filter(p => realSize(model, p) < o.minSize);
      for (const s of small) {
        let best = sized[0], bestW = -1;
        for (const p of sized) { const w = connection(model, s, p); if (w > bestW) { best = p; bestW = w; } }
        best.push(...s);
      }
      return sized.map(p => [...p].sort((a, b) => a - b));
    }
  }
  return [];
}
