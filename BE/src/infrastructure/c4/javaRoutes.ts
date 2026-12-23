// The HTTP routes a Java server declares, read from the source text: Spring MVC / WebFlux controllers, JAX-RS resources,
// servlets (annotation or web.xml), and the Javalin / Spark Java calls. Paths are written as the rest of the analysis
// writes them (":id" for {id}, "*" for a wildcard). A path built from something other than literals and constants of the
// repository is counted, not guessed.
import type { ServerRoute } from "../../domain/c4/endpoints.js";
import type { JavaFacts, RepositoryFacts } from "../../domain/c4/types.js";
import { javaCode, javaText } from "../services/javaDependencies.js";

const ALL = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
type Span = [number, number];

/** The type declarations at the top of a file, and the declarations in the body of each, as spans of the code. */
function units(code: string): { header: Span; members: Span[] }[] {
  const out: { header: Span; members: Span[] }[] = [];
  let depth = 0, parens = 0, start = 0;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "(") parens++;
    else if (c === ")") parens = Math.max(0, parens - 1);
    else if (parens) continue;
    else if (c === "{") {
      if (depth === 0) { out.push({ header: [start, i], members: [] }); start = i + 1; }
      else if (depth === 1) out[out.length - 1].members.push([start, i]);
      depth++;
    } else if (c === "}") { depth = Math.max(0, depth - 1); if (depth <= 1) start = i + 1; }
    else if (c === ";" && depth <= 1) { if (depth === 1) out[out.length - 1].members.push([start, i]); start = i + 1; }
  }
  return out;
}

interface Annotation { name: string; args: Span | null; at: number; end: number }

function annotationsIn(code: string, [from, to]: Span): Annotation[] {
  const out: Annotation[] = [];
  const re = /@(?!interface\b)(?:[\w$]+\s*\.\s*)*([\w$]+)(\s*\()?/g;
  re.lastIndex = from;
  for (let m = re.exec(code); m && m.index < to; m = re.exec(code)) {
    let end = m.index + m[0].length;
    let args: Span | null = null;
    if (m[2]) {
      let depth = 1;
      const open = end;
      while (end < to && depth) { if (code[end] === "(") depth++; else if (code[end] === ")") depth--; end++; }
      args = [open, end - 1];
    }
    out.push({ name: m[1], args, at: m.index, end });
    re.lastIndex = end;
  }
  return out;
}

/** The attributes of an annotation as written; the unnamed one is "value". */
function attributes(code: string, text: string, args: Span | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!args) return out;
  let depth = 0, start = args[0];
  for (let i = args[0]; i <= args[1]; i++) {
    const c = code[i];
    if (i < args[1] && (c === "(" || c === "{")) depth++;
    else if (i < args[1] && (c === ")" || c === "}")) depth--;
    else if (i === args[1] || (c === "," && !depth)) {
      const m = text.slice(start, i).match(/^\s*(?:([\w$]+)\s*=(?!=))?([\s\S]*)$/)!;
      if (m[2].trim()) out.set(m[1] ?? "value", m[2].trim());
      start = i + 1;
    }
  }
  return out;
}

/** String constants of the repository, by "Type.NAME"; a name declared with two values is left out. */
function constantsOf(texts: Map<string, string>, java: JavaFacts): Map<string, string> {
  const out = new Map<string, string>();
  const clash = new Set<string>();
  for (const [file, text] of texts) {
    const type = java.files.get(file)?.type.split(".").pop();
    if (!type) continue;
    for (const m of text.matchAll(/\bString\s+([A-Za-z_$][\w$]*)\s*=\s*([^;]+);/g)) {
      if (!/^(?:"(?:\\.|[^"\\])*"|[\w$.\s+])+$/.test(m[2])) continue;
      const key = `${type}.${m[1]}`;
      if (out.has(key) && out.get(key) !== m[2]) clash.add(key);
      out.set(key, m[2]);
    }
  }
  for (const k of clash) out.delete(k);
  return out;
}

/** The strings an attribute holds ({"/a", BASE + "/b"}); null for one that is not made of literals and known constants. */
function stringsOf(value: string, type: string, constants: Map<string, string>, depth = 0): (string | null)[] {
  const inner = value.replace(/^\{([\s\S]*)\}$/, "$1");
  const items = inner.match(/(?:"(?:\\.|[^"\\])*"|[^",])+/g) ?? [];
  return items.map(i => i.trim()).filter(Boolean).map(item => {
    let out = "";
    for (const part of item.match(/"(?:\\.|[^"\\])*"|[^"+\s]+/g) ?? []) {
      if (part.startsWith('"')) { out += part.slice(1, -1); continue; }
      const bits = part.split(".");
      const known = constants.get(bits.length > 1 ? bits.slice(-2).join(".") : `${type}.${part}`);
      const [read] = known !== undefined && depth < 4 ? stringsOf(known, bits.length > 1 ? bits[bits.length - 2] : type, constants, depth + 1) : [null];
      if (read === null || read === undefined) return null;
      out += read;
    }
    return out;
  });
}

const join = (...parts: string[]) => `/${parts.join("/")}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1");
/** "/a/{id:\\d+}/**" -> "/a/:id/*". */
const pathOf = (path: string) => path.replace(/\{\*?([\w$]+)(?:\s*:(?:[^{}]|\{[^{}]*\})*)?\}/g, ":$1").replace(/\*{2,}/g, "*").replace(/<([\w$]+)>/g, ":$1");

type Found = Omit<ServerRoute, "order">;

export function javaRoutes(facts: RepositoryFacts, texts: Map<string, string>, files: string[]): { routes: ServerRoute[]; unmounted: number } {
  const java = facts.java;
  const mine = files.filter(f => java?.files.has(f) && texts.has(f));
  if (!java || !mine.length) return { routes: [], unmounted: 0 };
  const read = new Map(mine.map(f => [f, { code: javaCode(texts.get(f)!), text: javaText(texts.get(f)!) }]));
  const constants = constantsOf(new Map([...java.files.keys()].filter(f => texts.has(f)).map(f => [f, read.get(f)?.text ?? javaText(texts.get(f)!)])), java);
  const routes: Found[] = [];
  let unmounted = 0;
  const lineOf = (code: string, offset: number) => { let n = 1; for (let i = code.indexOf("\n"); i >= 0 && i < offset; i = code.indexOf("\n", i + 1)) n++; return n; };
  // The path prefix configured for the application that holds the file (server.servlet.context-path).
  const prefixOf = (file: string) => java.config.filter(c => c.contextPath && file.startsWith(c.file.slice(0, c.file.indexOf("src/main/")))).sort((a, b) => b.file.length - a.file.length)[0]?.contextPath ?? "";
  let applicationPath = "";

  const servletMethods = (file: string, depth = 0): { method: string; line: number; name: string; file: string }[] => {
    const code = read.get(file)?.code ?? (texts.has(file) ? javaCode(texts.get(file)!) : "");
    const own = [...code.matchAll(/\bvoid\s+(do(Get|Post|Put|Delete|Head|Options|Patch)|service)\s*\(/g)].map(m => ({ method: m[2]?.toUpperCase() ?? "*", line: lineOf(code, m.index), name: m[1], file }));
    if (own.length || depth > 4) return own;
    const parent = /\bclass\s+\w+(?:\s*<[^{]*?>)?\s+extends\s+([\w$.]+)/.exec(code)?.[1].split(".").pop();
    const next = parent ? facts.signals.get(file)?.imports.find(i => i.resolved?.endsWith(`/${parent}.java`))?.resolved : undefined;
    return next ? servletMethods(next, depth + 1) : [];
  };
  const addServlet = (file: string, pattern: string) => {
    const type = java.files.get(file)!.type.split(".").pop();
    const methods = servletMethods(file);
    if (!methods.length) { unmounted++; return; }
    for (const m of methods) for (const method of m.method === "*" ? ALL : [m.method]) {
      // The declaration is in the servlet; a method it inherits is not on one of its lines.
      const line = m.file === file ? m.line : java.files.get(file)!.servlet?.line ?? 1;
      routes.push({ method, path: join(prefixOf(file), pathOf(pattern)), file, line, handler: `${type}.${m.name}` });
    }
  };

  for (const f of mine) {
    const { code, text } = read.get(f)!;
    if (!java.files.get(f)!.jaxrs) continue;
    for (const u of units(code)) for (const a of annotationsIn(code, u.header)) if (a.name === "ApplicationPath") applicationPath = stringsOf(attributes(code, text, a.args).get("value") ?? "", java.files.get(f)!.type.split(".").pop()!, constants)[0] ?? "";
  }

  for (const f of mine) {
    const { code, text } = read.get(f)!;
    const fact = java.files.get(f)!;
    const type = fact.type.split(".").pop()!;
    const lines = (offset: number) => lineOf(code, offset);
    if (fact.controller || fact.jaxrs || fact.servlet) for (const u of units(code)) {
      const head = annotationsIn(code, u.header);
      const has = (re: RegExp) => head.some(a => re.test(a.name));
      const name = /\b(?:class|interface|record|enum)\s+([\w$]+)/.exec(code.slice(...u.header))?.[1] ?? type;
      const paths = (a: Annotation | undefined) => {
        if (!a) return [""];
        const attrs = attributes(code, text, a.args);
        const written = attrs.get("value") ?? attrs.get("path") ?? attrs.get("urlPatterns");
        return written === undefined ? [""] : stringsOf(written, type, constants);
      };
      const web = head.find(a => a.name === "WebServlet");
      if (web && fact.servlet) for (const x of paths(web)) if (x) addServlet(f, x); else unmounted++;

      const spring = !!fact.controller && has(/^(Rest)?Controller$/);
      const jaxrs = !!fact.jaxrs && has(/^Path$/);
      if (!spring && !jaxrs) continue;
      const bases = paths(head.find(a => a.name === (spring ? "RequestMapping" : "Path")));
      for (const span of u.members) {
        const marks = annotationsIn(code, span);
        if (!marks.length) continue;
        // The declaration without its annotations (those of its parameters too): the first name before "(" is the method's.
        let signature = "", from = span[0];
        for (const a of marks) { signature += `${code.slice(from, a.at)} `; from = a.end; }
        signature += code.slice(from, span[1]);
        const handler = `${name}.${/([\w$]+)\s*\(/.exec(signature)?.[1] ?? "?"}`;
        const add = (at: Annotation, methods: string[], own: (string | null)[], prefix: string) => {
          const written = text.slice(...span);
          const shows = /text\/event-stream|TEXT_EVENT_STREAM|SERVER_SENT_EVENTS|\bSseEmitter\b/.test(written) ? { sse: true }
            : spring ? (has(/^RestController$/) || marks.some(m => m.name === "ResponseBody") || /\bResponseEntity\b/.test(signature) ? { json: true } : {}) : /json/i.test(written + text.slice(...u.header)) ? { json: true } : {};
          for (const b of bases) for (const o of own) {
            if (b === null || o === null) { unmounted++; continue; }
            for (const method of methods) routes.push({ method, path: join(prefix, pathOf(b), pathOf(o)), file: f, line: lines(at.at), handler, ...shows });
          }
        };
        for (const a of marks) {
          const short = /^(Get|Post|Put|Patch|Delete)Mapping$/.exec(a.name)?.[1].toUpperCase();
          if (spring && (short || a.name === "RequestMapping")) {
            const verbs = short ? [short] : [...(attributes(code, text, a.args).get("method") ?? "").matchAll(/\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g)].map(m => m[1]);
            add(a, verbs.length ? verbs : ALL, paths(a), prefixOf(f));
          } else if (jaxrs && ALL.includes(a.name)) add(a, [a.name], paths(marks.find(m => m.name === "Path")), join(prefixOf(f), applicationPath));
        }
      }
    }
    // app.get("/users/{id}", ...) of Javalin, get("/users/:id", ...) of Spark Java.
    if (facts.signals.get(f)?.imports.some(i => !i.resolved && /^(io\.javalin|spark)\./.test(i.spec))) {
      for (const m of code.matchAll(/\b(get|post|put|patch|delete)\s*\(\s*(?=\s)/g)) {
        const path = /^\s*"(\/[^"\n]*)"\s*,/.exec(text.slice(m.index + m[0].indexOf("(") + 1))?.[1];
        if (path) routes.push({ method: m[1].toUpperCase(), path: join(pathOf(path)), file: f, line: lines(m.index), handler: "(inline handler)" });
      }
    }
  }
  const fileOf = new Map(mine.map(f => [java.files.get(f)!.type, f]));
  for (const w of java.webXml) for (const s of w.servlets) { const f = fileOf.get(s.name); if (f) addServlet(f, s.pattern); }

  // Java servers pick the most specific pattern, whatever the order of the declarations: literals before parameters
  // before wildcards.
  const rank = (path: string) => path.split("/").map(s => (s.includes("*") ? "2" : s.startsWith(":") ? "1" : "0")).join("");
  routes.sort((a, b) => { const x = rank(a.path), y = rank(b.path); return x < y ? -1 : x > y ? 1 : a.path < b.path ? -1 : a.path > b.path ? 1 : a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line; });
  const unique: ServerRoute[] = [];
  const keys = new Map<string, ServerRoute>();
  for (const r of routes) {
    const k = `${r.method} ${r.path}`;
    const prior = keys.get(k);
    if (prior) { prior.repeated = true; continue; }
    const row = { ...r, order: unique.length };
    keys.set(k, row);
    unique.push(row);
  }
  return { routes: unique, unmounted };
}
