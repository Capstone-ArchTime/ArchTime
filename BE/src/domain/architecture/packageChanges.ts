// What changed between two snapshots in the folders developers made, next to the components of the map.
//
// A map of 8 to 15 components is made to be read: most of what a release changes (a package added, moved, merged into
// another) is smaller than one component and does not show in it. Folders show it, need no grouping, and are the same for
// everyone. A line is about one folder that is new, gone, moved, merged or split, at whatever depth it lies, and everything
// below it is told with it. Until 26/12/2026 the folders were cut at three levels: a module with twenty folders was then
// told twenty times, and 146 new files below the third level not at all (research/improvement-2026-12, PLAN.md, part 2).
// Pure and deterministic.

import { groupByDirectory } from './baseline.js';
import { detectMoves, EVIDENCE_RULE, fittingMoves } from './matching.js';
import type { ChangeKind, ComponentChange, ComponentMatching, FileMove } from './matching.js';

/** Folder levels of the packages that are counted, told as replaced, and named as what a change lies in (baseline.ts: folders that hold nothing but one sub-folder do not count as a level). */
export const PACKAGE_DEPTH = 3;
/** Fewer files that leave a folder are single files that moved, no change of the folder. The same number as for a part of a component. */
const MIN = EVIDENCE_RULE.minPartFiles;
/** The most folders inside a told folder that are named. */
const INSIDE = 8;

export interface PackageSide {
  folder: string;
  /** All files below the folder in that snapshot. */
  files: number;
  /** The largest folders in it, by their path in it; `insideTotal`: how many there are. Of a folder told as new, gone or moved. */
  inside?: { folder: string; files: number }[];
  insideTotal?: number;
  /** A later folder of a moved, merged or split one: it had no file before. */
  isNew?: true;
  /** A folder that another one was split into: how many files of that one went there. */
  part?: number;
}
export interface PackageChange {
  kind: Exclude<ChangeKind, 'kept'>;
  /** Of a removed folder, `after` names the folders that a larger part of its files went to. */
  before: PackageSide[];
  after: PackageSide[];
  /** As in ComponentChange. replaced (restructured, the same folder on both sides): at least half of its files are others now. */
  reason?: ComponentChange['reason'] | 'replaced';
  /** Renamed: only a part of the earlier folder moved, it still holds files. */
  folderStays?: true;
  /** Renamed, merged or split: so many files of the folder that is gone went to folders that are not named. */
  elsewhere?: number;
  /** Replaced: only the files directly in the folder were looked at, because the folders below it are packages of their own. `files` counts those. */
  direct?: true;
  /** The package (folder down to PACKAGE_DEPTH) of both snapshots that all of it lies in: nothing left that package or came into it. */
  within?: string;
  /**
   * The files behind it: moved out of the earlier folder or into the later one, new in the later one (in one line only), deleted
   * from the earlier one. Of a folder that stays only the files that moved out of it, not all that were deleted in it. Replaced:
   * all of the package, also those that a line for a folder in it counts.
   */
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
  /** The packages that hold several changes (`within`), with the files behind all of them, each counted once. */
  inPackages: { folder: string; moved: number; added: number; removed: number }[];
}

const ROOT = '(root)';
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const within = (folder: string, path: string) => !folder || path === folder || path.startsWith(`${folder}/`);
/** The deepest folder that holds all these files; '' is the root folder. */
const common = (files: string[]) => files.map(parentOf).reduce((a, b) => { while (!within(a, b)) a = parentOf(a); return a; });
function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V) { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]); }

/** Every folder that holds a file, at any depth, with how many. */
function foldersOf(files: Iterable<string>): Map<string, number> {
  const direct = new Map<string, number>(), out = new Map<string, number>([['', 0]]);
  for (const f of files) direct.set(parentOf(f), (direct.get(parentOf(f)) ?? 0) + 1);
  for (const [folder, n] of direct) { out.set('', out.get('')! + n); for (let f = folder; f; f = parentOf(f)) out.set(f, (out.get(f) ?? 0) + n); }
  return out;
}

/** The topmost folder of the file that the other snapshot does not have, with the files of this one in it. */
function topsOf(files: Iterable<string>, other: Map<string, number>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of files) {
    let top = '';
    for (let d = parentOf(f); d && !other.has(d); d = parentOf(d)) top = d;
    if (top) pushTo(out, top, f);
  }
  return out;
}

/**
 * The folders a move took off the front of a path and those it put there: src/a/F.ts > web/src/a/F.ts put `web` there. Every
 * file of a folder that was moved as it is has the same way, whatever lies below it. Null for a file that kept its folder.
 */
function wayOf(from: string, to: string): [string, string] | null {
  let a = parentOf(from), b = parentOf(to);
  if (a === b) return null;
  while (a && b && nameOf(a) === nameOf(b)) { a = parentOf(a); b = parentOf(b); }
  return [a, b];
}

type Move = [from: string, to: string];
/** Files of a folder that is still there and the folder they went to; `removed`: deleted from folders in it that went with them. */
interface Part { from: string; to: string; moves: Move[]; removed: number; /** The new folder of mostly new files that they went to. */ inNew?: string }
interface Told {
  change: { kind: PackageChange['kind']; before: string[]; after: string[]; reason?: PackageChange['reason'] };
  /** The files it is about: those of a new or gone folder, else the moved ones, by their path in each snapshot. */
  from: string[];
  to: string[];
  stays: boolean;
  /** Moved files of the gone folder that went to folders that are not named. */
  strays: Move[];
  /** The package it lies in, when that one is neither new nor gone nor moved itself. */
  inside?: string;
  moved: number;
  added: number;
  removed: number;
}

const keyOf = (t: Told) => [t.change.kind, ...t.change.before, '>', ...t.change.after].join('\u0000');

/** The moved files that go the same way, largest group first. */
function groupsOf(moves: Move[]): { way: [string, string]; moves: Move[] }[] {
  const groups = new Map<string, { way: [string, string]; moves: Move[] }>();
  for (const m of moves) {
    const way = wayOf(...m);
    if (!way) continue;
    const key = way.join('\u0000'), group = groups.get(key);
    if (group) group.moves.push(m); else groups.set(key, { way, moves: [m] });
  }
  return [...groups.values()].sort((a, b) => b.moves.length - a.moves.length || byText(a.way.join(), b.way.join()));
}

/** The files of a folder by the folder directly in it that they lie in; the ones directly in the folder are left out. */
function partsOf(folder: string, files: string[]): Map<string, string[]> {
  const parts = new Map<string, string[]>();
  for (const f of files) { const end = f.indexOf('/', folder.length + 1); if (end > 0) pushTo(parts, f.slice(0, end), f); }
  return parts;
}

/** The folders without those that lie in another one of the list. A new folder in one that was there before says more and stays. */
function outermost(folders: string[], earlier: Map<string, number>): string[] {
  const all = new Set(folders);
  const covered = (folder: string) => { for (let d = parentOf(folder); d; d = parentOf(d)) if (all.has(d) && (!earlier.has(d) || earlier.has(folder))) return true; return false; };
  return [...all].filter(f => !covered(f)).sort(byText);
}

export function matchPackages(before: string[], after: string[], moves: FileMove[] | null = null, depth = PACKAGE_DEPTH) {
  const had = new Set([...before].sort()), has = new Set([...after].sort());
  const lost = [...had].filter(f => !has.has(f)), came = [...has].filter(f => !had.has(f));
  const target = new Map((moves ? fittingMoves(moves, lost, came) : detectMoves(lost, came)).map(m => [m.from, m.to]));
  const source = new Map([...target].map(([from, to]) => [to, from]));
  const foldersA = foldersOf(had), foldersB = foldersOf(has), newIn = foldersOf(came.filter(f => !source.has(f)));
  /** Earlier files that are still in their folder, some with another name. */
  const stayed = foldersOf([...had].filter(f => has.has(f) || (target.has(f) && parentOf(target.get(f)!) === parentOf(f))));
  const goneTops = topsOf(lost, foldersB), newTops = topsOf(came, foldersA);
  /** A folder that was there, with something of what it held. */
  const kept = (folder: string) => foldersA.has(folder) && (!folder || (stayed.get(folder) ?? 0) > 0);
  const mostlyNew = (folder: string) => (newIn.get(folder) ?? 0) * 2 > (foldersB.get(folder) ?? 0);
  const told: Told[] = [];

  // Files that left a folder that is still there, by the way they went. Fewer than three are no change of it, and those in a new
  // folder of mostly new files are told with that folder.
  const inGone = new Set([...goneTops.values()].flat()), topOf = new Map([...newTops].flatMap(([top, files]) => files.map(f => [f, top] as const)));
  const leaving = [...target].filter(([from]) => !inGone.has(from)), partly = new Map(groupsOf(leaving).filter(g => g.moves.length >= MIN).map(({ way, moves }): [string, Part] => {
    const from = common(moves.map(m => m[0])), to = common(moves.map(m => m[1])), top = topOf.get(moves[0][1]);
    return [way.join('\u0000'), { from, to, moves, removed: 0, ...(top && !foldersA.has(to) && mostlyNew(top) ? { inNew: top } : {}) }];
  }));

  // Folders that are gone. Where most files moved, they tell what became of it.
  const wholeInto = new Map<string, Told[]>(); // gone folders that went to one place, by that place
  const tellsA = new Set<string>(); // earlier files that a line tells
  for (const todo = [...goneTops]; todo.length;) {
    const [folder, files] = todo.pop()!;
    const moved = files.flatMap((f): Move[] => (target.has(f) ? [[f, target.get(f)!]] : [])), removed = files.length - moved.length;
    const groups = groupsOf(moved), around = groups.length === 1 && removed <= moved.length ? partly.get(groups[0].way.join('\u0000')) : undefined;
    const tell = () => { for (const f of files) tellsA.add(f); };
    // It went the same way as other files of a folder around it: told with that one. The root folder is around everything.
    if (around?.from && !around.inNew && within(around.from, folder) && moved.every(m => within(around.to, m[1]))) { for (const m of moved) around.moves.push(m); around.removed += removed; tell(); continue; }
    // A folder that went as it is, alone or with the folders around it: where it is now, by its own name.
    const placeOf = ({ way: [a, b] }: (typeof groups)[number]) => [b, within(a, folder) ? folder.slice(a ? a.length + 1 : 0) : ''].filter(Boolean).join('/');
    const large = groups.filter(g => g.moves.length >= MIN || g.moves.length * 2 > files.length), telling = large.length || removed > moved.length ? large : groups;
    let places = outermost(telling.map(placeOf), foldersA);
    if (removed > moved.length) {
      told.push({ change: { kind: 'removed', before: [folder], after: places, reason: moved.length ? 'dissolved' : 'deleted' }, from: files, to: [], stays: false, strays: [], moved: moved.length, added: 0, removed });
      tell();
      continue;
    }
    // The other places lie in the one that took the largest part: it went there.
    const main = placeOf(telling[0]);
    if (main && places.every(p => within(main, p))) places = [main];
    if (places.length > 1) {
      // It has no one fate, and no files of its own: the folders in it say where each went.
      const base = common(files);
      if (files.every(f => parentOf(f) !== base)) { for (const part of partsOf(base, files)) todo.push(part); continue; }
      // Single files went to several places: it is where its name is, when at least half of them went there.
      const same = large.length ? [] : groups.filter(g => nameOf(placeOf(g)) === nameOf(folder) && g.moves.length * 2 >= files.length);
      if (same.length === 1) places = [placeOf(same[0])];
    }
    const named = new Set(places), toRoot = new Set(named.has('') ? groups.filter(g => !placeOf(g)).flatMap(g => g.moves.map(m => m[0])) : []);
    const lands = ([from, to]: Move) => { for (let d = parentOf(to); d; d = parentOf(d)) if (named.has(d)) return true; return toRoot.has(from); };
    const all = moved.filter(lands), [place] = places, alike = all.length * 2 >= (foldersB.get(place) ?? 0) || (all.length >= MIN && nameOf(place) === nameOf(folder));
    const line: Told = {
      change: { kind: places.length > 1 ? 'split' : !place || (!kept(place) && alike) ? 'renamed' : 'merged', before: [folder], after: places },
      from: all.map(m => m[0]), to: all.map(m => m[1]), stays: false, strays: moved.filter(m => !lands(m)), moved: all.length, added: 0, removed,
    };
    tell();
    if (places.length > 1) told.push(line); else pushTo(wholeInto, place, line);
  }
  for (const lines of wholeInto.values()) {
    const [first] = lines, sum = (n: (t: Told) => number) => lines.reduce((s, t) => s + n(t), 0);
    told.push(lines.length === 1 ? first : {
      change: { kind: 'merged', before: lines.flatMap(t => t.change.before).sort(byText), after: first.change.after }, from: lines.flatMap(t => t.from), to: lines.flatMap(t => t.to),
      stays: false, strays: lines.flatMap(t => t.strays), moved: sum(t => t.moved), added: 0, removed: sum(t => t.removed),
    });
  }
  const grown = new Set(told.filter(t => t.change.kind === 'renamed').map(t => t.change.after[0])); // the moved folder itself, however many files are new in it

  // Folders that stay and lost files to another one. Files that went into the same folder on another way belong to them too.
  const parting = [...partly.values()].filter(p => !p.inNew || grown.has(p.inNew)), inPart = new Set([...partly.values()].flatMap(p => p.moves.map(m => m[0])));
  const went = new Map<string, Map<string, Move[]>>(); // by the later folder and the earlier one, everything below them
  for (const { from, to } of parting) went.set(to, (went.get(to) ?? new Map()).set(from, []));
  for (const m of target) for (let d = parentOf(m[1]); d; d = parentOf(d)) {
    const list = went.get(d);
    if (list) for (let e = parentOf(m[0]); ; e = parentOf(e)) { list.get(e)?.push(m); if (!e) break; }
  }
  const parts = new Map<string, Part[]>(); // new folders that came out of one that still has files of its own
  for (const part of parting) {
    const { from, to, moves, removed } = part, came = went.get(to)!.get(from)!;
    if (from) for (const m of came) if (!inGone.has(m[0]) && !inPart.has(m[0])) { inPart.add(m[0]); moves.push(m); }
    if (!foldersA.has(to) && !mostlyNew(to) && came.length * 2 >= foldersB.get(to)! && (stayed.get(from) ?? 0) >= MIN) pushTo(parts, from, part);
    else told.push({ change: { kind: 'renamed', before: [from], after: [to] }, from: moves.map(m => m[0]), to: moves.map(m => m[1]), stays: true, strays: [], moved: moves.length, added: 0, removed });
  }
  for (const [from, list] of parts) {
    const all = list.flatMap(p => p.moves);
    told.push({ change: { kind: 'split', before: [from], after: [from, ...outermost(list.map(p => p.to), foldersA)] }, from: all.map(m => m[0]), to: all.map(m => m[1]), stays: false, strays: [], moved: all.length, added: 0, removed: list.reduce((n, p) => n + p.removed, 0) });
  }

  // Folders that are new: of mostly new files, or of files that were elsewhere when no line above says where. Of another one
  // that no line names, the folders in it are told, unless a file lies directly in it that no line tells.
  const tellsB = new Set(told.flatMap(t => t.to)), named = new Set(told.flatMap(t => t.change.after)), counted = new Set<string>();
  for (const todo = [...newTops]; todo.length;) {
    const [folder, files] = todo.pop()!, added = newIn.get(folder) ?? 0, moved = files.length - added, placed = files.filter(f => tellsB.has(f)).length;
    if (grown.has(folder)) continue;
    const most = added > moved || placed * 2 < moved, base = most ? folder : common(files);
    if (!most && named.has(folder)) continue;
    if (most || files.some(f => parentOf(f) === base && !tellsB.has(f))) {
      counted.add(folder);
      told.push({ change: { kind: 'added', before: [], after: [folder], reason: moved ? 'assembled' : 'new-files' }, from: [], to: files, stays: false, strays: [], moved, added, removed: 0 });
    } else for (const part of partsOf(base, files)) todo.push(part);
  }
  // A new file counts in one line: that of the new folder it is in, else that of the nearest folder named by a line that
  // is new, and of several such lines that of the folder that moved there, or the one with the most files.
  const taking = new Map<string, Told>(), itself = (t: Told) => Number(t.change.kind === 'renamed' && !t.stays);
  for (const t of told) if (t.change.kind !== 'added' && t.change.kind !== 'removed') for (const folder of t.change.after) {
    const other = taking.get(folder);
    if (!foldersA.has(folder) && (!other || (itself(t) - itself(other) || t.moved - other.moved || byText(keyOf(other), keyOf(t))) > 0)) taking.set(folder, t);
  }
  const inCounted = (folder: string) => { for (let d = folder; d; d = parentOf(d)) if (counted.has(d)) return true; return false; };
  for (const f of came) {
    if (source.has(f) || inCounted(parentOf(f))) continue;
    for (let d = parentOf(f); d; d = parentOf(d)) { const t = taking.get(d); if (t) { t.added++; tellsB.add(f); break; } }
  }
  for (const t of told) { for (const f of t.from) tellsA.add(f); if (t.change.kind === 'added') for (const f of t.to) tellsB.add(f); }

  // Packages that both snapshots have, of which at least half of the files are others now, when no line above tells most of that.
  const all = groupByDirectory([...before, ...after], depth);
  for (const p of all) {
    const from = p.memberIds.filter(f => had.has(f)), to = p.memberIds.filter(f => has.has(f)), here = new Set(to);
    const left = from.filter(f => !here.has(target.get(f) ?? f)), stayed = from.length - left.length, others = new Set(from), entered = to.filter(f => !others.has(source.get(f) ?? f));
    if (!left.length || !entered.length || stayed * 2 > from.length || stayed * 2 > to.length) continue;
    const untold = left.filter(f => !tellsA.has(f)).length + entered.filter(f => !tellsB.has(f)).length;
    if (untold < MIN || untold * 2 < left.length + entered.length) continue;
    const moved = [...left.filter(f => target.has(f)), ...entered.filter(f => source.has(f))].length;
    const name = p.id === ROOT ? '' : p.id;
    told.push({ change: { kind: 'restructured', before: [name], after: [name], reason: 'replaced' }, from, to, stays: false, strays: [], moved, added: entered.filter(f => !source.has(f)).length, removed: left.filter(f => !target.has(f)).length });
  }

  // The package that holds everything a line is about, when it is larger than the folders told: a change inside it. Files that
  // moved count at both ends, so nothing left the package or came into it.
  const owner = new Map(all.flatMap(p => p.memberIds.map(f => [f, p.id === ROOT ? '' : p.id] as const)));
  for (const t of told) {
    const id = owner.get(t.from[0] ?? t.to[0]), { kind, before, after } = t.change, itself = kind === 'restructured' || ((kind === 'added' || kind === 'removed') && (before[0] ?? after[0]) === id);
    if (!id || itself || !foldersA.has(id) || !foldersB.has(id) || ![...before, ...after].every(f => within(id, f))) continue;
    if ([...t.from, ...t.strays.map(m => m[0])].every(f => owner.get(f) === id && owner.get(target.get(f) ?? f) === id) && t.to.every(f => owner.get(f) === id && owner.get(source.get(f) ?? f) === id)) t.inside = id;
  }

  const size = (t: Told) => t.moved + t.added + t.removed;
  return {
    before: all.filter(p => p.memberIds.some(f => had.has(f))), after: all.filter(p => p.memberIds.some(f => has.has(f))),
    files: { common: had.size - lost.length + target.size, added: came.length - target.size, removed: lost.length - target.size, moved: target.size },
    folders: { before: foldersA, after: foldersB }, sorted: [...has], source, changes: told.sort((a, b) => size(b) - size(a) || byText(keyOf(a), keyOf(b))),
  };
}

/** The largest folders in a folder. Folders that hold nothing but one other folder are passed over, as src/main/java is. */
function insideOf(folder: string, files: string[]): Pick<PackageSide, 'inside' | 'insideTotal'> {
  let base = folder;
  for (;;) {
    const at = base ? base.length + 1 : 0, count = new Map<string, number>();
    for (const f of files) { const end = f.indexOf('/', at), name = end < 0 ? '' : f.slice(at, end); count.set(name, (count.get(name) ?? 0) + 1); }
    const direct = count.has('');
    if (!direct && count.size === 1) { base = base ? `${base}/${[...count.keys()][0]}` : [...count.keys()][0]; continue; }
    count.delete('');
    if (count.size < 2) return {};
    const skip = folder ? folder.length + 1 : 0;
    const list = [...count].sort((a, b) => b[1] - a[1] || byText(a[0], b[0])).map(([name, n]) => ({ folder: (base ? `${base}/${name}` : name).slice(skip), files: n }));
    return { inside: list.slice(0, INSIDE), insideTotal: list.length };
  }
}

export function packageChanges(before: string[], after: string[], moves: FileMove[] | null = null, depth = PACKAGE_DEPTH): PackageChanges {
  const { before: a, after: b, files, folders, sorted, source, changes } = matchPackages(before, after, moves, depth);
  const side = (list: string[], sizes: Map<string, number>) => list.map((folder): PackageSide => ({ folder: folder || ROOT, files: sizes.get(folder) ?? 0 }));
  const arrived = new Map([...source].map(([to, from]) => [from, to]));
  /** The first of the sorted files that does not come before this text. */
  const first = (text: string) => { let low = 0, high = sorted.length; while (low < high) { const mid = (low + high) >> 1; if (sorted[mid] < text) low = mid + 1; else high = mid; } return low; };
  const below = (folder: string) => sorted.slice(first(`${folder}/`), first(`${folder}0`)); // '0' comes right after '/'
  // Two lines may tell the same moved file, as one that left a folder and as one of a new folder: in the sum it counts once.
  const inPackages = new Map<string, Told[]>();
  for (const t of changes) if (t.inside) pushTo(inPackages, t.inside, t);
  return {
    depth, packages: { before: a.length, after: b.length }, files,
    inPackages: [...inPackages].filter(([, list]) => list.length > 1).map(([folder, list]) => ({
      folder, moved: new Set(list.flatMap(t => (t.to.length ? t.to.filter(f => source.has(f)) : t.from.flatMap(f => arrived.get(f) ?? [])))).size,
      added: list.reduce((n, t) => n + t.added, 0), removed: list.reduce((n, t) => n + t.removed, 0),
    })),
    changes: changes.map(({ change, from, to, stays, strays, inside, moved, added, removed }) => {
      const told: PackageChange = {
        kind: change.kind, before: side(change.before, folders.before), after: side(change.after, folders.after),
        ...(change.reason ? { reason: change.reason } : {}), ...(stays ? { folderStays: true as const } : {}), ...(strays.length ? { elsewhere: strays.length } : {}), ...(inside ? { within: inside } : {}), moved, added, removed,
      };
      if (change.kind === 'restructured') {
        if (from.length < told.before[0].files || to.length < told.after[0].files) told.direct = true;
        told.before[0].files = from.length; told.after[0].files = to.length;
      }
      if (change.kind === 'renamed' || change.kind === 'merged' || change.kind === 'split') change.after.forEach((folder, i) => { if (!folders.before.has(folder)) told.after[i].isNew = true; });
      if (change.kind === 'split') {
        // Of places of which one lies in the other, a file belongs to the inner one.
        const places = new Set(change.after), parts = new Map<string, number>();
        for (const f of to) { let d = parentOf(f); while (d && !places.has(d)) d = parentOf(d); parts.set(d, (parts.get(d) ?? 0) + 1); }
        change.after.forEach((folder, i) => { if (parts.has(folder)) told.after[i].part = parts.get(folder); });
      }
      // What a folder told in one line holds: of a new, gone or moved one.
      if (change.kind === 'added' || (change.kind === 'renamed' && !stays && change.after[0])) Object.assign(told.after[0], insideOf(change.after[0], below(change.after[0])));
      if (change.kind === 'removed') Object.assign(told.before[0], insideOf(change.before[0], from));
      return told;
    }),
  };
}
