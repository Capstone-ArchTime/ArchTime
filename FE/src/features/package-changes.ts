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
  moved: '{n} moved', plus: '{n} new', minus: '{n} deleted', root: 'the root folder', and: ' and ', more: '{n} more',
}, {
  added: '{after} là package mới.', assembled: '{after} được gom từ các tệp vốn nằm ở nơi khác.', removed: '{before} không còn: các tệp của nó đã bị xoá.',
  dissolved: '{before} không còn: các tệp của nó chuyển sang nhiều nơi khác.', renamed: '{before} chuyển thành {after}.', split: '{before} được tách thành {after}.',
  merged: '{before} được gộp vào {after}.', restructured: 'Các tệp của {before} được chia lại cho {after}.',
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
  moved: number;
  added: number;
  removed: number;
}
export interface PackageChangesResult {
  depth: number;
  packages: { before: number; after: number };
  /** Who paired the moved files: Git, by their content, or ArchTime, by their unique names. */
  moveSource: 'git' | 'names';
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
    changes: r.changes.filter(c => PACKAGE_KINDS.includes(c?.kind)).map(c => ({
      kind: c.kind, before: sides(c.before), after: sides(c.after), ...(typeof c.reason === 'string' ? { reason: c.reason } : {}), moved: num(c.moved), added: num(c.added), removed: num(c.removed),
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

/** The change in one sentence, and the files behind it. */
export const packageSentence = (c: PackageChange) =>
  tx(c.kind === 'added' && c.reason === 'assembled' ? 'assembled' : c.kind === 'removed' && c.reason === 'dissolved' ? 'dissolved' : c.kind, { before: names(c.before), after: names(c.after) });
export const packageEvidence = (c: PackageChange) =>
  [c.moved && tx('moved', { n: c.moved }), c.added && tx('plus', { n: c.added }), c.removed && tx('minus', { n: c.removed })].filter(Boolean).join(' · ');
