import os from "node:os";
import { buildInfo } from "../../../config/build.js";
import { monthStart, nextMonthStart } from "../../../domain/billing/billing.js";
import { stallLimitMs } from "../../../domain/mining/jobFailure.js";
import { JobStatus } from "../../../domain/entities/MiningJob.js";
import type { IPlatformStatsQuery } from "../../../domain/interfaces/IPlatformStatsQuery.js";

const DAY_MS = 86_400_000;
const MB = 1024 * 1024;

export class GetAdminMetricsUseCase {
  constructor(
    private readonly stats: IPlatformStatsQuery,
    /** The disk the clones are on; null where it cannot be measured. */
    private readonly disk: () => Promise<{ freeBytes: number; totalBytes: number } | null> = async () => null,
    private readonly machine: () => { totalBytes: number; freeBytes: number } = () => ({ totalBytes: os.totalmem(), freeBytes: os.freemem() }),
  ) {}

  async execute(): Promise<Record<string, unknown>> {
    const memory = process.memoryUsage();
    const { totalBytes: totalMem, freeBytes: freeMem } = this.machine();
    const now = new Date();
    const cpus = os.cpus();

    const [counts, disk, jobIssues, credits, databaseBytes] = await Promise.all([
      this.stats.counts(), this.disk(), this.stats.jobIssues(new Date(now.getTime() - stallLimitMs()), new Date(now.getTime() - DAY_MS)),
      this.stats.aiCreditsSince(monthStart(now)), this.stats.databaseBytes(),
    ]);
    // Only what is measured here. The plans of the hosting providers have limits this server cannot see.
    const storageLimit = Number(process.env.MONGODB_STORAGE_LIMIT_MB);
    const quota = [
      ...(credits === null ? [] : [{ kind: "ai-credits", used: credits, limit: null, resetsAt: nextMonthStart(now) }]),
      ...(databaseBytes === null ? [] : [{ kind: "database-storage", used: Math.round(databaseBytes / MB), limit: storageLimit > 0 ? storageLimit : null }]),
    ];
    const totalProjects = counts.projects;
    const totalUsers = counts.users;
    const { activeUsers, suspendedUsers } = counts;
    const totalSnapshots = counts.snapshots;
    const queuedJobs = counts.jobs[JobStatus.QUEUED];
    const runningJobs = counts.jobs[JobStatus.RUNNING];
    const completedJobs = counts.jobs[JobStatus.COMPLETED];
    const failedJobs = counts.jobs[JobStatus.FAILED];
    const cancelledJobs = counts.jobs[JobStatus.CANCELLED];

    return {
      system: {
        platform: os.platform(),
        arch: os.arch(),
        nodeVersion: process.version,
        uptimeSeconds: Math.floor(process.uptime()),
        cpuCount: cpus.length,
        cpuModel: cpus[0]?.model || "unknown",
        memory: {
          totalBytes: totalMem,
          freeBytes: freeMem,
          usedBytes: totalMem - freeMem,
          processHeapUsedBytes: memory.heapUsed,
          processHeapTotalBytes: memory.heapTotal,
        },
      },
      stats: {
        projects: {
          total: totalProjects,
        },
        users: {
          total: totalUsers,
          active: activeUsers,
          suspended: suspendedUsers,
        },
        snapshots: {
          total: totalSnapshots,
        },
        jobs: {
          queued: queuedJobs,
          running: runningJobs,
          completed: completedJobs,
          failed: failedJobs,
          cancelled: cancelledJobs,
          total: queuedJobs + runningJobs + completedJobs + failedJobs + cancelledJobs,
        },
      },
      build: buildInfo(),
      process: { uptimeSeconds: Math.floor(process.uptime()), rssBytes: memory.rss },
      disk,
      quota,
      jobIssues,
      timestamp: now,
    };
  }
}
