import type { AiModelHealthRow, IAiModelCatalog, OfferedAiModel } from "../../domain/interfaces/IAiModelCatalog.js";
import { priceState } from "../../domain/architecture/llm/metrics.js";
import { LlmModelModel, WITH_SECRET } from "../database/models/LlmModelModel.js";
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
    const [rows, defaultId] = await Promise.all([LlmModelModel.find({ enabled: true }).select(WITH_SECRET).lean(), this.systemDefaultId()]);
    return rows.map(row => ({
      displayName: row.displayName, provider: row.provider, isDefault: String(row._id) === defaultId,
      // A model whose key cannot be read is down now, whatever its last check said.
      health: LlmModelRegistry.availability(row).fault ? { status: "down" } : row.health,
      priceUnset: priceState(row.pricing, !LlmModelRegistry.describe(row).external) === "unset",
    }));
  }

  environmentModel(): { enabled: boolean; model: string | null } {
    const { enabled, model } = getLlmRuntime().capability;
    return { enabled, model };
  }
}
