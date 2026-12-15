import mongoose from "mongoose";
import type { BenchmarkTarget, IAiBenchmarkTargets } from "../../domain/interfaces/IAiBenchmarkTargets.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";

export class MongoAiBenchmarkTargets implements IAiBenchmarkTargets {
  async targets(): Promise<BenchmarkTarget[]> {
    const projects = await ProjectModel.find({}, { name: 1 }).sort({ updatedAt: -1 }).limit(100).lean();
    const snapshots = await SnapshotModel.aggregate([
      { $match: { projectId: { $in: projects.map(p => String(p._id)) } } },
      { $sort: { date: -1 } },
      { $group: { _id: "$projectId", snapshots: { $push: { id: { $toString: "$_id" }, hash: "$hash", title: "$title", date: "$date", files: { $size: { $ifNull: ["$nodes", []] } } } } } },
      { $project: { snapshots: { $slice: ["$snapshots", 15] } } },
    ]);
    const byProject = new Map(snapshots.map(s => [String(s._id), s.snapshots]));
    return projects.map(p => ({ id: String(p._id), name: (p as any).name, snapshots: byProject.get(String(p._id)) ?? [] })).filter(p => p.snapshots.length);
  }

  async projectNames(projectIds: string[]): Promise<Map<string, string>> {
    const projects = await ProjectModel.find({ _id: { $in: projectIds.filter(id => mongoose.isValidObjectId(id)) } }, { name: 1 }).lean();
    return new Map(projects.map(p => [String(p._id), (p as any).name]));
  }

  async snapshotInProject(snapshotId: string, projectId: string): Promise<boolean> {
    return Boolean(await SnapshotModel.exists({ _id: snapshotId, projectId }));
  }
}
