// The HTTP routes a Java or Kotlin server declares, read from the source text: Spring MVC / WebFlux controllers, JAX-RS
// resources, servlets (annotation or web.xml), the Javalin / Spark Java calls and Ktor's routing blocks. Paths are written as the rest of the analysis
// writes them (":id" for {id}, "*" for a wildcard). A path built from something other than literals and constants of the
// repository is counted, not guessed.
import type { ServerRoute } from "../../domain/c4/endpoints.js";
import type { JavaFacts, RepositoryFacts } from "../../domain/c4/types.js";
import { configsOf } from "../../domain/c4/javaContainers.js";
import { jvmText } from "../services/javaDependencies.js";
import { annotationsIn, attributes, parseJvm, type Annotation, type JvmFile } from "./javaSyntax.js";

const ALL = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

/**
 * String constants of the repository, by "Type.NAME", and by "*.NAME" for one used without its type (a static import, a
 * Kotlin constant outside a class); a name declared with two values is left out.
 */
export function constantsOf(texts: Map<string, string>, java: JavaFacts): Map<string, string> {
  const out = new Map<string, string>();
  const clash = new Set<string>();
  for (const [file, text] of texts) {
    const fact = java.files.get(file);
    if (!fact) continue;
    const types = [...new Set([fact.type, ...(fact.types ?? [])].map(t => t.split(".").pop()!))];
    const found = file.endsWith(".kt") ? text.matchAll(/\bval\s+([A-Za-z_$][\w$]*)\s*(?::\s*String\s*)?=[ \t]*((?:"(?:\\.|[^"\\\n])*"|[\w$.]+)(?:\s*\+\s*(?:"(?:\\.|[^"\\\n])*"|[\w$.]+))*)[ \t]*(?=[\n\r;}]|$)/g)
      : text.matchAll(/\bString\s+([A-Za-z_$][\w$]*)\s*=\s*([^;]+);/g);
    for (const m of found) {
      if (!/^(?:"(?:\\.|[^"\\])*"|[\w$.\s+])+$/.test(m[2])) continue;
      for (const key of [...types.map(t => `${t}.${m[1]}`), `*.${m[1]}`]) {
        if (out.has(key) && out.get(key) !== m[2]) clash.add(key);
        out.set(key, m[2]);
      }
    }
  }
  for (const k of clash) out.delete(k);
  return out;
}

/** The strings an attribute holds ({"/a", BASE + "/b"}); null for one that is not made of literals and known constants. */
export function stringsOf(value: string, type: string, constants: Map<string, string>, depth = 0): (string | null)[] {
  const inner = value.replace(/^\{([\s\S]*)\}$/, "$1").replace(/^(?:arrayOf\s*\(|\[)([\s\S]*)[)\]]$/, "$1");
  const items = inner.match(/(?:"(?:\\.|[^"\\])*"|[^",])+/g) ?? [];
  return items.map(i => i.trim()).filter(Boolean).map(item => {
    let out = "";
    for (const part of item.match(/"(?:\\.|[^"\\])*"|[^"+\s]+/g) ?? []) {
      if (part.startsWith('"')) {
        // Kotlin writes a constant inside the string: "$BASE/{id}", "${Paths.BASE}/x".
        let unread = false;
        out += part.slice(1, -1).replace(/(?<!\\)\$(?:\{([\w.]+)\}|([A-Za-z_]\w*))/g, (_, a: string | undefined, b: string) => {
          const [read] = depth < 4 ? stringsOf(a ?? b, type, constants, depth + 1) : [null];
          if (read === null || read === undefined) unread = true;
          return read ?? "";
        });
        if (unread) return null;
        continue;
      }
      const bits = part.split(".");
      const known = constants.get(bits.length > 1 ? bits.slice(-2).join(".") : `${type}.${part}`) ?? (bits.length > 1 ? undefined : constants.get(`*.${part}`));
      const [read] = known !== undefined && depth < 4 ? stringsOf(known, bits.length > 1 ? bits[bits.length - 2] : type, constants, depth + 1) : [null];
      if (read === null || read === undefined) return null;
      out += read;
    }
    return out;
  });
}

export const join = (...parts: string[]) => `/${parts.join("/")}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1");
/** "/a/{id:\\d+}/**" -> "/a/:id/*". */
export const pathOf = (path: string) => path.replace(/\{\*?([\w$]+)(?:\s*:(?:[^{}]|\{[^{}]*\})*)?\}/g, ":$1").replace(/\*{2,}/g, "*").replace(/<([\w$]+)>/g, ":$1");

type Found = Omit<ServerRoute, "order">;

export function javaRoutes(facts: RepositoryFacts, texts: Map<string, string>, files: string[]): { routes: ServerRoute[]; unmounted: number } {
  const java = facts.java;
  const mine = files.filter(f => java?.files.has(f) && texts.has(f));
  if (!java || !mine.length) return { routes: [], unmounted: 0 };
  const read = new Map(mine.map(f => [f, parseJvm(f, texts.get(f)!)]));
  const constants = constantsOf(new Map([...java.files.keys()].filter(f => texts.has(f)).map(f => [f, read.get(f)?.text ?? jvmText(f, texts.get(f)!)])), java);
  const routes: Found[] = [];
  let unmounted = 0;
  // The path prefix configured for the application that holds the file (server.servlet.context-path).
  const prefixes = new Map<string, string>();
  const prefixOf = (file: string) => {
    const root = java.config.filter(c => !c.application).map(c => c.file.slice(0, c.file.indexOf("src/main/"))).filter(r => file.startsWith(r)).sort((a, b) => b.length - a.length)[0];
    if (root === undefined) return "";
    if (!prefixes.has(root)) prefixes.set(root, configsOf(java, f => f.startsWith(`${root}src/main/`)).find(c => c.contextPath)?.contextPath ?? "");
    return prefixes.get(root)!;
  };
  let applicationPath = "";

  const servletMethods = (file: string, depth = 0): { method: string; line: number; name: string; file: string }[] => {
    const parsed = read.get(file) ?? (texts.has(file) ? parseJvm(file, texts.get(file)!) : undefined);
    const own = [...(parsed?.code.matchAll(/\b(?:void|fun)\s+(do(Get|Post|Put|Delete|Head|Options|Patch)|service)\s*\(/g) ?? [])].map(m => ({ method: m[2]?.toUpperCase() ?? "*", line: parsed!.lineAt(m.index), name: m[1], file }));
    if (own.length || depth > 4) return own;
    const parents = parsed?.types.find(t => t.kind === "class")?.supers.map(s => s.replace(/<[\s\S]*$/, "").split(".").pop()!) ?? [];
    const next = facts.signals.get(file)?.imports.find(i => i.resolved && parents.some(p => new RegExp(`/${p}\\.(java|kt)$`).test(i.resolved!)))?.resolved;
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
    for (const t of read.get(f)!.types) for (const a of annotationsIn(code, t.header)) if (a.name === "ApplicationPath") applicationPath = stringsOf(attributes(code, text, a.args).get("value") ?? "", java.files.get(f)!.type.split(".").pop()!, constants)[0] ?? "";
  }

  const ktor: string[] = [];
  for (const f of mine) {
    const { code, text } = read.get(f)!;
    const fact = java.files.get(f)!;
    const type = fact.type.split(".").pop()!;
    const lines = read.get(f)!.lineAt;
    if (fact.controller || fact.jaxrs || fact.servlet) for (const u of read.get(f)!.types) {
      const head = u.annotations;
      const has = (re: RegExp) => head.some(a => re.test(a.name));
      const name = u.name;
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
      for (const method of u.methods) {
        const marks = method.annotations;
        if (!marks.length) continue;
        const span = method.header;
        const handler = `${name}.${method.name}`;
        const add = (at: Annotation, methods: string[], own: (string | null)[], prefix: string) => {
          const written = text.slice(...span);
          const shows = /text\/event-stream|TEXT_EVENT_STREAM|SERVER_SENT_EVENTS|\bSseEmitter\b/.test(written) ? { sse: true }
            : spring ? (has(/^RestController$/) || marks.some(m => m.name === "ResponseBody") || /\bResponseEntity\b/.test(method.returns) ? { json: true } : {}) : /json/i.test(written + text.slice(...u.header)) ? { json: true } : {};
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
    if (facts.signals.get(f)?.imports.some(i => !i.resolved && /^io\.ktor\.(server\.)?(routing|application|\*)/.test(i.spec))) ktor.push(f);
    if (facts.signals.get(f)?.imports.some(i => !i.resolved && /^(io\.javalin|spark)\./.test(i.spec))) {
      for (const m of code.matchAll(/\b(get|post|put|patch|delete)\s*\(\s*(?=\s)/g)) {
        const path = /^\s*"(\/[^"\n]*)"\s*,/.exec(text.slice(m.index + m[0].indexOf("(") + 1))?.[1];
        if (path) routes.push({ method: m[1].toUpperCase(), path: join(pathOf(path)), file: f, line: lines(m.index), offset: m.index, handler: "(inline handler)" });
      }
    }
  }
  const found = ktorRoutes(ktor.map(f => read.get(f)!), (value, type) => stringsOf(value, type, constants)[0] ?? null);
  routes.push(...found.routes);
  unmounted += found.unmounted;
  const fileOf = new Map(mine.map(f => [java.files.get(f)!.type, f]));
  for (const w of java.webXml) for (const s of w.servlets) { const f = fileOf.get(s.name); if (f) addServlet(f, s.pattern); }

  // These servers pick the most specific pattern, whatever the order of the declarations: literals before parameters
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

/**
 * Ktor: routing { route("/orders") { get("/{id}") { ... } } }. A block's path is that of the blocks around it; a function
 * written for Route (fun Route.orders()) takes the path of the places that call it.
 */
function ktorRoutes(files: JvmFile[], stringOf: (value: string, type: string) => string | null): { routes: Found[]; unmounted: number } {
  interface Block { file: JvmFile; verb: string; path: string | null; at: number; open: number; close: number }
  const VERBS = new Set(["get", "post", "put", "patch", "delete", "head", "options"]);
  const blocks: Block[] = [], functions: { file: JvmFile; name: string; from: number; to: number }[] = [];
  for (const f of files) {
    for (const m of [...f.functions, ...f.all.flatMap(t => t.methods)]) if (m.body && /^(Route|Routing|Application)$/.test(m.receiver?.split(".").pop() ?? "")) functions.push({ file: f, name: m.name, from: m.body[0], to: m.body[1] });
    for (const m of f.code.matchAll(/(?<![\w$.])(routing|route|authenticate|get|post|put|patch|delete|head|options|install(?=\s*\(\s*Routing\s*\)))\s*(?:<[\w$.]+>\s*)?(?=[({])/g)) {
      let open = m.index + m[0].length, path: string | null = "";
      const verb = m[1] === "install" ? "routing" : m[1];
      if (f.code[open] === "(") {
        const end = f.closing.get(open)!;
        const first = f.text.slice(open + 1, end).match(/^\s*(?:path\s*=\s*)?((?:"(?:\\.|[^"\\])*"|[^",])*)/)?.[1].trim() ?? "";
        if (verb !== "authenticate" && verb !== "routing" && first) path = stringOf(first, "*");
        open = end + 1;
        while (/\s/.test(f.code[open] ?? "")) open++;
      }
      // get<Order>("/x") { } and get<OrderResource> { }: a path only when one is written.
      if (m[0].includes("<") && !path) path = null;
      if (f.code[open] === "{") blocks.push({ file: f, verb, path: path && path.replace(/\{[^{}]*\.\.\.\}/g, "*").replace(/\{([\w-]+)\}/g, ":$1"),  at: m.index, open, close: f.closing.get(open)! });
    }
  }
  const around = (f: JvmFile, at: number) => blocks.filter(b => b.file === f && b.open < at && at < b.close).sort((a, b) => a.open - b.open);
  const functionAt = (f: JvmFile, at: number) => functions.filter(x => x.file === f && x.from <= at && at < x.to).sort((a, b) => b.from - a.from)[0];
  /** The paths a place is mounted under; null among them for one that cannot be read; none when nothing mounts it. */
  const prefixes = (f: JvmFile, at: number, depth = 0): (string | null)[] => {
    const outer = around(f, at);
    if (outer.some(b => VERBS.has(b.verb))) return [];
    const own = outer.some(b => b.path === null) ? null : join(...outer.map(b => b.path!));
    if (outer.some(b => b.verb === "routing")) return [own];
    const fn = functionAt(f, at);
    if (!fn || depth > 5) return [];
    const calls = files.flatMap(g => [...g.code.matchAll(new RegExp(`(?<![\\w$])(?<!\\bfun\\s+(?:[\\w.]+\\.)?)${fn.name.replace(/\$/g, "\\$")}\\s*\\(`, "g"))].map(m => ({ g, at: m.index })));
    return calls.flatMap(c => prefixes(c.g, c.at, depth + 1)).map(p => (p === null || own === null ? null : join(p, own)));
  };
  const routes: Found[] = [];
  let unmounted = 0;
  for (const b of blocks) {
    if (!VERBS.has(b.verb)) continue;
    const mounts = [...new Set(prefixes(b.file, b.at))];
    // get(...) { } outside every routing block is another library's function, unless the file writes routes for Route.
    if (!mounts.length) { if (functionAt(b.file, b.at) && !around(b.file, b.at).some(x => VERBS.has(x.verb))) unmounted++; continue; }
    for (const p of mounts) {
      if (p === null || b.path === null) { unmounted++; continue; }
      const body = b.file.code.slice(b.open, b.close);
      const optional = b.path.match(/^(.*?)\/?\{([\w-]+)\?\}$/);
      for (const path of optional ? [optional[1], `${optional[1]}/:${optional[2]}`] : [b.path]) routes.push({
        method: b.verb.toUpperCase(), path: join(p, pathOf(path)), file: b.file.file, line: b.file.lineAt(b.at), offset: b.at, handler: "(inline handler)",
        ...(/\brespondSse\b|\bsse\b/.test(body) ? { sse: true } : /\bcall\s*\.\s*respond\s*[(<]/.test(body) ? { json: true } : {}),
      });
    }
  }
  return { routes, unmounted };
}
