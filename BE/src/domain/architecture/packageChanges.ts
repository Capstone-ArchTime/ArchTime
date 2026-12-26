// What changed between two snapshots at the level of folders, next to the components of the map.
//
// A map of 8 to 15 components is made to be read: most of what a release changes (a package added, moved, merged into
// another) is smaller than one component and does not show in it. The folders developers made, down to a fixed depth, are
// small enough to show it, need no grouping, and are the same for everyone. In the evaluation of 26/12/2026 (Storybook, seen
// data) this level found 5 of 11 changes that maintainers had written down, the map 1, and folders of the same depth without the
// rules below 6 (research/improvement-2026-12): the rules are there to say rightly what happened, not to find more.
// Pure and deterministic.

import { groupByDirectory } from './baseline.js';
import { DEFAULT_MATCH_OPTIONS, EVIDENCE_RULE, matchComponents } from './matching.js';
import type { ChangeKind, ComponentChange, ComponentLink, ComponentMatching, FileMove, MatchComponent } from './matching.js';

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
   * The folder told as new or gone holds files in the other snapshot too, in deeper folders: a package is only the files
   * directly in a folder when the folders below it are packages of their own. Renamed, merged or split: an earlier folder that
   * is not among the later ones still holds files, some of its files went elsewhere, or (merged) most of them were deleted.
   */
  folderStays?: true;
  /** Renamed, merged or split: of the earlier packages that are not among the later ones, more files were deleted than went there. */
  mostDeleted?: true;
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

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const within = (folder: string, path: string) => path === folder || path.startsWith(`${folder}/`);
/** The deepest folder that holds both of these folders. */
const sharedFolder = (a: string, b: string) => { while (a && !within(a, b)) a = parentOf(a); return a; };

/** Every folder that holds a file, at any depth, with how many. The root folder is there in every snapshot. */
function foldersOf(files: string[]): Map<string, number> {
  const direct = new Map<string, number>(), out = new Map([['(root)', files.length]]);
  for (const f of files) direct.set(parentOf(f), (direct.get(parentOf(f)) ?? 0) + 1);
  for (const [folder, n] of direct) for (let f = folder; f; f = parentOf(f)) out.set(f, (out.get(f) ?? 0) + n);
  return out;
}

/**
 * The folders a move took off the front of a path and those it put there: src/a/F.ts > web/src/a/F.ts put `web` there. Every
 * file of a folder that was moved as it is has the same way, whatever lies below it. Empty for a file that kept its folder.
 */
function wayOf(from: string, to: string): string {
  let a = parentOf(from), b = parentOf(to);
  if (a === b) return '';
  while (a && b && a.slice(a.lastIndexOf('/') + 1) === b.slice(b.lastIndexOf('/') + 1)) { a = parentOf(a); b = parentOf(b); }
  return `${a}\u0000${b}`;
}

/** The way of more than half of the files behind each link, if they have one. */
function waysOf(links: ComponentLink[], moves: FileMove[]): Map<ComponentLink, string | undefined> {
  const source = new Map(moves.map(m => [m.to, m.from]));
  return new Map(links.map(l => {
    const count = new Map<string, number>();
    for (const f of l.shared) { const way = wayOf(source.get(f) ?? f, f); count.set(way, (count.get(way) ?? 0) + 1); }
    return [l, [...count].find(([, n]) => n * 2 > l.shared.length)?.[0]] as const;
  }));
}

/**
 * The links that count between packages. Between components a change with a part below three files is left out
 * (EVIDENCE_RULE), because a clustering made anew moves a few files about by itself. Folders are cut the same way in both
 * snapshots: a file that is in another package did move, and a package may well have one file. So a small package that goes
 * whole into another counts, and so does one of which most files moved. Only one or two files that leave a larger package, or
 * stay when the rest has left, do not split it: such a part counts when nothing larger is left to say what became of the
 * package, or when it is a small folder of a larger one that was moved as it is.
 */
function countedLinks(links: ComponentLink[], ways: Map<ComponentLink, string | undefined>): ComponentLink[] {
  const large = links.filter(l => l.shared.length >= EVIDENCE_RULE.minPartFiles || l.forward > DEFAULT_MATCH_OPTIONS.dominance);
  const known = new Set(large.map(l => l.before)), counted = new Set(large), stayed = new Set(links.filter(l => l.before === l.after).map(l => l.before));
  const moved = new Set(large.filter(l => ways.get(l)).map(l => `${l.before}\u0000${ways.get(l)}`));
  return links.filter(l => counted.has(l) || (known.has(l.before) ? moved.has(`${l.before}\u0000${ways.get(l)}`) : l.before === l.after || !stayed.has(l.before)));
}

type Told = Omit<ComponentChange, 'reason'> & Pick<PackageChange, 'reason'>;

export function matchPackages(before: string[], after: string[], moves: FileMove[] | null = null, depth = PACKAGE_DEPTH) {
  const [a, b] = packagesOf(before, after, depth);
  let ways = new Map<ComponentLink, string | undefined>();
  const emptied = new Set<string>(); // packages with one or two files left: told as moved, so not once more as put together
  const matching = matchComponents(a, b, { moves, countLinks: (links, found) => {
    ways = waysOf(links, found);
    const counted = countedLinks(links, ways), kept = new Set(counted);
    for (const l of links) if (l.before === l.after && !kept.has(l)) emptied.add(l.before);
    return counted;
  } });
  const target = new Map(matching.moves.map(m => [m.from, m.to]));
  const earlier = new Map(a.map(c => [c.id, c.memberIds])), later = new Map(b.map(c => [c.id, c.memberIds]));
  const had = new Set(before), source = new Map(matching.moves.map(m => [m.to, m.from])), has = new Set(after);
  // A package of both snapshots that no majority of files links is no new folder and no folder that is gone: its files were replaced.
  const replaced = new Set<string>();
  const told = matching.changes.filter(c => c.kind !== 'kept').flatMap((c): Told[] => {
    const id = c.before[0] ?? c.after[0];
    if ((c.kind !== 'added' && c.kind !== 'removed') || !earlier.has(id) || !later.has(id)) return [c];
    if (replaced.has(id) || emptied.has(id)) return [];
    replaced.add(id);
    return [{ kind: 'restructured', before: [id], after: [id], reason: 'replaced' }];
  });
  const linksOf = new Map<string, ComponentLink[]>();
  for (const l of matching.links) { const list = linksOf.get(l.before); if (list) list.push(l); else linksOf.set(l.before, [l]); }
  // A folder moved as it is can lie a level deeper or higher than before and be cut elsewhere there. Its packages then look merged
  // or split though one folder moved. It is told by the folder that all files of its side have in common, so that the files counted
  // are in the folder named: the moved files alone may fill a small part of the new package. Told by all packages when that is the root.
  const common = (files: string[]) => files.map(parentOf).reduce(sharedFolder);
  const asOne = (c: Told, before: string[], after: string[]): Told => {
    const links = c.before.flatMap(id => linksOf.get(id) ?? []), way = ways.get(links[0]);
    if (c.reason || links.length < 2 || !way || links.some(l => ways.get(l) !== way)) return c;
    const from = common(before), to = common(after);
    return { kind: 'renamed', ...(from && to && from !== to ? { before: [from], after: [to] } : { before: c.before, after: c.after }) };
  };
  const foldersA = foldersOf(before), foldersB = foldersOf(after), alive = foldersOf(before.filter(f => has.has(f) || target.has(f)));
  const home = new Map<string, string>(); // the deepest folder that holds everything that moved out of an earlier folder
  for (const { from, to } of matching.moves) for (let f = parentOf(from); f; f = parentOf(f)) home.set(f, sharedFolder(home.get(f) ?? parentOf(to), parentOf(to)));
  const changes = told.map(c => {
    const from = c.before.flatMap(id => earlier.get(id) ?? []), to = c.after.flatMap(id => later.get(id) ?? []);
    const outOf = new Set(from), into = new Set(to);
    // Between the two sides; where only one is told, or both are the same folder, every file that left it or came to it.
    const out = from.filter(f => target.has(f) && (!to.length || c.reason === 'replaced' || into.has(target.get(f)!))).length;
    const came = !from.length || c.reason === 'replaced' ? to.filter(f => source.has(f) && !outOf.has(source.get(f)!)).length : 0;
    // The earlier packages that the change says are now somewhere else, and what became of their files.
    const change = asOne(c, from, to), whole = change.after !== c.after; // told by one folder: all packages behind it
    const gone = change.kind === 'renamed' || c.kind === 'merged' || c.kind === 'split' ? c.before.filter(id => whole || !c.after.includes(id)).flatMap(id => earlier.get(id)!) : [];
    const inside = foldersOf(gone.filter(f => into.has(target.get(f)!)));
    const moreDeleted = (files: string[]) => files.filter(f => !has.has(f) && !target.has(f)).length > files.filter(f => into.has(target.get(f)!)).length;
    const left = (id: string) => foldersB.has(id) || !(change.after.some(to => within(to, home.get(id)!)) || (!whole && inside.get(id) === alive.get(id)));
    const stays = change.kind === 'added' ? foldersA.has(change.after[0]) : change.kind === 'removed' ? foldersB.has(change.before[0])
      : gone.length > 0 && change.before.some(id => !change.after.includes(id) && (left(id) || (change.kind === 'merged' && moreDeleted(earlier.get(id)!))));
    return {
      change, from, to, stays, mostDeleted: moreDeleted(gone), moved: out + came,
      added: to.filter(f => !had.has(f) && !source.has(f)).length,
      removed: from.filter(f => !has.has(f) && !target.has(f)).length,
    };
  });
  return { before: a, after: b, matching, changes };
}

export function packageChanges(before: string[], after: string[], moves: FileMove[] | null = null, depth = PACKAGE_DEPTH): PackageChanges {
  const { before: a, after: b, matching, changes } = matchPackages(before, after, moves, depth);
  // One folder alone holds all files of its side; it need not be one of the packages (asOne).
  const sides = (folders: string[], files: string[], sizes: Map<string, number>) => folders.map(folder => ({ folder, files: folders.length === 1 ? files.length : sizes.get(folder)! }));
  const sizes = (cs: MatchComponent[]) => new Map(cs.map(c => [c.id, c.memberIds.length]));
  const sizeA = sizes(a), sizeB = sizes(b);
  return {
    depth, packages: { before: a.length, after: b.length }, files: matching.files,
    changes: changes.map(({ change, from, to, stays, mostDeleted, moved, added, removed }) => ({
      kind: change.kind as PackageChange['kind'], before: sides(change.before, from, sizeA), after: sides(change.after, to, sizeB),
      ...(change.reason ? { reason: change.reason } : {}), ...(stays ? { folderStays: true as const } : {}), ...(mostDeleted ? { mostDeleted: true as const } : {}), moved, added, removed,
    })).sort((x, y) => y.moved + y.added + y.removed - (x.moved + x.added + x.removed)),
  };
}
