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
  /** As in ComponentChange. replaced (restructured, the same folder on both sides): at least half of its files are others now. */
  reason?: ComponentChange['reason'] | 'replaced';
  /**
   * The folder told as new, gone or moved away holds files in the other snapshot too, in deeper folders or, when moved away,
   * in itself. A package is only the files directly in a folder when the folders below it are packages of their own.
   */
  folderStays?: true;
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

/**
 * The folders of both snapshots as components. The whole path is the name, so a package that moved elsewhere is a change.
 * Both are cut with one tree, made from the files of both: with a tree each, one new file high up adds a level, and every
 * package below it is cut elsewhere though none of its files moved.
 */
function packagesOf(before: string[], after: string[], depth: number): [MatchComponent[], MatchComponent[]] {
  const all = groupByDirectory([...before, ...after], depth);
  const side = (files: string[]) => {
    const has = new Set(files);
    return all.map(c => ({ id: c.id, name: c.id, memberIds: c.memberIds.filter(f => has.has(f)) })).filter(c => c.memberIds.length);
  };
  return [side(before), side(after)];
}

/** Every folder that holds a file, at any depth. */
function foldersOf(files: string[]): Set<string> {
  const out = new Set(files.length ? ['(root)'] : []);
  for (const f of files) for (let i = f.indexOf('/'); i >= 0; i = f.indexOf('/', i + 1)) out.add(f.slice(0, i));
  return out;
}

export function matchPackages(before: string[], after: string[], moves: FileMove[] | null = null, depth = PACKAGE_DEPTH) {
  const [a, b] = packagesOf(before, after, depth);
  const matching = matchComponents(a, b, { evidence: EVIDENCE_RULE, moves });
  const target = new Map(matching.moves.map(m => [m.from, m.to]));
  const earlier = new Map(a.map(c => [c.id, c.memberIds])), later = new Map(b.map(c => [c.id, c.memberIds]));
  const had = new Set(before), source = new Map(matching.moves.map(m => [m.to, m.from])), has = new Set(after);
  // A package of both snapshots that no majority of files links is no new folder and no folder that is gone: its files were replaced.
  const replaced = new Set<string>();
  const told = matching.changes.filter(c => c.kind !== 'kept').flatMap((c): (Omit<ComponentChange, 'reason'> & Pick<PackageChange, 'reason'>)[] => {
    const id = c.before[0] ?? c.after[0];
    if ((c.kind !== 'added' && c.kind !== 'removed') || !earlier.has(id) || !later.has(id)) return [c];
    if (replaced.has(id)) return [];
    replaced.add(id);
    return [{ kind: 'restructured', before: [id], after: [id], reason: 'replaced' }];
  });
  const changes = told.map(c => {
    const from = c.before.flatMap(id => earlier.get(id) ?? []), to = c.after.flatMap(id => later.get(id) ?? []);
    const outOf = new Set(from), into = new Set(to);
    // Between the two sides; where only one is told, or both are the same folder, every file that left it or came to it.
    const left = from.filter(f => target.has(f) && (!to.length || c.reason === 'replaced' || into.has(target.get(f)!))).length;
    const came = !from.length || c.reason === 'replaced' ? to.filter(f => source.has(f) && !outOf.has(source.get(f)!)).length : 0;
    return {
      change: c, from, to, moved: left + came,
      added: to.filter(f => !had.has(f) && !source.has(f)).length,
      removed: from.filter(f => !has.has(f) && !target.has(f)).length,
    };
  });
  return { before: a, after: b, matching, changes };
}

export function packageChanges(before: string[], after: string[], moves: FileMove[] | null = null, depth = PACKAGE_DEPTH): PackageChanges {
  const { before: a, after: b, matching, changes } = matchPackages(before, after, moves, depth);
  const sizes = (cs: MatchComponent[]) => new Map(cs.map(c => [c.id, c.memberIds.length]));
  const sizeA = sizes(a), sizeB = sizes(b), foldersA = foldersOf(before), foldersB = foldersOf(after);
  const stays = ({ kind, before: [from], after: [to] }: (typeof changes)[number]['change']) =>
    kind === 'added' ? foldersA.has(to) : (kind === 'removed' || kind === 'renamed') && foldersB.has(from);
  return {
    depth, packages: { before: a.length, after: b.length }, files: matching.files,
    changes: changes.map(({ change, moved, added, removed }) => ({
      kind: change.kind as PackageChange['kind'],
      before: change.before.map(folder => ({ folder, files: sizeA.get(folder)! })), after: change.after.map(folder => ({ folder, files: sizeB.get(folder)! })),
      ...(change.reason ? { reason: change.reason } : {}), ...(stays(change) ? { folderStays: true as const } : {}), moved, added, removed,
    })).sort((x, y) => y.moved + y.added + y.removed - (x.moved + x.added + x.removed)),
  };
}
