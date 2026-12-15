import type { IMiningJobRepository, MiningJobFilter } from "../../domain/interfaces/IMiningJobRepository.js";
import { MiningJobModel } from "../database/models/MiningJobModel.js";

export class MongoMiningJobRepository implements IMiningJobRepository {
  async findById(jobId: string): Promise<(Record<string, unknown> & { projectId: string; status: string }) | null> {
    const job = await MiningJobModel.findById(jobId);
    return job ? job.toJSON() as Record<string, unknown> & { projectId: string; status: string } : null;
  }

  async projectOf(jobId: string): Promise<string | null> {
    const job = await MiningJobModel.findById(jobId).select("projectId").lean();
    return job ? String(job.projectId) : null;
  }

  async findPage(filter: MiningJobFilter, skip: number, limit: number): Promise<{ items: Record<string, unknown>[]; total: number }> {
    const query: Record<string, unknown> = filter.projectIds ? { projectId: { $in: filter.projectIds } } : {};
    const [docs, total] = await Promise.all([
      MiningJobModel.find(query)
        .populate("projectId", "name")
        // The monitor shows who asked for the job, not their account id.
        .populate("requestedBy", "name")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      MiningJobModel.countDocuments(query),
    ]);
    return { items: docs.map((j) => ({ ...j, id: String(j._id), _id: undefined })), total };
  }
}
