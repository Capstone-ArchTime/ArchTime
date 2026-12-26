// Puts a C2 view together from what was read at one commit: the containers, the HTTP calls matched to routes, and the
// data stores and external systems each container's runtime files use. Every element and every line carries its
// evidence; ids and order are deterministic, so the same commit and analysis version always give the same view.
import { isTestPath } from "./containers.js";
import type { CallMatch } from "./endpoints.js";
import { DIALECTS, INTEGRATIONS, JAVA_SQL, JDBC_NAMES, ORM_OF, SERVICE_PATHS, hostPath, inJavaPackage, isJvmFile, moduleOf, type IntegrationRule } from "./integrations.js";
import type {
  C4Confidence, C4Element, C4Metric, C4Relationship, ConfidenceReason, ContainerDetection, ContainerView, EvidenceStatus,
  DetectedContainer, RelationshipEvidence, RepositoryFacts, SourceRef, TargetCheck,
} from "./types.js";

/**
 * Bumped whenever the detection rules or the stored shape change: cached analyses of another version are recomputed.
 * v2: host, port and proxy of a call; weak, conflicting and external calls; calls of every container; confidence from
 * target fit, endpoints and ambiguity; protocols per pair; shared code followed by imported names.
 * v3: compose ports (container and published) and listen-port provenance; a default URL keeps its host; proxy path
 * rewrites; protocols from the call, its wrapper and the route handler only; endpoint match confidence apart from
 * target verification (targetCheck).
 * v4: the record keeps each container file's lines and resolved imports and the shared code each container runs, so
 * the component view (C3) is projected without reading the clone again; containers are drillable.
 * v5: the evidence of a matched call names the route's method and full path (a declaration line can make several
 * routes); the record keeps call statistics counted before the evidence is shortened (C3 interfaces).
 * v8: Java and Kotlin modules (Maven, Gradle, Ant) are read: servers, workers, desktop, command-line and Android
 * applications, their routes, HTTP calls and gateway routes; client wrappers that take an options object are followed.
 * v9: path aliases as TypeScript reads them: a star in the middle of a target, a config's own aliases before those
 * it extends or that stand beside it, none from above a folder with its own tsconfig.json, and never for Node's own modules.
 */
export const C4_ANALYSIS_VERSION = "c4-static-v9";

export interface HttpReading {
  /** The container making the calls. */
  client: string;
  matches: CallMatch[];
  /** Whether its calls run in a browser (a web application). */
  browser?: boolean;
  /** Requests it forwards to a server by configuration: the routes of a gateway. */
  forwards?: { file: string; line: number; code: string; server: string }[];
}

export interface AssembleInput {
  system: { name: string; description?: string };
  facts: RepositoryFacts;
  detection: ContainerDetection;
  http: HttpReading[];
  snapshot: { fullHash: string; hash: string; branch?: string; title?: string };
  repository?: { url: string; commit: string };
  generatedAt: string;
  /** Whether C3 can be opened for application containers. */
  componentsAvailable: boolean;
}

export interface AnalysisStats {
  filesRead: number;
  sourceFiles: number;
  containers: number;
  dataStores: number;
  externalSystems: number;
  relationships: number;
  http: { callSites: number; unique: number; resolvedByRules: number; ambiguous: number; weak: number; conflict: number; external: number; unmatched: number; unresolved: number };
  unassignedFiles: number;
  toolingFiles: number;
  testFiles: number;
}

export interface AssembleResult { view: ContainerView; evidence: Record<string, RelationshipEvidence[]>; stats: AnalysisStats }

const STATUS_DETECTION = "Static analysis (TypeScript compiler API): client call compared with the routes servers declare";
const JVM_DETECTION = "Static analysis (Java or Kotlin source text): client call compared with the routes servers declare";
const FORWARD_DETECTION = "A gateway route forwards requests to this server";
const SECRET_HINT = /(secret|passw(or)?d|token|api[_-]?key|private[_-]?key|authorization|bearer|credential)/i;
/** A code excerpt safe to show: one line, at most 160 characters, never a line that names a secret. */
export function excerpt(code: string | undefined): string | undefined {
  if (!code) return undefined;
  const line = code.trim().replace(/\s+/g, " ");
  if (!line || SECRET_HINT.test(line) || /[A-Za-z0-9+/_-]{40,}/.test(line)) return undefined;
  return line.length > 160 ? `${line.slice(0, 159)}…` : line;
}
const ref = (file: string, line?: number, code?: string, note?: string): SourceRef => {
  const c = excerpt(code);
  return { file, ...(line ? { line } : {}), ...(c ? { code: c } : {}), ...(note ? { note } : {}) };
};
const sortRefs = (a: SourceRef, b: SourceRef) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0);
const metric = (key: C4Metric["key"], value: number): C4Metric => ({ key, value });
const uniq = <T>(xs: T[]) => [...new Set(xs)];

/** Packages of the ORMs that can be configured with a dialect. */
const ORM_PACKAGES: Record<string, string> = { typeorm: "TypeORM", "@nestjs/typeorm": "TypeORM", sequelize: "Sequelize", "@nestjs/sequelize": "Sequelize", knex: "Knex" };

interface Hit { file: string; line: number; tech: string; strong: boolean; via: "import" | "call" | "url" | "config"; code?: string; name?: string }

/**
 * What `rule` finds in the runtime files of one container. An ORM configured with a dialect (type: 'postgres') counts
 * for that data store, not for the generic SQL one; `configuredOrms`: ORMs seen with a dialect, whose imports then
 * name nothing more.
 */
function hitsFor(rule: IntegrationRule, files: string[], facts: RepositoryFacts, urlsCount: boolean, configuredOrms: Map<string, string>, java?: { stores: NonNullable<DetectedContainer["stores"]>; sql: Set<string> }): Hit[] {
  const out: Hit[] = [];
  const primaryUrl = (u: string) => {
    const hp = hostPath(u);
    if (hp) for (const [re, tech] of rule.urls ?? []) if (re.test(hp)) return tech;
    for (const [re, key] of SERVICE_PATHS) if (re.test(u) && rule.paths?.[key]) return rule.paths[key];
    return null;
  };
  for (const file of files) {
    const s = facts.signals.get(file);
    if (!s) continue;
    if (java && isJvmFile(file)) for (const i of s.imports) {
      if (i.resolved) continue;
      const known = rule.java?.find(([prefix]) => inJavaPackage(i.spec, prefix))?.[1];
      // java.sql, JPA...: a use of the database the application is set up with, of an unnamed one when none is known.
      const sql = (java.sql.size ? java.sql.has(rule.key) : rule.key === "sql") ? JAVA_SQL.find(([prefix]) => inJavaPackage(i.spec, prefix))?.[1] : undefined;
      const tech = known ?? sql;
      if (tech) out.push({ file, line: i.line, tech, strong: false, via: "import", code: `import ${i.spec}` });
    } else for (const i of s.imports) {
      const mod = moduleOf(i.spec);
      if (!mod || i.typeOnly || i.reexport) continue;
      // An ORM configured with a dialect: importing it is a use of that data store (TypeORM with type: 'postgres').
      const orm = Object.entries(ORM_PACKAGES).find(([pkg]) => pkg === mod)?.[1];
      const store = orm ? configuredOrms.get(orm) : undefined;
      if (store && store !== "sql") { if (store === rule.key) out.push({ file, line: i.line, tech: orm!, strong: false, via: "import", code: `import "${i.spec}"` }); continue; }
      if (rule.packages?.[mod]) out.push({ file, line: i.line, tech: rule.packages[mod], strong: false, via: "import", code: `import "${i.spec}"` });
    }
    for (const c of s.calls) {
      const store = c.dialect ? DIALECTS[c.dialect] : undefined;
      if (store && store !== "sql") { if (store === rule.key) out.push({ file, line: c.line, tech: ORM_OF[c.name] ?? rule.label, strong: true, via: "call", code: c.code, name: c.name }); continue; }
      if (rule.calls?.[c.name]) out.push({ file, line: c.line, tech: (c.dialect && JDBC_NAMES[c.dialect]) || rule.calls[c.name], strong: true, via: "call", code: c.code, name: c.name });
    }
    if (urlsCount) for (const u of s.urls) { const tech = primaryUrl(u.url); if (tech && !out.some(h => h.via === "url" && h.file === file && h.line === u.line)) out.push({ file, line: u.line, tech, strong: false, via: "url", code: u.code }); }
  }
  if (!out.length) return out;
  if (java) for (const x of java.stores) if (x.key === rule.key) out.push({ file: x.evidence.file, line: x.evidence.line ?? 1, tech: x.tech, strong: false, via: "config", code: x.evidence.code, name: x.configured ? "configured" : "driver" });
  for (const file of files) for (const u of facts.signals.get(file)?.urls ?? []) {
    const hp = hostPath(u.url);
    const tech = hp ? rule.secondaryUrls?.find(([re]) => re.test(hp))?.[1] : undefined;
    if (tech && !out.some(h => h.via === "url" && h.file === file && h.line === u.line)) out.push({ file, line: u.line, tech, strong: false, via: "url", code: u.code });
  }
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/** The most frequent technology of the hits (ties: first by name), for the line's wording. */
const mainTech = (hits: Hit[]) => {
  const n = new Map<string, number>();
  for (const h of hits) if (h.via !== "url" && h.via !== "config") n.set(h.tech, (n.get(h.tech) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
};

function lineLabel(rule: IntegrationRule, hits: Hit[]): string {
  if (rule.kind === "datastore") return mainTech(hits) ?? rule.label;
  if (rule.key === "git") return hits.some(h => h.name === "git.clone" || h.name === "git.fetch") ? "Git clone / fetch" : "Git";
  if (rule.key === "email") return hits.some(h => h.tech === "Nodemailer" || h.tech === "SMTP") ? "SMTP" : "HTTP API";
  return rule.label;
}

/**
 * Endpoint match confidence of an HTTP line, and why: how many distinct endpoints its calls reach, how many calls could
 * equally reach another server, how many name another server's port or host. Many call sites to one endpoint count as
 * one endpoint. The thresholds (5 endpoints, at most a quarter ambiguous) are an initial heuristic, not a measured
 * accuracy. Whether the host and port agree with the server is a separate question: `targetCheck`.
 */
export function httpConfidence(mine: CallMatch[], related: CallMatch[], endpoints: number): { confidence: C4Confidence; reasons: ConfidenceReason[] } {
  const matched = mine.length;
  const ambiguous = related.filter(m => m.kind === "ambiguous" || m.kind === "weak").length;
  const conflicts = related.filter(m => m.kind === "conflict").length;
  const reasons: ConfidenceReason[] = [{ code: "matched-calls", value: matched }, { code: "distinct-endpoints", value: endpoints }];
  if (ambiguous) reasons.push({ code: "ambiguous-calls", value: ambiguous });
  if (conflicts) reasons.push({ code: "conflicting-target", value: conflicts });
  let confidence: C4Confidence;
  if (conflicts && conflicts >= matched) confidence = "low";
  else if (conflicts) confidence = "medium";
  else if (endpoints >= 5 && ambiguous <= (matched + ambiguous) * 0.25) confidence = "high";
  else if (endpoints <= 1) confidence = "low";
  else confidence = "medium";
  return { confidence, reasons };
}

/**
 * Target verification of an HTTP line: do the host and port its calls name point to this server, and on what. agrees:
 * every matched call names a host and port that agree; partial: some do; unverified: hosts or ports are named but cannot
 * be tied to the server; not-read: the calls name no host (relative paths, base URLs from the environment); conflicting:
 * calls whose path fits name another server's port or host. Never a runtime check: a port from code may be overridden.
 */
export function targetCheck(mine: CallMatch[], related: CallMatch[]): TargetCheck {
  const count = (a: CallMatch["target"]["agreement"]) => mine.filter(m => m.target.agreement === a).length;
  const agrees = count("agrees"), unverified = count("unverified"), notRead = count("none");
  const conflicts = related.filter(m => m.kind === "conflict").length;
  const bases = new Map<string, number>();
  for (const m of mine) if (m.target.basis) bases.set(m.target.basis, (bases.get(m.target.basis) ?? 0) + 1);
  const status: TargetCheck["status"] = conflicts ? "conflicting" : agrees === mine.length ? "agrees" : agrees ? "partial" : unverified ? "unverified" : "not-read";
  return {
    status, agrees, unverified, notRead, conflicts,
    ...(bases.size ? { bases: [...bases].map(([basis, calls]) => ({ basis: basis as NonNullable<TargetCheck["bases"]>[number]["basis"], calls })).sort((a, b) => b.calls - a.calls || a.basis.localeCompare(b.basis)) } : {}),
  };
}

export function assembleContainerView(input: AssembleInput): AssembleResult {
  const { facts, detection, snapshot } = input;
  const elements: C4Element[] = [];
  const relationships: C4Relationship[] = [];
  const evidence: Record<string, RelationshipEvidence[]> = {};
  const limitations = [...detection.limitations];
  const snapshotLabel = snapshot.hash;
  const ev = (relId: string, items: Omit<RelationshipEvidence, "id" | "snapshot" | "analysisVersion">[]) =>
    items.map((e, i) => ({ id: `${relId}:${i + 1}`, ...e, snapshot: snapshotLabel, analysisVersion: C4_ANALYSIS_VERSION }));

  const members = new Map<string, string[]>();
  for (const [file, owner] of detection.owners) if ("container" in owner) members.set(owner.container, [...(members.get(owner.container) ?? []), file]);

  for (const c of detection.containers) {
    elements.push({
      id: c.id, name: c.name, key: c.key ?? c.kind, ...(c.qualifier ? { qualifier: c.qualifier } : {}), kind: c.kind, technology: c.technology,
      ...(c.description ? { description: c.description } : {}), outside: false, basis: "INFERENCE", confidence: c.confidence,
      evidence: c.evidence.map(e => ref(e.file, e.line, e.code)), drillable: input.componentsAvailable,
      assumptions: ["deployed-separately"],
    });
  }

  // HTTP: container -> server container, from calls matched to the server's routes.
  const servers = detection.containers.filter(c => c.kind === "api");
  const stats: AnalysisStats["http"] = { callSites: 0, unique: 0, resolvedByRules: 0, ambiguous: 0, weak: 0, conflict: 0, external: 0, unmatched: 0, unresolved: 0 };
  const unplacedCalls: NonNullable<ContainerView["unplacedCalls"]> = [];
  /** A JSON body parser the server app registers (express.json()): it applies to every route of that server. */
  const parsesJson = (f: string) => !!facts.signals.get(f)?.calls.some(x => x.name === "http:json-parser");
  const itemsOf = (relId: string, items: CallMatch[]) => ev(relId, items.map(m => ({
    kind: "http-call" as const,
    source: { ...ref(m.call.file, m.call.line, m.call.code, m.call.via !== "fetch" ? `via ${m.call.via}` : undefined), offset: m.call.offset },
    ...(m.route ? { target: { ...ref(m.route.file, m.route.line), ...(m.route.handler ? { handler: m.route.handler } : {}), route: { method: m.route.method, path: m.route.path } } } : {}),
    ...(m.call.method !== "?" ? { method: m.call.method } : {}),
    ...(m.path ? { endpoint: m.path } : { endpoint: m.call.pattern }),
    status: m.kind as EvidenceStatus,
    ...(m.candidates ? { candidates: m.candidates } : {}),
    targetFit: {
      fit: m.target.fit, ...(m.target.host ? { host: m.target.host } : {}), ...(m.target.port !== undefined ? { port: m.target.port } : {}),
      agreement: m.target.agreement, ...(m.target.basis ? { basis: m.target.basis } : {}), ...(m.target.rewritten ? { rewritten: m.target.rewritten } : {}),
    },
    detection: m.rule ? `${isJvmFile(m.call.file) ? JVM_DETECTION : STATUS_DETECTION} (rule: ${m.rule}${m.shadowed ? "; a static route registered later is shadowed" : ""})` : isJvmFile(m.call.file) ? JVM_DETECTION : STATUS_DETECTION,
  })));
  for (const h of input.http) {
    const all = h.matches;
    stats.callSites += all.length;
    for (const m of all) {
      if (m.kind === "unique") stats.unique++;
      else if (m.kind === "specific" || m.kind === "order") stats.resolvedByRules++;
      else stats[m.kind]++;
    }
    const targets = servers.filter(s => s.id !== h.client);
    if (!targets.length && all.length && h.browser) limitations.push(`${h.client}: http-calls-without-server (${all.length})`);
    const placed = new Set<CallMatch>();
    for (const server of targets) {
      const mine = all.filter(m => m.container === server.id);
      // Calls that name the application itself and fit no route read: the line is certain, its endpoints are not.
      const naming = mine.length ? [] : all.filter(m => m.kind === "unmatched" && m.candidateServers?.includes(server.id));
      if (!mine.length && !naming.length) continue;
      // Calls that name this server among others (ambiguous, weak, conflicting); with a single server, a browser's
      // calls that reach no route are this line's too (shown as unmatched / unresolved).
      const related = all.filter(m => !m.container && (m.candidateServers?.includes(server.id)
        || (targets.length === 1 && h.browser && ((m.kind === "unmatched" && m.rule !== "self-call") || (m.kind === "unresolved" && m.rule !== "no-literal-segment")))));
      const items = [...mine, ...related].sort((a, b) => a.call.file.localeCompare(b.call.file) || a.call.line - b.call.line);
      items.forEach(m => placed.add(m));
      const id = `rel-${h.client}-${server.id}`;
      const count = (k: CallMatch["kind"][]) => items.filter(m => k.includes(m.kind)).length;
      const endpoints = new Set(mine.filter(m => m.route).map(m => `${m.route!.method} ${m.route!.path}`));
      const { confidence, reasons } = naming.length ? { confidence: "medium" as const, reasons: [{ code: "named-target" as const, value: naming.length }] } : httpConfidence(mine, related, endpoints.size);
      // Only what these calls and the handlers of the routes they reach show; a server-wide JSON body parser counts for
      // the requests that send a body. Nothing else in the same files does.
      const appFiles = (members.get(server.id) ?? []).filter(f => facts.signals.get(f)?.serverApp);
      const json = mine.some(m => m.call.json || m.route?.json) || (appFiles.some(parsesJson) && mine.some(m => ["POST", "PUT", "PATCH"].includes(m.call.method)));
      const sse = mine.some(m => m.call.sse || m.route?.sse);
      const protocols = ["HTTP", ...(json ? ["JSON"] : [])];
      evidence[id] = itemsOf(id, items);
      relationships.push({
        id, source: h.client, target: server.id,
        label: `${protocols.join(" / ")}${sse ? ", SSE" : ""}`,
        type: "http-request", protocol: [...protocols, ...(sse ? ["SSE"] : [])].join(", "),
        detection: "static-http-matching", basis: "INFERENCE", confidence, confidenceReasons: reasons,
        targetCheck: targetCheck(mine.length ? mine : naming, related),
        metrics: [
          metric("callSites", items.length), metric("uniqueMatches", count(["unique"])), metric("resolvedByRules", count(["specific", "order"])),
          metric("ambiguous", count(["ambiguous"])), metric("weak", count(["weak"])), metric("conflicts", count(["conflict"])),
          metric("unmatched", count(["unmatched"])), metric("unresolved", count(["unresolved"])),
          metric("endpoints", endpoints.size),
        ],
        evidenceCount: evidence[id].length,
      });
    }
    // A gateway's routes: on the line of its calls to that server, or a line of their own.
    for (const server of targets) {
      const routes = (h.forwards ?? []).filter(f => f.server === server.id);
      if (!routes.length) continue;
      const id = `rel-${h.client}-${server.id}`;
      const items = routes.map(r => ({ kind: "config" as const, source: ref(r.file, r.line, r.code), status: "observed" as const, detection: FORWARD_DETECTION }));
      const line = relationships.find(r => r.id === id);
      evidence[id] = ev(id, [...(evidence[id] ?? []).map(({ id: _i, snapshot: _s, analysisVersion: _v, ...e }) => e), ...items]);
      if (line) { line.confidenceReasons = [...(line.confidenceReasons ?? []), { code: "gateway-route", value: routes.length }]; line.confidence = "high"; line.evidenceCount = evidence[id].length; }
      else relationships.push({ id, source: h.client, target: server.id, label: "HTTP", type: "http-request", protocol: "HTTP", detection: "gateway-route", basis: "INFERENCE", confidence: "high", confidenceReasons: [{ code: "gateway-route", value: routes.length }], metrics: [], evidenceCount: items.length });
    }
    // Calls no line carries stay visible: ambiguous between servers, conflicting, external, unmatched, unresolved.
    const rest = all.filter(m => !placed.has(m)).sort((a, b) => a.call.file.localeCompare(b.call.file) || a.call.line - b.call.line);
    if (rest.length) {
      const evidenceId = `calls-${h.client}`;
      evidence[evidenceId] = itemsOf(evidenceId, rest);
      const counts: Partial<Record<EvidenceStatus, number>> = {};
      for (const m of rest) counts[m.kind] = (counts[m.kind] ?? 0) + 1;
      unplacedCalls.push({ client: h.client, evidenceId, counts });
    }
  }

  // Data stores and external systems, from each container's runtime files.
  // Only code the container runs counts: its own files its entries reach (by imported names, not type-only imports),
  // and the shared files they reach by name. A driver called only in shared code is not the container's own use.
  const used = new Map<string, { rule: IntegrationRule; techs: string[]; evidence: SourceRef[]; strong: boolean }>();
  for (const c of detection.containers) {
    const runtime = detection.runtime.get(c.id);
    const own = (members.get(c.id) ?? []).filter(f => !isTestPath(f) && (!runtime?.size || runtime.has(f)));
    const ownSet = new Set(own);
    const files = uniq([...own, ...(detection.shared.get(c.id) ?? [])].filter(f => !isTestPath(f))).sort();
    const configuredOrms = new Map(files.flatMap(f => (facts.signals.get(f)?.calls ?? []).filter(x => x.dialect && ORM_OF[x.name]).map(x => [ORM_OF[x.name], DIALECTS[x.dialect!]] as const)));
    const dialects = files.flatMap(f => (isJvmFile(f) ? facts.signals.get(f)?.calls ?? [] : [])).flatMap(x => (x.dialect ? [DIALECTS[x.dialect] ?? "sql"] : []));
    const java = facts.java && files.some(f => facts.java!.files.has(f)) ? { stores: c.stores ?? [], sql: new Set([...(c.stores ?? []).map(x => x.key), ...dialects].filter(k => k !== "mongodb")) } : undefined;
    for (const rule of INTEGRATIONS) {
      // In a browser application a URL is often a link or a form placeholder: only an SDK it imports or calls counts there.
      const hits = hitsFor(rule, files, facts, c.kind !== "web-app", configuredOrms, java);
      if (!hits.length) continue;
      // A data store needs code that uses its driver; a URL alone does not make one.
      if (rule.kind === "datastore" && !hits.some(x => x.via === "import" || x.via === "call")) continue;
      const target = `${rule.kind === "datastore" ? "store" : "ext"}-${rule.key}`;
      const ownCalls = hits.filter(x => x.strong && ownSet.has(x.file));
      const sharedCalls = hits.filter(x => x.strong && !ownSet.has(x.file));
      const configured = hits.filter(x => x.name === "configured").length;
      const confidence: C4Confidence = ownCalls.length || configured ? "high" : "medium";
      const reasons: ConfidenceReason[] = ownCalls.length ? [{ code: "driver-call", value: ownCalls.length }]
        : configured ? [{ code: "configured", value: configured }]
        : sharedCalls.length ? [{ code: "shared-library", value: uniq(sharedCalls.map(x => x.file)).length }]
        : hits.some(x => x.via === "import") ? [{ code: "import-only", value: hits.filter(x => x.via === "import").length }]
        : [{ code: "url-only", value: hits.length }];
      if (ownCalls.length && sharedCalls.length) reasons.push({ code: "shared-library", value: uniq(sharedCalls.map(x => x.file)).length });
      const ownImports = hits.filter(x => x.via === "import" && ownSet.has(x.file)).length;
      if (!ownCalls.length && sharedCalls.length && ownImports) reasons.push({ code: "import-only", value: ownImports });
      const entry = used.get(target) ?? { rule, techs: [], evidence: [], strong: false };
      entry.techs.push(...hits.map(x => x.tech));
      entry.evidence.push(...hits.filter(x => x.via !== "import" || !hits.some(y => y.via === "call")).slice(0, 4).map(x => ref(x.file, x.line, x.code)));
      entry.strong ||= ownCalls.length > 0 || configured > 0;
      used.set(target, entry);
      const id = `rel-${c.id}-${target}`;
      // The import in the container's own code that brings in the shared module using the driver.
      const links = uniq(hits.filter(x => !ownSet.has(x.file) && x.via !== "config").map(x => runtime?.get(x.file)).filter((r): r is SourceRef => !!r).map(r => JSON.stringify(r))).map(r => JSON.parse(r) as SourceRef);
      evidence[id] = ev(id, [
        ...links.map(l => ({ kind: "import" as const, source: ref(l.file, l.line, l.code), status: "observed" as const, detection: "Imports the shared module that uses it (only the names it imports are followed)" })),
        ...hits.map(x => ({
          kind: x.via === "url" || x.via === "config" ? "config" as const : rule.kind === "datastore" ? "driver" as const : "sdk" as const,
          source: ref(x.file, x.line, x.code, ownSet.has(x.file) || x.via === "config" ? undefined : "shared code"), status: "observed" as const,
          detection: x.name === "configured" ? "Connection URL in the application's configuration (only its kind is read)" : x.via === "config" ? `${x.tech} in the build file` : x.via === "import" ? `Imports ${x.tech}` : x.via === "call" ? `Creates or calls a ${x.tech} client` : `URL of ${x.tech} written in code`,
        })),
      ]);
      relationships.push({
        id, source: c.id, target, label: lineLabel(rule, hits), type: rule.type,
        detection: rule.kind === "datastore" ? "static-driver-usage" : "static-integration-usage", basis: "INFERENCE",
        confidence, confidenceReasons: reasons,
        metrics: [metric("files", new Set(hits.map(x => x.file)).size), metric("imports", hits.filter(x => x.via === "import").length)],
        evidenceCount: evidence[id].length,
      });
    }
  }
  for (const [id, u] of [...used].sort((a, b) => a[0].localeCompare(b[0]))) {
    const compose = u.rule.composeImage ? facts.compose.filter(s => s.image && u.rule.composeImage!.test(s.image)) : [];
    elements.push({
      id, name: u.rule.name, key: id.replace(/^store-/, "store:").replace(/^ext-/, "ext:"),
      kind: u.rule.kind, technology: uniq(u.techs).sort(), outside: u.rule.kind === "external", basis: "INFERENCE",
      confidence: u.strong || compose.length ? "high" : "medium",
      evidence: [...uniq(u.evidence.map(e => JSON.stringify(e))).map(e => JSON.parse(e) as SourceRef).sort(sortRefs).slice(0, 6), ...compose.map(s => ref(s.file, s.line, `image: ${s.image}`))],
      assumptions: [u.rule.kind === "datastore" ? "store-deployment-unknown" : "integration-enabled-unknown"],
    });
  }

  if (detection.packages.length) for (const p of detection.packages) if (p.role !== "workspace-root") limitations.push(`package-not-container: ${p.manifest} (${p.role}: ${p.reason})`);
  const owners = [...detection.owners.values()];
  const result: AssembleResult = {
    view: {
      system: input.system,
      elements,
      relationships: relationships.sort((a, b) => a.id.localeCompare(b.id)),
      limitations: uniq(limitations),
      ...(unplacedCalls.length ? { unplacedCalls } : {}),
      provenance: {
        source: "analysis", analysisVersion: C4_ANALYSIS_VERSION,
        snapshot: { hash: snapshot.hash, ...(snapshot.branch ? { branch: snapshot.branch } : {}), ...(snapshot.title ? { title: snapshot.title } : {}) },
        ...(input.repository ? { repository: input.repository } : {}),
        generatedAt: input.generatedAt,
        notes: ["static-analysis", "not-runtime", "no-env-read"],
      },
    },
    evidence,
    stats: {
      filesRead: facts.files.length, sourceFiles: facts.signals.size, containers: detection.containers.length,
      dataStores: elements.filter(e => e.kind === "datastore").length, externalSystems: elements.filter(e => e.kind === "external").length,
      relationships: relationships.length, http: stats,
      unassignedFiles: owners.filter(o => "none" in o && o.none === "unassigned").length,
      toolingFiles: owners.filter(o => "none" in o && o.none === "tooling").length,
      testFiles: owners.filter(o => "none" in o && o.none === "test").length,
    },
  };
  return result;
}
