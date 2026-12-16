// Where the code changed most, per component and per file: one rule for "Where to start" (domain/onboarding/guide.ts)
// and the architecture page, so both call the same component hot. Shared model file: BE/src/domain/architecture and
// FE/src/features/architecture hold the same copy (a test compares them).

export type HotspotLevel = 'hot' | 'active' | 'stable';
export const HOTSPOT_WINDOW_DAYS = 90;
/** A component needs at least this many commits in the window to be called hot, however few components there are. */
export const HOT_MIN_COMMITS = 3;
/** A component touched by at most this many commits in the window is stable. */
export const STABLE_MAX_COMMITS = 1;

export interface HotspotComponentInput { id: string; name: string; files: readonly string[] }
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
export interface HotspotCounts {
  /** Commits that touched at least one file of the components. */
  commits: number;
  /** Most commits first. */
  components: ComponentHotspot[];
  /** The most changed files of all components, most first. */
  files: FileHotspot[];
}

/**
 * Counts, from the files each commit of the window changed, how many commits touched each component and each file.
 * Only files of the components count (a deleted file is not something to read); a file listed under two components
 * counts for the first. Levels: stable with at most STABLE_MAX_COMMITS commits; hot when in the top quarter of the
 * components by commits and with at least HOT_MIN_COMMITS; active otherwise.
 */
export function countHotspots(
  components: readonly HotspotComponentInput[],
  changes: readonly (readonly string[])[],
  options: { topFiles?: number; topFilesPerComponent?: number } = {},
): HotspotCounts {
  const owner = new Map<string, string>();
  for (const c of components) for (const f of c.files) if (!owner.has(f)) owner.set(f, c.id);
  const fileCommits = new Map<string, number>();
  const componentCommits = new Map<string, number>();
  let commits = 0;
  for (const change of changes) {
    const files = [...new Set(change)].filter(f => owner.has(f));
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
    commits,
    components: rows.map(r => ({ ...r, level: levelOf(r.commits) }))
      .sort((a, b) => b.commits - a.commits || b.changedFiles - a.changedFiles || a.name.localeCompare(b.name)),
    files: [...fileCommits].map(([file, n]) => ({ file, componentId: owner.get(file) ?? null, commits: n })).sort(byCommits)
      .slice(0, Math.max(0, options.topFiles ?? 20)),
  };
}
