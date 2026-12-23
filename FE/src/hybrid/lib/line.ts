// The architecture timeline as bars: one per mined commit of the main line, or one per run of them when there are more
// than fit. Heights are the file dependencies a commit added and removed, as mining counted them. A commit that could
// not be compared has no count, which is never drawn as zero.
import type { Step } from '@/features/c4/timeline';
import type { MonthRow } from '@/features/mining-coverage';

export interface Bar {
  /** First and last index in the line it stands for (equal: one commit). */
  from: number;
  to: number;
  added: number;
  removed: number;
  /** How many of its commits have a count. None: the size of the change is not known. */
  counted: number;
  /** A release tag or a milestone among them. */
  marks: string[];
}

export const changeOf = (s: Pick<Step, 'baseline' | 'resolvedAdded' | 'resolvedRemoved'>): { added: number; removed: number } | null =>
  s.baseline && typeof s.resolvedAdded === 'number' && typeof s.resolvedRemoved === 'number' ? { added: s.resolvedAdded, removed: s.resolvedRemoved } : null;

const marksOf = (s: Step) => [...new Set([...(s.tags ?? []), ...(s.milestone ? [s.milestone.label] : [])].filter(Boolean))];

/** The line cut into at most `max` bars of equal numbers of commits, in order. Every commit is in exactly one bar. */
export function barsOf(line: readonly Step[], max: number): Bar[] {
  const n = line.length, bins = Math.min(n, Math.max(1, Math.floor(max)));
  const out: Bar[] = [];
  for (let b = 0; b < bins; b++) {
    const from = Math.floor(b * n / bins), to = Math.floor((b + 1) * n / bins) - 1;
    const bar: Bar = { from, to, added: 0, removed: 0, counted: 0, marks: [] };
    for (let i = from; i <= to; i++) {
      const c = changeOf(line[i]);
      if (c) { bar.added += c.added; bar.removed += c.removed; bar.counted++; }
      bar.marks.push(...marksOf(line[i]));
    }
    out.push(bar);
  }
  return out;
}

export const barAt = (bars: readonly Bar[], index: number) => bars.findIndex(b => index >= b.from && index <= b.to);

/** 0..1 on a square-root scale, so a commit of 3 dependencies still shows beside one of 300. */
export const heightOf = (bar: Pick<Bar, 'added' | 'removed'>, max: number) => (max > 0 ? Math.sqrt((bar.added + bar.removed) / max) : 0);

/** Where a new day (or month, on a long line) begins, kept at least `gap` bars apart so the labels do not collide. */
export function ticksOf(line: readonly Pick<Step, 'date'>[], bars: readonly Bar[], gap: number): { bar: number; date: string; unit: 'day' | 'month' }[] {
  if (!line.length) return [];
  const span = Date.parse(line[line.length - 1].date) - Date.parse(line[0].date);
  const unit = span > 75 * 86_400_000 ? 'month' : 'day';
  const key = (d: string) => new Date(d).toISOString().slice(0, unit === 'month' ? 7 : 10);
  const out: { bar: number; date: string; unit: 'day' | 'month' }[] = [];
  let last = '';
  bars.forEach((b, i) => {
    const k = key(line[b.from].date);
    if (k === last) return;
    if (!out.length || i - out[out.length - 1].bar >= gap) { out.push({ bar: i, date: line[b.from].date, unit }); last = k; }
  });
  return out;
}

/**
 * Every commit of the main line from `a` to `b` is mined: their place on it (timelineIndex) counts the unmined ones too.
 * Then the commits the months' upper bound (unminedBetween) counts are those of merged branches, and the notice says so.
 */
export const unbroken = (line: readonly Pick<Step, 'timelineIndex'>[], a: number, b: number) =>
  typeof line[a]?.timelineIndex === 'number' && typeof line[b]?.timelineIndex === 'number' && line[b].timelineIndex! - line[a].timelineIndex! === b - a;

export interface Gap { from: string; to: string; commits: number }
/**
 * The commits of the repository's history that were not mined, before the first mined commit's month. History is counted
 * per month, so that is all that can be placed: what is missing inside a mined month is said as a number, not drawn.
 */
export function gapBefore(rows: readonly MonthRow[], firstMined: string | undefined): Gap | null {
  if (!firstMined) return null;
  const month = firstMined.slice(0, 7);
  const before = rows.filter(r => r.month < month && r.total > r.mined);
  return before.length ? { from: before[0].month, to: before[before.length - 1].month, commits: before.reduce((n, r) => n + r.total - r.mined, 0) } : null;
}

/** The latest commit, up to `index`, that changed file dependencies. */
export function lastChange(line: readonly Step[], index: number): Step | undefined {
  for (let i = Math.min(index, line.length - 1); i >= 0; i--) { const c = changeOf(line[i]); if (c && c.added + c.removed > 0) return line[i]; }
  return undefined;
}

/**
 * The commits a replay from `a` to `last` stops at, by index. Every one of them when there are at most `limit`. On a longer
 * way it is cut into equal stretches and each gives the commit that changed the most dependencies (one without a count goes
 * first: how much it changed is not known), so nothing large is stepped over. The last commit is always a stop.
 */
export function playStops(line: readonly Step[], a: number, last: number, limit: number): number[] {
  const n = last - a;
  if (n <= 0) return [];
  if (n <= limit) return Array.from({ length: n }, (_, i) => a + 1 + i);
  const out: number[] = [], size = (i: number) => { const c = changeOf(line[i]); return c ? c.added + c.removed : Infinity; };
  for (let k = 0; k < limit - 1; k++) {
    const from = a + 1 + Math.floor(k * (n - 1) / (limit - 1)), to = a + Math.floor((k + 1) * (n - 1) / (limit - 1));
    let best = from;
    for (let i = from + 1; i <= to; i++) if (size(i) > size(best)) best = i;
    out.push(best);
  }
  return [...out, last];
}
