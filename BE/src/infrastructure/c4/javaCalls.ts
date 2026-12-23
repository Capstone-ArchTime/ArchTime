// The HTTP calls Java and Kotlin code makes, read from the source text: Spring's RestTemplate, WebClient and RestClient,
// declared clients (OpenFeign, @HttpExchange, Retrofit), java.net.http, HttpURLConnection, OkHttp, Apache HttpClient and
// Ktor's client. A URL is folded from literals, constants, fields and local variables; what is not written in the code is
// a placeholder, and a base URL that comes from configuration is marked as such. Nothing is run.
import type { ClientCall } from "../../domain/c4/endpoints.js";
import type { JavaFacts, RepositoryFacts } from "../../domain/c4/types.js";
import { jvmText } from "../services/javaDependencies.js";
import { constantsOf, join, stringsOf } from "./javaRoutes.js";
import { attributes, parseJvm, partsOf, typeName, type JvmField, type JvmFile, type JvmMethod, type JvmType, type Span } from "./javaSyntax.js";

const BASE = "{BASE}";
const VERB = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/;
/** Only files that name one of these clients are parsed. */
const MENTIONS = /RestTemplate|RestOperations|WebClient|RestClient|FeignClient|HttpExchange|java\.net\.http|okhttp3|retrofit2|openConnection|org\.apache\.(http|hc)\b|io\.ktor\.client|springframework\.cloud\.gateway/;

const escape = (name: string) => name.replace(/\$/g, "\\$");
/** The innermost type and method around an offset. */
export function placeOf(f: JvmFile, at: number): { type?: JvmType; method?: JvmMethod } {
  const inside = (s: Span | null) => !!s && s[0] <= at && at < s[1];
  const type = f.all.filter(t => inside(t.body)).sort((a, b) => b.body[0] - a.body[0])[0];
  const method = [...f.functions, ...(type?.methods ?? [])].filter(m => inside(m.body)).sort((a, b) => b.body![0] - a.body![0])[0];
  return { ...(type ? { type } : {}), ...(method ? { method } : {}) };
}

/** Local variables of a body, by name: the type written, and the expression given (null when it is given more than once). */
export function localsOf(f: JvmFile, body: Span): Map<string, { type: string; init: Span | null; at: number }> {
  const out = new Map<string, { type: string; init: Span | null; at: number }>();
  const code = f.code.slice(...body);
  const endOf = (from: number) => {
    for (let i = from; i < body[1]; i++) {
      const c = f.code[i];
      if (c === "(" || c === "[" || c === "{") { i = f.closing.get(i) ?? body[1]; continue; }
      if (c === ";" || c === ")" || c === "}") return i;
      if (f.kotlin && c === "\n") { const next = /^\s*(\S{0,2})/.exec(f.code.slice(i, Math.min(body[1], i + 400)))![1]; if (!/^(\.|\?[.:]|\+|&&|\|\|)/.test(next)) return i; }
    }
    return body[1];
  };
  const add = (name: string, type: string, eq: number | null, at: number) => {
    const init: Span | null = eq === null ? null : [eq + 1, endOf(eq + 1)];
    if (out.has(name)) { out.get(name)!.init = null; return; }
    out.set(name, { type, init, at });
  };
  if (f.kotlin) for (const m of code.matchAll(/\b(?:val|var)\s+([\w$]+)\s*(?::\s*([\w$.]+(?:<[^=;{}()]*>)?\??))?\s*(=(?!=)|\bby\b|\bin\b)?/g)) add(m[1], m[2] ?? "", m[3] === "=" ? body[0] + m.index + m[0].length - 1 : null, body[0] + m.index);
  else for (const m of code.matchAll(/(?<![\w$.])(?!(?:return|throw|new|else|case|package|import|instanceof|assert|yield)\b)([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:\s*<[\w$.<>?,\s&[\]]*>)?(?:\s*\[\s*\])*)\s+([A-Za-z_$][\w$]*)\s*(=(?!=)|(?=[;:)]))/g)) add(m[2], m[1], m[3] ? body[0] + m.index + m[0].length - 1 : null, body[0] + m.index);
  for (const [name, v] of out) {
    // Given again later: which value a use sees is not known.
    if (v.init && new RegExp(`(?<![\\w$.])${escape(name)}\\s*\\+?=(?!=)`).test(f.code.slice(v.init[1], body[1]))) v.init = null;
  }
  return out;
}

export interface GatewayTarget { file: string; line: number; code: string; host: string; port?: number; paths: string[] }

/** Reads the calls of any set of files; the files are parsed once. */
export function javaCallReader(facts: RepositoryFacts, java: JavaFacts, texts: Map<string, string>) {
  const parsed = new Map<string, JvmFile | null>();
  const parse = (file: string) => {
    let f = parsed.get(file);
    if (f === undefined) { const text = texts.get(file); f = text !== undefined && MENTIONS.test(text) ? parseJvm(file, text) : null; parsed.set(file, f); }
    return f;
  };
  let constants: Map<string, string> | undefined;
  const known = () => (constants ??= constantsOf(new Map([...java.files.keys()].filter(f => texts.has(f)).map(f => [f, jvmText(f, texts.get(f)!)])), java));
  // A key two modules give different values names nothing.
  const configured = new Map<string, string | undefined>();
  for (const u of java.config.flatMap(c => c.urls ?? [])) configured.set(u.key, configured.has(u.key) && configured.get(u.key) !== u.url ? undefined : u.url);

  /** "${orders.url:http://localhost:8081}" -> the base URL marked as configured, with its default when one is written. */
  const property = (text: string): string => text.replace(/\\?\$\{([^${}:]+)(?::([^{}]*))?\}/g, (_, key: string, otherwise?: string) => {
    const value = otherwise || configured.get(key.trim());
    return value && /^https?:\/\/[^()\s]+$/.test(value) ? `${BASE}(${value.replace(/\/$/, "")})` : value && !/[()\s]/.test(value) && otherwise ? value : BASE;
  });

  const fieldOf = (f: JvmFile, type: JvmType | undefined, name: string): { field: JvmField; type: JvmType } | undefined => {
    for (let t = type; t; t = t.outer) {
      const field = t.fields.find(x => x.name === name) ?? t.types.find(x => x.name === "Companion")?.fields.find(x => x.name === name);
      if (field) return { field, type: t };
    }
    return undefined;
  };
  const valueOf = (f: JvmFile, marks: JvmField["annotations"]): string | undefined => {
    const v = marks.find(a => a.name === "Value");
    const text = v ? attributes(f.code, f.text, v.args).get("value")?.match(/^"((?:\\.|[^"\\])*)"$/)?.[1] : undefined;
    return text !== undefined && /\$\{/.test(text) ? property(text) : undefined;
  };

  /** A URL expression as a pattern; "*" for one that cannot be read. */
  const urlOf = (f: JvmFile, span: Span, depth = 0): string => {
    let [from, to] = span;
    while (from < to && /\s/.test(f.text[from])) from++;
    while (to > from && /\s/.test(f.text[to - 1])) to--;
    if (from >= to || depth > 8) return "*";
    const code = f.code.slice(from, to), text = f.text.slice(from, to);
    if (code[0] === "(" && f.closing.get(from) === to - 1) return urlOf(f, [from + 1, to - 1], depth + 1);
    // a + b + c
    const parts: Span[] = [];
    let start = from;
    for (let i = from; i < to; i++) { const c = f.code[i]; if (c === "(" || c === "[" || c === "{") i = f.closing.get(i) ?? to; else if (c === "+") { parts.push([start, i]); start = i + 1; } }
    if (parts.length) return [...parts, [start, to] as Span].map(p => urlOf(f, p, depth + 1)).map((x, i, all) => (x !== "*" ? x : i === 0 && all[1]?.startsWith("/") ? BASE : i === 0 ? "*" : "{p}")).join("");
    if (!code.trim()) {
      const raw = /^"""([\s\S]*)"""$/.exec(text)?.[1] ?? /^"((?:\\.|[^"\\]|\$\{[^}]*\})*)"$/.exec(text)?.[1];
      if (raw === undefined) return "*";
      if (!f.kotlin) return raw.trim();
      return raw.replace(/(?<!\\)\$(?:\{([^{}]*)\}|([A-Za-z_]\w*))/g, (_, a: string | undefined, b: string | undefined, at: number) => {
        const name = (a ?? b)!.trim();
        const read = /^[\w$.]+$/.test(name) ? nameValue(f, name, from, depth + 1) : undefined;
        return read ?? (at === 0 ? BASE : `{${/^[\w$.]+$/.test(name) ? name.split(".").pop() : "p"}}`);
      }).trim();
    }
    const inner = (open: number, i = 0): Span | undefined => partsOf(f.code, [open + 1, f.closing.get(open) ?? to], f.text)[i];
    const wrapped = /^(?:new\s+)?(?:[\w.]+\.)?(?:URI|URL|Url|HttpUrl|GenericUrl)(?:\s*\.\s*(?:create|parse|get))?\s*\(/.exec(code);
    if (wrapped) { const arg = inner(from + wrapped[0].length - 1); return arg ? urlOf(f, arg, depth + 1) : "*"; }
    const format = /^String\s*\.\s*format\s*\(/.exec(code);
    if (format) { const arg = inner(from + format[0].length - 1); return arg ? urlOf(f, arg, depth + 1).replace(/%[-#+ 0,(\d.$]*[a-zA-Z]/g, "{p}") : "*"; }
    const formatted = /^\s*\.\s*(?:formatted|format)\s*\(/.exec(code.replace(/^\s+/, " "));
    if (formatted) { const dot = f.code.indexOf(".", from); return urlOf(f, [from, dot], depth + 1).replace(/%[-#+ 0,(\d.$]*[a-zA-Z]/g, "{p}"); }
    // A builder: its base, then every path it adds. In a client's uri(b -> b.path("/x").build()) the base is the client's.
    if (/\b(?:Uri\w*Builder|DefaultUriBuilderFactory)\b|^\(?\s*[\w$]+\s*\)?\s*->|^\{/.test(code)) {
      let out = "", read = false;
      for (const m of code.matchAll(/\b(fromHttpUrl|fromUriString|fromUri|fromPath|host|path|pathSegment|replacePath)\s*\(/g)) {
        const open = from + m.index + m[0].length - 1;
        const args = partsOf(f.code, [open + 1, f.closing.get(open) ?? to], f.text).map(a => urlOf(f, a, depth + 1));
        if (!args.length) continue;
        read = true;
        const piece = args.map(a => (a === "*" ? (out ? "{p}" : BASE) : a));
        out += m[1] === "host" ? `http://${piece[0]}` : m[1] === "pathSegment" ? piece.map(p => `/${p}`).join("") : out && !out.endsWith("/") && !piece[0].startsWith("/") ? `/${piece[0]}` : piece[0];
      }
      return read ? out : "*";
    }
    const trimmed = /^([\s\S]*?)\s*\.\s*(?:toString|toUri|toUriString|toASCIIString|trim|strip)\s*\(\s*\)$/.exec(code);
    if (trimmed) return urlOf(f, [from, from + trimmed[1].length], depth + 1);
    const setting = /\b(?:getProperty|getenv|getRequiredProperty)\s*\(/.exec(code);
    if (setting) { const second = inner(from + setting.index + setting[0].length - 1, 1); const d = second ? urlOf(f, second, depth + 1) : ""; return /^https?:\/\/[^()\s]+$/.test(d) ? `${BASE}(${d.replace(/\/$/, "")})` : BASE; }
    if (/^[\w$]+(?:\s*\.\s*[\w$]+)*$/.test(code)) return nameValue(f, code.replace(/\s+/g, ""), from, depth + 1) ?? `{${code.split(".").pop()!.trim()}}`;
    return "*";
  };
  /** What a name holds where it is used: a local variable, a field, a property of the configuration, a constant. */
  const nameValue = (f: JvmFile, name: string, at: number, depth: number): string | undefined => {
    if (depth > 8) return undefined;
    const { type, method } = placeOf(f, at);
    const simple = name.replace(/^this\./, "");
    if (!simple.includes(".")) {
      if (simple === name && method) {
        const local = localsOf(f, method.body!).get(simple);
        if (local && local.at < at) return local.init && !(local.init[0] <= at && at < local.init[1]) ? urlOf(f, local.init, depth) : undefined;
        if (method.params.some(p => p.name === simple)) return undefined;
      }
      const found = fieldOf(f, type, simple);
      if (found) {
        const direct = valueOf(f, found.field.annotations);
        if (direct) return direct;
        if (found.field.init) return urlOf(f, found.field.init, depth);
        // Given in the constructor: this.url = url, the parameter taken from the configuration.
        for (const c of found.type.methods.filter(m => m.constructor === true && m.body)) {
          const given = new RegExp(`\\bthis\\s*\\.\\s*${escape(simple)}\\s*=\\s*([\\w$]+)\\s*;`).exec(f.code.slice(...c.body!))?.[1];
          const value = given ? valueOf(f, c.params.find(p => p.name === given)?.annotations ?? []) : undefined;
          if (value) return value;
        }
        return BASE;
      }
    }
    const [read] = stringsOf(simple, type?.name ?? "*", known());
    return read ?? undefined;
  };

  const typeOfName = (f: JvmFile, name: string, at: number): string | undefined => {
    const { type, method } = placeOf(f, at);
    const local = method ? localsOf(f, method.body!).get(name) : undefined;
    const written = local?.type || (local?.init ? /^\s*(?:new\s+)?([A-Z][\w$]*)\b/.exec(f.code.slice(...local.init))?.[1] : undefined);
    const t = written ?? method?.params.find(p => p.name === name)?.type ?? fieldOf(f, type, name)?.field.type;
    return t ? typeName(t).name : undefined;
  };

  /** The base URLs clients are built with in a file: WebClient.create("..."), .baseUrl("..."), .rootUri("..."). */
  const basesIn = (f: JvmFile): string[] => [...f.code.matchAll(/\b(?:(?:WebClient|RestClient)\s*\.\s*create|baseUrl|rootUri)\s*\(\s*(?!\))/g)].map(m => {
    const open = m.index + m[0].indexOf("(");
    const url = urlOf(f, partsOf(f.code, [open + 1, f.closing.get(open) ?? open + 1], f.text)[0] ?? [0, 0]);
    return url === "*" || /^\{(?!BASE)/.test(url) ? BASE : url.replace(/\/$/, "");
  });

  const callsOf = (files: string[]): ClientCall[] => {
    const read = files.map(parse).filter((f): f is JvmFile => !!f);
    const bases = new Map(read.map(f => [f, [...new Set(basesIn(f))]]));
    const spring = [...new Set(read.filter(f => /WebClient|RestClient|RestTemplate/.test(f.code)).flatMap(f => bases.get(f)!))];
    const retrofit = [...new Set(read.filter(f => /\bRetrofit\b/.test(f.code)).flatMap(f => bases.get(f)!))];
    const calls: ClientCall[] = [];
    for (const f of read) {
      const has = (re: RegExp) => f.imports.some(i => re.test(i.wildcard ? `${i.name}.*` : i.name));
      const lines = f.text.split("\n");
      const add = (at: number, method: string, pattern: string, via: string) => { const line = f.lineAt(at); calls.push({ offset: at, file: f.file, line, method, pattern, via, code: (lines[line - 1] ?? "").trim() }); };
      const args = (open: number) => partsOf(f.code, [open + 1, f.closing.get(open) ?? open + 1], f.text);
      /** A path on its own goes after the client's base URL: the only one built in this file, else in the container. */
      const based = (url: string, all: string[]) => {
        if (url === "*" || /^(https?:|\{BASE\})/.test(url) || /^\{[^}]*\}(\/|$)/.test(url)) return url;
        const own = bases.get(f)!;
        const base = own.length === 1 ? own[0] : !own.length && all.length === 1 ? all[0] : BASE;
        return `${base}${url.startsWith("/") || url === "" ? "" : "/"}${url}`;
      };
      const verbIn = (span: Span | undefined) => { const v = span ? /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/i.exec(f.text.slice(...span))?.[1].toUpperCase() : undefined; return v ?? "?"; };

      if (/\bRest(Template|Operations)\b/.test(f.code)) for (const m of f.code.matchAll(/(?:([\w$]+)|\))\s*\.\s*((get|post|patch)For(?:Object|Entity|Location)|headForHeaders|optionsForAllow|put|delete|exchange|execute)\s*(?:<[\w$.<>?, ]*>\s*)?\(/g)) {
        const clear = /For/.test(m[2]);
        if (!clear && !/^Rest(Template|Operations)$/.test(m[1] ? typeOfName(f, m[1], m.index) ?? "" : "")) continue;
        const list = args(m.index + m[0].length - 1);
        if (!list.length) continue;
        const method = m[3]?.toUpperCase() ?? ({ headForHeaders: "HEAD", optionsForAllow: "OPTIONS", put: "PUT", delete: "DELETE" } as Record<string, string>)[m[2]] ?? verbIn(list[1]);
        add(m.index + m[0].indexOf(m[2]), method, based(urlOf(f, list[0]), spring), `RestTemplate.${m[2]}`);
      }
      if (/\b(Web|Rest)Client\b/.test(f.code)) for (const m of f.code.matchAll(/\.\s*(?:(get|post|put|patch|delete|head|options)\s*\(\s*\)|method\s*\(\s*([\w$.]+)\s*\))\s*\.\s*uri\s*(?=[({])/g)) {
        const open = m.index + m[0].length;
        const arg: Span | undefined = f.code[open] === "{" ? [open, (f.closing.get(open) ?? open) + 1] : args(open)[0];
        if (!arg) continue;
        const verb = m[1]?.toUpperCase() ?? m[2].split(".").pop()!.toUpperCase();
        add(m.index + m[0].search(/\w/), VERB.test(verb) ? verb : "?", based(urlOf(f, arg), spring), /\bWebClient\b/.test(f.code) ? "WebClient" : "RestClient");
      }
      if (has(/^java\.net\.http\./)) for (const m of f.code.matchAll(/\bHttpRequest\s*\.\s*newBuilder\s*\(/g)) {
        const open = m.index + m[0].length - 1;
        const end = chainEnd(f, open);
        const chain = f.code.slice(open, end);
        const uri = /\.\s*uri\s*\(/.exec(chain);
        const arg = args(open)[0] ?? (uri ? args(open + uri.index + uri[0].length - 1)[0] : undefined);
        const named = /\.\s*method\s*\(/.exec(chain);
        const verb = /\.\s*(GET|POST|PUT|DELETE|HEAD)\s*\(/.exec(chain)?.[1] ?? (named ? verbIn(args(open + named.index + named[0].length - 1)[0]) : "GET");
        if (arg) add(m.index, verb, urlOf(f, arg), "HttpClient");
      }
      if (has(/^okhttp3\./)) for (const m of f.code.matchAll(/\bRequest\s*\.\s*Builder\s*\(\s*\)/g)) {
        const open = m.index + m[0].lastIndexOf("("), end = chainEnd(f, open), chain = f.code.slice(open, end);
        const url = /\.\s*url\s*\(/.exec(chain);
        const named = /\.\s*method\s*\(/.exec(chain);
        const verb = /\.\s*(get|post|put|patch|delete|head)\s*\(/.exec(chain)?.[1].toUpperCase() ?? (named ? verbIn(args(open + named.index + named[0].length - 1)[0]) : "GET");
        const arg = url ? args(open + url.index + url[0].length - 1)[0] : undefined;
        if (arg) add(m.index, verb, urlOf(f, arg), "OkHttp");
      }
      if (has(/^org\.apache\.(http|hc)\./)) for (const m of f.code.matchAll(/\bnew\s+Http(Get|Post|Put|Patch|Delete|Head)\s*\(/g)) { const arg = args(m.index + m[0].length - 1)[0]; if (arg) add(m.index, m[1].toUpperCase(), urlOf(f, arg), "Apache HttpClient"); }
      for (const m of f.code.matchAll(/\.\s*openConnection\s*\(/g)) {
        // new URL("...").openConnection() or url.openConnection(); the method set later in the same function.
        const before = f.code.slice(Math.max(0, m.index - 400), m.index);
        const name = /([\w$]+)\s*$/.exec(before)?.[1];
        let span: Span | undefined;
        if (name) span = [m.index - (before.length - before.lastIndexOf(name)), m.index];
        else if (/\)\s*$/.test(before)) { const close = m.index - before.length + before.lastIndexOf(")"); const open = openingOf(f, close); const made = open === undefined ? null : /(?:\bnew\s+)?(?:[\w.]+\.)?(?:URL|URI)\s*$/.exec(f.code.slice(Math.max(0, open - 60), open)); if (made) span = [open! - made[0].length, close + 1]; }
        const method = placeOf(f, m.index).method;
        const set = method ? /\bsetRequestMethod\s*\(|\brequestMethod\s*=/.exec(f.code.slice(m.index, method.body![1])) : null;
        if (span) add(m.index + m[0].indexOf("o"), set ? verbIn([m.index + set.index, m.index + set.index + set[0].length + 12]) : "GET", urlOf(f, span), "HttpURLConnection");
      }
      if (f.kotlin && has(/^io\.ktor\.client\b/)) for (const m of f.code.matchAll(/(?<![\w$.])([\w$]+)\s*\.\s*(get|post|put|patch|delete|head)\s*(?:<[\w$.<>?, ]*>\s*)?\(/g)) {
        const type = typeOfName(f, m[1], m.index);
        const arg = args(m.index + m[0].length - 1)[0];
        if (arg && (type === "HttpClient" || (!type && /client|http/i.test(m[1])))) add(m.index, m[2].toUpperCase(), based(urlOf(f, arg), []), "Ktor client");
      }

      // Clients declared as interfaces: every method is a request.
      for (const t of f.all) {
        if (t.kind !== "interface") continue;
        const attrs = (name: string) => { const a = t.annotations.find(x => x.name === name); return a ? attributes(f.code, f.text, a.args) : undefined; };
        const one = (value: string | undefined) => (value === undefined ? "" : property(stringsOf(value, t.name, known())[0] ?? "*"));
        const feign = attrs("FeignClient"), exchange = attrs("HttpExchange");
        if (feign) {
          const url = one(feign.get("url")), name = one(feign.get("name") ?? feign.get("value"));
          const root = url && url !== "*" ? (/^(https?:|\{BASE\})/.test(url) ? url : `http://${url}`) : name && name !== "*" && !name.startsWith(BASE) ? `http://${name}` : BASE;
          const prefix = [one(feign.get("path")), one(attrs("RequestMapping")?.get("value") ?? attrs("RequestMapping")?.get("path"))];
          for (const m of t.methods) for (const a of m.annotations) {
            const verb = /^(Get|Post|Put|Patch|Delete)Mapping$/.exec(a.name)?.[1].toUpperCase();
            if (!verb && a.name !== "RequestMapping") continue;
            const at = attributes(f.code, f.text, a.args);
            const path = one(at.get("value") ?? at.get("path"));
            add(a.at, verb ?? /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/.exec(at.get("method") ?? "")?.[1] ?? "GET", path === "*" ? "*" : root.replace(/\/$/, "") + join(...prefix, path), "FeignClient");
          }
        }
        for (const m of t.methods) for (const a of m.annotations) {
          const declared = /^(Get|Post|Put|Patch|Delete)Exchange$/.exec(a.name)?.[1].toUpperCase();
          const plain = /^(GET|POST|PUT|PATCH|DELETE|HEAD)$/.test(a.name) && has(/^retrofit2\.http\./) ? a.name : undefined;
          if (!declared && !plain) continue;
          const at = attributes(f.code, f.text, a.args);
          const path = one(at.get("value") ?? at.get("url"));
          if (path === "*") { add(a.at, (declared ?? plain)!, "*", plain ? "Retrofit" : "HttpExchange"); continue; }
          const head = declared ? one(exchange?.get("value") ?? exchange?.get("url")) : "";
          const whole = /^(https?:|\{BASE\})/.test(head) ? head.replace(/\/$/, "") + join(path) : join(head, path);
          add(a.at, (declared ?? plain)!, /^https?:/.test(path) ? path : based(whole, plain ? retrofit : spring), plain ? "Retrofit" : "HttpExchange");
        }
      }
    }
    return calls.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  };

  /** Where a Spring Cloud Gateway written in code sends requests: .route(r -> r.path("/x/**").uri("lb://orders")). */
  const gatewayOf = (files: string[]): GatewayTarget[] => files.map(parse).flatMap(f => {
    if (!f?.imports.some(i => i.name.startsWith("org.springframework.cloud.gateway"))) return [];
    return [...f.code.matchAll(/\.\s*uri\s*\(/g)].flatMap(m => {
      const open = m.index + m[0].length - 1;
      const to = /^(?:lb|https?):\/\/([\w.-]+)(?::(\d+))?/.exec(urlOf(f, [open + 1, f.closing.get(open) ?? open + 1]));
      if (!to) return [];
      const route = f.code.lastIndexOf("route", m.index);
      const paths = route < 0 ? [] : [...f.text.slice(route, m.index).matchAll(/\bpath\s*\(\s*"([^"]+)"/g)].map(p => p[1]);
      const line = f.lineAt(m.index + m[0].search(/\w/));
      return [{ file: f.file, line, code: (f.text.split("\n")[line - 1] ?? "").trim(), host: to[1].toLowerCase(), ...(to[2] ? { port: Number(to[2]) } : {}), paths }];
    });
  });
  return { callsOf, gatewayOf };
}

/** The end of a chain of calls that goes on after the bracket opened at `open`: a(...).b(...).c(...). */
function chainEnd(f: JvmFile, open: number): number {
  let i = (f.closing.get(open) ?? f.code.length - 1) + 1;
  for (;;) {
    const next = /^\s*\.\s*[\w$]+\s*(?:<[\w$.<>?, ]*>\s*)?\(/.exec(f.code.slice(i, i + 2000));
    if (!next) return i;
    const at = i + next[0].length - 1;
    i = (f.closing.get(at) ?? f.code.length - 1) + 1;
  }
}

const openings = new WeakMap<JvmFile, Map<number, number>>();
/** The bracket a closing one belongs to. */
export function openingOf(f: JvmFile, close: number): number | undefined {
  let map = openings.get(f);
  if (!map) openings.set(f, map = new Map([...f.closing].map(([o, c]) => [c, o])));
  return map.get(close);
}
