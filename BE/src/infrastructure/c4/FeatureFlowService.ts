// Feature Flow (v0) of a project's snapshot: the routes of a container and, on demand, the calls traced from one of
// them (flowTrace.ts). The container's files are read from git objects at the snapshot's commit and held in memory;
// the repository's code is never run and nothing is written to the database: a compiled program and the traces
// computed from it are kept in memory (least recently used first out), keyed by project, commit, container and the
// analysis and flow versions, so a flow of another commit or of an older method is never served. A trace does not
// depend on how files are grouped into components: the current grouping is put on it at every request, so a changed
// mapping shows at once without building anything again. One program is built or held at a time, whatever the
// projects asking: a request for another program waits for the one being built.
import { C4_ANALYSIS_VERSION } from "../../domain/c4/assemble.js";
import { C4_FLOW_VERSION, entryIdOf, flowCoverage, type FeatureFlow, type FlowEntryPoint, type FlowNode } from "../../domain/c4/flow.js";
import type { C4Result } from "../../domain/c4/types.js";
import type { IFeatureFlows } from "../../domain/interfaces/IFeatureFlows.js";
import type { ContainerAnalysisService, FlowSource } from "./ContainerAnalysisService.js";
import { FLOW_CODE_FILE, buildFlowProgram, traceRoute, type FlowProgram, type TraceResult } from "./flowTrace.js";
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
  /** Drops the least recently used entries until `room` more fit. */
  makeRoom(room: number): string[] { const out: string[] = []; while (this.map.size && this.map.size + room > this.size) { const k = this.map.keys().next().value!; this.map.delete(k); out.push(k); } return out; }
  get count() { return this.map.size; }
}

export interface FeatureFlowOptions {
  /** Programs kept in memory (each holds a container's parsed and checked files: about 100 MB for 400 files). */
  programs?: number;
  /** A program not used for this long is let go (its traces stay cached). */
  idleMs?: number;
  /** Traces kept in memory. */
  flows?: number;
}

/** A trace as cached: what the code says, without the components of the grouping (put on at each request). */
interface Traced { result: TraceResult; ms: number; programMs: number; files: number; generatedAt: string }

export class FeatureFlowService implements IFeatureFlows {
  private readonly programs: Lru<{ fp: FlowProgram; ms: number }>;
  private readonly traces: Lru<Traced>;
  private readonly building = new Map<string, Promise<{ fp: FlowProgram; ms: number } | NotReady>>();
  private readonly idle = new Map<string, NodeJS.Timeout>();
  private readonly idleMs: number;
  private readonly capacity: number;
  /** Builds run one after another (a program's memory is let go before the next is built). */
  private gate: Promise<unknown> = Promise.resolve();
  private peak = 0;

  constructor(private readonly analysis: Pick<ContainerAnalysisService, "flowSource">, options: FeatureFlowOptions = {}) {
    this.capacity = Math.max(1, options.programs ?? 1);
    this.programs = new Lru(this.capacity);
    this.traces = new Lru(options.flows ?? 300);
    this.idleMs = options.idleMs ?? 10 * 60_000;
  }

  /** Programs held in memory now. */
  get programsHeld(): number { return this.programs.count; }
  /** Programs held and being built now, and the most there were at once since the service started. */
  get load(): { held: number; building: number; peakPrograms: number } { return { held: this.programs.count, building: this.building.size, peakPrograms: this.peak }; }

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
    let traced = this.traces.get(key);
    const fromCache = !!traced;
    if (!traced) {
      const started = Date.now();
      const built = await this.program(projectId, containerId, source);
      if ("status" in built) return built;
      // Built just now: let the event loop serve other requests before the compiler checks what the trace asks.
      if (built.ms) await new Promise(resolve => setImmediate(resolve));
      const result = traceRoute(built.fp, { route, containerId, neighbours: source.neighbours });
      traced = { result, ms: Date.now() - started, programMs: built.ms, files: built.fp.files, generatedAt: new Date().toISOString() };
      this.traces.set(key, traced);
    }
    // The grouping of now: components put on the code steps by their file.
    const nodes: FlowNode[] = traced.result.nodes.map(n => {
      const c = n.file && (n.kind === "endpoint" || n.kind === "middleware" || n.kind === "handler" || n.kind === "function" || n.kind === "method") ? source.componentOf.get(n.file) : undefined;
      return c ? { ...n, componentId: c.id, componentName: c.name } : n;
    });
    const m = source.mapping;
    const flow: FeatureFlow = {
      id: entryId, projectId, snapshotId: source.snapshotId, fullHash: source.fullHash,
      analysisVersion: C4_ANALYSIS_VERSION, flowVersion: C4_FLOW_VERSION,
      entry: entryOf(source, containerId, route),
      nodes, edges: traced.result.edges,
      limitations: [
        "static-analysis (read from the code at the snapshot's commit: what the code can call, not a run observed in production)",
        ...traced.result.limitations,
      ],
      coverage: flowCoverage(nodes, traced.result.edges, traced.result.truncated, traced.result.limitations),
      stats: fromCache ? { durationMs: 0, programMs: 0, programCached: true, files: traced.files } : { durationMs: traced.ms, programMs: traced.programMs, programCached: traced.programMs === 0, files: traced.files },
      ...(m ? { mapping: { source: m.source, algorithmVersion: m.algorithmVersion, ...(m.updatedAt ? { updatedAt: m.updatedAt } : {}), stale: m.stale, confirmed: !!m.confirmed } } : {}),
      generatedAt: traced.generatedAt,
    };
    return { status: "ready", data: flow };
  }

  /** The container's program at the commit: from memory, else built once (requests for the same one wait for it). */
  private async program(projectId: string, containerId: string, source: FlowSource): Promise<{ fp: FlowProgram; ms: number } | NotReady> {
    const key = [projectId, source.fullHash, containerId, C4_ANALYSIS_VERSION, C4_FLOW_VERSION].join(":");
    const kept = this.programs.get(key);
    if (kept) { this.touch(key); return { fp: kept.fp, ms: 0 }; }
    let job = this.building.get(key);
    if (!job) {
      // One build at a time: the next waits, then lets the held programs go to make room before it reads any file.
      const run = this.gate.then(async () => {
        const again = this.programs.get(key);
        if (again) return { fp: again.fp, ms: 0 };
        for (const k of this.programs.makeRoom(1)) { clearTimeout(this.idle.get(k)); this.idle.delete(k); }
        this.peak = Math.max(this.peak, this.programs.count + 1);
        const built = await this.build(source);
        if (!("status" in built)) { this.programs.set(key, built); this.touch(key); }
        return built;
      });
      job = run.finally(() => this.building.delete(key));
      this.gate = run.catch(() => undefined);
      this.building.set(key, job);
    }
    const built = await job;
    if (!("status" in built)) this.touch(key);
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
