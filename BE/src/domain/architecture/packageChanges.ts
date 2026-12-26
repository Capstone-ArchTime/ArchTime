// What changed between two snapshots at the level of folders, next to the components of the map.
//
// A map of 8 to 15 components is made to be read: most of what a release changes (a package added, moved, merged into
// another) is smaller than one component and does not show in it. The folders developers made, down to a fixed depth, are
// small enough to show it, need no grouping, and are the same for everyone. In the evaluation of 26/12/2026 this level
// found more of the changes maintainers had written down than the map did (research/improvement-2026-12).
// Pure and deterministic.

import { groupByDirectory } from './baseline.js';
import { EVIDENCE_RULE, matchComponents } from './matching.js';
import type { ChangeKind, ComponentChange, ComponentMatching, FileMove, MatchComponent } from './matching.js';

/** Folder levels that make a package (baseline.ts: folders that hold nothing but one sub-folder do not count as a level). */
export const PACKAGE_DEPTH = 3;

export interface PackageSide { folder: string; files: number }
export interface PackageChange {
  kind: Exclude<ChangeKind, 'kept'>;
  before: PackageSide[];
  after: PackageSide[];
  reason?: ComponentChange['reason'];
  /** The files behind it: moved between two of its packages, new in a later one, gone from an earlier one. */
  moved: number;
  added: number;
  removed: number;
}
export interface PackageChanges {
  depth: number;
  packages: { before: number; after: number };
  files: ComponentMatching['files'];
  /** Largest first, by the number of files behind it. */
  changes: PackageChange[];
}

/** The folders of both snapshots as components. The whole path is the name, so a package that moved elsewhere is a change. */
const packagesOf = (files: string[], depth: number): MatchComponent[] => groupByDirectory(files, depth).map(c => ({ ...c, name: c.id }));

export function matchPackages(before: string[], after: string[], moves: FileMove[] | null = null, depth = PACKAGE_DEPTH) {
  const a = packagesOf(before, depth), b = packagesOf(after, depth);
  const matching = matchComponents(a, b, { evidence: EVIDENCE_RULE, moves });
  const target = new Map(matching.moves.map(m => [m.from, m.to]));
  const earlier = new Map(a.map(c => [c.id, c.memberIds])), later = new Map(b.map(c => [c.id, c.memberIds]));
  const had = new Set(before), arrived = new Set(target.values()), has = new Set(after);
  const changes = matching.changes.filter(c => c.kind !== 'kept').map(c => {
    const from = c.before.flatMap(id => earlier.get(id) ?? []), to = c.after.flatMap(id => later.get(id) ?? []);
    const into = new Set(to);
    return {
      change: c, from, to,
      moved: from.filter(f => target.has(f) && (!to.length || into.has(target.get(f)!))).length || (from.length ? 0 : to.filter(f => arrived.has(f)).length),
      added: to.filter(f => !had.has(f) && !arrived.has(f)).length,
      removed: from.filter(f => !has.has(f) && !target.has(f)).length,
    };
    // A folder can get another name here without any file moving, when a sibling appears and its chain of folders is cut elsewhere.
  }).filter(c => c.change.kind !== 'renamed' || c.moved > 0);
  return { before: a, after: b, matching, changes };
}

export function packageChanges(before: string[], after: string[], moves: FileMove[] | null = null, depth = PACKAGE_DEPTH): PackageChanges {
  const { before: a, after: b, matching, changes } = matchPackages(before, after, moves, depth);
  const sizes = (cs: MatchComponent[]) => new Map(cs.map(c => [c.id, c.memberIds.length]));
  const sizeA = sizes(a), sizeB = sizes(b);
  return {
    depth, packages: { before: a.length, after: b.length }, files: matching.files,
    changes: changes.map(({ change, moved, added, removed }) => ({
      kind: change.kind as PackageChange['kind'],
      before: change.before.map(folder => ({ folder, files: sizeA.get(folder)! })), after: change.after.map(folder => ({ folder, files: sizeB.get(folder)! })),
      ...(change.reason ? { reason: change.reason } : {}), moved, added, removed,
    })).sort((x, y) => y.moved + y.added + y.removed - (x.moved + x.added + x.removed)),
  };
}
