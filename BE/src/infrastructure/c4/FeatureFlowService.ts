// Feature Flow (v0) of a project's snapshot: the routes of a container and, on demand, the calls traced from one of
// them (flowTrace.ts). The container's files are read from git objects at the snapshot's commit and held in memory;
// the repository's code is never run and nothing is written to the database: a few compiled programs and the flows
// computed from them are kept in memory (least recently used first out), keyed by project, commit, container and the
// analysis and flow versions, so a flow of another commit or of an older method is never served.
import { C4_ANALYSIS_VERSION } from "../../domain/c4/assemble.js";
import { C4_FLOW_VERSION, entryIdOf, flowCoverage, type FeatureFlow, type FlowEntryPoint } from "../../domain/c4/flow.js";
import type { C4Result } from "../../domain/c4/types.js";
import type { IFeatureFlows } from "../../domain/interfaces/IFeatureFlows.js";
import type { ContainerAnalysisService, FlowSource } from "./ContainerAnalysisService.js";
import { FLOW_CODE_FILE, buildFlowProgram, traceRoute, type FlowProgram } from "./flowTrace.js";
import { isSkippedPath, readBlobs, resolveCommit } from "./gitTree.js";

/** The most files and bytes a program is built from: past them the flow is not traced (said so). Measured: a program of
 * 370 TypeScript files (2 MB) holds about 130 MB of heap once checked, so these keep one program under about 600 MB. */
export const FLOW_LIMITS = { files: 1500, bytes: 8_000_000 };

type NotReady = Exclude<C4Result<never>, { status: "ready" | "degraded" }>;

class Lru<V> {
  private readonly map = new Map<string, V>();
  constructor(private readonly size: number) {}
  get(key: string): V | undefined { const v = this.map.get(key); if (v !== undefined) { this.map.delete(key); this.map.set(key, v); } return v; }
  set(key: string, value: V) { this.map.delete(key); this.map.set(key, value); while (this.map.size > this.size) this.map.delete(this.map.keys().next().value!); }
  delete(key: string) { this.map.delete(key); }
  get count() { return this.map.size; }
}

export interface FeatureFlowOptions {
  /** Programs kept in memory (each holds a container's parsed and checked files: about 100 MB for 400 files). */
  programs?: number;
  /** A program not used for this long is let go (its flows stay cached). */
  idleMs?: number;
  /** Flows kept in memory. */
  flows?: number;
}

export class FeatureFlowService implements IFeatureFlows {
  private readonly programs: Lru<{ fp: FlowProgram; ms: number }>;
  private readonly flows: Lru<FeatureFlow>;
  private readonly building = new Map<string, Promise<{ fp: FlowProgram; ms: number } | NotReady>>();
  private readonly idle = new Map<string, NodeJS.Timeout>();
  private readonly idleMs: number;

  constructor(private readonly analysis: Pick<ContainerAnalysisService, "flowSource">, options: FeatureFlowOptions = {}) {
    this.programs = new Lru(options.programs ?? 1);
    this.flows = new Lru(options.flows ?? 300);
    this.idleMs = options.idleMs ?? 10 * 60_000;
  }

  /** Programs held in memory now. */
  get programsHeld(): number { return this.programs.count; }

  /** Lets a program go once it has not been used for idleMs (the timer never keeps the process alive). */
  private touch(key: string) {
    clearTimeout(this.idle.get(key));
    const t = setTimeout(() => { this.programs.delete(key); this.idle.delete(key); }, this.idleMs);
    t.unref();
    this.idle.set(key, t);
  }

  async entrypoints(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<{ snapshotId: string; fullHash: string; entries: FlowEntryPoint[] }>> {
    const source = await this.analysis.flowSource(projectId, containerId, snapshotId);
    if ("status" in source) return source;
    const entries = source.routes.map(r => entryOf(source, containerId, r))
      .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method) || a.file.localeCompare(b.file) || a.line - b.line);
    return { status: "ready", data: { snapshotId: source.snapshotId, fullHash: source.fullHash, entries } };
  }

  async flow(projectId: string, containerId: string, entryId: string, snapshotId?: string): Promise<C4Result<FeatureFlow>> {
    const source = await this.analysis.flowSource(projectId, containerId, snapshotId);
    if ("status" in source) return source;
    const route = source.routes.find(r => entryIdOf(r) === entryId);
    if (!route) return { status: "unavailable", reason: "entry-point-not-found" };
    const key = [projectId, source.fullHash, containerId, entryId, C4_ANALYSIS_VERSION, C4_FLOW_VERSION].join(":");
    const cached = this.flows.get(key);
    if (cached) return { status: "ready", data: { ...cached, stats: { ...cached.stats, durationMs: 0, programMs: 0, programCached: true } } };
    const started = Date.now();
    const built = await this.program(projectId, containerId, source);
    if ("status" in built) return built;
    const programCached = built.ms === 0;
    const traced = traceRoute(built.fp, { route, containerId, componentOf: f => source.componentOf.get(f), neighbours: source.neighbours });
    const flow: FeatureFlow = {
      id: entryId, projectId, snapshotId: source.snapshotId, fullHash: source.fullHash,
      analysisVersion: C4_ANALYSIS_VERSION, flowVersion: C4_FLOW_VERSION,
      entry: entryOf(source, containerId, route),
      nodes: traced.nodes, edges: traced.edges,
      limitations: [
        "static-analysis (read from the code at the snapshot's commit: what the code can call, not a run observed in production)",
        ...traced.limitations,
      ],
      coverage: flowCoverage(traced.nodes, traced.edges, traced.truncated),
      stats: { durationMs: Date.now() - started, programMs: built.ms, programCached, files: built.fp.files },
      generatedAt: new Date().toISOString(),
    };
    this.flows.set(key, flow);
    return { status: "ready", data: flow };
  }

  /** The container's program at the commit: from memory, else built once (requests for the same one wait for it). */
  private async program(projectId: string, containerId: string, source: FlowSource): Promise<{ fp: FlowProgram; ms: number } | NotReady> {
    const key = [projectId, source.fullHash, containerId, C4_ANALYSIS_VERSION, C4_FLOW_VERSION].join(":");
    const kept = this.programs.get(key);
    if (kept) { this.touch(key); return { fp: kept.fp, ms: 0 }; }
    let job = this.building.get(key);
    if (!job) {
      job = this.build(source).finally(() => this.building.delete(key));
      this.building.set(key, job);
    }
    const built = await job;
    if (!("status" in built)) { this.programs.set(key, built); this.touch(key); }
    return built;
  }

  private async build(source: FlowSource): Promise<{ fp: FlowProgram; ms: number } | NotReady> {
    const started = Date.now();
    const commit = await resolveCommit(source.dir, source.fullHash).catch(() => null);
    if (commit !== source.fullHash) return { status: "unavailable", reason: commit === null ? "source-not-available" : "commit-not-in-clone" };
    // Secret-looking files and skipped folders are never read, whatever the list holds.
    const code = [...new Set(source.files)].filter(f => FLOW_CODE_FILE.test(f) && !isSkippedPath(f)).sort();
    if (code.length > FLOW_LIMITS.files) return { status: "unavailable", reason: "too-many-files" };
    const texts = await readBlobs(source.dir, source.fullHash, code);
    let bytes = 0;
    for (const t of texts.values()) bytes += t.length;
    if (bytes > FLOW_LIMITS.bytes) return { status: "unavailable", reason: "too-much-code" };
    // The tsconfig nearest above the container's files gives its path aliases (read as data, never run).
    const common = commonDir(code);
    const dirs = common === null ? [] : ancestors(common);
    const configs = await readBlobs(source.dir, source.fullHash, dirs.map(d => (d ? `${d}/tsconfig.json` : "tsconfig.json")));
    const nearest = dirs.find(d => configs.has(d ? `${d}/tsconfig.json` : "tsconfig.json"));
    // Let the event loop serve other requests before the compiler parses the files.
    await new Promise(resolve => setImmediate(resolve));
    const fp = buildFlowProgram(texts, nearest === undefined ? undefined : { dir: nearest, text: configs.get(nearest ? `${nearest}/tsconfig.json` : "tsconfig.json")! });
    return { fp, ms: Math.max(1, Date.now() - started) };
  }
}

function entryOf(source: FlowSource, containerId: string, r: FlowSource["routes"][number]): FlowEntryPoint {
  const c = source.componentOf.get(r.file);
  return { id: entryIdOf(r), containerId, method: r.method, path: r.path, file: r.file, line: r.line, ...(r.handler ? { handler: r.handler } : {}), ...(c ? { componentId: c.id, componentName: c.name } : {}) };
}

/** The deepest folder holding all the files ("" for the repository root), or null when there are none. */
export function commonDir(files: string[]): string | null {
  if (!files.length) return null;
  let parts = files[0].split("/").slice(0, -1);
  for (const f of files) {
    const p = f.split("/").slice(0, -1);
    let i = 0;
    while (i < parts.length && i < p.length && parts[i] === p[i]) i++;
    parts = parts.slice(0, i);
  }
  return parts.join("/");
}
/** A folder and the folders above it, deepest first, ending with the root (""). */
const ancestors = (dir: string) => { const parts = dir ? dir.split("/") : []; const out: string[] = []; for (let i = parts.length; i >= 0; i--) out.push(parts.slice(0, i).join("/")); return out; };
