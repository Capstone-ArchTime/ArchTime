import type { MiningPace, MiningResources } from './mining-api.ts';

// What to say before a mining job starts: how many commits, about how long, and what may get in the way. Only from what
// the server measured or told: with no pace there is no time, never a guess.

/** From this many commits on, the job is asked about first: it holds the machine for a while. */
export const LARGE_JOB = 500;
/** Below these the server may stop the job half way (what was saved is kept). */
export const LOW_MEMORY_MB = 1024;
export const LOW_DISK_MB = 2048;

export type PlanWarning = 'large' | 'memory' | 'disk' | 'busy';
export interface MiningPlan { commits: number; /** Lowest and highest expected seconds; null when nothing was measured. */ seconds: { low: number; high: number } | null; warnings: PlanWarning[]; ask: boolean }

/** A pace from few commits says little: the span is wider then. */
function spanOf(commits: number, pace: MiningPace | null): MiningPlan['seconds'] {
  if (!pace || commits <= 0) return null;
  const middle = commits * pace.secondsPerCommit, spread = pace.commits >= 100 ? 1.5 : 2.5;
  return { low: middle / spread, high: middle * spread };
}

export function planMining(commits: number, pace: MiningPace | null, resources: MiningResources | null): MiningPlan {
  const warnings: PlanWarning[] = [];
  if (commits >= LARGE_JOB) warnings.push('large');
  if (commits > 0 && resources) {
    if (resources.freeMemoryMb !== undefined && resources.freeMemoryMb < LOW_MEMORY_MB) warnings.push('memory');
    if (resources.freeDiskMb !== undefined && resources.freeDiskMb < LOW_DISK_MB) warnings.push('disk');
    if (resources.otherJobs) warnings.push('busy');
  }
  return { commits, seconds: spanOf(commits, pace), warnings, ask: warnings.some(w => w !== 'busy') };
}

/** Seconds left of a running job from its own speed; null until enough of it is done to tell. */
export function secondsLeft(job: { processed: number; total: number }, seen: { at: number; processed: number } | null, now: number): number | null {
  if (!seen || job.processed - seen.processed < 5 || now - seen.at < 5_000 || job.total <= job.processed) return null;
  return ((now - seen.at) / 1000 / (job.processed - seen.processed)) * (job.total - job.processed);
}

/** A duration in the largest unit that fits, rounded so that it does not look exact: 40 seconds, 12 minutes, 3 hours. */
export function roughly(seconds: number): { unit: 'seconds' | 'minutes' | 'hours'; n: number } {
  if (seconds < 55) return { unit: 'seconds', n: Math.max(5, Math.ceil(seconds / 5) * 5) };
  const minutes = seconds / 60;
  if (minutes < 90) return { unit: 'minutes', n: minutes < 10 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5 };
  return { unit: 'hours', n: Math.round(minutes / 30) / 2 };
}
