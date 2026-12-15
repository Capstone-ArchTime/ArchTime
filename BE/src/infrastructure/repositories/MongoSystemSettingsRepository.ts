import type { IApiKey, ISystemSettings } from "../../domain/entities/SystemSettings.js";
import type { ISystemSettingsRepository, SystemSettingsChanges } from "../../domain/interfaces/ISystemSettingsRepository.js";
import { SystemSettingsModel } from "../database/models/SystemSettingsModel.js";

export class MongoSystemSettingsRepository implements ISystemSettingsRepository {
  private async document() {
    return (await SystemSettingsModel.findOne()) ?? SystemSettingsModel.create({});
  }

  async find(): Promise<ISystemSettings | null> {
    return (await SystemSettingsModel.findOne().lean()) as unknown as ISystemSettings | null;
  }

  async getOrCreate(): Promise<Record<string, unknown>> {
    return (await this.document()).toJSON();
  }

  async update(changes: SystemSettingsChanges): Promise<Record<string, unknown>> {
    const settings = await this.document();
    // Plain assignment, as on any Mongoose document (the schema setters and casting still apply).
    for (const [key, value] of Object.entries(changes)) if (value !== undefined) (settings as unknown as Record<string, unknown>)[key] = value;
    if (changes.scoring) settings.markModified("scoring");
    await settings.save();
    return settings.toJSON();
  }

  async addApiKey(key: Omit<IApiKey, "id" | "lastUsedAt">): Promise<{ id: string; createdAt: Date }> {
    const settings = await this.document();
    settings.apiKeys.push(key as IApiKey);
    await settings.save();
    const created = settings.apiKeys[settings.apiKeys.length - 1] as IApiKey & { _id?: { toString(): string } };
    return { id: created._id?.toString() || created.id, createdAt: created.createdAt };
  }

  async removeApiKey(id: string): Promise<Pick<IApiKey, "name" | "keyPrefix"> | null> {
    const settings = await SystemSettingsModel.findOne();
    if (!settings) return null;
    const index = settings.apiKeys.findIndex((k: IApiKey & { _id?: { toString(): string } }) => (k._id ? k._id.toString() : k.id) === id);
    if (index === -1) return null;
    const [removed] = settings.apiKeys.splice(index, 1);
    await settings.save();
    return { name: removed.name, keyPrefix: removed.keyPrefix };
  }

  async setDefaultModel(modelId: string, updatedBy: string): Promise<void> {
    await SystemSettingsModel.findOneAndUpdate({}, { $set: { defaultModelId: modelId, updatedBy } }, { upsert: true, setDefaultsOnInsert: true });
  }

  async clearDefaultModel(): Promise<void> {
    await SystemSettingsModel.updateOne({}, { $set: { defaultModelId: null } });
  }
}
