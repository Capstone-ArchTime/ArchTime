// One C4 container analysis of facts read at a commit: containers, HTTP calls of every container matched to the routes
// of the servers, then the view.
import path from "node:path";
import { assembleContainerView, type AssembleInput, type AssembleResult, type HttpReading } from "../../domain/c4/assemble.js";
import { detectContainers } from "../../domain/c4/containers.js";
import { matchCalls, type ServerSpec } from "../../domain/c4/endpoints.js";
import type { ContainerDetection, RepositoryFacts } from "../../domain/c4/types.js";
import { clientCalls, devProxies, serverRoutes, type SourceIndex } from "./sourceSignals.js";

export interface AnalysisRun extends AssembleResult { detection: ContainerDetection; routes: Record<string, number>; durationMs: number }

const norm = (dir: string) => path.posix.normalize(dir.replace(/^\.\//, "")).replace(/^\.$/, "").replace(/\/$/, "");

export function analyzeFacts(facts: RepositoryFacts, index: SourceIndex, meta: Omit<AssembleInput, "facts" | "detection" | "http">): AnalysisRun {
  const started = Date.now();
  const detection = detectContainers(facts);
  const membersOf = (id: string) => [...detection.owners].filter(([, o]) => "container" in o && o.container === id).map(([f]) => f).sort();

  // The host names a server is known by: the compose services built from its folder.
  const buildDir = (file: string, build: string) => norm(path.posix.join(path.posix.dirname(file), build));
  const hostsOf = (c: ContainerDetection["containers"][number]) => facts.compose
    .filter(s => s.build !== undefined && buildDir(s.file, s.build) === (c.scope ?? c.root))
    .map(s => s.name.toLowerCase());
  const servers = detection.containers.filter(c => c.kind === "api").map(c => {
    const files = membersOf(c.id);
    const apps = files.filter(f => facts.signals.get(f)?.serverApp);
    const { routes, unmounted } = serverRoutes(index, files, apps);
    if (unmounted) detection.limitations.push(`${c.id}: routes-without-known-prefix (${unmounted} route declarations under no mount the analysis could follow)`);
    const ports = [...new Set(files.map(f => facts.signals.get(f)?.listenPort).filter((x): x is number => !!x))].sort((a, b) => a - b);
    const hosts = hostsOf(c);
    return { container: c.id, routes, files, ...(ports.length ? { ports } : {}), ...(hosts.length ? { hosts } : {}) } satisfies ServerSpec & { files: string[] };
  });
  if (servers.some(s => s.ports)) detection.limitations.push("ports-from-code-defaults (a port is the value written in the listen call or its default; an environment variable may change it)");

  // Every container's calls: a web application's from the browser, a server's or a worker's to other servers. The shared
  // code a container runs (reached by the names it imports) makes calls on its behalf.
  const http: HttpReading[] = detection.containers.map(c => {
    const files = [...new Set([...membersOf(c.id), ...(detection.shared.get(c.id) ?? [])])].sort();
    const browser = c.kind === "web-app";
    const { calls, basePath } = clientCalls(index, files);
    const proxies = browser ? devProxies(index, facts.files.filter(f => path.posix.dirname(f) === (c.root || ".") || path.posix.dirname(f) === (c.scope ?? c.root))) : [];
    return { client: c.id, browser, matches: matchCalls(calls, servers, basePath, { self: c.id, browser, proxies }) };
  });

  // Calls in shared code no container's imports reach (code run in a web worker, over IPC...) are not attributed: say so.
  const reached = new Set(detection.containers.flatMap(c => [...(detection.runtime.get(c.id)?.keys() ?? [])]));
  const orphan = [...detection.owners].filter(([f, o]) => "none" in o && o.none === "library" && !reached.has(f)).map(([f]) => f);
  if (orphan.length && servers.length) {
    const { calls } = clientCalls(index, orphan);
    if (calls.length) detection.limitations.push(`http-calls-in-unreached-code (${calls.length} calls in ${new Set(calls.map(x => x.file)).size} files no container's imports reach, such as code run in a web worker or over IPC: not attributed to any line)`);
  }

  const result = assembleContainerView({ ...meta, facts, detection, http });
  return { ...result, detection, routes: Object.fromEntries(servers.map(s => [s.container, s.routes.length])), durationMs: Date.now() - started };
}
