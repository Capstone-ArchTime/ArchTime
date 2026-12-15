import type { AiModelHealthRow, IAiModelCatalog, OfferedAiModel } from "../../domain/interfaces/IAiModelCatalog.js";
import { LlmModelModel } from "../database/models/LlmModelModel.js";
import { LlmModelRegistry } from "../llm/registry.js";
import { getLlmRuntime } from "../llm/runtime.js";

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

  async enabledWithHealth(): Promise<AiModelHealthRow[]> {
    return LlmModelModel.find({ enabled: true }, { displayName: 1, provider: 1, isDefault: 1, health: 1 }).lean();
  }

  environmentModel(): { enabled: boolean; model: string | null } {
    const { enabled, model } = getLlmRuntime().capability;
    return { enabled, model };
  }
}
