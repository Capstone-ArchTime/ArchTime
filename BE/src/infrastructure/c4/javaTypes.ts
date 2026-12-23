// Names and types across the Java and Kotlin files of one container, as far as the source text writes them: which type a
// name means in a file, what an expression's type is, which declaration a call reaches. A type that is not written and
// not deducible from what is written stays unknown.
import { localsOf, openingOf } from "./javaCalls.js";
import { parseJvm, partsOf, typeName, type JvmField, type JvmFile, type JvmMethod, type JvmType, type Span } from "./javaSyntax.js";

/** A type as written, and the file (and type) it is written in. */
export interface Written { text: string; file: JvmFile; within?: JvmType }
/** Where code runs: its file, the type and method around it, and the object it runs on when that is a subclass. */
export interface Scope { file: JvmFile; type?: JvmType; method?: JvmMethod; self?: JvmType }
export interface Receiver { type?: JvmType; written?: Written; library?: string; name: string; isStatic?: boolean }
export type CallTarget =
  | { kind: "project"; methods: JvmMethod[]; on?: JvmType; receiver?: Receiver }
  /** The receiver is a library's object; `library`: the full name its import gives it. */
  | { kind: "library"; receiver: Receiver }
  | { kind: "unknown"; receiver?: string };

const KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "synchronized", "return", "super", "this", "when", "fun", "try", "else", "do", "finally", "throw", "new", "assert", "case", "yield", "in", "is", "as", "constructor", "init"]);
/** Methods of a library's container that give one of its elements, and those that give the container again. */
const ELEMENT = /^(get|getFirst|getLast|orElse|orElseThrow|orElseGet|first|firstOrNull|last|single|singleOrNull|block|join|next|getBody|body|remove|poll|peek|findAny|await|getValue|component1)$/;
const SAME = /^(defer|stream|parallelStream|filter|sorted|distinct|limit|skip|findFirst|iterator|toList|also|apply|reversed|sortedBy|sortedByDescending|take|drop|subscribeOn|publishOn|toMutableList)$/;
const CONTAINERS = /^(List|Set|Collection|Iterable|Iterator|Stream|Optional|ArrayList|LinkedList|HashSet|LinkedHashSet|TreeSet|SortedSet|Queue|Deque|Page|Slice|Mono|Flux|Flow|Sequence|MutableList|MutableSet|Array|CompletableFuture|Future|Deferred|ResponseEntity|Provider|ObjectProvider|Lazy|Supplier|Iterable)$/;

/** connection.prepareStatement(...): the libraries' own names for what these methods give. */
const GIVES = new Map(Object.entries({ prepareStatement: "PreparedStatement", createStatement: "Statement", prepareCall: "CallableStatement", getCurrentSession: "Session", openSession: "Session", getConnection: "Connection", createEntityManager: "EntityManager", getCollection: "MongoCollection", ofy: "Objectify" }));

export class JvmTypes {
  readonly files = new Map<string, JvmFile>();
  private readonly byName = new Map<string, JvmType[]>();
  private readonly fileOfType = new Map<JvmType, JvmFile>();
  private readonly functions = new Map<string, JvmMethod[]>();
  private readonly fileOfFunction = new Map<JvmMethod, JvmFile>();
  private readonly methodNames = new Map<string, JvmMethod[]>();
  private subs?: Map<JvmType, JvmType[]>;
  private readonly receivers = new WeakMap<JvmFile, Map<number, Span | null | "literal">>();
  private readonly locals = new Map<JvmMethod, ReturnType<typeof localsOf>>();

  constructor(texts: ReadonlyMap<string, string>) {
    for (const [file, text] of texts) {
      if (!/\.(java|kt)$/.test(file)) continue;
      const f = parseJvm(file, text);
      this.files.set(file, f);
      const push = <V>(m: Map<string, V[]>, k: string, v: V) => { const l = m.get(k); if (l) l.push(v); else m.set(k, [v]); };
      for (const t of f.all) { push(this.byName, t.name, t); this.fileOfType.set(t, f); for (const m of t.methods) push(this.methodNames, m.name, m); }
      for (const m of f.functions) { push(this.functions, m.name, m); push(this.methodNames, m.name, m); this.fileOfFunction.set(m, f); }
    }
  }

  fileOf(x: JvmType | JvmMethod): JvmFile { return "header" in x && "params" in x ? (x.owner ? this.fileOfType.get(x.owner)! : this.fileOfFunction.get(x)!) : this.fileOfType.get(x as JvmType)!; }
  named(name: string): JvmMethod[] { return this.methodNames.get(name) ?? []; }

  private fullName(t: JvmType): string { const names: string[] = []; for (let x: JvmType | undefined = t; x; x = x.outer) names.unshift(x.name); const pkg = this.fileOfType.get(t)!.pkg; return [...(pkg ? [pkg] : []), ...names].join("."); }

  /** The type a name means in a file, in the language's order: around it, in the file, imported, of the package, "*". */
  resolve(written: string, file: JvmFile, within?: JvmType): JvmType | undefined {
    const { name, qualified } = typeName(written);
    let all = this.byName.get(name);
    if (!all) return undefined;
    if (qualified.includes(".")) {
      const full = all.filter(t => { const n = this.fullName(t); return n === qualified || n.endsWith(`.${qualified}`); });
      if (full.length <= 1) return full[0];
      all = full;
    }
    for (let t = within; t; t = t.outer) { if (t.name === name) return t; const inner = t.types.find(x => x.name === name); if (inner) return inner; }
    const top = file.types.find(t => t.name === name);
    if (top) return top;
    const imported = file.imports.find(i => !i.wildcard && (i.as ?? i.name.split(".").pop()) === name);
    if (imported) return all.find(t => this.fullName(t) === imported.name);
    const same = all.find(t => !t.outer && this.fileOfType.get(t)!.pkg === file.pkg);
    if (same) return same;
    const wild = all.filter(t => file.imports.some(i => i.wildcard && this.fullName(t) === `${i.name}.${name}`));
    if (wild.length === 1) return wild[0];
    // A nested type inherited from a super type.
    const inherited = all.filter(t => t.outer);
    return !wild.length && inherited.length === 1 && all.length === 1 ? inherited[0] : undefined;
  }

  /** The full name of a library's type, from the imports ("a.b.C"; "a.b.*" for one that may come from that package). */
  library(written: string, file: JvmFile): string | undefined {
    const { name, qualified } = typeName(written);
    if (qualified.includes(".") && /^[a-z]/.test(qualified)) return qualified;
    const head = qualified.split(".")[0];
    const imported = file.imports.find(i => !i.wildcard && (i.as ?? i.name.split(".").pop()) === head);
    if (imported) return imported.name + qualified.slice(head.length);
    const wild = file.imports.filter(i => i.wildcard);
    return /^[A-Z]/.test(name) && wild.length ? wild.map(i => `${i.name}.${qualified}`).join("|") : undefined;
  }

  private params(t: JvmType): string[] {
    const f = this.fileOfType.get(t)!;
    const m = new RegExp(`\\b${t.name.replace(/\$/g, "\\$")}\\s*<`).exec(f.code.slice(...t.header));
    if (!m) return [];
    const from = t.header[0] + m.index + m[0].length;
    let depth = 1, i = from;
    for (; i < t.header[1] && depth; i++) if (f.code[i] === "<") depth++; else if (f.code[i] === ">") depth--;
    return partsOf(f.code, [from, i - 1]).map(s => /[\w$]+/.exec(f.code.slice(...s).replace(/\b(?:in|out|reified)\s+/, ""))?.[0] ?? "");
  }

  /** The super types of a type, with its arguments put in: "Base<Order>" of "class A extends Base<Order>". */
  supersOf(t: JvmType, args: string[] = []): { written: string; file: JvmFile; type?: JvmType }[] {
    const f = this.fileOfType.get(t)!;
    const names = args.length ? this.params(t) : [];
    return t.supers.map(s => {
      const written = names.length ? s.replace(/[\w$]+/g, w => { const i = names.indexOf(w); return i >= 0 && args[i] ? args[i] : w; }) : s;
      const type = this.resolve(s, f, t.outer);
      return { written, file: f, ...(type && type !== t ? { type } : {}) };
    });
  }
  /** Every super type, nearest first, the library's among them (without `type`). */
  ancestors(t: JvmType, args: string[] = []): { written: string; file: JvmFile; type?: JvmType }[] {
    const out: ReturnType<JvmTypes["supersOf"]> = [];
    const seen = new Set<JvmType>([t]);
    const queue = this.supersOf(t, args);
    while (queue.length) {
      const s = queue.shift()!;
      if (s.type) { if (seen.has(s.type)) continue; seen.add(s.type); queue.push(...this.supersOf(s.type, typeName(s.written).args)); }
      out.push(s);
      if (out.length > 200) break;
    }
    return out;
  }
  subtypes(t: JvmType): JvmType[] {
    if (!this.subs) {
      this.subs = new Map();
      for (const x of this.fileOfType.keys()) for (const s of this.supersOf(x)) if (s.type) this.subs.set(s.type, [...(this.subs.get(s.type) ?? []), x]);
    }
    const out = new Set<JvmType>();
    const queue = [...(this.subs.get(t) ?? [])];
    while (queue.length) { const x = queue.shift()!; if (out.has(x) || x === t) continue; out.add(x); queue.push(...(this.subs.get(x) ?? [])); }
    return [...out];
  }

  private takes(m: JvmMethod, count: number, kotlin: boolean): boolean {
    const n = m.params.length;
    return count < 0 || n === count || (n > 0 && m.params[n - 1].type.endsWith("[]") && count >= n - 1) || (kotlin && count <= n);
  }
  /** The methods a call by this name and number of arguments can mean on a type: its own, else its super types'. */
  methodsOn(t: JvmType, name: string, count: number): JvmMethod[] {
    const own = (x: JvmType) => {
      const kotlin = this.fileOfType.get(x)!.kotlin;
      const all = [...x.methods, ...(x.types.find(c => c.name === "Companion")?.methods ?? [])].filter(m => m.name === name && m.constructor !== true && !m.receiver);
      const exact = all.filter(m => m.params.length === count);
      return exact.length ? exact : all.filter(m => this.takes(m, count, kotlin));
    };
    const mine = own(t);
    if (mine.length) return mine;
    // A class's own code before what an interface only declares.
    let declared: JvmMethod[] = [];
    for (const s of this.ancestors(t)) if (s.type) { const found = own(s.type); if (found.some(m => m.body)) return found; if (found.length && !declared.length) declared = found; }
    return declared;
  }

  fieldOf(t: JvmType | undefined, name: string): { field: JvmField; type: JvmType } | undefined {
    for (let x = t; x; x = x.outer) {
      for (const at of [x, ...this.ancestors(x).flatMap(s => (s.type ? [s.type] : []))]) {
        const field = at.fields.find(f => f.name === name) ?? at.types.find(c => c.name === "Companion")?.fields.find(f => f.name === name);
        if (field) return { field, type: at };
      }
    }
    return undefined;
  }

  localsIn(f: JvmFile, m: JvmMethod) { let l = this.locals.get(m); if (!l) this.locals.set(m, l = localsOf(f, m.body!)); return l; }

  // ---------- expressions ----------

  /** The expression a member is called on: what stands before the "." in front of `at`; null without one. */
  receiverSpan(f: JvmFile, at: number): Span | null | "literal" {
    let known = this.receivers.get(f);
    if (!known) this.receivers.set(f, known = new Map());
    let span = known.get(at);
    if (span === undefined) known.set(at, span = this.findReceiver(f, at));
    return span;
  }
  private findReceiver(f: JvmFile, at: number): Span | null | "literal" {
    let i = at - 1;
    const back = () => { while (i >= 0 && /\s/.test(f.text[i])) i--; };
    back();
    if (f.code[i] !== ".") return null;
    i--;
    if (f.code[i] === "?" || f.code[i] === "!") while (f.code[i] === "?" || f.code[i] === "!") i--;
    back();
    if (/["']/.test(f.text[i] ?? "")) return "literal";
    const end = i + 1;
    let start = end;
    for (let parts = 0; parts < 200; parts++) {
      back();
      const c = f.code[i];
      if (c === ")" || c === "]" || c === "}") {
        const open = openingOf(f, i);
        if (open === undefined) break;
        start = i = open;
        i--;
        // f(x) { ... } and f(x)(y): what comes before belongs to it; "(a + b).c" does not go on.
        back();
        if (f.code[i] === ">" ) { let depth = 0; let k = i; for (; k >= 0 && k > i - 200; k--) { if (f.code[k] === ">") depth++; else if (f.code[k] === "<" && !--depth) break; } if (f.code[k] === "<" && /[\w$]/.test(f.code[k - 1] ?? "")) i = k - 1; }
        if (/[)\]]/.test(f.code[i] ?? "") && c !== ")") continue;
        if (!/[\w$]/.test(f.code[i] ?? "")) break;
        const word = /[\w$]+$/.exec(f.code.slice(Math.max(0, i - 80), i + 1))![0];
        if (KEYWORDS.has(word)) break;
      }
      if (/[\w$]/.test(f.code[i] ?? "")) { while (i >= 0 && /[\w$]/.test(f.code[i])) i--; start = i + 1; }
      else if (c !== ")" && c !== "]" && c !== "}") break;
      const before = i;
      back();
      if (f.code[i] === ".") { i--; while (f.code[i] === "?" || f.code[i] === "!") i--; back(); if (/["']/.test(f.text[i] ?? "")) return "literal"; continue; }
      // new Foo(...).bar()
      const made = /\bnew$/.exec(f.code.slice(Math.max(0, i - 4), i + 1));
      if (made) start = i - 2;
      i = before;
      break;
    }
    return start < end ? [start, end] : null;
  }

  private argumentCount(f: JvmFile, open: number): number {
    const close = f.closing.get(open) ?? open + 1;
    if (f.code[open] === "{") return 1;
    const trailing = f.kotlin && /^[ \t]*\{/.test(f.code.slice(close + 1, close + 40)) ? 1 : 0;
    return partsOf(f.code, [open + 1, close], f.text).length + trailing;
  }

  /** The type of an expression, as written somewhere; undefined when nothing written says it. */
  typeOf(span: Span, scope: Scope, depth = 0): Receiver | undefined {
    if (depth > 14) return undefined;
    const f = scope.file;
    let [from, to] = span;
    while (from < to && /\s/.test(f.text[from])) from++;
    while (to > from && /[\s!]/.test(f.text[to - 1])) to--;
    if (from >= to) return undefined;
    if (/["']/.test(f.text[from]) && !f.code.slice(from, to).trim()) return { name: "String", library: "java.lang.String" };
    const code = f.code.slice(from, to);
    if (/^await\s/.test(code)) return undefined;
    const written = (text: string, file: JvmFile, within?: JvmType): Receiver | undefined => {
      if (!text || /^(var|val|void|Unit)$/.test(text)) return undefined;
      const type = this.resolve(text, file, within);
      const { name } = typeName(text);
      // A type parameter ("T") says no more than its bound: <T extends Order>.
      if (!type && /^[A-Z]\d?$/.test(name)) {
        const bound = this.boundOf(name, file, within, scope.method);
        return bound && typeName(bound).name !== name ? written(bound, file, within) : undefined;
      }
      return { name, written: { text, file, ...(within ? { within } : {}) }, ...(type ? { type } : { library: this.library(text, file) ?? name }) };
    };
    if (code === "this") return scope.self ?? scope.type ? { type: scope.self ?? scope.type!, name: (scope.self ?? scope.type!).name } : undefined;
    if (code[0] === "(") {
      const close = f.closing.get(from) ?? to;
      if (close === to - 1) {
        const cast = /^\(\s*\(\s*([\w$.]+(?:<[^()]*>)?)\s*\)\s*[\w$(]/.exec(code) ;
        return cast ? written(cast[1], f, scope.type) : this.typeOf([from + 1, to - 1], scope, depth + 1);
      }
    }
    if (f.kotlin) { const as = /\bas\??\s+([\w$.]+(?:<[^()]*>)?)\??$/.exec(code); if (as) return written(as[1], f, scope.type); }
    const made = /^new\s+([\w$.]+(?:\s*<[^(){}]*>)?)\s*\(/.exec(code);
    if (made && (f.closing.get(from + made[0].length - 1) === to - 1 || /\}$/.test(code))) return written(made[1], f, scope.type);

    const last = f.code[to - 1];
    if (last === ")" || last === "}") {
      let open = openingOf(f, to - 1);
      if (open === undefined) return undefined;
      let nameEnd = open;
      while (nameEnd > from && /\s/.test(f.code[nameEnd - 1])) nameEnd--;
      if (last === "}" && f.code[nameEnd - 1] === ")") { const o = openingOf(f, nameEnd - 1); if (o === undefined) return undefined; open = o; nameEnd = o; while (nameEnd > from && /\s/.test(f.code[nameEnd - 1])) nameEnd--; }
      if (f.code[nameEnd - 1] === ">") { let d = 0; let k = nameEnd - 1; for (; k >= from; k--) { if (f.code[k] === ">") d++; else if (f.code[k] === "<" && !--d) break; } nameEnd = Math.max(k, from); }
      let nameAt = nameEnd;
      while (nameAt > from && /[\w$]/.test(f.code[nameAt - 1])) nameAt--;
      const name = f.code.slice(nameAt, nameEnd);
      if (!name || KEYWORDS.has(name)) return undefined;
      const result = this.resultOf(this.callAt(nameAt, name, open, scope, depth + 1), name, scope, nameAt, depth);
      // Kotlin: call.receive<OrderDto>() gives what it is asked for.
      const asked = !result && f.kotlin ? /^\s*<\s*([\w$.]+(?:<[^<>]*>)?)\s*>\s*$/.exec(f.code.slice(nameAt + name.length, open))?.[1] : undefined;
      return asked && !this.named(name).length ? written(asked, f, scope.type) : result;
    }
    if (last === "]") { const open = openingOf(f, to - 1); const of = open !== undefined && open > from ? this.typeOf([from, open], scope, depth + 1) : undefined; return of?.written ? this.elementOf(of) ?? written(of.written.text.replace(/\[\]$/, ""), of.written.file, of.written.within) : undefined; }

    if (!/^[\w$]+(?:\s*[?!]*\s*\.\s*[\w$]+)*$/.test(code)) return undefined;
    const dot = code.lastIndexOf(".");
    const name = code.slice(dot + 1).trim();
    if (dot >= 0) {
      let end = from + dot;
      while (/[?!\s]/.test(f.code[end - 1])) end--;
      const on = this.typeOf([from, end], scope, depth + 1);
      if (on?.type) {
        const found = this.fieldOf(on.type, name);
        if (found) return written(found.field.type, this.fileOfType.get(found.type)!, found.type) ?? (found.field.init ? this.typeOf(found.field.init, { file: this.fileOfType.get(found.type)!, type: found.type }, depth + 1) : undefined);
        const nested = on.type.types.find(t => t.name === name);
        if (nested) return { type: nested, name, isStatic: true };
        return undefined;
      }
      if (/^[A-Z]/.test(name)) { const type = this.resolve(code.replace(/\s+/g, ""), f, scope.type); return type ? { type, name, isStatic: true } : { name, library: this.library(code.replace(/\s+/g, ""), f) ?? code, isStatic: true }; }
      return undefined;
    }
    if (scope.method) {
      const lambda = this.lambdaParameter(name, from, scope, depth);
      if (lambda !== null) return lambda;
      const local = scope.method.body ? this.localsIn(f, scope.method).get(name) : undefined;
      if (local && local.at < from) return written(local.type, f, scope.type) ?? (local.init && !(local.init[0] <= from && from < local.init[1]) ? this.typeOf(local.init, scope, depth + 1) : undefined);
      const param = scope.method.params.find(p => p.name === name);
      if (param) return written(param.type, f, scope.type);
    }
    const found = this.fieldOf(scope.type, name) ?? (scope.self ? this.fieldOf(scope.self, name) : undefined);
    if (found) { const file = this.fileOfType.get(found.type)!; return written(found.field.type, file, found.type) ?? (found.field.init ? this.typeOf(found.field.init, { file, type: found.type }, depth + 1) : undefined); }
    const type = this.resolve(name, f, scope.type);
    if (type) return { type, name, isStatic: true };
    if (/^[A-Z]/.test(name)) return { name, library: this.library(name, f) ?? name, isStatic: true };
    return undefined;
  }

  private boundOf(name: string, file: JvmFile, within: JvmType | undefined, method: JvmMethod | undefined): string | undefined {
    const re = new RegExp(`[<,]\\s*${name}\\s*(?:extends|:)\\s*([\\w$.]+)`);
    for (const h of [...(method && this.fileOf(method) === file ? [method.header] : []), ...(within ? [within.header] : [])]) { const b = re.exec(file.code.slice(...h))?.[1]; if (b) return b; }
    return undefined;
  }

  private elementOf(r: Receiver): Receiver | undefined {
    const w = r.written;
    if (!w) return undefined;
    const { name, args } = typeName(w.text);
    const text = /Map$/.test(name) ? args[args.length - 1] : CONTAINERS.test(name) ? args[0] : undefined;
    if (!text) return undefined;
    const type = this.resolve(text, w.file, w.within);
    return { name: typeName(text).name, written: { ...w, text }, ...(type ? { type } : { library: this.library(text, w.file) ?? typeName(text).name }) };
  }

  private resultOf(target: CallTarget, name: string, scope: Scope, at: number, depth: number): Receiver | undefined {
    if (target.kind === "project") {
      const types = new Set(target.methods.map(m => m.returns));
      const m = target.methods[0];
      if (types.size !== 1) return undefined;
      const file = this.fileOf(m);
      if (!m.returns) {
        // Kotlin: fun repo() = OrderRepository(...)
        return m.body && file.kotlin && depth < 8 && !/^\s*\{/.test(file.code.slice(m.body[0] - 1, m.body[0])) ? this.typeOf(m.body, { file, type: m.owner, method: m }, depth + 1) : undefined;
      }
      const type = this.resolve(m.returns, file, m.owner);
      const n = typeName(m.returns).name;
      if (!type && (/^[A-Z]\d?$/.test(n) || n === "void")) return undefined;
      return { name: n, written: { text: m.returns, file, ...(m.owner ? { within: m.owner } : {}) }, ...(type ? { type } : { library: this.library(m.returns, file) ?? n }) };
    }
    if (target.kind === "library") {
      const r = target.receiver;
      if (/^(WebClient|RestClient)\.Builder$/.test(typeName(r.written?.text ?? "").qualified) && name === "build") { const text = typeName(r.written!.text).qualified.split(".")[0]; return { name: text, library: this.library(text, r.written!.file) ?? text }; }
      if (/^(WebClient|RestClient)$/.test(r.name) && r.isStatic && name === "create") return { name: r.name, library: r.library };
      if (SAME.test(name)) return r;
      if (ELEMENT.test(name)) return this.elementOf(r);
      const jdk = GIVES.get(name);
      return jdk ? { name: jdk, library: jdk } : undefined;
    }
    if (scope.file.kotlin) { const type = this.resolve(name, scope.file, scope.type); if (type) return { type, name }; if (/^[A-Z]/.test(name) && !this.receiverSpan(scope.file, at)) return { name, library: this.library(name, scope.file) ?? name, written: { text: name, file: scope.file } }; }
    return undefined;
  }

  /** A lambda's parameter: an element of what the lambda is handed to. null: the name is not one. */
  private lambdaParameter(name: string, at: number, scope: Scope, depth: number): Receiver | undefined | null {
    const f = scope.file;
    for (const open of enclosing(f, scope.method!.body ?? [at, at], at).reverse()) {
      const inside = f.code.slice(open + 1, at);
      const names = f.code[open] === "(" ? [...inside.matchAll(/(?:^|,)\s*(?:\(([\w$\s,.<>]*)\)|([\w$]+))\s*->/g)].pop() : f.kotlin && f.code[open] === "{" ? /^\s*(?:\(?([\w$\s,:.<>?]*?)\)?\s*->)?/.exec(inside) : null;
      if (!names) continue;
      const listed = (names[1] ?? names[2] ?? "").split(",").map(s => s.trim());
      const i = listed.findIndex(s => (f.kotlin ? s.split(":")[0].trim() : s.split(/\s+/).pop()) === name);
      const it = name === "it" && f.kotlin && f.code[open] === "{" && !names[1];
      if (i < 0 && !it) continue;
      const text = i >= 0 ? (f.kotlin ? listed[i].split(":")[1]?.trim() : listed[i].split(/\s+/).slice(0, -1).join(" ")) : "";
      if (text) { const type = this.resolve(text, f, scope.type); return { name: typeName(text).name, written: { text, file: f }, ...(type ? { type } : { library: this.library(text, f) ?? text }) }; }
      // orders.forEach(order -> ...): the call's receiver holds them.
      let end = open;
      while (/\s/.test(f.code[end - 1] ?? "")) end--;
      if (f.code[open] === "{" && f.code[end - 1] === ")") { end = openingOf(f, end - 1) ?? end; while (/\s/.test(f.code[end - 1] ?? "")) end--; }
      let start = end;
      while (/[\w$]/.test(f.code[start - 1] ?? "")) start--;
      const called = f.code.slice(start, end), on = this.receiverSpan(f, start);
      if (!on || on === "literal") return undefined;
      const receiver = this.typeOf(on, scope, depth + 1);
      if (!receiver) return undefined;
      if (f.kotlin && /^(let|also|run|takeIf|takeUnless)$/.test(called)) return receiver;
      return listed.length > 1 && i > 0 ? undefined : this.elementOf(receiver);
    }
    return null;
  }

  /** What the call named at `at` reaches. `open`: its "(" (or "{" of a Kotlin block). */
  callAt(at: number, name: string, open: number, scope: Scope, depth = 0): CallTarget {
    const f = scope.file;
    const count = this.argumentCount(f, open);
    const span = this.receiverSpan(f, at);
    if (span === "literal") return { kind: "library", receiver: { name: "String", library: "java.lang.String" } };
    const extension = (r: Receiver | undefined) => (this.functions.get(name) ?? []).filter(m => m.receiver && this.takes(m, count, true) && (!r || typeName(m.receiver).name === r.name || !!r.type && this.ancestors(r.type).some(a => typeName(a.written).name === typeName(m.receiver!).name)));
    if (!span) {
      for (const start of [scope.self, scope.type]) for (let t = start; t; t = t.outer) {
        const found = this.methodsOn(t, name, count);
        if (found.length) return { kind: "project", methods: this.pick(found, open, scope, depth), on: t };
        // A library's method of a super type: save(x) inside a repository.
        if (t === start && !t.outer && this.ancestors(t).some(s => !s.type) && !(this.functions.get(name)?.length)) return { kind: "library", receiver: { type: t, name: t.name } };
      }
      const imported = f.imports.find(i => (i.as ?? i.name.split(".").pop()) === name && !i.wildcard);
      const holders = f.imports.filter(i => i.isStatic).flatMap(i => { const holder = i.wildcard ? i.name : i.name.split(".").pop() === name ? i.name.split(".").slice(0, -1).join(".") : ""; return holder ? [holder] : []; });
      for (const h of holders) { const t = this.resolve(h, f); if (t) { const found = this.methodsOn(t, name, count); if (found.length) return { kind: "project", methods: this.pick(found, open, scope, depth), on: t }; } }
      const free = (this.functions.get(name) ?? []).filter(m => { const g = this.fileOf(m); return this.takes(m, count, true) && (g.pkg === f.pkg || imported?.name === `${g.pkg}.${name}` || f.imports.some(i => i.wildcard && i.name === g.pkg)); });
      if (free.length) return { kind: "project", methods: this.pick(free, open, scope, depth) };
      if (imported) return { kind: "library", receiver: { name: imported.name.split(".").slice(-2)[0], library: imported.name.split(".").slice(0, -1).join("."), isStatic: true } };
      if (holders.length === 1) return { kind: "library", receiver: { name: holders[0].split(".").pop()!, library: holders[0], isStatic: true } };
      return { kind: "unknown" };
    }
    const text = f.code.slice(...span).trim();
    if (text === "super" && scope.type) {
      for (const s of this.ancestors(scope.type)) if (s.type) { const found = this.methodsOn(s.type, name, count); if (found.length) return { kind: "project", methods: this.pick(found, open, scope, depth), on: s.type }; }
      return { kind: "library", receiver: { type: scope.type, name: scope.type.name } };
    }
    const receiver = this.typeOf(span, scope, depth + 1);
    if (!receiver) { const ext = f.kotlin ? extension(undefined) : []; return ext.length === 1 && this.named(name).length === 1 ? { kind: "project", methods: ext } : { kind: "unknown", receiver: text }; }
    if (receiver.type) {
      const found = this.methodsOn(receiver.type, name, count);
      if (found.length) return { kind: "project", methods: this.pick(found, open, scope, depth), on: receiver.type, receiver };
    }
    const ext = f.kotlin ? extension(receiver) : [];
    if (ext.length) return { kind: "project", methods: this.pick(ext, open, scope, depth), receiver };
    return { kind: "library", receiver };
  }

  /** Of several methods with the same name and number of parameters, those whose parameter types fit what is passed. */
  private pick(found: JvmMethod[], open: number, scope: Scope, depth: number): JvmMethod[] {
    if (found.length < 2 || depth > 6 || scope.file.code[open] !== "(") return found;
    const f = scope.file;
    const args = partsOf(f.code, [open + 1, f.closing.get(open) ?? open + 1], f.text).map(s => this.typeOf(s, scope, depth + 4));
    const fit = found.filter(m => m.params.every((p, i) => {
      const a = args[i];
      if (!a || !p.type) return true;
      const want = typeName(p.type).name;
      return want === a.name || /^(Object|Any|[A-Z]\d?)$/.test(want) || (!!a.type && this.ancestors(a.type).some(s => typeName(s.written).name === want)) || (!a.type && !(want === "String" || a.name === "String") && !this.resolve(p.type, this.fileOf(m), m.owner));
    }));
    return fit.length ? fit : found;
  }

  /** The code a method of a type may run: its own, or that of the types that implement it. */
  implementations(t: JvmType, m: JvmMethod): JvmMethod[] {
    const count = m.params.length;
    const out = new Set<JvmMethod>();
    for (const s of this.subtypes(t)) for (const x of this.methodsOn(s, m.name, count)) if (x.body && x.params.length === count) out.add(x);
    return [...out];
  }
}

/** The brackets open around `at` inside a span, outermost first. */
export function enclosing(f: JvmFile, [from]: Span, at: number): number[] {
  const out: number[] = [];
  for (let i = from; i < at; i++) {
    const c = f.code[i];
    if (c !== "(" && c !== "[" && c !== "{") continue;
    const close = f.closing.get(i) ?? f.code.length;
    if (close < at) i = close; else out.push(i);
  }
  return out;
}
