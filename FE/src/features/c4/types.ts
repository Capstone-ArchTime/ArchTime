// C4 views of a workspace (C2 containers, C3 components), as the page reads them from a data source (source.ts).
// The DTOs come first so the drawing never depends on where the data comes from: the API source reads the server's static
// analysis of the snapshot's source (C2 now; C3 next), the demo source ArchTime's own repository (demo/archtime.ts,
// labelled DEMO everywhere). Nothing here writes a snapshot, a mapping or a mining result.

/**
 * What a statement rests on. FACT: seen directly in the source (an import, a route, a call). INFERENCE: concluded from
 * facts. USER_CONFIRMED: confirmed by a person. UNKNOWN: not enough data. AMBIGUOUS: several readings fit. DEMO:
 * hand-made for the prototype, never an automatic result.
 */
export type C4Label = 'FACT' | 'INFERENCE' | 'USER_CONFIRMED' | 'UNKNOWN' | 'AMBIGUOUS' | 'DEMO';
export type C4Confidence = 'high' | 'medium' | 'low';

/** C4 element kinds. Folders, workspaces, libraries and packages are never containers by themselves (PO decision 3). */
export type C4ElementKind = 'person' | 'web-app' | 'api' | 'worker' | 'datastore' | 'external';

/** A place in the source: a file, a line, and what is there (never a value from configuration or a secret). */
export interface SourceRef { file: string; line?: number; code?: string; note?: string }

export interface C4Element {
  id: string;
  name: string;
  /** What the element is, as a word the page translates ("web-app", "api", "worker", "store:mongodb", "ext:git"). */
  key?: string;
  /** What tells two elements of one kind apart ("auth-service"), shown after the translated name. */
  qualifier?: string;
  kind: C4ElementKind;
  technology: string[];
  description?: string;
  /** Outside the system boundary (people and external systems). */
  outside: boolean;
  /** What the element rests on (FACT, INFERENCE, DEMO...). */
  basis: C4Label;
  confidence?: C4Confidence;
  /** What could not be read from the repository and is assumed (for example who owns a database). */
  assumptions?: string[];
  evidence: SourceRef[];
  /** Has a C3 view. */
  drillable?: boolean;
}

export interface C4Metric { key: 'callSites' | 'uniqueMatches' | 'resolvedByRules' | 'ambiguous' | 'weak' | 'conflicts' | 'external' | 'unmatched' | 'unresolved' | 'endpoints' | 'imports' | 'runtimeImports' | 'filePairs' | 'typeOnlyPairs' | 'files' | 'routes'; value: number }

/** Why a line has its confidence (the analysis gives the codes; the Inspector words them). */
export interface ConfidenceReason {
  code: 'matched-calls' | 'distinct-endpoints' | 'ambiguous-calls' | 'conflicting-target'
    | 'driver-call' | 'shared-library' | 'import-only' | 'url-only';
  value?: number;
}

export interface C4Relationship {
  id: string;
  source: string;
  target: string;
  /** Short wording on the line ("HTTP / JSON", "Mongoose"). */
  label: string;
  /** What kind of link it is, for the Inspector ("HTTP request", "Database driver", "Static import"). */
  type: string;
  protocol?: string;
  /** How it was found ("Static analysis: client calls matched to server routes"). */
  detection: string;
  basis: C4Label;
  confidence?: C4Confidence;
  confidenceReasons?: ConfidenceReason[];
  /**
   * HTTP lines: whether the host and port the calls name point to the target server, apart from how well the endpoints
   * match (`confidence`). Never a runtime check: a port read from code may be overridden by the environment.
   */
  targetCheck?: TargetCheck;
  metrics: C4Metric[];
  /** Short reason or caveat shown under the facts. */
  note?: string;
  /** Number of evidence items getRelationshipEvidence returns. */
  evidenceCount: number;
}

/** What a call's host and port agreement rests on. */
export type TargetBasis = 'listen-literal' | 'listen-default' | 'compose-container-port' | 'compose-published-port' | 'compose-service-name';
export interface TargetCheck {
  status: 'agrees' | 'partial' | 'unverified' | 'not-read' | 'conflicting';
  agrees: number; unverified: number; notRead: number; conflicts: number;
  bases?: { basis: TargetBasis; calls: number }[];
}

/** One piece of evidence behind a relationship. */
export interface RelationshipEvidence {
  callerRoute?: {method:string;path:string;file:string;line:number};
  contract?: SourceRef;
  id: string;
  /** "http-call" (client call matched to routes), "import", "sdk", "driver", "wiring" (dependency injection), "config". */
  kind: 'http-call' | 'import' | 'sdk' | 'driver' | 'wiring' | 'config';
  source: SourceRef;
  target?: SourceRef & { handler?: string; route?: { method: string; path: string } };
  method?: string;
  endpoint?: string;
  /**
   * unique: one route fits; specific / order: several fit and a rule picked one; ambiguous: several still fit; weak: a
   * route fits only where a placeholder of the call lands on a literal; conflict: a route fits but the call names another
   * server's port or host; external: the call names a host of no container; unmatched: the address was read but no route
   * fits; unresolved: the address could not be read; observed: seen in the code.
   */
  status: 'unique' | 'specific' | 'order' | 'ambiguous' | 'weak' | 'conflict' | 'external' | 'unmatched' | 'unresolved' | 'observed';
  /** The routes that fit, when more than one or when none could be picked. */
  candidates?: string[];
  /** The host and port the call names, and whether they agree with the server. */
  targetFit?: {
    fit: 'explicit' | 'proxy' | 'default-url' | 'configured' | 'relative'; host?: string; port?: number; agreement: 'agrees' | 'unverified' | 'none' | 'differs';
    /** What the agreement rests on; the path after a development proxy's rewrite. */
    basis?: TargetBasis; rewritten?: string;
  };
  detection: string;
  snapshot: string;
  analysisVersion: string;
}

/** Where a view comes from, shown with it. */
export interface C4Provenance {
  source: 'demo' | 'analysis';
  analysisVersion: string;
  snapshot: { hash: string; branch?: string; title?: string };
  /** The repository and full commit the files were read at, for "View source" links (GitHub, GitLab, Bitbucket). */
  repository?: { url: string; commit: string };
  generatedAt: string;
  /** What the person must know about this data (for the demo: hand-made grouping, evidence from a probe). */
  notes: string[];
}

export interface ContainerView {
  system: { name: string; description?: string };
  elements: C4Element[];
  relationships: C4Relationship[];
  limitations: string[];
  provenance: C4Provenance;
  /** HTTP calls of a container no line carries (ambiguous, conflicting, external...): counts, and the evidence id listing them. */
  unplacedCalls?: { client: string; evidenceId: string; counts: Partial<Record<RelationshipEvidence['status'], number>> }[];
  /** The stored analysis the view comes from (API source only). */
  analysis?: { snapshotId: string; fullHash: string; computedAt: string; durationMs: number; stats?: Record<string, unknown> };
}

export interface C4Component {
  id: string;
  name: string;
  responsibility: string;
  role?: string;
  elsewhere?: { owner: string; files: number }[];
  basis: C4Label;
  members: { path: string; lines?: number }[];
  /**
   * Its HTTP interface, read from the code: `provides` are routes declared in its member files (with the client calls
   * matched to each), `requires` the routes of other containers its member files' calls were matched to. A route is
   * listed where it is declared; its handler may live in another file.
   */
  interface?: {
    provides: { method: string; path: string; file: string; line: number; handler?: string; calls: number }[];
    /** `declared`: where the route is declared in the target container (older analyses: absent). */
    requires: { method: string; path: string; target: string; calls: number; file: string; line: number; declared?: { file: string; line: number } }[];
    providesTotal: number; requiresTotal: number;
    /** False: the call counts were read from shortened evidence or an analysis without call statistics, and may be low. */
    complete?: boolean;
    /** Every file of another container declaring a route its calls were matched to, never cut (path search reads these). */
    targets?: { container: string; file: string; calls: number; routes: number }[];
  };
  /** How its name was found: inferred from paths and file names (path-term, folder) or a saved mapping's name. */
  naming?: { method: 'path-term' | 'folder' | 'saved'; term?: string; filesWithTerm?: number; files: number; basis?: string };
}

export interface ComponentView {
  mapping?: {
    source: 'saved' | 'proposed';
    generator: string;
    signals?: { repeated: number; files: number; dominant: number; apiFiles: number; preservedFolders: number };
    algorithmVersion: string;
    stale: boolean;
    staleReasons?: ('graph-changed' | 'algorithm-changed')[];
    confirmed?: { by: string; at: string } | null;
    updatedAt?: string;
  };
  coverage?: { files: number; assigned: number; unassigned: number; shared: number; ratio: number; unassignedFiles: string[] };
  unattributed?: { relationship: string; neighbor: string; direction: 'in' | 'out'; items: number; reason: 'unassigned-files' | 'shared-code' | 'no-file' }[];
  container: C4Element;
  components: C4Component[];
  /** Other containers, data stores and external systems drawn at the edge for context. */
  neighbors: C4Element[];
  relationships: C4Relationship[];
  /** Named subsets to focus on, such as one flow. */
  focus: { id: string; name: string; componentIds: string[] }[];
  limitations: string[];
  provenance: C4Provenance;
}

/** The files of one component and the imports between them and the files of other components (a component's third level). */
export interface FileView {
  containerId: string;
  component: C4Component;
  /** Members of the component, then the files of other components they import or that import them. */
  files: { path: string; lines?: number; componentId: string; member: boolean }[];
  edges: { from: string; to: string; line: number; typeOnly: boolean }[];
  limitations: string[];
  provenance: C4Provenance;
}

/**
 * What a data source answers. 'demo' is data made for the prototype (always labelled); 'degraded' is a real result with
 * parts missing (limitations say which); 'analyzing' means the server is still reading the source; 'unavailable' and
 * 'empty' carry the reason shown instead of a drawing.
 */
export type C4Result<T> =
  | { status: 'ready' | 'demo' | 'degraded'; data: T; page?: EvidencePage }
  | { status: 'analyzing'; reason?: string }
  | { status: 'unavailable' | 'empty'; reason: string }
  | { status: 'error'; message: string };

/**
 * Which part of a relationship's evidence an answer holds: `total` found, `stored` kept with the analysis, `matched` of
 * them pass the filter and search, `offset` / `limit` pick the page. `counts` per status and `topTargets` cover every
 * stored item, whatever the filter.
 */
export interface EvidencePage {
  offset: number; limit: number; stored: number; total: number; matched: number;
  counts: Partial<Record<RelationshipEvidence['status'], number>>;
  topTargets: { file: string; items: number }[];
}
/** What to ask of a relationship's evidence: the statuses to keep, a text to search, the page. */
/** `targets`: only items reaching one of these files (a Path Explorer step between two components). */
export interface EvidenceQuery { offset?: number; limit?: number; status?: RelationshipEvidence['status'][]; q?: string; targets?: string[] }

/** The page's states for a C4 view (the result's, plus loading while it is asked for). */
export type C4UiState = 'loading' | C4Result<unknown>['status'];
