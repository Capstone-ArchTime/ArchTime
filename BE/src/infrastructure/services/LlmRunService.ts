import { ProjectModel } from "../database/models/ProjectModel.js";
import mongoose from "mongoose";
import type { MappingComponent } from "../../domain/architecture/buildView.js";
import type { ValidationResult } from "../../domain/architecture/types.js";
import type { ViewAssessment } from "../../domain/architecture/quality.js";
import { issueCount } from "../../domain/architecture/llm/types.js";
import type { LlmUsage, RefineReceipt, UsageTotals } from "../../domain/architecture/llm/types.js";
import { modelStats, modularity, normalizeWeights, priceState, runCost, runQuality, SCORE_PRESETS, scoreModels } from "../../domain/architecture/llm/metrics.js";
import type { ModelCandidate, ModelStats, Pricing, RunSample, RunStatus, ScorePreset, ScoreWeights } from "../../domain/architecture/llm/metrics.js";
import { LlmRunModel, UNPRICED_RUN, wasUnpriced } from "../database/models/LlmRunModel.js";
import type { ILlmRun } from "../database/models/LlmRunModel.js";
import { LlmModelModel } from "../database/models/LlmModelModel.js";
import { SystemSettingsModel } from "../database/models/SystemSettingsModel.js";
import { LlmModelRegistry, type ResolvedModel } from "../llm/registry.js";
import { NotFoundError } from "../../shared/errors/AppError.js";
import { AiCreditService } from "./AiCreditService.js";
import type { RecordChatRunInput } from "../../domain/architecture/llm/models.js";
import type { LeaderboardQuery } from "../../domain/interfaces/IAiRunLog.js";

export interface RecordRunInput {
  projectId: string;
  snapshotId: string;
  userId?: string;
  jobId?: string;
  purpose: "user" | "benchmark";
  benchmarkId?: string;
  model: Pick<ResolvedModel, "modelId" | "modelKey" | "pricing" | "client">;
  receipt: RefineReceipt;
  files: string[];
  edges: { source: string; target: string }[];
  initial: MappingComponent[];
  components: MappingComponent[];
  validation: ValidationResult;
  /** Structure of the stored view; absent in callers that do not build one. */
  assessment?: ViewAssessment;
  maxMoveRatio: number;
  wallMs: number;
}

/** What a run cost at the model's price, with the price itself so a later change of price does not rewrite history. */
const costOf = (usage: UsageTotals, pricing: Pricing | null | undefined, external: boolean): ILlmRun["cost"] => ({
  // A part of a price (cached input only) gives no amount: it would pass for the whole.
  ...(priceState(pricing, !external) === "unset" ? { amount: 0, priced: false } : { amount: runCost(usage, pricing), priced: true }), currency: pricing?.currency ?? "USD",
  ...(pricing ? { pricing: { inputPerMTok: pricing.inputPerMTok, outputPerMTok: pricing.outputPerMTok, ...(pricing.cacheReadPerMTok !== undefined ? { cacheReadPerMTok: pricing.cacheReadPerMTok } : {}) } } : {}),
});

const groupsOf = (components: MappingComponent[]) => new Map(components.flatMap(c => c.memberIds.map(f => [f, c.id] as [string, string])));

export function statusOf(receipt: RefineReceipt): RunStatus {
  if (receipt.accepted) return "accepted";
  if (receipt.fallbackReason === "cancelled") return "cancelled";
  return "fallback";
}

const unpricedRuns = { $sum: { $cond: [UNPRICED_RUN, 1, 0] } };

/** Builds the stored record for a finished refinement: usage, cost and the quality signals (see metrics.ts). */
export function buildRun(input: RecordRunInput): Omit<ILlmRun, "createdAt"> {
  const { receipt } = input;
  const usage = receipt.usage ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, reasoningTokens: 0, totalTokens: 0, estimated: false };
  // Waiting out a rate limit, or retreating to names only, says nothing about the answer: such attempts are not counted.
  const attemptsUsed = receipt.attempts.filter(a => a.errorKind !== 'rate_limit' && a.errorKind !== 'too_large' && !(a.errorKind === 'truncated' && receipt.narrowed)).length || receipt.attempts.length;
  // Without an accepted answer the view is ArchTime's own grouping: what counts against the run is what was wrong with its last answer.
  const errors = receipt.accepted ? input.validation.issues.filter(i => i.severity === "error").length : issueCount(receipt.attempts[receipt.attempts.length - 1]?.issues ?? []);
  const warnings = receipt.accepted ? input.validation.issues.length - errors : 0;
  const mod = modularity(input.files, input.edges, groupsOf(input.components));
  const baseline = modularity(input.files, input.edges, groupsOf(input.initial));
  const quality = runQuality({
    accepted: receipt.accepted, mode: receipt.mode, attemptsUsed, validation: { errors, warnings },
    modularity: mod, baselineModularity: baseline, roles: input.components.map(c => c.role), movedRatio: receipt.movedRatio, maxMoveRatio: input.maxMoveRatio,
    ...(input.assessment ? {
      grounding: input.assessment.grounding.score, acyclicity: input.assessment.acyclicity.score,
      layering: input.assessment.layering.score, balance: input.assessment.balance,
    } : {}),
  });
  const a = input.assessment;
  const lastError = [...receipt.attempts].reverse().find(a => a.errorKind)?.errorKind;
  const status = statusOf(receipt);
  const pricing = input.model.pricing;
  return {
    projectId: input.projectId, snapshotId: input.snapshotId, userId: input.userId ?? "system", jobId: input.jobId,
    modelId: input.model.modelId, modelKey: input.model.modelKey, provider: receipt.provider, model: receipt.model,
    purpose: input.purpose, ...(input.benchmarkId ? { benchmarkId: input.benchmarkId } : {}),
    mode: receipt.mode, filesSent: receipt.filesSent, status,
    // A provider error only counts against the model when it is why the run ended without an answer.
    ...(lastError && status !== "accepted" ? { errorKind: lastError } : {}),
    ...(receipt.fallbackReason ? { fallbackReason: receipt.fallbackReason.slice(0, 500) } : {}),
    attempts: receipt.attempts.map(a => ({
      n: a.n, ok: a.ok, issueCodes: [...new Set(a.issues.map(i => i.code))], issues: issueCount(a.issues),
      inputTokens: a.usage?.inputTokens ?? 0, outputTokens: a.usage?.outputTokens ?? 0, latencyMs: a.latencyMs ?? 0, ...(a.errorKind ? { errorKind: a.errorKind } : {}),
    })),
    usage, latencyMs: receipt.latencyMs ?? 0, wallMs: input.wallMs,
    cost: costOf(usage, pricing, input.model.client?.info.external ?? true),
    quality: {
      ...quality, errors, warnings, modularity: round(mod), baselineModularity: round(baseline),
      ...(receipt.movedRatio !== undefined ? { movedRatio: receipt.movedRatio } : {}), attemptsUsed, components: input.components.length,
      ...(a ? {
        ungrounded: a.grounding.ungrounded.slice(0, 10), cycles: a.acyclicity.cycles.length, layerViolations: a.layering.violations.length,
        ...(a.agreement ? { agreement: a.agreement.score } : {}), ...(a.stability ? { stability: a.stability.score } : {}),
      } : {}),
    },
  };
}

export type { RecordChatRunInput };

/**
 * Builds the stored record of one question to the mentor: who asked, about which workspace, which model, tokens, cost and
 * outcome. It holds no question or answer text (the saved conversation has those) and no quality, which only drawing an
 * architecture is scored on.
 */
export function buildChatRun(input: RecordChatRunInput): Omit<ILlmRun, "createdAt"> {
  const u = input.usage;
  const usage: UsageTotals = {
    inputTokens: u?.inputTokens ?? 0, outputTokens: u?.outputTokens ?? 0, cacheReadTokens: u?.cacheReadTokens ?? 0,
    reasoningTokens: u?.reasoningTokens ?? 0, totalTokens: (u?.inputTokens ?? 0) + (u?.outputTokens ?? 0), estimated: u?.estimated ?? false,
  };
  const accepted = input.status === "accepted";
  const errorKind = !accepted && input.errorKind ? { errorKind: input.errorKind } : {};
  const { info } = input.model.client;
  return {
    projectId: input.projectId, userId: input.userId, ...(input.conversationId ? { conversationId: input.conversationId } : {}), ...(input.snapshotId ? { snapshotId: input.snapshotId } : {}),
    modelId: input.model.modelId, modelKey: input.model.modelKey, provider: info.provider, model: info.model,
    purpose: "user", mode: input.mode ?? "chat", filesSent: 0, status: input.status, ...errorKind,
    attempts: [{ n: 1, ok: accepted, issueCodes: [], inputTokens: usage.inputTokens, outputTokens: usage.outputTokens, latencyMs: input.latencyMs, ...errorKind }],
    usage, latencyMs: input.latencyMs, wallMs: input.wallMs,
    cost: costOf(usage, input.model.pricing, info.external),
  };
}

const round = (x: number) => Math.round(x * 10_000) / 10_000;
/** A user's verdict, when given, counts for a fifth of the run's quality. */
export const ratedQuality = (score: number, feedback?: { rating?: number } | null) =>
  feedback && (feedback.rating === 0 || feedback.rating === 1) ? 0.8 * score + 0.2 * feedback.rating : score;

const toSample = (r: Pick<ILlmRun, "status" | "errorKind" | "quality" | "filesSent" | "latencyMs" | "usage" | "cost" | "feedback" | "provider">): RunSample => ({
  status: r.status, errorKind: r.errorKind, attemptsUsed: r.quality?.attemptsUsed ?? 1, filesSent: r.filesSent, quality: ratedQuality(r.quality?.score ?? 0, r.feedback),
  latencyMs: r.latencyMs ?? 0, totalTokens: r.usage?.totalTokens ?? 0, cost: wasUnpriced(r) ? null : r.cost?.amount ?? 0,
  ...(typeof r.quality?.G === "number" ? { grounding: r.quality.G } : {}),
  ...(typeof r.quality?.agreement === "number" ? { agreement: r.quality.agreement } : {}),
  ...(typeof r.quality?.stability === "number" ? { stability: r.quality.stability } : {}),
});

export type { LeaderboardQuery };

/**
 * What a real request showed about a model: an answer proves that it works, a refused key or an empty account that it does
 * not. Anything else (a limit, a slow network, a refusal) can be over in a moment and is left to the administrator's check.
 */
async function noteHealth(run: Pick<ILlmRun, "modelId" | "status" | "errorKind" | "latencyMs">): Promise<void> {
  // Like the accounting, it never waits for a connection and never fails what it is told about.
  if (!run.modelId || !mongoose.isValidObjectId(run.modelId) || mongoose.connection.readyState !== 1) return;
  try {
    const at = { "health.checkedAt": new Date() };
    if (run.status === "accepted") {
      await LlmModelModel.updateOne({ _id: run.modelId, $or: [{ "health.status": { $ne: "up" } }, { "health.checkedAt": { $not: { $gt: new Date(Date.now() - 3_600_000) } } }] }, { $set: { ...at, "health.status": "up" }, $unset: { "health.lastError": 1, "health.lastErrorKind": 1, "health.latencyMs": 1 } }, { timestamps: false });
    } else if (run.errorKind === "auth" || run.errorKind === "billing") {
      await LlmModelModel.updateOne({ _id: run.modelId }, { $set: { ...at, "health.status": "down", "health.lastErrorKind": run.errorKind, "health.lastError": run.errorKind === "auth" ? "The provider refused the API key." : "The provider account has no credit left." } }, { timestamps: false });
    }
  } catch (error) {
    console.warn(`[llm] could not update the state of model ${run.modelId}:`, error instanceof Error ? error.message : error);
  }
}

/** The organization owning a project now; the run is charged to it (UC-30). */
async function owningOrganization(projectId: string): Promise<string | null> {
  // Accounting never waits on, or fails because of, this lookup: without a connection the run is simply not attributed.
  if (!mongoose.isValidObjectId(projectId) || mongoose.connection.readyState !== 1) return null;
  try {
    const project = await ProjectModel.findById(projectId).select("organizationId").lean<{ organizationId?: string | null }>();
    return project?.organizationId ? String(project.organizationId) : null;
  } catch {
    return null;
  }
}

export interface OrganizationCostRow { projectId: string; projectName: string; runs: number; inputTokens: number; outputTokens: number; totalTokens: number; cost: number; currency: string; /** Runs without a price: not in `cost`. */ unpricedRuns: number }

export class LlmRunService {
  /** Stores the run. Accounting must never break a refinement, so a failure is logged and null returned. */
  static async record(input: RecordRunInput): Promise<{ id: string; cost: { amount: number; currency: string; priced: boolean } } | null> {
    try {
      const run = buildRun(input);
      const doc = await LlmRunModel.create({ ...run, organizationId: await owningOrganization(input.projectId) });
      if (run.purpose === "user") await AiCreditService.charge(input.projectId, run.cost.amount);
      await noteHealth(run);
      return { id: String(doc._id ?? (doc as any).id), cost: { amount: run.cost.amount, currency: run.cost.currency, priced: run.cost.priced !== false } };
    } catch (error) {
      console.warn(`[llm] could not record a run for project ${input.projectId}:`, error instanceof Error ? error.message : error);
      return null;
    }
  }

  /** Stores one question to the mentor. Like record(), it must never break what it accounts for: a failure is logged and null returned. */
  static async recordChat(input: RecordChatRunInput): Promise<{ id: string; cost: { amount: number; currency: string; priced: boolean } } | null> {
    try {
      const run = buildChatRun(input);
      const doc = await LlmRunModel.create({ ...run, organizationId: await owningOrganization(input.projectId) });
      await AiCreditService.charge(input.projectId, run.cost.amount);
      await noteHealth(run);
      return { id: String(doc._id ?? (doc as any).id), cost: { amount: run.cost.amount, currency: run.cost.currency, priced: run.cost.priced !== false } };
    } catch (error) {
      console.warn(`[llm] could not record a chat run for project ${input.projectId}:`, error instanceof Error ? error.message : error);
      return null;
    }
  }

  /**
   * AI usage and cost of an organization per project over a period (UC-30): runs charged to the organization, plus runs
   * recorded before runs carried their organization on projects it owns now. Never broken down per member.
   */
  static async costByProject(organizationId: string, period: { from?: Date; to?: Date } = {}): Promise<{ projects: OrganizationCostRow[]; total: Omit<OrganizationCostRow, "projectId" | "projectName"> }> {
    const projects = await ProjectModel.find({ organizationId }).select("_id name").lean<{ _id: unknown; name: string }[]>();
    const owned = projects.map(p => String(p._id));
    const createdAt: Record<string, Date> = {};
    if (period.from) createdAt.$gte = period.from;
    if (period.to) createdAt.$lte = period.to;
    const match: Record<string, unknown> = {
      purpose: "user",
      $or: [{ organizationId }, { organizationId: { $in: [null, undefined] }, projectId: { $in: owned } }],
      ...(Object.keys(createdAt).length ? { createdAt } : {}),
    };
    const rows = await LlmRunModel.aggregate<{ _id: string; runs: number; inputTokens: number; outputTokens: number; totalTokens: number; cost: number; currency: string; unpricedRuns: number }>([
      { $match: match },
      { $group: {
        _id: "$projectId", runs: { $sum: 1 },
        inputTokens: { $sum: { $ifNull: ["$usage.inputTokens", 0] } }, outputTokens: { $sum: { $ifNull: ["$usage.outputTokens", 0] } },
        totalTokens: { $sum: { $ifNull: ["$usage.totalTokens", 0] } }, cost: { $sum: { $ifNull: ["$cost.amount", 0] } }, currency: { $first: "$cost.currency" }, unpricedRuns,
      } },
      { $sort: { cost: -1, totalTokens: -1 } },
    ]);
    const names = new Map(projects.map(p => [String(p._id), p.name]));
    const round = (x: number) => Math.round(x * 1e6) / 1e6;
    const list = rows.map(r => ({
      projectId: String(r._id), projectName: names.get(String(r._id)) ?? "(moved or deleted workspace)", runs: r.runs,
      inputTokens: r.inputTokens, outputTokens: r.outputTokens, totalTokens: r.totalTokens, cost: round(r.cost), currency: r.currency ?? "USD", unpricedRuns: r.unpricedRuns,
    }));
    const sum = (k: "runs" | "inputTokens" | "outputTokens" | "totalTokens" | "cost" | "unpricedRuns") => list.reduce((s, r) => s + r[k], 0);
    return {
      projects: list,
      total: { runs: sum("runs"), inputTokens: sum("inputTokens"), outputTokens: sum("outputTokens"), totalTokens: sum("totalTokens"), cost: round(sum("cost")), unpricedRuns: sum("unpricedRuns"), currency: list[0]?.currency ?? "USD" },
    };
  }

  static async listForUser(userId: string, query: { projectId?: string; page?: number; limit?: number }) {
    const filter: Record<string, unknown> = { userId, purpose: "user" };
    if (query.projectId) filter.projectId = query.projectId;
    return this.page(filter, query);
  }

  /** `userId` limits the list to one person's runs, for someone who may read the project but not see everyone's AI use. */
  static async listForProject(projectId: string, query: { page?: number; limit?: number; userId?: string }) {
    return this.page({ projectId, purpose: "user", ...(query.userId ? { userId: query.userId } : {}) }, query);
  }

  private static async page(filter: Record<string, unknown>, query: { page?: number; limit?: number }) {
    const page = Math.max(1, Math.floor(Number(query.page) || 1));
    const limit = Math.min(100, Math.max(1, Math.floor(Number(query.limit) || 20)));
    const [runs, total, totals] = await Promise.all([
      LlmRunModel.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate("projectId", "name").lean(),
      LlmRunModel.countDocuments(filter),
      LlmRunModel.aggregate([{ $match: filter }, { $group: {
        _id: null, runs: { $sum: 1 }, inputTokens: { $sum: "$usage.inputTokens" }, outputTokens: { $sum: "$usage.outputTokens" },
        totalTokens: { $sum: "$usage.totalTokens" }, cost: { $sum: "$cost.amount" }, unpricedRuns,
      } }]),
    ]);
    const t = totals[0] ?? { runs: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, cost: 0, unpricedRuns: 0 };
    return {
      runs: runs.map(present),
      totals: { runs: t.runs, inputTokens: t.inputTokens, outputTokens: t.outputTokens, totalTokens: t.totalTokens, cost: Math.round(t.cost * 1e6) / 1e6, unpricedRuns: t.unpricedRuns ?? 0 },
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  static async setFeedback(runId: string, userId: string, rating: 0 | 1) {
    if (!mongoose.isValidObjectId(runId)) throw new NotFoundError("Run not found");
    // A rating is a verdict on a drawn architecture; a question to AI Insights has nothing to rate and no quality to change.
    const run = await LlmRunModel.findOneAndUpdate({ _id: runId, userId, mode: { $in: ["refine", "name-only"] } }, { $set: { feedback: { rating, at: new Date() } } }, { new: true }).lean();
    if (!run) throw new NotFoundError("Run not found");
    return present(run);
  }

  /** Usage for administrators: totals, and a breakdown by day, model or user. */
  static async usage(query: { from?: Date; to?: Date; modelId?: string; userId?: string; groupBy?: "day" | "model" | "user" }) {
    const match: Record<string, unknown> = {};
    if (query.from || query.to) match.createdAt = { ...(query.from ? { $gte: query.from } : {}), ...(query.to ? { $lte: query.to } : {}) };
    if (query.modelId) match.modelId = query.modelId;
    if (query.userId) match.userId = query.userId;
    const sums = {
      runs: { $sum: 1 },
      accepted: { $sum: { $cond: [{ $eq: ["$status", "accepted"] }, 1, 0] } },
      failed: { $sum: { $cond: [{ $in: ["$status", ["failed", "fallback"]] }, 1, 0] } },
      inputTokens: { $sum: "$usage.inputTokens" }, outputTokens: { $sum: "$usage.outputTokens" }, totalTokens: { $sum: "$usage.totalTokens" },
      cost: { $sum: "$cost.amount" }, unpricedRuns, avgLatencyMs: { $avg: "$latencyMs" },
      // Questions asked in AI Insights belong in the ledger above (runs, tokens, cost) but not in how reliable or how fast
      // drawing an architecture is: these let a reader take them out. $avg skips the nulls.
      chatRuns: { $sum: { $cond: [{ $eq: ["$mode", "chat"] }, 1, 0] } },
      chatAccepted: { $sum: { $cond: [{ $and: [{ $eq: ["$mode", "chat"] }, { $eq: ["$status", "accepted"] }] }, 1, 0] } },
      drawAvgLatencyMs: { $avg: { $cond: [{ $in: ["$mode", ["refine", "name-only"]] }, "$latencyMs", null] } },
    };
    const key = query.groupBy === "model" ? { modelKey: "$modelKey", modelId: "$modelId", model: "$model", provider: "$provider" }
      : query.groupBy === "user" ? "$userId"
      : { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } };
    const [totals, groups] = await Promise.all([
      LlmRunModel.aggregate([{ $match: match }, { $group: { _id: null, ...sums } }]),
      LlmRunModel.aggregate([{ $match: match }, { $group: { _id: key, ...sums } }, { $sort: query.groupBy === "day" || !query.groupBy ? { _id: 1 } : { totalTokens: -1 } }, { $limit: 400 }]),
    ]);
    let rows: Record<string, unknown>[] = groups.map(g => ({ ...g, key: g._id, _id: undefined }));
    if (query.groupBy === "user") {
      const ids = rows.map(r => String(r.key)).filter(id => mongoose.isValidObjectId(id));
      const users = await mongoose.model("User").find({ _id: { $in: ids } }, { name: 1, email: 1 }).lean() as { _id: unknown; name?: string; email?: string }[];
      const byId = new Map(users.map(u => [String(u._id), u]));
      rows = rows.map(r => ({ ...r, user: byId.get(String(r.key)) ? { id: String(r.key), name: byId.get(String(r.key))!.name, email: byId.get(String(r.key))!.email } : { id: String(r.key) } }));
    }
    const t = totals[0] ?? { runs: 0, accepted: 0, failed: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, cost: 0, unpricedRuns: 0, avgLatencyMs: 0, chatRuns: 0, chatAccepted: 0, drawAvgLatencyMs: null };
    delete (t as any)._id;
    return { totals: t, groupBy: query.groupBy ?? "day", rows };
  }

  /** Per-model statistics and scores over the window, with the recommended model. */
  static async leaderboard(query: LeaderboardQuery = {}) {
    const settings = await SystemSettingsModel.findOne().lean();
    const scoring = settings?.scoring;
    const windowDays = query.windowDays ?? scoring?.windowDays ?? 30;
    const presetName = query.preset ?? (scoring?.preset as ScorePreset | "custom" | undefined) ?? "balanced";
    const weights: ScoreWeights = presetName === "custom" ? normalizeWeights(scoring?.weights) : SCORE_PRESETS[presetName] ?? SCORE_PRESETS.balanced;
    const match: Record<string, unknown> = {};
    if (query.benchmarkId) match.benchmarkId = query.benchmarkId;
    else match.createdAt = { $gte: new Date(Date.now() - windowDays * 86_400_000) };
    // Models are scored on drawing architectures. Mentor chat has no quality to score, and its runs would drag the averages down.
    match.mode = query.mode ?? { $in: ["refine", "name-only"] };
    if (query.purpose && query.purpose !== "all") match.purpose = query.purpose;

    const [models, runs] = await Promise.all([
      LlmModelModel.find().lean(),
      LlmRunModel.find(match, { modelId: 1, modelKey: 1, model: 1, provider: 1, status: 1, errorKind: 1, quality: 1, filesSent: 1, latencyMs: 1, usage: 1, cost: 1, feedback: 1 }).lean(),
    ]);
    const byModel = new Map<string, RunSample[]>();
    const unpricedRows = new Set<string>();
    const labels = new Map<string, { modelKey: string; model: string; provider: string }>();
    for (const r of runs) {
      const id = r.modelId ? String(r.modelId) : `env:${r.model}`;
      if (!byModel.has(id)) byModel.set(id, []);
      byModel.get(id)!.push(toSample(r));
      if (wasUnpriced(r)) unpricedRows.add(id);
      if (!labels.has(id)) labels.set(id, { modelKey: r.modelKey, model: r.model, provider: r.provider });
    }
    const registered = new Map(models.map(m => [String(m._id), m]));
    const candidates: (ModelCandidate & { stats: ModelStats })[] = [];
    for (const m of models) candidates.push({ id: String(m._id), stats: modelStats(byModel.get(String(m._id)) ?? []), enabled: m.enabled, health: m.health?.status,
      priceUnset: priceState(m.pricing, !LlmModelRegistry.describe(m).external) === "unset" });
    for (const [id, samples] of byModel) if (!registered.has(id) && id.startsWith("env:")) candidates.push({ id, stats: modelStats(samples), enabled: false, health: "unknown", priceUnset: unpricedRows.has(id) });
    // A benchmark asks each model once, on the same input: one run each is a fair comparison.
    const scores = new Map(scoreModels(candidates, weights, query.benchmarkId ? { minRuns: 1 } : {}).map(s => [s.id, s]));
    const rows = candidates.map(c => {
      const m = registered.get(c.id);
      const label = labels.get(c.id);
      return {
        modelId: m ? c.id : null,
        key: m?.key ?? label?.modelKey ?? c.id,
        displayName: m?.displayName ?? `${label?.model ?? c.id} (server config)`,
        provider: m?.provider ?? label?.provider ?? "",
        model: m?.model ?? label?.model ?? "",
        enabled: c.enabled, health: c.health ?? "unknown",
        stats: { ...c.stats, costPerSuccess: c.stats.costKnown && Number.isFinite(c.stats.costPerSuccess) ? c.stats.costPerSuccess : null },
        ...scores.get(c.id)!,
      };
    }).sort((a, b) => b.score - a.score || b.stats.n - a.stats.n);
    return { windowDays, mode: query.mode ?? null, purpose: query.purpose ?? "all", preset: presetName, weights, rows, recommendedModelId: rows.find(r => r.recommended)?.modelId ?? null };
  }

  /** The recommended registry model for a snapshot of this many files, or null when there is not enough data. */
  static async recommendedFor(mode: "refine" | "name-only"): Promise<{ modelId: string | null; scores: Map<string, { score: number; confident: boolean; n: number }> }> {
    const board = await this.leaderboard({ mode, purpose: "all" });
    return {
      modelId: board.recommendedModelId,
      scores: new Map(board.rows.filter(r => r.modelId).map(r => [r.modelId as string, { score: r.score, confident: r.confident, n: r.stats.n }])),
    };
  }
}

/** What the API returns for a run: no internal ids beyond what the UI links to. */
function present(r: any) {
  const project = r.projectId && typeof r.projectId === "object" ? { id: String(r.projectId._id), name: r.projectId.name } : { id: String(r.projectId) };
  return {
    id: String(r._id), project, snapshotId: r.snapshotId, jobId: r.jobId, modelId: r.modelId ?? null, modelKey: r.modelKey, provider: r.provider, model: r.model,
    purpose: r.purpose, mode: r.mode, conversationId: r.conversationId, filesSent: r.filesSent, status: r.status, errorKind: r.errorKind, fallbackReason: r.fallbackReason,
    usage: r.usage, latencyMs: r.latencyMs, wallMs: r.wallMs, cost: r.cost, quality: r.mode === "chat" || r.mode === "identify" || r.mode === "path-draft" ? null : r.quality ?? null, attempts: r.attempts, feedback: r.feedback ?? null, createdAt: r.createdAt,
  };
}
