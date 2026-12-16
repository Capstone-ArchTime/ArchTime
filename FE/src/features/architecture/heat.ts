import { countHotspots } from './hotspots.ts';
import type { ComponentHotspot, HotspotLevel } from './hotspots.ts';
import type { ArchitectureView } from './types.ts';

/**
 * Hotspots on the architecture page: how often each drawn component changed in the days before the snapshot. The server
 * sends the snapshot's files each commit of the window changed (GET /onboarding/changes); the page counts them on the
 * components it draws with the rule "Where to start" uses (hotspots.ts), so the two never disagree on the same grouping.
 */
export interface SnapshotChanges {
  snapshot: { id: string; hash: string; date: string };
  window: { from: string; to: string; days: number };
  files: string[];
  /** One entry per commit, newest first: indexes into `files`. */
  changes: number[][];
  truncated: boolean;
  unavailable?: 'no-clone' | 'git-failed';
}

export interface ComponentHeat {
  window: SnapshotChanges['window'];
  /** Commits of the window that changed at least one drawn file. */
  commits: number;
  truncated: boolean;
  /** Per component id; every drawn component has one. */
  components: Record<string, ComponentHotspot>;
}

/** The answer of GET /onboarding/changes, checked; throws when it is not one. */
export function parseSnapshotChanges(value: unknown): SnapshotChanges {
  const v = value as Partial<SnapshotChanges> | null | undefined;
  const window = v?.window;
  if (!v || !v.snapshot || typeof v.snapshot.id !== 'string' || !window || typeof window.from !== 'string' || typeof window.to !== 'string' || typeof window.days !== 'number'
    || !Array.isArray(v.files) || !v.files.every(f => typeof f === 'string') || !Array.isArray(v.changes)) {
    throw new Error('The server returned an invalid list of changed files.');
  }
  const count = v.files.length;
  const changes = v.changes.map(ids => (Array.isArray(ids) ? ids.filter(i => Number.isInteger(i) && i >= 0 && i < count) : []));
  return {
    snapshot: { id: v.snapshot.id, hash: String(v.snapshot.hash ?? ''), date: String(v.snapshot.date ?? '') },
    window: { from: window.from, to: window.to, days: window.days },
    files: v.files, changes, truncated: v.truncated === true,
    ...(v.unavailable === 'no-clone' || v.unavailable === 'git-failed' ? { unavailable: v.unavailable } : {}),
  };
}

/** The level and commits of each component of `view`, from its files (the classes' paths) and the changed files. */
export function componentHeat(view: ArchitectureView, changes: SnapshotChanges): ComponentHeat {
  const files = new Map<string, string[]>(view.components.map(c => [c.id, []]));
  for (const cls of view.classes) files.get(cls.componentId)?.push(cls.path || cls.id);
  const counted = countHotspots(
    view.components.map(c => ({ id: c.id, name: c.name, files: files.get(c.id) ?? [] })),
    changes.changes.map(ids => ids.map(i => changes.files[i])),
  );
  return {
    window: changes.window, commits: counted.commits, truncated: changes.truncated,
    components: Object.fromEntries(counted.components.map(c => [c.componentId, c])),
  };
}

/** Colours of the three levels, readable on the viewer's dark and light cards. */
export const HEAT_COLOR: Record<'dark' | 'light', Record<HotspotLevel, string>> = {
  dark: { hot: '#f97316', active: '#f59e0b', stable: '#64748b' },
  light: { hot: '#c2410c', active: '#b45309', stable: '#64748b' },
};
export const HEAT_LEVELS: readonly HotspotLevel[] = ['hot', 'active', 'stable'];
