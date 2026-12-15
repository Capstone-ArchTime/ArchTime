// Facts a newcomer's guide is built from, computed without an AI and without the database: where the code changes most
// (hotspots) and in which order to read the components (what is used before what uses it). Pure, so it is unit-testable.
// It only reads the output of the frozen research method (the mapping and the snapshot graph); it never changes it.

export interface GuideComponent { id: string; name: string; files: string[] }
export interface FileEdge { source: string; target: string }
/** One commit: when it was made and which files it touched (paths as in the snapshot). */
export interface FileChange { hash?: string; date: Date | string; files: string[] }

export interface ComponentDependency { from: string; to: string; imports: number }

/** Imports between components, counted from the file imports; imports inside a component and to unknown files are left out. */
export function componentDependencies(components: readonly GuideComponent[], edges: readonly FileEdge[]): ComponentDependency[] {
  const owner = ownerOf(components);
  const counts = new Map<string, number>();
  for (const e of edges) {
    const a = owner.get(e.source), b = owner.get(e.target);
    if (!a || !b || a === b) continue;
    const key = `${a}\u0000${b}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, imports]) => { const [from, to] = key.split('\u0000'); return { from, to, imports }; })
    .sort((x, y) => y.imports - x.imports || x.from.localeCompare(y.from) || x.to.localeCompare(y.to));
}

// ---------- folder groups (no mapping yet) ----------

/** A folder is split into its subfolders when it holds more than this share of the repository's files... */
export const FOLDER_GROUP_MAX_SHARE = 0.25;
/** ...and more than this many files (a small repository is not cut into single files). */
export const FOLDER_GROUP_MIN_LIMIT = 12;
/** A subfolder with fewer files than this is kept with the files of its parent rather than shown as a group of its own. */
export const FOLDER_GROUP_MIN_FILES = 3;
const FOLDER_GROUP_MAX_DEPTH = 8;

/**
 * J5: the groups "where to start" reads when the snapshot has no architecture mapping. A fixed folder depth gave a few
 * coarse groups (all of BE/src as one) beside groups of a single root file. Here the files at the root form one group,
 * a folder that is too large is split into its subfolders (going straight down a folder that has only one subfolder),
 * and subfolders too small to stand alone stay with their parent. Each group is a folder: a FACT about the repository,
 * not an inferred component. The frozen Folder view of the architecture (identify.ts) is not used nor changed.
 */
export function folderGroups(files: readonly string[]): GuideComponent[] {
  const all = [...new Set(files.map(f => f.replace(/\\/g, '/').replace(/^\.\//, '')))].filter(Boolean).sort();
  const limit = Math.max(FOLDER_GROUP_MIN_LIMIT, Math.ceil(all.length * FOLDER_GROUP_MAX_SHARE));
  const atRoot = all.filter(f => !f.includes('/'));
  const inFolders = all.filter(f => f.includes('/'));
  // One group holding every file in a folder tells a newcomer nothing, however small the repository.
  const tooLarge = (count: number) => count > limit || (count > FOLDER_GROUP_MIN_LIMIT && count > all.length / 2)
    || (count > 1 && count === inFolders.length);
  const groups: GuideComponent[] = [];
  // A group is named after the deepest folder all its files share (docs/samples, not docs, when docs holds nothing else).
  const add = (folder: string, members: string[]) => {
    let name = folder;
    for (;;) {
      const next = members[0].slice(name.length + 1).split('/')[0];
      const deeper = `${name}/${next}`;
      if (!next || !members.every(f => f.startsWith(`${deeper}/`))) break;
      name = deeper;
    }
    groups.push({ id: `folder:${name}`, name, files: [...members].sort() });
  };

  if (atRoot.length) groups.push({ id: 'folder:(root)', name: '(root)', files: atRoot });

  const split = (prefix: string, members: string[], depth: number): void => {
    if (prefix && (!tooLarge(members.length) || depth >= FOLDER_GROUP_MAX_DEPTH)) { add(prefix, members); return; }
    const start = prefix ? prefix.length + 1 : 0;
    const direct: string[] = [];
    const children = new Map<string, string[]>();
    for (const f of members) {
      const slash = f.indexOf('/', start);
      if (slash < 0) { direct.push(f); continue; }
      const child = f.slice(0, slash);
      children.set(child, [...(children.get(child) ?? []), f]);
    }
    if (!direct.length && children.size === 1) {
      const [[child, inside]] = [...children];
      split(child, inside, depth + 1);
      return;
    }
    // Tiny subfolders join their parent's own files, unless every subfolder is tiny (then each is still worth a line).
    const big = [...children].filter(([, inside]) => inside.length >= FOLDER_GROUP_MIN_FILES);
    const pooled = [...direct];
    for (const [child, inside] of children) {
      if (prefix && big.length && inside.length < FOLDER_GROUP_MIN_FILES) pooled.push(...inside);
      else split(child, inside, depth + 1);
    }
    if (pooled.length) add(prefix, pooled);
  };
  split('', inFolders, 0);

  return groups.sort((a, b) => (a.name === '(root)' ? -1 : b.name === '(root)' ? 1 : a.name.localeCompare(b.name)));
}

// ---------- hotspots ----------

export type HotspotLevel = 'hot' | 'active' | 'stable';
export const HOTSPOT_WINDOW_DAYS = 90;
/** A component needs at least this many commits in the window to be called hot, however few components there are. */
export const HOT_MIN_COMMITS = 3;
/** A component touched by at most this many commits in the window is stable. */
export const STABLE_MAX_COMMITS = 1;

export interface FileHotspot { file: string; componentId: string | null; commits: number }
export interface ComponentHotspot {
  componentId: string;
  name: string;
  files: number;
  /** Commits in the window that touched at least one of its files. */
  commits: number;
  /** Its files touched at least once in the window. */
  changedFiles: number;
  level: HotspotLevel;
  /** Its most changed files, most first. */
  topFiles: FileHotspot[];
}
export interface HotspotReport {
  /** The window ends at the latest commit, not today, so an old repository still shows where it changed last. */
  window: { from: string; to: string; days: number };
  commits: number;
  components: ComponentHotspot[];
  files: FileHotspot[];
}

/**
 * Where the code changed in the last `days` days before `until`, per component and per file. Only files of the current
 * components count (a deleted file is not something to read). Levels: stable with at most STABLE_MAX_COMMITS commits;
 * hot when in the top quarter of the components by commits and with at least HOT_MIN_COMMITS; active otherwise.
 */
export function hotspots(
  components: readonly GuideComponent[],
  changes: readonly FileChange[],
  options: { until: Date | string; days?: number; topFiles?: number; topFilesPerComponent?: number },
): HotspotReport {
  const days = Math.max(1, Math.floor(options.days ?? HOTSPOT_WINDOW_DAYS));
  const to = new Date(options.until);
  const from = new Date(to.getTime() - days * 86_400_000);
  const owner = ownerOf(components);
  const fileCommits = new Map<string, number>();
  const componentCommits = new Map<string, number>();
  let commits = 0;
  for (const change of changes) {
    const at = new Date(change.date).getTime();
    if (!(at > from.getTime() && at <= to.getTime())) continue;
    const files = [...new Set(change.files)].filter(f => owner.has(f));
    if (!files.length) continue;
    commits++;
    const touched = new Set<string>();
    for (const f of files) {
      fileCommits.set(f, (fileCommits.get(f) ?? 0) + 1);
      touched.add(owner.get(f)!);
    }
    for (const c of touched) componentCommits.set(c, (componentCommits.get(c) ?? 0) + 1);
  }

  const byCommits = (a: FileHotspot, b: FileHotspot) => b.commits - a.commits || a.file.localeCompare(b.file);
  const perComponent = Math.max(0, options.topFilesPerComponent ?? 5);
  const rows = components.map(c => {
    const changed = c.files.filter(f => fileCommits.has(f)).map(f => ({ file: f, componentId: c.id, commits: fileCommits.get(f)! }));
    return { componentId: c.id, name: c.name, files: c.files.length, commits: componentCommits.get(c.id) ?? 0, changedFiles: changed.length, topFiles: changed.sort(byCommits).slice(0, perComponent) };
  });
  const ranked = [...rows].sort((a, b) => b.commits - a.commits);
  const quarter = Math.max(1, Math.ceil(rows.length / 4));
  const hotBar = Math.max(HOT_MIN_COMMITS, ranked[quarter - 1]?.commits ?? Infinity);
  const levelOf = (n: number): HotspotLevel => (n <= STABLE_MAX_COMMITS ? 'stable' : n >= hotBar ? 'hot' : 'active');

  return {
    window: { from: from.toISOString(), to: to.toISOString(), days },
    commits,
    components: rows.map(r => ({ ...r, level: levelOf(r.commits) }))
      .sort((a, b) => b.commits - a.commits || b.changedFiles - a.changedFiles || a.name.localeCompare(b.name)),
    files: [...fileCommits].map(([file, n]) => ({ file, componentId: owner.get(file) ?? null, commits: n })).sort(byCommits)
      .slice(0, Math.max(0, options.topFiles ?? 20)),
  };
}

// ---------- reading order ----------

export interface ReadingStep {
  /** 1-based position in the order. */
  order: number;
  /** One component, or several that import each other in a cycle and are read together. */
  componentIds: string[];
  names: string[];
  /** Components read earlier that this step imports (what it builds on). */
  buildsOn: string[];
  /** Imports into this step from the other components: the more, the more central. */
  usedBy: number;
  reason: 'foundation' | 'builds-on' | 'cycle';
}

/**
 * The order to read the components in: a component after everything it imports, so each step only builds on what was read.
 * Components that import each other (a cycle) are one step. Among the components ready at the same time, the one most
 * used by the others comes first, then by name, so the order is stable.
 */
export function readingOrder(components: readonly GuideComponent[], dependencies: readonly ComponentDependency[]): ReadingStep[] {
  const ids = components.map(c => c.id);
  const known = new Set(ids);
  const deps = dependencies.filter(d => known.has(d.from) && known.has(d.to) && d.from !== d.to);
  const out = new Map<string, string[]>(ids.map(id => [id, []]));
  for (const d of deps) out.get(d.from)!.push(d.to);
  const groups = stronglyConnected(ids, out);
  const groupOf = new Map<string, number>();
  groups.forEach((g, i) => g.forEach(id => groupOf.set(id, i)));

  const name = new Map(components.map(c => [c.id, c.name]));
  const usedBy = groups.map(() => 0);
  const needs = groups.map(() => new Set<number>());
  const neededBy = groups.map(() => new Set<number>());
  for (const d of deps) {
    const a = groupOf.get(d.from)!, b = groupOf.get(d.to)!;
    if (a === b) continue;
    usedBy[b] += d.imports;
    needs[a].add(b);
    neededBy[b].add(a);
  }
  const label = (g: number) => groups[g].map(id => name.get(id) ?? id).sort((x, y) => x.localeCompare(y)).join(', ');
  const before = (x: number, y: number) => usedBy[y] - usedBy[x] || label(x).localeCompare(label(y));

  const waiting = needs.map(s => s.size);
  let ready = groups.map((_, i) => i).filter(i => waiting[i] === 0);
  const steps: ReadingStep[] = [];
  while (ready.length) {
    ready.sort(before);
    const g = ready.shift()!;
    const members = [...groups[g]].sort((x, y) => (name.get(x) ?? x).localeCompare(name.get(y) ?? y));
    steps.push({
      order: steps.length + 1,
      componentIds: members,
      names: members.map(id => name.get(id) ?? id),
      buildsOn: [...needs[g]].flatMap(n => groups[n]).sort((x, y) => (name.get(x) ?? x).localeCompare(name.get(y) ?? y)),
      usedBy: usedBy[g],
      reason: members.length > 1 ? 'cycle' : needs[g].size ? 'builds-on' : 'foundation',
    });
    for (const n of neededBy[g]) if (--waiting[n] === 0) ready.push(n);
  }
  return steps;
}

// ---------- helpers ----------

function ownerOf(components: readonly GuideComponent[]): Map<string, string> {
  const owner = new Map<string, string>();
  for (const c of components) for (const f of c.files) if (!owner.has(f)) owner.set(f, c.id);
  return owner;
}

/** Tarjan's strongly connected components, iterative so a long chain cannot overflow the stack. */
function stronglyConnected(ids: readonly string[], out: ReadonlyMap<string, readonly string[]>): string[][] {
  const index = new Map<string, number>(), low = new Map<string, number>(), onStack = new Set<string>();
  const stack: string[] = [], groups: string[][] = [];
  let next = 0;
  for (const root of ids) {
    if (index.has(root)) continue;
    const work: { id: string; edge: number }[] = [{ id: root, edge: 0 }];
    index.set(root, next); low.set(root, next); next++; stack.push(root); onStack.add(root);
    while (work.length) {
      const top = work[work.length - 1];
      const targets = out.get(top.id) ?? [];
      if (top.edge < targets.length) {
        const t = targets[top.edge++];
        if (!index.has(t)) {
          index.set(t, next); low.set(t, next); next++; stack.push(t); onStack.add(t);
          work.push({ id: t, edge: 0 });
        } else if (onStack.has(t)) low.set(top.id, Math.min(low.get(top.id)!, index.get(t)!));
        continue;
      }
      work.pop();
      if (work.length) { const parent = work[work.length - 1].id; low.set(parent, Math.min(low.get(parent)!, low.get(top.id)!)); }
      if (low.get(top.id) === index.get(top.id)) {
        const group: string[] = [];
        let member: string;
        do { member = stack.pop()!; onStack.delete(member); group.push(member); } while (member !== top.id);
        groups.push(group);
      }
    }
  }
  return groups;
}
