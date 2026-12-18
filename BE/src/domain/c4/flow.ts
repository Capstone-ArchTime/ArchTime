// Feature Flow (v0): what the code of an HTTP endpoint calls, traced statically from the route's handler through the
// functions and methods the TypeScript compiler resolves, down to the data access and external calls it can show.
// A flow is read from the code at one commit; it is never an execution observed at run time. Each step says how it was
// found (FACT: resolved by the compiler; INFERENCE: one implementation of an interface, a model's operation, a rule;
// AMBIGUOUS: several candidates; UNKNOWN: not resolved) and where (file, line, the code of that line).
import type { ComponentRole } from "../architecture/types.js";

/** Bumped whenever what a flow says changes: flows cached under another version are never served. */
export const C4_FLOW_VERSION = "flow-v0";

export type FlowBasis = "FACT" | "INFERENCE" | "AMBIGUOUS" | "UNKNOWN";

export type FlowEdgeKind =
  | "ROUTE_HANDLER" | "MIDDLEWARE"
  | "FUNCTION_CALL" | "METHOD_CALL"
  | "DATABASE_READ" | "DATABASE_WRITE" | "DATABASE_ACCESS"
  | "EXTERNAL_API" | "QUEUE_PUBLISH" | "EVENT_EMIT" | "EVENT_HANDLER"
  | "UNKNOWN";

export type FlowNodeKind = "endpoint" | "middleware" | "handler" | "function" | "method" | "model" | "datastore" | "external" | "boundary" | "unresolved";

/**
 * How a call runs relative to its caller: awaited, called and used at once (sync), started and not awaited
 * (fire-and-forget), run later by a timer or the event loop (deferred), or inside a function handed to another call
 * (callback: when, or whether, it runs is up to that call).
 */
export type FlowTiming = "sync" | "await" | "fire-and-forget" | "deferred" | "callback";

export interface FlowRef { file: string; line: number; code?: string }

export interface FlowNode {
  id: string;
  kind: FlowNodeKind;
  name: string;
  /** The declaration's file and lines (a code node), absent for a store, an external system or a boundary. */
  file?: string; startLine?: number; endLine?: number;
  containerId?: string;
  /** The C3 component the file belongs to (the snapshot's grouping). */
  componentId?: string; componentName?: string;
  /** The file's role read from its path (INFERENCE: a folder name is a hint, not proof). */
  role?: ComponentRole | "use-case";
  basis: FlowBasis;
  note?: string;
  /** AMBIGUOUS: the candidates, none chosen. */
  candidates?: { name: string; file: string; line: number }[];
  /** Its calls were not followed (depth, size or time limit reached). */
  truncated?: boolean;
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  kind: FlowEdgeKind;
  basis: FlowBasis;
  /** The first call site; `count`: how many call sites in the caller reach the same target this way. */
  at?: FlowRef;
  count: number;
  timing: FlowTiming;
  /** Inside a branch (if, switch, catch, ?:, && or ||): it runs only on some requests. */
  condition?: string;
  /** How the target was reached: a wrapper, an interface, a binding. */
  via?: string;
}

export interface FlowEntryPoint {
  id: string;
  containerId: string;
  method: string; path: string; file: string; line: number;
  handler?: string;
  componentId?: string; componentName?: string;
}

/** What the trace reached, by role, and what it could not settle. `data`: a database operation found; none found
 * with every branch followed; or none found while some branch was not followed (unresolved, ambiguous, cut). */
export interface FlowCoverage {
  handler: boolean; useCase: boolean; service: boolean; dataAccess: boolean; external: boolean;
  data: "reached" | "none-found" | "not-determined";
  ambiguous: number; unresolved: number; truncated: boolean;
  nodes: number; edges: number;
}

export interface FeatureFlow {
  id: string;
  projectId: string; snapshotId: string; fullHash: string;
  analysisVersion: string; flowVersion: string;
  entry: FlowEntryPoint;
  nodes: FlowNode[];
  edges: FlowEdge[];
  limitations: string[];
  coverage: FlowCoverage;
  stats: { durationMs: number; programMs: number; programCached: boolean; files: number };
  generatedAt: string;
}

/** A route's id in the Feature Flow API: short, stable for a route of a snapshot, safe in a URL. */
export function entryIdOf(r: { method: string; path: string; file: string; line: number }): string {
  // FNV-1a over the route's identity, twice with different seeds: 16 hex digits.
  const text = [r.method, r.path, r.file, r.line].join("\u0000");
  const hash = (seed: number) => { let h = seed >>> 0; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };
  return `${r.method.toLowerCase()}-${hash(0x811c9dc5)}${hash(0x01000193)}`;
}

const SECRET_NAME = /(secret|token|passw(or)?d|pwd|api[-_]?key|private[-_]?key|client[-_]?secret|credential|auth[-_]?key|access[-_]?key)/i;
const SECRET_VALUE = /^(sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}|[A-Za-z0-9+/=_-]{32,})$/;

/**
 * A code line fit to show: string literals that look like a secret (a key's shape, or the value of a name like token or
 * password) are replaced, and the line is cut at 200 characters. Applied to every code line a flow carries.
 */
export function redactCode(line: string): string {
  const named = SECRET_NAME.test(line);
  return line.trim().replace(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g, (whole, quote: string, body: string) =>
    SECRET_VALUE.test(body) || (named && body.length >= 8 && !/\s/.test(body) && !body.startsWith("/") && !/^[A-Z_]+$/.test(body)) ? `${quote}[redacted]${quote}` : whole).slice(0, 200);
}

/** A file's role in a flow: its folder's role, a use case told apart from a service (path or class name). */
export function flowRoleOf(file: string, symbol: string, roleOfFile: (path: string) => ComponentRole | null): FlowNode["role"] {
  if (/(^|\/)(use-?cases?|usecases|interactors?)(\/|$)/i.test(file) || /UseCase(\.|$)/.test(symbol)) return "use-case";
  const role = roleOfFile(file);
  if (role) return role;
  if (/Controller(\.|$)/.test(symbol)) return "controller";
  if (/Service(\.|$)/.test(symbol)) return "service";
  if (/Repository(\.|$)/.test(symbol)) return "repository";
  return undefined;
}

/** What a flow reached and left open (see FlowCoverage). */
export function flowCoverage(nodes: FlowNode[], edges: FlowEdge[], truncated: boolean): FlowCoverage {
  const has = (r: FlowNode["role"]) => nodes.some(n => n.role === r && (n.kind === "method" || n.kind === "function" || n.kind === "handler"));
  const dataAccess = edges.some(e => e.kind === "DATABASE_READ" || e.kind === "DATABASE_WRITE");
  const ambiguous = nodes.filter(n => n.basis === "AMBIGUOUS").length;
  const unresolved = nodes.filter(n => n.kind === "unresolved" && n.basis === "UNKNOWN").length;
  const cut = truncated || nodes.some(n => n.truncated);
  return {
    handler: nodes.some(n => n.kind === "handler" && n.basis !== "UNKNOWN"),
    useCase: has("use-case"), service: has("service"),
    dataAccess, external: edges.some(e => e.kind === "EXTERNAL_API"),
    data: dataAccess ? "reached" : ambiguous || unresolved || cut ? "not-determined" : "none-found",
    ambiguous, unresolved, truncated: cut,
    nodes: nodes.length, edges: edges.length,
  };
}
