// C4 container analysis (C2) of one snapshot: the DTOs the Architecture Workspace draws (FE/src/features/c4/types.ts has
// the same shapes) and the facts the analysis reads from a repository. Everything here is derived from source files,
// manifests and compose files read at the snapshot's commit; nothing is a runtime observation, and nothing changes a
// snapshot, a mapping or a research result (ARCHTIME_METHOD=v1 never reads this).

/** What a statement rests on (see FE types): FACT seen in the source, INFERENCE concluded from facts. */
export type C4Label = "FACT" | "INFERENCE" | "USER_CONFIRMED" | "UNKNOWN" | "AMBIGUOUS" | "DEMO";
/** How strong the evidence behind a conclusion is. Words, not percentages: there is no calibration yet. */
export type C4Confidence = "high" | "medium" | "low";
/** `app`: a program a person starts (desktop, command line, mobile), which serves no HTTP. */
export type C4ElementKind = "person" | "web-app" | "api" | "worker" | "app" | "datastore" | "external";

/** A place in the source: a file, a line and the code there (never a configuration value or a secret). */
export interface SourceRef { offset?: number; file: string; line?: number; code?: string; note?: string }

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
  | "weak" | "conflicts" | "external"
  | "imports" | "runtimeImports" | "files" | "routes"
  | "filePairs" | "typeOnlyPairs";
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
  /** Why the confidence is what it is: codes the page words ("distinct-endpoints", "conflicting-target"...), with a count. */
  confidenceReasons?: ConfidenceReason[];
  /** HTTP lines: whether the host and port the calls name point to the target server, apart from the endpoint match. */
  targetCheck?: TargetCheck;
  note?: string;
  evidenceCount: number;
}

export interface ConfidenceReason { code: ConfidenceReasonCode; value?: number }
/** What a call's host and port agreement rests on (see endpoints.ts AgreementBasis). */
export type TargetBasis = "listen-literal" | "listen-default" | "compose-container-port" | "compose-published-port" | "compose-service-name" | "application-name";
export interface TargetCheck {
  status: "agrees" | "partial" | "unverified" | "not-read" | "conflicting";
  /** Matched calls whose host and port agree / are named but not tied to the server / name no host; conflicting calls. */
  agrees: number; unverified: number; notRead: number; conflicts: number;
  bases?: { basis: TargetBasis; calls: number }[];
}
export type ConfidenceReasonCode =
  // HTTP lines
  | "matched-calls" | "distinct-endpoints" | "ambiguous-calls" | "conflicting-target"
  // data stores and external systems
  | "named-target" | "driver-call" | "shared-library" | "import-only" | "url-only" | "configured" | "gateway-route";

/** unique: one route fits; specific / order: several fit and a rule picked one; ambiguous: several still fit; weak: a
 * route fits only where a placeholder of the call lands on a literal of the route; conflict: a route fits but the host
 * or port the call names is another server's; external: the call names a host no container of the repository is known
 * by; unmatched: the path was read but no route fits; unresolved: the path could not be read; observed: an import, a
 * call or a driver. */
export type EvidenceStatus = "unique" | "specific" | "order" | "ambiguous" | "weak" | "conflict" | "external" | "unmatched" | "unresolved" | "observed";

export interface RelationshipEvidence {
  id: string;
  kind: "http-call" | "import" | "sdk" | "driver" | "wiring" | "config";
  source: SourceRef;
  /** Where the matched route is declared; `route` is its method and full path, prefixes included (one declaration line
   * can make several routes: a router mounted under two prefixes, or one line declaring two methods). */
  target?: SourceRef & { handler?: string; route?: { method: string; path: string } };
  method?: string;
  endpoint?: string;
  status: EvidenceStatus;
  candidates?: string[];
  /** The host and port the call names, and whether they agree with the server (HTTP calls). */
  targetFit?: {
    fit: "explicit" | "proxy" | "default-url" | "configured" | "relative"; host?: string; port?: number;
    agreement: "agrees" | "unverified" | "none" | "differs";
    /** What the agreement rests on; the path after a development proxy's rewrite. */
    basis?: TargetBasis; rewritten?: string;
  };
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
  /** HTTP calls of a container that no line carries (ambiguous between servers, conflicting, external, unmatched): the
   * evidence id lists them with their candidates and the reason. */
  unplacedCalls?: { client: string; evidenceId: string; counts: Partial<Record<EvidenceStatus, number>> }[];
}

// ---------- C3: components of one container, projected from the file-to-component mapping ----------

/** A component of one container: the files of a mapping component that belong to it. `id` is the mapping's own id. */
export interface C4Component {
  id: string;
  name: string;
  /** The mapping component's description (what its files have in common), never a business label made up from names. */
  responsibility: string;
  basis: C4Label;
  /** The mapping's role word ("service", "model"...), as the grouping gave it. */
  role?: string;
  members: { path: string; lines?: number }[];
  /** Files of the same mapping component that belong to other containers or to shared libraries. */
  elsewhere?: { owner: string; files: number }[];
  /** Its HTTP interface (empty lists: none found); absent when the analysis kept no routes to read it from. */
  interface?: ComponentInterface;
  /** How its name was found: an inference from paths and file names, never a confirmed business responsibility. */
  naming?: ComponentNaming;
}

/**
 * The basis of a component's name. `path-term`: the word the grouping keyed the group by, with how many member paths
 * contain it; `folder`: the folder and most imported files of a group the clustering formed; `saved`: the name of a
 * saved mapping (a person may have written it).
 */
export interface ComponentNaming { method: "path-term" | "folder" | "saved"; term?: string; filesWithTerm?: number; files: number; basis?: string }

/** Where the grouping of files comes from, and whether it still fits the snapshot. */
export interface ComponentMappingInfo {
  /** saved: the grouping stored for this snapshot; proposed: computed now from the snapshot graph, never saved. */
  source: "saved" | "proposed";
  generator: string;
  signals?: { repeated: number; files: number; dominant: number; apiFiles: number; preservedFolders: number };
  algorithmVersion: string;
  updatedAt?: string;
  stale: boolean;
  /** graph-changed: the snapshot's dependency graph is not the one it was computed from; algorithm-changed: another version. */
  staleReasons?: ("graph-changed" | "algorithm-changed")[];
  /** A project manager confirmed this snapshot's version after the grouping was last saved. */
  confirmed?: { by: string; at: string } | null;
}

export interface ComponentCoverage {
  /** Source files of the container (tests, tooling and shared libraries apart). */
  files: number;
  assigned: number;
  unassigned: number;
  /** Files of shared libraries the container runs: counted, not drawn as its components. */
  shared: number;
  /** assigned / files (0 when the container has no file). */
  ratio: number;
  unassignedFiles: string[];
}

/** A relationship of the container that could not be tied to one of its components. */
export interface UnattributedRelationship {
  relationship: string; neighbor: string; direction: "out" | "in"; items: number;
  reason: "unassigned-files" | "shared-code" | "no-file";
}

export interface ComponentView {
  container: C4Element;
  components: C4Component[];
  /** Other containers, data stores and external systems the components are traced to. */
  neighbors: C4Element[];
  relationships: C4Relationship[];
  focus: { id: string; name: string; componentIds: string[] }[];
  limitations: string[];
  provenance: C4Provenance;
  mapping: ComponentMappingInfo;
  coverage: ComponentCoverage;
  unattributed: UnattributedRelationship[];
}

/** The files of one component, and the imports between them and the files of other components of the container. */
export interface FileView {
  containerId: string;
  component: C4Component;
  files: { path: string; lines?: number; componentId: string; member: boolean }[];
  edges: { from: string; to: string; line: number; typeOnly: boolean }[];
  limitations: string[];
  provenance: C4Provenance;
}

/** A route a server declares, as kept for the component view (its HTTP interface). */
export interface StoredRoute { offset?: number; repeated?: boolean; method: string; path: string; file: string; line: number; handler?: string }

/**
 * The HTTP interface of a component, read from the code. `provides`: routes declared in its member files, with the
 * client calls the analysis matched to each; `requires`: routes of other containers its member files' calls were
 * matched to. A route is listed where it is declared; its handler may live in another file.
 */
export interface ComponentInterface {
  provides: { method: string; path: string; file: string; line: number; handler?: string; calls: number }[];
  /** `file`/`line`: the first calling file of the component; `declared`: where the route is declared in `target`. */
  requires: { method: string; path: string; target: string; calls: number; file: string; line: number; declared: { file: string; line: number } }[];
  /** Totals before the lists were cut to keep the view small. */
  providesTotal: number; requiresTotal: number;
  /**
   * Every file of another container declaring a route this component's calls were matched to, with the calls and routes
   * there: never cut, so a path search over components sees every HTTP link even when `requires` lists only the first.
   */
  targets: { container: string; file: string; calls: number; routes: number }[];
  /** False when the call counts come from shortened evidence or an analysis without call statistics: they may be low. */
  complete: boolean;
}

/** A route, told apart from the others: a declaration line can make several routes. */
export interface RouteKey { container: string; method: string; path: string; file: string; line: number }

/**
 * HTTP calls matched to a route, counted per relationship, calling file and route over all the evidence, before any of
 * it is shortened for storage. `shared`: the call is in shared code the client runs.
 */
export interface HttpCallStat { rel: string; file: string; line: number; shared: boolean; route: RouteKey; calls: number }

/** What the component view needs of each source file, kept with the container analysis: its lines and its resolved imports. */
export interface StoredFile { path: string; lines?: number; imports: { to: string; line: number; typeOnly: boolean }[] }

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

/** A compose service: `ports` maps a published host port to the container's own port ("9000:3001"); `expose` lists
 * container ports other services reach. */
export interface ComposeServiceFact { file: string; name: string; image?: string; build?: string; line: number; ports?: { published?: number; target: number }[]; expose?: number[] }

/** What one source file shows about runtime structure, read from its syntax tree. */
export interface FileSignals {
  file: string;
  /** Module specifiers it imports or requires (packages and relative paths), with the line. */
  imports: {
    spec: string; line: number; typeOnly: boolean; dynamic: boolean; resolved?: string;
    /** The names imported ("default" for a default import); absent when the whole module is (namespace, require, side effect). */
    names?: string[];
    /** A re-export (export ... from): "*" for export *, otherwise exposed name -> name in the target ("*" for export * as ns). */
    reexport?: "*" | Record<string, string>;
  }[];
  /** Names the file declares and exports itself ("default" for a default export); re-exports are in `imports`. */
  exports?: string[];
  /** Starts a browser application: createRoot(...).render, ReactDOM.render, createApp(...).mount, bootstrapApplication... */
  clientRoot?: SourceRef;
  /** Creates an HTTP server application: express(), new Koa(), fastify(), NestFactory.create... */
  serverApp?: SourceRef;
  /** Listens on a port: app.listen(...), server.listen(...). */
  listen?: SourceRef;
  /** The port written in the listen call, or its default after an environment variable (PORT ?? 3001); the value of
   * the variable itself is never read. */
  listenPort?: number;
  /** The listen port is the default written after an environment variable (PORT ?? 3001), not a literal. */
  listenPortFromDefault?: boolean;
  /** Calls of known SDK, driver and service functions (see integrations.ts), with the line. */
  calls: { name: string; line: number; code?: string; /** The database dialect an ORM is configured with (type: 'postgres'). */ dialect?: string }[];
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
  /** What the Java part of the repository shows; absent when it has none. The signals of its files are in `signals`. */
  java?: JavaFacts;
  /** Why the reading is incomplete (limits reached, files too large...). */
  limitations: string[];
}

/** A module of a Java build: a pom.xml, a Gradle build file (or a project settings.gradle includes), an Ant build.xml. */
export interface JavaModuleFact {
  path: string;
  dir: string;
  build: "maven" | "gradle" | "ant";
  name?: string;
  description?: string;
  /** "group:artifact" of what it is compiled or run with; test-only ones are in `testDependencies`. */
  dependencies: string[];
  testDependencies: string[];
  /** Folders of the repository's modules it depends on (Gradle project(':x')); Maven ones are found by artifact name. */
  projects: string[];
  plugins: string[];
  /** Maven packaging ("jar", "war", "pom"); "war" for Gradle's war plugin. */
  packaging?: string;
  /** Main classes the build names, by full name. */
  mainClasses: { name: string; line: number }[];
  /** Line of each dependency, for evidence. */
  lines: Record<string, number>;
}

/** What one Java file declares, beside its signals. */
export interface JavaFileFact {
  file: string;
  lines: number;
  pkg: string;
  /** Full name of the type the file is named after. */
  type: string;
  /** Kotlin: the other names it declares (types, functions, "<File>Kt" for what is outside a class). */
  types?: string[];
  /** The folder its packages start in ("api/src/main/java"). */
  sourceRoot: string;
  main?: SourceRef;
  springBoot?: SourceRef;
  /** A servlet, filter or listener declared with an annotation. */
  servlet?: SourceRef;
  /** A JAX-RS application or resource. */
  jaxrs?: SourceRef;
  /** A Spring controller; `rest`: it answers with data, not pages. */
  controller?: SourceRef & { rest?: boolean };
  /** Starts an HTTP server from code, with its technology. */
  serverStart?: SourceRef & { tech: string };
  /** Consumes a queue, with its technology. */
  consumer?: SourceRef & { tech: string };
  /** Opens a window, with its toolkit. */
  window?: SourceRef & { tech: string };
  /** A JavaFX application or an Android activity: starts without a main method. */
  uiEntry?: SourceRef & { tech: "JavaFX" | "Android" };
}

export interface JavaFacts {
  modules: JavaModuleFact[];
  files: Map<string, JavaFileFact>;
  /** Classes a web.xml names, and its URL patterns by class. */
  webXml: { file: string; classes: { name: string; line: number }[]; servlets: { name: string; pattern: string; line: number }[] }[];
  /**
   * Spring configuration: the kind of store its URLs name, the port, the path prefix, the application's name, the URLs of
   * services named without a public host (localhost, "orders") and where a gateway sends requests. No other value is kept.
   */
  config: {
    file: string; stores: { dialect: string; line: number }[]; port?: { value: number; fromDefault: boolean; line: number }; contextPath?: string;
    /** A file a configuration server hands to the application of this name (its own name, "orders.yml"). */
    application?: string;
    name?: string; urls?: { key: string; url: string }[]; gateway?: { host: string; port?: number; paths: string[]; line: number }[];
  }[];
}

// ---------- results of the detection ----------

export type PackageRole = "web" | "api" | "worker" | "library" | "tooling" | "workspace-root" | "unknown";

export interface DetectedContainer {
  id: string;
  kind: "web-app" | "api" | "worker" | "app";
  /** The generic name the page translates, when it is not the kind ("desktop-app"). */
  key?: string;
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
  /** Java: the stores its configuration or its build names ("mysql"); a store is drawn only if its code uses one. */
  stores?: { key: string; tech: string; configured: boolean; evidence: SourceRef }[];
}

/** Where each source file belongs: a container, or why it belongs to none. */
export type FileOwner = { container: string } | { none: "test" | "tooling" | "library" | "unassigned" };

export interface ContainerDetection {
  containers: DetectedContainer[];
  /** Packages that are not containers, and why (shown as limitations / in the Inspector). */
  packages: { dir: string; manifest: string; role: PackageRole; reason: string }[];
  owners: Map<string, FileOwner>;
  /** Shared files (owned by no container) whose code each container runs: reached from its entries through the names
   * it imports (a barrel's other re-exports are not followed), never through a type-only import. */
  shared: Map<string, string[]>;
  /** Files whose code each container runs (its own and shared ones), with the import in its own code that leads there. */
  runtime: Map<string, Map<string, SourceRef | null>>;
  limitations: string[];
}

/**
 * What the C4 API answers. 'ready' and 'degraded' carry a view ('degraded': parts could not be read, limitations say
 * which); 'analyzing' means the analysis of this snapshot is running (ask again shortly); 'unavailable' and 'empty'
 * carry the reason shown instead of a drawing.
 */
export type C4Result<T> =
  | { status: "ready" | "degraded"; data: T; page?: EvidencePage }
  | { status: "analyzing"; reason?: string }
  | { status: "unavailable" | "empty"; reason: string }
  | { status: "error"; message: string };

/** Which part of a relationship's evidence an answer holds: `total` items were found, `stored` were kept (fewer when
 * the record had to be shortened to fit), `matched` of them pass the status filter and the search, `offset` and `limit`
 * pick the page among those. `counts` (per status) and `topTargets` (the route files most items reach) cover every
 * stored item, whatever the filter. */
export interface EvidencePage {
  offset: number; limit: number; stored: number; total: number; matched: number;
  counts: Partial<Record<EvidenceStatus, number>>;
  topTargets: { file: string; items: number }[];
}

/** About the stored analysis a view comes from (shown in the Inspector and the export). */
export interface AnalysisMeta {
  snapshotId: string;
  fullHash: string;
  computedAt: string;
  durationMs: number;
  stats: Record<string, unknown>;
}
