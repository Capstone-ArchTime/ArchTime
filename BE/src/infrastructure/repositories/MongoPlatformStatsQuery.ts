import { UserStatus } from "../../domain/entities/User.js";
import { JobStatus } from "../../domain/entities/MiningJob.js";
import type { IPlatformStatsQuery, PlatformCounts } from "../../domain/interfaces/IPlatformStatsQuery.js";
import { MiningJobModel } from "../database/models/MiningJobModel.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { UserModel } from "../database/models/UserModel.js";

export class MongoPlatformStatsQuery implements IPlatformStatsQuery {
  async counts(): Promise<PlatformCounts> {
    const statuses = [JobStatus.QUEUED, JobStatus.RUNNING, JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.CANCELLED];
    const [projects, users, activeUsers, suspendedUsers, snapshots, ...jobCounts] = await Promise.all([
      ProjectModel.countDocuments(),
      UserModel.countDocuments(),
      UserModel.countDocuments({ status: UserStatus.ACTIVE }),
      UserModel.countDocuments({ status: UserStatus.SUSPENDED }),
      SnapshotModel.countDocuments(),
      ...statuses.map((status) => MiningJobModel.countDocuments({ status })),
    ]);
    const jobs = Object.fromEntries(statuses.map((s, i) => [s, jobCounts[i]])) as Record<JobStatus, number>;
    return { projects, users, activeUsers, suspendedUsers, snapshots, jobs };
  }
}
