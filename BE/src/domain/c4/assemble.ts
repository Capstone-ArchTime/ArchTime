// Puts a C2 view together from what was read at one commit: the containers, the HTTP calls matched to routes, and the
// data stores and external systems each container's runtime files use. Every element and every line carries its
// evidence; ids and order are deterministic, so the same commit and analysis version always give the same view.
import { isTestPath } from "./containers.js";
import type { CallMatch } from "./endpoints.js";
import { INTEGRATIONS, SERVICE_PATHS, hostPath, moduleOf, type IntegrationRule } from "./integrations.js";
import type {
  C4Element, C4Metric, C4Relationship, ContainerDetection, ContainerView, RelationshipEvidence, RepositoryFacts, SourceRef,
} from "./types.js";

/** Bumped whenever the detection rules or the stored shape change: cached analyses of another version are recomputed. */
export const C4_ANALYSIS_VERSION = "c4-static-v1";

export interface HttpReading {
  /** The client container. */
  client: string;
  matches: CallMatch[];
  /** Where a container shows server-sent events (text/event-stream, EventSource). */
  sse: SourceRef[];
  /** Where JSON bodies are sent or parsed (application/json, express.json()). */
  json: SourceRef[];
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
  http: { callSites: number; unique: number; resolvedByRules: number; ambiguous: number; unmatched: number; unresolved: number };
  unassignedFiles: number;
  toolingFiles: number;
  testFiles: number;
}

export interface AssembleResult { view: ContainerView; evidence: Record<string, RelationshipEvidence[]>; stats: AnalysisStats }

const STATUS_DETECTION = "Static analysis (TypeScript compiler API): client call matched to a declared server route";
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

interface Hit { file: string; line: number; tech: string; strong: boolean; via: "import" | "call" | "url"; code?: string; name?: string }

/** What `rule` finds in the runtime files of one container. */
function hitsFor(rule: IntegrationRule, files: string[], facts: RepositoryFacts, urlsCount: boolean): Hit[] {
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
    for (const i of s.imports) {
      const mod = moduleOf(i.spec);
      if (mod && !i.typeOnly && rule.packages?.[mod]) out.push({ file, line: i.line, tech: rule.packages[mod], strong: false, via: "import", code: `import "${i.spec}"` });
    }
    for (const c of s.calls) if (rule.calls?.[c.name]) out.push({ file, line: c.line, tech: rule.calls[c.name], strong: true, via: "call", code: c.code, name: c.name });
    if (urlsCount) for (const u of s.urls) { const tech = primaryUrl(u.url); if (tech && !out.some(h => h.via === "url" && h.file === file && h.line === u.line)) out.push({ file, line: u.line, tech, strong: false, via: "url", code: u.code }); }
  }
  if (!out.length) return out;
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
  for (const h of hits) if (h.via !== "url") n.set(h.tech, (n.get(h.tech) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0];
};

function lineLabel(rule: IntegrationRule, hits: Hit[]): string {
  if (rule.kind === "datastore") return mainTech(hits) ?? rule.label;
  if (rule.key === "git") return hits.some(h => h.name === "git.clone" || h.name === "git.fetch") ? "Git clone / fetch" : "Git";
  if (rule.key === "email") return hits.some(h => h.tech === "Nodemailer" || h.tech === "SMTP") ? "SMTP" : "HTTP API";
  return rule.label;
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
      id: c.id, name: c.name, key: c.kind, ...(c.qualifier ? { qualifier: c.qualifier } : {}), kind: c.kind, technology: c.technology,
      ...(c.description ? { description: c.description } : {}), outside: false, basis: "INFERENCE", confidence: c.confidence,
      evidence: c.evidence.map(e => ref(e.file, e.line, e.code)), drillable: input.componentsAvailable,
      assumptions: ["deployed-separately"],
    });
  }

  // HTTP: client container -> server container, from calls matched to the server's routes.
  const servers = detection.containers.filter(c => c.kind === "api");
  const stats: AnalysisStats["http"] = { callSites: 0, unique: 0, resolvedByRules: 0, ambiguous: 0, unmatched: 0, unresolved: 0 };
  for (const h of input.http) {
    const all = h.matches;
    stats.callSites += all.length;
    for (const m of all) {
      if (m.kind === "unique") stats.unique++;
      else if (m.kind === "specific" || m.kind === "order") stats.resolvedByRules++;
      else if (m.kind === "ambiguous") stats.ambiguous++;
      else if (m.kind === "unmatched") stats.unmatched++;
      else stats.unresolved++;
    }
    const unplaced = all.filter(m => !m.container);
    if (!servers.length && all.length) limitations.push(`${h.client}: http-calls-without-server (${all.length})`);
    for (const server of servers) {
      const mine = all.filter(m => m.container === server.id);
      if (!mine.length) continue;
      // With a single server, the calls that reach no route are this line's too (shown as unmatched / unresolved).
      const rest = servers.length === 1 ? unplaced : unplaced.filter(m => m.kind === "ambiguous" && m.candidates?.some(c => c.endsWith(`(${server.id})`)));
      const items = [...mine, ...rest].sort((a, b) => a.call.file.localeCompare(b.call.file) || a.call.line - b.call.line);
      const id = `rel-${h.client}-${server.id}`;
      const count = (k: CallMatch["kind"][]) => items.filter(m => k.includes(m.kind)).length;
      const endpoints = new Set(mine.filter(m => m.route).map(m => `${m.route!.method} ${m.route!.path}`));
      const protocols = ["HTTP", ...(h.json.length ? ["JSON"] : [])];
      evidence[id] = ev(id, items.map(m => ({
        kind: "http-call" as const,
        source: ref(m.call.file, m.call.line, m.call.code, m.call.via !== "fetch" ? `via ${m.call.via}` : undefined),
        ...(m.route ? { target: { ...ref(m.route.file, m.route.line), ...(m.route.handler ? { handler: m.route.handler } : {}) } } : {}),
        ...(m.call.method !== "?" ? { method: m.call.method } : {}),
        ...(m.path ? { endpoint: m.path } : { endpoint: m.call.pattern }),
        status: m.kind === "unique" || m.kind === "specific" || m.kind === "order" || m.kind === "ambiguous" || m.kind === "unmatched" ? m.kind : "unresolved",
        ...(m.candidates ? { candidates: m.candidates } : {}),
        detection: m.rule ? `${STATUS_DETECTION} (rule: ${m.rule}${m.shadowed ? "; a static route registered later is shadowed" : ""})` : STATUS_DETECTION,
      })));
      relationships.push({
        id, source: h.client, target: server.id,
        label: `${protocols.join(" / ")}${h.sse.length ? ", SSE" : ""}`,
        type: "http-request", protocol: [...protocols, ...(h.sse.length ? ["SSE"] : [])].join(", "),
        detection: "static-http-matching", basis: "INFERENCE", confidence: count(["unique", "specific", "order"]) >= 3 ? "high" : "medium",
        metrics: [
          metric("callSites", items.length), metric("uniqueMatches", count(["unique"])), metric("resolvedByRules", count(["specific", "order"])),
          metric("ambiguous", count(["ambiguous"])), metric("unmatched", count(["unmatched"])), metric("unresolved", count(["unresolved"])),
          metric("endpoints", endpoints.size),
        ],
        evidenceCount: evidence[id].length,
      });
    }
  }

  // Data stores and external systems, from each container's runtime files.
  const used = new Map<string, { rule: IntegrationRule; techs: string[]; evidence: SourceRef[]; strong: boolean }>();
  for (const c of detection.containers) {
    const files = [...(members.get(c.id) ?? []), ...(detection.shared.get(c.id) ?? [])].filter(f => !isTestPath(f)).sort();
    for (const rule of INTEGRATIONS) {
      // In a browser application a URL is often a link or a form placeholder: only an SDK it imports or calls counts there.
      const hits = hitsFor(rule, files, facts, c.kind !== "web-app");
      if (!hits.length) continue;
      // A data store needs code that uses its driver; a URL alone does not make one.
      if (rule.kind === "datastore" && !hits.some(x => x.via !== "url")) continue;
      const target = `${rule.kind === "datastore" ? "store" : "ext"}-${rule.key}`;
      const entry = used.get(target) ?? { rule, techs: [], evidence: [], strong: false };
      entry.techs.push(...hits.map(x => x.tech));
      entry.evidence.push(...hits.filter(x => x.via !== "import" || !hits.some(y => y.via === "call")).slice(0, 4).map(x => ref(x.file, x.line, x.code)));
      entry.strong ||= hits.some(x => x.strong);
      used.set(target, entry);
      const id = `rel-${c.id}-${target}`;
      const strong = hits.some(x => x.strong);
      evidence[id] = ev(id, hits.map(x => ({
        kind: x.via === "url" ? "config" as const : rule.kind === "datastore" ? "driver" as const : "sdk" as const,
        source: ref(x.file, x.line, x.code), status: "observed" as const,
        detection: x.via === "import" ? `Imports ${x.tech}` : x.via === "call" ? `Creates or calls a ${x.tech} client` : `URL of ${x.tech} written in code`,
      })));
      relationships.push({
        id, source: c.id, target, label: lineLabel(rule, hits), type: rule.type,
        detection: rule.kind === "datastore" ? "static-driver-usage" : "static-integration-usage", basis: "INFERENCE",
        confidence: strong ? "high" : "medium",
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
