import { apiRequest } from '../api/client.ts';
import { defineMessages, message } from '../i18n/define.ts';
import type { Params } from '../i18n/index.ts';
import type { ChangeKind } from './component-matching.ts';

// What changed between two revisions in the folders of the repository (BE: GET /projects/:id/architecture/packages): each
// folder that is new, gone, moved, merged or split, with everything below it. It needs no components and shows what is too
// small to move a component.

const TEXT = defineMessages({
  added: '{after} is new.', assembled: '{after} was put together from files that were elsewhere.', assembledFew: '{after} is new; {n} of its files came from elsewhere.',
  removed: '{before} is gone: its files were deleted.', dissolved: '{before} is gone: most of its files were deleted, {n} moved elsewhere.', dissolvedTo: '{before} is gone: most of its files were deleted, others moved to {after}.',
  renamed: '{before} moved to {after}.', renamedIn: 'Files of {before} moved to {after}.', split: '{before} was split into {after}.', splitOff: '{after} was split off from {before}.', splitOffMany: '{after} were split off from {before}.',
  merged: '{before} were merged into {after}.', mergedOne: '{before} was merged into {after}.', nowIn: 'The files of {before} are now in {after}.', elsewhere: 'Files that went elsewhere: {n}.', isNew: '{after} (new)', part: '{after} ({n} files)', partOne: '{after} (1 file)', replaced: 'At least half of the files in {after} were replaced.', replacedDirect: 'At least half of the files directly in {after} were replaced.',
  inPackage: 'Inside {before}: {after}.', addedN: '{n} added', removedN: '{n} removed', renamedN: '{n} moved', splitN: '{n} split', mergedN: '{n} merged', restructuredN: '{n} replaced',
  moved: '{n} moved', plus: '{n} new', minus: '{n} deleted', root: 'the root folder', and: ' and ', more: '{n} more', holds: 'Folders in it: {after}',
}, {
  added: '{after} là thư mục mới.', assembled: '{after} được gom từ các tệp vốn nằm ở nơi khác.', assembledFew: '{after} là thư mục mới; {n} tệp trong đó chuyển từ nơi khác đến.',
  removed: '{before} không còn: các tệp của nó đã bị xoá.', dissolved: '{before} không còn: phần lớn tệp của nó đã bị xoá, {n} tệp chuyển sang nơi khác.', dissolvedTo: '{before} không còn: phần lớn tệp của nó đã bị xoá, số khác chuyển sang {after}.',
  renamed: '{before} chuyển thành {after}.', renamedIn: 'Có tệp của {before} chuyển sang {after}.', split: '{before} được tách thành {after}.', splitOff: '{after} được tách ra từ {before}.', splitOffMany: '{after} được tách ra từ {before}.',
  merged: '{before} được gộp vào {after}.', mergedOne: '{before} được gộp vào {after}.', nowIn: 'Các tệp của {before} nay nằm trong {after}.', elsewhere: 'Số tệp chuyển sang nơi khác: {n}.', isNew: '{after} (mới)', part: '{after} ({n} tệp)', partOne: '{after} (1 tệp)', replaced: 'Ít nhất một nửa số tệp trong {after} đã được thay bằng tệp khác.', replacedDirect: 'Ít nhất một nửa số tệp nằm ngay trong {after} đã được thay bằng tệp khác.',
  inPackage: 'Bên trong {before}: {after}.', addedN: '{n} thư mục mới', removedN: '{n} thư mục bị xoá', renamedN: '{n} lần chuyển chỗ', splitN: '{n} lần tách', mergedN: '{n} lần gộp', restructuredN: '{n} thư mục thay tệp',
  moved: '{n} tệp chuyển chỗ', plus: '{n} tệp mới', minus: '{n} tệp bị xoá', root: 'thư mục gốc', and: ' và ', more: '{n} thư mục khác', holds: 'Các thư mục bên trong: {after}',
});
const tx = (key: Parameters<typeof message<typeof TEXT.en>>[1], params?: Params) => message(TEXT, key, params);

export type PackageChangeKind = Exclude<ChangeKind, 'kept'>;
/**
 * `inside`: the largest folders in it (by their path in it), of `insideTotal`; only for a folder told as new, gone or moved. `isNew`:
 * a later folder that had no file before. `part`: how many files of the folder that was split went to this one.
 */
export interface PackageSide { folder: string; files: number; inside?: { folder: string; files: number }[]; insideTotal?: number; isNew?: boolean; part?: number }
export interface PackageChange {
  kind: PackageChangeKind;
  before: PackageSide[];
  after: PackageSide[];
  reason?: string;
  /** Moved: only a part of the earlier folder, it still holds files. */
  folderStays?: boolean;
  /** Moved, merged or split: so many files of the folder that is gone went to folders that are not named. */
  elsewhere?: number;
  /** Replaced: only the files directly in the folder are meant; the folders below it are packages of their own. */
  direct?: boolean;
  /** The package that all of it lies in, when only something inside that package changed. */
  within?: string;
  moved: number;
  added: number;
  removed: number;
}
export interface PackageChangesResult {
  depth: number;
  packages: { before: number; after: number };
  /** Who paired the moved files: Git, by their content, or ArchTime, by their unique names. */
  moveSource: 'git' | 'names';
  /** False when Kotlin files may have been read in one revision only; the server cannot tell whether they were. True for older servers, which do not say. */
  sameFiles: boolean;
  /** Largest first. */
  changes: PackageChange[];
  /** The packages that hold several changes, with the files behind all of them, each counted once. Empty for older servers. */
  inPackages: PackageSum[];
}
export interface PackageSum { folder: string; moved: number; added: number; removed: number }

export const PACKAGE_KINDS: readonly PackageChangeKind[] = ['added', 'removed', 'renamed', 'split', 'merged', 'restructured'];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const sides = (v: unknown): PackageSide[] => (Array.isArray(v) ? v : []).filter(s => typeof s?.folder === 'string').map(s => {
  const inside = sides(s.inside);
  return { folder: s.folder, files: num(s.files), ...(inside.length ? { inside, insideTotal: Math.max(num(s.insideTotal), inside.length) } : {}), ...(s.isNew === true ? { isNew: true } : {}), ...(num(s.part) ? { part: num(s.part) } : {}) };
});

/** The answer, keeping only well-formed changes. */
export function parsePackageChanges(raw: unknown): PackageChangesResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  if (!Array.isArray(r.changes)) throw new Error('The server returned an invalid list of package changes.');
  return {
    depth: num(r.depth) || 3, packages: { before: num(r.packages?.before), after: num(r.packages?.after) }, moveSource: r.moveSource === 'git' ? 'git' : 'names',
    sameFiles: r.extraction?.sameFiles !== false,
    changes: r.changes.filter(c => PACKAGE_KINDS.includes(c?.kind)).map(c => ({
      kind: c.kind, before: sides(c.before), after: sides(c.after), ...(typeof c.reason === 'string' ? { reason: c.reason } : {}), ...(c.folderStays === true ? { folderStays: true } : {}), ...(num(c.elsewhere) ? { elsewhere: num(c.elsewhere) } : {}), ...(c.direct === true ? { direct: true } : {}), ...(typeof c.within === 'string' && c.within ? { within: c.within } : {}), moved: num(c.moved), added: num(c.added), removed: num(c.removed),
    })),
    inPackages: (Array.isArray(r.inPackages) ? r.inPackages : []).filter(q => typeof q?.folder === 'string').map(q => ({ folder: q.folder, moved: num(q.moved), added: num(q.added), removed: num(q.removed) })),
  };
}

export async function getPackageChanges(projectId: string, baseId: string, targetId: string, signal?: AbortSignal): Promise<PackageChangesResult> {
  const qs = new URLSearchParams({ baseId, targetId });
  return parsePackageChanges((await apiRequest<{ data?: unknown }>(`/projects/${encodeURIComponent(projectId)}/architecture/packages?${qs}`, { signal }))?.data);
}

/** Fewer files than this: told after the others, when all are asked for, and no part of a folder that was split (BE: EVIDENCE_RULE.minPartFiles). */
const SMALL = 3;
const NAMED = 4;
const nameOf = (p: PackageSide) => (p.folder === '(root)' ? tx('root') : p.folder);
const listed = (list: PackageSide[], name = nameOf) => {
  const shown = list.slice(0, list.length > NAMED + 1 ? NAMED : list.length).map(name);
  if (list.length > shown.length) shown.push(tx('more', { n: list.length - shown.length }));
  return shown.length <= 1 ? shown.join('') : `${shown.slice(0, -1).join(', ')}${tx('and')}${shown[shown.length - 1]}`;
};
const withPart = (p: PackageSide) => (p.part ? tx(p.part === 1 ? 'partOne' : 'part', { after: nameOf(p), n: p.part }) : nameOf(p));
const withNew = (p: PackageSide) => (p.isNew ? tx('isNew', { after: nameOf(p) }) : nameOf(p));

/** The later folders that were not told as the earlier one: what a folder that is still there was split into. */
const others = (c: PackageChange) => c.after.filter(p => !c.before.some(q => q.folder === p.folder));
const splitOff = (c: PackageChange) => c.kind === 'split' && others(c).length < c.after.length;
/** One or two files that went here and there do not make parts of the folder. */
const scattered = (c: PackageChange) => c.kind === 'split' && !splitOff(c) && c.after.every(p => p.part) && c.after.filter(p => p.part! >= SMALL).length < 2;
const sentenceOf = (c: PackageChange) => {
  if (c.kind === 'added') return !c.moved ? 'added' : c.added ? 'assembledFew' : 'assembled';
  if (c.kind === 'removed') return !c.moved ? 'removed' : c.after.length ? 'dissolvedTo' : 'dissolved';
  if (c.kind === 'restructured') return c.direct ? 'replacedDirect' : 'replaced';
  if (c.kind === 'split') return splitOff(c) ? (others(c).length > 1 ? 'splitOffMany' : 'splitOff') : scattered(c) ? 'nowIn' : 'split';
  if (c.kind === 'renamed') return c.folderStays ? 'renamedIn' : 'renamed';
  return c.before.length === 1 ? 'mergedOne' : 'merged';
};
const placesOf = (c: PackageChange) => {
  if (c.kind === 'split') { const list = splitOff(c) ? others(c) : c.after; return listed(list, list.length > 1 ? withPart : nameOf); }
  return listed(c.after, c.kind === 'merged' || c.folderStays ? withNew : nameOf);
};

/** The change in one sentence, and the files behind it. */
export const packageSentence = (c: PackageChange) => [tx(sentenceOf(c), { before: listed(c.before), after: placesOf(c), n: c.moved }), ...(c.elsewhere ? [tx('elsewhere', { n: c.elsewhere })] : [])].join(' ');
export const packageEvidence = (c: Pick<PackageChange, 'moved' | 'added' | 'removed'>) =>
  [c.moved && tx('moved', { n: c.moved }), c.added && tx('plus', { n: c.added }), c.removed && tx('minus', { n: c.removed })].filter(Boolean).join(' · ');
/** The folders inside a folder that is told in one line, or null. */
export function packageHolds(c: PackageChange): string | null {
  const side = [...c.after, ...c.before].find(p => p.inside);
  if (!side) return null;
  const rest = side.insideTotal! - side.inside!.length;
  return tx('holds', { after: [...side.inside!.map(p => `${p.folder} (${p.files})`), ...(rest > 0 ? [tx('more', { n: rest })] : [])].join(', ') });
}

/** One row of the Compare page: a change, or several inside one package that stays. */
export interface PackageRow { within?: string; changes: PackageChange[]; moved: number; added: number; removed: number; small: boolean }

/**
 * The changes inside one package stand together, so that the changes of whole packages are not lost between them. Largest first.
 * Two of them may tell the same moved file (it left one folder and came into a new one), so the server adds them up (`sums`).
 */
export function packageRows(changes: PackageChange[], sums: PackageSum[] = []): PackageRow[] {
  const groups = new Map<string, PackageChange[]>();
  changes.forEach((c, i) => { const key = c.within ?? `\u0000${i}`, group = groups.get(key); if (group) group.push(c); else groups.set(key, [c]); });
  const size = (r: Pick<PackageChange, 'moved' | 'added' | 'removed'>) => r.moved + r.added + r.removed;
  return [...groups.values()].map(list => {
    const sum = (n: (c: PackageChange) => number) => list.reduce((s, c) => s + n(c), 0), told = list.length > 1 ? sums.find(q => q.folder === list[0].within) : undefined;
    const row = { moved: told?.moved ?? sum(c => c.moved), added: told?.added ?? sum(c => c.added), removed: told?.removed ?? sum(c => c.removed) };
    return { ...(list[0].within ? { within: list[0].within } : {}), changes: list, ...row, small: size(row) < SMALL };
  }).sort((a, b) => size(b) - size(a));
}
/** What a row of several changes says: the package and how many of each kind. */
export const packageRowSentence = (r: PackageRow) => tx('inPackage', {
  before: listed([{ folder: r.within ?? '', files: 0 }]), after: PACKAGE_KINDS.map(k => ({ k, n: r.changes.filter(c => c.kind === k).length })).filter(x => x.n).map(({ k, n }) => tx(`${k}N`, { n })).join(', '),
});
