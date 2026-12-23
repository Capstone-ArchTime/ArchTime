// The shape of a Java or Kotlin source file, read from its text: the types it declares, their fields and methods with the
// types written on them, and where each body lies. No compiler: a type the code does not write (an inferred one) is
// unknown here, and what cannot be read is left out, never guessed. All positions are offsets of the source text.
import { jvmCode, jvmImports, jvmText, packageOf } from "../services/javaDependencies.js";

export type Span = [number, number];
export interface Annotation { name: string; args: Span | null; at: number; end: number }
export interface JvmParam { name: string; type: string; annotations: Annotation[] }
export interface JvmField { name: string; type: string; init: Span | null; at: number; annotations: Annotation[] }
export interface JvmMethod {
  name: string; at: number;
  /** From the first annotation or modifier to the body, "=" or ";". */
  header: Span;
  params: JvmParam[];
  /** The type written before the name (Java) or after the parameters (Kotlin); "" when none is. */
  returns: string;
  annotations: Annotation[];
  /** The code run: inside the braces, or the expression after "=" in Kotlin; null for a method without one. */
  body: Span | null;
  /** The end of the declaration. */
  end: number;
  constructor?: boolean;
  /** Kotlin: the type an extension function is written for. */
  receiver?: string;
  owner?: JvmType;
}
export interface JvmType {
  name: string; at: number;
  kind: "class" | "interface" | "enum" | "record" | "object" | "annotation";
  /** What it extends or implements, as written. */
  supers: string[];
  annotations: Annotation[];
  header: Span; body: Span;
  fields: JvmField[]; methods: JvmMethod[]; types: JvmType[];
  outer?: JvmType;
  file: string;
}
export interface JvmFile {
  file: string; kotlin: boolean; pkg: string;
  /** The source with comments and strings blanked, and with comments blanked: both at the offsets of the source. */
  code: string; text: string;
  imports: ReturnType<typeof jvmImports>;
  /** Types at the top of the file, and every type (nested ones included). */
  types: JvmType[]; all: JvmType[];
  /** Kotlin functions outside a class. */
  functions: JvmMethod[];
  /** The closing bracket of every (, [ and {. */
  closing: Map<number, number>;
  lineAt(offset: number): number;
}

/** Line (from 1) of an offset. */
export function lineReader(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return offset => {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
    return lo + 1;
  };
}

export function annotationsIn(code: string, [from, to]: Span): Annotation[] {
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

/** The parts of a list between brackets, split at its own commas ("a, f(b, c), Map<K, V> d" has three). `text`: the same
 * source with its strings, for lists whose last part may be a string (blank in the code). */
export function partsOf(code: string, [from, to]: Span, text = code): Span[] {
  const out: Span[] = [];
  let depth = 0, angle = 0, start = from;
  for (let i = from; i < to; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    // "<" after a type name opens its arguments when they read like types: "Map<String, List<X>>", not "a < b, c > d".
    else if (c === "<" && !depth && (angle || (/[\w$]/.test(code[i - 1] ?? "") && /^<[\w$.<>?,\s&[\]*:]*>/.test(code.slice(i, i + 200))))) angle++;
    else if (c === ">" && angle && code[i - 1] !== "-") angle--;
    else if (c === "," && !depth && !angle) { out.push([start, i]); start = i + 1; }
  }
  if (text.slice(start, to).trim()) out.push([start, to]);
  return out;
}

/** The attributes of an annotation as written; the unnamed one is "value". */
export function attributes(code: string, text: string, args: Span | null): Map<string, string> {
  const out = new Map<string, string>();
  if (!args) return out;
  let depth = 0, start = args[0];
  for (let i = args[0]; i <= args[1]; i++) {
    const c = code[i];
    if (i < args[1] && (c === "(" || c === "{" || c === "[")) depth++;
    else if (i < args[1] && (c === ")" || c === "}" || c === "]")) depth--;
    else if (i === args[1] || (c === "," && !depth)) {
      const m = text.slice(start, i).match(/^\s*(?:([\w$]+)\s*=(?!=))?([\s\S]*)$/)!;
      // Kotlin lets the unnamed attribute have several values: @GetMapping("/a", "/b").
      if (m[2].trim()) { const key = m[1] ?? "value", known = !m[1] ? out.get(key) : undefined; out.set(key, known ? `${known}, ${m[2].trim()}` : m[2].trim()); }
      start = i + 1;
    }
  }
  return out;
}

/** The code of a span with the annotations in it blanked. */
function without(code: string, [from, to]: Span, marks: Annotation[]): string {
  let out = "", at = from;
  for (const a of marks) { if (a.at < at) continue; out += code.slice(at, a.at) + " ".repeat(Math.min(a.end, to) - a.at); at = Math.min(a.end, to); }
  return out + code.slice(at, to);
}

const clean = (type: string) => type.replace(/\s+/g, " ").replace(/\s*([<>,.?[\]])\s*/g, "$1").trim();
const MODIFIERS = /^(?:(?:public|private|protected|static|final|abstract|synchronized|native|default|strictfp|transient|volatile|sealed|non-sealed)\s+)+/;

function closings(code: string): Map<number, number> {
  const out = new Map<number, number>();
  const open: number[] = [];
  const pair: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") open.push(i);
    else if (pair[c]) {
      // A bracket left open inside is closed with the one around it.
      let k = open.length - 1;
      while (k >= 0 && k > open.length - 50 && code[open[k]] !== pair[c]) k--;
      if (k < 0 || code[open[k]] !== pair[c]) continue;
      for (const o of open.splice(k)) out.set(o, i);
    }
  }
  for (const o of open) out.set(o, code.length);
  return out;
}

const listOf = (code: string, span: Span) => partsOf(code, span).map(s => clean(code.slice(...s))).filter(Boolean);

function readJava(f: JvmFile, span: Span, outer: JvmType | undefined, depth: number): { types: JvmType[]; fields: JvmField[]; methods: JvmMethod[] } {
  const { code, closing } = f;
  const out = { types: [] as JvmType[], fields: [] as JvmField[], methods: [] as JvmMethod[] };
  let start = span[0];
  const params = (at: Span): JvmParam[] => partsOf(code, at).map(s => {
    const marks = annotationsIn(code, s);
    const m = without(code, s, marks).trim().replace(/^final\s+/, "").match(/^([\s\S]+?)(\s*\.\.\.)?\s*\b([\w$]+)\s*((?:\[\s*\])*)$/);
    return { name: m?.[3] ?? "", type: m ? clean(m[1]) + (m[2] || m[4] ? "[]" : "") : "", annotations: marks };
  });
  const member = (end: number, open: number | null, close: number, eq: number | null) => {
    const lead = code.slice(start, end).length - code.slice(start, end).trimStart().length;
    const header: Span = [start + lead, eq ?? end];
    if (header[0] >= header[1]) return;
    const marks = annotationsIn(code, header);
    const plain = without(code, header, marks);
    const type = eq === null ? /(?:^|\s)(class|interface|enum|record|@\s*interface)\s+([\w$]+)/.exec(plain) : null;
    if (type && open !== null) {
      const kind = type[1].startsWith("@") ? "annotation" : type[1] as JvmType["kind"];
      let rest = plain.slice(type.index + type[0].length);
      const t: JvmType = { name: type[2], at: header[0] + type.index + type[0].length - type[2].length, kind, supers: [], annotations: marks, header, body: [open + 1, close], fields: [], methods: [], types: [], file: f.file, ...(outer ? { outer } : {}) };
      const base = header[0] + type.index + type[0].length;
      if (kind === "record") {
        const p = code.indexOf("(", base);
        if (p >= 0 && p < header[1]) { const e = closing.get(p) ?? header[1]; for (const x of params([p + 1, e])) t.fields.push({ name: x.name, type: x.type, init: null, at: p, annotations: x.annotations }); rest = code.slice(e + 1, header[1]); }
      }
      for (const m of rest.matchAll(/\b(extends|implements)\s+([\s\S]*?)(?=\b(?:extends|implements|permits)\b|$)/g)) {
        // "<T extends Base>" is a bound of a parameter, not a super type.
        const before = rest.slice(0, m.index);
        if (before.split("<").length !== before.split(">").length) continue;
        t.supers.push(...listOf(m[2], [0, m[2].length]));
      }
      out.types.push(t);
      f.all.push(t);
      if (depth < 12) {
        const inner = readJava(f, t.body, t, depth + 1);
        t.types = inner.types; t.fields.push(...inner.fields); t.methods = inner.methods;
        for (const m of t.methods) m.owner = t;
      }
      return;
    }
    // A method has its parameter list before any "=".
    const paren = plain.indexOf("(");
    const name = paren > 0 ? /([\w$]+)\s*$/.exec(plain.slice(0, paren)) : null;
    if (name && eq === null) {
      const p = header[0] + paren, e = closing.get(p) ?? header[1];
      const returns = clean(plain.slice(0, name.index).trim().replace(MODIFIERS, "").replace(/^<[^(]*?>\s+(?=[\w$])/, "").replace(MODIFIERS, ""));
      if (/^(new|return|throw|else)\b/.test(returns)) return;
      out.methods.push({ name: name[1], at: header[0] + name.index, header, params: params([p + 1, e]), returns, annotations: marks, body: open === null ? null : [open + 1, close], end: close, ...(!returns && name[1] === outer?.name ? { constructor: true } : {}) });
      return;
    }
    if (open !== null && eq === null) return; // an initializer block
    const m = plain.trim().replace(MODIFIERS, "").match(/^([\w$.]+(?:\s*<[\s\S]*>)?(?:\s*\[\s*\])*)\s+([\w$]+)/);
    if (m) out.fields.push({ name: m[2], type: clean(m[1]), init: eq === null ? null : [eq + 1, end], at: header[0] + Math.max(0, plain.search(new RegExp(`\\b${m[2].replace(/\$/g, "\\$")}\\b`))), annotations: marks });
  };
  let i = span[0];
  // The constants of an enum come before its members.
  if (outer?.kind === "enum") { for (; i < span[1] && code[i] !== ";"; i++) if (closing.has(i)) i = closing.get(i)!; start = i + 1; i++; }
  let eq: number | null = null;
  for (; i < span[1]; i++) {
    const c = code[i];
    if (c === "(" || c === "[") i = Math.min(closing.get(i) ?? span[1], span[1]);
    else if (c === "=" && eq === null) eq = i;
    else if (c === "{") {
      const close = Math.min(closing.get(i) ?? span[1], span[1]);
      if (eq === null) { member(i, i, close, null); start = close + 1; }
      i = close;
    } else if (c === ";") { member(i, null, i, eq); start = i + 1; eq = null; }
  }
  return out;
}

const KOTLIN_MODIFIER = "public|private|protected|internal|open|abstract|final|sealed|data|enum|annotation|inner|value|inline|infix|operator|suspend|tailrec|external|override|lateinit|const|vararg|noinline|crossinline|companion|expect|actual|fun(?=\\s+interface)";
const KOTLIN_START = new RegExp(`^(?:@|(?:(?:${KOTLIN_MODIFIER})\\s+)*(?:class|interface|object|fun|val|var|constructor|init|typealias|get|set)\\b|companion\\b)`);
const KOTLIN_WORD = /(?:class|interface|object|fun|val|var|constructor|init|typealias)\b/y;

function readKotlin(f: JvmFile, span: Span, outer: JvmType | undefined, depth: number): { types: JvmType[]; fields: JvmField[]; methods: JvmMethod[] } {
  const { code, closing } = f;
  const out = { types: [] as JvmType[], fields: [] as JvmField[], methods: [] as JvmMethod[] };
  const to = span[1];
  const space = (i: number) => { while (i < to && /\s/.test(code[i])) i++; return i; };
  /** A type written at i: up to one of the stops outside its brackets. */
  const typeAt = (i: number): Span => {
    const from = i = space(i);
    let angle = 0;
    for (; i < to; i++) {
      const c = code[i];
      if (c === "(") { i = closing.get(i) ?? to; continue; }
      if (c === "<") angle++;
      else if (c === ">" && code[i - 1] !== "-") angle--;
      else if (!angle && (c === "," || c === "=" || c === "{" || c === "}" || c === ")" || c === ";")) break;
      else if (!angle && c === "\n") { const next = space(i); if (!(code[next] === "." || code.startsWith("->", next) || code.slice(from, i).trimEnd().endsWith("->"))) break; }
      else if (!angle && /\s/.test(c) && /^\s+(where|by)\b/.test(code.slice(i, i + 12))) break;
    }
    return [from, Math.min(i, to)];
  };
  /** The end of an expression at i: the line after it starts another declaration, or the body ends. */
  const expressionEnd = (i: number): number => {
    for (; i < to; i++) {
      const c = code[i];
      if (c === "(" || c === "[" || c === "{") i = closing.get(i) ?? to;
      else if (c === ";") return i;
      else if (c === "\n" && KOTLIN_START.test(code.slice(space(i), space(i) + 160))) return i;
    }
    return to;
  };
  const params = (at: Span) => partsOf(code, at).map(s => {
    const marks = annotationsIn(code, s);
    const m = without(code, s, marks).match(/^\s*((?:(?:public|private|protected|internal|override|open|final|vararg|noinline|crossinline)\s+)*)(val\s+|var\s+)?`?([\w$]+)`?\s*:\s*([\s\S]*)$/);
    if (!m) return null;
    let depth = 0, k = 0;
    for (; k < m[4].length && (depth || m[4][k] !== "="); k++) if (/[([{]/.test(m[4][k])) depth++; else if (/[)\]}]/.test(m[4][k])) depth--;
    return { name: m[3], type: clean(m[4].slice(0, k)), annotations: marks, field: !!m[2], at: s[0] };
  }).filter((x): x is NonNullable<typeof x> => !!x);

  let start = span[0];
  for (let i = span[0]; i < to; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") { i = Math.min(closing.get(i) ?? to, to); continue; }
    if (!/[a-z]/.test(c) || /[\w$.:`@]/.test(code[i - 1] ?? "")) continue;
    KOTLIN_WORD.lastIndex = i;
    const word = KOTLIN_WORD.exec(code)?.[0];
    if (!word) { while (i + 1 < to && /[\w$]/.test(code[i + 1])) i++; continue; }
    if (word === "fun" && /^fun\s+interface\b/.test(code.slice(i, i + 20))) { i += 2; continue; }
    const lead = code.slice(start, i).length - code.slice(start, i).trimStart().length;
    const from = Math.min(start + lead, i);
    let end: number;
    if (word === "class" || word === "interface" || word === "object") {
      let j = space(i + word.length);
      const name = /^`?([\w$]+)`?/.exec(code.slice(j, j + 200))?.[1];
      const companion = /\bcompanion\s*$/.test(code.slice(from, i));
      const enumClass = /\benum\s*$/.test(code.slice(from, i));
      if (name && !(companion && /^\s*[{:]/.test(code.slice(j)))) j += /^`/.test(code[j]) ? name.length + 2 : name.length;
      const t: JvmType = { name: name ?? "Companion", at: i, kind: word === "class" ? (enumClass ? "enum" : "class") : word, supers: [], annotations: [], header: [from, j], body: [j, j], fields: [], methods: [], types: [], file: f.file, ...(outer ? { outer } : {}) };
      j = space(j);
      if (code[j] === "<") { let angle = 0; for (; j < to; j++) { if (code[j] === "<") angle++; else if (code[j] === ">" && code[j - 1] !== "-" && !--angle) { j++; break; } } }
      const list = /^\s*(?:(?:@[\w$.]+(?:\([^)]*\))?|public|private|protected|internal)\s+)*(?:constructor\s*)?(?=\()/.exec(code.slice(j, Math.min(to, j + 600)));
      let ctor: ReturnType<typeof params> = [];
      if (list && word === "class") { const p = j + list[0].length, e = Math.min(closing.get(p) ?? to, to); ctor = params([p + 1, e]); j = e + 1; }
      for (const x of ctor) t.fields.push({ name: x.name, type: x.type, init: null, at: x.at, annotations: x.annotations });
      const colon = space(j);
      if (code[colon] === ":") {
        j = colon + 1;
        const s = j;
        for (; j < to; j++) { const x = code[j]; if (x === "(" || x === "[") j = closing.get(j) ?? to; else if (x === "{" || x === "}" || x === ";") break; else if (x === "\n" && !/[,:]\s*$/.test(code.slice(s, j)) && code[space(j)] !== "{" && code[space(j)] !== ",") break; }
        t.supers = partsOf(code, [s, j]).map(p => clean(code.slice(...p).replace(/\bby\s[\s\S]*$/, "").replace(/\([\s\S]*$/, ""))).filter(Boolean);
      }
      t.header = [from, Math.min(j, to)];
      t.annotations = annotationsIn(code, [from, i]);
      const open = space(j);
      if (code[open] === "{") { const close = Math.min(closing.get(open) ?? to, to); t.body = [open + 1, close]; end = close + 1; } else end = j;
      out.types.push(t);
      f.all.push(t);
      if (depth < 12 && t.body[1] > t.body[0]) {
        // The constants of an enum come first, up to ";".
        let bodyFrom = t.body[0];
        if (enumClass) { let k = bodyFrom; for (; k < t.body[1] && code[k] !== ";"; k++) if (closing.has(k)) k = closing.get(k)!; bodyFrom = k; }
        const inner = readKotlin(f, [bodyFrom, t.body[1]], t, depth + 1);
        t.types = inner.types; t.fields.push(...inner.fields); t.methods = inner.methods;
        for (const m of t.methods) m.owner = t;
      }
    } else if (word === "fun" || word === "constructor") {
      let j = i + word.length;
      while (j < to && code[j] !== "(" && code[j] !== "{" && code[j] !== "=") j++;
      // "fun (A) -> B.name(" does not occur; "fun <T> List<T>.name(" does.
      const head = code.slice(i + word.length, j).trim().replace(/^<[\s\S]*?>\s+(?=[\w$`])/, "");
      const m = /^(?:([\s\S]+)\.)?\s*`?([^`.]*?)`?$/.exec(head);
      const e = code[j] === "(" ? Math.min(closing.get(j) ?? to, to) : j;
      const list = code[j] === "(" ? params([j + 1, e]) : [];
      let k = space(e + 1), returns = "";
      if (code[k] === ":" && word === "fun") { const t = typeAt(k + 1); returns = clean(code.slice(...t)); k = space(t[1]); }
      else if (code[k] === ":") { while (k < to && code[k] !== "{" && code[k] !== "\n") k = code[k] === "(" ? (closing.get(k) ?? to) + 1 : k + 1; }
      let body: Span | null = null;
      const headerEnd = Math.min(Math.max(e + 1, code[k] === "{" || code[k] === "=" ? k : e + 1), to);
      if (code[k] === "{") { const close = Math.min(closing.get(k) ?? to, to); body = [k + 1, close]; end = close + 1; }
      else if (code[k] === "=") { end = expressionEnd(k + 1); body = [k + 1, end]; }
      else end = Math.min(e + 1, to);
      const name = word === "constructor" ? outer?.name ?? "constructor" : m?.[2].trim() ?? "";
      if (name) out.methods.push({ name, at: i, header: [from, headerEnd], params: list.map(({ name: n, type, annotations }) => ({ name: n, type, annotations })), returns, annotations: annotationsIn(code, [from, headerEnd]), body, end, ...(word === "constructor" ? { constructor: true } : {}), ...(m?.[1] ? { receiver: clean(m[1]) } : {}) });
    } else if (word === "val" || word === "var") {
      const m = /^(?:<[^>]*>\s*)?(?:[\w$.<>?]+\.)?`?([\w$]+)`?/.exec(code.slice(space(i + 3), space(i + 3) + 300));
      let j = space(i + 3) + (m?.[0].length ?? 0), type = "", init: Span | null = null;
      const colon = space(j);
      if (code[colon] === ":") { const t = typeAt(colon + 1); type = clean(code.slice(...t)); j = t[1]; }
      const next = space(j);
      if (code[next] === "=" || /^by\b/.test(code.slice(next, next + 3))) { end = expressionEnd(next + 1); init = [next + 1 + (code[next] === "=" ? 0 : 1), end]; }
      else end = j;
      if (m) {
        // val x = OrderClient(...): the type is the one constructed.
        if (!type && init) type = /^\s*([A-Z][\w$]*)\s*(?:<[^()]*>)?\s*\(/.exec(code.slice(...init))?.[1] ?? "";
        out.fields.push({ name: m[1], type, init, at: i, annotations: annotationsIn(code, [from, i]) });
      }
    } else if (word === "init") { const open = space(i + 4); end = code[open] === "{" ? (closing.get(open) ?? to) + 1 : i + 4; }
    else end = expressionEnd(i); // typealias
    i = Math.max(end, i + word.length) - 1;
    start = i + 1;
  }
  return out;
}

export function parseJvm(file: string, content: string): JvmFile {
  const kotlin = file.endsWith(".kt");
  const code = jvmCode(file, content);
  const f: JvmFile = { file, kotlin, pkg: packageOf(file, code), code, text: jvmText(file, content), imports: jvmImports(file, code), types: [], all: [], functions: [], closing: closings(code), lineAt: lineReader(code) };
  const pkg = /^[ \t]*package\b[^\n;]*/m.exec(code);
  const from = f.imports.length ? f.imports[f.imports.length - 1].end : pkg ? pkg.index + pkg[0].length : 0;
  const read = (kotlin ? readKotlin : readJava)(f, [code[from] === ";" ? from + 1 : from, code.length], undefined, 0);
  f.types = read.types;
  if (kotlin) f.functions = read.methods;
  return f;
}

/** "List<Order>?" -> { name: "List", args: ["Order"] }; the last part of a qualified name. */
export function typeName(type: string): { name: string; qualified: string; args: string[] } {
  const t = clean(type).replace(/[?!]+$/, "").replace(/(\[\])+$/, "");
  const open = t.indexOf("<");
  const qualified = (open < 0 ? t : t.slice(0, open)).replace(/^(?:out|in|final)\s+/, "");
  const args = open < 0 ? [] : listOf(t, [open + 1, t.lastIndexOf(">") > open ? t.lastIndexOf(">") : t.length]).map(a => a.replace(/^(?:out|in|\? extends|\? super)\s+/, ""));
  return { name: qualified.split(".").pop()!, qualified, args };
}
