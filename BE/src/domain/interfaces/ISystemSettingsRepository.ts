import type { IApiKey, ISystemSettings } from "../entities/SystemSettings.js";

/** The settings an administrator may change. */
export type SystemSettingsChanges = Partial<Pick<ISystemSettings,
  "maxConcurrentJobs" | "maxRepoSizeMb" | "miningTimeoutMinutes" | "defaultLlmProvider" | "maintenanceMode"
  | "allowPublicRegistration" | "allowUserModelChoice" | "scoring" | "updatedBy">>;

/** The single settings record of the installation. "Shown" settings carry an id per API key and never a key's hash. */
export interface ISystemSettingsRepository {
  /** The stored settings, or null when none were ever saved. */
  find(): Promise<ISystemSettings | null>;
  /** The settings as shown to administrators, created with the defaults when none exist. */
  getOrCreate(): Promise<Record<string, unknown>>;
  /** Applies the changes (creating the settings first when none exist) and returns the settings as shown. */
  update(changes: SystemSettingsChanges): Promise<Record<string, unknown>>;
  /** Adds an API key (only its hash is stored) and returns its id and creation time. */
  addApiKey(key: Omit<IApiKey, "id" | "lastUsedAt">): Promise<{ id: string; createdAt: Date }>;
  /** Removes an API key; null when there is no such key. */
  removeApiKey(id: string): Promise<Pick<IApiKey, "name" | "keyPrefix"> | null>;
  /** Makes a model the default one (creating the settings when none exist). */
  setDefaultModel(modelId: string, updatedBy: string): Promise<void>;
  /** Leaves no default model. */
  clearDefaultModel(): Promise<void>;
}
