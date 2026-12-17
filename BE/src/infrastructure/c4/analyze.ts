// One C4 container analysis of facts read at a commit: containers, HTTP calls matched to routes, then the view.
import { assembleContainerView, type AssembleInput, type AssembleResult, type HttpReading } from "../../domain/c4/assemble.js";
import { detectContainers } from "../../domain/c4/containers.js";
import { matchCalls } from "../../domain/c4/endpoints.js";
import type { ContainerDetection, RepositoryFacts, SourceRef } from "../../domain/c4/types.js";
import { clientCalls, serverRoutes, type SourceIndex } from "./sourceSignals.js";

export interface AnalysisRun extends AssembleResult { detection: ContainerDetection; routes: Record<string, number>; durationMs: number }

export function analyzeFacts(facts: RepositoryFacts, index: SourceIndex, meta: Omit<AssembleInput, "facts" | "detection" | "http">): AnalysisRun {
  const started = Date.now();
  const detection = detectContainers(facts);
  const membersOf = (id: string) => [...detection.owners].filter(([, o]) => "container" in o && o.container === id).map(([f]) => f).sort();

  const servers = detection.containers.filter(c => c.kind === "api").map(c => {
    const files = membersOf(c.id);
    const apps = files.filter(f => facts.signals.get(f)?.serverApp);
    const { routes, unmounted } = serverRoutes(index, files, apps);
    if (unmounted) detection.limitations.push(`${c.id}: routes-without-known-prefix (${unmounted} route declarations under no mount the analysis could follow)`);
    return { container: c.id, routes, files };
  });
  const refs = (files: string[], pick: (f: string) => SourceRef | undefined) => files.map(pick).filter((r): r is SourceRef => !!r);
  const serverFiles = servers.flatMap(s => s.files);
  const http: HttpReading[] = detection.containers.filter(c => c.kind === "web-app").map(c => {
    const files = membersOf(c.id);
    const { calls, basePath } = clientCalls(index, files);
    const sse = refs([...files, ...serverFiles], f => facts.signals.get(f)?.sse);
    const json = [...files, ...serverFiles].flatMap(f => (facts.signals.get(f)?.calls ?? []).filter(x => x.name === "http:json").map(x => ({ file: f, line: x.line })));
    return { client: c.id, matches: matchCalls(calls, servers.map(s => ({ container: s.container, routes: s.routes })), basePath), sse, json };
  });

  const result = assembleContainerView({ ...meta, facts, detection, http });
  return { ...result, detection, routes: Object.fromEntries(servers.map(s => [s.container, s.routes.length])), durationMs: Date.now() - started };
}
