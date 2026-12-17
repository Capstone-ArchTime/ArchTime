// Matches the HTTP calls a client container makes to the routes server containers declare (C4-F02, probe v7 made
// production code). A call's URL is a pattern read statically ("/projects/{id}/architecture", "{BASE}/auth/me"): it
// is normalised to path segments and compared with each route's segments. What is reported is a matching of declared
// code, never a count of requests at runtime, and never called accuracy (no labelled ground truth yet).

/** A call that sends a request, as the client analysis read it. method "?" when the method could not be read. */
export interface ClientCall { file: string; line: number; method: string; pattern: string; via: string; code?: string }
/** A route a server declares, with its full path (mount prefixes included) and its registration order in that server. */
export interface ServerRoute { method: string; path: string; file: string; line: number; handler?: string; order: number }

/** The placeholder for a base URL read from the environment (import.meta.env, process.env): its value is never read. */
export const BASE = "{BASE}";

export type MatchKind = "unique" | "specific" | "order" | "ambiguous" | "unmatched" | "unresolved";

export interface CallMatch {
  call: ClientCall;
  /** The call's path as matched ("/api/projects/:p/architecture"), when it could be read. */
  path?: string;
  kind: MatchKind;
  /** The server container the call reaches, when one (and only one) declares a fitting route. */
  container?: string;
  /** The route the request reaches (unique, specific, order). */
  route?: ServerRoute;
  /** Every route that fits, when more than one ("GET /api/x (api-be)"). */
  candidates?: string[];
  /** The rule that picked the route, or why none was picked. */
  rule?: "literal-over-placeholder" | "registration-order" | "method-differs" | "placeholder-on-literal" | "several-servers";
  /** A static route registered after the parameter route that wins: it never receives this request. */
  shadowed?: boolean;
}

/** The call's path segments ("p" for a placeholder), or null when no path can be read (an unknown base, a bare variable). */
export function normalizeCall(pattern: string, basePath: string | null): string[] | null {
  let p = pattern;
  // An unresolved identifier in front of the path (`${API_URL}/comments`) is a base URL that could not be folded.
  if (/^\{[A-Za-z_$][\w$.]*\}\//.test(p) && !p.startsWith(BASE)) p = BASE + p.replace(/^\{[^}]*\}/, "");
  if (p.startsWith(BASE)) { p = p.slice(BASE.length).replace(/^\([^)]*\)/, ""); p = (basePath ?? "") + p; }
  p = p.replace(/^https?:\/\/[^/]+/, "");
  if (!p.startsWith("/")) return null;
  p = p.split("?")[0].split("#")[0];
  // A placeholder glued to the end of a segment is a query suffix (`/overview${query}`).
  p = p.replace(/([^/{}])(\{[^{}]*\}|\*)$/, "$1");
  return p.split("/").filter(Boolean).map(s => (s.startsWith(":") || s.includes("{") ? ":p" : s));
}

export const routeSegments = (path: string) => path.split("/").filter(Boolean).map(s => (s.startsWith(":") ? ":p" : s === "*" ? "*" : s));

const fits = (a: string[], b: string[]) => a.length === b.length && a.every((s, i) => s === b[i] || s === ":p" || b[i] === ":p" || s === "*" || b[i] === "*");

/**
 * Picks among the routes of one server that fit a call. Express sends a request to the first registered route whose
 * method and path match; before that, a route whose segments match by kind (literal to literal, placeholder to
 * parameter) is preferred to one where a client placeholder lands on a route literal (its value cannot be known).
 */
function resolve(segs: string[], cand: ServerRoute[]): Pick<CallMatch, "kind" | "route" | "rule" | "shadowed"> {
  if (cand.length === 1) return { kind: "unique", route: cand[0] };
  const weak = (r: ServerRoute) => routeSegments(r.path).some((t, i) => (segs[i] === ":p" || segs[i] === "*") && t !== ":p" && t !== "*");
  const strong = cand.filter(r => !weak(r));
  const pool = strong.length ? strong : cand;
  if (new Set(pool.map(r => r.method)).size > 1) return { kind: "ambiguous", rule: "method-differs" };
  if (pool.length === 1) return { kind: "specific", route: pool[0], rule: "literal-over-placeholder" };
  if (!strong.length) return { kind: "ambiguous", rule: "placeholder-on-literal" };
  const ordered = [...pool].sort((a, b) => a.order - b.order);
  const pick = ordered[0];
  const pickSegs = routeSegments(pick.path);
  const shadowed = ordered.slice(1).some(r => routeSegments(r.path).every((t, i) => t === segs[i]) && pickSegs.some((t, i) => t === ":p" && segs[i] !== ":p"));
  return { kind: "order", route: pick, rule: "registration-order", ...(shadowed ? { shadowed } : {}) };
}

const label = (r: ServerRoute, container: string, many: boolean) => `${r.method} ${r.path}${many ? ` (${container})` : ""}`;

/**
 * Matches every call against the routes of every server container. A call whose fitting routes sit in more than one
 * server is ambiguous: nothing in the call says which server it reaches (a host, a base URL, a proxy would).
 */
export function matchCalls(calls: ClientCall[], servers: { container: string; routes: ServerRoute[] }[], basePath: string | null): CallMatch[] {
  const many = servers.length > 1;
  return calls.map(call => {
    const segs = normalizeCall(call.pattern, basePath);
    if (!segs) return { call, kind: "unresolved" as const };
    const path = `/${segs.join("/")}`;
    const byServer = servers
      .map(s => ({ container: s.container, cand: s.routes.filter(r => (call.method === "?" || r.method === call.method) && fits(segs, routeSegments(r.path))) }))
      .filter(s => s.cand.length);
    if (!byServer.length) return { call, path, kind: "unmatched" as const };
    const candidates = byServer.flatMap(s => s.cand.map(r => label(r, s.container, many)));
    if (byServer.length > 1) return { call, path, kind: "ambiguous" as const, rule: "several-servers" as const, candidates };
    const { container, cand } = byServer[0];
    const r = resolve(segs, cand);
    return { call, path, container, ...r, ...(cand.length > 1 ? { candidates } : {}) };
  });
}
