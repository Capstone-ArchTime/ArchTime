// Feature Flow (v0) on the page: the server's flow of one endpoint (what its code can call, read statically at the
// snapshot's commit) and the pure functions the view needs: searching the entry points, opening one from a route,
// hiding middleware or small helpers, folding a branch, keeping one path. Nothing here adds a step the server did not
// give: hiding only takes boxes away, and every line drawn is one of the server's edges.

export type FlowBasis = 'FACT' | 'INFERENCE' | 'AMBIGUOUS' | 'UNKNOWN';
export type FlowEdgeKind = 'UI_EVENT' | 'HTTP_MATCH'
  | 'ROUTE_HANDLER' | 'MIDDLEWARE' | 'FUNCTION_CALL' | 'METHOD_CALL'
  | 'DATABASE_READ' | 'DATABASE_WRITE' | 'DATABASE_ACCESS'
  | 'EXTERNAL_API' | 'QUEUE_PUBLISH' | 'EVENT_EMIT' | 'EVENT_HANDLER' | 'UNKNOWN';
export type FlowNodeKind = 'screen' | 'action' | 'endpoint' | 'middleware' | 'handler' | 'function' | 'method' | 'model' | 'datastore' | 'external' | 'boundary' | 'unresolved';
export type FlowTiming = 'sync' | 'await' | 'fire-and-forget' | 'deferred' | 'callback';
export type FlowRole = 'controller' | 'service' | 'repository' | 'entity' | 'gateway' | 'config' | 'util' | 'external' | 'other' | 'use-case';

export interface FlowRef { file: string; line: number; code?: string }
export interface FlowNode {
  id: string; kind: FlowNodeKind; name: string;
  file?: string; startLine?: number; endLine?: number;
  containerId?: string; componentId?: string; componentName?: string;
  folderRole?: FlowRole; role?: FlowRole; basis: FlowBasis; note?: string;
  candidates?: { name: string; file: string; line: number }[];
  truncated?: boolean;
}
export interface FlowEdge {
  id: string; source: string; target: string; kind: FlowEdgeKind; basis: FlowBasis;
  at?: FlowRef; count: number; timing: FlowTiming; condition?: string; via?: string;
}
export interface FlowEntryPoint {
  id: string; containerId: string; method: string; path: string; file: string; line: number;
  handler?: string; componentId?: string; componentName?: string;
}
export interface FlowCoverage {
  handler: boolean; useCase: boolean; service: boolean; dataAccess: boolean; external: boolean;
  data: 'reached' | 'none-found' | 'not-determined';
  /** The handler and every call from it were followed (middleware is never followed); `open`: why not. */
  complete?: boolean; open?: FlowOpen[];
  ambiguous: number; unresolved: number; truncated: boolean; nodes: number; edges: number;
}
export type FlowOpen = 'route-not-found' | 'handler-not-resolved' | 'handler-ambiguous' | 'handler-in-package' | 'ambiguous' | 'unresolved' | 'truncated';
export interface FeatureFlow {
  id: string; projectId: string; snapshotId: string; fullHash: string; analysisVersion: string; flowVersion: string;
  entry: FlowEntryPoint; nodes: FlowNode[]; edges: FlowEdge[]; limitations: string[]; coverage: FlowCoverage;
  stats: { durationMs: number; programMs: number; programCached: boolean; files: number };
  /** The grouping the components named come from. */
  mapping?: { source: 'saved' | 'proposed'; algorithmVersion: string; updatedAt?: string; stale: boolean; confirmed: boolean };
  generatedAt: string;
}
export interface FlowEntries { snapshotId: string; fullHash: string; entries: FlowEntryPoint[] }

/** Entry points whose method, path, handler, component or file holds every word of the query (case ignored). */
export function searchEntries(entries: FlowEntryPoint[], query: string): FlowEntryPoint[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return entries;
  return entries.filter(e => {
    const text = `${e.method} ${e.path} ${e.handler ?? ''} ${e.componentName ?? ''} ${e.file}`.toLowerCase();
    return words.every(w => text.includes(w));
  });
}

/** A route named the way the C3 Interface lists it, kept in the address until the entry points are loaded. */
export const entryLocator = (r: { method: string; path: string; file: string; line: number }) => `${r.method} ${r.path}@${r.file}:${r.line}`;
const ENTRY_ID = /^[a-z]{3,7}-[0-9a-f]{16}$/;

/** The entry point an address names: its id, or a route locator (same method, path, file and line). */
export function resolveEntry(entries: FlowEntryPoint[], ref: string | undefined): FlowEntryPoint | undefined {
  if (!ref) return undefined;
  if (ENTRY_ID.test(ref)) return entries.find(e => e.id === ref);
  const m = /^(\S+) (.*)@(.*):(\d+)$/.exec(ref);
  if (!m) return undefined;
  return entries.find(e => e.method === m[1] && e.path === m[2] && e.file === m[3] && e.line === Number(m[4]));
}

/**
 * A small helper: a function or method that calls nothing further in the flow, does not reach data or another system,
 * and whose file is not a controller, use case, service or repository (a formatter, a parser, a response helper).
 * Hiding them is a reading aid; they stay in the flow and in the counts.
 */
export function isHelper(node: FlowNode, flow: Pick<FeatureFlow, 'edges'>): boolean {
  if (node.kind !== 'function' && node.kind !== 'method') return false;
  if (node.role && ['controller', 'use-case', 'service', 'repository', 'gateway'].includes(node.role)) return false;
  return !flow.edges.some(e => e.source === node.id);
}

export interface FlowFilter {
  /** Show the middleware run before the handler. */
  middleware: boolean;
  /** Show small helpers (isHelper). */
  helpers: boolean;
  /** Branches folded: what is reached only through these nodes is hidden. */
  collapsed?: ReadonlySet<string>;
  /** Keep only the paths through this node: what leads to it from the endpoint, and what it reaches. */
  focus?: string;
}

/** What is drawn: the endpoint and everything reached from it through visible boxes, filtered as asked. */
export function visibleFlow(flow: Pick<FeatureFlow, 'nodes' | 'edges'>, filter: FlowFilter): { nodes: FlowNode[]; edges: FlowEdge[]; hidden: number; folded: Map<string, number> } {
  const byId = new Map(flow.nodes.map(n => [n.id, n]));
  const allowed = (n: FlowNode) => (filter.middleware || n.kind !== 'middleware') && (filter.helpers || !isHelper(n, flow));
  const out = new Map<string, FlowEdge[]>();
  for (const e of flow.edges) out.set(e.source, [...(out.get(e.source) ?? []), e]);
  const into = new Map<string, FlowEdge[]>();
  for (const e of flow.edges) into.set(e.target, [...(into.get(e.target) ?? []), e]);
  const root = flow.nodes.find(n => n.kind === 'screen')?.id ?? flow.nodes.find(n => n.kind === 'endpoint')?.id ?? flow.nodes[0]?.id;
  // Reached from the endpoint without passing through a folded box (the folded box itself stays).
  const reached = new Set<string>();
  const queue = root ? [root] : [];
  while (queue.length) {
    const id = queue.shift()!;
    if (reached.has(id)) continue;
    const n = byId.get(id);
    if (!n || (id !== root && !allowed(n))) continue;
    reached.add(id);
    if (filter.collapsed?.has(id)) continue;
    for (const e of out.get(id) ?? []) queue.push(e.target);
  }
  let keep = reached;
  if (filter.focus && reached.has(filter.focus)) {
    const up = new Set<string>(), down = new Set<string>();
    const walk = (start: string, next: (id: string) => string[], seen: Set<string>) => {
      const q = [start];
      while (q.length) { const id = q.shift()!; if (seen.has(id) || !reached.has(id)) continue; seen.add(id); q.push(...next(id)); }
    };
    walk(filter.focus, id => (into.get(id) ?? []).map(e => e.source), up);
    walk(filter.focus, id => (filter.collapsed?.has(id) ? [] : (out.get(id) ?? []).map(e => e.target)), down);
    keep = new Set([...up, ...down]);
  }
  // A folded box says how many boxes it hides (reached only through it).
  const folded = new Map<string, number>();
  for (const id of filter.collapsed ?? []) {
    if (!keep.has(id)) continue;
    const below = new Set<string>();
    const q = (out.get(id) ?? []).map(e => e.target);
    while (q.length) { const x = q.shift()!; if (below.has(x) || x === id) continue; below.add(x); q.push(...(out.get(x) ?? []).map(e => e.target)); }
    folded.set(id, [...below].filter(x => !keep.has(x)).length);
  }
  const nodes = flow.nodes.filter(n => keep.has(n.id));
  const edges = flow.edges.filter(e => keep.has(e.source) && keep.has(e.target) && !filter.collapsed?.has(e.source));
  return { nodes, edges, hidden: flow.nodes.length - nodes.length, folded };
}

/** The boxes whose calls a fold would hide (they call something). */
export const foldable = (flow: Pick<FeatureFlow, 'edges'>, id: string) => flow.edges.some(e => e.source === id);

/** Calls run apart from the request's own course: not awaited, run later, or left to the function they are handed to. */
export const isAsyncBoundary = (e: Pick<FlowEdge, 'timing' | 'kind'>) => e.timing === 'fire-and-forget' || e.timing === 'deferred' || e.kind === 'QUEUE_PUBLISH' || e.kind === 'EVENT_EMIT';

/** A limitation of a flow: its code (the words before any parenthesis) and its detail. */
export function limitationParts(text: string): { code: string; detail?: string } {
  const m = /^([a-z0-9-]+)(?: \((.*)\))?$/s.exec(text.trim());
  return m ? { code: m[1], ...(m[2] ? { detail: m[2] } : {}) } : { code: 'other', detail: text };
}

/**
 * The server's note on a step in Vietnamese. Notes are written by the tracer from a fixed set of sentences; one that is
 * not in this table is shown as written.
 */
const NOTES_VI: [RegExp, string][] = [
  [/^middleware, named like an access check \(INFERENCE from its name\); not followed$/, 'middleware, tên giống kiểm tra quyền truy cập (SUY LUẬN từ tên); không đi tiếp vào trong'],
  [/^middleware run before the handler; not followed$/, 'middleware chạy trước handler; không đi tiếp vào trong'],
  [/^middleware from the package (.+); not followed$/, 'middleware của gói $1; không đi tiếp vào trong'],
  [/^guard \(authorization or validation\), run before the handler; not followed$/, 'guard (phân quyền hoặc kiểm tra dữ liệu), chạy trước handler; không đi tiếp vào trong'],
  [/^a guard the compiler could not resolve$/, 'guard mà trình biên dịch không xác định được'],
  [/^middleware the compiler could not resolve$/, 'middleware mà trình biên dịch không xác định được'],
  [/^the handler the route names could not be resolved to a function$/, 'không xác định được hàm handler mà route trỏ tới'],
  [/^a handler from the package (.+); its code is not in the repository and is not followed$/, 'handler của gói $1; mã của nó không nằm trong repository nên không đi tiếp'],
  [/^(.+) model; the database it is stored in is not determined \((\d+) candidate stores\)$/, 'model $1; chưa xác định được nó lưu ở cơ sở dữ liệu nào ($2 kho ứng viên)'],
  [/^(.+) model$/, 'model $1'],
  [/^(.+) (entity|mapper|table); the database it is stored in is not determined \((\d+) candidate stores\)$/, '$2 của $1; chưa xác định được nó lưu ở cơ sở dữ liệu nào ($3 kho ứng viên)'],
  [/^(.+) (entity|mapper|table)$/, '$2 của $1'],
  [/^the container's data store \(C2\)$/, 'kho dữ liệu của container (C2)'],
  [/^an event is published; it is joined to the methods that take its type$/, 'phát một sự kiện; được nối tới các phương thức nhận kiểu của nó'],
  [/^a command is sent; it is joined to the methods that take its type$/, 'gửi một command; được nối tới các phương thức nhận kiểu của nó'],
  [/^a query is sent; it is joined to the methods that take its type$/, 'gửi một query; được nối tới các phương thức nhận kiểu của nó'],
  [/^the type of the receiver is not written in the code$/, 'mã không ghi kiểu của đối tượng nhận lời gọi'],
  [/^(\d+) methods of this name take as many arguments; none chosen$/, 'có $1 phương thức cùng tên và cùng số tham số; không chọn phương thức nào'],
  [/^the container's (.+) store \(C2\)$/, 'kho $1 của container (C2)'],
  [/^an outgoing HTTP request; its target is matched in the container view \(C2\), not here$/, 'một request HTTP gửi ra ngoài; đích của nó được đối chiếu ở sơ đồ container (C2), không phải ở đây'],
  [/^a message or job is sent; who consumes it is not followed in v0$/, 'gửi một thông điệp hoặc job; bên nhận xử lý chưa được lần theo ở bản v0'],
  [/^an event is emitted; its listeners are those registered with the same name in the container's code$/, 'phát một sự kiện; bên nghe là các hàm đăng ký cùng tên sự kiện trong mã của container'],
  [/^an event is emitted; it is joined to the listeners registered on the same emitter under the same name$/, 'phát một sự kiện; chỉ nối tới các hàm nghe đăng ký cùng tên sự kiện trên cùng emitter'],
  [/^(\d+) listener\(s\) registered under this name on an emitter not shown to be the one emitting; none followed$/, '$1 hàm nghe đăng ký cùng tên sự kiện trên một emitter chưa chứng minh được là emitter đang phát; không đi tiếp hàm nào'],
  [/^several route registrations on this line match the route's method and path; none is chosen$/, 'nhiều lời gọi đăng ký route trên dòng này khớp method và path của route; không chọn lời gọi nào'],
  [/^the compiler could not resolve this call \(no type for the receiver\)$/, 'trình biên dịch không xác định được lời gọi này (đối tượng nhận lời gọi không có kiểu)'],
  [/^(?:(.+): )?(\d+) candidates; none chosen$/, '$1: $2 ứng viên; không chọn ứng viên nào'],
  [/^(?:(.+): )?no implementation found in the container's code$/, '$1: không tìm thấy phần cài đặt trong mã của container'],
];
const WHAT_VI: [RegExp, string][] = [
  [/^a function passed in \(parameter or field\)(?:; (\d+) bound value\(s\) outside the project's code)?$/, 'hàm được truyền vào (tham số hoặc thuộc tính)'],
];
export function flowNoteText(note: string, language: 'vi' | 'en'): string {
  if (language !== 'vi') return note;
  for (const [re, vi] of NOTES_VI) {
    const m = re.exec(note);
    if (!m) continue;
    let out = note.replace(re, vi);
    // The leading "what" of an undecided call, translated too; nothing before the colon: drop it.
    if (m[1] !== undefined && /\$1: /.test(vi)) {
      const what = WHAT_VI.find(([w]) => w.test(m[1]!));
      const outside = what ? what[0].exec(m[1]!)?.[1] : undefined;
      out = out.replace(m[1], what ? `${what[1]}${outside ? `; ${outside} giá trị gán nằm ngoài mã của dự án` : ''}` : m[1]);
    } else out = out.replace(/^: /, '');
    return out.replace(/^undefined: /, '');
  }
  return note;
}
