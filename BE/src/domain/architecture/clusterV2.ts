// Grouping v2 (2026-12-03, docs/v2-protocol-draft.md): package-first hierarchical clustering.
//
// Why: the exploratory re-run of 03/12 (Document/Paper/v2-exploration-2026-12-03) found that
// - with alias resolution, imports through workspace package names join the packages of a monorepo, and Louvain then merges
//   components across package boundaries (docusaurus: ARI 0.53 -> -0.04);
// - without it, the sparse graph leaves every leaf folder a group of its own that the "too many" folding cannot join, so
//   the 8-15 component range was exceeded (48 groups on average over the C11 milestones).
// So v2 (1) treats workspace packages as the first level of the hierarchy and spends the component budget over them in
// proportion to their size, (2) clusters inside each package on its own dependencies plus co-change edges, with folders
// linked to their parent folders, and (3) folds the result down to the range using all evidence, falling back to folder
// proximity when two groups share none. Pure and deterministic, like cluster.ts; v1 (clusterFiles) is unchanged.

import { clusterFiles, DEFAULT_CLUSTER_OPTIONS, type ClusterOptions, type ClusterResult } from './cluster.js';

export interface WeightedEdge { source: string; target: string; weight?: number }

export interface HierarchicalGraph {
  files: string[];
  /** Import dependencies (direction ignored). */
  edges: WeightedEdge[];
  /** Co-change edges (coChange.ts); optional. */
  coChange?: WeightedEdge[];
  /** Workspace package folders as the extractor found them; inferred from paths when absent or empty. */
  packageDirs?: string[];
}

export interface HierarchicalOptions extends ClusterOptions {
  /** Multiplier for evidence that crosses a package boundary; it only decides which groups are folded together. */
  crossPackageWeight: number;
  /** Multiplier for co-change edges (a dependency counts as 1). */
  coChangeWeight: number;
  folderHierarchy: number;
}

// Fixed before any v2 tuning; to be chosen on the v2 development set (docs/v2-protocol-draft.md §5), never on test data.
export const DEFAULT_HIERARCHICAL_OPTIONS: HierarchicalOptions = {
  ...DEFAULT_CLUSTER_OPTIONS, crossPackageWeight: 0.25, coChangeWeight: 0.5, folderHierarchy: 0.25,
};

export const HIERARCHICAL_ALGORITHM_VERSION = 'cluster-hierarchical-2';

const PACKAGE_PARENTS = new Set(['packages', 'apps', 'libs', 'modules', 'plugins', 'services', 'extensions', 'workspaces']);
const folderOf = (f: string) => f.slice(0, Math.max(0, f.lastIndexOf('/')));

/** Package folders guessed from paths: a folder directly below `packages/`, `apps/`, `libs/` and the like. */
export function inferPackageDirs(files: string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const parts = folderOf(f).split('/').filter(Boolean);
    for (let i = 0; i + 1 < parts.length; i++) {
      if (PACKAGE_PARENTS.has(parts[i])) { out.add(parts.slice(0, i + 2).join('/')); break; }
    }
  }
  return [...out].sort();
}

/** The package a file belongs to: the longest package folder containing it, or "" (the repository root). */
export function packageOf(file: string, packageDirs: string[]): string {
  let best = '';
  for (const d of packageDirs) if ((file.startsWith(`${d}/`)) && d.length > best.length) best = d;
  return best;
}

const commonSegments = (a: string, b: string) => {
  const x = a.split('/'), y = b.split('/');
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n;
};
const homeFolder = (files: string[]) => files.map(folderOf).reduce((acc, f) => acc.split('/').slice(0, commonSegments(acc, f)).join('/'));

/** Folds groups together until at most `max` remain and none is smaller than `minSize`, by evidence then by folder proximity. */
function fold(groups: string[][], links: Map<string, Map<string, number>>, max: number, minSize: number): string[][] {
  let gs = groups.map(g => [...g]);
  for (;;) {
    const tooMany = gs.length > max;
    const small = gs.map((g, k) => ({ k, size: g.length })).filter(x => x.size < minSize);
    if (!tooMany && small.length === 0) return gs;
    if (gs.length < 2) return gs;
    const order = gs.map((g, k) => ({ k, size: g.length, first: g[0] })).sort((a, b) => a.size - b.size || (a.first < b.first ? -1 : 1));
    const k = (tooMany ? order[0] : order.find(o => o.size < minSize)!).k;
    const owner = new Map<string, number>();
    gs.forEach((g, i) => g.forEach(f => owner.set(f, i)));
    const weight = new Map<number, number>();
    for (const f of gs[k]) for (const [t, w] of links.get(f) ?? []) {
      const j = owner.get(t);
      if (j !== undefined && j !== k) weight.set(j, (weight.get(j) ?? 0) + w);
    }
    let best = -1, bestW = 0;
    for (const [j, w] of weight) if (w > bestW + 1e-12 || (Math.abs(w - bestW) <= 1e-12 && best >= 0 && j < best)) { best = j; bestW = w; }
    if (best < 0) {
      const home = homeFolder(gs[k]);
      let bestS = -1;
      gs.forEach((g, j) => {
        if (j === k) return;
        const s = commonSegments(home, homeFolder(g));
        if (s > bestS || (s === bestS && g.length < gs[best].length)) { best = j; bestS = s; }
      });
    }
    gs[best] = [...gs[best], ...gs[k]].sort();
    gs = gs.filter((_, i) => i !== k);
  }
}

export function clusterHierarchical(graph: HierarchicalGraph, options: Partial<HierarchicalOptions> = {}): ClusterResult & { packages: number } {
  const o = { ...DEFAULT_HIERARCHICAL_OPTIONS, ...options };
  const files = [...new Set(graph.files)].sort();
  if (files.length === 0) return { groups: [], leftovers: [], resolution: 1, packages: 0 };
  const fileSet = new Set(files);
  const dirs = (graph.packageDirs?.length ? graph.packageDirs : inferPackageDirs(files)).filter(d => files.some(f => f.startsWith(`${d}/`)));
  const unitOf = new Map(files.map(f => [f, packageOf(f, dirs)]));

  // Evidence: dependencies weigh 1, co-change coChangeWeight; across packages both are scaled by crossPackageWeight.
  const internal = new Map<string, Map<string, WeightedEdge>>();
  const links = new Map<string, Map<string, number>>();
  const add = (e: WeightedEdge, scale: number) => {
    if (!fileSet.has(e.source) || !fileSet.has(e.target) || e.source === e.target) return;
    const cross = unitOf.get(e.source) !== unitOf.get(e.target);
    const w = (e.weight ?? 1) * scale * (cross ? o.crossPackageWeight : 1);
    if (w <= 0) return;
    for (const [a, b] of [[e.source, e.target], [e.target, e.source]]) {
      const m = links.get(a) ?? new Map<string, number>();
      m.set(b, (m.get(b) ?? 0) + w);
      links.set(a, m);
    }
    if (!cross) {
      const u = unitOf.get(e.source)!;
      const m = internal.get(u) ?? new Map<string, WeightedEdge>();
      const key = e.source < e.target ? `${e.source}\u0000${e.target}` : `${e.target}\u0000${e.source}`;
      const prev = m.get(key);
      m.set(key, { source: e.source, target: e.target, weight: (prev?.weight ?? 0) + w });
      internal.set(u, m);
    }
  };
  for (const e of graph.edges) add(e, 1);
  for (const e of graph.coChange ?? []) add(e, o.coChangeWeight);

  const units = new Map<string, string[]>();
  for (const f of files) { const u = unitOf.get(f)!; units.set(u, [...(units.get(u) ?? []), f]); }
  const target = Math.round((o.minComponents + o.maxComponents) / 2);
  const groups: string[][] = [];
  const leftovers: string[] = [];
  for (const [u, members] of [...units].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const budget = units.size === 1 ? target : Math.max(1, Math.round((target * members.length) / files.length));
    const edges = [...(internal.get(u)?.values() ?? [])];
    if (budget === 1 || members.length < 2 * o.minSize) { groups.push(members); continue; }
    const min = units.size === 1 ? o.minComponents : Math.max(2, Math.floor(budget * 0.75));
    const max = units.size === 1 ? o.maxComponents : Math.max(min, Math.ceil(budget * 1.25));
    const r = clusterFiles({ files: members, edges }, { minComponents: min, maxComponents: max, minSize: o.minSize, folderAffinity: o.folderAffinity, folderHierarchy: o.folderHierarchy });
    groups.push(...r.groups);
    // Files with no evidence at all inside their package stay together with the package rather than being guessed apart.
    if (r.leftovers.length) { if (r.groups.length) leftovers.push(...r.leftovers); else groups.push(r.leftovers); }
  }
  // Leftovers that have evidence across packages are placed by fold; the rest are reported as v1 does.
  const placed = leftovers.filter(f => links.has(f));
  const unplaced = leftovers.filter(f => !links.has(f));
  const folded = fold([...groups, ...placed.map(f => [f])], links, o.maxComponents, o.minSize);
  const kept = folded.map(g => [...g].sort()).sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
  return { groups: kept, leftovers: unplaced.sort(), resolution: 1, packages: units.size };
}
