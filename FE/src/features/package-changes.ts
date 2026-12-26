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
  renamed: '{before} moved to {after}.', renamedIn: 'Files of {before} moved to {after}.', split: '{before} was split into {after}.', splitOff: '{after} was split off from {before}.',
  merged: '{before} were merged into {after}.', mergedOne: '{before} was merged into {after}.', nowIn: 'Files of {before} are now in {after}.', replaced: 'At least half of the files in {after} were replaced.', replacedDirect: 'At least half of the files directly in {after} were replaced.',
  inPackage: 'Inside {before}: {after}.', addedN: '{n} added', removedN: '{n} removed', renamedN: '{n} moved', splitN: '{n} split', mergedN: '{n} merged', restructuredN: '{n} replaced',
  moved: '{n} moved', plus: '{n} new', minus: '{n} deleted', root: 'the root folder', and: ' and ', more: '{n} more', holds: 'Folders in it: {after}',
}, {
  added: '{after} là thư mục mới.', assembled: '{after} được gom từ các tệp vốn nằm ở nơi khác.', assembledFew: '{after} là thư mục mới; {n} tệp trong đó chuyển từ nơi khác đến.',
  removed: '{before} không còn: các tệp của nó đã bị xoá.', dissolved: '{before} không còn: phần lớn tệp của nó đã bị xoá, {n} tệp chuyển sang nơi khác.', dissolvedTo: '{before} không còn: phần lớn tệp của nó đã bị xoá, số khác chuyển sang {after}.',
  renamed: '{before} chuyển thành {after}.', renamedIn: 'Có tệp của {before} chuyển sang {after}.', split: '{before} được tách thành {after}.', splitOff: '{after} được tách ra từ {before}.',
  merged: '{before} được gộp vào {after}.', mergedOne: '{before} được gộp vào {after}.', nowIn: 'Các tệp của {before} nay nằm trong {after}.', replaced: 'Ít nhất một nửa số tệp trong {after} đã được thay bằng tệp khác.', replacedDirect: 'Ít nhất một nửa số tệp nằm ngay trong {after} đã được thay bằng tệp khác.',
  inPackage: 'Bên trong {before}: {after}.', addedN: '{n} thư mục mới', removedN: '{n} thư mục bị xoá', renamedN: '{n} lần chuyển chỗ', splitN: '{n} lần tách', mergedN: '{n} lần gộp', restructuredN: '{n} thư mục thay tệp',
  moved: '{n} tệp chuyển chỗ', plus: '{n} tệp mới', minus: '{n} tệp bị xoá', root: 'thư mục gốc', and: ' và ', more: '{n} thư mục khác', holds: 'Các thư mục bên trong: {after}',
});
const tx = (key: Parameters<typeof message<typeof TEXT.en>>[1], params?: Params) => message(TEXT, key, params);

export type PackageChangeKind = Exclude<ChangeKind, 'kept'>;
/** `inside`: the largest folders in it (by their path in it), of `insideTotal`; only for a folder told as new, gone or moved. */
export interface PackageSide { folder: string; files: number; inside?: { folder: string; files: number }[]; insideTotal?: number }
export interface PackageChange {
  kind: PackageChangeKind;
  before: PackageSide[];
  after: PackageSide[];
  reason?: string;
  /** Moved, merged or split: the earlier folder still holds files, or some of its files went elsewhere. */
  folderStays?: boolean;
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
}

export const PACKAGE_KINDS: readonly PackageChangeKind[] = ['added', 'removed', 'renamed', 'split', 'merged', 'restructured'];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const sides = (v: unknown): PackageSide[] => (Array.isArray(v) ? v : []).filter(s => typeof s?.folder === 'string').map(s => {
  const inside = sides(s.inside);
  return { folder: s.folder, files: num(s.files), ...(inside.length ? { inside, insideTotal: Math.max(num(s.insideTotal), inside.length) } : {}) };
});

/** The answer, keeping only well-formed changes. */
export function parsePackageChanges(raw: unknown): PackageChangesResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  if (!Array.isArray(r.changes)) throw new Error('The server returned an invalid list of package changes.');
  return {
    depth: num(r.depth) || 3, packages: { before: num(r.packages?.before), after: num(r.packages?.after) }, moveSource: r.moveSource === 'git' ? 'git' : 'names',
    sameFiles: r.extraction?.sameFiles !== false,
    changes: r.changes.filter(c => PACKAGE_KINDS.includes(c?.kind)).map(c => ({
      kind: c.kind, before: sides(c.before), after: sides(c.after), ...(typeof c.reason === 'string' ? { reason: c.reason } : {}), ...(c.folderStays === true ? { folderStays: true } : {}), ...(c.direct === true ? { direct: true } : {}), ...(typeof c.within === 'string' && c.within ? { within: c.within } : {}), moved: num(c.moved), added: num(c.added), removed: num(c.removed),
    })),
  };
}

export async function getPackageChanges(projectId: string, baseId: string, targetId: string, signal?: AbortSignal): Promise<PackageChangesResult> {
  const qs = new URLSearchParams({ baseId, targetId });
  return parsePackageChanges((await apiRequest<{ data?: unknown }>(`/projects/${encodeURIComponent(projectId)}/architecture/packages?${qs}`, { signal }))?.data);
}

const NAMED = 4;
const names = (list: PackageSide[]) => {
  const shown = list.slice(0, list.length > NAMED + 1 ? NAMED : list.length).map(p => (p.folder === '(root)' ? tx('root') : p.folder));
  if (list.length > shown.length) shown.push(tx('more', { n: list.length - shown.length }));
  return shown.length <= 1 ? shown.join('') : `${shown.slice(0, -1).join(', ')}${tx('and')}${shown[shown.length - 1]}`;
};

/** The later folders that were not told as the earlier one: what a folder that is still there was split into. */
const others = (c: PackageChange) => c.after.filter(p => !c.before.some(q => q.folder === p.folder));
const splitOff = (c: PackageChange) => c.kind === 'split' && others(c).length < c.after.length;
const sentenceOf = (c: PackageChange) => {
  if (c.kind === 'added') return !c.moved ? 'added' : c.added > c.moved ? 'assembledFew' : 'assembled';
  if (c.kind === 'removed') return !c.moved ? 'removed' : c.after.length ? 'dissolvedTo' : 'dissolved';
  if (c.kind === 'restructured') return c.direct ? 'replacedDirect' : 'replaced';
  if (splitOff(c)) return 'splitOff';
  if (c.kind === 'renamed') return c.folderStays ? 'renamedIn' : 'renamed';
  return c.folderStays ? 'nowIn' : c.kind === 'merged' && c.before.length === 1 ? 'mergedOne' : c.kind;
};

/** The change in one sentence, and the files behind it. */
export const packageSentence = (c: PackageChange) => tx(sentenceOf(c), { before: names(c.before), after: names(splitOff(c) ? others(c) : c.after), n: c.moved });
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
/** Fewer files than this behind a row: told after the others, when all are asked for (BE: EVIDENCE_RULE.minPartFiles). */
const SMALL = 3;

/** The changes inside one package stand together, so that the changes of whole packages are not lost between them. Largest first. */
export function packageRows(changes: PackageChange[]): PackageRow[] {
  const groups = new Map<string, PackageChange[]>();
  changes.forEach((c, i) => { const key = c.within ?? `\u0000${i}`, group = groups.get(key); if (group) group.push(c); else groups.set(key, [c]); });
  const size = (r: Pick<PackageChange, 'moved' | 'added' | 'removed'>) => r.moved + r.added + r.removed;
  return [...groups.values()].map(list => {
    const sum = (n: (c: PackageChange) => number) => list.reduce((s, c) => s + n(c), 0), row = { moved: sum(c => c.moved), added: sum(c => c.added), removed: sum(c => c.removed) };
    return { ...(list[0].within ? { within: list[0].within } : {}), changes: list, ...row, small: size(row) < SMALL };
  }).sort((a, b) => size(b) - size(a));
}
/** What a row of several changes says: the package and how many of each kind. */
export const packageRowSentence = (r: PackageRow) => tx('inPackage', {
  before: names([{ folder: r.within ?? '', files: 0 }]), after: PACKAGE_KINDS.map(k => ({ k, n: r.changes.filter(c => c.kind === k).length })).filter(x => x.n).map(({ k, n }) => tx(`${k}N`, { n })).join(', '),
});
