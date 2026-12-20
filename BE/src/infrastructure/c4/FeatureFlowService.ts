// Feature Flow (v0) of a project's snapshot: the routes of a container and, on demand, the calls traced from one of
// them (flowTrace.ts). The container's files are read from git objects at the snapshot's commit and held in memory;
// the repository's code is never run and nothing is written to the database: a compiled program and the traces
// computed from it are kept in memory (least recently used first out), keyed by project, commit, container and the
// analysis and flow versions, so a flow of another commit or of an older method is never served. A trace does not
// depend on how files are grouped into components: the current grouping is put on it at every request, so a changed
// mapping shows at once without building anything again. One program is built or held at a time, whatever the
// projects asking: a request for another program waits for the one being built.
import { tmpdir } from "node:os";
import { RESPONSIBILITY_VERSION, projectResponsibilities, type SourceSignals, type ResponsibilityView } from "../../domain/c4/responsibility.js";
import { Worker } from "node:worker_threads";
import type { AnalysisJob, AnalysisRequest } from "./analysisWorker.js";
import { SCREEN_VERSION } from "../../domain/c4/screens.js";
import type { ScreenView } from "../../domain/c4/screens.js";
import { C4_ANALYSIS_VERSION } from "../../domain/c4/assemble.js";
import { C4_FLOW_VERSION, entryIdOf, flowCoverage, type FeatureFlow, type FlowEntryPoint, type FlowNode } from "../../domain/c4/flow.js";
import type { C4Result } from "../../domain/c4/types.js";
import type { IFeatureFlows } from "../../domain/interfaces/IFeatureFlows.js";
import type { ContainerAnalysisService, FlowSource } from "./ContainerAnalysisService.js";
import { FLOW_CODE_FILE, type TraceResult } from "./flowTrace.js";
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

}

export interface FeatureFlowOptions {
  timeoutMs?: number;
  maxJobs?: number;
  /** A program not used for this long is let go (its traces stay cached). */
  idleMs?: number;
  /** Traces kept in memory. */
  flows?: number;
}

/** A trace as cached: what the code says, without the components of the grouping (put on at each request). */
interface Reply { result: TraceResult | ScreenView | SourceSignals; programMs: number; files: number }
interface Traced { result: TraceResult; ms: number; programMs: number; files: number; generatedAt: string }

export class FeatureFlowService implements IFeatureFlows {
  private readonly traces: Lru<Traced>;
  private readonly idleMs: number;
  private readonly timeoutMs: number;
  private readonly maxJobs: number;
  private readonly pending = new Map<string, Promise<Reply | NotReady>>();
  private gate: Promise<unknown> = Promise.resolve();
  private worker?: Worker;
  private activeKey?: string;
  private idle?: NodeJS.Timeout;
  private peak = 0;

  constructor(private readonly analysis: Pick<ContainerAnalysisService, "flowSource">, options: FeatureFlowOptions = {}) {
    this.traces = new Lru(Math.max(1, options.flows ?? 300));
    this.idleMs = options.idleMs ?? 10 * 60_000;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.maxJobs = options.maxJobs ?? 8;
  }

  get programsHeld() { return this.activeKey ? 1 : 0; }
  get load() { return { held: this.programsHeld, building: Number(!!this.worker && !this.activeKey), peakPrograms: this.peak, queued: this.pending.size }; }

  private async release() {
    const old = this.worker;
    this.worker = undefined;
    this.activeKey = undefined;
    clearTimeout(this.idle);
    if (old) await old.terminate();
  }

  private startWorker() {
    const dev = import.meta.url.endsWith(".ts");
    const url = new URL(dev ? "./analysisWorker.ts" : "./analysisWorker.js", import.meta.url);
    // tsx is a development dependency only. Production loads the compiled ESM module directly.
    const bootstrap = dev ? new URL("data:text/javascript," + encodeURIComponent(
      "import { register } from " + JSON.stringify(import.meta.resolve("tsx/esm/api")) + "; register(); await import(" + JSON.stringify(url.href) + ");"
    )) : url;
    const worker = new Worker(bootstrap, { execArgv: [], env: { TEMP: tmpdir(), TMP: tmpdir(), TMPDIR: tmpdir() }, resourceLimits: { maxOldGenerationSizeMb: 384 } });
    const reset = () => {
      if (this.worker === worker) { this.worker = undefined; this.activeKey = undefined; }
    };
    worker.on("error", reset);
    worker.once("exit", reset);
    this.worker = worker;
    this.peak = 1;
    return worker;
  }

  private submit(key: string, taskId: string, source: FlowSource, job: AnalysisJob): Promise<Reply | NotReady> {
    const pending = this.pending.get(taskId);
    if (pending) return pending;
    if (this.pending.size >= this.maxJobs) return Promise.resolve({ status: "unavailable", reason: "analysis-busy" });
    const run = this.gate.then(async (): Promise<Reply | NotReady> => {
      clearTimeout(this.idle);
      try {
        const request: AnalysisRequest = { key, job };
        if (!this.worker || this.activeKey !== key) {
          await this.release();
          const init = await this.readProgram(source);
          if ("status" in init) return init;
          request.init = init;
        }
        const worker = this.worker ?? this.startWorker();
        worker.ref();
        const reply = await new Promise<Reply>((resolve, reject) => {
          const timer = setTimeout(() => reject(Error("analysis-timeout")), this.timeoutMs);
          const exit = () => { clearTimeout(timer); reject(Error("analysis-worker-failed")); };
          worker.once("exit", exit);
          const done = (value: Reply) => { clearTimeout(timer); worker.off("exit", exit); resolve(value); };
          worker.once("message", done);
          worker.postMessage(request);
        });
        this.activeKey = key;
        worker.unref();
        this.idle = setTimeout(() => { this.gate = this.gate.then(() => this.pending.size ? undefined : this.release()); }, this.idleMs);
        this.idle.unref();
        return reply;
      } catch (err) {
        await this.release();
        return { status: "unavailable", reason: err instanceof Error && err.message === "analysis-timeout" ? err.message : "analysis-worker-failed" };
      }
    }).finally(() => this.pending.delete(taskId));
    this.gate = run.catch(() => undefined);
    this.pending.set(taskId, run);
    return run;
  }

  private readonly signalCache = new Lru<SourceSignals>(3);

  async responsibilities(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<ResponsibilityView>> {
    const source = await this.analysis.flowSource(projectId, containerId, snapshotId, true);
    if ("status" in source) return source;
    const key = [projectId, source.fullHash, containerId].join(":");
    const version = RESPONSIBILITY_VERSION;
    const cacheKey = [key, C4_ANALYSIS_VERSION, version].join(":");
    let index = this.signalCache.get(cacheKey);
    if (!index) {
      const reply = await this.submit(key, "responsibilities:" + cacheKey, source, { kind:"responsibilities" });
      if ("status" in reply) return reply;
      if (!("signals" in reply.result)) throw Error("Unexpected responsibility result");
      index = reply.result;
      this.signalCache.set(cacheKey, index);
    }
    // Cache only file-level signals. A user can edit the mapping without changing the Git commit.
    const signals = [...index.signals, ...(source.context?.signals ?? [])];
    let partial = index.partial || !!source.context?.partial;
    for (const route of source.routes) {
      signals.push({ kind:"route", name:route.method + " " + route.path, file:route.file, line:route.line, entry:entryIdOf(route) });
    }
    if (source.browser) {
      const ui = await this.browserView(projectId, containerId, source);
      if ("status" in ui) partial = true;
      else {
        partial ||= ui.limitations.some(l=>l.endsWith("-limit"));
        for (const screen of ui.screens) {
          if (screen.confidence !== "resolved") continue;
          signals.push({ kind:"screen", file:screen.file, line:screen.line, name:screen.path, screen:screen.id });
          for (const action of screen.actions) {
            if (action.kind === "effect") continue;
            const targets = [...new Set(action.calls.filter(c=>c.target).map(c=>c.method + " " + c.endpoint))];
            signals.push({ kind:"action", name:action.name, detail:[action.event,...targets.slice(0,2)].join(" · "),
              file:action.file, line:action.line, screen:screen.id, action:action.id });
          }
        }
      }
    }
    const stale = !!source.mapping?.stale;
    const profiles = projectResponsibilities({ signals, partial }, {
      owners:source.componentOf, links:source.context?.links ?? [], stale,
    });
    return { status:"ready", data:{ containerId, snapshotId:source.snapshotId, fullHash:source.fullHash, version, stale, partial, profiles } };
  }

  private readonly screenCache = new Lru<ScreenView>(2);

  async screens(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<ScreenView>> {
    const source = await this.analysis.flowSource(projectId, containerId, snapshotId);
    if ("status" in source) return source;
    const view = await this.browserView(projectId, containerId, source);
    if ("status" in view) return view;
    return { status: "ready", data: { ...view, screens: view.screens.map(screen => ({
      ...screen, component: source.componentOf.get(screen.file),
    })) } };
  }

  private async browserView(projectId: string, containerId: string, source: FlowSource): Promise<ScreenView | NotReady> {
    if (!source.browser) return { status: "unavailable", reason: "not-browser" };
    const scope = { containerId, snapshotId: source.snapshotId, fullHash: source.fullHash };
    const key = [projectId, scope.snapshotId, source.fullHash, containerId, SCREEN_VERSION, C4_ANALYSIS_VERSION].join(":");
    let view = this.screenCache.get(key);
    if (!view) {
      const reply = await this.submit([projectId, source.fullHash, containerId].join(":"), "screens:" + key, source,
        { kind: "screens", browser: source.browser, scope });
      if ("status" in reply) return reply;
      if (!("screens" in reply.result)) throw Error("Unexpected analysis result");
      view = reply.result;
      this.screenCache.set(key, view);
    }
    return view;
  }

  async entrypoints(projectId: string, containerId: string, snapshotId?: string): Promise<C4Result<{ snapshotId: string; fullHash: string; entries: FlowEntryPoint[] }>> {
    const source = await this.analysis.flowSource(projectId, containerId, snapshotId);
    if ("status" in source) return source;
    const entries = [...source.routes,...(source.serviceEntries??[])].map(r => entryOf(source, containerId, r))
      .sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method) || a.file.localeCompare(b.file) || a.line - b.line);
    return { status: "ready", data: { snapshotId: source.snapshotId, fullHash: source.fullHash, entries } };
  }

  async flow(projectId: string, containerId: string, entryId: string, snapshotId?: string): Promise<C4Result<FeatureFlow>> {
    return this.follow(projectId,containerId,entryId,snapshotId,
      {remaining:6, nodes:150, edges:400, deadline:Date.now()+15000},new Set());
  }

  // Reuse single-container traces only. Cross-service composition is bounded per
  // request and pins all receivers to the caller's exact snapshot.
  private async follow(projectId:string, containerId:string, entryId:string, snapshotId:string|undefined,
    budget:{remaining:number;nodes:number;edges:number;deadline:number}, parents:Set<string>):Promise<C4Result<FeatureFlow>> {

    const source = await this.analysis.flowSource(projectId, containerId, snapshotId);
    if ("status" in source) return source;
    const route = [...source.routes,...(source.serviceEntries??[])].find(r => entryIdOf(r) === entryId);
    if (!route) return { status: "unavailable", reason: "entry-point-not-found" };
    const key = [projectId, source.fullHash, containerId, entryId, C4_ANALYSIS_VERSION, C4_FLOW_VERSION].join(":");
    let traced = this.traces.get(key);
    const fromCache = !!traced;
    if (!traced) {
      const started = Date.now();
      const reply = await this.submit([projectId, source.fullHash, containerId].join(":"), "trace:" + key, source,
        { kind: "trace", input: { route, containerId, neighbours: source.neighbours, outbound:source.outbound } });
      if ("status" in reply) return reply;
      if (!("nodes" in reply.result)) throw Error("Unexpected analysis result");
      traced = { ...reply, result: reply.result, ms: Date.now() - started, generatedAt: new Date().toISOString() };
      this.traces.set(key, traced);
    }
    // The grouping of now: components put on the code steps by their file.
    const nodes: FlowNode[] = traced.result.nodes.map(n => {
      const c = n.file && (n.kind === "endpoint" || n.kind === "middleware" || n.kind === "handler" || n.kind === "function" || n.kind === "method") ? source.componentOf.get(n.file) : undefined;
      return c ? { ...n, componentId: c.id, componentName: c.name } : n;
    });
    const m = source.mapping;
    const edges=[...traced.result.edges];
    const limitations=[...traced.result.limitations];
    let truncated=traced.result.truncated;
    budget.nodes-=nodes.length;
    budget.edges-=edges.length;
    const chain=new Set(parents).add(containerId+":"+entryId);
    const stats=fromCache ? {durationMs:0,programMs:0,programCached:true,files:traced.files}
      : {durationMs:traced.ms,programMs:traced.programMs,programCached:traced.programMs===0,files:traced.files};
    const hops=new Map(source.outbound?.map(h=>["rpc:"+h.id,h]));
    for(const node of [...nodes]){
      const hop=hops.get(node.id);
      if(!hop)continue;
      const next=entryIdOf(hop.route);
      const stop=(why:string)=>{
        truncated=true;
        limitations.push("service-stop ("+hop.container+", "+why+")");
        nodes[nodes.indexOf(node)]={...node,truncated:true};
      };
      if(chain.has(hop.container+":"+next)){stop("cycle");continue;}
      if(chain.size>3 || budget.remaining<=0 || budget.nodes<=0 || budget.edges<=0 || Date.now()>=budget.deadline){
        stop("limit");continue;
      }
      budget.remaining--;
      const child=await this.follow(projectId,hop.container,next,source.snapshotId,budget,chain);
      if(child.status!=="ready" || child.data.fullHash!==source.fullHash || child.data.snapshotId!==source.snapshotId){
        stop("receiver unavailable");continue;
      }
      const branch=child.data;
      const root=branch.nodes.find(n=>n.kind==="endpoint");
      if(!root || !branch.nodes.some(n=>n.kind==="handler" && n.basis==="FACT")){
        stop("handler unresolved");continue;
      }
      if(nodes.length+branch.nodes.length-1>150 || edges.length+branch.edges.length>400){stop("graph limit");continue;}
      const prefix=node.id+"/";
      const scoped=(id:string)=>id===root.id?node.id:prefix+id;
      for(const n of branch.nodes)if(n!==root)nodes.push({...n,id:scoped(n.id),containerId:n.containerId??hop.container});
      for(const e of branch.edges)edges.push({...e,id:prefix+e.id,source:scoped(e.source),target:scoped(e.target),
        ...(e.source===root.id?{basis:"INFERENCE" as const,via:hop.route.method+" · "+hop.container,
          timing:hop.route.method==="EMIT"?"deferred" as const:"callback" as const}:{})});
      truncated ||= branch.coverage.truncated;
      limitations.push("service-target-unverified ("+hop.container+" · "+hop.route.path+")",
        ...branch.limitations.filter(l=>!l.startsWith("static-analysis")).map(l=>hop.container+" · "+l));
      stats.durationMs+=branch.stats.durationMs;
      stats.programMs+=branch.stats.programMs;
      stats.programCached &&= branch.stats.programCached;
    }
    const flow: FeatureFlow = {
      id: entryId, projectId, snapshotId: source.snapshotId, fullHash: source.fullHash,
      analysisVersion: C4_ANALYSIS_VERSION, flowVersion: C4_FLOW_VERSION,
      entry: entryOf(source, containerId, route),
      nodes, edges,
      limitations: [
        "static-analysis (read from the code at the snapshot's commit: what the code can call, not a run observed in production)",
        ...limitations,
      ],
      coverage: flowCoverage(nodes, edges, truncated, limitations),
      stats,
      ...(m ? { mapping: { source: m.source, algorithmVersion: m.algorithmVersion, ...(m.updatedAt ? { updatedAt: m.updatedAt } : {}), stale: m.stale, confirmed: !!m.confirmed } } : {}),
      generatedAt: traced.generatedAt,
    };
    return { status: "ready", data: flow };
  }

  private async readProgram(source: FlowSource): Promise<NonNullable<AnalysisRequest["init"]> | NotReady> {
    const commit = await resolveCommit(source.dir, source.fullHash).catch(() => null);
    if (commit !== source.fullHash) return { status: "unavailable", reason: commit === null ? "source-not-available" : "commit-not-in-clone" };
    // Secret-looking files and skipped folders are never read, whatever the list holds.
    const code = [...new Set(source.files)].filter(f => FLOW_CODE_FILE.test(f) && !isSkippedPath(f)).sort();
    if (code.length > FLOW_LIMITS.files) return { status: "unavailable", reason: "too-many-files" };
    const texts = await readBlobs(source.dir, source.fullHash, code);
    let bytes = 0;
    for (const t of texts.values()) bytes += Buffer.byteLength(t);
    if (bytes > FLOW_LIMITS.bytes) return { status: "unavailable", reason: "too-much-code" };
    // The tsconfig nearest above the container's files gives its path aliases (read as data, never run).
    const common = commonDir(code);
    const dirs = common === null ? [] : ancestors(common);
    const configs = await readBlobs(source.dir, source.fullHash, dirs.map(d => (d ? `${d}/tsconfig.json` : "tsconfig.json")));
    const nearest = dirs.find(d => configs.has(d ? `${d}/tsconfig.json` : "tsconfig.json"));
    const config = nearest === undefined ? undefined : { dir: nearest, text: configs.get(nearest ? `${nearest}/tsconfig.json` : "tsconfig.json")! };
    return { texts, config };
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
