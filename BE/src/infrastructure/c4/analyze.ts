// One C4 container analysis of facts read at a commit: containers, HTTP calls of every container matched to the routes
// of the servers, then the view.
import path from "node:path";
import { assembleContainerView, type AssembleInput, type AssembleResult, type HttpReading } from "../../domain/c4/assemble.js";
import { detectContainers } from "../../domain/c4/containers.js";
import { configsOf } from "../../domain/c4/javaContainers.js";
import { isLoopback, matchCalls, type ServerSpec } from "../../domain/c4/endpoints.js";
import type { ContainerDetection, RepositoryFacts, StoredFile, StoredRoute } from "../../domain/c4/types.js";
import { javaCallReader } from "./javaCalls.js";
import { javaRoutes } from "./javaRoutes.js";
import { clientCalls, devProxies, serverRoutes, type SourceIndex } from "./sourceSignals.js";

export interface AnalysisRun extends AssembleResult {
  detection: ContainerDetection; routes: Record<string, number>; durationMs: number;
  /** Lines and resolved imports of every file a container owns or runs (kept for the component view). */
  files: StoredFile[];
  /** The routes each server container declares (kept for the components' HTTP interfaces). */
  serverRoutes: [string, StoredRoute[]][];
}

const norm = (dir: string) => path.posix.normalize(dir.replace(/^\.\//, "")).replace(/^\.$/, "").replace(/\/$/, "");

export function analyzeFacts(facts: RepositoryFacts, index: SourceIndex, meta: Omit<AssembleInput, "facts" | "detection" | "http">): AnalysisRun {
  const started = Date.now();
  const detection = detectContainers(facts);
  const membersOf = (id: string) => [...detection.owners].filter(([, o]) => "container" in o && o.container === id).map(([f]) => f).sort();

  // The host names a server is known by: the compose services built from its folder.
  const buildDir = (file: string, build: string) => norm(path.posix.join(path.posix.dirname(file), build));
  const servicesOf = (c: ContainerDetection["containers"][number]) => facts.compose
    .filter(s => s.build !== undefined && buildDir(s.file, s.build) === (c.scope ?? c.root))
    .map(s => ({ name: s.name.toLowerCase(), containerPorts: [...new Set([...(s.ports ?? []).map(p => p.target), ...(s.expose ?? [])])].sort((a, b) => a - b), publishedPorts: [...new Set((s.ports ?? []).flatMap(p => (p.published ? [p.published] : [])))].sort((a, b) => a - b) }));
  const servers = detection.containers.filter(c => c.kind === "api").map(c => {
    const files = membersOf(c.id);
    const apps = files.filter(f => facts.signals.get(f)?.serverApp);
    const java = files.some(f => facts.java?.files.has(f));
    const { routes, unmounted } = java ? javaRoutes(facts, index.javaTexts, files) : serverRoutes(index, files, apps);
    if (unmounted) detection.limitations.push(`${c.id}: routes-without-known-prefix (${unmounted} route declarations under no mount the analysis could follow)`);
    const ports = [...new Map(files.map(f => facts.signals.get(f)).filter(s => s?.listenPort).map(s => [s!.listenPort!, { port: s!.listenPort!, ...(s!.listenPortFromDefault ? { fromDefault: true } : {}) }])).values()].sort((a, b) => a.port - b.port);
    const configs = java ? configsOf(facts.java!, f => c.root === "" || f.startsWith(`${c.root}/`)) : [];
    for (const x of configs) if (x.port) ports.push({ port: x.port.value, ...(x.port.fromDefault ? { fromDefault: true } : {}) });
    // The name a Spring application gives itself is the one other services call it by.
    const named = configs.flatMap(x => (x.name ? [x.name.toLowerCase()] : []));
    const services: NonNullable<ServerSpec["services"]> = servicesOf(c).map(s => (named.includes(s.name) ? { ...s, application: true } : s));
    for (const name of new Set(named)) if (!services.some(s => s.name === name)) services.push({ name, containerPorts: [], publishedPorts: [], application: true });
    return { container: c.id, routes, files, ...(ports.length ? { ports } : {}), ...(services.length ? { services } : {}) } satisfies ServerSpec & { files: string[] };
  });
  if (servers.some(s => s.ports)) detection.limitations.push("ports-from-code-defaults (a port is the value written in the listen call or its default; an environment variable may change it)");

  // Every container's calls: a web application's from the browser, a server's or a worker's to other servers. The shared
  // code a container runs (reached by the names it imports) makes calls on its behalf.
  const jvm = facts.java ? javaCallReader(facts, facts.java, index.javaTexts) : undefined;
  const http: HttpReading[] = detection.containers.map(c => {
    const files = [...new Set([...membersOf(c.id), ...(detection.shared.get(c.id) ?? [])])].sort();
    const browser = c.kind === "web-app";
    const { calls, basePath } = clientCalls(index, files);
    const proxies = browser ? devProxies(index, facts.files.filter(f => path.posix.dirname(f) === (c.root || ".") || path.posix.dirname(f) === (c.scope ?? c.root))) : [];
    for (const x of proxies) if (x.rewrite === "unknown") detection.limitations.push(`${c.id}: proxy-rewrite-not-read (${x.prefix}: the development proxy rewrites paths in a way the analysis does not read; its calls are left unresolved)`);
    const java = jvm && files.some(f => facts.java!.files.has(f)) ? jvm : undefined;
    const matches = matchCalls(calls, servers, basePath, { self: c.id, browser, proxies });
    if (java) matches.push(...matchCalls(java.callsOf(files), servers, null, { self: c.id, browser: false }));
    // A gateway forwards requests by its configuration, without a call in its code.
    const targets = java ? [
      ...(c.kind === "api" ? configsOf(facts.java!, f => c.root === "" || f.startsWith(`${c.root}/`)) : []).flatMap(x => (x.gateway ?? []).map(g => ({ ...g, file: x.file, code: `${g.paths.join(", ")} -> ${g.host}`.replace(/^ -> /, "-> ") }))),
      ...java.gatewayOf(files),
    ] : [];
    const forwards = targets.map(t => {
      const loopback = isLoopback(t.host);
      const to = servers.filter(s => s.container !== c.id && (loopback ? t.port !== undefined && (s.ports?.some(p => p.port === t.port) || s.services?.some(x => x.publishedPorts.includes(t.port!))) : s.services?.some(x => x.name === t.host)));
      return { file: t.file, line: t.line, code: t.code, server: to.length === 1 ? to[0].container : undefined };
    });
    const unknown = forwards.filter(f => !f.server).length;
    if (unknown) detection.limitations.push(`${c.id}: gateway-target-unknown (${unknown} gateway routes to a host no container of the repository is known by)`);
    return { client: c.id, browser, matches, ...(forwards.length ? { forwards: forwards.filter((f): f is typeof f & { server: string } => !!f.server) } : {}) };
  });

  // Calls in shared code no container's imports reach (code run in a web worker, over IPC...) are not attributed: say so.
  const reached = new Set(detection.containers.flatMap(c => [...(detection.runtime.get(c.id)?.keys() ?? [])]));
  const orphan = [...detection.owners].filter(([f, o]) => "none" in o && o.none === "library" && !reached.has(f)).map(([f]) => f);
  if (orphan.length && servers.length) {
    const { calls } = clientCalls(index, orphan);
    if (calls.length) detection.limitations.push(`http-calls-in-unreached-code (${calls.length} calls in ${new Set(calls.map(x => x.file)).size} files no container's imports reach, such as code run in a web worker or over IPC: not attributed to any line)`);
  }

  const result = assembleContainerView({ ...meta, facts, detection, http });
  // What the component view (C3) needs later without the clone: the lines and resolved imports of every file a
  // container owns or runs (re-exports and dynamic imports included; type-only ones marked).
  const kept = new Set<string>();
  for (const [file, owner] of detection.owners) if ("container" in owner) kept.add(file);
  for (const files of detection.shared.values()) for (const f of files) kept.add(f);
  const files: StoredFile[] = [...kept].sort().map(path => {
    const s = facts.signals.get(path);
    const lines = index.mods.get(path)?.lines.length ?? facts.java?.files.get(path)?.lines;
    const imports = (s?.imports ?? []).filter(i => i.resolved && i.resolved !== path).map(i => ({ to: i.resolved!, line: i.line, typeOnly: i.typeOnly }));
    return { path, ...(lines ? { lines } : {}), imports };
  });
  const declared: [string, StoredRoute[]][] = servers.map(s => [s.container, s.routes.map(r => ({ ...(r.offset !== undefined ? { offset: r.offset } : {}), ...(r.repeated ? { repeated: true } : {}), method: r.method, path: r.path, file: r.file, line: r.line, ...(r.handler ? { handler: r.handler } : {}) }))]);
  return { ...result, detection, files, serverRoutes: declared, routes: Object.fromEntries(servers.map(s => [s.container, s.routes.length])), durationMs: Date.now() - started };
}
