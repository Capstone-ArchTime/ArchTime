// What to know before a mining job starts, from what was measured here and nothing else: no measurement, no time.

export interface FinishedRun { processed: number; startedAt?: Date | null; analysisStartedAt?: Date | null; finishedAt?: Date | null }
export interface MiningPace { secondsPerCommit: number; commits: number }

/** Fewer commits than this say nothing about the next ones. */
const LEAST_COMMITS = 5;

/** The time per commit over the workspace's last runs, clone and fetch left out where the run says when reading began. */
export function paceOf(runs: readonly FinishedRun[]): MiningPace | null {
  let commits = 0, ms = 0;
  for (const run of runs) {
    const from = run.analysisStartedAt ?? run.startedAt, to = run.finishedAt;
    if (!from || !to || run.processed <= 0) continue;
    const took = new Date(to).getTime() - new Date(from).getTime();
    if (!(took > 0)) continue;
    commits += run.processed;
    ms += took;
  }
  return commits >= LEAST_COMMITS ? { secondsPerCommit: Math.round(ms / commits) / 1000, commits } : null;
}

export const LARGE_JOB = 500;
export const LOW_MEMORY_MB = 1024;
export const LOW_DISK_MB = 2048;

export interface MachineRoom { freeMemoryMb: number | null; freeDiskMb: number | null; otherJobs: number }
export type ForecastWarning = { code: "many-commits" | "low-disk" | "low-memory" | "queue"; text: string };

export function forecast(commits: number, pace: MiningPace | null, room: MachineRoom): { seconds: number | null; large: boolean; warnings: ForecastWarning[] } {
  const warnings: ForecastWarning[] = [];
  const large = commits >= LARGE_JOB;
  if (large) warnings.push({ code: "many-commits", text: `${commits} commits will be read. The job can be stopped at any time; what was mined is kept.` });
  if (commits > 0) {
    if (room.freeDiskMb !== null && room.freeDiskMb < LOW_DISK_MB) warnings.push({ code: "low-disk", text: `The server has ${room.freeDiskMb} MB of disk space left.` });
    if (room.freeMemoryMb !== null && room.freeMemoryMb < LOW_MEMORY_MB) warnings.push({ code: "low-memory", text: `The server has ${room.freeMemoryMb} MB of memory left.` });
    if (room.otherJobs > 0) warnings.push({ code: "queue", text: `${room.otherJobs} other job${room.otherJobs === 1 ? " is" : "s are"} queued or running; this one may wait.` });
  }
  return { seconds: pace && commits > 0 ? Math.round(commits * pace.secondsPerCommit) : null, large, warnings };
}
