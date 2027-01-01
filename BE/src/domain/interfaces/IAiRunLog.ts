import type { ModelScore, ModelStats, ScorePreset, ScoreWeights } from "../architecture/llm/metrics.js";

/** One page of AI runs, newest first, with the totals of every run that matches. */
export interface AiRunPage {
  runs: Record<string, unknown>[];
  totals: { runs: number; inputTokens: number; outputTokens: number; totalTokens: number; cost: number };
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface LeaderboardQuery { mode?: "refine" | "name-only"; windowDays?: number; purpose?: "user" | "benchmark" | "all"; preset?: ScorePreset | "custom"; benchmarkId?: string }

/** A model's place on the leaderboard: its runs' statistics and its score. */
export type LeaderboardRow = ModelScore & {
  modelId: string | null;
  key: string;
  displayName: string;
  provider: string;
  model: string;
  enabled: boolean;
  health: string;
  stats: Omit<ModelStats, "costPerSuccess"> & { costPerSuccess: number | null };
};

export interface AiLeaderboard {
  windowDays: number;
  mode: string | null;
  purpose: string;
  preset: string;
  weights: ScoreWeights;
  rows: LeaderboardRow[];
  recommendedModelId: string | null;
}

/** Usage for administrators: totals, and a breakdown by day, model or user. */
export interface AiUsageReport { totals: unknown; groupBy: string; rows: unknown[] }

/** One model's runs over a period. */
export interface ModelUsage { modelId: string; runs: number; totalTokens: number; cost: number; /** Runs without a price: not in `cost`. */ unpricedRuns?: number; lastRunAt: Date | null }

/** A past benchmark: several models asked the same thing about one snapshot. */
export interface BenchmarkSummary { id: string; projectId: string; snapshotId: string; startedAt: Date; runs: number; models: string[]; jobId?: string }

/** One run of a benchmark. */
export interface BenchmarkRun {
  id: string; projectId: string; snapshotId: string; modelId: string | null; model: string; provider: string; status: string;
  usage: unknown; latencyMs: number; cost: unknown; quality: unknown; fallbackReason?: string; createdAt: Date;
}

/** The record of every request to an AI model: who, which workspace, which model, tokens, cost and outcome. */
export interface IAiRunLog {
  listForProject(projectId: string, query: { page?: number; limit?: number; userId?: string }): Promise<AiRunPage>;
  listForUser(userId: string, query: { projectId?: string; page?: number; limit?: number }): Promise<AiRunPage>;
  /** A user's verdict on an architecture a model drew; fails when the run is not theirs or drew nothing. */
  setFeedback(runId: string, userId: string, rating: 0 | 1): Promise<Record<string, unknown>>;
  usage(query: { from?: Date; to?: Date; modelId?: string; userId?: string; groupBy?: "day" | "model" | "user" }): Promise<AiUsageReport>;
  leaderboard(query?: LeaderboardQuery): Promise<AiLeaderboard>;
  /** Runs per model since a date. */
  usageByModelSince(since: Date): Promise<ModelUsage[]>;
  hasRuns(modelId: string): Promise<boolean>;
  /** The most recent benchmarks, newest first. */
  recentBenchmarks(limit: number): Promise<BenchmarkSummary[]>;
  /** The runs of one benchmark, oldest first. */
  benchmarkRuns(benchmarkId: string): Promise<BenchmarkRun[]>;
}
