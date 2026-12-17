// C4 container analysis (C2) of one snapshot: the DTOs the Architecture Workspace draws (FE/src/features/c4/types.ts has
// the same shapes) and the facts the analysis reads from a repository. Everything here is derived from source files,
// manifests and compose files read at the snapshot's commit; nothing is a runtime observation, and nothing changes a
// snapshot, a mapping or a research result (ARCHTIME_METHOD=v1 never reads this).

/** What a statement rests on (see FE types): FACT seen in the source, INFERENCE concluded from facts. */
export type C4Label = "FACT" | "INFERENCE" | "USER_CONFIRMED" | "UNKNOWN" | "AMBIGUOUS" | "DEMO";
/** How strong the evidence behind a conclusion is. Words, not percentages: there is no calibration yet. */
export type C4Confidence = "high" | "medium" | "low";
export type C4ElementKind = "person" | "web-app" | "api" | "worker" | "datastore" | "external";

/** A place in the source: a file, a line and the code there (never a configuration value or a secret). */
export interface SourceRef { file: string; line?: number; code?: string; note?: string }

export interface C4Element {
  id: string;
  name: string;
  /** A generic name the page translates ("web-app", "api", "store:mongodb", "ext:git"); `name` is its English form. */
  key?: string;
  /** Tells two elements of one key apart (the package name of a second web application). */
  qualifier?: string;
  kind: C4ElementKind;
  technology: string[];
  description?: string;
  outside: boolean;
  basis: C4Label;
  confidence?: C4Confidence;
  assumptions?: string[];
  evidence: SourceRef[];
  drillable?: boolean;
}

export type C4MetricKey =
  | "callSites" | "uniqueMatches" | "resolvedByRules" | "ambiguous" | "unmatched" | "unresolved" | "endpoints"
  | "imports" | "runtimeImports" | "files" | "routes";
export interface C4Metric { key: C4MetricKey; value: number }

export interface C4Relationship {
  id: string;
  source: string;
  target: string;
  label: string;
  type: string;
  protocol?: string;
  detection: string;
  basis: C4Label;
  confidence?: C4Confidence;
  metrics: C4Metric[];
  note?: string;
  evidenceCount: number;
}

/** unique: one route fits; specific / order: several fit and a rule picked one; ambiguous: several still fit; unmatched:
 * the path was read but no route fits; unresolved: the path could not be read; observed: an import, a call or a driver. */
export type EvidenceStatus = "unique" | "specific" | "order" | "ambiguous" | "unmatched" | "unresolved" | "observed";

export interface RelationshipEvidence {
  id: string;
  kind: "http-call" | "import" | "sdk" | "driver" | "wiring" | "config";
  source: SourceRef;
  target?: SourceRef & { handler?: string };
  method?: string;
  endpoint?: string;
  status: EvidenceStatus;
  candidates?: string[];
  detection: string;
  snapshot: string;
  analysisVersion: string;
}

export interface C4Provenance {
  source: "demo" | "analysis";
  analysisVersion: string;
  snapshot: { hash: string; branch?: string; title?: string };
  repository?: { url: string; commit: string };
  generatedAt: string;
  notes: string[];
}

export interface ContainerView {
  system: { name: string; description?: string };
  elements: C4Element[];
  relationships: C4Relationship[];
  limitations: string[];
  provenance: C4Provenance;
}

// ---------- facts read from the repository (input of the pure detection) ----------

/** A package.json, as far as the analysis reads it: names of dependencies, script commands, entry fields. */
export interface ManifestFact {
  /** Path of the manifest ("BE/package.json"). */
  path: string;
  /** Its folder ("BE", "" for the root). */
  dir: string;
  name?: string;
  description?: string;
  dependencies: string[];
  devDependencies: string[];
  scripts: Record<string, string>;
  main?: string;
  /** Declares an export map, typings or a bin: something meant to be used by other packages. */
  publishes: boolean;
  workspaces: string[];
  /** Line of each dependency name in the manifest, for evidence. */
  lines: Record<string, number>;
}

export interface ComposeServiceFact { file: string; name: string; image?: string; build?: string; line: number }

/** What one source file shows about runtime structure, read from its syntax tree. */
export interface FileSignals {
  file: string;
  /** Module specifiers it imports or requires (packages and relative paths), with the line. */
  imports: { spec: string; line: number; typeOnly: boolean; dynamic: boolean; resolved?: string }[];
  /** Starts a browser application: createRoot(...).render, ReactDOM.render, createApp(...).mount, bootstrapApplication... */
  clientRoot?: SourceRef;
  /** Creates an HTTP server application: express(), new Koa(), fastify(), NestFactory.create... */
  serverApp?: SourceRef;
  /** Listens on a port: app.listen(...), server.listen(...). */
  listen?: SourceRef;
  /** Calls of known SDK, driver and service functions (see integrations.ts), with the line. */
  calls: { name: string; line: number; code?: string }[];
  /** URL literals and templates written in code: full URLs (https://host/path) and REST paths of known services. */
  urls: { url: string; line: number; code?: string }[];
  /** Mentions the SSE content type (text/event-stream) or creates an EventSource. */
  sse?: SourceRef;
}

export interface RepositoryFacts {
  /** Every path of the commit's tree the analysis considered (after excluded folders and secret-looking files). */
  files: string[];
  manifests: ManifestFact[];
  compose: ComposeServiceFact[];
  /** Folders that hold a Dockerfile. */
  dockerfiles: string[];
  /** HTML pages that load a module script (index.html of a Vite app). */
  htmlEntries: { file: string; script: string; line: number }[];
  /** Signals per source file that was read. */
  signals: Map<string, FileSignals>;
  /** Text facts of a Prisma schema: the datasource provider. */
  prismaProviders: { file: string; provider: string; line: number }[];
  /** Why the reading is incomplete (limits reached, files too large...). */
  limitations: string[];
}

// ---------- results of the detection ----------

export type PackageRole = "web" | "api" | "worker" | "library" | "tooling" | "workspace-root" | "unknown";

export interface DetectedContainer {
  id: string;
  kind: "web-app" | "api" | "worker";
  name: string;
  /** The package folder ("" for the repository root). */
  root: string;
  manifest: string;
  technology: string[];
  description?: string;
  /** Files where the runtime starts (client root, server entry). */
  entries: string[];
  evidence: SourceRef[];
  confidence: C4Confidence;
  /** Tells two containers of one kind apart. */
  qualifier?: string;
  /** The folder its files are taken from: the package, or the application's own folder when a package holds several. */
  scope?: string;
}

/** Where each source file belongs: a container, or why it belongs to none. */
export type FileOwner = { container: string } | { none: "test" | "tooling" | "library" | "unassigned" };

export interface ContainerDetection {
  containers: DetectedContainer[];
  /** Packages that are not containers, and why (shown as limitations / in the Inspector). */
  packages: { dir: string; manifest: string; role: PackageRole; reason: string }[];
  owners: Map<string, FileOwner>;
  /** Shared files (owned by no container) each container's entries reach: its integrations count there too. */
  shared: Map<string, string[]>;
  limitations: string[];
}

/**
 * What the C4 API answers. 'ready' and 'degraded' carry a view ('degraded': parts could not be read, limitations say
 * which); 'analyzing' means the analysis of this snapshot is running (ask again shortly); 'unavailable' and 'empty'
 * carry the reason shown instead of a drawing.
 */
export type C4Result<T> =
  | { status: "ready" | "degraded"; data: T }
  | { status: "analyzing"; reason?: string }
  | { status: "unavailable" | "empty"; reason: string }
  | { status: "error"; message: string };

/** About the stored analysis a view comes from (shown in the Inspector and the export). */
export interface AnalysisMeta {
  snapshotId: string;
  fullHash: string;
  computedAt: string;
  durationMs: number;
  stats: Record<string, unknown>;
}
