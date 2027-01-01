import type { ILlmModel, LlmDataAccess, LlmProvider, ModelAvailability } from "../entities/LlmModel.js";

/** A stored model with its id. Read with the encrypted API key only where noted. */
export type LlmModelRecord = ILlmModel & { id: string };

/** A model as an administrator sees it: what the API returns (never the key), and what deciding about it needs. */
export interface LlmModelEntry {
  id: string;
  view: Record<string, unknown>;
  provider: LlmProvider;
  baseUrl?: string;
  dataAccess?: LlmDataAccess;
  isDefault: boolean;
  pricing?: ILlmModel["pricing"];
  health?: ILlmModel["health"];
  /** Whether it can be asked at all, from its stored settings. */
  availability: ModelAvailability;
}

/** The AI models an administrator registers. Every method that returns a `view` returns it without the API key. */
export interface ILlmModelRepository {
  /** Every model, oldest first. */
  listAll(): Promise<LlmModelEntry[]>;
  /** The models offered to users (enabled and visible), by display name. */
  listOffered(): Promise<(LlmModelRecord & { availability: ModelAvailability })[]>;
  /** One model with its encrypted API key, or null. */
  withSecret(id: string): Promise<LlmModelRecord | null>;
  /** Whether another model (not `exceptId`) already has this key. */
  keyTaken(key: string, exceptId?: string): Promise<boolean>;
  isEmpty(): Promise<boolean>;
  create(fields: Record<string, unknown>): Promise<{ id: string; view: Record<string, unknown> }>;
  view(id: string): Promise<Record<string, unknown> | null>;
  /** What deciding what the model may read needs. */
  accessOf(id: string): Promise<Pick<ILlmModel, "provider" | "baseUrl" | "dataAccess" | "model"> | null>;
  /** Sets and unsets fields, validated; null when there is no such model. */
  update(id: string, set: Record<string, unknown>, unset: string[]): Promise<{ view: Record<string, unknown>; isDefault: boolean; enabled: boolean } | null>;
  summary(id: string): Promise<{ key: string; isDefault: boolean; enabled: boolean } | null>;
  /** Turns a model off and hides it, keeping it for the history of its runs. */
  archive(id: string, updatedBy: string): Promise<void>;
  delete(id: string): Promise<void>;
  /** Makes this model the only default and returns it. */
  makeDefault(id: string): Promise<Record<string, unknown>>;
  /** No model is the default any more. */
  clearDefault(): Promise<void>;
  /** The model names already registered for a provider (and base URL). */
  registeredModels(provider: LlmProvider, baseUrl?: string): Promise<string[]>;
  setHealth(id: string, health: ILlmModel["health"]): Promise<void>;
  enabledIds(): Promise<string[]>;
  /** Whether each of these models is on, with its name; models that do not exist are left out. */
  enabledStates(ids: string[]): Promise<{ enabled: boolean; displayName: string }[]>;
}
