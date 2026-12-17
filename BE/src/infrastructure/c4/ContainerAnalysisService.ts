// The C4 container analysis (C2) of a project's snapshot, cached in architecture_container_analyses (design C4-F03):
// - which snapshot: the one asked for, else the default one of the Architecture Map (snapshotPolicy, Q-30);
// - the source is read from the workspace's clone at the snapshot's full commit hash, from git objects only (the clone
//   is never checked out, fetched or cloned again here);
// - a stored analysis is used while the snapshot's full hash, graph hash and the analysis version are the same, so it
//   keeps working after the clone is gone; it is written only when an analysis finished, never in part;
// - one analysis per snapshot runs at a time (others wait for it); a request that waits too long is told "analyzing".
// It writes nothing but its own collection: no snapshot, mapping, mining result or research output is touched.
import fs from "node:fs";
import path from "node:path";
import { BSON } from "mongodb";
import { C4_ANALYSIS_VERSION } from "../../domain/c4/assemble.js";
import type { C4Result, ContainerView, RelationshipEvidence } from "../../domain/c4/types.js";
import type { EvidencePageRequest, IContainerAnalysis } from "../../domain/interfaces/IContainerAnalysis.js";
import { ArchitectureContainerAnalysisModel } from "../database/models/ArchitectureContainerAnalysisModel.js";
import { JobKind, JobStatus, MiningJobModel } from "../database/models/MiningJobModel.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { MiningService } from "../services/MiningService.js";
import { chooseSnapshot, projectTimeline } from "../services/snapshotPolicy.js";
import { analyzeFacts } from "./analyze.js";
import { resolveCommit } from "./gitTree.js";
import { readCommitFacts } from "./repositoryFacts.js";

const SNAPSHOT_FIELDS = "hash fullHash graphHash title timelineIndex missingSince date";
/** The largest stored record, in BSON bytes (MongoDB allows 16 MB): beyond it the longest evidence lists are
 * shortened, the record says by how much, and the view says so. */
const MAX_RECORD_BYTES = 12_000_000;
/** Lengths an evidence list is cut to, longest first, until the record fits. */
const CAPS = [5000, 2000, 1000, 500, 200, 100, 50, 20];

type EvidenceList = [string, RelationshipEvidence[]][];
/**
 * Shortens the longest evidence lists until `budget` BSON bytes hold them all; returns what was kept and, for each list
 * cut, how many items it had. Throws when even the shortest lists do not fit (the analysis is then not stored).
 */
export function fitEvidence(evidence: EvidenceList, budget: number): { evidence: EvidenceList; truncated: [string, number][] } {
  const sizeOf = (e: EvidenceList) => BSON.calculateObjectSize({ e });
  let kept = evidence;
  const truncated = new Map<string, number>();
  for (const cap of CAPS) {
    if (sizeOf(kept) <= budget) break;
    kept = kept.map(([id, items]) => {
      if (items.length <= cap) return [id, items];
      if (!truncated.has(id)) truncated.set(id, items.length);
      return [id, items.slice(0, cap)];
    });
  }
  if (sizeOf(kept) > budget) throw new Error("analysis-too-large");
  return { evidence: kept, truncated: [...truncated].sort((a, b) => a[0].localeCompare(b[0])) };
}

interface Snapshot { _id: unknown; hash: string; fullHash?: string | null; graphHash?: string | null; title?: string; timelineIndex?: number | null; missingSince?: unknown }
interface Stored {
  status: "ready" | "degraded" | "empty"; reason?: string | null; view: ContainerView; fullHash: string; graphHash?: string | null;
  evidence: [string, RelationshipEvidence[]][]; evidenceTruncated?: [string, number][]; owners: [string, string[]][]; stats: Record<string, unknown>; durationMs: number; computedAt: Date;
}

export interface ContainerAnalysisOptions {
  /** Where a project's clone is (MiningService's cache by default). */
  cloneDir?: (projectId: string) => string;
  /** How long a request waits for a running analysis before it answers "analyzing". */
  waitMs?: number;
  /** The least time between two forced analyses of one project. */
  reanalyzeIntervalMs?: number;
  /** The largest stored record in BSON bytes (tests lower it). */
  maxRecordBytes?: number;
}

/** A repository web address fit for "View source" links: https only, no credentials, no ".git". */
export function browsableRepoUrl(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return undefined;
    return `https://${u.host}${u.pathname.replace(/\.git$/, "").replace(/\/+$/, "")}`;
  } catch {
    return undefined;
  }
}

export class ContainerAnalysisService implements IContainerAnalysis {
  private readonly running = new Map<string, Promise<C4Result<ContainerView>>>();
  private readonly lastForced = new Map<string, number>();
  private readonly cloneDir: (projectId: string) => string;
  private readonly waitMs: number;
  private readonly reanalyzeIntervalMs: number;
  private readonly maxRecordBytes: number;

  constructor(options: ContainerAnalysisOptions = {}) {
    this.cloneDir = options.cloneDir ?? (id => MiningService.cloneDir(id));
    this.waitMs = options.waitMs ?? 20_000;
    this.reanalyzeIntervalMs = options.reanalyzeIntervalMs ?? 30_000;
    this.maxRecordBytes = options.maxRecordBytes ?? MAX_RECORD_BYTES;
  }

  async containers(projectId: string, snapshotId?: string): Promise<C4Result<ContainerView>> {
    const snapshot = await chooseSnapshot<Snapshot>(projectId, snapshotId, SNAPSHOT_FIELDS);
    if (!snapshot) return snapshotId ? { status: "unavailable", reason: "snapshot-not-found" } : { status: "empty", reason: "no-snapshot" };
    const stored = await this.stored(projectId, snapshot);
    if (stored) return this.answer(projectId, snapshot, stored);
    return this.run(projectId, snapshot, false);
  }

  async evidence(projectId: string, relationshipId: string, snapshotId?: string, page: EvidencePageRequest = {}): Promise<C4Result<RelationshipEvidence[]>> {
    const snapshot = await chooseSnapshot<Snapshot>(projectId, snapshotId, SNAPSHOT_FIELDS);
    if (!snapshot) return { status: "unavailable", reason: "snapshot-not-found" };
    const stored = await this.stored(projectId, snapshot);
    if (!stored) return { status: "unavailable", reason: "not-analyzed" };
    const items = stored.evidence.find(([id]) => id === relationshipId)?.[1];
    if (!items) return { status: "unavailable", reason: "relationship-not-found" };
    const offset = page.offset ?? 0;
    const limit = page.limit ?? Math.max(items.length - offset, 0);
    const total = stored.evidenceTruncated?.find(([id]) => id === relationshipId)?.[1] ?? items.length;
    return { status: "ready", data: items.slice(offset, offset + limit), page: { offset, limit, stored: items.length, total } };
  }

  async analyze(projectId: string, snapshotId?: string): Promise<C4Result<ContainerView>> {
    const snapshot = await chooseSnapshot<Snapshot>(projectId, snapshotId, SNAPSHOT_FIELDS);
    if (!snapshot) return snapshotId ? { status: "unavailable", reason: "snapshot-not-found" } : { status: "empty", reason: "no-snapshot" };
    // The clone is being fetched or read by a scan, a mining run or the automatic check: analyse it after that.
    const busy = await MiningJobModel.exists({ projectId, kind: { $in: [JobKind.SCAN, JobKind.MINE, JobKind.WATCH] }, status: { $in: [JobStatus.QUEUED, JobStatus.RUNNING] } });
    if (busy) return { status: "unavailable", reason: "mining-in-progress" };
    const last = this.lastForced.get(projectId) ?? 0;
    if (Date.now() - last < this.reanalyzeIntervalMs) return { status: "unavailable", reason: "reanalyze-too-soon" };
    this.lastForced.set(projectId, Date.now());
    return this.run(projectId, snapshot, true);
  }

  /** The stored files of each container of a snapshot's analysis (C3 reads them), or null when it was not analysed. */
  async owners(projectId: string, snapshotId: string): Promise<Map<string, string[]> | null> {
    const snapshot = await chooseSnapshot<Snapshot>(projectId, snapshotId, SNAPSHOT_FIELDS);
    const stored = snapshot ? await this.stored(projectId, snapshot) : null;
    return stored ? new Map(stored.owners) : null;
  }

  private async stored(projectId: string, snapshot: Snapshot): Promise<Stored | null> {
    const doc = await ArchitectureContainerAnalysisModel.findOne({ projectId, snapshotId: String(snapshot._id), analysisVersion: C4_ANALYSIS_VERSION }).lean<Stored | null>();
    if (!doc) return null;
    // Never a result read at another commit or over another graph under this snapshot's name.
    const sameCommit = snapshot.fullHash ? doc.fullHash === snapshot.fullHash : doc.fullHash.startsWith(snapshot.hash);
    return sameCommit && (doc.graphHash ?? null) === (snapshot.graphHash ?? null) ? doc : null;
  }

  private async answer(projectId: string, snapshot: Snapshot, stored: Stored): Promise<C4Result<ContainerView>> {
    if (stored.status === "empty") return { status: "empty", reason: stored.reason ?? "no-application-container" };
    const [project, timeline] = await Promise.all([
      ProjectModel.findById(projectId).select("name repoUrl").lean<{ name?: string; repoUrl?: string } | null>(),
      projectTimeline(projectId),
    ]);
    const onLine = typeof snapshot.timelineIndex === "number" && !snapshot.missingSince;
    const repo = browsableRepoUrl(project?.repoUrl);
    const view: ContainerView = {
      ...stored.view,
      system: { ...stored.view.system, name: project?.name ?? stored.view.system.name },
      provenance: {
        ...stored.view.provenance,
        snapshot: { ...stored.view.provenance.snapshot, ...(onLine && timeline?.branch ? { branch: timeline.branch } : {}) },
        ...(repo ? { repository: { url: repo, commit: stored.fullHash } } : {}),
      },
    };
    (view as ContainerView & { analysis?: unknown }).analysis = { snapshotId: String(snapshot._id), fullHash: stored.fullHash, computedAt: new Date(stored.computedAt).toISOString(), durationMs: stored.durationMs, stats: stored.stats };
    return { status: stored.status, data: view };
  }

  /** Runs (or joins) the analysis of a snapshot, waiting at most waitMs for it. */
  private async run(projectId: string, snapshot: Snapshot, force: boolean): Promise<C4Result<ContainerView>> {
    const key = `${projectId}:${String(snapshot._id)}`;
    let job = this.running.get(key);
    if (!job) {
      job = this.compute(projectId, snapshot, force).finally(() => this.running.delete(key));
      this.running.set(key, job);
    }
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<C4Result<ContainerView>>(resolve => { timer = setTimeout(() => resolve({ status: "analyzing" }), this.waitMs); });
    try { return await Promise.race([job, late]); } finally { clearTimeout(timer); }
  }

  private async compute(projectId: string, snapshot: Snapshot, force: boolean): Promise<C4Result<ContainerView>> {
    if (!force) { const again = await this.stored(projectId, snapshot); if (again) return this.answer(projectId, snapshot, again); }
    const dir = this.cloneDir(projectId);
    if (!fs.existsSync(path.join(dir, ".git")) && !fs.existsSync(path.join(dir, "HEAD"))) return { status: "unavailable", reason: "source-not-available" };
    const fullHash = await resolveCommit(dir, snapshot.fullHash ?? snapshot.hash);
    if (!fullHash || (snapshot.fullHash && fullHash !== snapshot.fullHash)) return { status: "unavailable", reason: "commit-not-in-clone" };
    try {
      const started = Date.now();
      const project = await ProjectModel.findById(projectId).select("name repoUrl").lean<{ name?: string; repoUrl?: string } | null>();
      const { facts, index } = await readCommitFacts(dir, fullHash);
      const run = analyzeFacts(facts, index, {
        system: { name: project?.name ?? "System" },
        snapshot: { fullHash, hash: snapshot.hash.slice(0, 7), ...(snapshot.title ? { title: snapshot.title } : {}) },
        generatedAt: new Date().toISOString(),
        componentsAvailable: false,
      });
      const owners = new Map<string, string[]>();
      for (const [file, owner] of run.detection.owners) {
        const k = "container" in owner ? owner.container : `none:${owner.none}`;
        owners.set(k, [...(owners.get(k) ?? []), file]);
      }
      const view = run.view;
      const ownerList = [...owners].sort((a, b) => a[0].localeCompare(b[0]));
      // Everything but the evidence must fit with room to spare; the evidence gets what is left.
      const rest = BSON.calculateObjectSize({ view, owners: ownerList, stats: { ...run.stats, routes: run.routes } }) + 4096;
      const fitted = fitEvidence(Object.entries(run.evidence), this.maxRecordBytes - rest);
      const evidence = fitted.evidence;
      for (const [id, total] of fitted.truncated) view.limitations.push(`${id}: evidence-truncated (${evidence.find(([x]) => x === id)![1].length} of ${total} items kept)`);
      const status = !view.elements.length ? "empty" : view.limitations.some(l => /^(source-limit|files-too-large|manifest-limit)/.test(l)) ? "degraded" : "ready";
      const record = {
        projectId, snapshotId: String(snapshot._id), analysisVersion: C4_ANALYSIS_VERSION, fullHash, graphHash: snapshot.graphHash ?? null,
        status, reason: status === "empty" ? (view.limitations.find(l => l === "no-manifest" || l === "no-application-container") ?? "no-application-container") : null,
        view, evidence, evidenceTruncated: fitted.truncated, owners: ownerList, stats: { ...run.stats, routes: run.routes }, durationMs: Date.now() - started, computedAt: new Date(),
      };
      await ArchitectureContainerAnalysisModel.replaceOne({ projectId, snapshotId: record.snapshotId, analysisVersion: C4_ANALYSIS_VERSION }, record, { upsert: true });
      return this.answer(projectId, snapshot, record as unknown as Stored);
    } catch (error) {
      console.error(`[c4] analysis of project ${projectId} snapshot ${String(snapshot._id)} failed:`, error instanceof Error ? error.message : error);
      return { status: "error", message: "The container analysis failed; nothing was stored. Try again later." };
    }
  }
}
