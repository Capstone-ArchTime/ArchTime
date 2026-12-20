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
import { pageEvidence } from "../../domain/c4/evidencePage.js";
import { proposeContainerGroups } from "../../domain/c4/grouping.js";
import { componentFiles, httpCallStats, projectComponents, type MappingInput, type Projection, type ProjectionInput } from "../../domain/c4/components.js";
import { ALGORITHM_VERSION, fileDependencies, graphHash, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import type { C4Result, ComponentMappingInfo, ComponentView, ContainerView, FileView, HttpCallStat, RelationshipEvidence, StoredFile, StoredRoute } from "../../domain/c4/types.js";
import type { EvidencePageRequest, IContainerAnalysis } from "../../domain/interfaces/IContainerAnalysis.js";
import { ArchitectureContainerAnalysisModel } from "../database/models/ArchitectureContainerAnalysisModel.js";
import { ArchitectureMappingModel } from "../database/models/ArchitectureMappingModel.js";
import { ArchitectureVersionModel } from "../database/models/ArchitectureReviewModels.js";
import { SnapshotModel } from "../database/models/SnapshotModel.js";
import { JobKind, JobStatus, MiningJobModel } from "../database/models/MiningJobModel.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { MiningService } from "../services/MiningService.js";
import { health } from "./health.js";
import { timelineContext } from "./timelineContext.js";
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
  shared?: [string, string[]][];
  /** [path, lines, [target, line, typeOnly 0|1][]] (see the model). */
  files?: [string, number, [string, number, number][]][];
  /** [container, [method, path, file, line, handler | null][]] (see the model). */
  routes?: [string, [string, string, string, number, string | null, (number | null)?, boolean?][]][];
  /** [relationship, [file, line, shared 0|1, method, path, routeFile, routeLine, calls][]] (see the model). */
  calls?: [string, [string, number, number, string, string, string, number, number][]][] | null;
}

type StoredCalls = NonNullable<Stored["calls"]>;
/** Call statistics in the record's compact form, by relationship, and back. */
export function packCalls(stats: HttpCallStat[]): StoredCalls {
  const byRel = new Map<string, StoredCalls[number][1]>();
  for (const s of stats) byRel.set(s.rel, [...(byRel.get(s.rel) ?? []), [s.file, s.line, s.shared ? 1 : 0, s.route.method, s.route.path, s.route.file, s.route.line, s.calls]]);
  return [...byRel].sort((a, b) => a[0].localeCompare(b[0]));
}
export function unpackCalls(stored: StoredCalls, view: Pick<ContainerView, "relationships">): HttpCallStat[] {
  const target = new Map(view.relationships.map(r => [r.id, r.target]));
  return stored.flatMap(([rel, list]) => list.map(([file, line, shared, method, path, routeFile, routeLine, calls]) => ({
    rel, file, line, shared: shared === 1, route: { container: target.get(rel) ?? "", method, path, file: routeFile, line: routeLine }, calls,
  })));
}

/** The largest snapshot graph grouped in memory, as on the architecture page. */
const MAX_GROUPED_FILES = 20_000;

/** The inputs of Feature Flow for one container of a snapshot (see ContainerAnalysisService.flowSource). */
export interface ServiceHop {
  id:string; file:string; offset:number; container:string; route:StoredRoute;
}
export interface FlowSource {
  serviceEntries?:StoredRoute[];
  outbound?:ServiceHop[];
  context?: { links: { source: string; target: string }[]; signals: import("../../domain/c4/responsibility.js").ResponsibilitySignal[]; partial: boolean };
  browser?: import("../../domain/c4/screens.js").BrowserEvidence;
  snapshotId: string; fullHash: string; dir: string;
  files: string[];
  routes: StoredRoute[];
  componentOf: Map<string, { id: string; name: string }>;
  neighbours: { id: string; name: string; kind: "datastore" | "external" }[];
  /** The grouping componentOf comes from (saved or proposed, its version and when it was saved). */
  mapping?: ComponentMappingInfo;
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
  /** Groupings proposed in memory, by project, snapshot, container, analysis and graph hash (a few kept: Louvain on a large graph takes time). */
  private readonly proposals = new Map<string, ReturnType<typeof proposeContainerGroups>>();

  constructor(options: ContainerAnalysisOptions = {}) {
    this.cloneDir = options.cloneDir ?? (id => MiningService.cloneDir(id));
    this.waitMs = options.waitMs ?? 20_000;
    this.reanalyzeIntervalMs = options.reanalyzeIntervalMs ?? 30_000;
    this.maxRecordBytes = options.maxRecordBytes ?? MAX_RECORD_BYTES;
  }

  health = health;
  timeline = timelineContext;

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
    if (relationshipId.startsWith("c3:")) {
      // A relationship of a component view: projected again from the stored analysis and the snapshot's grouping.
      const containerId = relationshipId.split(":")[1];
      const projected = await this.project(projectId, snapshot, stored, containerId);
      if ("status" in projected) return projected;
      const items = projected.projection.evidence.get(relationshipId);
      return items ? { status: "ready", ...pageEvidence(items, page) } : { status: "unavailable", reason: "relationship-not-found" };
    }
    const items = stored.evidence.find(([id]) => id === relationshipId)?.[1];
    if (!items) return { status: "unavailable", reason: "relationship-not-found" };
    const total = stored.evidenceTruncated?.find(([id]) => id === relationshipId)?.[1] ?? items.length;
    return { status: "ready", ...pageEvidence(items, page, total) };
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

  /** The component view (C3) of one container of a snapshot: its grouping projected onto the container's files. */
  async components(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<ComponentView>> {
    const ready = await this.analysed(projectId, snapshotId);
    if ("status" in ready) return ready;
    const projected = await this.project(projectId, ready.snapshot, ready.stored, containerId);
    if ("status" in projected) return projected;
    return { status: ready.stored.status === "degraded" ? "degraded" : "ready", data: projected.projection.view };
  }

  /** The files of one component of a container, with the imports between them and the container's other files. */
  async componentFiles(projectId: string, containerId: string, componentId: string, snapshotId?: string): Promise<C4Result<FileView>> {
    const ready = await this.analysed(projectId, snapshotId);
    if ("status" in ready) return ready;
    const projected = await this.project(projectId, ready.snapshot, ready.stored, containerId);
    if ("status" in projected) return projected;
    const view = componentFiles(projected.input, projected.projection, componentId);
    return view ? { status: "ready", data: view } : { status: "unavailable", reason: "component-not-found" };
  }

  /**
   * What Feature Flow reads for one container of a snapshot: the commit, the clone, the container's files (its own and
   * the shared code it runs), its routes, the component of each file and the stores and external systems it uses (C2).
   * Chosen and checked exactly as C3 is (same snapshot policy, same stored analysis).
   */
  async flowSource(projectId: string, containerId: string, snapshotId?: string, withContext = false): Promise<FlowSource | Exclude<C4Result<never>, { status: "ready" | "degraded" }>> {
    const ready = await this.analysed(projectId, snapshotId);
    if ("status" in ready) return ready;
    const projected = await this.project(projectId, ready.snapshot, ready.stored, containerId);
    if ("status" in projected) return projected;
    const { stored, snapshot } = ready;
    const {view: c3, evidence} = projected.projection;
    const signals: NonNullable<FlowSource["context"]>["signals"] = [];
    if (withContext) for (const rel of c3.relationships) {
      const other = c3.neighbors.find(n => n.id === rel.target);
      if (!other) continue;
      for (const item of evidence.get(rel.id) ?? []) {
        const { file, line } = item.source;
        if (!line || projected.projection.componentOf.get(file) !== rel.source) continue;
        if (item.kind === "http-call" && item.target?.route) {
          signals.push({ kind:"client", file, line, name: item.target.route.method + " " + item.target.route.path, detail: item.status });
        } else if (other.kind === "external" && ["import","sdk","driver","wiring","config"].includes(item.kind)) {
          signals.push({ kind:"integration", file, line, name:other.name, detail:item.kind });
        }
      }
    }
    const names = new Map(projected.projection.view.components.map(c => [c.id, c.name]));
    const view = projected.input.view;
    // Only service evidence produced by this snapshot can supply a receiver entry.
    const serviceEntries = new Map<string,StoredRoute>();
    const outbound: ServiceHop[] = [];
    const byRelation = new Map(stored.evidence);
    for (const r of view.relationships) {
      if (r.type !== "service-candidate" || (r.source!==containerId && r.target!==containerId)) continue;
      for(const item of byRelation.get(r.id)??[]){
        const target=item.target;
        if(item.status!=="unique" || !target?.line || !target.handler || target.offset===undefined ||
           !item.endpoint || !item.method || item.source.offset===undefined)continue;
        const route={method:item.method.toUpperCase(),path:item.endpoint,file:target.file,line:target.line,
          offset:target.offset,handler:target.handler};
        if(r.target===containerId)serviceEntries.set(JSON.stringify(route),route);
        if(r.source===containerId)outbound.push({id:item.id,file:item.source.file,offset:item.source.offset,container:r.target,route});
      }
    }
    const neighbours = view.relationships.filter(r => r.source === containerId).flatMap(r => {
      const e = view.elements.find(x => x.id === r.target);
      return e && (e.kind === "datastore" || e.kind === "external") ? [{ id: e.id, name: e.name, kind: e.kind }] : [];
    });
    return {
      snapshotId: String(snapshot._id), fullHash: stored.fullHash, dir: this.cloneDir(projectId),
      ...(withContext ? {context: {
        signals, partial: !!stored.evidenceTruncated?.length || stored.status !== "ready",
        links: c3.relationships.filter(r=>r.detection === "static-import" && r.type !== "type-import").map(({source,target})=>({source,target}))
      }} : {}),
      files: [...(stored.owners.find(([id]) => id === containerId)?.[1] ?? []), ...(new Map(stored.shared ?? []).get(containerId) ?? [])],
      ...(view.elements.some(e => e.id === containerId && e.kind === "web-app") ? { browser: {
        routes: [...(projected.input.routes ?? [])],
        items: stored.evidence.flatMap(([id, items]) => {
          const server = view.relationships.find(r => r.id === id && r.source === containerId)?.target;
          return server || id === "calls-" + containerId
            ? items.filter(e => e.kind === "http-call").map(evidence => ({ server, evidence })) : [];
        }),
        truncated: !!stored.evidenceTruncated?.length,
      } } : {}),
      serviceEntries:[...serviceEntries.values()],outbound,
      routes: projected.input.routes?.get(containerId) ?? [],
      componentOf: new Map([...projected.projection.componentOf].map(([f, id]) => [f, { id, name: names.get(id) ?? id }])),
      neighbours: [...new Map(neighbours.map(n => [n.id, n])).values()],
      mapping: projected.input.mapping.info,
    };
  }

  /** The snapshot and its stored container analysis, analysed now when it was not (C3 needs C2 first). */
  private async analysed(projectId: string, snapshotId?: string): Promise<{ snapshot: Snapshot; stored: Stored } | Exclude<C4Result<never>, { status: "ready" | "degraded" }>> {
    const snapshot = await chooseSnapshot<Snapshot>(projectId, snapshotId, SNAPSHOT_FIELDS);
    if (!snapshot) return snapshotId ? { status: "unavailable", reason: "snapshot-not-found" } : { status: "empty", reason: "no-snapshot" };
    let stored = await this.stored(projectId, snapshot);
    if (!stored) {
      const result = await this.run(projectId, snapshot, false);
      if (result.status === "analyzing" || result.status === "unavailable" || result.status === "empty" || result.status === "error") return result;
      stored = await this.stored(projectId, snapshot);
      if (!stored) return { status: "unavailable", reason: "not-analyzed" };
    }
    if (stored.status === "empty") return { status: "empty", reason: stored.reason ?? "no-application-container" };
    return { snapshot, stored };
  }

  /** Projects the snapshot's grouping (saved, else proposed in memory and never saved) onto one container. */
  private async project(projectId: string, snapshot: Snapshot, stored: Stored, containerId: string): Promise<{ input: ProjectionInput; projection: Projection } | Exclude<C4Result<never>, { status: "ready" | "degraded" }>> {
    if (stored.status === "empty" || !stored.files) return { status: "unavailable", reason: "not-analyzed" };
    const mapping = await this.mappingOf(projectId, String(snapshot._id), containerId, stored);
    if ("status" in mapping) return mapping;
    const files = new Map<string, StoredFile>(stored.files.map(([path, lines, imports]) => [path, { path, ...(lines ? { lines } : {}), imports: imports.map(([to, line, t]) => ({ to, line, typeOnly: t === 1 })) }]));
    const input: ProjectionInput = {
      dependencies: mapping.dependencies,
      containerId, view: (await this.answer(projectId, snapshot, stored) as { data: ContainerView }).data,
      evidence: new Map(stored.evidence), truncated: new Set((stored.evidenceTruncated ?? []).map(([id]) => id)),
      owners: new Map(stored.owners), shared: new Map(stored.shared ?? []), files, mapping,
      routes: new Map((stored.routes ?? []).map(([c, list]) => [c, list.map(([method, path, file, line, handler, offset, repeated]) => ({ method, path, file, line, ...(offset != null ? { offset } : {}), ...(repeated ? { repeated } : {}), ...(handler ? { handler } : {}) }))])),
      ...(stored.calls ? { calls: unpackCalls(stored.calls, stored.view) } : {}),
    };
    const projection = projectComponents(input);
    return projection ? { input, projection } : { status: "unavailable", reason: "container-not-found" };
  }

  /** The grouping of a snapshot's files: the saved one (stale when its graph or algorithm changed), else one proposed now. */
  private async mappingOf(projectId: string, snapshotId: string, containerId: string, stored: Stored): Promise<{ components: MappingInput[]; dependencies: ReturnType<typeof fileDependencies>["edges"]; info: ComponentMappingInfo } | { status: "unavailable"; reason: string }> {
    const [saved, snap] = await Promise.all([
      ArchitectureMappingModel.findOne({ projectId, snapshotId }).lean(),
      SnapshotModel.findOne({ _id: snapshotId, projectId }).select("nodes edges").lean<{ nodes?: SnapshotGraph["nodes"]; edges?: SnapshotGraph["edges"] } | null>(),
    ]);
    const graph: SnapshotGraph = { nodes: snap?.nodes ?? [], edges: snap?.edges ?? [] };
    if (!snap) return { status: "unavailable", reason: "snapshot-not-found" };
    const owned = stored.owners.find(([id]) => id === containerId)?.[1] ?? [];
    if (!saved && owned.length > MAX_GROUPED_FILES) return { status: "unavailable", reason: "too-many-files" };
    const dependencies = fileDependencies(graph).edges;
    if (saved) {
      const staleReasons: ("graph-changed" | "algorithm-changed")[] = [];
      if (saved.graphHash !== graphHash(graph)) staleReasons.push("graph-changed");
      if (saved.algorithmVersion !== ALGORITHM_VERSION) staleReasons.push("algorithm-changed");
      const savedAt = (saved as { updatedAt?: Date }).updatedAt ?? (saved as { createdAt?: Date }).createdAt;
      const version = await ArchitectureVersionModel.findOne({ projectId, snapshotId, confirmedBy: { $ne: null } }).lean();
      const confirmed = !staleReasons.length && version?.confirmedBy && version.confirmedAt && savedAt && new Date(version.confirmedAt) >= new Date(savedAt)
        ? { by: version.confirmedBy, at: new Date(version.confirmedAt).toISOString() } : null;
      return {
        dependencies, components: saved.components.map(c => ({ id: c.id, name: c.name, role: c.role, label: c.label, description: c.description ?? "", memberIds: c.memberIds ?? [] })),
        info: {
          source: "saved", generator: saved.generator, algorithmVersion: saved.algorithmVersion, ...(savedAt ? { updatedAt: new Date(savedAt).toISOString() } : {}),
          stale: staleReasons.length > 0, ...(staleReasons.length ? { staleReasons } : {}), confirmed,
        },
      };
    }
    if (!graph.nodes.length) return { status: "unavailable", reason: "no-dependency-graph" };
    const key = JSON.stringify([projectId, snapshotId, containerId, stored.fullHash, stored.computedAt, graphHash(graph)]);
    let proposal = this.proposals.get(key);
    if (!proposal) {
      proposal = proposeContainerGroups(owned, dependencies, new Map(stored.evidence).values());
      this.proposals.set(key, proposal);
      while (this.proposals.size > 6) this.proposals.delete(this.proposals.keys().next().value!);
    }
    return { ...proposal, dependencies };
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
        componentsAvailable: true,
      });
      const owners = new Map<string, string[]>();
      for (const [file, owner] of run.detection.owners) {
        const k = "container" in owner ? owner.container : `none:${owner.none}`;
        const bucket = owners.get(k);
        if (bucket) bucket.push(file);
        else owners.set(k, [file]);
      }
      const view = run.view;
      const ownerList = [...owners].sort((a, b) => a[0].localeCompare(b[0]));
      const shared = [...run.detection.shared].filter(([, files]) => files.length).sort((a, b) => a[0].localeCompare(b[0]));
      const files = run.files.map(f => [f.path, f.lines ?? 0, f.imports.map(i => [i.to, i.line, i.typeOnly ? 1 : 0])]);
      const routes = run.serverRoutes.map(([c, list]) => [c, list.map(r => [r.method, r.path, r.file, r.line, r.handler ?? null, r.offset ?? null, !!r.repeated])]);
      // Counted over all the evidence, before it is shortened to fit the record.
      const calls = packCalls(httpCallStats(view, Object.entries(run.evidence)));
      // Everything but the evidence must fit with room to spare; the evidence gets what is left.
      const rest = BSON.calculateObjectSize({ view, owners: ownerList, shared, files, routes, calls, stats: { ...run.stats, routes: run.routes } }) + 4096;
      const fitted = fitEvidence(Object.entries(run.evidence), this.maxRecordBytes - rest);
      const evidence = fitted.evidence;
      for (const [id, total] of fitted.truncated) view.limitations.push(`${id}: evidence-truncated (${evidence.find(([x]) => x === id)![1].length} of ${total} items kept)`);
      const status = !view.elements.length ? "empty" : view.limitations.some(l => /^(source-limit|files-too-large|manifest-limit)/.test(l)) ? "degraded" : "ready";
      const record = {
        projectId, snapshotId: String(snapshot._id), analysisVersion: C4_ANALYSIS_VERSION, fullHash, graphHash: snapshot.graphHash ?? null,
        status, reason: status === "empty" ? (view.limitations.find(l => l === "no-manifest" || l === "no-application-container") ?? "no-application-container") : null,
        view, evidence, evidenceTruncated: fitted.truncated, owners: ownerList, shared, files, routes, calls, stats: { ...run.stats, routes: run.routes }, durationMs: Date.now() - started, computedAt: new Date(),
      };
      await ArchitectureContainerAnalysisModel.replaceOne({ projectId, snapshotId: record.snapshotId, analysisVersion: C4_ANALYSIS_VERSION }, record, { upsert: true });
      return this.answer(projectId, snapshot, record as unknown as Stored);
    } catch (error) {
      console.error(`[c4] analysis of project ${projectId} snapshot ${String(snapshot._id)} failed:`, error instanceof Error ? error.message : error);
      return { status: "error", message: "The container analysis failed; nothing was stored. Try again later." };
    }
  }
}
