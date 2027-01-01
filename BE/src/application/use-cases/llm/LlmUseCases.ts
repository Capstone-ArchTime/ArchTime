import mongoose from "mongoose";
import { LLM_DATA_ACCESS, LLM_PROVIDERS, type ModelFault, type ILlmModel, type LlmDataAccess, type LlmProvider } from "../../../domain/entities/LlmModel.js";
import type { ISystemSettingsRepository } from "../../../domain/interfaces/ISystemSettingsRepository.js";
import type { ISnapshotRepository } from "../../../domain/interfaces/ISnapshotRepository.js";
import type { ILlmModelRepository, LlmModelEntry, LlmModelRecord } from "../../../domain/interfaces/ILlmModelRepository.js";
import type { IAiCreditView, WorkspaceCredit } from "../../../domain/interfaces/IAiCreditView.js";
import type { IAiModelRegistry, ModelProbeResult } from "../../../domain/interfaces/IAiModelRegistry.js";
import type { IAiModelAccess } from "../../../domain/interfaces/IAiModelAccess.js";
import { documentModel } from "./documentModel.js";
import type { IAiModelCatalog } from "../../../domain/interfaces/IAiModelCatalog.js";
import type { IAiRunLog, LeaderboardQuery } from "../../../domain/interfaces/IAiRunLog.js";
import type { IAiBenchmarkTargets } from "../../../domain/interfaces/IAiBenchmarkTargets.js";
import type { IMiningJobQueue } from "../../../domain/interfaces/IMiningJobQueue.js";
import type { IProjectLookup } from "../../../domain/interfaces/IProjectLookup.js";
import type { IAuditLogger } from "../../../domain/interfaces/IAuditLogger.js";
import { AuditAction } from "../../../domain/entities/AuditLog.js";
import { fileDependencies, proposeMapping } from "../../../domain/architecture/buildView.js";
import { planRefinement, type RefinePlan } from "../../../domain/architecture/llm/refine.js";
import type { SnapshotGraph } from "../../../domain/architecture/buildView.js";
import { DEFAULT_REFINE_OPTIONS, type RefineOptions } from "../../../domain/architecture/llm/types.js";
import { groupingAlgorithm } from "../../../config/method.js";
import { priceState, runCost } from "../../../domain/architecture/llm/metrics.js";
import { AiUnavailableError, BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../../shared/errors/AppError.js";
import { loadProject } from "../projects/loadOwnedProject.js";
import type { ProjectAccessPolicy } from "../../services/ProjectAccessPolicy.js";
import { UserRole } from "../../../domain/entities/User.js";

type Body = Record<string, unknown>;
const asBody = (body: unknown): Body => (body && typeof body === "object" && !Array.isArray(body) ? body as Body : {});
const objectId = (value: unknown, what: string) => {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) throw new BadRequestError(`Invalid ${what}`);
  return value;
};

/** Typical size of an architecture request per 100 files, used to estimate the price of a run before it starts. */
const TYPICAL_TOKENS_PER_100_FILES = { input: 6_000, output: 2_500 };

/** The model registry, the run log and the data behind the AI pages, as ports (infrastructure/services/llmPorts.ts). */
export interface LlmDependencies {
  models: ILlmModelRepository;
  catalog: Pick<IAiModelCatalog, "systemDefaultId">;
  registry: IAiModelRegistry;
  runs: IAiRunLog;
  benchmarks: IAiBenchmarkTargets;
  snapshots: Pick<ISnapshotRepository, "latestGraph">;
  projects: IProjectLookup;
  mining: Pick<IMiningJobQueue, "startBenchmark">;
  credit?: IAiCreditView;
  /** Picks the model a project's question goes to; tells whether the mentor can read learning documents here. */
  access?: Pick<IAiModelAccess, "resolveForProject">;
}

/** Whether each model could regroup the snapshot's files or only name the groups, and why, by the rules of the run itself. */
function refineForecast(graph: SnapshotGraph | null, files: number | null, options: Partial<RefineOptions> & { maxRefineFiles: number }) {
  type Forecast = { mode: RefinePlan["mode"] | null; modeReason: RefinePlan["reason"] };
  const known = new Map<number, Forecast>();
  let input: { files: string[]; edges: { source: string; target: string }[]; initial: ReturnType<typeof proposeMapping>["components"] } | null = null;
  return (given: number | undefined | null): Forecast => {
    if (!graph || files === null) return { mode: null, modeReason: null };
    if (files > options.maxRefineFiles) return { mode: "name-only", modeReason: { kind: "files", files, maxFiles: options.maxRefineFiles } };
    const limit = given ?? 0;
    if (!known.has(limit)) {
      input ??= { ...fileDependencies(graph), initial: proposeMapping(graph, { minComponents: DEFAULT_REFINE_OPTIONS.minComponents, maxComponents: DEFAULT_REFINE_OPTIONS.maxComponents }, groupingAlgorithm()).components };
      const plan = planRefinement(input, { ...options, maxRequestTokens: limit || undefined });
      known.set(limit, { mode: plan.mode, modeReason: plan.reason });
    }
    return known.get(limit)!;
  };
}

// ────────────────────────────────────────────────────────────
// Users
// ────────────────────────────────────────────────────────────

export class UserLlmUseCases {
  constructor(
    private readonly settings: ISystemSettingsRepository,
    private readonly deps: LlmDependencies,
    private readonly projectAccess?: Pick<ProjectAccessPolicy, "require">,
  ) {}

  /**
   * The models a user may pick for drawing an architecture, with the recommended one for the snapshot's size.
   * Without registered models, the server's configured model is offered as the only (default) choice.
   */
  async listModels(userId: string, query: { projectId?: unknown; snapshotId?: unknown }, role: UserRole | string = UserRole.USER) {
    const settings = await this.settings.find();
    let files: number | null = null;
    let graph: SnapshotGraph | null = null;
    let credit: WorkspaceCredit | null = null;
    let policy: Awaited<ReturnType<IAiModelRegistry["policyFor"]>> = null;
    if (query.projectId) {
      const projectId = objectId(query.projectId, "workspace ID");
      // The estimate reads the project's snapshot, so it needs the same right as reading the project.
      if (this.projectAccess) await this.projectAccess.require(projectId, { userId, role }, "read");
      else await loadProject(this.deps.projects, projectId);
      const snapshot = await this.deps.snapshots.latestGraph(projectId, query.snapshotId ? objectId(query.snapshotId, "snapshot ID") : undefined);
      if (snapshot) graph = { nodes: (snapshot.nodes ?? []) as SnapshotGraph["nodes"], edges: (snapshot.edges ?? []) as SnapshotGraph["edges"] };
      if (graph) files = fileDependencies(graph).files.length;
      credit = await this.deps.credit?.forProject(projectId, userId) ?? null;
      // A project of an organization that chose its models is offered only those, with the organization's default.
      policy = await this.deps.registry.policyFor(projectId);
    }
    const maxRefineFiles = this.deps.registry.maxRefineFiles() ?? DEFAULT_REFINE_OPTIONS.maxRefineFiles;
    const forecast = refineForecast(graph, files, { ...this.deps.registry.refineOptions(), maxRefineFiles });
    const { mode: modeOrNull, modeReason } = forecast(undefined), mode = modeOrNull ?? undefined;
    const [allRows, systemDefaultId, board] = await Promise.all([
      this.deps.models.listOffered(),
      this.deps.catalog.systemDefaultId(),
      this.deps.runs.leaderboard({ mode, purpose: "all" }),
    ]);
    const rows = policy ? allRows.filter(row => policy!.allowed.includes(row.id)) : allRows;
    const defaultId = policy
      ? policy.defaultModelId ?? (systemDefaultId && policy.allowed.includes(systemDefaultId) ? systemDefaultId : policy.allowed[0] ?? null)
      : systemDefaultId;
    // Without an organization's choice the system default stays the default even when it is not offered to users.
    const defaultModelId = defaultId && (rows.some(row => row.id === defaultId) || !policy) ? defaultId : null;
    const scores = new Map(board.rows.filter(r => r.modelId).map(r => [r.modelId as string, r]));
    const priceOf = (row: LlmModelRecord) => priceState(row.pricing, !this.deps.registry.describe(row).external);
    const estimate = (row: LlmModelRecord) => {
      if (files === null) return null;
      const factor = Math.max(1, mode === "refine" ? files : Math.min(files, 25 * 15)) / 100;
      const usage = { inputTokens: Math.round(TYPICAL_TOKENS_PER_100_FILES.input * factor), outputTokens: Math.round(TYPICAL_TOKENS_PER_100_FILES.output * factor), cacheReadTokens: 0 };
      const measured = scores.get(row.id)?.stats;
      const tokens = measured && measured.n > 0 && measured.tokensPer100 > 0 ? Math.round(measured.tokensPer100 * factor) : usage.inputTokens + usage.outputTokens;
      // A price nobody entered is not a price of 0.
      return { tokens, cost: priceOf(row) === "unset" ? null : runCost(usage, row.pricing), basedOnRuns: measured?.n ?? 0 };
    };
    const models = rows.map(row => {
      const id = row.id;
      const score = scores.get(id);
      return {
        id, key: row.key, displayName: row.displayName, provider: row.provider, model: row.model,
        ...this.deps.registry.describe(row), dataAccess: this.deps.registry.access(row), pricing: row.pricing, priceState: priceOf(row),
        available: !row.availability?.fault, health: row.availability?.fault ? "down" : row.health?.status ?? "unknown",
        isDefault: defaultModelId === id,
        recommended: score?.recommended ?? false,
        score: score && score.stats.n > 0 ? { value: score.score, confident: score.confident, runs: score.stats.n, successRate: score.stats.successRate, quality: score.components.quality } : null,
        estimate: estimate(row), ...forecast(row.options?.maxRequestTokens),
      };
    });
    const env = this.deps.registry.serverCapability();
    const serverDefault = env.enabled ? env : { ...env, reason: new AiUnavailableError("model_not_configured").message, reasonCode: "model_not_configured" as const };
    return {
      models,
      defaultModelId,
      recommendedModelId: models.some(m => m.recommended) ? board.recommendedModelId : null,
      allowUserModelChoice: settings?.allowUserModelChoice !== false,
      /** True when the project's organization limits the models (the list above is its choice). */
      organizationChoice: !!policy,
      mode: mode ?? null,
      modeReason,
      files,
      /** The AI credit the workspace runs on: its organization's or its owner's, whoever is looking. */
      credit,
      // Shown when no model is registered: what "default" means on this server.
      serverDefault: models.length === 0 && !defaultModelId && !policy ? serverDefault : null,
      /** Whether the mentor can answer about learning documents in this workspace: they only go to a model on this server. */
      documentMentor: query.projectId && this.deps.access ? await this.documentMentor(String(query.projectId)) : null,
    };
  }

  private async documentMentor(projectId: string): Promise<{ available: boolean; reason: string | null }> {
    try {
      await documentModel(this.deps.access!, projectId);
      return { available: true, reason: null };
    } catch (error) {
      if (error instanceof AiUnavailableError) return { available: false, reason: error.reason };
      if (error instanceof ForbiddenError || error instanceof BadRequestError || error instanceof NotFoundError || (error as { reason?: string }).reason === "local_model_required") return { available: false, reason: "local_model_required" };
      throw error;
    }
  }

  async myRuns(userId: string, query: { projectId?: unknown; page?: unknown; limit?: unknown }) {
    const projectId = query.projectId ? objectId(query.projectId, "workspace ID") : undefined;
    return this.deps.runs.listForUser(userId, { projectId, page: Number(query.page) || 1, limit: Number(query.limit) || 20 });
  }

  async feedback(userId: string, runId: string, body: unknown) {
    const rating = asBody(body).rating;
    if (rating !== 0 && rating !== 1) throw new BadRequestError("rating must be 1 (useful) or 0 (not useful)");
    return this.deps.runs.setFeedback(runId, userId, rating);
  }
}

// ────────────────────────────────────────────────────────────
// Administrators
// ────────────────────────────────────────────────────────────

const slug = (text: string) => text.toLowerCase().trim().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "");

function number(value: unknown, field: string, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) throw new BadRequestError(`${field} must be a number from ${min} to ${max}.`);
  return n;
}

/** Validates the editable fields of a model; `partial` for updates. Returns a $set patch. */
function modelPatch(input: Body, partial: boolean, seal: IAiModelRegistry["seal"]): Record<string, unknown> {
  const set: Record<string, unknown> = {};
  const has = (k: string) => input[k] !== undefined;
  const text = (k: string, max: number) => {
    const v = input[k];
    if (typeof v !== "string" || !v.trim() || v.trim().length > max) throw new BadRequestError(`${k} is required (at most ${max} characters).`);
    return v.trim();
  };
  if (!partial || has("displayName")) set.displayName = text("displayName", 80);
  if (!partial || has("provider")) {
    if (!LLM_PROVIDERS.includes(input.provider as LlmProvider)) throw new BadRequestError(`provider must be one of: ${LLM_PROVIDERS.join(", ")}.`);
    set.provider = input.provider;
  }
  if (!partial || has("model")) set.model = text("model", 120);
  if (has("key")) {
    const key = slug(String(input.key));
    if (!key) throw new BadRequestError("key must contain letters or digits.");
    set.key = key;
  }
  if (has("baseUrl")) {
    const url = input.baseUrl;
    if (url === null || url === "") set.baseUrl = undefined;
    else {
      try { const u = new URL(String(url)); if (!/^https?:$/.test(u.protocol)) throw new Error(); } catch { throw new BadRequestError("baseUrl must be an http(s) URL."); }
      set.baseUrl = String(url).trim();
    }
  }
  if (has("apiKey")) {
    const key = input.apiKey;
    if (key === null || key === "") set.apiKey = null;
    else if (typeof key === "string" && key.trim().length >= 8 && key.length <= 500) set.apiKey = seal(key.trim());
    else throw new BadRequestError("apiKey must be a string of at least 8 characters, or null to remove it.");
  }
  if (has("pricing")) {
    const p = asBody(input.pricing);
    set.pricing = {
      inputPerMTok: number(p.inputPerMTok ?? 0, "pricing.inputPerMTok", { max: 10_000 }),
      outputPerMTok: number(p.outputPerMTok ?? 0, "pricing.outputPerMTok", { max: 10_000 }),
      ...(p.cacheReadPerMTok !== undefined && p.cacheReadPerMTok !== null && p.cacheReadPerMTok !== "" ? { cacheReadPerMTok: number(p.cacheReadPerMTok, "pricing.cacheReadPerMTok", { max: 10_000 }) } : {}),
      currency: "USD",
      ...(p.free === true ? { free: true } : {}),
    };
    if (p.free !== undefined && typeof p.free !== "boolean") throw new BadRequestError("pricing.free must be true or false.");
    const price = set.pricing as ILlmModel["pricing"];
    if (!price.free && price.inputPerMTok === 0 && price.outputPerMTok === 0 && (price.cacheReadPerMTok ?? 0) > 0) throw new BadRequestError("A price for cached input alone is not enough: enter the input and output prices too.");
    if (price.free && (price.inputPerMTok > 0 || price.outputPerMTok > 0 || (price.cacheReadPerMTok ?? 0) > 0)) throw new BadRequestError("A model with a price cannot be marked as free.");
  }
  if (has("options")) {
    const o = asBody(input.options);
    const options: Record<string, unknown> = {};
    if (o.effort !== undefined && o.effort !== null && o.effort !== "") {
      if (!["low", "medium", "high"].includes(String(o.effort))) throw new BadRequestError("options.effort must be low, medium or high.");
      options.effort = o.effort;
    }
    if (o.maxTokens !== undefined && o.maxTokens !== null && o.maxTokens !== "") options.maxTokens = Math.round(number(o.maxTokens, "options.maxTokens", { min: 256, max: 64_000 }));
    if (o.timeoutMs !== undefined && o.timeoutMs !== null && o.timeoutMs !== "") options.timeoutMs = Math.round(number(o.timeoutMs, "options.timeoutMs", { min: 5_000, max: 900_000 }));
    if (o.maxRequestTokens !== undefined && o.maxRequestTokens !== null && o.maxRequestTokens !== "") options.maxRequestTokens = Math.round(number(o.maxRequestTokens, "options.maxRequestTokens", { min: 2_000, max: 2_000_000 }));
    if (o.temperature !== undefined && o.temperature !== "") options.temperature = o.temperature === null ? null : number(o.temperature, "options.temperature", { max: 2 });
    if (o.jsonMode !== undefined) options.jsonMode = Boolean(o.jsonMode);
    set.options = options;
  }
  if (has("dataAccess")) {
    if (!LLM_DATA_ACCESS.includes(input.dataAccess as LlmDataAccess)) throw new BadRequestError(`dataAccess must be one of: ${LLM_DATA_ACCESS.join(", ")}.`);
    set.dataAccess = input.dataAccess;
  }
  for (const flag of ["enabled", "visibleToUsers"] as const) {
    if (has(flag)) {
      if (typeof input[flag] !== "boolean") throw new BadRequestError(`${flag} must be true or false.`);
      set[flag] = input[flag];
    }
  }
  return set;
}

const FAULT_TEXT: Record<ModelFault, string> = {
  key_unreadable: "The stored API key can no longer be read. Enter it again.",
  key_missing: "This model has no API key.",
  configuration: "This model needs a base URL and a model name.",
};

/** Source code may only be shown to a model on the server's own network. */
function assertAccessFits(registry: IAiModelRegistry, row: Pick<ILlmModel, "provider" | "baseUrl" | "dataAccess">) {
  if (row.dataAccess === "source" && registry.access({ ...row, dataAccess: "source" }) !== "source") {
    throw new BadRequestError("Only a model on the server's own network may read source code; a model outside it can read file names, imports and commit messages only.");
  }
}

export class AdminLlmUseCases {
  constructor(private readonly audit: IAuditLogger, private readonly settings: ISystemSettingsRepository, private readonly deps: LlmDependencies) {}

  async list() {
    const [rows, settings, usage] = await Promise.all([
      this.deps.models.listAll(),
      this.settings.find(),
      this.deps.runs.usageByModelSince(new Date(Date.now() - 30 * 86_400_000)),
    ]);
    const byModel = new Map(usage.map(u => [u.modelId, u]));
    return {
      models: rows.map(r => {
        const u = byModel.get(r.id);
        const access = { provider: r.provider, baseUrl: r.baseUrl, dataAccess: r.dataAccess ?? "metadata" as LlmDataAccess };
        return { ...r.view, ...this.deps.registry.describe(r), dataAccess: r.dataAccess ?? "metadata", effectiveAccess: this.deps.registry.access(access), ...this.state(r), usage30d: { runs: u?.runs ?? 0, unpricedRuns: u?.unpricedRuns ?? 0, totalTokens: u?.totalTokens ?? 0, cost: u?.cost ?? 0, lastRunAt: u?.lastRunAt ?? null } };
      }),
      defaultModelId: settings?.defaultModelId ?? rows.find(r => r.isDefault)?.id ?? null,
      allowUserModelChoice: settings?.allowUserModelChoice !== false,
      scoring: settings?.scoring ?? { preset: "balanced", windowDays: 30 },
      serverConfig: this.deps.registry.serverCapability(),
    };
  }

  /** What the stored settings say now goes before what the last check said. */
  private state(r: LlmModelEntry) {
    const { fault, keyState } = r.availability;
    return {
      available: !fault, keyState, priceState: priceState(r.pricing, !this.deps.registry.describe(r).external),
      ...(fault ? { health: { ...(r.health?.checkedAt ? { checkedAt: r.health.checkedAt } : {}), status: "down" as const, lastErrorKind: fault, lastError: FAULT_TEXT[fault] } } : {}),
    };
  }

  async create(body: unknown, adminId: string) {
    const input = asBody(body);
    const set = modelPatch(input, false, this.deps.registry.seal);
    // Adding several models from one provider: reuse the key already stored for another model instead of sending it again.
    if (set.apiKey === undefined && typeof input.apiKeyFrom === "string" && input.apiKeyFrom) {
      const source = await this.deps.models.withSecret(objectId(input.apiKeyFrom, "model ID to copy the key from"));
      if (!source?.apiKey?.ciphertext) throw new BadRequestError("The model to copy the API key from has no key.");
      set.apiKey = source.apiKey;
    }
    assertAccessFits(this.deps.registry, set as Pick<ILlmModel, "provider" | "baseUrl" | "dataAccess">);
    set.key = (set.key as string | undefined) ?? slug(`${set.provider}-${set.model}`);
    if (await this.deps.models.keyTaken(set.key as string)) throw new ConflictError(`A model with key "${set.key}" already exists.`);
    const first = await this.deps.models.isEmpty();
    const created = await this.deps.models.create({ ...set, createdBy: adminId, updatedBy: adminId, isDefault: false });
    if (first || input.isDefault === true) await this.setDefault(created.id, adminId, { audit: false });
    await this.audit.log({ action: AuditAction.LLM_MODEL_CREATE, userId: adminId, targetType: "llm_model", targetId: created.id, details: { key: set.key, provider: set.provider, model: set.model } });
    return (await this.deps.models.view(created.id)) ?? created.view;
  }

  async update(id: string, body: unknown, adminId: string) {
    objectId(id, "model ID");
    const set = modelPatch(asBody(body), true, this.deps.registry.seal);
    const current = await this.deps.models.accessOf(id);
    if (!current) throw new NotFoundError("Model not found");
    const next = { provider: (set.provider ?? current.provider) as LlmProvider, baseUrl: ("baseUrl" in set ? set.baseUrl : current.baseUrl) as string | undefined, dataAccess: (set.dataAccess ?? current.dataAccess ?? "metadata") as LlmDataAccess };
    if (set.dataAccess !== undefined) assertAccessFits(this.deps.registry, next);
    // Moving a model outside the network takes back its access to source code.
    else if (this.deps.registry.access(next) !== next.dataAccess) set.dataAccess = "metadata";
    if (set.key && await this.deps.models.keyTaken(set.key as string, id)) throw new ConflictError(`A model with key "${set.key}" already exists.`);
    // What the last check said was about the old key, address or model.
    const moved = (["provider", "baseUrl", "model"] as const).some(k => k in set && set[k] !== (current[k] || undefined));
    if ("apiKey" in set || moved) set.health = { status: "unknown" };
    const unset: string[] = [];
    if ("baseUrl" in set && set.baseUrl === undefined) { delete set.baseUrl; unset.push("baseUrl"); }
    const updated = await this.deps.models.update(id, { ...set, updatedBy: adminId }, unset);
    if (!updated) throw new NotFoundError("Model not found");
    // The default must stay usable: turning it off clears the choice (the server's configured model takes over).
    if (updated.isDefault && updated.enabled === false) await this.clearDefault();
    this.deps.registry.invalidate(id);
    const changed = Object.keys(set).filter(k => k !== "health").map(k => (k === "apiKey" ? "apiKey(replaced)" : k));
    await this.audit.log({ action: AuditAction.LLM_MODEL_UPDATE, userId: adminId, targetType: "llm_model", targetId: id, details: { changed } });
    return updated.view;
  }

  /** Models with recorded runs are turned off and hidden instead of deleted, so their history keeps its name. */
  async remove(id: string, adminId: string) {
    objectId(id, "model ID");
    const doc = await this.deps.models.summary(id);
    if (!doc) throw new NotFoundError("Model not found");
    const used = await this.deps.runs.hasRuns(id);
    if (doc.isDefault) await this.clearDefault();
    if (used) await this.deps.models.archive(id, adminId);
    else await this.deps.models.delete(id);
    this.deps.registry.invalidate(id);
    await this.audit.log({ action: AuditAction.LLM_MODEL_DELETE, userId: adminId, targetType: "llm_model", targetId: id, details: { key: doc.key, archived: Boolean(used) } });
    return { deleted: !used, archived: Boolean(used) };
  }

  async setDefault(id: string, adminId: string, { audit = true } = {}) {
    objectId(id, "model ID");
    const model = await this.deps.models.summary(id);
    if (!model) throw new NotFoundError("Model not found");
    if (!model.enabled) throw new BadRequestError("Turn the model on before making it the default.");
    const view = await this.deps.models.makeDefault(id);
    await this.settings.setDefaultModel(id, adminId);
    if (audit) await this.audit.log({ action: AuditAction.LLM_MODEL_UPDATE, userId: adminId, targetType: "llm_model", targetId: id, details: { changed: ["isDefault"] } });
    return view;
  }

  private async clearDefault() {
    await this.deps.models.clearDefault();
    await this.settings.clearDefaultModel();
  }

  /**
   * Lists the models a provider offers for a key: chat models first, the rest marked with why they cannot draw
   * architectures, free ones flagged. The key is used for this request only; `fromModelId` reuses a stored key.
   */
  async discover(body: unknown) {
    const input = asBody(body);
    if (!LLM_PROVIDERS.includes(input.provider as LlmProvider)) throw new BadRequestError(`provider must be one of: ${LLM_PROVIDERS.join(", ")}.`);
    const provider = input.provider as LlmProvider;
    let baseUrl: string | undefined;
    if (typeof input.baseUrl === "string" && input.baseUrl.trim()) {
      try { const u = new URL(input.baseUrl.trim()); if (!/^https?:$/.test(u.protocol)) throw new Error(); } catch { throw new BadRequestError("baseUrl must be an http(s) URL."); }
      baseUrl = input.baseUrl.trim();
    }
    let apiKey = typeof input.apiKey === "string" && input.apiKey.trim() ? input.apiKey.trim() : undefined;
    if (!apiKey && typeof input.fromModelId === "string" && input.fromModelId) {
      const source = await this.deps.models.withSecret(objectId(input.fromModelId, "model ID"));
      if (!source) throw new NotFoundError("Model not found");
      if (this.deps.registry.availability(source).keyState === "unreadable") throw new BadRequestError(FAULT_TEXT.key_unreadable);
      if (source.apiKey?.ciphertext) apiKey = this.deps.registry.unseal(source.apiKey);
    }
    // A provider that cannot be asked is a BadRequestError with its reason.
    const models = await this.deps.registry.discover({ provider, baseUrl, apiKey });
    const have = new Set(await this.deps.models.registeredModels(provider, baseUrl));
    return { models: models.map(m => ({ ...m, registered: have.has(m.id) })) };
  }

  /** Sends a tiny request to the model and stores the outcome as its health. */
  async test(id: string, adminId: string) {
    objectId(id, "model ID");
    const row = await this.deps.models.withSecret(id);
    if (!row) throw new NotFoundError("Model not found");
    let result: ModelProbeResult;
    const fault = this.deps.registry.availability(row).fault;
    try {
      result = fault ? { status: "down", latencyMs: 0, usage: null, error: FAULT_TEXT[fault], errorKind: fault } : await this.deps.registry.probe(row);
    } catch (error) {
      result = { status: "down" as const, latencyMs: 0, usage: null, error: error instanceof Error ? error.message : "Misconfigured", errorKind: "configuration" };
    }
    const health = { status: result.status, checkedAt: new Date(), latencyMs: result.latencyMs, ...(result.error ? { lastError: result.error } : {}), ...(result.errorKind ? { lastErrorKind: result.errorKind } : {}) };
    // Replaces the whole object, so an earlier error does not linger after a successful check.
    await this.deps.models.setHealth(id, health);
    await this.audit.log({ action: AuditAction.LLM_MODEL_TEST, userId: adminId, targetType: "llm_model", targetId: id, details: { status: result.status, latencyMs: result.latencyMs } });
    return { ...result, checkedAt: health.checkedAt };
  }

  /** Probes every enabled model; used by the "check all" button. */
  async testAll(adminId: string) {
    const ids = await this.deps.models.enabledIds();
    const results = [];
    for (const id of ids) results.push({ id, ...(await this.test(id, adminId)) });
    return { results };
  }

  async usage(query: Body) {
    const date = (v: unknown, end = false) => {
      if (typeof v !== "string" || !v) return undefined;
      const d = new Date(v);
      if (Number.isNaN(d.getTime())) throw new BadRequestError("from/to must be dates (YYYY-MM-DD).");
      if (end && /^\d{4}-\d{2}-\d{2}$/.test(v)) d.setUTCHours(23, 59, 59, 999);
      return d;
    };
    const groupBy = query.groupBy === "model" || query.groupBy === "user" ? query.groupBy : "day";
    return this.deps.runs.usage({
      from: date(query.from) ?? new Date(Date.now() - 30 * 86_400_000), to: date(query.to, true),
      modelId: typeof query.modelId === "string" && query.modelId ? query.modelId : undefined,
      userId: typeof query.userId === "string" && query.userId ? query.userId : undefined,
      groupBy,
    });
  }

  async leaderboard(query: Body) {
    const q: LeaderboardQuery = {};
    if (query.mode === "refine" || query.mode === "name-only") q.mode = query.mode;
    if (query.purpose === "user" || query.purpose === "benchmark" || query.purpose === "all") q.purpose = query.purpose;
    if (["balanced", "quality", "budget", "custom"].includes(String(query.preset))) q.preset = query.preset as LeaderboardQuery["preset"];
    if (query.windowDays !== undefined && query.windowDays !== "") q.windowDays = Math.round(number(query.windowDays, "windowDays", { min: 1, max: 365 }));
    if (typeof query.benchmarkId === "string" && query.benchmarkId) q.benchmarkId = query.benchmarkId;
    return this.deps.runs.leaderboard(q);
  }

  /** Projects with their recent snapshots, to pick what a benchmark runs on. */
  async benchmarkTargets() {
    return { projects: await this.deps.benchmarks.targets() };
  }

  async startBenchmark(body: unknown, adminId: string) {
    const input = asBody(body);
    const projectId = objectId(input.projectId, "workspace ID");
    const snapshotId = objectId(input.snapshotId, "snapshot ID");
    const ids = Array.isArray(input.modelIds) ? [...new Set(input.modelIds.map(String))] : [];
    if (ids.length < 2 || ids.length > 8) throw new BadRequestError("Pick between 2 and 8 models to compare.");
    ids.forEach(id => objectId(id, "model ID"));
    const models = await this.deps.models.enabledStates(ids);
    if (models.length !== ids.length) throw new NotFoundError("One of the models was not found");
    const off = models.filter(m => !m.enabled);
    if (off.length) throw new BadRequestError(`Turn on ${off.map(m => m.displayName).join(", ")} first.`);
    if (!await this.deps.benchmarks.snapshotInProject(snapshotId, projectId)) throw new NotFoundError("Snapshot not found in this workspace");
    const benchmarkId = new mongoose.Types.ObjectId().toString();
    const jobId = await this.deps.mining.startBenchmark(projectId, adminId, snapshotId, ids, benchmarkId);
    await this.audit.log({ action: AuditAction.LLM_BENCHMARK_START, userId: adminId, targetType: "project", targetId: projectId, details: { snapshotId, modelIds: ids, benchmarkId, jobId } });
    return { jobId, benchmarkId };
  }

  /** Past benchmarks, newest first. */
  async benchmarks() {
    const rows = await this.deps.runs.recentBenchmarks(50);
    const names = await this.deps.benchmarks.projectNames(rows.map(r => r.projectId));
    return { benchmarks: rows.map(r => ({ id: r.id, projectId: r.projectId, projectName: names.get(String(r.projectId)) ?? null, snapshotId: r.snapshotId, startedAt: r.startedAt, runs: r.runs, models: r.models, jobId: r.jobId })) };
  }

  async benchmark(benchmarkId: string) {
    const runs = await this.deps.runs.benchmarkRuns(benchmarkId);
    if (!runs.length) throw new NotFoundError("Benchmark not found");
    const board = await this.deps.runs.leaderboard({ benchmarkId, purpose: "benchmark" });
    return {
      id: benchmarkId, projectId: runs[0].projectId, snapshotId: runs[0].snapshotId,
      runs: runs.map(r => ({ id: r.id, modelId: r.modelId, model: r.model, provider: r.provider, status: r.status, usage: r.usage, latencyMs: r.latencyMs, cost: r.cost, quality: r.quality, fallbackReason: r.fallbackReason, createdAt: r.createdAt })),
      leaderboard: { ...board, rows: board.rows.filter(r => r.stats.n > 0) },
    };
  }
}
