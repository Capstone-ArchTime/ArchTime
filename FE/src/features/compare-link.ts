// The address of a comparison, so that the page it leads to is about the same two snapshots and the same level.
//
// The level is `container`, and it can be meant in three ways: not in the address, the page may suggest one; there and
// empty, the whole system; an id, inside that application. An old link without it keeps its meaning.
import { projectHref } from './project-routes.ts';

export interface CompareAt {
  view?: 'c4' | 'timeline' | 'overview';
  /** Snapshot ids, never short hashes. */
  base?: string; target?: string;
  /** undefined: not said. '': the whole system. */
  level?: string;
  layout?: string; change?: string; look?: string; show?: string;
}
export function compareHref(projectId: string, { level, ...at }: CompareAt): string {
  const q = new URLSearchParams();
  for (const key of ['view', 'look', 'base', 'target'] as const) if (at[key]) q.set(key, at[key]!);
  if (level !== undefined) q.set('container', level);
  for (const key of ['layout', 'change', 'show'] as const) if (at[key]) q.set(key, at[key]!);
  return projectHref(projectId, '/compare', q);
}

/**
 * From the page by file back to the drawing, for the pair that page is about now. The level and the layout go along; the
 * change that was looked at only when it is still the same pair, for in another one it would be another change.
 */
export function backToDrawing(projectId: string, address: URLSearchParams, base: string | undefined, target: string | undefined): string {
  const said = (key: string) => address.get(key) ?? undefined;
  const same = !!base && base === said('base') && target === said('target');
  return compareHref(projectId, { view: 'c4', base, target, level: said('container'), layout: said('layout'), change: same ? said('change') : undefined });
}

/** The address of the page by file after another pair was compared there: what was looked at in the pair before is dropped. */
export function withPair(address: URLSearchParams, base: string, target: string): URLSearchParams {
  const next = new URLSearchParams(address);
  if (next.get('base') !== base || next.get('target') !== target) next.delete('change');
  next.set('view', 'overview'); next.set('base', base); next.set('target', target);
  return next;
}
