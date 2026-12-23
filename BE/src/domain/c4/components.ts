// C3: the components of one container, projected from the file-to-component mapping of the snapshot (the grouping the
// architecture page uses: saved for the snapshot, or proposed now in memory and never saved) onto the files the container
// analysis assigned to that container. Component dependencies are aggregated from resolved imports between member files
// (runtime and type-only kept apart, directed); a relationship of the container to another container, a data store or
// an external system is drawn from a component only when the file the evidence names (the calling file, the file
// declaring the route, the file using the driver) belongs to that component. Nothing is named from file names here: a
// component keeps the mapping's id, name and description.
import { C4_ANALYSIS_VERSION } from "./assemble.js";
import { isJvmFile } from "./integrations.js";
import type {
  C4Component, C4Element, ComponentNaming, C4Label, C4Metric, C4Relationship, ComponentCoverage, ComponentInterface, ComponentMappingInfo, ComponentView, ContainerView,
  FileView, HttpCallStat, RelationshipEvidence, RouteKey, StoredFile, StoredRoute, UnattributedRelationship,
} from "./types.js";

/** A component of the mapping, as stored (ArchitectureMapping) or proposed (proposeMapping). */
export interface MappingInput { id: string; name: string; role: string; label: string; description: string; memberIds: string[]; naming?: ComponentNaming }

export interface ProjectionInput {
  containerId: string;
  /** Only draw dependencies in the snapshot graph with source evidence at this commit. */
  dependencies: { source: string; target: string }[];
  /** The stored C2 view of the snapshot and its evidence, by relationship id. */
  view: ContainerView;
  evidence: Map<string, RelationshipEvidence[]>;
  /** Relationships whose stored evidence was shortened. */
  truncated?: Set<string>;
  /** Owner (a container id, "none:test", "none:library"...) -> its files. */
  owners: Map<string, string[]>;
  /** Container -> the files of shared libraries it runs. */
  shared: Map<string, string[]>;
  /** Source files with their lines and resolved imports. */
  files: Map<string, StoredFile>;
  mapping: { components: MappingInput[]; info: ComponentMappingInfo };
  /** Container -> the routes it declares (absent in analyses stored before routes were kept). */
  routes?: Map<string, StoredRoute[]>;
  /** Matched HTTP calls counted over all the evidence (absent in analyses stored before they were kept). */
  calls?: HttpCallStat[];
}

export interface Projection { view: ComponentView; evidence: Map<string, RelationshipEvidence[]>; componentOf: Map<string, string> }

const APP_KINDS = new Set(["web-app", "api", "worker", "app"]);
const MATCHED = new Set(["unique", "specific", "order"]);
const RUNTIME_DETECTION = "Static import between member files (TypeScript compiler API): a dependency of the code, not a call observed at run time";
const JAVA_DETECTION = "Static import, or type of the same package named in the code, between member files (Java or Kotlin source text): a dependency of the code, not a call observed at run time";
const TYPE_DETECTION = "Type-only import between member files (TypeScript compiler API): no code of the target runs for it";

/** proposeMapping's bucket of files with no dependency on, or from, the rest: its files are unassigned, not a component. */
export const isLeftovers = (m: Pick<MappingInput, "name" | "role" | "label">) => m.label === "UNKNOWN" && m.role === "other" && m.name === "Unassigned Files";

const metric = (key: C4Metric["key"], value: number): C4Metric => ({ key, value });
/** Entries an interface list keeps (the totals say how many there are). */
const INTERFACE_LIMIT = 100;

/** A route's identity: its container, method, full path and declaration (a declaration line can make several routes). */
export const routeKeyOf = (r: RouteKey) => [r.container, r.method, r.path, r.file, r.line].join("\u0000");

/**
 * The matched HTTP calls of a C2 view, counted per relationship, calling file and route. Run over all the evidence,
 * before it is shortened for storage. The route comes from the evidence's own match (method and full path), never from
 * the declaration line alone; evidence without it (an older analysis) is left out.
 */
export function httpCallStats(view: Pick<ContainerView, "relationships">, evidence: Iterable<[string, RelationshipEvidence[]]>): HttpCallStat[] {
  const http = new Map(view.relationships.filter(r => r.type === "http-request").map(r => [r.id, r]));
  const out = new Map<string, HttpCallStat>();
  for (const [rel, items] of evidence) {
    const r = http.get(rel);
    if (!r) continue;
    for (const e of items) {
      if (!MATCHED.has(e.status) || !e.target?.route) continue;
      const route: RouteKey = { container: r.target, method: e.target.route.method, path: e.target.route.path, file: e.target.file, line: e.target.line ?? 0 };
      const shared = e.source.note === "shared code";
      const key = [rel, e.source.file, shared ? 1 : 0, routeKeyOf(route)].join("\u0001");
      const seen = out.get(key);
      if (seen) { seen.calls++; seen.line = Math.min(seen.line, e.source.line ?? 0); }
      else out.set(key, { rel, file: e.source.file, line: e.source.line ?? 0, shared, route, calls: 1 });
    }
  }
  return [...out.values()];
}

/** Call counts are complete only with the statistics kept before the evidence was shortened; counted from the stored
 * evidence (an analysis without them) they may be low, and evidence without its route is not counted at all. */
const interfacesComplete = (input: ProjectionInput) => !!input.calls;

/**
 * The HTTP interface of each component: the routes its member files declare (with the client calls matched to each)
 * and the routes of other containers its member files' calls were matched to. Read from the stored routes and the call
 * statistics (else the stored evidence, marked incomplete); nothing is inferred from names. A route is identified by
 * container, method, full path and declaration, so a router mounted twice gives two routes with their own calls.
 */
function interfacesOf(input: ProjectionInput, componentOf: Map<string, string>): Map<string, ComponentInterface> {
  const { containerId, view } = input;
  const routes = input.routes ?? new Map<string, StoredRoute[]>();
  const http = new Map(view.relationships.filter(r => r.type === "http-request").map(r => [r.id, r]));
  const calls = input.calls ?? httpCallStats(view, input.evidence);
  const complete = interfacesComplete(input);
  const calledAt = new Map<string, number>();
  const requires = new Map<string, Map<string, ComponentInterface["requires"][number]>>();
  for (const s of calls) {
    const r = http.get(s.rel);
    if (!r) continue;
    if (r.target === containerId) calledAt.set(routeKeyOf(s.route), (calledAt.get(routeKeyOf(s.route)) ?? 0) + s.calls);
    if (r.source !== containerId || s.shared) continue;
    const c = componentOf.get(s.file);
    if (!c) continue;
    const key = routeKeyOf(s.route);
    const list = requires.get(c) ?? new Map<string, ComponentInterface["requires"][number]>();
    const seen = list.get(key);
    if (seen) {
      seen.calls += s.calls;
      if (s.file < seen.file || (s.file === seen.file && s.line < seen.line)) { seen.file = s.file; seen.line = s.line; }
    } else list.set(key, { method: s.route.method, path: s.route.path, target: s.route.container, calls: s.calls, file: s.file, line: s.line, declared: { file: s.route.file, line: s.route.line } });
    requires.set(c, list);
  }
  const provides = new Map<string, ComponentInterface["provides"]>();
  for (const route of routes.get(containerId) ?? []) {
    const c = componentOf.get(route.file);
    if (!c) continue;
    provides.set(c, [...(provides.get(c) ?? []), { ...route, calls: calledAt.get(routeKeyOf({ container: containerId, ...route })) ?? 0 }]);
  }
  const out = new Map<string, ComponentInterface>();
  for (const c of new Set([...provides.keys(), ...requires.keys()])) {
    const p = (provides.get(c) ?? []).sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method) || a.line - b.line);
    const q = [...(requires.get(c)?.values() ?? [])].sort((a, b) => a.target.localeCompare(b.target) || a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
    // The links to other containers are kept whole (one per declaring file), apart from the lists cut for display.
    const targets = new Map<string, ComponentInterface["targets"][number]>();
    for (const x of q) {
      const key = `${x.target}\u0000${x.declared.file}`;
      const seen = targets.get(key);
      if (seen) { seen.calls += x.calls; seen.routes++; } else targets.set(key, { container: x.target, file: x.declared.file, calls: x.calls, routes: 1 });
    }
    out.set(c, { provides: p.slice(0, INTERFACE_LIMIT), requires: q.slice(0, INTERFACE_LIMIT), providesTotal: p.length, requiresTotal: q.length, complete, targets: [...targets.values()] });
  }
  return out;
}

export function projectComponents(input: ProjectionInput): Projection | null {
  const { containerId, view, mapping } = input;
  const container = view.elements.find(e => e.id === containerId && !e.outside && APP_KINDS.has(e.kind));
  if (!container) return null;
  const ownerOf = new Map<string, string>();
  for (const [owner, files] of input.owners) for (const f of files) ownerOf.set(f, owner);
  const own = [...(input.owners.get(containerId) ?? [])].sort();
  const ownSet = new Set(own);
  const basis: C4Label = mapping.info.confirmed && !mapping.info.stale ? "USER_CONFIRMED" : "INFERENCE";
  const snapshot = view.provenance.snapshot.hash;

  // Each file belongs to the first mapping component that lists it; the leftovers bucket is no component.
  const groupOf = new Map<string, string>();
  for (const m of mapping.components) if (!isLeftovers(m)) for (const f of m.memberIds) if (!groupOf.has(f)) groupOf.set(f, m.id);
  const components: C4Component[] = [];
  const componentOf = new Map<string, string>();
  for (const m of mapping.components) {
    if (isLeftovers(m)) continue;
    const members = m.memberIds.filter(f => ownSet.has(f) && groupOf.get(f) === m.id).sort();
    if (!members.length) continue;
    for (const f of members) componentOf.set(f, m.id);
    const away = new Map<string, number>();
    for (const f of m.memberIds) if (!ownSet.has(f) && groupOf.get(f) === m.id) { const o = ownerOf.get(f) ?? "unknown"; away.set(o, (away.get(o) ?? 0) + 1); }
    components.push({
      id: m.id, name: m.name, responsibility: m.description, basis, role: m.role,
      members: members.map(path => ({ path, ...(input.files.get(path)?.lines ? { lines: input.files.get(path)!.lines } : {}) })),
      naming: m.naming ?? { method: "saved", files: members.length },
      ...(away.size ? { elsewhere: [...away].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([owner, files]) => ({ owner, files })) } : {}),
    });
  }
  const interfaces = interfacesOf(input, componentOf);
  // Without stored routes (an older analysis) no interface is given rather than an empty one.
  if (input.routes) for (const c of components) c.interface = interfaces.get(c.id) ?? { provides: [], requires: [], providesTotal: 0, requiresTotal: 0, complete: interfacesComplete(input), targets: [] };
  const unassignedFiles = own.filter(f => !componentOf.has(f));
  const sharedFiles = input.shared.get(containerId) ?? [];
  const coverage: ComponentCoverage = {
    files: own.length, assigned: own.length - unassignedFiles.length, unassigned: unassignedFiles.length, shared: sharedFiles.length,
    ratio: own.length ? Math.round(((own.length - unassignedFiles.length) / own.length) * 1000) / 1000 : 0, unassignedFiles,
  };

  const relationships: C4Relationship[] = [];
  const evidence = new Map<string, RelationshipEvidence[]>();
  const stamp = (relId: string, items: Omit<RelationshipEvidence, "id" | "snapshot" | "analysisVersion">[]) =>
    items.map((e, i) => ({ ...e, id: `${relId}:${i + 1}`, snapshot, analysisVersion: C4_ANALYSIS_VERSION }));

  // Component dependencies: distinct file pairs, a pair runtime when any of its imports is.
  const snapshotPairs = new Set(input.dependencies.map(e => e.source + "\u0000" + e.target));
  let outsideGraph = 0;
  const pairs = new Map<string, Map<string, { line: number; typeOnly: boolean }>>();
  let leaving = 0;
  for (const f of own) {
    const from = componentOf.get(f);
    for (const i of input.files.get(f)?.imports ?? []) {
      if (i.to === f) continue;
      if (!snapshotPairs.has(f + "\u0000" + i.to)) { outsideGraph++; continue; }
      if (!ownSet.has(i.to)) { leaving++; continue; }
      const to = componentOf.get(i.to);
      if (!from || !to || from === to) continue;
      const key = `${from}\u0000${to}`;
      const byPair = pairs.get(key) ?? new Map<string, { line: number; typeOnly: boolean }>();
      const pk = `${f}\u0000${i.to}`;
      const seen = byPair.get(pk);
      if (!seen) byPair.set(pk, { line: i.line, typeOnly: i.typeOnly });
      else if (seen.typeOnly && !i.typeOnly) byPair.set(pk, { line: i.line, typeOnly: false });
      pairs.set(key, byPair);
    }
  }
  for (const [key, byPair] of [...pairs].sort((a, b) => a[0].localeCompare(b[0]))) {
    const [from, to] = key.split("\u0000");
    const id = `c3:${containerId}:dep:${from}:${to}`;
    const list = [...byPair].map(([pk, v]) => ({ file: pk.split("\u0000")[0], target: pk.split("\u0000")[1], ...v }))
      .sort((a, b) => Number(a.typeOnly) - Number(b.typeOnly) || a.file.localeCompare(b.file) || a.line - b.line);
    const runtime = list.filter(x => !x.typeOnly).length;
    evidence.set(id, stamp(id, list.map(x => ({
      kind: "import" as const, source: { file: x.file, line: x.line, ...(x.typeOnly ? { note: "types only" } : {}) }, target: { file: x.target },
      status: "observed" as const, detection: x.typeOnly ? TYPE_DETECTION : isJvmFile(x.file) ? JAVA_DETECTION : RUNTIME_DETECTION,
    }))));
    relationships.push({
      id, source: from, target: to, label: runtime ? "imports" : "imports types", type: runtime ? "import" : "type-import",
      detection: "static-import", basis: "INFERENCE",
      metrics: [metric("filePairs", list.length), metric("runtimeImports", runtime), metric("typeOnlyPairs", list.length - runtime)],
      evidenceCount: list.length,
    });
  }

  // Context: a relationship of the container is drawn from a component when the file its evidence names is a member.
  const componentIds = new Set(components.map(c => c.id));
  const contextId = (id: string) => (componentIds.has(id) ? `ctx-${id}` : id);
  const neighbors = new Map<string, C4Element>();
  const unattributed: UnattributedRelationship[] = [];
  const limitations: string[] = [];
  let incomingHttp = false;
  for (const r of view.relationships) {
    const direction = r.source === containerId ? "out" : r.target === containerId ? "in" : null;
    if (!direction || r.source === r.target) continue;
    const other = view.elements.find(e => e.id === (direction === "out" ? r.target : r.source));
    if (!other) continue;
    const http = r.type === "http-request";
    const byComponent = new Map<string, RelationshipEvidence[]>();
    const missed = new Map<UnattributedRelationship["reason"], number>();
    const miss = (reason: UnattributedRelationship["reason"]) => missed.set(reason, (missed.get(reason) ?? 0) + 1);
    for (const e of input.evidence.get(r.id) ?? []) {
      if (http && !MATCHED.has(e.status)) continue;
      const file = direction === "out" ? e.source.file : e.target?.file;
      if (!file) { miss("no-file"); continue; }
      if (direction === "out" && e.source.note === "shared code") { miss("shared-code"); continue; }
      const c = componentOf.get(file);
      if (!c) { miss("unassigned-files"); continue; }
      const group = byComponent.get(c);
      if (group) group.push(e);
      else byComponent.set(c, [e]);
    }
    for (const [reason, items] of [...missed].sort((a, b) => a[0].localeCompare(b[0]))) unattributed.push({ relationship: r.id, neighbor: other.id, direction, items, reason });
    if (!byComponent.size) continue;
    if (http && direction === "in") incomingHttp = true;
    if (input.truncated?.has(r.id)) limitations.push(`${r.id}: context-from-shortened-evidence (only the evidence kept with the container analysis is attributed)`);
    const nid = contextId(other.id);
    neighbors.set(nid, { ...other, id: nid, drillable: false });
    for (const [c, items] of [...byComponent].sort((a, b) => a[0].localeCompare(b[0]))) {
      const [source, target] = direction === "out" ? [c, nid] : [nid, c];
      const id = `c3:${containerId}:ctx:${source}:${target}`;
      evidence.set(id, stamp(id, items.map(({ id: _id, snapshot: _s, analysisVersion: _v, ...rest }) => rest)));
      const files = new Set(items.map(e => (direction === "out" ? e.source.file : e.target!.file)));
      relationships.push({
        id, source, target, label: r.label, type: r.type, ...(r.protocol ? { protocol: r.protocol } : {}),
        detection: `${r.detection}; ${direction === "out" ? "attributed-by-calling-file" : "attributed-by-route-file"}`,
        basis: "INFERENCE",
        metrics: http
          ? [metric("callSites", items.length), metric("endpoints", new Set(items.map(e => `${e.method ?? ""} ${e.endpoint ?? ""}`)).size), metric("files", files.size)]
          : [metric("files", files.size)],
        note: `container-relationship:${r.id}`,
        evidenceCount: items.length,
      });
    }
  }

  if (mapping.info.source === "proposed") limitations.push("mapping-proposed (the grouping was computed now from the snapshot's dependency graph and is not saved)");
  if (mapping.info.stale) limitations.push(`mapping-stale (${(mapping.info.staleReasons ?? []).join(", ")})`);
  if (coverage.unassigned) limitations.push(`unassigned-files (${coverage.unassigned} of ${coverage.files} files are in no component)`);
  if (coverage.shared) limitations.push(`shared-code-not-drawn (${coverage.shared} files of shared libraries this container runs are not drawn as its components)`);
  if (outsideGraph) limitations.push("outside-snapshot-graph (" + outsideGraph + ")");
  if (leaving) limitations.push(`imports-leaving-container (${leaving} imports reach shared code or another container: not drawn here)`);
  if (incomingHttp) limitations.push("incoming-http-by-route-file (a call reaching the server is attributed to the component of the file declaring the route; its handler may live in another file)");
  if (unattributed.length) limitations.push(`context-not-traced (${unattributed.reduce((s, u) => s + u.items, 0)} evidence items of ${new Set(unattributed.map(u => u.relationship)).size} container relationships name no file of a component)`);

  return {
    view: {
      container: { ...container, drillable: false },
      components, neighbors: [...neighbors.values()], relationships, focus: [], limitations,
      provenance: { ...view.provenance, analysisVersion: C4_ANALYSIS_VERSION },
      mapping: mapping.info, coverage, unattributed,
    },
    evidence, componentOf,
  };
}

/** The files of one component of the container, and the imports between them and the container's other files. */
export function componentFiles(input: ProjectionInput, projection: Projection, componentId: string, maxOthers = 80): FileView | null {
  const component = projection.view.components.find(c => c.id === componentId);
  if (!component) return null;
  const members = new Set(component.members.map(m => m.path));
  const own = new Set(input.owners.get(input.containerId) ?? []);
  const snapshotPairs = new Set(input.dependencies.map(e => e.source + "\u0000" + e.target));
  const edges = new Map<string, { from: string; to: string; line: number; typeOnly: boolean }>();
  const add = (from: string, to: string, line: number, typeOnly: boolean) => {
    const k = `${from}\u0000${to}`;
    const seen = edges.get(k);
    if (!seen || (seen.typeOnly && !typeOnly)) edges.set(k, { from, to, line, typeOnly });
  };
  for (const f of own) for (const i of input.files.get(f)?.imports ?? []) {
    if (i.to === f || !own.has(i.to) || !(members.has(f) || members.has(i.to))) continue;
    if (snapshotPairs.has(f + "\u0000" + i.to)) add(f, i.to, i.line, i.typeOnly);
  }
  const weight = new Map<string, number>();
  for (const e of edges.values()) for (const f of [e.from, e.to]) if (!members.has(f)) weight.set(f, (weight.get(f) ?? 0) + 1);
  const others = [...weight].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const kept = new Set(others.slice(0, maxOthers).map(([f]) => f));
  const limitations: string[] = [];
  if (others.length > maxOthers) limitations.push(`files-capped (${others.length - maxOthers} files of other components with the fewest imports are not drawn)`);
  const line = (path: string, member: boolean) => ({ path, ...(input.files.get(path)?.lines ? { lines: input.files.get(path)!.lines } : {}), componentId: projection.componentOf.get(path) ?? "", member });
  return {
    containerId: input.containerId, component,
    files: [...[...members].sort().map(p => line(p, true)), ...[...kept].sort().map(p => line(p, false))],
    edges: [...edges.values()].filter(e => (members.has(e.from) || kept.has(e.from)) && (members.has(e.to) || kept.has(e.to)))
      .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to)),
    limitations, provenance: projection.view.provenance,
  };
}
