import mongoose from 'mongoose';
import type { LlmClient } from '../../domain/architecture/llm/types.js';
import type { Pricing } from '../../domain/architecture/llm/metrics.js';
import { LlmModelModel, WITH_SECRET } from '../database/models/LlmModelModel.js';
import type { ILlmModel, LlmDataAccess } from '../database/models/LlmModelModel.js';
import { ProjectModel } from '../database/models/ProjectModel.js';
import { OrganizationAiPolicyModel } from '../database/models/OrganizationAiPolicyModel.js';
import { SystemSettingsModel } from '../database/models/SystemSettingsModel.js';
import { AiUnavailableError, BadRequestError, ForbiddenError, NotFoundError } from '../../shared/errors/AppError.js';
import { createLlmClient, envClientConfig, getLlmRuntime, refineOptionsFromEnv, runtimeOverride } from './runtime.js';
import type { LlmCapability, LlmRuntime } from './runtime.js';
import { seal, sealState, unseal } from './secrets.js';
import type { ModelAvailability, ModelFault } from '../../domain/entities/LlmModel.js';
import { isPrivateHost } from './ClaudeClient.js';
import type { ResolvedModel } from '../../domain/architecture/llm/models.js';
import type { ProjectModelPolicy } from '../../domain/architecture/llm/models.js';

/** A model ready to be asked, with what is needed to account for the run. */
export type { ResolvedModel };

/** An organization's choice of models, limited to those that can be used now. */
export type { ProjectModelPolicy };

const DEFAULT_TIMEOUT_MS = 180_000;
const cache = new Map<string, { stamp: number; client: LlmClient }>();

/** Without a database connection (scripts, unit tests) only the environment's model exists. */
const dbReady = () => mongoose.connection.readyState === 1;

type ModelRow = ILlmModel & { _id: unknown };

function clientFor(row: ModelRow): LlmClient {
  const id = String(row._id);
  const stamp = new Date(row.updatedAt ?? 0).getTime();
  const hit = cache.get(id);
  if (hit && hit.stamp === stamp) return hit.client;
  const client = createLlmClient({
    provider: row.provider, model: row.model, baseUrl: row.baseUrl || undefined,
    apiKey: row.apiKey?.ciphertext ? unseal(row.apiKey) : undefined,
    timeoutMs: row.options?.timeoutMs || DEFAULT_TIMEOUT_MS, effort: row.options?.effort, jsonMode: row.options?.jsonMode,
    temperature: row.options?.temperature, maxTokens: row.options?.maxTokens,
  });
  cache.set(id, { stamp, client });
  return client;
}

function capabilityOf(row: ModelRow, client: LlmClient | null, reason?: string): LlmCapability {
  if (!client) return { enabled: false, provider: row.provider, model: row.model, host: null, external: false, reason, modelId: String(row._id), displayName: row.displayName };
  const { info } = client;
  return { enabled: true, provider: info.provider, model: info.model, host: info.host, external: info.external, modelId: String(row._id), displayName: row.displayName };
}

const pricingOf = (row: ModelRow): Pricing => ({
  inputPerMTok: row.pricing?.inputPerMTok ?? 0, outputPerMTok: row.pricing?.outputPerMTok ?? 0,
  ...(row.pricing?.cacheReadPerMTok !== undefined && row.pricing?.cacheReadPerMTok !== null ? { cacheReadPerMTok: row.pricing.cacheReadPerMTok } : {}),
  currency: row.pricing?.currency || 'USD', ...(row.pricing?.free ? { free: true } : {}),
});

/** What is wrong with a model is told to administrators only; everybody else gets a sentence without settings or addresses. */
const unavailable = (why: string) => { console.warn(`[llm] ${why}`); return new AiUnavailableError('model_unavailable'); };
const notConfigured = (why?: string) => { if (why) console.warn(`[llm] ${why}`); return new AiUnavailableError('model_not_configured'); };
const safeCapability = (c: LlmCapability, error = new AiUnavailableError('model_not_configured')): LlmCapability => c.enabled ? c : { ...c, reason: error.message, reasonCode: error.reason as LlmCapability['reasonCode'] };

function fromEnv(runtime: LlmRuntime): ResolvedModel | null {
  if (!runtime.client) return null;
  // The model configured in the environment has no declared access, so it is only shown metadata.
  return { ...runtime, client: runtime.client, modelId: null, modelKey: `env:${runtime.client.info.model}`, pricing: null, access: 'metadata' };
}

export class LlmModelRegistry {
  /** Drops cached clients so a changed key or URL takes effect on the next request. */
  static invalidate(id?: string) { if (id) cache.delete(id); else cache.clear(); }

  /** The administrator's default: the model named in settings, else the one flagged default. */
  static async defaultRow(): Promise<ModelRow | null> {
    if (!dbReady()) return null;
    const settings = await SystemSettingsModel.findOne().lean();
    const named = settings?.defaultModelId ? await LlmModelModel.findOne({ _id: settings.defaultModelId, enabled: true }).select(WITH_SECRET).lean() : null;
    return (named ?? await LlmModelModel.findOne({ isDefault: true, enabled: true }).select(WITH_SECRET).lean()) as ModelRow | null;
  }

  /**
   * The model to use for a request. With no id: the administrator's default, else the environment's model.
   * `forUser` also requires the model to be offered to users (administrators can benchmark hidden models).
   */
  static async resolve(modelId?: string | null, { forUser = false } = {}): Promise<ResolvedModel> {
    const options = refineOptionsFromEnv();
    if (modelId) {
      if (!dbReady() || !mongoose.isValidObjectId(modelId)) throw new NotFoundError('Model not found');
      const row = await LlmModelModel.findById(modelId).select(WITH_SECRET).lean() as ModelRow | null;
      if (!row) throw new NotFoundError('Model not found');
      if (!row.enabled) throw new BadRequestError(`The model "${row.displayName}" is turned off.`);
      if (forUser && !row.visibleToUsers) throw new BadRequestError(`The model "${row.displayName}" is not available to users.`);
      return this.fromRow(row, options);
    }
    const override = runtimeOverride();
    if (override) { const r = fromEnv(override); if (r) return r; throw notConfigured(override.capability.reason); }
    const row = await this.defaultRow();
    if (row) return this.fromRow(row, options);
    const env = getLlmRuntime();
    const resolved = fromEnv(env);
    if (!resolved) throw notConfigured(env.capability.reason);
    return resolved;
  }

  private static fromRow(row: ModelRow, options: LlmRuntime['options']): ResolvedModel {
    let client: LlmClient;
    try { client = clientFor(row); } catch (error) { throw unavailable(`The model "${row.displayName}" cannot be used: ${error instanceof Error ? error.message : 'unknown error'}`); }
    const limit = row.options?.maxRequestTokens;
    return { client, options: { ...options, ...(limit ? { maxRequestTokens: limit } : {}) }, capability: capabilityOf(row, client), modelId: String(row._id), modelKey: row.key, pricing: pricingOf(row), access: this.access(row) };
  }

  /**
   * What a model may be shown of a repository: "source" only when an administrator allowed it AND the model is on the
   * server's own network. A model outside it never gets more than metadata, whatever is stored.
   */
  static access(row: Pick<ILlmModel, 'provider' | 'baseUrl' | 'dataAccess'>): LlmDataAccess {
    if (row.dataAccess !== 'source') return 'metadata';
    const { host, external } = this.describe(row);
    // No known host (no URL saved) is treated as outside the network.
    return host && !external ? 'source' : 'metadata';
  }

  /** The model policy of the organization owning a project, limited to models usable now; null when it sets none. */
  static async policyFor(projectId: string): Promise<ProjectModelPolicy | null> {
    if (!dbReady() || !mongoose.isValidObjectId(projectId)) return null;
    const project = await ProjectModel.findById(projectId).select('organizationId').lean<{ organizationId?: unknown }>();
    if (!project?.organizationId) return null;
    const organizationId = String(project.organizationId);
    const policy = await OrganizationAiPolicyModel.findOne({ organizationId }).lean();
    if (!policy?.allowed?.length) return null;
    const live = await LlmModelModel.find({ _id: { $in: policy.allowed.filter(id => mongoose.isValidObjectId(id)) }, enabled: true, visibleToUsers: true }).select('_id').lean();
    const usable = new Set(live.map(row => String(row._id)));
    const allowed = policy.allowed.filter(id => usable.has(id));
    return { organizationId, allowed, defaultModelId: policy.defaultModelId && usable.has(policy.defaultModelId) ? policy.defaultModelId : null };
  }

  /**
   * The model for one project's request. In an organization that chose its models: the requested one only when allowed,
   * else the organization's default, else the system default when allowed, else the first allowed one. Elsewhere, as
   * resolve(). `need: 'source'` also requires a model allowed to read source code.
   */
  static async resolveForProject(projectId: string, modelId?: string | null, { forUser = true, need = 'metadata' as LlmDataAccess } = {}): Promise<ResolvedModel> {
    const policy = await this.policyFor(projectId);
    let id = modelId ?? undefined;
    if (policy) {
      if (!policy.allowed.length) throw new BadRequestError('None of the AI models this organization allows is available now. An owner of the organization can choose others.');
      if (id && !policy.allowed.includes(id)) throw new ForbiddenError('This organization does not allow that AI model.');
      if (!id) {
        const system = await this.defaultRow();
        const systemId = system ? String(system._id) : null;
        id = policy.defaultModelId ?? (systemId && policy.allowed.includes(systemId) ? systemId : policy.allowed[0]);
      }
    }
    const resolved = await this.resolve(id, { forUser });
    if (need === 'source' && resolved.access !== 'source') throw new BadRequestError('This AI model is not allowed to read source code.');
    return resolved;
  }

  /**
   * The model a project uses when nobody chooses one (its organization's, else the system's), and whether a person may
   * choose another that can be asked: a default that is out of order must not take the others with it. Never throws.
   */
  static async capabilityFor(projectId: string): Promise<LlmCapability> {
    if (!dbReady() || runtimeOverride()) return this.capability();
    try {
      const [policy, settings, offered, system] = await Promise.all([
        this.policyFor(projectId), SystemSettingsModel.findOne().select('allowUserModelChoice').lean(),
        LlmModelModel.find({ enabled: true, visibleToUsers: true }).select(WITH_SECRET).lean() as unknown as Promise<ModelRow[]>, this.defaultRow(),
      ]);
      const rows = policy ? offered.filter(row => policy.allowed.includes(String(row._id))) : offered;
      const choosable = settings?.allowUserModelChoice !== false && rows.some(row => !this.availability(row).fault);
      if (!policy) return { ...await this.capability(), choosable };
      const id = policy.defaultModelId ?? (system && policy.allowed.includes(String(system._id)) ? String(system._id) : policy.allowed[0]);
      const row = rows.find(r => String(r._id) === id);
      if (!row) return { enabled: false, provider: null, model: null, host: null, external: false, reason: new AiUnavailableError('model_unavailable').message, reasonCode: 'model_unavailable', choosable };
      try { return { ...capabilityOf(row, clientFor(row)), choosable }; } catch { return { ...safeCapability(capabilityOf(row, null), new AiUnavailableError('model_unavailable')), choosable }; }
    } catch { return this.capability(); }
  }

  /** What the default model can do, for the architecture page. Never throws. */
  static async capability(): Promise<LlmCapability> {
    try {
      const override = runtimeOverride();
      if (override) return safeCapability(override.capability);
      const row = await this.defaultRow();
      if (row) {
        try { return capabilityOf(row, clientFor(row)); } catch { return safeCapability(capabilityOf(row, null), new AiUnavailableError('model_unavailable')); }
      }
    } catch { /* fall back to the environment */ }
    return safeCapability(getLlmRuntime().capability);
  }

  /**
   * Whether a stored model can be asked, without asking it: its key can be read and its settings make a client. The row must
   * be read WITH_SECRET; nothing of the key is given out.
   */
  static availability(row: Pick<ILlmModel, 'provider' | 'model' | 'baseUrl' | 'apiKey'>): ModelAvailability {
    const keyState = row.apiKey?.ciphertext ? sealState(row.apiKey) : 'none';
    const fault = (): ModelFault | null => {
      if (keyState === 'unreadable') return 'key_unreadable';
      if (keyState === 'none' && row.provider !== 'openai-compatible') return 'key_missing';
      if (row.provider === 'openai-compatible' && (!row.baseUrl || !row.model)) return 'configuration';
      return null;
    };
    return { fault: fault(), keyState };
  }

  /** Where a model's prompts go, worked out from its configuration without decrypting its key. */
  static describe(row: Pick<ILlmModel, 'provider' | 'baseUrl'>): { host: string; external: boolean } {
    const fallback = row.provider === 'anthropic' ? 'https://api.anthropic.com' : row.provider === 'gemini' ? 'https://generativelanguage.googleapis.com' : '';
    let host = '';
    try { host = new URL(row.baseUrl || fallback).host; } catch { host = row.baseUrl || ''; }
    return { host, external: host ? !isPrivateHost(host) : false };
  }

  /** Builds a client for a model that is not saved yet, or saved and possibly disabled (the administrator's "Test" button). */
  static clientForRow(row: ModelRow): LlmClient { return clientFor(row); }

  /**
   * On first start with an empty registry, records the model configured in the environment as the default so it can be
   * managed (and priced) from the admin pages. The key is stored encrypted; the environment keeps working as a fallback.
   */
  static async seedFromEnv(): Promise<void> {
    if (!dbReady() || await LlmModelModel.estimatedDocumentCount() > 0) return;
    const config = envClientConfig();
    if ('error' in config) return;
    const model = config.model ?? 'model';
    try {
      await LlmModelModel.create({
        key: `${config.provider}-${model}`.toLowerCase().replace(/[^a-z0-9.]+/g, '-'),
        displayName: `${model} (from server config)`,
        provider: config.provider, model, baseUrl: config.baseUrl,
        apiKey: config.apiKey ? seal(config.apiKey) : null,
        options: { effort: config.effort, jsonMode: config.jsonMode, temperature: config.temperature, maxTokens: config.maxTokens, timeoutMs: config.timeoutMs },
        enabled: true, visibleToUsers: true, isDefault: true,
      });
      console.log(`[llm] Registered the configured model ${model} as the default. Set its price under System Administrator > AI Models.`);
    } catch (error) {
      console.warn('[llm] Could not register the configured model:', error instanceof Error ? error.message : error);
    }
  }
}
