// Reads source files with the TypeScript compiler API (syntax only: no type checking, nothing executed) for the C4
// container analysis: what each file imports, whether it starts a browser application or a server, which known SDK and
// driver calls it makes, the service URLs written in it; then the HTTP calls a client makes (through any wrapper it
// defines) and the routes a server declares (Express routers mounted through imports and factories, NestJS
// controllers). Production form of the C4-F02 probe (v7). Configuration files are parsed as text, never run; values of
// environment variables are never read (an import.meta.env or process.env reference stays a placeholder).
import path from "node:path";
import ts from "typescript";
import { BASE, fallbackPath, type ClientCall, type DevProxy, type ServerRoute } from "../../domain/c4/endpoints.js";
import { CALL_SIGNATURES, DIALECTS, SERVICE_PATHS, moduleOf } from "../../domain/c4/integrations.js";
import type { FileSignals, SourceRef } from "../../domain/c4/types.js";

const p = path.posix;
const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];
const EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts"];
const nameOf = (n: ts.Node | undefined): string | null => (n && (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) ? n.text : null);
const isStringy = (n: ts.Node | undefined): n is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral => !!n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n));

interface Binding { spec: string; resolved: string | null; imported: string } // imported: "default", "*" or a name
export interface Mod {
  file: string;
  sf: ts.SourceFile;
  lines: string[];
  bindings: Map<string, Binding>;
  decls: Map<string, ts.Node>;
}

/** Path aliases of one tsconfig/jsconfig folder ("@/*" -> "src/*"), and its baseUrl. */
interface AliasSet { dir: string; baseUrl: string | null; paths: { prefix: string; targets: string[]; exact: boolean }[] }

export class SourceIndex {
  readonly mods = new Map<string, Mod>();
  /** The Java files read, as text: javaRoutes.ts reads them; nothing here does. */
  readonly javaTexts = new Map<string, string>();
  private readonly aliasSets: AliasSet[] = [];

  /** `texts`: source files by repository path; `configs`: tsconfig/jsconfig texts by path; `allFiles`: every path of the tree. */
  constructor(texts: Map<string, string>, configs: Map<string, string>, private readonly allFiles: Set<string>) {
    for (const [file, text] of configs) this.readConfig(file, text, configs, 0);
    this.aliasSets.sort((a, b) => b.dir.length - a.dir.length);
    for (const [file, text] of [...texts].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const kind = file.endsWith("x") ? ts.ScriptKind.TSX : file.endsWith(".ts") || file.endsWith(".mts") || file.endsWith(".cts") ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
      this.mods.set(file, { file, sf, lines: text.split(/\r?\n/), bindings: new Map(), decls: new Map() });
    }
    for (const mod of this.mods.values()) this.indexModule(mod);
  }

  private readConfig(file: string, text: string, configs: Map<string, string>, depth: number, into?: AliasSet): void {
    const parsed = ts.parseConfigFileTextToJson(file, text).config as { extends?: string; compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | undefined;
    if (!parsed) return;
    const dir = p.dirname(file) === "." ? "" : p.dirname(file);
    const set = into ?? { dir, baseUrl: null, paths: [] };
    if (typeof parsed.extends === "string" && parsed.extends.startsWith(".") && depth < 3) {
      const base = p.normalize(p.join(dir, parsed.extends.endsWith(".json") ? parsed.extends : `${parsed.extends}.json`));
      const baseText = configs.get(base);
      if (baseText) this.readConfig(base, baseText, configs, depth + 1, set);
    }
    const opts = parsed.compilerOptions ?? {};
    if (typeof opts.baseUrl === "string") set.baseUrl = p.normalize(p.join(dir, opts.baseUrl)).replace(/^\.$/, "");
    for (const [key, targets] of Object.entries(opts.paths ?? {})) {
      if (!Array.isArray(targets)) continue;
      const root = set.baseUrl ?? dir;
      set.paths.push({ prefix: key.replace(/\*$/, ""), exact: !key.endsWith("*"), targets: targets.filter(t => typeof t === "string").map(t => p.normalize(p.join(root, t.replace(/\*$/, ""))).replace(/^\.$/, "")) });
    }
    if (!into && (set.paths.length || set.baseUrl !== null)) {
      const same = this.aliasSets.find(a => a.dir === set.dir);
      if (same) { same.paths.push(...set.paths); same.baseUrl ??= set.baseUrl; } else this.aliasSets.push(set);
    }
  }

  private fileFor(base: string): string | null {
    const clean = base.replace(/^\.\//, "").replace(/\/$/, "");
    const stripped = clean.replace(/\.(m?js|cjs|jsx)$/, "");
    for (const c of [clean, ...EXTENSIONS.map(e => stripped + e), ...EXTENSIONS.map(e => `${clean}/index${e}`)]) if (this.allFiles.has(c) && this.mods.has(c)) return c;
    return null;
  }

  /** The repository file a specifier names from `from` (relative paths, tsconfig paths and baseUrl), or null (a package). */
  resolve(from: string, spec: string): string | null {
    if (spec.startsWith(".")) return this.fileFor(p.normalize(p.join(p.dirname(from), spec)));
    const set = this.aliasSets.find(a => a.dir === "" || from.startsWith(`${a.dir}/`));
    if (!set) return null;
    for (const alias of set.paths) {
      if (alias.exact ? spec !== alias.prefix : !spec.startsWith(alias.prefix)) continue;
      for (const t of alias.targets) { const hit = this.fileFor(alias.exact ? t : p.join(t, spec.slice(alias.prefix.length))); if (hit) return hit; }
    }
    if (set.baseUrl !== null) return this.fileFor(p.join(set.baseUrl, spec));
    return null;
  }

  private bind(mod: Mod, local: string, spec: string, imported: string) {
    mod.bindings.set(local, { spec, resolved: this.resolve(mod.file, spec), imported });
  }

  private indexModule(mod: Mod) {
    const requireOf = (e: ts.Expression | undefined): string | null =>
      e && ts.isCallExpression(e) && nameOf(e.expression) === "require" && isStringy(e.arguments[0]) ? e.arguments[0].text : null;
    for (const st of mod.sf.statements) {
      if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier) && st.importClause) {
        const spec = st.moduleSpecifier.text;
        if (st.importClause.name) this.bind(mod, st.importClause.name.text, spec, "default");
        const nb = st.importClause.namedBindings;
        if (nb && ts.isNamespaceImport(nb)) this.bind(mod, nb.name.text, spec, "*");
        if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) this.bind(mod, el.name.text, spec, (el.propertyName ?? el.name).text);
      }
      if (ts.isImportEqualsDeclaration(st) && ts.isExternalModuleReference(st.moduleReference) && ts.isStringLiteral(st.moduleReference.expression)) this.bind(mod, st.name.text, st.moduleReference.expression.text, "*");
      if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) mod.decls.set(st.name.text, st);
      if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)) mod.decls.set("default", st);
      if (ts.isExportAssignment(st)) mod.decls.set("default", st.expression);
      if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) {
        const spec = requireOf(d.initializer);
        if (spec && ts.isIdentifier(d.name)) this.bind(mod, d.name.text, spec, "*");
        else if (spec && ts.isObjectBindingPattern(d.name)) {
          for (const el of d.name.elements) if (ts.isIdentifier(el.name)) this.bind(mod, el.name.text, spec, nameOf(el.propertyName) ?? el.name.text);
        } else if (ts.isIdentifier(d.name) && d.initializer) mod.decls.set(d.name.text, d.initializer);
      }
      // CommonJS exports: module.exports = x, module.exports.name = x, exports.name = x
      if (ts.isExpressionStatement(st) && ts.isBinaryExpression(st.expression) && st.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const left = st.expression.left.getText(mod.sf);
        const m = left.match(/^(?:module\.)?exports(?:\.([A-Za-z_$][\w$]*))?$/);
        if (m && (m[1] || left.startsWith("module."))) mod.decls.set(m[1] ?? "default", st.expression.right);
      }
    }
  }

  /** The declaration an identifier names in `mod`: local, or imported from another indexed file (default, named, CommonJS). */
  declOf(mod: Mod, name: string, depth = 0): { mod: Mod; node: ts.Node } | null {
    if (depth > 6) return null;
    const local = mod.decls.get(name);
    // `export default api` / `module.exports = router`: follow the name to what it was declared as.
    if (local && ts.isIdentifier(local) && local.text !== name && (mod.decls.has(local.text) || mod.bindings.has(local.text))) return this.declOf(mod, local.text, depth + 1);
    if (local) return { mod, node: local };
    const b = mod.bindings.get(name);
    if (!b?.resolved) return null;
    const target = this.mods.get(b.resolved);
    if (!target) return null;
    if (b.imported === "*") { const def = target.decls.get("default"); return def ? { mod: target, node: def } : null; }
    return this.declOf(target, b.imported, depth + 1);
  }

  line(mod: Mod, node: ts.Node): number { return mod.sf.getLineAndCharacterOfPosition(node.getStart(mod.sf)).line + 1; }
  code(mod: Mod, node: ts.Node): string { return (mod.lines[this.line(mod, node) - 1] ?? "").trim().slice(0, 200); }
  ref(mod: Mod, node: ts.Node): SourceRef { return { file: mod.file, line: this.line(mod, node), code: this.code(mod, node) }; }
}

// ---------- per-file signals ----------

const bindingModule = (mod: Mod, local: string) => { const b = mod.bindings.get(local); return b ? { module: moduleOf(b.spec), imported: b.imported } : null; };
const CLIENT_ROOTS: { module: string; names: string[]; members?: string[] }[] = [
  { module: "react-dom", names: ["createRoot", "hydrateRoot", "render", "hydrate"], members: ["render", "hydrate", "createRoot", "hydrateRoot"] },
  { module: "vue", names: ["createApp", "createSSRApp"] },
  { module: "@angular/platform-browser", names: ["bootstrapApplication"] },
  { module: "@angular/platform-browser-dynamic", names: ["platformBrowserDynamic"] },
  { module: "solid-js", names: ["render", "hydrate"] },
  { module: "preact", names: ["render", "hydrate"] },
  { module: "svelte", names: ["mount", "hydrate"] },
];
const SERVER_APPS: { module: string; call?: string[]; construct?: string[]; member?: [string, string][] }[] = [
  { module: "express", call: ["default", "*"] },
  { module: "fastify", call: ["default", "*", "fastify"] },
  { module: "koa", construct: ["default", "*"] },
  { module: "hono", construct: ["Hono"] },
  { module: "@nestjs/core", member: [["NestFactory", "create"]] },
  { module: "@hapi/hapi", member: [["*", "server"], ["default", "server"]] },
  { module: "restify", member: [["*", "createServer"], ["default", "createServer"]] },
];
const SERVER_MODULES = new Set(["express", "fastify", "koa", "hono", "@nestjs/core", "@hapi/hapi", "restify", "http", "https", "http2"]);

/** Static text of a string, a template (placeholders as {}) or a concatenation of them; null for anything else. */
function staticText(e: ts.Node): string | null {
  if (isStringy(e)) return e.text;
  if (ts.isTemplateExpression(e)) return e.head.text + e.templateSpans.map(s => `{}${s.literal.text}`).join("");
  return null;
}

export function fileSignals(index: SourceIndex, mod: Mod): FileSignals {
  const s: FileSignals = { file: mod.file, imports: [], calls: [], urls: [] };
  const addImport = (spec: string, node: ts.Node, typeOnly: boolean, dynamic: boolean, extra: { names?: string[]; reexport?: "*" | Record<string, string> } = {}) => {
    const resolved = index.resolve(mod.file, spec);
    s.imports.push({ spec, line: index.line(mod, node), typeOnly, dynamic, ...(resolved ? { resolved } : {}), ...extra });
  };
  const importsModule = new Set<string>();
  for (const b of mod.bindings.values()) { const m = moduleOf(b.spec); if (m) importsModule.add(m); }
  const sigByModule = CALL_SIGNATURES.filter(sig => importsModule.has(sig.module));
  const call = (name: string, node: ts.Node) => { const dialect = dialectOf(node); s.calls.push({ name, line: index.line(mod, node), code: index.code(mod, node), ...(dialect ? { dialect } : {}) }); };

  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const clause = n.importClause;
      const typeOnly = !!clause && (clause.isTypeOnly || (!clause.name && !!clause.namedBindings && ts.isNamedImports(clause.namedBindings) && clause.namedBindings.elements.length > 0 && clause.namedBindings.elements.every(e => e.isTypeOnly)));
      // The names it uses from the module; a namespace import or a bare `import "x"` takes the whole module.
      const nb = clause?.namedBindings;
      const whole = !clause || (!!nb && ts.isNamespaceImport(nb));
      const names = whole ? undefined : [...(clause!.name ? ["default"] : []), ...(nb && ts.isNamedImports(nb) ? nb.elements.filter(e => !e.isTypeOnly).map(e => (e.propertyName ?? e.name).text) : [])];
      addImport(n.moduleSpecifier.text, n, typeOnly, false, names ? { names } : {});
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      const ec = n.exportClause;
      const reexport: "*" | Record<string, string> = !ec ? "*" : ts.isNamespaceExport(ec) ? { [ec.name.text]: "*" }
        : Object.fromEntries(ec.elements.filter(e => !e.isTypeOnly).map(e => [e.name.text, (e.propertyName ?? e.name).text]));
      addImport(n.moduleSpecifier.text, n, n.isTypeOnly || (typeof reexport === "object" && !Object.keys(reexport).length), false, { reexport });
    } else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteral(n.moduleReference.expression)) {
      addImport(n.moduleReference.expression.text, n, n.isTypeOnly, false);
    } else if (ts.isCallExpression(n)) {
      const callee = n.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword && isStringy(n.arguments[0])) addImport(n.arguments[0].text, n, false, true);
      if (nameOf(callee) === "require" && isStringy(n.arguments[0])) addImport(n.arguments[0].text, n, false, false);
      readCall(n);
    } else if (ts.isNewExpression(n)) {
      readNew(n);
    } else if (isStringy(n) || ts.isTemplateExpression(n)) {
      const text = staticText(n);
      if (text) {
        if (/^(https?|wss?):\/\//i.test(text) || SERVICE_PATHS.some(([re]) => re.test(text))) s.urls.push({ url: text, line: index.line(mod, n), code: index.code(mod, n) });
        if (text === "text/event-stream") s.sse ??= index.ref(mod, n);
        if (text === "application/json") s.calls.push({ name: "http:json", line: index.line(mod, n) });
      }
    }
    n.forEachChild(visit);
  };

  function readCall(n: ts.CallExpression) {
    const callee = n.expression;
    const id = nameOf(callee);
    // browser application roots
    if (!s.clientRoot) {
      const b = id ? bindingModule(mod, id) : null;
      const root = b && CLIENT_ROOTS.find(r => b.module === r.module || b.module?.startsWith(`${r.module}/`));
      if (root && b && root.names.includes(b.imported === "default" || b.imported === "*" ? id! : b.imported)) s.clientRoot = index.ref(mod, n);
      if (!s.clientRoot && ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
        const ob = bindingModule(mod, callee.expression.text);
        const r = ob && CLIENT_ROOTS.find(x => (ob.module === x.module || ob.module?.startsWith(`${x.module}/`)) && x.members?.includes(callee.name.text));
        if (r) s.clientRoot = index.ref(mod, n);
      }
    }
    // server applications
    if (!s.serverApp) {
      const b = id ? bindingModule(mod, id) : null;
      if (b && SERVER_APPS.some(a => a.module === b.module && a.call?.includes(b.imported))) s.serverApp = index.ref(mod, n);
      if (!s.serverApp && ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression)) {
        const ob = bindingModule(mod, callee.expression.text);
        if (ob && SERVER_APPS.some(a => a.module === ob.module && a.member?.some(([imp, member]) => (imp === ob.imported || imp === callee.expression.getText()) && member === callee.name.text))) s.serverApp = index.ref(mod, n);
      }
    }
    if (!s.listen && ts.isPropertyAccessExpression(callee) && callee.name.text === "listen" && n.arguments.length && [...importsModule].some(m => SERVER_MODULES.has(m))) {
      s.listen = index.ref(mod, n);
      const port = readPort(index, mod, n.arguments[0]);
      if (port) { s.listenPort = port.port; if (port.fromDefault) s.listenPortFromDefault = true; }
    }
    if (ts.isPropertyAccessExpression(callee) && callee.name.text === "json" && ts.isIdentifier(callee.expression)) {
      const ob = bindingModule(mod, callee.expression.text);
      if (ob && (ob.module === "express" || ob.module === "body-parser")) s.calls.push({ name: "http:json-parser", line: index.line(mod, n) });
    }
    // known SDK, driver and service calls
    for (const sig of sigByModule) {
      let hit = false;
      if (sig.members && id) { const b = bindingModule(mod, id); hit = !!b && b.module === sig.module && sig.members.includes(b.imported); }
      if (!hit && sig.members && ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && sig.members.includes(callee.name.text)) {
        const ob = bindingModule(mod, callee.expression.text); hit = !!ob && ob.module === sig.module && (ob.imported === "default" || ob.imported === "*");
      }
      if (!hit && sig.anyReceiver && ts.isPropertyAccessExpression(callee) && sig.anyReceiver.includes(callee.name.text)) hit = true;
      if (!hit && sig.staticOf && ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && sig.staticOf.members.includes(callee.name.text)) {
        const ob = bindingModule(mod, callee.expression.text); hit = !!ob && ob.module === sig.module && ob.imported === sig.staticOf.name;
      }
      if (hit && sig.command) hit = isStringy(n.arguments[0]) && n.arguments[0].text === sig.command;
      if (hit) { call(sig.name, n); break; }
    }
  }
  function readNew(n: ts.NewExpression) {
    const id = nameOf(n.expression);
    if (id === "EventSource" && !mod.bindings.has(id)) s.sse ??= index.ref(mod, n);
    const target = id ? bindingModule(mod, id) : ts.isPropertyAccessExpression(n.expression) && ts.isIdentifier(n.expression.expression) ? bindingModule(mod, n.expression.expression.text) : null;
    if (!target) return;
    const ctorName = id ? (target.imported === "default" || target.imported === "*" ? "default" : target.imported) : (n.expression as ts.PropertyAccessExpression).name.text;
    if (!s.serverApp && SERVER_APPS.some(a => a.module === target.module && a.construct?.some(c => c === ctorName || (c === "*" && target.imported === "*")))) s.serverApp = index.ref(mod, n);
    for (const sig of sigByModule) if (sig.module === target.module && sig.constructors?.includes(ctorName)) { call(sig.name, n); break; }
  }

  visit(mod.sf);
  const exported = exportedNames(mod);
  if (exported.length) s.exports = exported;
  return s;
}

const hasModifier = (n: ts.Node, kind: ts.SyntaxKind) => !!(ts.canHaveModifiers(n) && ts.getModifiers(n)?.some(m => m.kind === kind));
/** The names a module declares and exports itself (ES exports and CommonJS exports.x / module.exports). */
function exportedNames(mod: Mod): string[] {
  const out = new Set<string>();
  for (const st of mod.sf.statements) {
    if (hasModifier(st, ts.SyntaxKind.ExportKeyword)) {
      if (hasModifier(st, ts.SyntaxKind.DefaultKeyword)) out.add("default");
      else if (ts.isVariableStatement(st)) for (const d of st.declarationList.declarations) { if (ts.isIdentifier(d.name)) out.add(d.name.text); }
      else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isEnumDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st) || ts.isModuleDeclaration(st)) && st.name && ts.isIdentifier(st.name)) out.add(st.name.text);
    }
    if (ts.isExportAssignment(st)) out.add("default");
    if (ts.isExportDeclaration(st) && !st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) for (const e of st.exportClause.elements) out.add(e.name.text);
  }
  for (const k of mod.decls.keys()) if (k === "default" && /module\.exports|exports\./.test(mod.sf.text)) out.add("default");
  for (const m of mod.sf.text.matchAll(/(?:^|[^.\w])(?:module\.)?exports\.([A-Za-z_$][\w$]*)\s*=/g)) out.add(m[1]);
  return [...out].sort();
}

/** The value of a `const` named `name` in the blocks around `at` (a const inside the function that calls listen); a
 * `let` or `var` may be assigned again, so it is not read. */
function localDecl(at: ts.Node, name: string): ts.Expression | null {
  for (let n: ts.Node | undefined = at.parent; n; n = n.parent) {
    const statements = ts.isBlock(n) || ts.isSourceFile(n) ? n.statements : null;
    if (!statements) continue;
    for (const st of statements) if (ts.isVariableStatement(st) && st.declarationList.flags & ts.NodeFlags.Const) for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) return d.initializer;
  }
  return null;
}

/** A port written in code: a number, or the default after an environment variable (PORT ?? 3001, then fromDefault);
 * never the variable's value. */
export function readPort(index: SourceIndex, mod: Mod, e: ts.Expression | undefined, depth = 0): { port: number; fromDefault: boolean } | null {
  if (!e || depth > 6) return null;
  const ok = (n: number) => (Number.isInteger(n) && n > 0 && n < 65536 ? { port: n, fromDefault: false } : null);
  if (ts.isNumericLiteral(e)) return ok(Number(e.text));
  if (isStringy(e)) return /^\d+$/.test(e.text) ? ok(Number(e.text)) : null;
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return readPort(index, mod, e.expression, depth + 1);
  if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.PlusToken) return readPort(index, mod, e.operand, depth + 1);
  if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
    const left = readPort(index, mod, e.left, depth + 1);
    if (left) return left;
    const right = readPort(index, mod, e.right, depth + 1);
    return right ? { port: right.port, fromDefault: true } : null;
  }
  if (ts.isCallExpression(e) && ["Number", "parseInt"].includes(nameOf(e.expression) ?? "")) return readPort(index, mod, e.arguments[0], depth + 1);
  if (ts.isIdentifier(e)) {
    const local = localDecl(e, e.text);
    if (local) return readPort(index, mod, local, depth + 1);
    const d = index.declOf(mod, e.text);
    return d && ts.isExpression(d.node) ? readPort(index, d.mod, d.node as ts.Expression, depth + 1) : null;
  }
  return null;
}
export const portOf = (index: SourceIndex, mod: Mod, e: ts.Expression | undefined) => readPort(index, mod, e)?.port ?? null;

/** The database dialect an ORM call is configured with (type: 'postgres', dialect: 'mysql', client: 'pg'), if written. */
function dialectOf(n: ts.Node): string | undefined {
  let found: string | undefined;
  const visit = (x: ts.Node): void => {
    if (found) return;
    if (ts.isPropertyAssignment(x) && ["type", "dialect", "client"].includes(nameOf(x.name) ?? (isStringy(x.name) ? x.name.text : "")) && isStringy(x.initializer) && DIALECTS[x.initializer.text]) found = x.initializer.text;
    x.forEachChild(visit);
  };
  n.forEachChild(visit);
  return found;
}

// ---------- URL expressions into patterns ----------

type Env = Map<string, string>;
function returnedExpression(fn: ts.FunctionLikeDeclaration): ts.Expression | null {
  if (!fn.body) return null;
  if (!ts.isBlock(fn.body)) return fn.body;
  const ret = fn.body.statements.find(ts.isReturnStatement);
  return ret?.expression ?? null;
}
const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration => ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n);

export function evalUrl(index: SourceIndex, mod: Mod, e: ts.Expression | undefined, env: Env, depth = 0): string {
  if (!e || depth > 8) return "*";
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return evalUrl(index, mod, e.expression, env, depth);
  if (isStringy(e)) return e.text;
  if (ts.isTemplateExpression(e)) return e.head.text + e.templateSpans.map(span => evalUrl(index, mod, span.expression, env, depth + 1) + span.literal.text).join("");
  if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken) return evalUrl(index, mod, e.left, env, depth + 1) + evalUrl(index, mod, e.right, env, depth + 1);
  if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) {
    const left = evalUrl(index, mod, e.left, env, depth + 1);
    if (left.startsWith(BASE)) {
      // The default written after an environment variable, kept whole: its host and port say which server it names
      // (the variable may override it), its path is the base path ("{BASE}(http://localhost:3000/api)").
      const fallback = evalUrl(index, mod, e.right, env, depth + 1);
      return BASE + (/^https?:\/\/[^()\s]+$/.test(fallback) || /^\/[^()\s]*$/.test(fallback) ? `(${fallback})` : "");
    }
    return left === "*" ? evalUrl(index, mod, e.right, env, depth + 1) : left;
  }
  // Any expression that reads the environment is a base URL whose value is not read (probe v7 semantics).
  if (/import\.meta\.env|process\.env/.test(e.getText(mod.sf))) return BASE;
  if (ts.isConditionalExpression(e)) {
    const a = evalUrl(index, mod, e.whenTrue, env, depth + 1), b = evalUrl(index, mod, e.whenFalse, env, depth + 1);
    return a === b ? a : "*";
  }
  if (ts.isIdentifier(e)) {
    if (env.has(e.text)) return env.get(e.text)!;
    // A const declared in the function around the call (const API = import.meta.env.X ?? "http://localhost:3000").
    const local = localDecl(e, e.text);
    if (local && !isFn(local) && !ts.isObjectLiteralExpression(local) && !(ts.isCallExpression(local) && !["encodeURIComponent", "String", "encodeURI"].includes(nameOf(local.expression) ?? ""))) return evalUrl(index, mod, local, env, depth + 1);
    const d = index.declOf(mod, e.text);
    if (d && ts.isExpression(d.node) && !isFn(d.node) && !ts.isCallExpression(d.node) && !ts.isObjectLiteralExpression(d.node)) return evalUrl(index, d.mod, d.node as ts.Expression, new Map(), depth + 1);
    return `{${e.text}}`;
  }
  if (ts.isCallExpression(e)) {
    const callee = nameOf(e.expression);
    if (callee === "encodeURIComponent" || callee === "String" || callee === "encodeURI") return `{${e.arguments[0]?.getText(mod.sf) ?? "x"}}`;
    if (callee) {
      // A helper that builds a path (base(projectId) => `/projects/${id}`): inlined with its arguments bound.
      const d = index.declOf(mod, callee);
      const fn = d && isFn(d.node) ? d.node : null;
      const ret = fn && returnedExpression(fn);
      if (d && fn && ret) {
        const inner: Env = new Map();
        fn.parameters.forEach((prm, i) => { if (ts.isIdentifier(prm.name)) inner.set(prm.name.text, e.arguments[i] ? evalUrl(index, mod, e.arguments[i], env, depth + 1) : `{${prm.name.text}}`); });
        return evalUrl(index, d.mod, ret, inner, depth + 1);
      }
    }
    return "*";
  }
  // A property of a wrapper's options parameter, bound by name ("options.url").
  if (ts.isPropertyAccessExpression(e)) return (ts.isIdentifier(e.expression) ? env.get(`${e.expression.text}.${e.name.text}`) : undefined) ?? `{${e.name.text}}`;
  return "*";
}

// ---------- client: request sinks, wrappers, call sites ----------

/** `urlKey`: the URL is this property of the parameter, an options object (request({ url, method })). */
interface Wrapper { urlParam: number; urlKey?: string; methodDefault?: string; optsParam: number | null; methodFixed: string | null; via: string; prefix: string; sse: boolean; json: boolean }
/** Options that ask for a server-sent event stream (Accept: text/event-stream). */
const asksSse = (e: ts.Node | undefined, sf: ts.SourceFile) => !!e && e.getText(sf).includes("text/event-stream");
/** Options that send JSON (a JSON content type, a JSON.stringify body). */
const asksJson = (e: ts.Node | undefined, sf: ts.SourceFile) => !!e && /application\/json|JSON\.stringify/.test(e.getText(sf));
/** The response of this call is read as JSON in the same expression: fetch(url).then(r => r.json()), (await fetch(url)).json(). */
function readsJson(call: ts.Node, sf: ts.SourceFile): boolean {
  let top: ts.Node = call;
  while (top.parent && (ts.isPropertyAccessExpression(top.parent) || ts.isCallExpression(top.parent) || ts.isAwaitExpression(top.parent) || ts.isParenthesizedExpression(top.parent) || ts.isNonNullExpression(top.parent) || ts.isAsExpression(top.parent))) top = top.parent;
  return top !== call && /\.json\(\s*\)/.test(top.getText(sf).slice(call.getText(sf).length));
}
const METHOD_RE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/i;
const FETCH_MODULES = new Set(["node-fetch", "cross-fetch", "isomorphic-fetch", "undici"]);
function methodFromOpts(e: ts.Expression | undefined): string | null {
  if (!e) return "GET";
  if (ts.isObjectLiteralExpression(e)) {
    const prop = e.properties.find(x => ts.isPropertyAssignment(x) && nameOf(x.name) === "method") as ts.PropertyAssignment | undefined;
    if (!prop) return e.properties.some(x => ts.isSpreadAssignment(x) || (ts.isShorthandPropertyAssignment(x) && x.name.text === "method")) ? null : "GET";
    return isStringy(prop.initializer) ? prop.initializer.text.toUpperCase() : null;
  }
  // an options helper called with the method first: json('PATCH', body), init('DELETE')
  if (ts.isCallExpression(e) && isStringy(e.arguments[0]) && METHOD_RE.test(e.arguments[0].text)) return e.arguments[0].text.toUpperCase();
  return null;
}
/** The names an options object gives a request's URL. */
const URL_KEYS = new Set(["url", "uri", "path", "endpoint"]);
/** What a function's options parameter is called inside it: "options.url" and the names taken out of it ({ url }). */
function optionNames(fn: ts.FunctionLikeDeclaration, i: number): { name: string; key: string; initial?: ts.Expression }[] {
  const out: { name: string; key: string; initial?: ts.Expression }[] = [];
  const pattern = (b: ts.BindingName) => {
    if (ts.isObjectBindingPattern(b)) for (const x of b.elements) if (!x.dotDotDotToken && ts.isIdentifier(x.name)) out.push({ name: x.name.text, key: (x.propertyName && nameOf(x.propertyName)) || x.name.text, ...(x.initializer ? { initial: x.initializer } : {}) });
  };
  const param = fn.parameters[i].name;
  if (!ts.isIdentifier(param)) { pattern(param); return out; }
  for (const key of [...URL_KEYS, "method"]) out.push({ name: `${param.text}.${key}`, key });
  if (fn.body && ts.isBlock(fn.body)) for (const s of fn.body.statements) if (ts.isVariableStatement(s))
    for (const d of s.declarationList.declarations) if (d.initializer && ts.isIdentifier(d.initializer) && d.initializer.text === param.text) pattern(d.name);
  return out;
}
function literalMethod(e: ts.Expression): string | null {
  if (ts.isCallExpression(e)) return isStringy(e.arguments[0]) && METHOD_RE.test(e.arguments[0].text) ? e.arguments[0].text.toUpperCase() : null;
  if (!ts.isObjectLiteralExpression(e)) return null;
  const prop = e.properties.find(x => ts.isPropertyAssignment(x) && nameOf(x.name) === "method") as ts.PropertyAssignment | undefined;
  return prop && isStringy(prop.initializer) ? prop.initializer.text.toUpperCase() : null;
}

/** The HTTP calls the files of one client container make, and the base path its wrappers or axios instances prepend. */
export function clientCalls(index: SourceIndex, files: string[]): { calls: ClientCall[]; basePath: string | null } {
  const mods = files.map(f => index.mods.get(f)).filter((m): m is Mod => !!m);
  const inScope = new Set(mods.map(m => m.file));
  const axiosNames = new Set<string>();
  const instancePrefix = new Map<string, string>(); // "file#name" of an axios instance -> its baseURL pattern
  for (const mod of mods) for (const [local, b] of mod.bindings) if (moduleOf(b.spec) === "axios" && (b.imported === "default" || b.imported === "*")) axiosNames.add(`${mod.file}#${local}`);
  const keyOf = (mod: Mod, name: string): string | null => {
    const d = index.declOf(mod, name);
    if (!d) return mod.bindings.has(name) && moduleOf(mod.bindings.get(name)!.spec) === "axios" ? `${mod.file}#${name}` : null;
    const local = [...d.mod.decls].find(([, v]) => v === d.node)?.[0] ?? name;
    return `${d.mod.file}#${local}`;
  };
  // axios.create({ baseURL }) instances
  for (const mod of index.mods.values()) {
    for (const [local, node] of mod.decls) {
      if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression) || node.expression.name.text !== "create" || !ts.isIdentifier(node.expression.expression)) continue;
      if (!axiosNames.has(`${mod.file}#${node.expression.expression.text}`) && moduleOf(mod.bindings.get(node.expression.expression.text)?.spec ?? "") !== "axios") continue;
      const cfg = node.arguments[0];
      const prop = cfg && ts.isObjectLiteralExpression(cfg) ? cfg.properties.find(x => ts.isPropertyAssignment(x) && nameOf(x.name) === "baseURL") as ts.PropertyAssignment | undefined : undefined;
      instancePrefix.set(`${mod.file}#${local}`, prop ? evalUrl(index, mod, prop.initializer, new Map()) : "");
    }
  }
  const isAxios = (mod: Mod, name: string) => { const k = keyOf(mod, name); return !!k && (axiosNames.has(k) || instancePrefix.has(k)); };
  const wrappers = new Map<string, Wrapper>();

  const sinkOf = (mod: Mod, c: ts.CallExpression): { url: ts.Expression | undefined; method: string | null; via: string; opts?: ts.Expression; prefix: string; sse: boolean; json: boolean } | null => {
    const callee = c.expression;
    if (ts.isIdentifier(callee) && callee.text === "fetch" && (!mod.bindings.has("fetch") || FETCH_MODULES.has(moduleOf(mod.bindings.get("fetch")!.spec) ?? ""))) return { url: c.arguments[0], method: methodFromOpts(c.arguments[1]), via: "fetch", opts: c.arguments[1], prefix: "", sse: asksSse(c.arguments[1], mod.sf), json: asksJson(c.arguments[1], mod.sf) };
    if (ts.isIdentifier(callee) && isAxios(mod, callee.text)) {
      const cfg = c.arguments[0];
      if (cfg && ts.isObjectLiteralExpression(cfg)) {
        const url = cfg.properties.find(x => ts.isPropertyAssignment(x) && nameOf(x.name) === "url") as ts.PropertyAssignment | undefined;
        // axios sends and parses JSON unless told otherwise.
        return { url: url?.initializer, method: methodFromOpts(cfg), via: callee.text, prefix: instancePrefix.get(keyOf(mod, callee.text)!) ?? "", sse: asksSse(cfg, mod.sf), json: true };
      }
      return { url: cfg, method: methodFromOpts(c.arguments[1]), via: callee.text, opts: c.arguments[1], prefix: instancePrefix.get(keyOf(mod, callee.text)!) ?? "", sse: asksSse(c.arguments[1], mod.sf), json: true };
    }
    if (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && METHODS.includes(callee.name.text) && isAxios(mod, callee.expression.text))
      return { url: c.arguments[0], method: callee.name.text.toUpperCase(), via: `${callee.expression.text}.${callee.name.text}`, prefix: instancePrefix.get(keyOf(mod, callee.expression.text)!) ?? "", sse: asksSse(c.arguments[c.arguments.length - 1], mod.sf), json: true };
    const key = ts.isIdentifier(callee) ? keyOf(mod, callee.text) : null;
    const w = key ? wrappers.get(key) : undefined;
    if (w?.urlKey && ts.isIdentifier(callee)) {
      let given: ts.Node | undefined = c.arguments[w.urlParam];
      if (given && ts.isIdentifier(given)) given = localDecl(given, given.text) ?? given;
      const written = given && ts.isObjectLiteralExpression(given) ? given : undefined;
      const prop = written?.properties.find(x => !!x.name && nameOf(x.name) === w.urlKey);
      const url = prop && ts.isPropertyAssignment(prop) ? prop.initializer : prop && ts.isShorthandPropertyAssignment(prop) ? prop.name : undefined;
      const says = !!written?.properties.some(x => ts.isSpreadAssignment(x) || (!!x.name && nameOf(x.name) === "method"));
      return { url, method: w.methodFixed ?? (!written ? null : says ? methodFromOpts(written) : w.methodDefault ?? "GET"), via: callee.text, opts: c.arguments[w.urlParam], prefix: w.prefix, sse: w.sse || asksSse(written, mod.sf), json: w.json || asksJson(written, mod.sf) };
    }
    if (w && ts.isIdentifier(callee)) {
      const method = w.methodFixed ?? (w.optsParam === null ? "GET" : methodFromOpts(c.arguments[w.optsParam]));
      const opts = w.optsParam === null ? undefined : c.arguments[w.optsParam];
      return { url: c.arguments[w.urlParam], method, via: callee.text, opts, prefix: w.prefix, sse: w.sse || asksSse(opts, mod.sf), json: w.json || asksJson(opts, mod.sf) };
    }
    return null;
  };

  // Wrappers: functions that pass one of their parameters through as the end of a request URL (to a fixed point).
  // A function that builds a path of its own around a parameter (getArchitecture(id)) is an endpoint, not a wrapper.
  const MARK = "\u0001";
  const fns: { mod: Mod; name: string; fn: ts.FunctionLikeDeclaration }[] = [];
  for (const mod of index.mods.values()) if (inScope.has(mod.file)) for (const [name, node] of mod.decls) if (isFn(node)) fns.push({ mod, name, fn: node });
  for (let round = 0; round < 6; round++) {
    let added = 0;
    for (const { mod, name, fn } of fns) {
      const key = `${mod.file}#${name}`;
      if (wrappers.has(key) || !fn.body) continue;
      const params = fn.parameters.map(x => (ts.isIdentifier(x.name) ? x.name.text : ""));
      const options = fn.parameters.map((_, i) => optionNames(fn, i));
      let found: Wrapper | null = null;
      const visit = (n: ts.Node): void => {
        if (found) return;
        if (ts.isCallExpression(n)) {
          const sink = sinkOf(mod, n);
          if (sink?.url) for (let i = 0; i < params.length && !found; i++) {
            if (!params[i]) continue;
            const v = sink.prefix + evalUrl(index, mod, sink.url, new Map([[params[i], MARK]]));
            if (v.endsWith(MARK) && v.indexOf(MARK) === v.length - MARK.length) {
              const optsText = sink.opts?.getText(mod.sf) ?? "";
              const optsParam = params.findIndex(x => x && new RegExp(`\\b${x}\\b`).test(optsText));
              // A wrapper that reads the response as JSON (return res.json()) makes every call through it JSON.
              const json = sink.json || readsJson(n, mod.sf) || /\.json\(\s*\)|application\/json/.test(fn.body!.getText(mod.sf));
              found = { urlParam: i, optsParam: optsParam >= 0 ? optsParam : null, methodFixed: sink.opts ? (literalMethod(sink.opts) ?? (optsParam >= 0 ? null : sink.method)) : sink.method, via: sink.via, prefix: v.slice(0, -MARK.length), sse: sink.sse, json };
            }
          }
          // The URL is a property of an options object: request({ url, method }) => fetch(options.url, options).
          if (sink?.url && !found) for (let i = 0; i < options.length && !found; i++) for (const { name, key } of options[i]) {
            if (found || !URL_KEYS.has(key)) continue;
            const v = sink.prefix + evalUrl(index, mod, sink.url, new Map([[name, MARK]]));
            if (!v.endsWith(MARK) || v.indexOf(MARK) !== v.length - MARK.length) continue;
            const initial = options[i].find(x => x.key === "method")?.initial;
            found = { urlParam: i, urlKey: key, optsParam: i, methodFixed: sink.method, via: sink.via, prefix: v.slice(0, -MARK.length), sse: sink.sse,
              ...(initial && isStringy(initial) ? { methodDefault: initial.text.toUpperCase() } : {}), json: sink.json || readsJson(n, mod.sf) || /\.json\(\s*\)|application\/json/.test(fn.body!.getText(mod.sf)) };
          }
        }
        n.forEachChild(visit);
      };
      visit(fn.body);
      if (found) { wrappers.set(key, found); added++; }
    }
    if (!added) break;
  }

  // Call sites: every sink call outside a wrapper's own body (inner closures of a wrapper are part of it).
  const wrapperBodies = new Set(fns.filter(f => wrappers.has(`${f.mod.file}#${f.name}`)).map(f => f.fn as ts.Node));
  const calls: ClientCall[] = [];
  for (const mod of mods) {
    const visit = (n: ts.Node, inside: boolean): void => {
      const within = inside || wrapperBodies.has(n);
      if (ts.isCallExpression(n) && !within) {
        const sink = sinkOf(mod, n);
        if (sink) calls.push({ offset: n.getStart(), file: mod.file, line: index.line(mod, n), method: sink.method ?? "?", pattern: sink.prefix + evalUrl(index, mod, sink.url, new Map()), via: sink.via, code: index.code(mod, n), ...(sink.sse ? { sse: true } : {}), ...(sink.json || readsJson(n, mod.sf) ? { json: true } : {}) });
      }
      // A server-sent event stream the browser opens: new EventSource(url) sends a GET.
      if (ts.isNewExpression(n) && !within && nameOf(n.expression) === "EventSource" && !mod.bindings.has("EventSource") && n.arguments?.[0])
        calls.push({ offset: n.getStart(), file: mod.file, line: index.line(mod, n), method: "GET", pattern: evalUrl(index, mod, n.arguments[0], new Map()), via: "EventSource", code: index.code(mod, n), sse: true });
      n.forEachChild(c => visit(c, within));
    };
    visit(mod.sf, false);
  }

  // The base path of the wrapper chain: the path kept from the default after an environment base URL ({BASE}(/api)).
  let basePath: string | null = null;
  for (const { mod, name, fn } of fns) {
    if (!wrappers.has(`${mod.file}#${name}`) || !fn.body) continue;
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "fetch" && n.arguments[0]) {
        const m = evalUrl(index, mod, n.arguments[0], new Map()).match(/^\{BASE\}\(([^)]*)\)/);
        if (m) basePath = fallbackPath(m[1]) ?? basePath;
      }
      n.forEachChild(visit);
    };
    visit(fn.body);
  }
  for (const prefix of instancePrefix.values()) { const m = prefix.match(/\(([^)]*)\)$/) ?? prefix.match(/^(\/[^{]*)$/); if (m) basePath = fallbackPath(m[1]) ?? basePath; }
  calls.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { calls, basePath };
}

/**
 * A proxy's path rewrite, read from its syntax only (never run): `rewrite: (path) => path.replace(/^\/api/, '')`, the
 * same with a string pattern, or webpack's `pathRewrite: { '^/api': '' }`. Anything else is "unknown".
 */
function proxyRewrite(p: ts.PropertyAssignment | ts.MethodDeclaration): { pattern: string; replace: string } | "unknown" {
  const fn = ts.isMethodDeclaration(p) ? p : p.initializer;
  if (ts.isPropertyAssignment(p) && ts.isObjectLiteralExpression(p.initializer)) {
    const entries = p.initializer.properties.filter(ts.isPropertyAssignment);
    if (entries.length !== 1) return "unknown";
    const [e] = entries;
    const from = isStringy(e.name) ? e.name.text : null;
    return from !== null && isStringy(e.initializer) ? { pattern: from, replace: e.initializer.text } : "unknown";
  }
  if (!(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isMethodDeclaration(fn)) || fn.parameters.length !== 1 || !ts.isIdentifier(fn.parameters[0].name)) return "unknown";
  const param = fn.parameters[0].name.text;
  const body = fn.body && ts.isBlock(fn.body) ? (fn.body.statements.length === 1 && ts.isReturnStatement(fn.body.statements[0]) ? fn.body.statements[0].expression : undefined) : fn.body;
  if (!body || !ts.isCallExpression(body) || !ts.isPropertyAccessExpression(body.expression) || body.expression.name.text !== "replace") return "unknown";
  if (!ts.isIdentifier(body.expression.expression) || body.expression.expression.text !== param || body.arguments.length !== 2 || !isStringy(body.arguments[1])) return "unknown";
  const pattern = body.arguments[0];
  const replace = body.arguments[1].text;
  if (ts.isRegularExpressionLiteral(pattern)) {
    const m = pattern.text.match(/^\/(.*)\/([a-z]*)$/s);
    return m && !m[2].includes("g") ? { pattern: m[1], replace } : "unknown";
  }
  if (isStringy(pattern)) return { pattern: pattern.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), replace };
  return "unknown";
}

/**
 * The development proxy of a web application's build configuration (vite server.proxy, webpack devServer.proxy):
 * { '/api': 'http://localhost:4000' } or { '/api': { target: ... } }. Read as written; nothing is run.
 */
export function devProxies(index: SourceIndex, files: string[]): DevProxy[] {
  const out: DevProxy[] = [];
  for (const f of files) {
    if (!/(^|\/)(vite|webpack|vue)\.config\.[cm]?[jt]s$/.test(f)) continue;
    const mod = index.mods.get(f);
    if (!mod) continue;
    const visit = (n: ts.Node): void => {
      if (ts.isPropertyAssignment(n) && nameOf(n.name) === "proxy" && ts.isObjectLiteralExpression(n.initializer)) {
        for (const entry of n.initializer.properties) {
          if (!ts.isPropertyAssignment(entry)) continue;
          const key = isStringy(entry.name) ? entry.name.text : nameOf(entry.name);
          if (!key) continue;
          const v = entry.initializer;
          const prop = (name: string) => ts.isObjectLiteralExpression(v) ? (v.properties.find(x => (ts.isPropertyAssignment(x) || ts.isMethodDeclaration(x)) && nameOf(x.name) === name) as ts.PropertyAssignment | ts.MethodDeclaration | undefined) : undefined;
          const targetProp = prop("target");
          const target = ts.isObjectLiteralExpression(v) ? (targetProp && ts.isPropertyAssignment(targetProp) ? targetProp.initializer : undefined) : v;
          const url = target ? evalUrl(index, mod, target, new Map()) : "";
          const prefix = key.replace(/^\^/, "");
          if (!/^https?:\/\//.test(url) || !prefix.startsWith("/")) continue;
          const rw = prop("rewrite") ?? prop("pathRewrite");
          out.push({ prefix, url, ...(rw ? { rewrite: proxyRewrite(rw) } : {}) });
        }
      }
      n.forEachChild(visit);
    };
    visit(mod.sf);
  }
  return out;
}

// ---------- server: Express (and Koa/Fastify style) routers, NestJS controllers ----------

/** The routes the files of one server container declare, with mount prefixes resolved; routes under no mount are counted. */
export function serverRoutes(index: SourceIndex, files: string[], appFiles: string[]): { routes: ServerRoute[]; unmounted: number } {
  const inScope = new Set(files);
  const routes: Omit<ServerRoute, "order">[] = [];
  const seen = new Set<string>();
  const join = (a: string, b: string) => `${a}/${b}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1");
  // What a route's own handler shows: an event stream, JSON. Read from the handler's code (inline, a function, a method
  // of a class instance or an object); null when it cannot be found (a parameter of a router factory, for one).
  const handlerCode = (mod: Mod, e: ts.Expression | undefined, depth = 0): string | null => {
    if (!e || depth > 4) return null;
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return e.getText(mod.sf);
    if (ts.isCallExpression(e)) return handlerCode(mod, e.arguments[e.arguments.length - 1] ?? e.arguments[0], depth + 1); // asyncHandler(fn)
    if (ts.isIdentifier(e)) { const d = index.declOf(mod, e.text); return d && isFn(d.node) ? d.node.getText(d.mod.sf) : null; }
    if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(e.expression)) {
      const member = e.name.text;
      const d = index.declOf(mod, e.expression.text);
      if (!d) return null;
      let holder: ts.Node = d.node;
      let holderMod = d.mod;
      if (ts.isNewExpression(holder) && ts.isIdentifier(holder.expression)) { const c = index.declOf(d.mod, holder.expression.text); if (!c) return null; holder = c.node; holderMod = c.mod; }
      if (ts.isClassDeclaration(holder) || ts.isClassExpression(holder)) { const m = holder.members.find(x => nameOf(x.name) === member); return m ? m.getText(holderMod.sf) : null; }
      if (ts.isObjectLiteralExpression(holder)) { const m = holder.properties.find(x => nameOf(x.name) === member); return m ? m.getText(holderMod.sf) : null; }
    }
    return null;
  };
  const handlerShows = (mod: Mod, args: ts.NodeArray<ts.Expression>) => {
    const code = handlerCode(mod, args[args.length - 1]);
    if (code === null) return {};
    return { ...(code.includes("text/event-stream") ? { sse: true } : {}), ...(/\.json\(|application\/json/.test(code) ? { json: true } : {}) };
  };
  const handlerOf = (args: ts.NodeArray<ts.Expression>) => {
    const last = args[args.length - 1];
    return ts.isArrowFunction(last) || ts.isFunctionExpression(last) ? "(inline handler)" : last.getText().replace(/\s+/g, " ").slice(0, 80);
  };
  // router.route('/x').get(a).put(b): the path of the .route() call at the start of a chain of method calls.
  const routeOf = (e: ts.Expression): string | null => {
    while (ts.isCallExpression(e) && ts.isPropertyAccessExpression(e.expression)) {
      const name = e.expression.name.text;
      if (name === "route") return isStringy(e.arguments[0]) ? e.arguments[0].text : null;
      if (!METHODS.includes(name) && name !== "all") return null;
      e = e.expression.expression;
    }
    return null;
  };
  const walkUnit = (mod: Mod, body: ts.Node, prefix: string, depth: number) => {
    const key = `${mod.file}:${body.pos}:${prefix}`;
    if (seen.has(key) || depth > 8 || !inScope.has(mod.file)) return;
    seen.add(key);
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
        const m = n.expression.name.text;
        const first = n.arguments[0];
        const lit = isStringy(first) ? first.text : null;
        const recv = n.expression.expression;
        const chained = METHODS.includes(m) || m === "all" ? routeOf(recv) : null;
        if (chained) {
          for (const method of m === "all" ? METHODS : [m]) routes.push({ offset: n.expression.name.getStart(), method: method.toUpperCase(), path: join(prefix, chained), file: mod.file, line: index.line(mod, n), ...(n.arguments.length ? { handler: handlerOf(n.arguments), ...handlerShows(mod, n.arguments) } : {}) });
        } else if ((METHODS.includes(m) || m === "all") && lit !== null && n.arguments.length >= 2) {
          for (const method of m === "all" ? METHODS : [m]) routes.push({ offset: n.expression.name.getStart(), method: method.toUpperCase(), path: join(prefix, lit), file: mod.file, line: index.line(mod, n), handler: handlerOf(n.arguments), ...handlerShows(mod, n.arguments) });
        } else if (m === "use") {
          const sub = lit !== null ? (prefix === "" ? lit : join(prefix, lit)) : prefix;
          for (const arg of n.arguments.slice(lit !== null ? 1 : 0)) mountTarget(mod, arg, sub, depth + 1);
        }
      }
      n.forEachChild(visit);
    };
    visit(body);
  };
  const mountTarget = (mod: Mod, arg: ts.Expression, prefix: string, depth: number) => {
    // app.use('/x', require('./routes/x'))
    if (ts.isCallExpression(arg) && nameOf(arg.expression) === "require" && isStringy(arg.arguments[0])) {
      const file = index.resolve(mod.file, arg.arguments[0].text);
      const target = file ? index.mods.get(file) : undefined;
      const def = target?.decls.get("default");
      if (target && def && isFn(def) && def.body) walkUnit(target, def.body, prefix, depth);
      else if (target) walkUnit(target, target.sf, prefix, depth);
      return;
    }
    const name = ts.isCallExpression(arg) ? nameOf(arg.expression) : nameOf(arg);
    if (!name) return;
    const d = index.declOf(mod, name);
    if (!d) return;
    if (isFn(d.node)) { if (d.node.body) walkUnit(d.mod, d.node.body, prefix, depth); }
    else walkUnit(d.mod, d.mod.sf, prefix, depth); // a router built at a module's top level
  };
  for (const f of [...appFiles].sort()) { const mod = index.mods.get(f); if (mod) walkUnit(mod, mod.sf, "", 0); }

  // NestJS controllers: @Controller('x') classes with @Get(':id') methods, under app.setGlobalPrefix('api').
  let globalPrefix = "";
  for (const f of files) { const g = index.mods.get(f)?.sf.text.match(/setGlobalPrefix\(\s*['"`]([^'"`]+)/); if (g) globalPrefix = g[1]; }
  for (const f of files) {
    const mod = index.mods.get(f);
    if (!mod) continue;
    mod.sf.forEachChild(function visit(n): void {
      if (ts.isClassDeclaration(n)) {
        const ctrl = (ts.getDecorators(n) ?? []).find(d => ts.isCallExpression(d.expression) && nameOf(d.expression.expression) === "Controller");
        if (ctrl) {
          const a = (ctrl.expression as ts.CallExpression).arguments[0];
          const base = a && isStringy(a) ? a.text : "";
          for (const member of n.members) {
            if (!ts.isMethodDeclaration(member)) continue;
            for (const d of ts.getDecorators(member) ?? []) {
              if (!ts.isCallExpression(d.expression)) continue;
              const dn = nameOf(d.expression.expression);
              // @Sse('events') declares a GET route that streams server-sent events.
              if (!dn || (!METHODS.includes(dn.toLowerCase()) && dn !== "Sse")) continue;
              const arg = d.expression.arguments[0];
              const code = member.getText(mod.sf);
              const shows = dn === "Sse" || code.includes("text/event-stream") ? { sse: true } : /\.json\(|application\/json/.test(code) ? { json: true } : {};
              routes.push({ method: dn === "Sse" ? "GET" : dn.toUpperCase(), path: join(join(`/${globalPrefix}`, base), arg && isStringy(arg) ? arg.text : ""), file: mod.file, line: index.line(mod, member), handler: `${n.name?.text ?? "Controller"}.${nameOf(member.name) ?? "?"}`, ...shows });
            }
          }
        }
      }
      n.forEachChild(visit);
    });
  }

  // First registration of each method and path wins (Express order), kept in the order the mounts were walked.
  const unique: ServerRoute[] = [];
  const keys = new Map<string, ServerRoute>();
  for (const r of routes) { const k = `${r.method} ${r.path}`; const prior = keys.get(k); if (prior) { prior.repeated = true; continue; } const row = { ...r, order: unique.length }; keys.set(k, row); unique.push(row); }
  const placed = new Set(routes.map(r => `${r.file}:${r.line}`));
  let unmounted = 0;
  for (const f of files) {
    const mod = index.mods.get(f);
    if (!mod) continue;
    mod.sf.forEachChild(function visit(n): void {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && METHODS.includes(n.expression.name.text) && n.arguments.length >= 2 && isStringy(n.arguments[0]) && n.arguments[0].text.startsWith("/") && !placed.has(`${f}:${index.line(mod, n)}`)) unmounted++;
      n.forEachChild(visit);
    });
  }
  return { routes: unique, unmounted };
}
