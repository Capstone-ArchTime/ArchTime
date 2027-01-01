import type { IAiModelRegistry } from "../../domain/interfaces/IAiModelRegistry.js";
import type { BenchmarkRun, IAiRunLog } from "../../domain/interfaces/IAiRunLog.js";
import { BadRequestError } from "../../shared/errors/AppError.js";
import { LlmRunModel, UNPRICED_RUN } from "../database/models/LlmRunModel.js";
import { discoverModels, DiscoveryError } from "../llm/discover.js";
import { LlmModelRegistry } from "../llm/registry.js";
import { getLlmRuntime, refineOptionsFromEnv } from "../llm/runtime.js";
import { seal, unseal } from "../llm/secrets.js";
import { MongoAiBenchmarkTargets } from "../repositories/MongoAiBenchmarkTargets.js";
import { MongoAiModelCatalog } from "../repositories/MongoAiModelCatalog.js";
import { MongoLlmModelRepository } from "../repositories/MongoLlmModelRepository.js";
import { MongoProjectLookup } from "../repositories/MongoProjectLookup.js";
import { MongoSnapshotRepository } from "../repositories/MongoSnapshotRepository.js";
import { AiCreditService } from "./AiCreditService.js";
import { probeModel } from "./LlmHealthService.js";
import { LlmRunService } from "./LlmRunService.js";
import { miningJobQueue } from "./MiningService.js";

// The AI model registry, the run log and the providers as the application layer sees them. Every call goes to the
// service when it is made, so a test that replaces a service method is still used.

export const aiRunLog: IAiRunLog = {
  listForProject: (projectId, query) => LlmRunService.listForProject(projectId, query),
  listForUser: (userId, query) => LlmRunService.listForUser(userId, query),
  setFeedback: (runId, userId, rating) => LlmRunService.setFeedback(runId, userId, rating),
  usage: (query) => LlmRunService.usage(query),
  leaderboard: (query) => LlmRunService.leaderboard(query),
  async usageByModelSince(since) {
    const rows = await LlmRunModel.aggregate([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: "$modelId", runs: { $sum: 1 }, totalTokens: { $sum: "$usage.totalTokens" }, cost: { $sum: "$cost.amount" }, unpricedRuns: { $sum: { $cond: [UNPRICED_RUN, 1, 0] } }, lastRunAt: { $max: "$createdAt" } } },
    ]);
    return rows.map(u => ({ modelId: String(u._id), runs: u.runs, totalTokens: u.totalTokens, cost: u.cost, unpricedRuns: u.unpricedRuns, lastRunAt: u.lastRunAt ?? null }));
  },
  async hasRuns(modelId) {
    return Boolean(await LlmRunModel.exists({ modelId }));
  },
  async recentBenchmarks(limit) {
    const rows = await LlmRunModel.aggregate([
      { $match: { purpose: "benchmark", benchmarkId: { $exists: true } } },
      { $group: { _id: "$benchmarkId", projectId: { $first: "$projectId" }, snapshotId: { $first: "$snapshotId" }, startedAt: { $min: "$createdAt" }, runs: { $sum: 1 }, models: { $addToSet: "$model" }, jobId: { $first: "$jobId" } } },
      { $sort: { startedAt: -1 } },
      { $limit: limit },
    ]);
    return rows.map(r => ({ id: r._id, projectId: r.projectId, snapshotId: r.snapshotId, startedAt: r.startedAt, runs: r.runs, models: r.models, jobId: r.jobId }));
  },
  async benchmarkRuns(benchmarkId) {
    const runs = await LlmRunModel.find({ benchmarkId }).sort({ createdAt: 1 }).lean();
    return runs.map(r => ({
      id: String(r._id), projectId: r.projectId, snapshotId: r.snapshotId, modelId: r.modelId, model: r.model, provider: r.provider, status: r.status,
      usage: r.usage, latencyMs: r.latencyMs, cost: r.cost, quality: r.quality, fallbackReason: r.fallbackReason, createdAt: r.createdAt,
    }) as BenchmarkRun);
  },
};

export const aiModelRegistry: IAiModelRegistry = {
  describe: (row) => LlmModelRegistry.describe(row),
  access: (row) => LlmModelRegistry.access(row),
  availability: (row) => LlmModelRegistry.availability(row),
  invalidate: (id) => LlmModelRegistry.invalidate(id),
  policyFor: (projectId) => LlmModelRegistry.policyFor(projectId),
  serverCapability: () => getLlmRuntime().capability,
  refineOptions: () => refineOptionsFromEnv(),
  maxRefineFiles: () => refineOptionsFromEnv().maxRefineFiles,
  probe: (row) => probeModel(LlmModelRegistry.clientForRow(row as any)),
  async discover(input) {
    try {
      return await discoverModels(input);
    } catch (error) {
      if (error instanceof DiscoveryError) throw new BadRequestError(error.message);
      throw error;
    }
  },
  seal: (plain) => seal(plain),
  unseal: (sealed) => unseal(sealed),
};

/** Everything UserLlmUseCases and AdminLlmUseCases need besides the audit log and the system settings. */
export function llmDependencies() {
  return {
    models: new MongoLlmModelRepository(), catalog: new MongoAiModelCatalog(), registry: aiModelRegistry, runs: aiRunLog,
    benchmarks: new MongoAiBenchmarkTargets(), snapshots: new MongoSnapshotRepository(), projects: new MongoProjectLookup(), mining: miningJobQueue,
    access: { resolveForProject: (projectId: string, modelId?: string | null, options?: Parameters<typeof LlmModelRegistry.resolveForProject>[2]) => LlmModelRegistry.resolveForProject(projectId, modelId, options) },
    credit: { forProject: (projectId: string, viewerId: string) => AiCreditService.viewFor(projectId, viewerId) },
  };
}
