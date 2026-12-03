// Co-change edges (grouping v2, 2026-12-03): files that are changed in the same commits tend to belong to the same
// component even when no import connects them (a route and its template, a reducer and its selectors). This is the part
// of the evidence only a history-based tool has; the directory baseline cannot use it. Pure and deterministic.

export interface CoChangeOptions {
  /** Commits that touch more files than this are skipped: mass renames, formatting and dependency bumps say nothing. */
  maxCommitFiles: number;
  /** A pair needs at least this many shared commits. */
  minSupport: number;
  /** A pair needs at least this Jaccard similarity of the commits that touched each file. */
  minWeight: number;
}

export const DEFAULT_CO_CHANGE_OPTIONS: CoChangeOptions = { maxCommitFiles: 30, minSupport: 2, minWeight: 0.2 };

export interface CoChangeEdge { source: string; target: string; weight: number; support: number }

/**
 * Edges between files of `files` that changed together. `commits` holds the changed paths of each commit, as git reports
 * them; paths not in `files` are ignored (deleted files, files outside the analyzed set), and so is each commit's size
 * beyond them. weight = shared commits / commits that touched either file.
 */
export function coChangeEdges(commits: string[][], files: ReadonlySet<string>, options: Partial<CoChangeOptions> = {}): CoChangeEdge[] {
  const o = { ...DEFAULT_CO_CHANGE_OPTIONS, ...options };
  const touched = new Map<string, number>();
  const shared = new Map<string, number>();
  for (const commit of commits) {
    const inSet = [...new Set(commit)].filter(f => files.has(f)).sort();
    if (inSet.length === 0 || inSet.length > o.maxCommitFiles) continue;
    for (const f of inSet) touched.set(f, (touched.get(f) ?? 0) + 1);
    for (let i = 0; i < inSet.length; i++) {
      for (let j = i + 1; j < inSet.length; j++) {
        const key = `${inSet[i]}\u0000${inSet[j]}`;
        shared.set(key, (shared.get(key) ?? 0) + 1);
      }
    }
  }
  const out: CoChangeEdge[] = [];
  for (const [key, support] of shared) {
    if (support < o.minSupport) continue;
    const [source, target] = key.split("\u0000");
    const weight = support / ((touched.get(source) ?? 0) + (touched.get(target) ?? 0) - support);
    if (weight >= o.minWeight) out.push({ source, target, weight: Math.round(weight * 10_000) / 10_000, support });
  }
  return out.sort((a, b) => a.source.localeCompare(b.source) || a.target.localeCompare(b.target));
}

/** Parses `git log --name-only --no-renames --format=%x00` output into the changed paths of each commit. */
export function parseNameOnlyLog(output: string): string[][] {
  return output.split("\u0000").map(block => block.split("\n").map(l => l.trim()).filter(Boolean)).filter(c => c.length > 0);
}
