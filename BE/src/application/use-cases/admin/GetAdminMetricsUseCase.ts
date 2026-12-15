import os from "node:os";
import { JobStatus } from "../../../domain/entities/MiningJob.js";
import type { IPlatformStatsQuery } from "../../../domain/interfaces/IPlatformStatsQuery.js";

export class GetAdminMetricsUseCase {
  constructor(private readonly stats: IPlatformStatsQuery) {}

  async execute(): Promise<Record<string, unknown>> {
    const memory = process.memoryUsage();
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const cpus = os.cpus();

    const counts = await this.stats.counts();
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
      timestamp: new Date(),
    };
  }
}
