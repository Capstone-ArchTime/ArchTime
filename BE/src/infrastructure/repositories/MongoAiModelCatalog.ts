import type { IAiModelCatalog, OfferedAiModel } from "../../domain/interfaces/IAiModelCatalog.js";
import { LlmModelModel } from "../database/models/LlmModelModel.js";
import { LlmModelRegistry } from "../llm/registry.js";

const OFFERED = { enabled: true, visibleToUsers: true };

export class MongoAiModelCatalog implements IAiModelCatalog {
  async listOffered(): Promise<OfferedAiModel[]> {
    const rows = await LlmModelModel.find(OFFERED).sort({ displayName: 1 }).lean();
    return rows.map(row => ({
      id: String(row._id), displayName: row.displayName, provider: row.provider, model: row.model,
      ...LlmModelRegistry.describe(row), dataAccess: LlmModelRegistry.access(row),
    }));
  }

  async offeredAmong(ids: string[]): Promise<string[]> {
    const rows = await LlmModelModel.find({ _id: { $in: ids }, ...OFFERED }).select({ _id: 1 }).lean();
    return rows.map(row => String(row._id));
  }

  async systemDefaultId(): Promise<string | null> {
    const row = await LlmModelRegistry.defaultRow();
    return row ? String(row._id) : null;
  }
}
