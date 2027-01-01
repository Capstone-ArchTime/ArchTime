import type { IMiningJobQueue, MiningJobRecord, MiningOverview } from "../../domain/interfaces/IMiningJobQueue.js";
import { assessSuitability } from '../../domain/mining/suitability.js';
import { filesToRead, parseContributors, parseTree, repositoryOverview } from '../../domain/mining/repositoryOverview.js';
import { simpleGit, type SimpleGit } from 'simple-git';
import fs from 'fs';
import { getHeapStatistics } from 'node:v8';
import path from 'path';
import { ProjectModel } from '../database/models/ProjectModel.js';
import { MiningJobModel, JobStatus, JobKind } from '../database/models/MiningJobModel.js';
import { SnapshotModel } from '../database/models/SnapshotModel.js';
import { EvidenceModel } from '../database/models/EvidenceModel.js';
import { BaseReadingModel } from '../database/models/BaseReadingModel.js';
import { CommitChangeModel } from '../database/models/CommitChangeModel.js';
import { ProjectStatus } from '../../domain/entities/Project.js';
import {
  DEFAULT_BATCH_SIZE,
  GIT_LOG_FORMAT,
  analysisProgress,
  capPatch,
  chunk,
  monthlyHistogram,
  orderForMining,
  parseCommitLog,
  parseTagRefs,
  redactSecret,
  selectNewCommits,
  headsOf,
  lateCommits,
  selectPending,
  snapshotLabel,
  TAG_REF_FORMAT,
  type CommitRef,
  type MineRequest,
  type MinedIndex,
  type TagIndex,
} from '../../domain/mining/miningPlan.js';
import { gitErrorCode, isRetryable, JobFailure, REMOTE_FAILURE, stallLimitMs, type JobErrorCode } from '../../domain/mining/jobFailure.js';
import { forecast, paceOf, type MachineRoom, type MiningPace } from '../../domain/mining/miningForecast.js';
import { diskSpace, freeMemoryBytes, toMb } from '../mining/machine.js';
import { callRemote, remoteLimits, slowTransferConfig } from '../mining/remoteGit.js';
import { runArchitectureJob } from './ArchitectureJob.js';
import { outOfMemory, type LaunchMining, type MiningProcess, type MiningProcessEnd, type SavedCommit } from '../mining/miningProcess.js';
import { watchIntervalMinutes } from './RepositoryWatcher.js';
import { evidenceScope, firstParentBase, sameExtraction, type BaselineStatus, type ParentIndex } from '../../domain/mining/baseline.js';
import { timelineFromRevList, timelineUpdates, type Timeline } from '../../domain/mining/timeline.js';
import { MongoOrganizationCredentialRepository } from '../repositories/MongoOrganizationCredentialRepository.js';
import { MongoProjectRepository } from '../repositories/MongoProjectRepository.js';
import { allowLocalRepos, assertPublicRepoAddress, validateRepoUrl } from '../../domain/mining/repoUrl.js';
import { lookup as dnsLookup } from 'node:dns/promises';
import { ConflictError, CredentialUnreadableError, NotFoundError } from '../../shared/errors/AppError.js';
import { edgeKey, extractDependencies, type Graph, type GraphEdge, type GraphNode } from './DependencyExtractor.js';
import '../../config/processGuards.js';
import { evidenceBasis, extractorLabel, extractorVersion, type EvidenceBasis, type ExtractorLabel, type ExtractorVersion } from '../../config/method.js';
import { graphHash } from '../../domain/architecture/buildView.js';
import { diffResolved, resolveGraph, type ResolvedGraph } from '../../domain/architecture/bridge.js';

const CACHE_ROOT = path.join(process.cwd(), 'mining-cache');
/** How much of a commit's error a failed job shows; the server log has all of it. */
const FAILURE_CHARS = 400;
const PROGRESS_WRITE_INTERVAL_MS = 750;
/** The jobs that clone, fetch or check out a repository. */
const REPOSITORY_JOBS: ReadonlySet<string> = new Set([JobKind.SCAN, JobKind.MINE, JobKind.WATCH]);
const SMALL_MACHINE_BYTES = 1024 ** 3;
const OUT_OF_MEMORY_MESSAGE = 'This repository needs more memory than mining may use here. The commits mined so far are kept: mine again to go on from there.';
// Trying again would end the same way.
const NO_PROGRESS_MESSAGE = 'This repository needs more memory than mining may use here, and nothing new could be mined. The commits mined before are kept. Ask an administrator to give mining more memory.';
const STALLED_MESSAGE = 'Mining made no progress for a long time and was stopped. The commits mined so far are kept: mine again to go on from there.';
const ENDED_EARLY_MESSAGE = 'Mining stopped unexpectedly. The commits mined so far are kept: mine again to go on from there.';
/** How long a stuck process may still take to stop by itself, and so leave its clone in order. */
const STOP_GRACE_MS = 15_000;
/** How many finished runs of a workspace its pace is taken from. */
const RUNS_FOR_PACE = 5;
const batchSize = () => Math.max(1, Math.floor(Number(process.env.MINING_BATCH_SIZE)) || DEFAULT_BATCH_SIZE);
/** Graphs of recently mined commits kept in memory, so a parent mined a moment ago is not read back from the database. */
const RECENT_GRAPHS = 64;
/**
 * The same value without a hold on the text it was cut from: V8 keeps a piece of a string as a pointer into the whole one,
 * so the paths of one graph kept every source file of the commit in memory, and a capped patch the full one.
 */
const detached = <T>(value: T): T => JSON.parse(JSON.stringify(value));
/** What one file or link of a graph takes in memory, roughly; and the share of the heap that graphs in hand may take. */
const BYTES_PER_ITEM = 400;
const GRAPHS_SHARE_OF_HEAP = 1 / 5;
/**
 * A mined graph with the extractor version that read it (absent on snapshots mined before it was kept: v1) and its
 * fingerprint (buildView.ts graphHash; absent on snapshots mined before it was kept).
 */
type MinedGraph = Graph & { extractor?: ExtractorLabel; graphHash?: string };
/** The counts of one comparison: raw import edges (depAdded/depRemoved) and resolved file dependencies (null when not compared). */
type Counts = { depAdded: number; depRemoved: number; resolvedAdded: number | null; resolvedRemoved: number | null };
/** Each graph is resolved once, however many commits are measured against it. */
const resolvedCache = new WeakMap<Graph, ResolvedGraph>();
const resolvedOf = (graph: Graph): ResolvedGraph => {
  let resolved = resolvedCache.get(graph);
  if (!resolved) { resolved = resolveGraph(graph); resolvedCache.set(graph, resolved); }
  return resolved;
};
/** Whether a measured change makes an evidence record (decision Q-29; see config/method.ts). */
const isEvident = (basis: EvidenceBasis, diff: Counts) =>
  basis === 'raw' ? diff.depAdded + diff.depRemoved > 0 : (diff.resolvedAdded ?? 0) + (diff.resolvedRemoved ?? 0) > 0;
/**
 * Snapshots saved per insert. Mongoose turns every node and edge into a subdocument, so one insert of a whole batch of a
 * large graph (50 commits of ~2,000 edges) needed over 100 MB at once and ran a 512 MB server out of memory.
 */
const SNAPSHOTS_PER_INSERT = 5;
/** Git for Windows refuses paths over 260 characters without it; elsewhere it changes nothing. */
const LONG_PATHS = ['-c', 'core.longpaths=true'];
/**
 * Git prints a path with letters outside ASCII in quotes, each byte as a number ("src/\304\220..."), unless it is told
 * not to; such a name is the name of no file in the snapshot. The frozen method (ARCHTIME_METHOD=v1) keeps the names it was run with.
 */
export const plainPaths = () => (evidenceBasis() === 'raw' ? [] : ['-c', 'core.quotepath=false']);
/** A name recorded before that, with a byte outside ASCII as a number. */
const NUMBERED_NAME = /^".*\\[2-3][0-7]{2}/;
/** A lock of Git older than this is not of a checkout that is still running. */
const STALE_LOCK_MS = 60_000;
const BUSY_MESSAGE = 'A job is already queued or running for this workspace';
/** Commits per `git log --no-walk` call when recording changed files: their hashes must fit on one command line. */
const COMMITS_PER_LOG = 300;
/** A commit touching more files than this (a vendored folder, a mass rename) keeps the first ones only. */
const FILES_PER_COMMIT = 5_000;

class CancelledError extends Error {}

/** Parses `git log --name-only --format=%x01%H%x09%cI%x09%P`: one block per commit, its changed paths below. */
export function parseChangedFiles(out: string): { hash: string; date: Date; parents: string[]; files: string[] }[] {
  return out.split('\x01').slice(1).map(block => {
    const [head, ...rest] = block.split('\n');
    const [hash, date, parents = ''] = head.split('\t');
    return { hash: hash.trim(), date: new Date(date), parents: parents.trim().split(' ').filter(Boolean), files: rest.map(f => f.trim()).filter(Boolean) };
  }).filter(c => c.hash);
}

// simple-git guards every GIT_* variable and the ones that make git run another program (EDITOR, PAGER, askpass...):
// passed explicitly they reject the command unless allowed. The server's own (an IDE's GIT_ASKPASS, for instance) are
// left out; only the two set here are allowed.
const GIT_GUARDED_ENV = /^(git_.*|editor|visual|pager|prefix|ssh_askpass)$/i;
const GIT_ENV_ALLOWED = ['GIT_ALLOW_PROTOCOL', 'GIT_TERMINAL_PROMPT'];
/** A failure as the job keeps it: the code and whether trying again may help. */
const failureOf = (error: unknown): { errorCode: JobErrorCode; retryable: boolean } => {
  if (error instanceof JobFailure) return { errorCode: error.code, retryable: error.retryable };
  if (error instanceof CredentialUnreadableError) return { errorCode: 'auth', retryable: false };
  const text = String((error as Error)?.message ?? error), code: JobErrorCode = gitErrorCode(text) === 'disk' ? 'disk' : 'other';
  return { errorCode: code, retryable: isRetryable(code) };
};
const gitSafeEnv = () => Object.fromEntries(
  Object.entries(process.env).filter(([k, v]) => v !== undefined && !GIT_GUARDED_ENV.test(k)),
) as Record<string, string>;

/**
 * Batch mining. Jobs go through a small queue. The server gives each job that reads a repository a process of its own
 * (`launch`), so one that runs out of memory ends alone; the others, and every job of a test or a script, run in place:
 *  - a `scan` job clones/fetches the repo and records its commit history (no AST work);
 *  - a `mine` job analyzes a chosen date range, or every commit not yet mined, in batches.
 * The repository is cached per project so continuing a partial mine does not re-clone.
 */
export class MiningService {
  private static readonly maxConcurrent = Math.max(1, Number(process.env.MINING_MAX_CONCURRENT) || 2);
  private static readonly queue: string[] = [];
  private static readonly running = new Set<string>();
  private static readonly cancelled = new Set<string>();
  /** Starts a repository job in a process of its own; set by server.ts. Without it jobs run in this process. */
  public static launch: LaunchMining | null = null;
  /** The processes of the running repository jobs, by job. */
  private static readonly processes = new Map<string, MiningProcess>();
  /** Queued and running jobs that read a repository, and so get a process. */
  private static readonly repositoryJobs = new Set<string>();
  /** Running jobs whose process the watchdog gave up on. */
  private static readonly stalled = new Set<string>();
  /**
   * Workspaces whose job is being created right now. The "no active job" check and the insert are two database calls, so
   * two requests at once (a click and the automatic check) could both pass the check and run two jobs on one clone. Jobs
   * are started by this process only (one back-end instance), so holding the workspace here for that moment keeps it to one job.
   */
  private static readonly claiming = new Set<string>();
  private static readonly credentials = new MongoOrganizationCredentialRepository();
  private static readonly projects = new MongoProjectRepository();
  /**
   * Called after a fetch (scan) or mine finished, or was cancelled with commits kept: the conformance check and its
   * e-mail (RF-29). Set by the container; it never holds up or fails the job, its errors are only logged.
   */
  public static onHistoryChanged: ((projectId: string) => Promise<void>) | null = null;

  /**
   * Called after each mined batch is saved, with the commits of that batch: links them to the project's tasks (F-13,
   * LinkCommitsToTasksUseCase). Set by the container. Awaited so links follow the batch, but its errors are only logged:
   * a failed link never fails the mining job (POST /tasks/link links everything again).
   */
  public static onBatchSaved: ((projectId: string, commits: SavedCommit[]) => Promise<unknown>) | null = null;

  private static async afterBatchSaved(projectId: string, snapshotDocs: any[]) {
    if (!snapshotDocs.length) return;
    await this.linkBatch(projectId, snapshotDocs.map(d => ({ hash: d.hash, fullHash: d.fullHash, title: d.title, trailers: d.trailers ?? [], author: d.author, date: d.date })));
  }

  private static async linkBatch(projectId: string, commits: SavedCommit[]) {
    try {
      await this.onBatchSaved?.(projectId, commits);
    } catch (error) {
      console.error(`[tasks] linking commits of project ${projectId} to tasks failed:`, error);
    }
  }

  private static afterHistoryChange(projectId: string) {
    const hook = this.onHistoryChanged;
    if (!hook) return;
    void hook(projectId).catch(error => console.error(`[conformance] automatic check of project ${projectId} failed:`, error));
  }

  // ---------- public API ----------

  /**
   * Runs the conformance check for a background job (set by the container): reports progress, stops between two commits
   * when asked. Throws a ConflictError when there is nothing to check against (no confirmed diagram, baseline gone).
   */
  public static conformanceRunner: ((projectId: string, options: { force: boolean; onProgress: (done: number, total: number) => Promise<void>; shouldStop: () => boolean }) => Promise<{ checked: number; skipped: number; findings: number }>) | null = null;

  /** The conformance check as a background job, so the page does not wait for it (it can take a while on a long history). */
  public static async startConformanceJob(projectId: string, userId: string, force = false): Promise<string> {
    if (!this.conformanceRunner) throw new Error("The conformance check is not configured.");
    return this.enqueue(projectId, userId, { kind: JobKind.CONFORMANCE, force, stage: "Queued for the conformance check" });
  }

  public static async startScanJob(projectId: string, userId: string): Promise<string> {
    return this.enqueue(projectId, userId, { kind: JobKind.SCAN, stage: 'Queued for scan' });
  }

  /**
   * The automatic check (RepositoryWatcher): fetches, mines the commits newer than the newest mined one, and then the
   * conformance check runs with its e-mail and in-app notifications. Throws a ConflictError when the workspace is busy.
   */
  public static async startWatchJob(projectId: string, userId: string): Promise<string> {
    return this.enqueue(projectId, userId, { kind: JobKind.WATCH, stage: 'Queued for the automatic check' });
  }

  /** Groups a snapshot into components and refines the result with the chosen (else the default) AI model. */
  public static async startAbstractJob(projectId: string, userId: string, snapshotId?: string, modelId?: string): Promise<string> {
    return this.enqueue(projectId, userId, { kind: JobKind.ABSTRACT, stage: 'Queued', ...(snapshotId ? { target: snapshotId } : {}), ...(modelId ? { modelId } : {}) });
  }

  /** Runs each model on the same snapshot, one after another, for comparison. The project's stored components are not changed. */
  public static async startBenchmarkJob(projectId: string, userId: string, snapshotId: string, modelIds: string[], benchmarkId: string): Promise<string> {
    return this.enqueue(projectId, userId, {
      kind: JobKind.ABSTRACT, stage: 'Queued for benchmark', target: snapshotId, purpose: 'benchmark', benchmarkId, benchmarkModels: modelIds,
    });
  }

  public static async startMiningJob(projectId: string, userId: string, request?: MineRequest): Promise<string> {
    const req: MineRequest = request ?? { mode: 'remaining', force: false };
    return this.enqueue(projectId, userId, {
      kind: JobKind.MINE,
      stage: 'Queued',
      mode: req.mode,
      rangeSince: req.since,
      rangeUntil: req.until,
      force: req.force,
      ...(req.mode === 'milestones' ? { milestonesOnly: !!req.milestonesOnly } : {}),
    });
  }

  /**
   * Cancels a queued job at once, or tells a running worker to stop after its current commit. Who may cancel is
   * checked by the caller (MiningWorkflowUseCase for project members, CancelAdminJobUseCase for administrators).
   */
  public static async cancelJob(jobId: string, options: { by?: string; stage?: string } = {}) {
    const job = await MiningJobModel.findById(jobId);
    if (!job) throw new NotFoundError('Job not found');
    if (job.status === JobStatus.QUEUED || job.status === JobStatus.RUNNING) {
      job.cancelledAt = new Date();
      if (options.by) job.cancelledBy = options.by;
    }
    // Queued, or "running" with no worker in this process (nothing would ever notice the flag): cancel at once.
    if (job.status === JobStatus.QUEUED || (job.status === JobStatus.RUNNING && !this.running.has(jobId))) {
      const at = this.queue.indexOf(jobId);
      if (at >= 0) { this.queue.splice(at, 1); this.repositoryJobs.delete(jobId); }
      // Its process may be starting and not have marked the job as running yet.
      if (this.running.has(jobId)) this.requestStop(jobId);
      // A mining job left running by a dead worker set its project to ANALYZING: settle it before the job is shown ended.
      if (job.status === JobStatus.RUNNING && (job.kind === JobKind.MINE || job.kind === JobKind.WATCH)) await this.settleProjectStatus(String(job.projectId), false);
      job.stage = options.stage ?? (job.status === JobStatus.QUEUED ? 'Cancelled before start' : 'Cancelled');
      job.status = JobStatus.CANCELLED;
      job.finishedAt = new Date();
      await job.save();
    } else if (job.status === JobStatus.RUNNING) {
      this.requestStop(jobId);
      job.stage = 'Stopping after the current commit';
      await job.save();
    }
    return job;
  }

  /** Exact commit counts for a prospective range, from the cached clone. */
  public static async estimate(project: any, request: MineRequest) {
    const dir = this.repoDir(project.id);
    if (!fs.existsSync(path.join(dir, '.git'))) throw new ConflictError('Scan the repository before estimating a range');
    const git = simpleGit(dir);
    const commits = await this.listCommits(git);
    const mined = await this.minedIndex(project.id);
    const inRange = selectPending(commits, { full: new Set(), short: new Set() }, { ...request, force: true });
    const pending = orderForMining(selectPending(commits, mined, request), request.mode === 'milestones' ? await this.listTags(git) : new Map(), request);
    const [pace, resources] = await Promise.all([this.pace(String(project.id)), this.resources(String(project.id))]);
    return {
      inRange: inRange.length,
      alreadyMined: inRange.length - selectPending(commits, mined, { ...request, force: false }).length,
      toMine: pending.length,
      batchSize: batchSize(),
      batchCount: Math.ceil(pending.length / batchSize()),
      ...forecast(pending.length, pace, resources),
    };
  }

  /** How long this workspace's own last runs took per commit. */
  private static async pace(projectId: string): Promise<MiningPace | null> {
    const runs = await MiningJobModel.find({
      projectId, kind: { $in: [JobKind.MINE, JobKind.WATCH] }, status: { $in: [JobStatus.COMPLETED, JobStatus.CANCELLED] }, processed: { $gt: 0 },
    }).sort({ createdAt: -1 }).limit(RUNS_FOR_PACE).select('processed startedAt analysisStartedAt finishedAt').lean();
    return paceOf(runs);
  }

  /** What the server has left for one more job of this workspace. */
  private static async resources(projectId: string): Promise<MachineRoom> {
    const [disk, otherJobs] = await Promise.all([
      diskSpace(CACHE_ROOT), MiningJobModel.countDocuments({ projectId: { $ne: projectId }, status: { $in: [JobStatus.QUEUED, JobStatus.RUNNING] } }),
    ]);
    return { freeMemoryMb: toMb(freeMemoryBytes()), freeDiskMb: disk ? toMb(disk.freeBytes) : null, otherJobs };
  }

  public static async overview(project: any) {
    const projectId = String(project.id ?? project._id);
    const [count, bounds, monthly, activeJob, lastJob, pace, resources] = await Promise.all([
      SnapshotModel.countDocuments({ projectId }),
      SnapshotModel.aggregate([{ $match: { projectId } }, { $group: { _id: null, first: { $min: '$date' }, last: { $max: '$date' } } }]),
      SnapshotModel.aggregate([
        { $match: { projectId } },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$date', timezone: 'UTC' } }, commits: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      MiningJobModel.findOne({ projectId, status: { $in: [JobStatus.QUEUED, JobStatus.RUNNING] } }).sort({ createdAt: -1 }).lean(),
      MiningJobModel.findOne({ projectId }).sort({ createdAt: -1 }).lean(),
      this.pace(projectId),
      this.resources(projectId),
    ]);
    const history = project.history ?? null;
    return {
      project: { id: projectId, name: project.name, status: project.status },
      history,
      mined: {
        count,
        firstDate: bounds[0]?.first ?? null,
        lastDate: bounds[0]?.last ?? null,
        monthly: monthly.map((m: any) => ({ month: m._id, commits: m.commits })),
      },
      remaining: history ? Math.max(0, history.totalCommits - count) : null,
      activeJob,
      lastJob,
      // How often a confirmed workspace is checked for new commits by itself (RepositoryWatcher); 0 when off.
      autoCheckMinutes: watchIntervalMinutes(),
      pace,
      resources,
    };
  }

  /** Called on boot: a job never outlives the server that started it (miningWorker.ts), so anything still active was interrupted. */
  public static async recoverInterruptedJobs(): Promise<void> {
    const stale = await MiningJobModel.find({ status: { $in: [JobStatus.QUEUED, JobStatus.RUNNING] } });
    for (const job of stale) {
      // The project first, the job last (finishJob): a restart that dies here again finds the job still active.
      await this.settleProjectStatus(job.projectId, false);
      job.status = JobStatus.FAILED;
      job.stage = 'Interrupted by server restart';
      job.error = 'The server restarted while this job was active. Start a new job to continue; mined commits are kept.';
      job.errorCode = 'interrupted';
      job.retryable = true;
      job.finishedAt = new Date();
      await job.save();
    }
  }

  /** Removes everything mining created for a deleted project. */
  public static async purgeProject(projectId: string): Promise<void> {
    const active = await MiningJobModel.find({ projectId, status: { $in: [JobStatus.QUEUED, JobStatus.RUNNING] } }).select('_id').lean();
    for (const { _id } of active) {
      const id = String(_id);
      const at = this.queue.indexOf(id);
      if (at >= 0) { this.queue.splice(at, 1); this.repositoryJobs.delete(id); }
      this.requestStop(id);
    }
    await Promise.all([
      SnapshotModel.deleteMany({ projectId }),
      EvidenceModel.deleteMany({ projectId }),
      MiningJobModel.deleteMany({ projectId, status: { $nin: [JobStatus.RUNNING] } }),
      CommitChangeModel.deleteMany({ projectId }),
      BaseReadingModel.deleteMany({ projectId }),
    ]);
    // A running worker stops at its next cancellation check; its directory is removed here regardless.
    fs.rmSync(this.repoDir(projectId), { recursive: true, force: true });
    this.clearClone(this.freshDir(projectId));
  }

  // ---------- queue ----------

  private static async enqueue(projectId: string, userId: string, fields: Record<string, unknown>): Promise<string> {
    const key = String(projectId);
    if (this.claiming.has(key)) throw new ConflictError(BUSY_MESSAGE);
    this.claiming.add(key);
    try {
      const project = await ProjectModel.findById(projectId);
      if (!project) throw new NotFoundError('Workspace not found');
      const busy = await MiningJobModel.exists({ projectId, status: { $in: [JobStatus.QUEUED, JobStatus.RUNNING] } });
      if (busy) throw new ConflictError(BUSY_MESSAGE);

      const job = await MiningJobModel.create({
        projectId,
        requestedBy: userId,
        status: JobStatus.QUEUED,
        progress: 0,
        batchSize: batchSize(),
        ...fields,
      });
      if (REPOSITORY_JOBS.has(fields.kind as string)) this.repositoryJobs.add(job.id);
      this.queue.push(job.id);
      this.pump();
      return job.id;
    } finally {
      this.claiming.delete(key);
    }
  }

  private static pump() {
    while (this.running.size < this.maxConcurrent) {
      const roomForAnother = [...this.running].filter(id => this.repositoryJobs.has(id)).length < this.maxProcesses();
      const next = this.queue.findIndex(id => roomForAnother || !this.repositoryJobs.has(id));
      if (next < 0) return;
      const [jobId] = this.queue.splice(next, 1);
      this.running.add(jobId);
      (this.launch && this.repositoryJobs.has(jobId) ? this.runApart(jobId, this.launch) : this.run(jobId))
        .catch(console.error)
        .finally(() => {
          this.running.delete(jobId);
          this.cancelled.delete(jobId);
          this.stalled.delete(jobId);
          this.repositoryJobs.delete(jobId);
          this.pump();
        });
    }
  }

  /** How many repository jobs run at once: MINING_MAX_CONCURRENT, else one on a machine with less than 1 GB, where two would end each other. */
  private static maxProcesses(): number {
    const memory = process.constrainedMemory?.() ?? 0;
    return this.launch && !process.env.MINING_MAX_CONCURRENT && memory > 0 && memory < SMALL_MACHINE_BYTES ? 1 : this.maxConcurrent;
  }

  /** Runs a repository job in its own process and settles the job when that process ended without doing so. */
  private static async runApart(jobId: string, launch: LaunchMining) {
    let end: MiningProcessEnd;
    let saved = false;
    let watchdog: NodeJS.Timeout | undefined;
    try {
      const child = launch(jobId, {
        batchSaved: (projectId, commits) => { saved = true; return this.linkBatch(projectId, commits); },
        historyChanged: projectId => this.afterHistoryChange(projectId),
      });
      this.processes.set(jobId, child);
      if (this.cancelled.has(jobId)) child.stop();
      watchdog = this.watchProgress(jobId, child);
      end = await child.ended;
    } catch (error) {
      end = { code: null, signal: null, error: error as Error };
    } finally {
      clearInterval(watchdog);
      this.processes.delete(jobId);
    }
    await this.settleAbandoned(jobId, end, saved);
  }

  /**
   * Ends a repository job that no longer says where it is: asked to stop first, then its process is ended. The job is
   * settled as failed and its place in the queue is free again. Also ends one that was asked to stop and does not.
   */
  private static watchProgress(jobId: string, child: MiningProcess): NodeJS.Timeout {
    const limit = stallLimitMs(), began = Date.now();
    let givenUpAt = 0, looking = false;
    const look = async () => {
      if (looking) return;
      looking = true;
      try {
        if (givenUpAt) { if (Date.now() - givenUpAt >= Math.min(STOP_GRACE_MS, limit)) child.kill?.(); return; }
        const job = await MiningJobModel.findById(jobId).select('lastProgressAt').lean();
        if (Date.now() - Math.max(began, job?.lastProgressAt?.getTime() ?? 0) < limit) return;
        console.error(`[mining] job ${jobId} made no progress for ${Math.round(limit / 60_000)} minutes and is stopped`);
        if (!this.cancelled.has(jobId)) this.stalled.add(jobId);
        givenUpAt = Date.now();
        child.stop();
      } catch (error) {
        console.warn(`[mining] the progress of job ${jobId} could not be read:`, error instanceof Error ? error.message : error);
      } finally {
        looking = false;
      }
    };
    const timer = setInterval(() => { void look(); }, Math.min(30_000, Math.max(50, limit / 4)));
    timer.unref();
    return timer;
  }

  private static async settleAbandoned(jobId: string, end: MiningProcessEnd, saved: boolean) {
    const job = await MiningJobModel.findById(jobId);
    if (!job) return;
    const failed = (code: JobErrorCode, error: string, retryable = isRetryable(code)) =>
      this.finishJob(jobId, String(job.projectId), true, { status: JobStatus.FAILED, stage: 'Failed: ' + error, error, errorCode: code, retryable, finishedAt: new Date() });
    // Stopped by the watchdog, not by a person: a process that still ended by itself has called it cancelled.
    if (this.stalled.has(jobId) && job.status !== JobStatus.COMPLETED && job.status !== JobStatus.FAILED) { await failed('stalled', STALLED_MESSAGE); return; }
    if (job.status !== JobStatus.QUEUED && job.status !== JobStatus.RUNNING) return;
    console.error(`[mining] the process of job ${jobId} ended early:`, end.error?.message ?? `code ${end.code}, signal ${end.signal}`);
    if (this.cancelled.has(jobId)) {
      await this.finishJob(jobId, String(job.projectId), false, { status: JobStatus.CANCELLED, stage: 'Cancelled - mined commits were kept', finishedAt: new Date() });
      return;
    }
    if (!outOfMemory(end)) await failed('interrupted', ENDED_EARLY_MESSAGE);
    else await failed('memory', saved ? OUT_OF_MEMORY_MESSAGE : NO_PROGRESS_MESSAGE, saved);
  }

  /** Tells a running job to stop at its next check, in whichever process it runs. */
  public static requestStop(jobId: string) {
    this.cancelled.add(jobId);
    this.processes.get(jobId)?.stop();
  }

  /** Runs one queued job to its end in this process (miningWorker.ts). */
  public static runHere(jobId: string): Promise<void> {
    return this.run(jobId);
  }

  // ---------- worker ----------

  /**
   * Puts one commit's files in the clone. A checkout that fails half way (a path too long for Windows, a full disk) leaves
   * the files it had written, and Git does not take them away later because no commit it checked out has them: they were
   * read as part of every commit after it. They are removed, and long paths are allowed. The frozen method
   * (ARCHTIME_METHOD=v1) keeps the plain checkout its results were mined with.
   */
  private static async checkout(git: SimpleGit, hash: string, version: ExtractorVersion) {
    if (version === 'v1') { await git.raw(['checkout', '--force', '--quiet', hash]); return; }
    try {
      await git.raw([...LONG_PATHS, 'checkout', '--force', '--quiet', hash]);
    } catch (error) {
      await this.removeLeftovers(git);
      throw error;
    }
  }

  /** Removes what no checked-out commit put in the clone; the clone holds nothing else (it is a cache, made here). */
  private static async removeLeftovers(git: SimpleGit) {
    try { await git.raw([...LONG_PATHS, 'clean', '-ffdxq']); } catch (error) { console.warn('[mining] files left by a stopped checkout could not be removed:', String((error as Error)?.message ?? error).slice(0, 200)); }
  }

  /**
   * Makes the clone ready for a run, after one that was stopped inside a checkout and between the two methods.
   *  - A checkout that was killed leaves Git's lock on the index, and every checkout after it would fail. One job works on a clone
   *    and nothing else writes the index, so an old lock belongs to nobody. A fresh one can be of a Git that outlived the
   *    server; it stays, and the run fails.
   *  - The frozen method takes the clone as it finds it, except after the current method: on Windows its plain checkout cannot
   *    take away the long paths that method wrote, and would read them as part of every commit. The clone is emptied then.
   */
  private static async prepareClone(git: SimpleGit, dir: string, version: ExtractorVersion) {
    const usedByCurrent = path.join(dir, '.git', 'archtime-current'), lock = path.join(dir, '.git', 'index.lock');
    if (version === 'v1' && !fs.existsSync(usedByCurrent)) return;
    try { if (Date.now() - fs.statSync(lock).mtimeMs > STALE_LOCK_MS) fs.rmSync(lock); } catch { /* no lock, or one still held */ }
    if (version !== 'v1') { fs.writeFileSync(usedByCurrent, ''); await this.removeLeftovers(git); return; }
    await git.raw([...LONG_PATHS, 'read-tree', '--empty']);
    await git.raw([...LONG_PATHS, 'clean', '-ffdxq']);
    fs.rmSync(usedByCurrent);
  }

  private static repoDir(projectId: string) {
    return path.join(CACHE_ROOT, String(projectId));
  }

  /** Where a new clone is made; it takes the place of the one in use only when it is whole. */
  private static freshDir(projectId: string) {
    return `${this.repoDir(projectId)}.new`;
  }

  /** Windows keeps the files of a Git that was just ended for a moment; what still stays is cleared by the next run. */
  private static clearClone(dir: string) {
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (error) { console.warn('[mining] a clone that was not finished could not be removed yet:', (error as NodeJS.ErrnoException)?.code ?? error); }
  }

  private static async moveClone(from: string, to: string) {
    for (let attempt = 1; ; attempt++) {
      try { fs.renameSync(from, to); return; } catch (error) {
        if (attempt >= 10) throw error; // Windows: a virus scanner still reads the new files
        await new Promise(resolve => { setTimeout(resolve, 200); });
      }
    }
  }

  /** Where the workspace's clone lives (it may not exist): read-only users such as the onboarding guide read history there. */
  public static cloneDir(projectId: string) {
    return this.repoDir(projectId);
  }

  private static async run(jobId: string) {
    const job = await MiningJobModel.findById(jobId);
    if (!job || job.status !== JobStatus.QUEUED) return;
    const project = await ProjectModel.findById(job.projectId);
    let secret: string | undefined;
    const set = (patch: Record<string, unknown>) => MiningJobModel.updateOne({ _id: jobId }, { $set: { ...patch, lastProgressAt: new Date() } });
    const checkCancel = () => {
      if (this.cancelled.has(jobId)) throw new CancelledError();
    };

    if (job.kind === JobKind.ABSTRACT) {
      // Not a repository job: no clone, no project status change.
      await runArchitectureJob({
        id: jobId, projectId: String(job.projectId), target: job.target, requestedBy: String(job.requestedBy), modelId: job.modelId,
        purpose: job.purpose, benchmarkId: job.benchmarkId, benchmarkModels: job.benchmarkModels,
      }, () => this.cancelled.has(jobId));
      return;
    }

    if (job.kind === JobKind.CONFORMANCE) {
      // Not a repository job either: it reads what was mined. Findings are kept per commit as they are checked.
      try {
        await set({ status: JobStatus.RUNNING, startedAt: new Date(), stage: "Checking commits after the baseline", progress: 1 });
        const result = await this.conformanceRunner!(String(job.projectId), {
          force: !!job.force,
          shouldStop: () => this.cancelled.has(jobId),
          onProgress: async (done, total) => {
            await set({ processed: done, total, progress: total ? Math.max(1, Math.round((done / total) * 100)) : 100, stage: total ? `Checked ${done} of ${total} commits` : "No commit after the baseline" });
          },
        });
        if (this.cancelled.has(jobId)) {
          await set({ status: JobStatus.CANCELLED, stage: `Stopped after ${result.checked + result.skipped} commits - their findings were kept`, finishedAt: new Date() });
          return;
        }
        await set({
          status: JobStatus.COMPLETED, progress: 100, finishedAt: new Date(),
          stage: result.checked
            ? `Checked ${result.checked} commit${result.checked === 1 ? "" : "s"}: ${result.findings} finding${result.findings === 1 ? "" : "s"}`
            : result.skipped
              ? "Nothing new to check: every commit after the baseline was already checked against this diagram and these rules"
              : "No commit after the baseline yet: mine new commits, then run the check",
        });
      } catch (error: any) {
        const message = String(error?.message ?? error);
        await set({ status: JobStatus.FAILED, stage: "Failed: " + message, error: message, finishedAt: new Date() });
      }
      return;
    }

    try {
      if (!project) throw new Error('Workspace no longer exists');
      secret = await this.repoToken(project);
      await set({ status: JobStatus.RUNNING, startedAt: new Date(), stage: 'Preparing repository', progress: 1 });
      if (job.kind === JobKind.MINE) {
        await ProjectModel.updateOne({ _id: project._id }, { $set: { status: ProjectStatus.ANALYZING } });
      }

      const git = await this.ensureRepo(project, secret, async (stage, progress) => {
        checkCancel();
        await set({ stage, progress });
      }, checkCancel);
      checkCancel();
      // Long steps without a stage of their own still say that they go on.
      let lastTouch = Date.now();
      const alive = async () => {
        checkCancel();
        if (Date.now() - lastTouch < PROGRESS_WRITE_INTERVAL_MS) return;
        lastTouch = Date.now();
        await set({});
      };

      await set({ stage: 'Reading commit history', progress: 8 });
      const commits = await this.listCommits(git);
      await this.rememberFirstHeads(project, commits);
      await ProjectModel.updateOne({ _id: project._id }, { $set: { history: {
        totalCommits: commits.length,
        firstCommitDate: commits[0]?.date,
        lastCommitDate: commits[commits.length - 1]?.date,
        monthly: monthlyHistogram(commits),
        scannedAt: new Date(),
      } } });
      await this.markVanishedCommits(String(project._id), git);
      const headBefore = project.timeline?.head;
      const timeline = await this.markTimeline(String(project._id), git);
      await this.recordChangedFiles(String(project._id), git, commits, async (stage) => { checkCancel(); await set({ stage }); });
      const tags = await this.listTags(git);
      await this.labelMilestones(String(project._id), tags);
      await this.assessRepository(String(project._id), git, tags.size);
      await this.describeRepository(String(project._id), git, timeline);

      if (job.kind === JobKind.SCAN) {
        await set({ stage: 'Checking dependency counts', progress: 90 });
        await this.rebaseline(project, git, commits, alive);
        await set({ status: JobStatus.COMPLETED, stage: `Scanned ${commits.length} commits`, progress: 100, total: 0, finishedAt: new Date() });
        // A fetch can drop commits from the history (force push) or move the baseline out of it.
        this.afterHistoryChange(String(project._id));
        return;
      }

      const watching = job.kind === JobKind.WATCH;
      const request: MineRequest = watching
        ? { mode: 'remaining', force: false }
        : { mode: job.mode ?? 'remaining', since: job.rangeSince ?? undefined, until: job.rangeUntil ?? undefined, force: !!job.force, milestonesOnly: !!job.milestonesOnly };
      const index = await this.minedIndex(String(project._id));
      // Milestones mode mines the tagged commits first; already mined commits are never mined twice (selectPending).
      // The automatic check mines only what is newer than the newest mined commit, or arrived since the last check.
      const seenHeads = (await ProjectModel.findOne({ _id: project._id }).select('+watchedHeads').lean<{ watchedHeads?: string[] }>())?.watchedHeads ?? [];
      const pending = watching
        ? selectNewCommits(commits, index, await this.minedDate(String(project._id), -1), lateCommits(commits, seenHeads, await this.minedDate(String(project._id), 1)))
        : orderForMining(selectPending(commits, index, request), tags, request);
      // Remembered once the run is over: after a failure the next check still sees what arrived. A run started by hand only
      // sets the first tips; what arrived since the last check stays for the next one.
      const rememberHeads = async () => {
        if (watching || !seenHeads.length) await ProjectModel.updateOne({ _id: project._id }, { $set: { watchedHeads: headsOf(commits) } });
      };
      if (watching) {
        // Nothing new: leave no trace, so a check every half hour does not fill the job lists.
        if (!pending.length) {
          await rememberHeads();
          await MiningJobModel.deleteOne({ _id: jobId });
          // The default branch can have moved to commits that were mined before (a fast-forward, a reset): what holds for its head is news.
          if (timeline && timeline.head !== headBefore) this.afterHistoryChange(String(project._id));
          return;
        }
        await ProjectModel.updateOne({ _id: project._id }, { $set: { status: ProjectStatus.ANALYZING } });
      }
      const batches = chunk(pending, job.batchSize || batchSize());
      await set({ total: pending.length, batchCount: batches.length, stage: pending.length ? 'Starting analysis' : 'Nothing to mine', progress: 10, analysisStartedAt: new Date() });

      // Mining again: the commits count as not mined for this run (no stale graph is used as a baseline), but their saved
      // snapshots stay until the new ones replace them batch by batch, so a crash or a failure loses nothing.
      if (request.force && pending.length) {
        for (const c of pending) { index.full.delete(c.hash); index.short.delete(c.hash.substring(0, 7)); }
      }
      const parents: ParentIndex = new Map(commits.map(c => [c.hash, c.parents]));
      const isMined = (hash: string) => index.full.has(hash) || index.short.has(hash.substring(0, 7));
      // Read once, so one run never mixes extractor versions. Go imports through go.mod, Java imports by type, JS/TS imports through aliases and workspace packages,
      // unless the frozen v1 extractor is asked for (config/method.ts, Q-28).
      const version = extractorVersion();
      const basis = evidenceBasis();
      // Graphs of this batch (not saved yet) and of the last few commits mined, by full hash.
      const batchGraphs = new Map<string, MinedGraph>();
      const recent = new Map<string, MinedGraph>();
      // On a small heap a large repository can not keep that many: it keeps fewer, and saves before the batch is full.
      const sizeOf = (graph: MinedGraph) => graph.nodes.length + graph.edges.length;
      const roomFor = Math.floor((getHeapStatistics().heap_size_limit * GRAPHS_SHARE_OF_HEAP) / BYTES_PER_ITEM);
      let recentSize = 0;
      const graphOf = async (hash: string) => batchGraphs.get(hash) ?? recent.get(hash) ?? (await this.loadGraph(String(project._id), hash));

      const processedHashes = new Set<string>();
      let processed = 0;
      let failed = 0;
      let firstFailure = '';
      let lastWrite = 0;

      if (batches.length) await this.prepareClone(git, this.repoDir(String(project._id)), version);

      for (let b = 0; b < batches.length; b++) {
        checkCancel();
        let snapshotDocs: any[] = [];
        let evidenceDocs: any[] = [];
        let unsavedSize = 0;
        // Persists what is analyzed so far, so a cancel or crash keeps it.
        const save = async () => {
          if (request.force) await this.replaceSnapshots(String(project._id), snapshotDocs);
          else for (const part of chunk(snapshotDocs, SNAPSHOTS_PER_INSERT)) await SnapshotModel.insertMany(part, { ordered: false });
          if (evidenceDocs.length) await EvidenceModel.insertMany(evidenceDocs, { ordered: false });
          await this.afterBatchSaved(String(project._id), snapshotDocs);
          batchGraphs.clear();
          [snapshotDocs, evidenceDocs, unsavedSize] = [[], [], 0];
        };

        for (const commit of batches[b]) {
          checkCancel();
          const shortHash = commit.hash.substring(0, 7);
          if (Date.now() - lastWrite > PROGRESS_WRITE_INTERVAL_MS) {
            lastWrite = Date.now();
            await set({ stage: `Batch ${b + 1}/${batches.length} - ${shortHash}`, batchIndex: b + 1, processed, failedCommits: failed, progress: analysisProgress(processed, pending.length) });
          }

          try {
            await this.checkout(git, commit.hash, version);
            const current = version !== 'v1';
            const { nodes, edges, packageLinks, staticLinks } = detached(extractDependencies(this.repoDir(String(project._id)), { goModules: current, javaTypes: current, packageImports: current, staticModules: current }));
            const extractor = extractorLabel(version, nodes, packageLinks, staticLinks);
            const graph: MinedGraph = { nodes, edges, extractor, graphHash: graphHash({ nodes, edges }) };

            // Baseline: the nearest mined commit on this commit's first-parent line (see domain/mining/baseline.ts).
            const candidate = firstParentBase(commit.hash, parents, isMined) ?? '';
            const { before, diff, ...baseline } = this.measure(candidate, candidate ? await graphOf(candidate) : null, graph);
            const archChanges = diff.depAdded + diff.depRemoved > 0 ? 1 : 0;

            snapshotDocs.push({
              projectId: project._id, hash: shortHash, fullHash: commit.hash, version: snapshotLabel(commit.hash, tags),
              tags: tags.get(commit.hash.toLowerCase()) ?? [],
              title: commit.message || '(no message)', trailers: commit.trailers ?? [], author: commit.author || 'unknown', date: commit.date,
              branches: commit.ref ? [commit.ref] : [], files: nodes.length, archChanges,
              depAdded: diff.depAdded, depRemoved: diff.depRemoved, resolvedAdded: diff.resolvedAdded, resolvedRemoved: diff.resolvedRemoved,
              ...baseline, ...this.span(commit.hash, baseline.baseHash, parents),
              extractor, graphHash: graph.graphHash, nodes, edges,
              ...(timeline ? { timelineIndex: timeline.index.get(commit.hash) ?? null } : {}),
            });
            if (isEvident(basis, diff) && before) evidenceDocs.push(await this.evidenceDoc(project, git, commit, baseline.baseHash, parents, before, nodes.length, diff, basis));

            batchGraphs.set(commit.hash, graph);
            recent.set(commit.hash, graph);
            recentSize += sizeOf(graph);
            unsavedSize += sizeOf(graph);
            // The newest one stays whatever its size: the next commit is compared with it.
            while (recent.size > RECENT_GRAPHS || (recentSize > roomFor && recent.size > 1)) {
              const [oldest, dropped] = recent.entries().next().value!;
              recent.delete(oldest);
              recentSize -= sizeOf(dropped);
            }
            index.full.add(commit.hash);
            processedHashes.add(shortHash);
          } catch (error) {
            if (error instanceof CancelledError) throw error;
            failed++; // keep going: one unparsable commit must not abort a long run
            const reason = redactSecret(String((error as Error)?.message ?? error), secret).trim();
            firstFailure ||= `${shortHash}: ${reason}`;
            console.warn(`[mining] project ${project._id}: commit ${shortHash} could not be read:`, reason);
          }
          processed++;
          if (unsavedSize > roomFor) await save();
        }

        await save();
        lastWrite = Date.now();
        await set({ stage: `Batch ${b + 1}/${batches.length} saved`, batchIndex: b + 1, processed, failedCommits: failed, progress: analysisProgress(processed, pending.length) });
      }

      // Every commit failed: nothing was mined, so the run did not complete. The first reason is shown (they are usually
      // all the same: a full disk, a path too long for Windows...). Some commits failing stays a completed run.
      if (processed && failed === processed) {
        throw new Error(`None of the ${processed} commits could be read. First error, at ${firstFailure.slice(0, FAILURE_CHARS)}`);
      }

      // Snapshots mined before (in a gap this run filled, or under the old rule) may now have a nearer base.
      if (processedHashes.size) {
        await this.rebaseline(project, git, commits, alive);
        await this.readBasesAgain(String(project._id), git, version, checkCancel);
      }
      await rememberHeads();
      // The job's kind already says "Automatic check" wherever jobs are listed.
      const done = watching ? `${processed - failed} new commit${processed - failed === 1 ? '' : 's'} mined` : 'Completed';
      await this.finishJob(jobId, String(project._id), false, { status: JobStatus.COMPLETED, stage: failed ? `${done}, ${failed} unreadable` : done, progress: 100, processed, failedCommits: failed, finishedAt: new Date() });
      this.afterHistoryChange(String(project._id));
    } catch (error: any) {
      if (error instanceof CancelledError) {
        await this.finishJob(jobId, String(job.projectId), false, { status: JobStatus.CANCELLED, stage: 'Cancelled - mined commits were kept', finishedAt: new Date() });
        if (job.kind === JobKind.MINE || job.kind === JobKind.WATCH) this.afterHistoryChange(String(job.projectId));
        return;
      }
      console.error(`[mining] job ${jobId} failed:`, redactSecret(String(error?.stack ?? error), secret));
      const message = redactSecret(String(error?.message ?? error), secret);
      await this.finishJob(jobId, String(job.projectId), true, { status: JobStatus.FAILED, stage: 'Failed: ' + message, error: message, ...failureOf(error), finishedAt: new Date() });
    }
  }

  /** The organization credential when the project uses one, else the project's own token for a private repository. */
  private static async repoToken(project: any): Promise<string | undefined> {
    if (project.credentialId) {
      const token = await this.credentials.resolveSecret(String(project.credentialId));
      if (!token) throw new Error('The organization credential for this workspace was deleted. Ask an organization owner to attach another one.');
      return token;
    }
    return project.visibility === 'private' ? this.projects.resolveToken(String(project._id ?? project.id)) : undefined;
  }

  private static async ensureRepo(project: any, token: string | undefined, report: (stage: string, progress: number) => Promise<void>, checkCancel: () => void): Promise<SimpleGit> {
    const id = String(project._id);
    const dir = this.repoDir(id);
    // The token travels as a per-process HTTP header, never in the remote URL or on disk.
    const config = token
      ? [`http.extraHeader=Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString('base64')}`]
      : [];
    // Projects registered before URLs were checked are checked here too, and git itself is limited to the allowed
    // transports, so no URL (or redirect, or submodule) can make the server read local paths or run ext:: commands.
    const remoteUrl = validateRepoUrl(project.repoUrl);
    // The host's resolved addresses must be public as well, and git must not follow a redirect to another host,
    // which would skip both checks (and carry the token header there).
    const limits = remoteLimits();
    const call = { limits, checkCancel };
    const known = fs.existsSync(path.join(dir, '.git'));
    let unreachable: unknown;
    const lookup = async (host: string) => {
      let found: { address: string; family: number }[] = [];
      try {
        await callRemote(async () => {
          try { found = await dnsLookup(host, { all: true, verbatim: true }); } catch (error) {
            // A name that was found before and is not now: this server has no network, or its name server does not answer.
            if (known) throw new JobFailure('network', REMOTE_FAILURE.network!);
            throw error;
          }
        }, call);
      } catch (error) {
        unreachable = error;
        throw error;
      }
      return found;
    };
    try {
      await assertPublicRepoAddress(remoteUrl, lookup);
    } catch (error) {
      checkCancel();
      if (unreachable instanceof JobFailure) throw unreachable;
      throw unreachable ? new JobFailure('not_found', (error as Error).message) : error;
    }
    if (!allowLocalRepos()) config.push('http.followRedirects=false');
    // Only the workspace's own token is ever sent. Without this Git asks the machine's credential store: a workspace of anybody
    // would read what the account that runs the server may read, and a helper with a window would wait for a person.
    config.push('credential.helper=');
    config.push(...slowTransferConfig(limits));
    // What the other side reports while it sends (percent done) tells the watchdog and the page that the job goes on.
    let lastReport = 0;
    const progress = ({ stage, progress: percent }: { stage: string; progress: number }) => {
      if (Date.now() - lastReport < PROGRESS_WRITE_INTERVAL_MS) return;
      lastReport = Date.now();
      report(`Reading the repository: ${stage} ${percent}%`, 4).catch(() => { /* a stop: seen by the command's own check */ });
    };
    // A little over Git's own limit, so Git ends first and leaves nothing running.
    const remote = (baseDir: string, abort: AbortSignal) => simpleGit({ baseDir, config, abort, progress, unsafe: { allowUnsafeCredentialHelper: true }, timeout: { block: limits.idleMs + 10_000 }, allowEnvironment: GIT_ENV_ALLOWED })
      .env({ ...gitSafeEnv(), LC_ALL: 'C', GIT_ALLOW_PROTOCOL: allowLocalRepos() ? 'https:http:file' : 'https', GIT_TERMINAL_PROMPT: '0' });

    const again = (stage: string) => async (attempt: number, of: number) => report(`${stage} (the connection failed, try ${attempt} of ${of})`, 2);

    if (known) {
      await report('Fetching new commits', 3);
      try {
        // --tags: a release tagged on an older commit is a milestone too, not only tags on newly fetched commits.
        await callRemote(abort => remote(dir, abort).fetch(['origin', '--prune', '--tags', '+refs/heads/*:refs/remotes/origin/*']), { ...call, onRetry: again('Fetching new commits') });
        // A fetch leaves origin/HEAD where the clone put it; the remote's default branch may have changed since (Q-30).
        try { await callRemote(abort => remote(dir, abort).raw(['remote', 'set-head', 'origin', '--auto']), { ...call, limits: { ...limits, waitsMs: [] } }); } catch { checkCancel(); /* keep the default branch known so far */ }
        return simpleGit(dir);
      } catch (error) {
        checkCancel();
        // The remote or the machine is the trouble, not the clone: it stays as it is, for the next run and for the pages that read it.
        if (error instanceof JobFailure) throw error;
        console.warn(`[mining] project ${id}: the clone could not be updated and is made again:`, redactSecret(String((error as Error)?.message ?? error), token).slice(0, 200));
      }
    }
    // Made beside the one in use, which is replaced only by a whole clone: a failure here takes nothing away.
    const fresh = this.freshDir(id);
    const empty = () => { this.clearClone(fresh); fs.mkdirSync(fresh, { recursive: true }); };
    await report('Cloning repository', 2);
    try {
      empty();
      await callRemote(abort => remote(fresh, abort).clone(remoteUrl, '.', ['--no-checkout']), {
        ...call, onRetry: async (attempt, of) => { empty(); await again('Cloning repository')(attempt, of); },
      });
      checkCancel();
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      await this.moveClone(fresh, dir);
    } catch (error) {
      this.clearClone(fresh);
      throw error;
    }
    return simpleGit(dir);
  }

  /**
   * CF-04: records what ArchTime can show for the repository (files at HEAD, tags, root manifest). Only reads the tree;
   * a failure here never fails the job, the workspace just has no suitability yet.
   */
  private static async assessRepository(projectId: string, git: SimpleGit, tags: number): Promise<void> {
    try {
      const files = (await git.raw([...plainPaths(), 'ls-tree', '-r', '--name-only', 'HEAD'])).split('\n').filter(Boolean);
      let packageJson: Record<string, unknown> | null = null;
      if (files.includes('package.json')) {
        try { packageJson = JSON.parse(await git.raw(['show', 'HEAD:package.json'])); } catch { packageJson = null; }
      }
      await ProjectModel.updateOne({ _id: projectId }, { $set: { suitability: assessSuitability({ files, tags, packageJson }) } });
    } catch (error) {
      console.warn('[mining] could not assess the repository', error instanceof Error ? error.message : error);
    }
  }

  /**
   * The repository at a glance (domain/mining/repositoryOverview.ts), read at the tip of the default branch as last
   * fetched. Like the suitability, a failure never fails the job: the workspace keeps what an earlier scan found.
   */
  private static async describeRepository(projectId: string, git: SimpleGit, timeline: Timeline | null): Promise<void> {
    try {
      const tip = timeline?.head ?? 'HEAD';
      const files = parseTree(await git.raw(['ls-tree', '-r', '-l', '-z', tip]));
      const wanted = filesToRead(files);
      const read = async (path: string | null) => (path ? git.raw(['show', `${tip}:${path}`]).catch(() => null) : null);
      const manifests = new Map<string, string>();
      for (const path of wanted.manifests) { const text = await read(path); if (text !== null) manifests.set(path, text); }
      const contributors = parseContributors(await git.raw(['shortlog', '-s', '-n', '--no-merges', tip, '--']));
      const tags = (await git.raw(['for-each-ref', 'refs/tags', '--sort=-creatordate', '--format=%(refname:short)%09%(creatordate:iso-strict)'])).split('\n').filter(Boolean);
      const [name, date] = (tags[0] ?? '').trim().split('\t');
      const overview = repositoryOverview({
        files, manifests, license: await read(wanted.license), readme: await read(wanted.readme),
        contributors, tags: tags.length, latestTag: name ? { name, date: date || null } : null, branch: timeline?.branch ?? null,
      });
      await ProjectModel.updateOne({ _id: projectId }, { $set: { overview } });
    } catch (error) {
      console.warn('[mining] could not describe the repository', error instanceof Error ? error.message : error);
    }
  }

  /** Tags of the repository by commit; an unreadable tag list means no milestones, not a failed job. */
  private static async listTags(git: SimpleGit): Promise<TagIndex> {
    try {
      return parseTagRefs(await git.raw(['for-each-ref', 'refs/tags', `--format=${TAG_REF_FORMAT}`]));
    } catch (error) {
      console.warn('[mining] could not list tags; milestones are skipped', error);
      return new Map();
    }
  }

  /**
   * Names mined snapshots after the tags on their commits (a tag added after the commit was mined counts too), and
   * takes the name off snapshots whose tag is gone, so the history can be read release by release.
   */
  private static async labelMilestones(projectId: string, tags: TagIndex): Promise<void> {
    for (const [hash, names] of tags) {
      await SnapshotModel.updateMany({ projectId, fullHash: hash }, { $set: { tags: names, version: snapshotLabel(hash, tags) } });
    }
    await SnapshotModel.updateMany(
      { projectId, tags: { $exists: true, $ne: [] }, fullHash: { $nin: [...tags.keys()] } },
      [{ $set: { tags: [], version: '$hash' } }],
    );
  }

  private static async listCommits(git: SimpleGit): Promise<CommitRef[]> {
    const raw = await git.raw(['log', '--all', '--source', '--date-order', '--reverse', `--format=${GIT_LOG_FORMAT}`]);
    return parseCommitLog(raw);
  }

  /**
   * Reads the default branch's first-parent line (decision Q-30, domain/mining/timeline.ts), stores where each snapshot
   * sits on it and the branch's tip on the project. Null, and nothing changed, when the remote names no default branch:
   * the pages then keep showing the newest snapshot by date.
   */
  private static async markTimeline(projectId: string, git: SimpleGit): Promise<Timeline | null> {
    let timeline: Timeline | null;
    try {
      const ref = (await git.raw(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'])).trim();
      timeline = ref ? timelineFromRevList(ref, await git.raw(['rev-list', '--first-parent', ref])) : null;
    } catch (error) {
      console.warn(`[mining] project ${projectId}: no default branch to follow, the newest snapshot by date is shown`, error instanceof Error ? error.message : error);
      return null;
    }
    if (!timeline) return null;
    const rows = await SnapshotModel.find({ projectId }).select('hash fullHash timelineIndex').lean() as { _id: unknown; hash?: string; fullHash?: string; timelineIndex?: number | null }[];
    const updates = timelineUpdates(rows, timeline);
    for (let i = 0; i < updates.length; i += 500) {
      await SnapshotModel.bulkWrite(updates.slice(i, i + 500).map(({ row, timelineIndex }) => ({
        updateOne: { filter: { _id: row._id }, update: { $set: { timelineIndex } } },
      })) as any);
    }
    await ProjectModel.updateOne({ _id: projectId }, { $set: { timeline: { branch: timeline.branch, head: timeline.head, readAt: new Date() } } });
    return timeline;
  }

  /**
   * Flags snapshots whose commit is no longer reachable from the remote's branches or tags (force-push, deleted branch),
   * and clears the flag when the commit is back. Local refs are left out on purpose: the cache's own branch and detached
   * HEAD keep rewritten commits reachable. Steps pinned to such a commit then read as missing (domain/onboarding/stepRevision.ts).
   */
  private static async markVanishedCommits(projectId: string, git: SimpleGit): Promise<void> {
    let reachable: string[];
    try {
      reachable = (await git.raw(['rev-list', '--remotes', '--tags'])).split('\n').map(s => s.trim()).filter(Boolean);
    } catch (error) {
      console.warn(`[mining] project ${projectId}: could not list remote commits, vanished-commit check skipped`, error);
      return;
    }
    // An empty remote is far more likely a fetch problem than a wiped history; do not flag everything.
    if (reachable.length === 0) return;
    try {
      await SnapshotModel.updateMany(
        { projectId, fullHash: { $exists: true, $nin: reachable }, missingSince: null },
        { $set: { missingSince: new Date() } },
      );
      await SnapshotModel.updateMany(
        { projectId, fullHash: { $in: reachable }, missingSince: { $ne: null } },
        { $set: { missingSince: null } },
      );
    } catch (error) {
      // Best effort: a failed check must not fail the scan or mine it runs in.
      console.warn(`[mining] project ${projectId}: vanished-commit check failed`, error);
    }
  }

  /**
   * Records the files each commit changed, for the commits of the history not recorded yet (every commit, mined or not),
   * so the onboarding hotspots can count changes without the clone (OnboardingGuideService). The same rules as the
   * clone's `git log --no-renames --name-only`: a rename is a delete plus an add, a merge lists no file. A failure is
   * logged and never fails the job: the hotspots then fall back to the clone. Commits recorded with numbered names are
   * recorded again, except by the frozen method.
   */
  private static async recordChangedFiles(projectId: string, git: SimpleGit, commits: CommitRef[], onStage: (stage: string) => Promise<void>): Promise<void> {
    try {
      const plain = plainPaths().length > 0;
      const known = new Set((await CommitChangeModel.find({ projectId, ...(plain ? { files: { $not: NUMBERED_NAME } } : {}) }).select('hash -_id').lean()).map(r => r.hash));
      const missing = commits.filter(c => !known.has(c.hash));
      if (!missing.length) return;
      const parts = chunk(missing, COMMITS_PER_LOG);
      for (let i = 0; i < parts.length; i++) {
        await onStage(`Recording changed files (${Math.min((i + 1) * COMMITS_PER_LOG, missing.length)} of ${missing.length} commits)`);
        const out = await git.raw([
          ...plainPaths(), 'log', '--no-walk=unsorted', '--no-renames', '--name-only', '--format=%x01%H%x09%cI%x09%P', ...parts[i].map(c => c.hash), '--',
        ]);
        const docs = parseChangedFiles(out).map(c => ({
          projectId, hash: c.hash, parents: c.parents, date: c.date,
          files: c.files.slice(0, FILES_PER_COMMIT), ...(c.files.length > FILES_PER_COMMIT ? { filesTruncated: true } : {}),
        }));
        if (docs.length) {
          await CommitChangeModel.bulkWrite(docs.map(doc => ({ updateOne: { filter: { projectId, hash: doc.hash }, update: plain ? { $set: doc } : { $setOnInsert: doc }, upsert: true } })), { ordered: false });
        }
      }
    } catch (error) {
      if (error instanceof CancelledError) throw error;
      console.warn(`[mining] project ${projectId}: recording changed files failed, hotspots will read the clone`, error);
    }
  }

  /**
   * For a workspace mined before its tips were remembered (watchedHeads): takes them from the commits recorded by the runs
   * before this one, so what this fetch brings is seen as arrived late already at the first automatic check. Only when
   * those records hold every commit the last run counted: with one missing, a commit left out on purpose could pass for a
   * late one, and the check then goes by date alone. Called before this run writes its own counts and records.
   */
  private static async rememberFirstHeads(project: { _id: unknown; history?: { totalCommits?: number } | null }, commits: CommitRef[]): Promise<void> {
    const projectId = String(project._id), counted = project.history?.totalCommits ?? 0;
    if (!counted || !(await this.minedDate(projectId, 1))) return;
    if ((await ProjectModel.findOne({ _id: project._id }).select('+watchedHeads').lean<{ watchedHeads?: string[] }>())?.watchedHeads?.length) return;
    const recorded = new Set((await CommitChangeModel.find({ projectId }).select('hash -_id').lean()).map(r => r.hash));
    const before = commits.filter(c => recorded.has(c.hash));
    if (before.length === counted) await ProjectModel.updateOne({ _id: project._id }, { $set: { watchedHeads: headsOf(before) } });
  }

  private static async minedIndex(projectId: string): Promise<MinedIndex> {
    const index: MinedIndex = { full: new Set(), short: new Set() };
    for await (const s of SnapshotModel.find({ projectId }).select('hash fullHash').lean().cursor()) {
      if ((s as any).fullHash) index.full.add((s as any).fullHash);
      else index.short.add((s as any).hash);
    }
    return index;
  }

  /** The date of the newest (-1) or oldest (1) mined commit; null when nothing was mined. */
  private static async minedDate(projectId: string, order: 1 | -1): Promise<Date | null> {
    const found = await SnapshotModel.findOne({ projectId }).sort({ date: order }).select('date').lean<{ date?: Date }>();
    return found?.date ? new Date(found.date) : null;
  }

  /** The graph of a mined commit, by full hash; legacy snapshots stored only the 7-character hash. */
  private static async loadGraph(projectId: string, hash: string): Promise<MinedGraph | null> {
    const s = (await SnapshotModel.findOne({ projectId, fullHash: hash }).select('nodes edges extractor graphHash').lean())
      ?? (await SnapshotModel.findOne({ projectId, hash: hash.substring(0, 7) }).select('nodes edges extractor graphHash').lean());
    return s ? { nodes: (s as any).nodes as GraphNode[], edges: (s as any).edges as GraphEdge[], extractor: (s as any).extractor, graphHash: (s as any).graphHash } : null;
  }

  /**
   * A commit's counts against `candidate`, its nearest mined commit on the first-parent line ('' for none), whose graph is
   * `before`. A baseline another extractor version read is not compared (its Go or Java edges would all read as changes): the
   * counts are then 0 with status 'incompatible', which keeps them apart from 'none' (nothing before it) and from a
   * comparison that found no change. `before` is returned only when the counts were measured against it. The baseline's
   * graph fingerprint and extractor version are kept (baseGraphHash, baseExtractor): mining the baseline again changes one
   * of them (a new graph, or the same graph read by another version, which decides compatibility), and rebaseline then
   * measures again.
   */
  private static measure(candidate: string, before: MinedGraph | null, after: MinedGraph) {
    const nothing: Counts = { depAdded: 0, depRemoved: 0, resolvedAdded: null, resolvedRemoved: null };
    if (!candidate || !before) {
      return { baseHash: '', baselineStatus: 'none' as BaselineStatus, incompatibleBase: null as string | null, baseGraphHash: null as string | null, baseExtractor: null as ExtractorLabel | null, before: null, diff: nothing };
    }
    const baseGraphHash = before.graphHash ?? null;
    const baseExtractor: ExtractorLabel = before.extractor ?? 'v1';
    if (!sameExtraction(before, after)) {
      return { baseHash: '', baselineStatus: 'incompatible' as BaselineStatus, incompatibleBase: candidate as string | null, baseGraphHash, baseExtractor, before: null, diff: nothing };
    }
    return { baseHash: candidate, baselineStatus: 'compared' as BaselineStatus, incompatibleBase: null as string | null, baseGraphHash, baseExtractor, before: before as Graph | null, diff: this.diffGraphs(before, after) };
  }

  /**
   * Raw counts (import edges as stored, packages and unresolved imports included: the meaning of depAdded / depRemoved,
   * which the research scripts read) and resolved counts (file-to-file dependencies as the views read them, bridge.ts).
   */
  private static diffGraphs(before: Graph, after: Graph): Counts {
    const prevKeys = new Set(before.edges.map(edgeKey));
    const nextKeys = new Set(after.edges.map(edgeKey));
    const resolved = diffResolved(resolvedOf(before), resolvedOf(after));
    return {
      depAdded: after.edges.filter(e => !prevKeys.has(edgeKey(e))).length,
      depRemoved: before.edges.filter(e => !nextKeys.has(edgeKey(e))).length,
      resolvedAdded: resolved.addedPairs.length,
      resolvedRemoved: resolved.removedPairs.length,
    };
  }

  /** What a snapshot's counts cover, measured from `baseHash` (evidenceScope); null for both with no baseline. */
  private static span(hash: string, baseHash: string, parents: ParentIndex): { scope: 'commit' | 'merge' | 'range' | null; rangeCommits: number | null } {
    if (!baseHash) return { scope: null, rangeCommits: null };
    const { scope, commits } = evidenceScope(hash, baseHash, parents);
    return { scope, rangeCommits: commits };
  }

  /**
   * The evidence record for a commit whose dependencies changed against `before`, the graph of `baseHash`. The changed files
   * and the patch cover exactly what the counts cover: the commit's own when its parent is the baseline, otherwise the
   * diff from the baseline (a merge against its first parent, or a range of commits that were not all mined). A range is
   * recorded as cumulative, with how many commits it spans, so it is never read as the work of its last commit alone.
   */
  private static async evidenceDoc(project: any, git: SimpleGit, commit: CommitRef, baseHash: string, parents: ParentIndex, before: Graph, files: number, diff: Counts, basis: EvidenceBasis) {
    const { scope, commits } = evidenceScope(commit.hash, baseHash, parents);
    let patch = '';
    let changedFiles: string[] = [];
    try {
      if (scope === 'commit') {
        patch = detached(capPatch(await git.raw([...plainPaths(), 'show', commit.hash, '--patch'])));
        changedFiles = (await git.raw([...plainPaths(), 'show', commit.hash, '--name-only', '--format='])).split('\n').map(f => f.trim()).filter(Boolean);
      } else {
        patch = detached(capPatch(await git.raw([...plainPaths(), 'diff', baseHash, commit.hash])));
        changedFiles = (await git.raw([...plainPaths(), 'diff', '--name-only', baseHash, commit.hash])).split('\n').map(f => f.trim()).filter(Boolean);
      }
    } catch { /* evidence is best-effort */ }
    let type = 'DEPENDENCY CHANGE';
    if (files > before.nodes.length) type = 'MODULE EXTRACTION';
    if (files < before.nodes.length) type = 'MODULE REMOVAL';
    // Under v1 (raw) the text is the one the research data was mined with; the product says which count it means.
    const counts = basis === 'raw' || diff.resolvedAdded === null
      ? `${diff.depAdded} dependencies added, ${diff.depRemoved} dependencies removed`
      : `${diff.resolvedAdded} file dependencies added, ${diff.resolvedRemoved} removed (resolved imports; raw import edges +${diff.depAdded}/-${diff.depRemoved})`;
    const summary = scope === 'range'
      ? `Detected structural change over ${commits ?? 'several'} commits since ${baseHash.substring(0, 7)} (cumulative, not this commit alone): ${counts}.`
      : scope === 'merge'
        ? `Detected structural change brought in by this merge, against its first parent ${baseHash.substring(0, 7)}: ${counts}.`
        : `Detected structural change: ${counts}.`;
    return {
      projectId: project._id, changeTitle: commit.message.split('\n')[0] || 'Architectural Change', type,
      repository: project.name || 'repository', commit: commit.hash.substring(0, 7), fullHash: commit.hash, baseHash, scope, rangeCommits: commits,
      files: changedFiles.length, date: commit.date, summary,
      depsAdded: diff.depAdded, depsRemoved: diff.depRemoved, resolvedAdded: diff.resolvedAdded, resolvedRemoved: diff.resolvedRemoved, countBasis: basis,
      sourceFiles: changedFiles, diffBefore: patch, diffAfter: '',
    };
  }

  /**
   * Recounts every snapshot whose base is not the one its first-parent line gives now: a gap a later run filled put a
   * nearer commit in between, or the snapshot was counted under the old rule (previous snapshot in time, whatever its
   * branch) and has no baseHash. Its evidence record is redone to match. Commits no longer in the history keep their counts.
   */
  private static async rebaseline(project: any, git: SimpleGit, commits: CommitRef[], alive: () => Promise<void> = async () => {}): Promise<number> {
    const projectId = String(project._id);
    const parents: ParentIndex = new Map(commits.map(c => [c.hash, c.parents]));
    const byFull = new Map(commits.map(c => [c.hash, c]));
    const byShort = new Map(commits.map(c => [c.hash.substring(0, 7), c.hash]));
    const basis = evidenceBasis();
    const rows = await SnapshotModel.find({ projectId }).select('hash fullHash baseHash baselineStatus incompatibleBase graphHash baseGraphHash extractor baseExtractor').lean() as any[];
    const fullOf = (r: any): string | undefined => r.fullHash ?? byShort.get(r.hash);
    const mined = new Set(rows.map(fullOf).filter((h): h is string => !!h));
    // Each mined graph now, by fingerprint and extractor version, to see a baseline mined again since a row was measured
    // against it. Snapshots mined before these were kept read as no fingerprint and v1 on both sides, so they match.
    const fingerprint = new Map(rows.flatMap(r => (fullOf(r) ? [[fullOf(r)!, `${r.extractor ?? 'v1'}:${r.graphHash ?? ''}`] as const] : [])));
    let recounted = 0;
    for (const row of rows) {
      const full = fullOf(row);
      if (!full || !parents.has(full)) continue;
      const candidate = firstParentBase(full, parents, h => mined.has(h)) ?? '';
      // The baseline last settled for the row: compared against, or found incompatible (and left so until it changes).
      const settled = row.baselineStatus === 'incompatible' ? row.incompatibleBase : row.baseHash;
      const sameBase = !candidate || `${row.baseExtractor ?? 'v1'}:${row.baseGraphHash ?? ''}` === fingerprint.get(candidate);
      if (settled === candidate && sameBase) continue;
      await alive();
      const after = await this.loadGraph(projectId, full);
      if (!after) continue;
      const { before, diff, ...baseline } = this.measure(candidate, candidate ? await this.loadGraph(projectId, candidate) : null, after);
      const archChanges = diff.depAdded + diff.depRemoved > 0 ? 1 : 0;
      await SnapshotModel.updateOne({ _id: row._id }, { $set: {
        depAdded: diff.depAdded, depRemoved: diff.depRemoved, resolvedAdded: diff.resolvedAdded, resolvedRemoved: diff.resolvedRemoved, archChanges,
        ...baseline, ...this.span(full, baseline.baseHash, parents), fullHash: full,
      } });
      await EvidenceModel.deleteMany({ projectId, commit: row.hash });
      if (isEvident(basis, diff) && before) await EvidenceModel.insertMany([await this.evidenceDoc(project, git, byFull.get(full)!, baseline.baseHash, parents, before, after.nodes.length, diff, basis)]);
      recounted++;
    }
    return recounted;
  }

  /**
   * After an upgrade the first commit mined has a base that an older extractor version read, and a dependency missing from
   * it may only have been read differently. The base is read once more, by the version of today, for the conformance check
   * alone (BaseReadingModel): the stored snapshot, its counts and evidence, and what was measured against it stay. One
   * commit per branch at most, since later commits have a base of the same version. A failure costs only that comparison.
   */
  private static async readBasesAgain(projectId: string, git: SimpleGit, version: ExtractorVersion, checkCancel: () => void): Promise<void> {
    if (version === 'v1') return;
    try {
      const rows = await SnapshotModel.find({ projectId, baselineStatus: 'incompatible', missingSince: null }).select('incompatibleBase').lean() as { incompatibleBase?: string }[];
      const bases = [...new Set(rows.map(r => r.incompatibleBase).filter((h): h is string => !!h))];
      if (!bases.length) return;
      const known = new Set((await BaseReadingModel.find({ projectId, fullHash: { $in: bases } }).select('fullHash -_id').lean()).map(r => r.fullHash));
      for (const fullHash of bases.filter(h => !known.has(h))) {
        checkCancel();
        await this.checkout(git, fullHash, version);
        const { nodes, edges, packageLinks, staticLinks } = detached(extractDependencies(this.repoDir(projectId), { goModules: true, javaTypes: true, packageImports: true, staticModules: true }));
        await BaseReadingModel.updateOne({ projectId, fullHash }, { $set: { extractor: extractorLabel(version, nodes, packageLinks, staticLinks), nodes, edges } }, { upsert: true });
      }
    } catch (error) {
      if (error instanceof CancelledError) throw error;
      console.warn(`[mining] project ${projectId}: a base mined by an older version could not be read again`, error instanceof Error ? error.message : error);
    }
  }

  /**
   * Mining again: each new snapshot replaces the saved one of its commit in place, keeping its id, so the mappings,
   * versions and reviews pinned to it stay attached (a changed graph shows them as stale). Only the evidence of the
   * commits just analyzed is dropped, right before the batch's new evidence is written. A commit that could not be read
   * again keeps what it had.
   */
  private static async replaceSnapshots(projectId: string, snapshotDocs: any[]) {
    for (const part of chunk(snapshotDocs, SNAPSHOTS_PER_INSERT)) {
      await SnapshotModel.bulkWrite(part.map(doc => ({ replaceOne: { filter: { projectId, hash: doc.hash }, replacement: doc, upsert: true } })), { ordered: false });
    }
    if (snapshotDocs.length) await EvidenceModel.deleteMany({ projectId, commit: { $in: snapshotDocs.map(doc => doc.hash) } });
  }

  /**
   * Ends a mining job (N-03): the project's status first, the job's final status last. Whoever sees the job ended (the
   * mining window, the workspace cards, a test) then reads the project as it now is, and a new job, which can start only
   * once this one has ended, never has its ANALYZING overwritten by this job's late settle. A worker that dies between the
   * two writes leaves the job active, so recoverInterruptedJobs settles the project again on restart. A project write
   * that fails is logged and the job still ends, so the workspace is not held by a job that will never finish.
   */
  private static async finishJob(jobId: string, projectId: string, failed: boolean, patch: Record<string, unknown>) {
    try {
      await this.settleProjectStatus(projectId, failed);
    } catch (error) {
      console.error(`[mining] job ${jobId}: the status of project ${projectId} could not be settled`, error);
    }
    await MiningJobModel.updateOne({ _id: jobId }, { $set: patch });
  }

  private static async settleProjectStatus(projectId: string, failed: boolean) {
    const project = await ProjectModel.findById(projectId);
    if (!project) return;
    const mined = await SnapshotModel.countDocuments({ projectId });
    const total = project.history?.totalCommits ?? 0;
    project.status = mined === 0
      ? (failed ? ProjectStatus.FAILED : ProjectStatus.PENDING)
      : total > 0 && mined >= total ? ProjectStatus.COMPLETED : ProjectStatus.PARTIAL;
    await project.save();
  }
}

/** The mining queue as the application layer sees it (domain/interfaces/IMiningJobQueue.ts). */
export const miningJobQueue: IMiningJobQueue = {
  startScan: (projectId, userId) => MiningService.startScanJob(projectId, userId),
  startMining: (projectId, userId, request) => MiningService.startMiningJob(projectId, userId, request),
  startAbstract: (projectId, userId, snapshotId, modelId) => MiningService.startAbstractJob(projectId, userId, snapshotId, modelId),
  startBenchmark: (projectId, userId, snapshotId, modelIds, benchmarkId) => MiningService.startBenchmarkJob(projectId, userId, snapshotId, modelIds, benchmarkId),
  cancel: async (jobId, options) => (await MiningService.cancelJob(jobId, options)).toJSON() as MiningJobRecord,
  estimate: (project, request) => MiningService.estimate(project, request),
  overview: (project) => MiningService.overview(project) as Promise<MiningOverview>,
  purgeProject: (projectId) => MiningService.purgeProject(projectId),
};

