import { apiRequest } from '../api/client.ts';
import { defineMessages, message } from '../i18n/define.ts';
import type { Params } from '../i18n/index.ts';
import type { ChangeKind } from './component-matching.ts';

// What changed between two revisions in packages: the folders of the repository, three levels deep (BE: GET
// /projects/:id/architecture/packages). It needs no components and shows what is too small to move a component.

const TEXT = defineMessages({
  added: '{after} is new.', assembled: '{after} was put together from files that were elsewhere.', removed: '{before} is gone: its files were deleted.',
  dissolved: '{before} is gone: its files went to several other places.', renamed: '{before} moved to {after}.', split: '{before} was split into {after}.',
  merged: '{before} were merged into {after}.', restructured: 'Files of {before} were spread over {after}.',
  addedIn: '{after} now has source files directly in it.', removedIn: '{before} no longer has source files directly in it.', renamedIn: 'Files of {before} moved to {after}.',
  assembledFew: '{after} is new; {n} of its files came from elsewhere.', dissolvedFew: '{before} is gone: most of its files were deleted, {n} moved elsewhere.',
  mostDeleted: 'Files of {before} are now in {after}; more were deleted than moved.', replaced: 'At least half of the files in {after} were replaced.',
  moved: '{n} moved', plus: '{n} new', minus: '{n} deleted', root: 'the root folder', and: ' and ', more: '{n} more',
}, {
  added: '{after} là package mới.', assembled: '{after} được gom từ các tệp vốn nằm ở nơi khác.', removed: '{before} không còn: các tệp của nó đã bị xoá.',
  dissolved: '{before} không còn: các tệp của nó chuyển sang nhiều nơi khác.', renamed: '{before} chuyển thành {after}.', split: '{before} được tách thành {after}.',
  merged: '{before} được gộp vào {after}.', restructured: 'Các tệp của {before} được chia lại cho {after}.',
  addedIn: '{after} nay có tệp mã nguồn nằm ngay trong đó.', removedIn: '{before} không còn tệp mã nguồn nào nằm ngay trong đó.', renamedIn: 'Các tệp của {before} chuyển sang {after}.',
  assembledFew: '{after} là package mới; {n} tệp trong đó chuyển từ nơi khác đến.', dissolvedFew: '{before} không còn: phần lớn tệp của nó đã bị xoá, {n} tệp chuyển sang nơi khác.',
  mostDeleted: 'Các tệp của {before} nay nằm trong {after}; số tệp bị xoá nhiều hơn số tệp chuyển chỗ.', replaced: 'Ít nhất một nửa số tệp trong {after} đã được thay bằng tệp khác.',
  moved: '{n} tệp chuyển chỗ', plus: '{n} tệp mới', minus: '{n} tệp bị xoá', root: 'thư mục gốc', and: ' và ', more: '{n} package khác',
});
const tx = (key: Parameters<typeof message<typeof TEXT.en>>[1], params?: Params) => message(TEXT, key, params);

export type PackageChangeKind = Exclude<ChangeKind, 'kept'>;
export interface PackageSide { folder: string; files: number }
export interface PackageChange {
  kind: PackageChangeKind;
  before: PackageSide[];
  after: PackageSide[];
  reason?: string;
  /** The folder told as new, gone or moved away holds files in the other revision too. Absent from older servers. */
  folderStays?: boolean;
  moved: number;
  added: number;
  removed: number;
}
export interface PackageChangesResult {
  depth: number;
  packages: { before: number; after: number };
  /** Who paired the moved files: Git, by their content, or ArchTime, by their unique names. */
  moveSource: 'git' | 'names';
  /** False when the two revisions were mined by versions that may not have read the same files. True for older servers, which do not say. */
  sameFiles: boolean;
  /** Largest first. */
  changes: PackageChange[];
}

export const PACKAGE_KINDS: readonly PackageChangeKind[] = ['added', 'removed', 'renamed', 'split', 'merged', 'restructured'];

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const sides = (v: unknown): PackageSide[] => (Array.isArray(v) ? v : []).filter(s => typeof s?.folder === 'string').map(s => ({ folder: s.folder, files: num(s.files) }));

/** The answer, keeping only well-formed changes. */
export function parsePackageChanges(raw: unknown): PackageChangesResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  if (!Array.isArray(r.changes)) throw new Error('The server returned an invalid list of package changes.');
  return {
    depth: num(r.depth) || 3, packages: { before: num(r.packages?.before), after: num(r.packages?.after) }, moveSource: r.moveSource === 'git' ? 'git' : 'names',
    sameFiles: r.extraction?.sameFiles !== false,
    changes: r.changes.filter(c => PACKAGE_KINDS.includes(c?.kind)).map(c => ({
      kind: c.kind, before: sides(c.before), after: sides(c.after), ...(typeof c.reason === 'string' ? { reason: c.reason } : {}), ...(c.folderStays === true ? { folderStays: true } : {}), moved: num(c.moved), added: num(c.added), removed: num(c.removed),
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

/** What the change is told as: a folder that is still there is neither new nor gone, and files that are mostly new or deleted did not move. */
const sentenceOf = (c: PackageChange) => {
  if (c.kind === 'added') return c.folderStays ? 'addedIn' : c.reason !== 'assembled' ? 'added' : c.added > c.moved ? 'assembledFew' : 'assembled';
  if (c.kind === 'removed') return c.folderStays ? 'removedIn' : c.reason !== 'dissolved' ? 'removed' : c.removed > c.moved ? 'dissolvedFew' : 'dissolved';
  if ((c.kind === 'renamed' || c.kind === 'merged') && c.removed > c.moved) return 'mostDeleted';
  if (c.kind === 'renamed' && c.folderStays) return 'renamedIn';
  return c.reason === 'replaced' ? 'replaced' : c.kind;
};

/** The change in one sentence, and the files behind it. */
export const packageSentence = (c: PackageChange) => tx(sentenceOf(c), { before: names(c.before), after: names(c.after), n: c.moved });
export const packageEvidence = (c: PackageChange) =>
  [c.moved && tx('moved', { n: c.moved }), c.added && tx('plus', { n: c.added }), c.removed && tx('minus', { n: c.removed })].filter(Boolean).join(' · ');
