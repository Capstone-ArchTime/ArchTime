import type { IRepoHistory } from "../entities/Project.js";
import type { ForecastWarning, MachineRoom, MiningPace } from "../mining/miningForecast.js";
import type { MineRequest } from "../mining/miningPlan.js";
import type { ProjectRef } from "./IProjectLookup.js";

/** Exact commit counts for a prospective range. */
export interface MiningEstimate {
  inRange: number;
  alreadyMined: number;
  toMine: number;
  batchSize: number;
  batchCount: number;
  /** About how long, from this workspace's own runs; null when none was measured. */
  seconds: number | null;
  /** So many commits that it is worth asking first. */
  large: boolean;
  warnings: ForecastWarning[];
}

/** What has been mined of a project, what is left and which job is running. */
export interface MiningOverview {
  project: { id: string; name: string; status: string };
  history: IRepoHistory | null;
  mined: { count: number; firstDate: Date | null; lastDate: Date | null; monthly: { month: string; commits: number }[] };
  remaining: number | null;
  activeJob: unknown;
  lastJob: unknown;
  /** How often a confirmed workspace is checked for new commits by itself; 0 when off. */
  autoCheckMinutes: number;
  pace: MiningPace | null;
  /** What the server has left; a number it cannot tell is null. */
  resources: MachineRoom;
}

/** A job as stored, after it was cancelled or told to stop. */
export type MiningJobRecord = Record<string, unknown> & { projectId: string; status: string };

/** The background jobs that read a repository: scanning, mining, AI grouping and benchmarks. Who may start one is checked by the caller. */
export interface IMiningJobQueue {
  startScan(projectId: string, userId: string): Promise<string>;
  startMining(projectId: string, userId: string, request?: MineRequest): Promise<string>;
  startAbstract(projectId: string, userId: string, snapshotId?: string, modelId?: string): Promise<string>;
  startBenchmark(projectId: string, userId: string, snapshotId: string, modelIds: string[], benchmarkId: string): Promise<string>;
  /** Cancels a queued job at once, or tells a running worker to stop after its current commit. */
  cancel(jobId: string, options?: { by?: string; stage?: string }): Promise<MiningJobRecord>;
  estimate(project: ProjectRef, request: MineRequest): Promise<MiningEstimate>;
  overview(project: ProjectRef): Promise<MiningOverview>;
  /** Removes everything mining created for a deleted project. */
  purgeProject(projectId: string): Promise<void>;
}
