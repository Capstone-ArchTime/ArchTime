import type { ILlmModel, LlmProvider, ModelAvailability } from "../../domain/entities/LlmModel.js";
import type { ILlmModelRepository, LlmModelEntry, LlmModelRecord } from "../../domain/interfaces/ILlmModelRepository.js";
import { LlmModelModel, WITH_SECRET } from "../database/models/LlmModelModel.js";
import { LlmModelRegistry } from "../llm/registry.js";

const record = (row: Record<string, unknown>): LlmModelRecord => ({ ...(row as unknown as ILlmModel), id: String(row._id) });
const view = (doc: { toJSON(): unknown }) => doc.toJSON() as Record<string, unknown>;

export class MongoLlmModelRepository implements ILlmModelRepository {
  async listAll(): Promise<LlmModelEntry[]> {
    const docs = await LlmModelModel.find().select(WITH_SECRET).sort({ createdAt: 1 });
    return docs.map(doc => ({ id: doc.id, view: view(doc), provider: doc.provider, baseUrl: doc.baseUrl, dataAccess: doc.dataAccess, isDefault: doc.isDefault, pricing: doc.pricing, health: doc.health, availability: LlmModelRegistry.availability(doc) }));
  }

  async listOffered(): Promise<(LlmModelRecord & { availability: ModelAvailability })[]> {
    const rows = await LlmModelModel.find({ enabled: true, visibleToUsers: true }).select(WITH_SECRET).sort({ displayName: 1 }).lean();
    return rows.map(({ apiKey, ...row }) => ({ ...record(row as unknown as Record<string, unknown>), availability: LlmModelRegistry.availability({ ...row, apiKey }) }));
  }

  async withSecret(id: string): Promise<LlmModelRecord | null> {
    const row = await LlmModelModel.findById(id).select(WITH_SECRET).lean();
    return row ? record(row as unknown as Record<string, unknown>) : null;
  }

  async keyTaken(key: string, exceptId?: string): Promise<boolean> {
    return Boolean(await LlmModelModel.exists(exceptId ? { key, _id: { $ne: exceptId } } : { key }));
  }

  async isEmpty(): Promise<boolean> {
    return (await LlmModelModel.estimatedDocumentCount()) === 0;
  }

  async create(fields: Record<string, unknown>): Promise<{ id: string; view: Record<string, unknown> }> {
    const doc = await LlmModelModel.create(fields);
    return { id: doc.id, view: view(doc) };
  }

  async view(id: string): Promise<Record<string, unknown> | null> {
    const doc = await LlmModelModel.findById(id);
    return doc ? view(doc) : null;
  }

  async accessOf(id: string): Promise<Pick<ILlmModel, "provider" | "baseUrl" | "dataAccess" | "model"> | null> {
    return LlmModelModel.findById(id).select({ provider: 1, baseUrl: 1, dataAccess: 1, model: 1 }).lean();
  }

  async update(id: string, set: Record<string, unknown>, unset: string[]): Promise<{ view: Record<string, unknown>; isDefault: boolean; enabled: boolean } | null> {
    const removed = Object.fromEntries(unset.map(field => [field, 1]));
    const doc = await LlmModelModel.findByIdAndUpdate(id, { $set: set, ...(unset.length ? { $unset: removed } : {}) }, { new: true, runValidators: true });
    return doc ? { view: view(doc), isDefault: doc.isDefault, enabled: doc.enabled } : null;
  }

  async summary(id: string): Promise<{ key: string; isDefault: boolean; enabled: boolean } | null> {
    const doc = await LlmModelModel.findById(id);
    return doc ? { key: doc.key, isDefault: doc.isDefault, enabled: doc.enabled } : null;
  }

  async archive(id: string, updatedBy: string): Promise<void> {
    await LlmModelModel.updateOne({ _id: id }, { $set: { enabled: false, visibleToUsers: false, isDefault: false, updatedBy } });
  }

  async delete(id: string): Promise<void> {
    await LlmModelModel.deleteOne({ _id: id });
  }

  async makeDefault(id: string): Promise<Record<string, unknown>> {
    await LlmModelModel.updateMany({ _id: { $ne: id }, isDefault: true }, { $set: { isDefault: false } });
    const doc = await LlmModelModel.findByIdAndUpdate(id, { $set: { isDefault: true } }, { new: true });
    if (!doc) throw new Error(`Model ${id} disappeared while it was made the default.`);
    return view(doc);
  }

  async clearDefault(): Promise<void> {
    await LlmModelModel.updateMany({ isDefault: true }, { $set: { isDefault: false } });
  }

  async registeredModels(provider: LlmProvider, baseUrl?: string): Promise<string[]> {
    const rows = await LlmModelModel.find({ provider, ...(baseUrl ? { baseUrl } : {}) }, { model: 1 }).lean();
    return rows.map(row => row.model);
  }

  async setHealth(id: string, health: ILlmModel["health"]): Promise<void> {
    await LlmModelModel.updateOne({ _id: id }, { $set: { health } });
  }

  async enabledIds(): Promise<string[]> {
    const rows = await LlmModelModel.find({ enabled: true }, { _id: 1 }).lean();
    return rows.map(row => String(row._id));
  }

  async enabledStates(ids: string[]): Promise<{ enabled: boolean; displayName: string }[]> {
    const rows = await LlmModelModel.find({ _id: { $in: ids } }, { enabled: 1, displayName: 1 }).lean();
    return rows.map(row => ({ enabled: row.enabled, displayName: row.displayName }));
  }
}
