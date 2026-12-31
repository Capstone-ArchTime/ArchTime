import mongoose from "mongoose";
import { toCredits } from "../../domain/billing/billing.js";
import { UserStatus } from "../../domain/entities/User.js";
import { JobKind, JobStatus } from "../../domain/entities/MiningJob.js";
import type { IPlatformStatsQuery, JobIssue, PlatformCounts } from "../../domain/interfaces/IPlatformStatsQuery.js";
import { AiCreditService } from "../services/AiCreditService.js";
import { LlmRunModel } from "../database/models/LlmRunModel.js";
import { MiningJobModel } from "../database/models/MiningJobModel.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { UserModel } from "../database/models/UserModel.js";

const connected = () => mongoose.connection.readyState === 1;
/** A later scan or mining run shows that the repository works again, whichever of them failed. */
const REPOSITORY = new Set<string>([JobKind.SCAN, JobKind.MINE, JobKind.WATCH]);
const sortOf = (j: { projectId: string; kind: string }) => `${j.projectId}|${REPOSITORY.has(j.kind) ? "repository" : j.kind}`;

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

  async jobIssues(stalledBefore: Date, failedSince: Date): Promise<JobIssue[]> {
    if (!connected()) return [];
    const fields = "projectId kind errorCode retryable finishedAt lastProgressAt updatedAt startedAt";
    const [running, failed] = await Promise.all([
      MiningJobModel.find({ status: JobStatus.RUNNING }).select(fields).lean(),
      MiningJobModel.find({ status: JobStatus.FAILED, finishedAt: { $gte: failedSince } }).sort({ finishedAt: -1 }).limit(500).select(fields).lean(),
    ]);
    const done = failed.length ? await MiningJobModel.find({ status: JobStatus.COMPLETED, finishedAt: { $gte: failedSince }, projectId: { $in: [...new Set(failed.map(j => j.projectId))] } }).select("projectId kind finishedAt").lean() : [];
    const lastDone = new Map<string, number>();
    for (const j of done) lastDone.set(sortOf(j), Math.max(lastDone.get(sortOf(j)) ?? 0, new Date(j.finishedAt!).getTime()));

    const found = new Map<string, JobIssue>();
    const add = (issue: JobIssue) => {
      const key = [issue.kind, issue.projectId, issue.jobKind, issue.errorCode].join("|"), same = found.get(key);
      if (same) { same.count++; if (issue.at > same.at) same.at = issue.at; } else found.set(key, issue);
    };
    for (const j of running) {
      const at = new Date(j.lastProgressAt ?? j.updatedAt ?? j.startedAt ?? 0);
      if (at < stalledBefore) add({ kind: "stalled", count: 1, projectId: j.projectId, jobKind: j.kind, at });
    }
    for (const j of failed) {
      const at = new Date(j.finishedAt!);
      if ((lastDone.get(sortOf(j)) ?? 0) > at.getTime()) continue;
      add({ kind: "failed", count: 1, projectId: j.projectId, jobKind: j.kind, errorCode: j.errorCode ?? "other", ...(typeof j.retryable === "boolean" ? { retryable: j.retryable } : {}), at });
    }
    const issues = [...found.values()].sort((a, b) => Number(b.kind === "stalled") - Number(a.kind === "stalled") || b.count - a.count || b.at.getTime() - a.at.getTime()).slice(0, 20);
    const names = new Map((await ProjectModel.find({ _id: { $in: issues.map(i => i.projectId).filter(id => mongoose.isValidObjectId(id)) } }).select("name").lean()).map(p => [String(p._id), p.name]));
    return issues.map(i => ({ ...i, ...(names.has(i.projectId) ? { projectName: names.get(i.projectId)! } : {}) }));
  }

  async aiCreditsSince(since: Date): Promise<number | null> {
    if (!connected()) return null;
    const [rows, settings] = await Promise.all([
      LlmRunModel.aggregate<{ cost: number }>([{ $match: { purpose: "user", createdAt: { $gte: since } } }, { $group: { _id: null, cost: { $sum: { $ifNull: ["$cost.amount", 0] } } } }]),
      AiCreditService.settings(),
    ]);
    return Math.ceil(toCredits(rows[0]?.cost ?? 0, settings) - 1e-9);
  }

  async databaseBytes(): Promise<number | null> {
    if (!connected() || !mongoose.connection.db) return null;
    try {
      const s = await mongoose.connection.db.stats();
      return s.dataSize + s.indexSize;
    } catch { return null; } // the account may not read it
  }
}
