// What a commit's dependency diff is measured against.
// Commits are mined in date order across every branch, so "the previous snapshot in time" is often a commit on another
// branch: two commits a minute apart on different branches then show hundreds of dependencies added and, at the next
// commit, the same hundreds removed. The baseline is instead the nearest mined commit on the commit's first-parent line:
// its parent on the same branch, or for a merge, the branch it was merged into. Commits that were not mined (a mined
// date range, unreadable commits) are walked past, so a diff always spans exactly the commits between the two snapshots.

/** Full hash -> parents, first parent first, as `git log --format=%P` lists them. */
export type ParentIndex = ReadonlyMap<string, readonly string[]>;

/** Stops a corrupt or cyclic index from walking forever; far deeper than any first-parent chain mined in one project. */
const MAX_STEPS = 1_000_000;

/** The nearest mined commit on `hash`'s first-parent line, excluding `hash` itself; null when there is none. */
export function firstParentBase(hash: string, parents: ParentIndex, isMined: (hash: string) => boolean): string | null {
  let current = parents.get(hash)?.[0];
  for (let steps = 0; current && steps < MAX_STEPS; steps++) {
    if (isMined(current)) return current;
    current = parents.get(current)?.[0];
  }
  return null;
}

/**
 * How a snapshot's dependency counts relate to a baseline:
 * - compared: measured against `baseHash`; zero counts then mean nothing changed;
 * - none: no mined commit on its first-parent line (the first one mined), so nothing was measured;
 * - incompatible: there is one (`incompatibleBase`), but another extractor version read it, so nothing was measured.
 */
export type BaselineStatus = 'compared' | 'none' | 'incompatible';

interface ExtractedGraph {
  /** Extractor version that read the commit (config/method.ts); absent on snapshots mined before it was kept: v1. */
  extractor?: string | null;
  nodes: readonly { id: string }[];
}

/** The versions that read re-exports, require and import(). */
const READS_STATIC = ['static-links', 'no-static-package-links', 'no-static-links'];
/** The versions that link package and alias imports of JavaScript/TypeScript, and those that read Java and Kotlin by type. */
const READS_PACKAGES = ['package-links', 'no-package-links', ...READS_STATIC], BY_TYPE = ['java-types', ...READS_PACKAGES];

const isJavaScript = (n: { id: string }) => /\.([jt]sx?|[cm][jt]s)$/.test(n.id);

/**
 * Whether two graphs can be diffed. The extractor versions read everything alike except Go, Java, Kotlin and
 * JavaScript/TypeScript files:
 * - Go: v1 resolves almost no import, the later ones do, so v1 and a later one compare only when neither has a Go file.
 *   Diffing them would report every Go import as added;
 * - Java: "java-types" and the versions after it link an import to one file, those before to whole packages, so they do
 *   not compare when both graphs have Java files. When only one has, no Java file was read in two ways;
 * - Kotlin: only those read it. Beside another version, whether the other commit had Kotlin files is not known;
 * - JavaScript/TypeScript: "package-links" has imports linked through an alias or a workspace package, which the versions
 *   before left out, so it does not compare with them when they had such files. "no-package-links" looked and found none.
 *   "static-links" is the same for re-exports, `require` and `import()`, and "no-static-..." looked and found none.
 */
export function sameExtraction(before: ExtractedGraph, after: ExtractedGraph): boolean {
  const a = before.extractor || 'v1', b = after.extractor || 'v1';
  if (a === b) return true;
  const has = (graph: ExtractedGraph, ext: string) => graph.nodes.some(n => n.id.endsWith(ext));
  if ((a === 'v1') !== (b === 'v1') && (has(before, '.go') || has(after, '.go'))) return false;
  const leftOut = (version: string, graph: ExtractedGraph) => !READS_PACKAGES.includes(version) && graph.nodes.some(isJavaScript);
  const linksPackages = (version: string) => version === 'package-links' || version === 'no-static-package-links';
  if ((linksPackages(a) && leftOut(b, after)) || (linksPackages(b) && leftOut(a, before))) return false;
  const missedStatic = (version: string, graph: ExtractedGraph) => !READS_STATIC.includes(version) && graph.nodes.some(isJavaScript);
  if ((a === 'static-links' && missedStatic(b, after)) || (b === 'static-links' && missedStatic(a, before))) return false;
  return !(BY_TYPE.includes(a) !== BY_TYPE.includes(b) && ((has(before, '.java') && has(after, '.java')) || has(before, '.kt') || has(after, '.kt')));
}

/** A snapshot's baseline status; snapshots mined before it was kept say it through their baseHash. */
export function baselineStatusOf(row: { baselineStatus?: string | null; baseHash?: string | null }): BaselineStatus {
  if (row.baselineStatus === 'compared' || row.baselineStatus === 'none' || row.baselineStatus === 'incompatible') return row.baselineStatus;
  return row.baseHash ? 'compared' : 'none';
}

/**
 * What an evidence record's change covers, measured from its baseline to its commit (domain/mining/baseline.ts):
 * - commit: the baseline is the commit's parent, so the change is this commit's own;
 * - merge: a merge measured against its first parent, so the change is what the merge brought into the line;
 * - range: commits in between were not mined, so the change is cumulative over `commits` commits and is not this
 *   commit's alone.
 */
export type EvidenceScope = 'commit' | 'merge' | 'range';

/** How many first-parent steps lead from `hash` back to `base` (1 for its parent); null when `base` is not on that line. */
export function firstParentDistance(hash: string, base: string, parents: ParentIndex): number | null {
  let current = parents.get(hash)?.[0];
  for (let steps = 1; current && steps < MAX_STEPS; steps++) {
    if (current === base) return steps;
    current = parents.get(current)?.[0];
  }
  return null;
}

/** The scope of the change from `base` to `hash`, and how many commits of the first-parent line it spans. */
export function evidenceScope(hash: string, base: string, parents: ParentIndex): { scope: EvidenceScope; commits: number | null } {
  const commits = firstParentDistance(hash, base, parents);
  if (commits === 1) return { scope: (parents.get(hash)?.length ?? 0) > 1 ? 'merge' : 'commit', commits };
  return { scope: 'range', commits };
}
