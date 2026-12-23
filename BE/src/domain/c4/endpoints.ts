// Matches the HTTP calls a container makes to the routes server containers declare (C4-F02, probe v7 made production
// code). A call's URL is a pattern read statically ("/projects/{id}/architecture", "{BASE}/auth/me",
// "http://localhost:3001/users"): its host and port, when written, say which server it can reach; its path is compared
// with each route's segments. What is reported is a matching of declared code, never a count of requests at runtime,
// and never called accuracy (no labelled ground truth yet).
import type { TargetBasis } from "./types.js";

/** A call that sends a request, as the client analysis read it. method "?" when the method could not be read. */
export interface ClientCall {
  offset?: number;
  file: string; line: number; method: string; pattern: string; via: string; code?: string;
  /** Asks for a server-sent event stream (EventSource, Accept: text/event-stream), in this call or its wrapper. */
  sse?: boolean;
  /** Sends or reads JSON (a JSON content type or body, .json() on the response, axios), in this call or its wrapper. */
  json?: boolean;
}
/**
 * A route a server declares, with its full path (mount prefixes included) and its registration order in that server.
 * `sse` / `json`: what its own handler shows (an event-stream content type, @Sse(); res.json, a JSON content type);
 * absent when the handler could not be read.
 */
export interface ServerRoute { offset?: number; repeated?: boolean; method: string; path: string; file: string; line: number; handler?: string; order: number; sse?: boolean; json?: boolean }
/**
 * A server container: its routes; the ports its listen calls name (a literal, or the default after an environment
 * variable); the compose services built from its folder, with the name other services reach it by, the container ports
 * they declare and the ports published on the host. The listen port is the application's; a compose mapping "9000:3001"
 * publishes container port 3001 as host port 9000.
 */
export interface ServerSpec {
  container: string;
  routes: ServerRoute[];
  ports?: { port: number; fromDefault?: boolean }[];
  /** `application`: the name is the one the application gives itself (spring.application.name), which its clients find it by. */
  services?: { name: string; containerPorts: number[]; publishedPorts: number[]; application?: boolean }[];
}
/** A development proxy of a web application (vite server.proxy): requests under `prefix` go to `url`, their path
 * rewritten when `rewrite` says how ("unknown": a rewrite the analysis could not read). */
export interface DevProxy { prefix: string; url: string; rewrite?: { pattern: string; replace: string } | "unknown" }

/** The placeholder for a base URL read from the environment (import.meta.env, process.env): its value is never read. */
export const BASE = "{BASE}";

export type MatchKind = "unique" | "specific" | "order" | "ambiguous" | "weak" | "conflict" | "external" | "unmatched" | "unresolved";

/**
 * Where a call is sent, as far as its URL says. explicit: a host written in the call; proxy: a relative path the web
 * application's development proxy forwards; default-url: the default written after an environment variable (the
 * variable may override it); configured: a base URL from the environment, value not read; relative: a path only.
 */
export type TargetFitKind = "explicit" | "proxy" | "default-url" | "configured" | "relative";
/** agrees: the server listens on that port or is known by that host; unverified: the call names a host or port the
 * analysis cannot tie to the server (its port was not read, a public default host); none: the call names no host;
 * differs: the call names another server's port or host. */
export type TargetAgreement = "agrees" | "unverified" | "none" | "differs";
/** What an agreement rests on: the listen call's literal port or its default after an environment variable, a compose
 * service's container port or published host port, or the compose service name alone. */
export type AgreementBasis = TargetBasis;

export interface CallMatch {
  call: ClientCall;
  /** The call's path as matched ("/api/projects/:p/architecture"), when it could be read. */
  path?: string;
  kind: MatchKind;
  /** The server container the call reaches, when one (and only one) declares a fitting route. */
  container?: string;
  /** The route the request reaches (unique, specific, order). */
  route?: ServerRoute;
  /** Every route that fits, when more than one or when none could be picked ("GET /api/x (api-be)"). */
  candidates?: string[];
  /** The server containers the candidates belong to. */
  candidateServers?: string[];
  /** The rule that picked the route, or why none was picked. */
  rule?: "literal-over-placeholder" | "registration-order" | "method-differs" | "placeholder-on-literal" | "several-servers"
    | "port-differs" | "host-differs" | "external-host" | "self-call" | "no-literal-segment" | "relative-url-outside-browser"
    | "proxy-rewrite-not-read";
  /** A static route registered after the parameter route that wins: it never receives this request. */
  shadowed?: boolean;
  target: { fit: TargetFitKind; host?: string; port?: number; agreement: TargetAgreement; basis?: AgreementBasis; rewritten?: string };
}

/** `portImplied`: no port written, the scheme's (80, 443) assumed. `rewritten`: the path after a proxy rewrite. */
export interface CallTarget { segs: string[] | null; fit: TargetFitKind; host?: string; port?: number; portImplied?: boolean; rewritten?: string; rewriteUnknown?: boolean }

const LOOPBACK = new Set(["localhost", "127.0.0.1", "0.0.0.0", "[::1]", "::1", "host.docker.internal"]);
export const isLoopback = (host: string) => LOOPBACK.has(host);

/** "http://Host:3001/api" -> { host: "host", port: 3001, path: "/api" }; a template placeholder in the port leaves it unknown. */
function origin(url: string): { host: string; port?: number; portImplied?: boolean; path: string } | null {
  const m = url.match(/^(https?|wss?):\/\/([^/:?#{}]+|\[[^\]]+\])(?::(\d+|\{[^}]*\}))?(.*)$/i);
  if (!m) return null;
  const port = m[3] && /^\d+$/.test(m[3]) ? Number(m[3]) : m[3] ? undefined : /^(https|wss)$/i.test(m[1]) ? 443 : 80;
  return { host: m[2].toLowerCase(), ...(port !== undefined ? { port } : {}), ...(!m[3] ? { portImplied: true } : {}), path: m[4] || "" };
}
const hostOf = (o: { host: string; port?: number; portImplied?: boolean }) => ({ host: o.host, ...(o.port !== undefined ? { port: o.port } : {}), ...(o.portImplied ? { portImplied: true } : {}) });

/** A proxy's path rewrite applied to a path ("/api/users" with ^/api -> "" gives "/users"); null when it cannot be applied. */
function rewrite(path: string, r: { pattern: string; replace: string }): string | null {
  if (r.pattern.length > 200) return null;
  try { const out = path.replace(new RegExp(r.pattern), r.replace); return out.startsWith("/") ? out : `/${out}`; } catch { return null; }
}

const segmentsOf = (path: string): string[] | null => {
  if (!path.startsWith("/")) return null;
  let p = path.split("?")[0].split("#")[0];
  // A placeholder glued to the end of a segment is a query suffix (`/overview${query}`).
  p = p.replace(/([^/{}])(\{[^{}]*\}|\*)$/, "$1");
  return p.split("/").filter(Boolean).map(s => (s.startsWith(":") || s.includes("{") ? ":p" : s));
};

/**
 * Reads where a call goes: its path segments (":p" for a placeholder; null when no path can be read: an unknown base,
 * a bare variable) and the host and port it names. `basePath`: the path a client's wrappers put after an environment
 * base URL; `proxies`: the development proxy of a web application.
 */
export function readCallTarget(pattern: string, basePath: string | null, proxies: DevProxy[] = []): CallTarget {
  let p = pattern;
  // An unresolved identifier in front of the path (`${API_URL}/comments`) is a base URL that could not be folded.
  if (/^\{[A-Za-z_$][\w$.]*\}\//.test(p) && !p.startsWith(BASE)) p = BASE + p.replace(/^\{[^}]*\}/, "");
  if (p.startsWith(BASE)) {
    const fallback = p.slice(BASE.length).match(/^\(([^)]*)\)/);
    const rest = fallback ? p.slice(BASE.length + fallback[0].length) : p.slice(BASE.length);
    const def = fallback ? origin(fallback[1]) : null;
    // The default written after the variable names a host: kept as a hint (the variable may override it). A public
    // host may be this repository's own deployment, so it is never taken for another system.
    if (def) return { segs: segmentsOf((def.path.replace(/\/$/, "") || "") + rest || "/"), fit: "default-url", ...hostOf(def) };
    const path = (fallback ? fallback[1] : basePath ?? "") + rest;
    return { segs: segmentsOf(path), fit: "configured" };
  }
  const o = origin(p);
  if (o) return { segs: segmentsOf(o.path || "/"), fit: "explicit", ...hostOf(o) };
  const proxy = proxies.filter(x => p === x.prefix || p.startsWith(x.prefix.endsWith("/") ? x.prefix : `${x.prefix}/`) || p.startsWith(`${x.prefix}?`))
    .sort((a, b) => b.prefix.length - a.prefix.length)[0];
  const po = proxy ? origin(proxy.url) : null;
  if (proxy && po) {
    if (proxy.rewrite === "unknown") return { segs: segmentsOf(p), fit: "proxy", ...hostOf(po), rewriteUnknown: true };
    // The proxy's target URL may carry a path of its own ("http://localhost:4000/v1"), put before the forwarded path.
    const forwarded = proxy.rewrite ? rewrite(p, proxy.rewrite) : p;
    if (forwarded === null) return { segs: segmentsOf(p), fit: "proxy", ...hostOf(po), rewriteUnknown: true };
    const full = (po.path.replace(/\/$/, "") || "") + forwarded;
    return { segs: segmentsOf(full), fit: "proxy", ...hostOf(po), ...(full !== p ? { rewritten: full } : {}) };
  }
  // No path to read: a base that could not be folded (`${url}`, a call result) is configured elsewhere.
  return { segs: segmentsOf(p), fit: p.startsWith("/") ? "relative" : "configured" };
}

/** The call's path segments, or null when no path can be read (kept for callers that need the path only). */
export const normalizeCall = (pattern: string, basePath: string | null) => readCallTarget(pattern, basePath).segs;

export const routeSegments = (path: string) => path.split("/").filter(Boolean).map(s => (s.startsWith(":") ? ":p" : s === "*" ? "*" : s));

const fits = (a: string[], b: string[]) => a.length === b.length && a.every((s, i) => s === b[i] || s === ":p" || b[i] === ":p" || s === "*" || b[i] === "*");
/** A route the call fits only where one of its placeholders lands on a literal of the route (its value cannot be known). */
const weakFit = (segs: string[], r: ServerRoute) => routeSegments(r.path).some((t, i) => (segs[i] === ":p" || segs[i] === "*") && t !== ":p" && t !== "*");

/**
 * Picks among the routes of one server that fit a call. Express sends a request to the first registered route whose
 * method and path match; before that, a route whose segments match by kind (literal to literal, placeholder to
 * parameter) is preferred to one where a client placeholder lands on a route literal. A call that fits only such
 * routes is weak: a candidate, never a match.
 */
function resolve(segs: string[], cand: ServerRoute[]): Pick<CallMatch, "kind" | "route" | "rule" | "shadowed"> {
  const strong = cand.filter(r => !weakFit(segs, r));
  if (!strong.length) return { kind: "weak", rule: "placeholder-on-literal" };
  if (cand.length === 1) return { kind: "unique", route: cand[0] };
  if (new Set(strong.map(r => r.method)).size > 1) return { kind: "ambiguous", rule: "method-differs" };
  if (strong.length === 1) return { kind: "specific", route: strong[0], rule: "literal-over-placeholder" };
  const ordered = [...strong].sort((a, b) => a.order - b.order);
  const pick = ordered[0];
  const pickSegs = routeSegments(pick.path);
  const shadowed = ordered.slice(1).some(r => routeSegments(r.path).every((t, i) => t === segs[i]) && pickSegs.some((t, i) => t === ":p" && segs[i] !== ":p"));
  return { kind: "order", route: pick, rule: "registration-order", ...(shadowed ? { shadowed } : {}) };
}

const label = (r: ServerRoute, container: string, many: boolean) => `${r.method} ${r.path}${many ? ` (${container})` : ""}`;

export interface MatchOptions {
  /** The container making the calls: its own routes are not a target (a call to itself is reported as such). */
  self?: string;
  /** Whether the calls run in a browser: elsewhere a relative URL names no server. */
  browser?: boolean;
  proxies?: DevProxy[];
}

/**
 * Matches every call against the routes of every server container. The host and port a call names come first: a host
 * no container is known by is outside the repository (external); a port another server listens on is a conflict, not
 * a match. A call whose fitting routes sit in more than one server, with nothing in the call to choose, is ambiguous.
 */
export function matchCalls(calls: ClientCall[], servers: ServerSpec[], basePath: string | null, options: MatchOptions = {}): CallMatch[] {
  const browser = options.browser ?? true;
  const others = servers.filter(s => s.container !== options.self);
  const self = servers.find(s => s.container === options.self);
  const many = others.length > 1;
  return calls.map((call): CallMatch => {
    const t = readCallTarget(call.pattern, basePath, browser ? options.proxies : []);
    const target: CallMatch["target"] = { fit: t.fit, ...(t.host ? { host: t.host } : {}), ...(t.port !== undefined ? { port: t.port } : {}), agreement: "none", ...(t.rewritten ? { rewritten: t.rewritten } : {}) };
    if (!t.segs) return { call, kind: "unresolved", target };
    const path = `/${t.segs.join("/")}`;
    if (t.fit === "relative" && !browser) return { call, path, kind: "unresolved", rule: "relative-url-outside-browser", target };
    if (t.rewriteUnknown) return { call, path, kind: "unresolved", rule: "proxy-rewrite-not-read", target };
    if (t.segs.length && t.segs.every(s => s === ":p" || s === "*")) return { call, path, kind: "unresolved", rule: "no-literal-segment", target };

    // Which servers the host and port point to. A host written in the call that no container is known by is outside
    // the repository; a host that is only a default (after an environment variable) or a proxy's target may be this
    // repository's own deployment: it is unverified, never external.
    const named = t.host !== undefined && t.fit !== "configured";
    const local = named && isLoopback(t.host!);
    const serviceOf = (s: ServerSpec) => (named && !local ? s.services?.find(x => x.name === t.host) : undefined);
    if (t.fit === "explicit" && !local && !servers.some(s => serviceOf(s))) return { call, path, kind: "external", rule: "external-host", target };
    const agreementOf = (s: ServerSpec): { agreement: TargetAgreement; basis?: AgreementBasis } => {
      if (!named) return { agreement: "none" };
      const listen = s.ports ?? [];
      const listenBasis = (port: number): AgreementBasis => (listen.find(p => p.port === port)?.fromDefault ? "listen-default" : "listen-literal");
      if (!local) {
        const svc = serviceOf(s);
        if (!svc) return { agreement: servers.some(x => serviceOf(x)) ? "differs" : "unverified" };
        // http://orders: found by the application's own name through a registry, whatever port it listens on.
        if (svc.application && t.portImplied) return { agreement: "agrees", basis: "application-name" };
        // Inside the compose network a service is reached on its container port: the application's listen port or
        // a container port the compose file declares. No port written (80/443 assumed) is never a contradiction.
        if (t.port === undefined) return { agreement: "unverified", basis: "compose-service-name" };
        if (svc.containerPorts.includes(t.port)) return { agreement: "agrees", basis: "compose-container-port" };
        if (listen.some(p => p.port === t.port)) return { agreement: "agrees", basis: listenBasis(t.port) };
        if (t.portImplied || (!svc.containerPorts.length && !listen.length)) return { agreement: "unverified", basis: "compose-service-name" };
        return { agreement: "differs" };
      }
      // On the host: the application's own port when run directly, or a port compose publishes for it.
      if (t.port === undefined) return { agreement: "unverified" };
      if (listen.some(p => p.port === t.port)) return { agreement: "agrees", basis: listenBasis(t.port) };
      const published = (s.services ?? []).flatMap(x => x.publishedPorts);
      if (published.includes(t.port)) return { agreement: "agrees", basis: "compose-published-port" };
      return { agreement: listen.length || published.length ? "differs" : "unverified" };
    };
    const fitting = (s: ServerSpec) => s.routes.filter(r => (call.method === "?" || r.method === call.method) && fits(t.segs!, routeSegments(r.path)));
    if (self && named && agreementOf(self).agreement === "agrees" && fitting(self).length) return { call, path, kind: "unmatched", rule: "self-call", target: { ...target, ...agreementOf(self) } };

    const byServer = others.map(s => ({ container: s.container, cand: fitting(s), ...agreementOf(s) })).filter(s => s.cand.length);
    if (!byServer.length) {
      // The application is named, though none of the routes read fits: which server it calls is known.
      const app = others.filter(s => serviceOf(s)?.application);
      return { call, path, kind: "unmatched", ...(app.length === 1 ? { candidateServers: [app[0].container] } : {}), target: app.length === 1 ? { ...target, ...agreementOf(app[0]) } : target };
    }
    const agreeing = byServer.filter(s => s.agreement === "agrees");
    const open = byServer.filter(s => s.agreement === "unverified" || s.agreement === "none");
    const pool = agreeing.length ? agreeing : open;
    const labelsOf = (xs: typeof byServer) => ({ candidates: xs.flatMap(s => s.cand.map(r => label(r, s.container, many))), candidateServers: xs.map(s => s.container) });
    if (!pool.length) return { call, path, kind: "conflict", rule: local || byServer.some(s => others.find(o => o.container === s.container)?.services?.some(x => x.name === t.host)) ? "port-differs" : "host-differs", ...labelsOf(byServer), target: { ...target, agreement: "differs" } };
    // A server where the call fits by kind (literal to literal) is preferred to one where it fits only weakly.
    const strongPool = pool.filter(s => s.cand.some(r => !weakFit(t.segs!, r)));
    const chosen = strongPool.length ? strongPool : pool;
    if (chosen.length > 1) return { call, path, kind: "ambiguous", rule: "several-servers", ...labelsOf(chosen), target };
    const { container, cand, agreement, basis } = chosen[0];
    const fit = { ...target, agreement, ...(basis ? { basis } : {}) };
    const r = resolve(t.segs, cand);
    const withCandidates = cand.length > 1 || r.kind === "weak" || pool.length > 1 ? labelsOf(pool.length > 1 ? pool : chosen) : {};
    if (r.kind === "weak" || r.kind === "ambiguous") return { call, path, ...r, ...withCandidates, target: fit };
    // Other servers fit only weakly: this one is picked by the literal-over-placeholder rule, not because it is alone.
    const picked = pool.length > 1 && r.kind === "unique" ? { kind: "specific" as const, rule: "literal-over-placeholder" as const } : {};
    return { call, path, container, ...r, ...picked, ...withCandidates, target: fit };
  });
}

/** The path of a base URL's default ("http://localhost:4000/api" -> "/api", "/api" -> "/api"), or null. */
export function fallbackPath(text: string): string | null {
  const o = origin(text);
  if (o) return o.path.replace(/\/$/, "");
  return text.startsWith("/") ? text.replace(/\/$/, "") : null;
}
