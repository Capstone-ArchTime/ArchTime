import type { IEvidenceRepository } from "../../domain/interfaces/IEvidenceRepository.js";
import { EvidenceModel } from "../database/models/EvidenceModel.js";

export class MongoEvidenceRepository implements IEvidenceRepository {
  async findPage(projectId: string, skip: number, limit: number): Promise<{ items: Record<string, unknown>[]; total: number }> {
    const [docs, total] = await Promise.all([
      EvidenceModel.find({ projectId }).sort({ date: -1 }).skip(skip).limit(limit).lean(),
      EvidenceModel.countDocuments({ projectId }),
    ]);
    return { items: docs.map((e) => ({ ...e, id: String(e._id), _id: undefined })), total };
  }
}
