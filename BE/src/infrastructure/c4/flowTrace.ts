// Feature Flow v0: the calls an HTTP endpoint's handler makes, traced with the TypeScript compiler over the container's
// files at the snapshot commit (held in memory, never written, never run). A step is taken only through a symbol the
// compiler resolves; an interface method goes to its one implementation (INFERENCE) or stays AMBIGUOUS; a database
// operation is a step only when a model's query or write method is called (an import of a driver is not one); a call
// the compiler cannot resolve on the project's own objects ends the branch as UNKNOWN. Never an execution trace.
import ts from "typescript";
import { roleOfFile } from "../../domain/architecture/naming.js";
import { INTEGRATIONS, moduleOf } from "../../domain/c4/integrations.js";
import { flowRoleOf, redactCode, type FlowBasis, type FlowEdge, type FlowEdgeKind, type FlowNode, type FlowTiming } from "../../domain/c4/flow.js";
import type { StoredRoute } from "../../domain/c4/types.js";

const ROOT = "/repo/";
/** How many declarations a function value is followed through (a parameter, the composition root, a factory). */
const RESOLVE_DEPTH = 14;
/** TypeScript's own standard library (es2022), read from the compiler package: parsed once, shared by every program.
 * It gives the compiler Pick, Partial, Promise and the methods of arrays and dates (never project code, never followed). */
const LIB_DIR = ts.getDefaultLibFilePath({}).replace(/[\\/][^\\/]*$/, "");
const LIB_FILES = new Map<string, ts.SourceFile>();
function libFile(fileName: string): ts.SourceFile | undefined {
  let sf = LIB_FILES.get(fileName);
  if (!sf) {
    const text = ts.sys.readFile(fileName);
    if (text === undefined) return undefined;
    sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.ES2022, true);
    LIB_FILES.set(fileName, sf);
  }
  return sf;
}
export const FLOW_CODE_FILE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const METHODS = new Set(["get", "post", "put", "patch", "delete", "del", "options", "head", "all"]);
const NEST_METHODS = new Set(["Get", "Post", "Put", "Patch", "Delete", "Options", "Head", "All", "Sse"]);

const READS = new Set(["find", "findOne", "findById", "findAll", "findMany", "findFirst", "findUnique", "findOneBy", "findBy", "findAndCount", "findByPk", "findOneOrFail",
  "findUniqueOrThrow", "findFirstOrThrow", "count", "countDocuments", "estimatedDocumentCount", "aggregate", "distinct", "exists", "groupBy"]);
const WRITES = new Set(["create", "createMany", "save", "insert", "insertMany", "update", "updateOne", "updateMany", "upsert", "delete", "deleteOne", "deleteMany", "remove",
  "destroy", "findByIdAndUpdate", "findOneAndUpdate", "findByIdAndDelete", "findOneAndDelete", "findOneAndReplace", "findByIdAndRemove", "findOneAndRemove", "replaceOne",
  "bulkWrite", "bulkCreate", "increment", "decrement", "softDelete", "restore"]);
const RAW_SQL = new Set(["query", "execute", "$queryRaw", "$executeRaw", "$queryRawUnsafe", "$executeRawUnsafe", "raw"]);
const HTTP_CLIENTS = new Set(["axios", "node-fetch", "got", "undici", "ky", "superagent", "cross-fetch"]);
const QUEUES = new Set(["bullmq", "bull", "bee-queue", "amqplib", "amqp-connection-manager", "kafkajs", "@nestjs/microservices", "@nestjs/bull", "@nestjs/bullmq", "agenda", "pg-boss"]);
const PUBLISH = new Set(["add", "addBulk", "send", "emit", "publish", "sendToQueue", "produce", "schedule", "now"]);
const EVENT_MODULES = new Set(["events", "node:events", "eventemitter2", "eventemitter3", "@nestjs/event-emitter"]);
const DEFERRERS = new Set(["setTimeout", "setImmediate", "setInterval", "nextTick", "queueMicrotask"]);
/** Receivers whose calls are the framework's or the language's, never followed: the request and response objects, globals. */
const FRAMEWORK_ROOTS = new Set(["req", "res", "next", "ctx", "request", "response", "reply", "console", "JSON", "Math", "Object", "Array", "Promise", "Date", "Number",
  "String", "Boolean", "Symbol", "Reflect", "process", "Buffer", "Error", "RegExp", "Map", "Set", "URL", "URLSearchParams", "crypto", "path", "fs"]);

export interface FlowProgram {
  program: ts.Program;
  checker: ts.TypeChecker;
  files: number;
  /** Classes implementing an interface or extending a class, by that interface's or class's symbol (built when first asked). */
  implementations?: Map<ts.Symbol, ts.ClassLikeDeclaration[]>;
  /** Properties of object literals bound to an interface or type member (`const x: Port = { get: ... }`, an argument object), by the member. */
  literals?: Map<ts.Node, { value: ts.ObjectLiteralElementLike; at: ts.Node }[]>;
  /** Calls and `new` expressions by the name called (syntactic; resolved when asked). */
  calls?: Map<string, (ts.CallExpression | ts.NewExpression)[]>;
  /** `.on("event", handler)` and `@OnEvent("event")` registrations by event name (built when first asked). */
  listeners?: Map<string, { handler: ts.Expression | ts.MethodDeclaration; at: ts.Node }[]>;
}

/** Path aliases of a tsconfig (`baseUrl`, `paths`), read as data from its text. */
export interface FlowConfig { dir: string; text: string }

/**
 * A program over the given files (repository paths -> text), resolved like a bundler (extensionless and `.js` imports
 * to `.ts`, CommonJS `require` in JavaScript) with the path aliases of `config`. No library and no package is loaded.
 */
export function buildFlowProgram(texts: Map<string, string>, config?: FlowConfig): FlowProgram {
  const options: ts.CompilerOptions = {
    allowJs: true, checkJs: false, noEmit: true, lib: ["lib.es2022.d.ts"], types: [], skipLibCheck: true, experimentalDecorators: true,
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.Preserve,
  };
  if (config) {
    const parsed = ts.parseConfigFileTextToJson("tsconfig.json", config.text).config as { compilerOptions?: { baseUrl?: string; paths?: Record<string, string[]> } } | undefined;
    const co = parsed?.compilerOptions;
    const base = `${ROOT}${config.dir ? `${config.dir}/` : ""}`;
    if (co?.baseUrl || co?.paths) options.baseUrl = new URL(co.baseUrl ?? ".", `file://${base}`).pathname;
    if (co?.paths) options.paths = co.paths;
  }
  const strip = (f: string) => (f.startsWith(ROOT) ? f.slice(ROOT.length) : null);
  const host: ts.CompilerHost = {
    getSourceFile: (fileName, language) => {
      if (fileName.startsWith(LIB_DIR)) return libFile(fileName);
      const p = strip(fileName);
      const text = p === null ? undefined : texts.get(p);
      return text === undefined ? undefined : ts.createSourceFile(fileName, text, language, true, scriptKindOf(p!));
    },
    getDefaultLibFileName: o => ts.getDefaultLibFilePath(o),
    writeFile: () => {},
    getCurrentDirectory: () => ROOT.slice(0, -1),
    getCanonicalFileName: f => f,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
    fileExists: f => { if (f.startsWith(LIB_DIR)) return ts.sys.fileExists(f); const p = strip(f); return p !== null && texts.has(p); },
    readFile: f => { if (f.startsWith(LIB_DIR)) return ts.sys.readFile(f); const p = strip(f); return p === null ? undefined : texts.get(p); },
    directoryExists: d => { const p = strip(`${d}/`); return p !== null && (p === "" || [...texts.keys()].some(k => k.startsWith(p))); },
    getDirectories: () => [],
  };
  const roots = [...texts.keys()].filter(p => FLOW_CODE_FILE.test(p)).map(p => ROOT + p);
  const program = ts.createProgram({ rootNames: roots, options, host });
  return { program, checker: program.getTypeChecker(), files: roots.length };
}

function scriptKindOf(p: string): ts.ScriptKind {
  if (/\.tsx$/.test(p)) return ts.ScriptKind.TSX;
  if (/\.(ts|mts|cts)$/.test(p)) return ts.ScriptKind.TS;
  if (/\.jsx$/.test(p)) return ts.ScriptKind.JSX;
  if (/\.(js|mjs|cjs)$/.test(p)) return ts.ScriptKind.JS;
  return ts.ScriptKind.Unknown;
}

export interface TraceInput {
  outbound?: import("./ContainerAnalysisService.js").ServiceHop[];
  route: StoredRoute;
  containerId: string;
  /** The C3 component of a file of the container, if any. */
  componentOf?: (file: string) => { id: string; name: string } | undefined;
  /** The data stores and external systems the container uses (C2), to which a model or a client call is joined. */
  neighbours?: { id: string; name: string; kind: "datastore" | "external" }[];
  /** contexts: how many times one function is walked again for different functions bound to its parameters. */
  limits?: { depth?: number; nodes?: number; edges?: number; ms?: number; contexts?: number };
}
export interface TraceResult { nodes: FlowNode[]; edges: FlowEdge[]; limitations: string[]; truncated: boolean; entryFound: boolean }

type Fn = ts.FunctionLikeDeclaration & { body?: ts.Node };
type Resolved =
  | { fn: Fn; via?: string; factory?: boolean; basis?: FlowBasis }
  | { member: ts.NamedDeclaration; via?: string };

function sourceResolvers(checker: ts.TypeChecker) {
  const inProject = (n: ts.Node) => n.getSourceFile().fileName.startsWith(ROOT) && !n.getSourceFile().isDeclarationFile;
  const text = (n: ts.Node, max = 80) => n.getText().replace(/\s+/g, " ").slice(0, max);

  const aliased = (s: ts.Symbol | undefined): ts.Symbol | undefined => {
    if (s && s.flags & ts.SymbolFlags.Alias) { try { return checker.getAliasedSymbol(s); } catch { return s; } }
    return s;
  };
  const symbolOf = (e: ts.Node): ts.Symbol | undefined => {
    let s = checker.getSymbolAtLocation(e);
    if (!s && ts.isPropertyAccessExpression(e)) s = checker.getSymbolAtLocation(e.name);
    return aliased(s);
  };
  /** `module.exports = X` / `export default X` of a module symbol, as an expression. */
  const exportedValue = (sf: ts.SourceFile): ts.Expression | undefined => {
    for (const st of sf.statements) {
      if (ts.isExportAssignment(st)) return st.expression;
      if (ts.isExpressionStatement(st) && ts.isBinaryExpression(st.expression) && st.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && text(st.expression.left) === "module.exports") return st.expression.right;
    }
    return undefined;
  };
  const declOf = (s: ts.Symbol | undefined): ts.Node | undefined => s?.valueDeclaration ?? s?.declarations?.[0];
  // ---------- models (database operations) and the packages behind a receiver ----------
  interface Model { name: string; orm: string }
  const modelOfDecl = (d: ts.Node | undefined, depth: number): Model | "prisma" | undefined => {
    if (!d || depth > 6) return undefined;
    const decorated = ts.canHaveDecorators(d) ? ts.getDecorators(d) ?? [] : [];
    for (const dec of decorated) {
      if (!ts.isCallExpression(dec.expression)) continue;
      const fn = text(dec.expression.expression), arg = dec.expression.arguments[0];
      const target = arg ? text(arg).replace(/\.name$/, "").replace(/^["']|["']$/g, "") : "?";
      if (fn === "InjectModel") return { name: target, orm: "Mongoose" };
      if (fn === "InjectRepository") return { name: target, orm: "TypeORM" };
    }
    if ((ts.isParameter(d) || ts.isPropertyDeclaration(d)) && d.type && ts.isTypeReferenceNode(d.type) && d.type.typeArguments?.length) {
      const t = d.type.typeName.getText(), arg = d.type.typeArguments[0].getText();
      if (t === "Model") return { name: arg, orm: "Mongoose" };
      if (t === "Repository") return { name: arg, orm: "TypeORM" };
    }
    if ((ts.isPropertyDeclaration(d) || ts.isParameter(d)) && d.type && ts.isTypeReferenceNode(d.type) && d.type.typeName.getText() === "PrismaClient") return "prisma";
    if ((ts.isVariableDeclaration(d) || ts.isPropertyDeclaration(d) || ts.isPropertyAssignment(d)) && d.initializer) {
      const m = modelOfExpr(d.initializer, depth + 1);
      if (m) return m;
    }
    // const X: Model<Doc> = ...: a Mongoose model by its declared type, named by the variable.
    if (ts.isVariableDeclaration(d) && d.type && ts.isTypeReferenceNode(d.type) && d.type.typeName.getText() === "Model" && ts.isIdentifier(d.name)) return { name: d.name.text.replace(/Model$/, "") || d.name.text, orm: "Mongoose" };
    if (ts.isExportAssignment(d)) return modelOfExpr(d.expression, depth + 1);
    if (ts.isBinaryExpression(d)) return modelOfExpr(d.right, depth + 1);
    if (ts.isPropertyAccessExpression(d) && d.parent && ts.isBinaryExpression(d.parent)) return modelOfExpr(d.parent.right, depth + 1);
    if (ts.isSourceFile(d)) { const v = exportedValue(d); return v ? modelOfExpr(v, depth + 1) : undefined; }
    if (ts.isClassDeclaration(d) && d.name) {
      const base = d.heritageClauses?.find(h => h.token === ts.SyntaxKind.ExtendsKeyword)?.types[0]?.expression.getText();
      if (base === "Model") return { name: d.name.text, orm: "Sequelize" };
      if (base === "BaseEntity") return { name: d.name.text, orm: "TypeORM" };
    }
    return undefined;
  };
  const modelOfExpr = (e: ts.Expression, depth = 0): Model | "prisma" | undefined => {
    if (depth > 6) return undefined;
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isAwaitExpression(e) || ts.isTypeAssertionExpression(e)) return modelOfExpr(e.expression, depth + 1);
    // mongoose.models.X ?? mongoose.model("X", schema): either side.
    if (ts.isBinaryExpression(e) && [ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(e.operatorToken.kind)) return modelOfExpr(e.right, depth + 1) ?? modelOfExpr(e.left, depth + 1);
    if (ts.isCallExpression(e)) {
      const callee = e.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : "";
      const first = e.arguments[0];
      if (name === "model" && first) return { name: ts.isStringLiteralLike(first) ? first.text : text(first, 40), orm: "Mongoose" };
      if (name === "getRepository" && first) return { name: text(first, 40), orm: "TypeORM" };
      if (name === "define" && first && ts.isStringLiteralLike(first)) return { name: first.text, orm: "Sequelize" };
      if (name === "require") { const d = declOf(symbolOf(e)) ?? declOf(aliased(checker.getSymbolAtLocation(first))); return modelOfDecl(d, depth + 1); }
      return undefined;
    }
    if (ts.isNewExpression(e) && text(e.expression) === "PrismaClient") return "prisma";
    if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e)) {
      const d = declOf(symbolOf(e));
      if (d && inProject(d)) return modelOfDecl(d, depth + 1);
      if (ts.isPropertyAccessExpression(e)) { const p = modelOfExpr(e.expression, depth + 1); if (p === "prisma") return { name: e.name.text, orm: "Prisma" }; }
    }
    return undefined;
  };
  /** A document of a model: `new Model(...)` or the result of one of its queries, held in a variable. */
  const documentOf = (e: ts.Expression): Model | undefined => {
    if (!ts.isIdentifier(e)) return undefined;
    const d = declOf(symbolOf(e));
    if (!d || !ts.isVariableDeclaration(d) || !d.initializer) return undefined;
    let init: ts.Expression = d.initializer;
    while (ts.isAwaitExpression(init) || ts.isParenthesizedExpression(init)) init = init.expression;
    if (ts.isNewExpression(init)) { const m = modelOfExpr(init.expression); return m && m !== "prisma" ? m : undefined; }
    if (ts.isCallExpression(init) && ts.isPropertyAccessExpression(init.expression) && READS.has(init.expression.name.text)) { const m = modelOfExpr(init.expression.expression); return m && m !== "prisma" ? m : undefined; }
    return undefined;
  };

  const operationOf = (receiver: ts.Expression, member: string) => {
    if (!READS.has(member) && !WRITES.has(member)) return;
    const m = modelOfExpr(receiver);
    const doc = m ? undefined : documentOf(receiver);
    const model = m && m !== "prisma" ? m : doc;
    if (model && (!doc || WRITES.has(member))) return model;
  };
  return { text, aliased, symbolOf, exportedValue, declOf, operationOf };
}

/** Static call sites in source, whether or not reached from an endpoint. */
export function modelOperationReader(fp: FlowProgram) {
  const { operationOf } = sourceResolvers(fp.checker);
  return (call: ts.CallExpression) => {
    if (!ts.isPropertyAccessExpression(call.expression)) return;
    const member = call.expression.name.text;
    const model = operationOf(call.expression.expression, member);
    return model && { ...model, member, write: WRITES.has(member) };
  };
}

export function traceRoute(fp: FlowProgram, input: TraceInput): TraceResult {
  const { checker, program } = fp;
  const limits = { depth: 12, nodes: 150, edges: 400, ms: 4000, contexts: 16, ...input.limits };
  const started = Date.now();
  const nodes = new Map<string, FlowNode>();
  const edges = new Map<string, FlowEdge>();
  const limitations: string[] = [];
  let truncated = false;
  const reached = new Set<string>();
  const lines = new Map<string, string[]>();

  const rel = (sf: ts.SourceFile) => sf.fileName.slice(ROOT.length);
  const inProject = (n: ts.Node) => { const sf = n.getSourceFile(); return sf.fileName.startsWith(ROOT) && !sf.isDeclarationFile; };
  const lineOf = (n: ts.Node) => { const sf = n.getSourceFile(); return sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1; };
  const endLineOf = (n: ts.Node) => { const sf = n.getSourceFile(); return sf.getLineAndCharacterOfPosition(n.getEnd()).line + 1; };
  const codeAt = (sf: ts.SourceFile, line: number) => {
    let ls = lines.get(sf.fileName);
    if (!ls) { ls = sf.text.split(/\r?\n/); lines.set(sf.fileName, ls); }
    return redactCode(ls[line - 1] ?? "");
  };
  const refOf = (n: ts.Node) => ({ file: rel(n.getSourceFile()), line: lineOf(n), code: codeAt(n.getSourceFile(), lineOf(n)) });
  const {text, aliased, symbolOf, exportedValue, declOf, operationOf} = sourceResolvers(checker);
  /** Whether a value passed somewhere can be a function: its type has call signatures; untyped (JavaScript), only when it
   * names a function or a variable holding one written there (never the result of a call such as arr.map(cb)). */
  const functionValue = (e: ts.Expression): boolean => {
    let t: ts.Type | undefined;
    try { t = checker.getTypeAtLocation(e); } catch { t = undefined; }
    if (t && !(t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown))) return checker.getNonNullableType(t).getCallSignatures().length > 0;
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return true;
    const d = ts.isIdentifier(e) || ts.isPropertyAccessExpression(e) ? declOf(symbolOf(e)) : undefined;
    if (!d) return false;
    if (ts.isFunctionDeclaration(d) || ts.isMethodDeclaration(d) || ts.isParameter(d)) return true;
    let init = (ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d) || ts.isPropertyDeclaration(d)) ? d.initializer : undefined;
    while (init && (ts.isParenthesizedExpression(init) || ts.isAsExpression(init))) init = init.expression;
    return !!init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init));
  };

  // ---------- names ----------
  const className = (n: ts.Node) => { const c = n.parent; return c && (ts.isClassDeclaration(c) || ts.isClassExpression(c)) ? c.name?.text ?? "(class)" : undefined; };
  const nameOfFn = (fn: ts.Node): string => {
    if ((ts.isMethodDeclaration(fn) || ts.isGetAccessor(fn)) && fn.name && fn.parent && ts.isObjectLiteralExpression(fn.parent)) return `${holderOf(fn.parent)}.${fn.name.getText()}`;
    if ((ts.isMethodDeclaration(fn) || ts.isGetAccessor(fn) || ts.isPropertyDeclaration(fn)) && fn.name) return `${className(fn) ?? "?"}.${fn.name.getText()}`;
    if (ts.isConstructorDeclaration(fn)) return `${className(fn) ?? "?"}.constructor`;
    if ((ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn)) && fn.name) return fn.name.text;
    const p = fn.parent;
    if (p) {
      if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
      if (ts.isPropertyDeclaration(p) && p.name) return `${className(p) ?? "?"}.${p.name.getText()}`;
      if (ts.isPropertyAssignment(p)) return ts.isObjectLiteralExpression(p.parent) ? `${holderOf(p.parent)}.${p.name.getText()}` : p.name.getText();
      if (ts.isBinaryExpression(p) && ts.isPropertyAccessExpression(p.left)) return p.left.name.text;
      if (ts.isCallExpression(p)) return `(callback of ${text(p.expression, 40)})`;
    }
    return `(anonymous)`;
  };

  /** The name an object literal is held under: its variable, its property, or the call it is passed to. */
  const holderOf = (o: ts.ObjectLiteralExpression): string => {
    const h = o.parent;
    if (h && ts.isVariableDeclaration(h) && ts.isIdentifier(h.name)) return h.name.text;
    if (h && ts.isPropertyAssignment(h)) return h.name.getText();
    if (h && (ts.isCallExpression(h) || ts.isNewExpression(h))) return `(argument of ${text(h.expression, 40)})`;
    return "(object)";
  };

  // ---------- what an expression or a declaration names: a function, or an interface member ----------
  const fromDecl = (d: ts.Node | undefined, depth: number): Resolved | undefined => {
    if (!d || depth > RESOLVE_DEPTH) return undefined;
    if ((ts.isFunctionDeclaration(d) || ts.isMethodDeclaration(d) || ts.isConstructorDeclaration(d) || ts.isGetAccessor(d)) && (d as Fn).body) return { fn: d as Fn };
    if (ts.isArrowFunction(d) || ts.isFunctionExpression(d)) return { fn: d };
    if (ts.isMethodSignature(d) || ts.isPropertySignature(d) || (ts.isMethodDeclaration(d) && !d.body)) return { member: d };
    if ((ts.isVariableDeclaration(d) || ts.isPropertyAssignment(d) || ts.isPropertyDeclaration(d)) && d.initializer) return fromExpr(d.initializer, depth + 1);
    if (ts.isShorthandPropertyAssignment(d)) return fromDecl(declOf(aliased(checker.getShorthandAssignmentValueSymbol(d))), depth + 1);
    if (ts.isExportAssignment(d)) return fromExpr(d.expression, depth + 1);
    // A function passed in (a parameter, or a field set from one): the one function bound to it, if there is one.
    if (ts.isParameter(d) || (ts.isPropertyDeclaration(d) && !d.initializer)) { const b = bindingsOf(d, depth + 1); return b.found.length === 1 && !b.others && !b.lib ? b.found[0] : undefined; }
    if (ts.isBinaryExpression(d)) return fromExpr(d.right, depth + 1);
    if (ts.isPropertyAccessExpression(d) && d.parent && ts.isBinaryExpression(d.parent) && d.parent.left === d) return fromExpr(d.parent.right, depth + 1);
    if (ts.isSourceFile(d)) { const v = exportedValue(d); return v ? fromExpr(v, depth + 1) : undefined; }
    return undefined;
  };
  const fromExpr = (e: ts.Expression, depth = 0): Resolved | undefined => {
    if (depth > RESOLVE_DEPTH) return undefined;
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isTypeAssertionExpression(e) || ts.isSatisfiesExpression(e)) return fromExpr(e.expression, depth + 1);
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return { fn: e };
    if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) {
      const d = declOf(symbolOf(e));
      if (d && inProject(d) && !ts.isPropertySignature(d) && !ts.isMethodSignature(d)) return fromDecl(d, depth + 1);
      // A property of an object the code builds (`limit.login`, limit = makeLimits() returning { login: ... }).
      if (ts.isPropertyAccessExpression(e)) {
        const o = objectOf(e.expression, depth + 1);
        const p = o?.properties.find(x => x.name && (ts.isIdentifier(x.name) || ts.isStringLiteral(x.name)) && x.name.text === e.name.text);
        if (p) return fromDecl(p, depth + 1);
      }
      return d && inProject(d) ? fromDecl(d, depth + 1) : undefined;
    }
    if (ts.isCallExpression(e)) {
      // fn.bind(obj): fn. wrapper(fn): fn, reached through the wrapper. factory(args): the factory (it makes the function).
      if (ts.isPropertyAccessExpression(e.expression) && e.expression.name.text === "bind") return fromExpr(e.expression.expression, depth + 1);
      for (const a of [...e.arguments].reverse()) {
        const r = fromExpr(a, depth + 1);
        if (r && "fn" in r && !r.factory) return { ...r, via: text(e.expression, 40) };
      }
      const factory = fromExpr(e.expression, depth + 1);
      if (factory && "fn" in factory) {
        // What the factory makes: the one function it returns (what runs per request), else the factory itself.
        const made = factory.factory ? undefined : returnedFn(factory.fn, depth + 1);
        return { fn: made ?? factory.fn, factory: true, via: factory.via ?? text(e, 60), ...(factory.basis ? { basis: factory.basis } : {}) };
      }
    }
    return undefined;
  };

  /** The object literal an expression holds: written there, held by a variable, or the one a project function returns. */
  const objectOf = (e: ts.Expression, depth: number): ts.ObjectLiteralExpression | undefined => {
    if (depth > RESOLVE_DEPTH) return undefined;
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isNonNullExpression(e)) return objectOf(e.expression, depth + 1);
    if (ts.isObjectLiteralExpression(e)) return e;
    if (ts.isIdentifier(e)) {
      const d = declOf(symbolOf(e));
      return d && inProject(d) && ts.isVariableDeclaration(d) && d.initializer ? objectOf(d.initializer, depth + 1) : undefined;
    }
    if (ts.isCallExpression(e)) {
      const f = fromExpr(e.expression, depth + 1);
      if (!f || !("fn" in f) || !f.fn.body) return undefined;
      if (!ts.isBlock(f.fn.body)) return objectOf(f.fn.body as ts.Expression, depth + 1);
      const returns: ts.ReturnStatement[] = [];
      const visit = (n: ts.Node) => { if (ts.isReturnStatement(n)) returns.push(n); else if (!ts.isFunctionLike(n) && !ts.isClassLike(n)) ts.forEachChild(n, visit); };
      ts.forEachChild(f.fn.body, visit);
      return returns.length === 1 && returns[0].expression ? objectOf(returns[0].expression, depth + 1) : undefined;
    }
    return undefined;
  };
  /** The one function a function returns (`return (req, res) => ...`, `=> function login() {}`), if it returns one. */
  const returnedFn = (fn: Fn, depth: number): Fn | undefined => {
    const body = fn.body;
    if (!body || depth > RESOLVE_DEPTH) return undefined;
    const value = (e: ts.Expression | undefined) => { if (!e) return undefined; const r = fromExpr(e, depth + 1); return r && "fn" in r && !r.factory ? r.fn : undefined; };
    if (!ts.isBlock(body)) return value(body as ts.Expression);
    const returns: ts.ReturnStatement[] = [];
    const visit = (n: ts.Node) => { if (ts.isReturnStatement(n)) returns.push(n); else if (!ts.isFunctionLike(n) && !ts.isClassLike(n)) ts.forEachChild(n, visit); };
    ts.forEachChild(body, visit);
    const made = [...new Set(returns.map(r => value(r.expression)))];
    return made.length === 1 ? made[0] : undefined;
  };

  // ---------- what a parameter (or a field set from one) is bound to ----------
  const callsNamed = (name: string) => {
    if (!fp.calls) {
      const map = new Map<string, (ts.CallExpression | ts.NewExpression)[]>();
      for (const sf of program.getSourceFiles()) {
        if (!sf.fileName.startsWith(ROOT) || sf.isDeclarationFile) continue;
        const visit = (n: ts.Node) => {
          if (ts.isCallExpression(n) || ts.isNewExpression(n)) {
            const e = n.expression;
            const k = ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : undefined;
            if (k) map.set(k, [...(map.get(k) ?? []), n]);
          }
          ts.forEachChild(n, visit);
        };
        visit(sf);
      }
      fp.calls = map;
    }
    return fp.calls.get(name) ?? [];
  };
  /** The functions bound to a parameter: the argument of the call the flow came through, else of every call site of its
   * function (the composition root, usually), else its default. A field set from a parameter in the constructor counts. */
  /** found: the project's functions bound; others: values that cannot be followed; lib: the language's or a package's functions,
   * or a callback's parameters a library passes (Promise's resolve). */
  type Bindings = { found: (Resolved & { fn: Fn })[]; others: number; lib: number };
  const external = (e: ts.Expression) => { const d = declOf(symbolOf(e)); return !!d && !inProject(d); };
  const bindingsOf = (d: ts.ParameterDeclaration | ts.PropertyDeclaration, depth: number): Bindings => {
    const none: Bindings = { found: [], others: 0, lib: 0 };
    if (depth > RESOLVE_DEPTH) return none;
    let p: ts.ParameterDeclaration | undefined = ts.isParameter(d) ? d : undefined;
    if (!p && ts.isPropertyDeclaration(d) && d.parent && ts.isClassLike(d.parent)) {
      const ctor = d.parent.members.find(ts.isConstructorDeclaration);
      let right: ts.Expression | undefined;
      const visit = (n: ts.Node) => {
        if (!right && ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left)
          && n.left.expression.kind === ts.SyntaxKind.ThisKeyword && n.left.name.text === d.name.getText()) right = n.right;
        ts.forEachChild(n, visit);
      };
      if (ctor?.body) visit(ctor.body);
      if (!right) return none;
      const r = fromExpr(right, depth + 1);
      if (r && "fn" in r) return { found: [{ ...r, basis: r.basis ?? "INFERENCE" }], others: 0, lib: 0 };
      if (external(right)) return { ...none, lib: 1 };
      const rd = ts.isIdentifier(right) ? declOf(symbolOf(right)) : undefined;
      p = rd && ts.isParameter(rd) ? rd : undefined;
    }
    if (!p || p.dotDotDotToken || !ts.isIdentifier(p.name)) return none;
    const f = p.parent;
    if (!isFunctionLike(f)) return none;
    const i = f.parameters.indexOf(p);
    // A callback handed to a library (new Promise((resolve) => ...), arr.map(x => ...)): the library binds its parameters.
    const host = f.parent;
    if (host && (ts.isCallExpression(host) || ts.isNewExpression(host)) && host.arguments?.includes(f as ts.Expression)) {
      const sig = (() => { try { return checker.getResolvedSignature(host); } catch { return undefined; } })();
      if (!sig?.declaration || !inProject(sig.declaration)) return { ...none, lib: 1 };
    }
    let lib = 0;
    const bound = (c: ts.CallExpression | ts.NewExpression): (Resolved & { fn: Fn }) | null | undefined => {
      const args = c.arguments ?? ts.factory.createNodeArray<ts.Expression>();
      if (args.slice(0, i + 1).some(ts.isSpreadElement)) return undefined;
      const a = args[i];
      if (!a) return null; // left out: the default applies
      const r = functionValue(a) ? fromExpr(a, depth + 1) : undefined;
      if (r && "fn" in r) return { ...r, basis: "INFERENCE", via: `bound at ${rel(c.getSourceFile())}:${lineOf(c)}` };
      if (external(a)) lib++;
      return undefined;
    };
    // The call the flow came through decides, when the function was entered from one.
    for (let k = entered.length - 1; k >= 0; k--) if (entered[k].fn === f) { const b = bound(entered[k].call); if (b) return { found: [b], others: 0, lib: 0 }; break; }
    lib = 0; // counted again over every call site
    const name = ts.isConstructorDeclaration(f) ? (ts.isClassLike(f.parent) ? f.parent.name?.text : undefined)
      : (ts.isFunctionDeclaration(f) || ts.isMethodDeclaration(f)) && f.name ? f.name.getText()
        : f.parent && ts.isVariableDeclaration(f.parent) && ts.isIdentifier(f.parent.name) ? f.parent.name.text
          : f.parent && ts.isPropertyAssignment(f.parent) ? f.parent.name.getText() : undefined;
    const out = new Map<ts.Node, Resolved & { fn: Fn }>();
    let omitted = !name, others = 0;
    for (const c of name ? callsNamed(name) : []) {
      const sig = (() => { try { return checker.getResolvedSignature(c); } catch { return undefined; } })();
      if (sig?.declaration !== f) continue;
      const b = bound(c);
      if (b === null) omitted = true;
      else if (!b) others++; // a library function or a computed value: a candidate this trace cannot follow
      else if (!out.has(b.fn)) out.set(b.fn, b);
    }
    others -= lib;
    if (p.initializer && (omitted || (!out.size && !others && !lib))) {
      const r = fromExpr(p.initializer, depth + 1);
      if (r && "fn" in r) { if (!out.has(r.fn)) out.set(r.fn, { ...r, basis: "INFERENCE", via: "the parameter's default" }); }
      else if (external(p.initializer)) lib++;
      else others++;
    }
    return { found: [...out.values()], others, lib };
  };

  // ---------- implementations of an interface (or abstract) member ----------
  /** Object literal properties bound to an interface or type member, through the literal's contextual type. */
  const literalsOf = (member: ts.Node) => {
    if (!fp.literals) {
      const map = new Map<ts.Node, { value: ts.ObjectLiteralElementLike; at: ts.Node }[]>();
      for (const sf of program.getSourceFiles()) {
        if (!sf.fileName.startsWith(ROOT) || sf.isDeclarationFile) continue;
        const visit = (n: ts.Node) => {
          if (ts.isObjectLiteralExpression(n) && n.properties.length) {
            const ctx = (() => { try { return checker.getContextualType(n); } catch { return undefined; } })();
            if (ctx) for (const p of n.properties) {
              if (!(ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p) || ts.isMethodDeclaration(p)) || !p.name) continue;
              const key = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : undefined;
              const prop = key ? checker.getPropertyOfType(checker.getNonNullableType(ctx), key) : undefined;
              for (const d of prop?.declarations ?? []) {
                if ((ts.isPropertySignature(d) || ts.isMethodSignature(d)) && inProject(d)) map.set(d, [...(map.get(d) ?? []), { value: p, at: n }]);
              }
            }
          }
          ts.forEachChild(n, visit);
        };
        visit(sf);
      }
      fp.literals = map;
    }
    return fp.literals.get(member) ?? [];
  };
  const implementationsOf = (member: ts.NamedDeclaration): (Resolved & { fn: Fn })[] => {
    const fromLiterals = (): (Resolved & { fn: Fn })[] => {
      const out = new Map<ts.Node, Resolved & { fn: Fn }>();
      for (const l of literalsOf(member)) {
        const r = fromDecl(l.value, 1);
        if (r && "fn" in r && !out.has(r.fn)) out.set(r.fn, { fn: r.fn, via: `bound at ${rel(l.at.getSourceFile())}:${lineOf(l.at)}` });
      }
      return [...out.values()];
    };
    if (!fp.implementations) {
      const map = new Map<ts.Symbol, ts.ClassLikeDeclaration[]>();
      for (const sf of program.getSourceFiles()) {
        if (!sf.fileName.startsWith(ROOT) || sf.isDeclarationFile) continue;
        const visit = (n: ts.Node) => {
          if ((ts.isClassDeclaration(n) || ts.isClassExpression(n)) && n.heritageClauses) {
            for (const h of n.heritageClauses) for (const t of h.types) {
              const s = aliased(checker.getSymbolAtLocation(t.expression));
              if (s) map.set(s, [...(map.get(s) ?? []), n]);
            }
          }
          ts.forEachChild(n, visit);
        };
        visit(sf);
      }
      fp.implementations = map;
    }
    const owner = member.parent;
    const ownerSym = owner && (ts.isInterfaceDeclaration(owner) || ts.isClassDeclaration(owner)) && owner.name ? aliased(checker.getSymbolAtLocation(owner.name)) : undefined;
    const name = member.name?.getText();
    if (!ownerSym || !name) return fromLiterals();
    const found: (Resolved & { fn: Fn })[] = [];
    const seen = new Set<ts.Node>();
    const walk = (s: ts.Symbol, depth: number) => {
      for (const c of fp.implementations!.get(s) ?? []) {
        if (seen.has(c) || depth > 4) continue;
        seen.add(c);
        const m = c.members.find(x => (ts.isMethodDeclaration(x) && !!x.body || ts.isPropertyDeclaration(x) && !!x.initializer) && x.name?.getText() === name);
        const r = m ? fromDecl(m, 1) : undefined;
        if (r && "fn" in r) found.push({ fn: r.fn });
        else if (c.name) { const cs = aliased(checker.getSymbolAtLocation(c.name)); if (cs) walk(cs, depth + 1); }
      }
    };
    walk(ownerSym, 0);
    return [...found, ...fromLiterals().filter(l => !found.some(f => f.fn === l.fn))];
  };

  /** The package a receiver comes from: an import or require of it, a client made from it, a class field typed by it. */
  const moduleOfExpr = (e: ts.Expression, depth = 0): string | undefined => {
    if (depth > 6) return undefined;
    if (ts.isParenthesizedExpression(e) || ts.isAwaitExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return moduleOfExpr(e.expression, depth + 1);
    if (ts.isNewExpression(e) || ts.isCallExpression(e)) {
      if (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === "require" && e.arguments[0] && ts.isStringLiteralLike(e.arguments[0])) return moduleOf(e.arguments[0].text) ?? undefined;
      return moduleOfExpr(e.expression, depth + 1);
    }
    if (ts.isPropertyAccessExpression(e)) return moduleOfExpr(e.expression, depth + 1) ?? moduleOfSymbol(checker.getSymbolAtLocation(e), depth);
    if (ts.isIdentifier(e) || e.kind === ts.SyntaxKind.ThisKeyword) return moduleOfSymbol(checker.getSymbolAtLocation(e), depth);
    return undefined;
  };
  const moduleOfSymbol = (s: ts.Symbol | undefined, depth: number): string | undefined => {
    if (depth > 6) return undefined;
    for (const d of s?.declarations ?? []) {
      // A project module handing a package's object on (`export default passport`): that package.
      if (ts.isExportAssignment(d)) { const m = moduleOfExpr(d.expression, depth + 1); if (m) return m; }
      if (ts.isImportSpecifier(d) || ts.isImportClause(d) || ts.isNamespaceImport(d)) {
        const decl = ts.isImportSpecifier(d) ? d.parent.parent.parent : ts.isImportClause(d) ? d.parent : d.parent.parent;
        if (ts.isStringLiteralLike(decl.moduleSpecifier)) { const m = moduleOf(decl.moduleSpecifier.text); if (m) return m; }
        // One step through the alias (not to its end, which may be a package that is not loaded).
        const target = s && s.flags & ts.SymbolFlags.Alias ? (() => { try { return checker.getImmediateAliasedSymbol(s); } catch { return undefined; } })() : undefined;
        if (target && target !== s && target.declarations?.some(x => inProject(x))) { const m = moduleOfSymbol(target, depth + 1); if (m) return m; }
      }
      if (ts.isImportEqualsDeclaration(d) && ts.isExternalModuleReference(d.moduleReference) && ts.isStringLiteralLike(d.moduleReference.expression)) return moduleOf(d.moduleReference.expression.text) ?? undefined;
      if ((ts.isVariableDeclaration(d) || ts.isPropertyDeclaration(d) || ts.isPropertyAssignment(d)) && d.initializer) { const m = moduleOfExpr(d.initializer, depth + 1); if (m) return m; }
      if ((ts.isPropertyDeclaration(d) || ts.isParameter(d)) && d.type && ts.isTypeReferenceNode(d.type)) {
        const m = moduleOfSymbol(checker.getSymbolAtLocation(d.type.typeName), depth + 1); if (m) return m;
      }
      // A field set in the constructor: this.client = new Client(...).
      if (ts.isPropertyDeclaration(d) && !d.initializer && d.parent && ts.isClassLike(d.parent)) {
        const ctor = d.parent.members.find(ts.isConstructorDeclaration);
        let found: string | undefined;
        const visit = (n: ts.Node) => {
          if (!found && ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(n.left)
            && n.left.expression.kind === ts.SyntaxKind.ThisKeyword && n.left.name.text === d.name.getText()) found = moduleOfExpr(n.right, depth + 1);
          ts.forEachChild(n, visit);
        };
        if (ctor?.body) visit(ctor.body);
        if (found) return found;
      }
    }
    return undefined;
  };
  const rootOf = (e: ts.Expression): ts.Expression => {
    let r = e;
    while (ts.isPropertyAccessExpression(r) || ts.isElementAccessExpression(r) || ts.isCallExpression(r) || ts.isNonNullExpression(r) || ts.isParenthesizedExpression(r)) {
      if (ts.isPropertyAccessExpression(r) && r.expression.kind === ts.SyntaxKind.ThisKeyword) return r;
      r = r.expression;
    }
    return r;
  };

  // ---------- event listeners in the program ----------
  const listenersOf = (event: string) => {
    if (!fp.listeners) {
      const map = new Map<string, { handler: ts.Expression | ts.MethodDeclaration; at: ts.Node }[]>();
      const add = (k: string, v: { handler: ts.Expression | ts.MethodDeclaration; at: ts.Node }) => map.set(k, [...(map.get(k) ?? []), v]);
      for (const sf of program.getSourceFiles()) {
        if (!sf.fileName.startsWith(ROOT) || sf.isDeclarationFile) continue;
        const visit = (n: ts.Node) => {
          if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && ["on", "once", "addListener"].includes(n.expression.name.text)
            && n.arguments.length >= 2 && ts.isStringLiteralLike(n.arguments[0])) add(n.arguments[0].text, { handler: n.arguments[1], at: n });
          if (ts.isMethodDeclaration(n)) for (const dec of ts.getDecorators(n) ?? []) {
            if (ts.isCallExpression(dec.expression) && text(dec.expression.expression) === "OnEvent" && dec.expression.arguments[0] && ts.isStringLiteralLike(dec.expression.arguments[0])) add(dec.expression.arguments[0].text, { handler: n, at: dec });
          }
          ts.forEachChild(n, visit);
        };
        visit(sf);
      }
      fp.listeners = map;
    }
    return fp.listeners.get(event) ?? [];
  };

  // ---------- graph ----------
  const addNode = (n: FlowNode): FlowNode | undefined => {
    const seen = nodes.get(n.id);
    if (seen) return seen;
    if (nodes.size >= limits.nodes) { truncated = true; reached.add(`${limits.nodes} nodes`); return undefined; }
    nodes.set(n.id, n);
    return n;
  };
  const addEdge = (e: Omit<FlowEdge, "id" | "count">) => {
    const id = `${e.source}>${e.target}:${e.kind}`;
    const seen = edges.get(id);
    if (seen) { seen.count++; if (!e.condition) delete seen.condition; return seen; }
    if (edges.size >= limits.edges) { truncated = true; reached.add(`${limits.edges} edges`); return undefined; }
    const edge: FlowEdge = { id, count: 1, ...e };
    edges.set(id, edge);
    return edge;
  };
  const component = (file: string) => input.componentOf?.(file);
  const codeNode = (fn: ts.Node, kind: FlowNode["kind"], basis: FlowBasis, name = nameOfFn(fn)): FlowNode | undefined => {
    const sf = fn.getSourceFile();
    const file = rel(sf);
    const c = component(file);
    return addNode({
      id: `${file}#${lineOf(fn)}:${name}`, kind, name, file, startLine: lineOf(fn), endLine: endLineOf(fn), containerId: input.containerId,
      ...(c ? { componentId: c.id, componentName: c.name } : {}), ...(() => { const role = flowRoleOf(file, name, roleOfFile); return role ? { role, folderRole: roleOfFile(file) ?? undefined } : {}; })(), basis,
    });
  };
  const neighbour = (kind: "datastore" | "external", match: (id: string) => boolean) => (input.neighbours ?? []).filter(n => n.kind === kind && match(n.id));

  // ---------- how a call runs ----------
  const isFunctionLike = (n: ts.Node): n is ts.FunctionLikeDeclaration => ts.isFunctionLike(n) && "body" in n;
  const timingOf = (call: ts.Node, boundary: ts.Node, target?: ts.Node): FlowTiming => {
    for (let n: ts.Node = call; n !== boundary && n.parent; n = n.parent) {
      const p = n.parent;
      if (isFunctionLike(n) && ts.isCallExpression(p) && p.arguments.includes(n as ts.Expression)) {
        const callee = ts.isPropertyAccessExpression(p.expression) ? p.expression.name.text : ts.isIdentifier(p.expression) ? p.expression.text : "";
        return DEFERRERS.has(callee) ? "deferred" : "callback";
      }
      if (ts.isAwaitExpression(p)) return "await";
    }
    // Started and left: a statement of its own (or void, or .then/.catch on it), the function called being async.
    let top: ts.Node = call;
    let chained = false;
    while (top.parent && ts.isPropertyAccessExpression(top.parent) && ["then", "catch", "finally"].includes(top.parent.name.text) && top.parent.parent && ts.isCallExpression(top.parent.parent)) { top = top.parent.parent; chained = true; }
    if (top.parent && ts.isVoidExpression(top.parent)) return "fire-and-forget";
    const isAsync = !!target && ts.canHaveModifiers(target) && !!ts.getModifiers(target)?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword);
    if (top.parent && ts.isExpressionStatement(top.parent) && (isAsync || chained)) return "fire-and-forget";
    return "sync";
  };
  const conditionOf = (call: ts.Node, boundary: ts.Node): string | undefined => {
    for (let n: ts.Node = call; n !== boundary && n.parent; n = n.parent) {
      const p = n.parent;
      if (ts.isIfStatement(p) && n !== p.expression) return `if (${text(p.expression, 60)})${n === p.elseStatement ? " else" : ""}`;
      if (ts.isConditionalExpression(p) && n !== p.condition) return `${text(p.condition, 60)} ?`;
      if (ts.isCaseClause(p) || ts.isDefaultClause(p)) return ts.isCaseClause(p) ? `case ${text(p.expression, 40)}` : "default";
      if (ts.isCatchClause(p)) return "catch";
      if (ts.isBinaryExpression(p) && n === p.right && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind)) return `${text(p.left, 50)} ${p.operatorToken.getText()}`;
      if (isFunctionLike(p) && p !== boundary) continue;
    }
    return undefined;
  };

  // ---------- walking a function ----------
  /** Walked: a function's node with the functions bound to its parameters (its context). */
  const expanded = new Set<string>();
  const contexts = new Map<string, Set<string>>();
  /** The functions walked from the handler to the one being walked (a call back into one of them is recursion). */
  let stack: string[] = [];
  /** The functions entered and the calls they were entered through, innermost last (what a parameter is bound to). */
  let entered: { fn: ts.Node; call: ts.CallExpression }[] = [];
  /** Functions to walk, level by level (breadth first): when a limit is reached, the steps cut are the farthest from the
   * handler. Each carries the calls it was reached through, so its parameters are bound as on that path. */
  const queue: { fn: Fn; node: FlowNode; depth: number; entered: typeof entered; ancestors: string[] }[] = [];
  const expand = (fn: Fn, node: FlowNode, depth: number) => { queue.push({ fn, node, depth, entered: [...entered], ancestors: [...stack] }); };
  const drain = () => {
    while (queue.length) { const it = queue.shift()!; entered = it.entered; stack = [...it.ancestors]; walk(it.fn, it.node, it.depth); }
    entered = []; stack = [];
  };
  const keyOf = (n: ts.Node) => `${rel(n.getSourceFile())}:${n.pos}`;
  /** The parameters a function calls, calls a method of, or hands on to another call: what can make its walk differ. */
  const carriers = new Map<ts.Node, Map<number, boolean>>();
  /** By parameter index: whether a method of it is called (else it is called, or handed on to a call). */
  const carriersOf = (fn: Fn): Map<number, boolean> => {
    let out = carriers.get(fn);
    if (out) return out;
    const params = new Set<ts.Node>(fn.parameters);
    const found = new Map<number, boolean>();
    const visit = (n: ts.Node) => {
      if (ts.isIdentifier(n) && n.parent) {
        const p = n.parent;
        const direct = (ts.isCallExpression(p) || ts.isNewExpression(p)) && (p.expression === n || !!p.arguments?.includes(n));
        const method = ts.isPropertyAccessExpression(p) && p.expression === n && !!p.parent && ts.isCallExpression(p.parent) && p.parent.expression === p;
        if (direct || method) {
          const d = declOf(checker.getSymbolAtLocation(n));
          if (d && params.has(d)) { const i = fn.parameters.indexOf(d as ts.ParameterDeclaration); found.set(i, (found.get(i) ?? false) || method); }
        }
      }
      ts.forEachChild(n, visit);
    };
    if (fn.body) visit(fn.body);
    out = found;
    carriers.set(fn, out);
    return out;
  };
  /** The functions the call the function was entered through binds to those parameters, and the object literals whose
   * methods it calls: what can make its walk differ ("" when nothing can; plain data never does). */
  const contextOf = (fn: Fn): string => {
    const idx = carriersOf(fn);
    const call = entered.length && entered[entered.length - 1].fn === fn ? entered[entered.length - 1].call : undefined;
    if (!idx.size || !call) return "";
    const parts = [...idx].sort(([a], [b]) => a - b).map(([i, method]) => {
      const a = call.arguments[i];
      if (!a || ts.isSpreadElement(a)) return "";
      const r = functionValue(a) ? fromExpr(a, 1) : undefined;
      if (r && "fn" in r) return keyOf(r.fn);
      const o = method ? objectOf(a, 1) : undefined;
      return o && o.properties.some(p => ts.isMethodDeclaration(p) || (ts.isPropertyAssignment(p) && (ts.isArrowFunction(p.initializer) || ts.isFunctionExpression(p.initializer)))) ? keyOf(o) : "";
    });
    return parts.some(Boolean) ? parts.join(",") : "";
  };
  /** A function written inside another runs where it is called or handed to a call; the argument it is, if it is one. */
  const handedTo = (n: ts.Node): ts.CallExpression | ts.NewExpression | undefined => {
    let x: ts.Node = n;
    while (x.parent && (ts.isParenthesizedExpression(x.parent) || ts.isAsExpression(x.parent) || (ts.isConditionalExpression(x.parent) && x.parent.condition !== x)
      || (ts.isBinaryExpression(x.parent) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken].includes(x.parent.operatorToken.kind))
      || (ts.isPropertyAssignment(x.parent) && x.parent.initializer === x) || (ts.isMethodDeclaration(x) && ts.isObjectLiteralExpression(x.parent)) || ts.isObjectLiteralExpression(x.parent) && x !== n)) x = x.parent;
    const p = x.parent;
    return p && (ts.isCallExpression(p) || ts.isNewExpression(p)) && p.arguments?.includes(x as ts.Expression) ? p : undefined;
  };
  /** A call the project's own code answers: a function with a body, an interface's method with an implementation, or a
   * function passed in (an injected field, a parameter) bound to one. A function handed to it is reached through that
   * code's parameter (the call is followed and binds it), never here. */
  const throughProject = (host: ts.CallExpression | ts.NewExpression): boolean => {
    const sig = (() => { try { return checker.getResolvedSignature(host); } catch { return undefined; } })();
    let callee: ts.Expression = host.expression;
    while (ts.isNonNullExpression(callee) || ts.isParenthesizedExpression(callee)) callee = callee.expression;
    let decl: ts.Node | undefined = sig?.declaration && !ts.isJSDocSignature(sig.declaration) ? sig.declaration : undefined;
    if (decl && (ts.isFunctionTypeNode(decl) || (decl.parent && ts.isTypeLiteralNode(decl.parent)))) { const d = declOf(symbolOf(callee)); if (d && inProject(d)) decl = d; }
    if (!decl || !inProject(decl)) { const d = declOf(symbolOf(callee)); decl = d && inProject(d) ? d : undefined; }
    if (!decl) return false;
    if ((decl as Fn).body) return true;
    const r = fromDecl(decl, 0);
    if (r && "fn" in r) return true;
    if (r && "member" in r) return implementationsOf(r.member).length > 0;
    if (ts.isParameter(decl) || (ts.isPropertyDeclaration(decl) && !decl.initializer)) return bindingsOf(decl, 0).found.length > 0;
    return false;
  };
  let storedCallbacks = 0;
  const callbackRuns = (host: ts.CallExpression | ts.NewExpression, arg: ts.Node, from: FlowNode) => {
    const callee = host.expression;
    const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : "";
    if (/^(push|unshift|set|add|on|once|off|addListener|removeListener|addEventListener|removeEventListener|prependListener|prependOnceListener)$/.test(name)) {
      storedCallbacks++;
      return false;
    }
    // Project implementations are handled via parameter bindings above. Only recognised
    // library contracts justify following a function passed as a value.
    if (DEFERRERS.has(name) || /^(map|flatMap|filter|find|findLast|findIndex|findLastIndex|some|every|reduce|reduceRight|forEach|sort|toSorted|then|catch|finally|subscribe|replace|replaceAll|Promise|from)$/.test(name)) return true;
    const id = "callback:" + keyOf(arg);
    const target = ts.isExpression(arg) ? fromExpr(arg) : undefined;
    const fn = target && "fn" in target ? target.fn : undefined;
    const u = addNode({ id, kind: "unresolved", name: "callback of " + text(callee, 60), basis: "UNKNOWN",
      file: rel(host.getSourceFile()), startLine: lineOf(host), note: "No evidence this call invokes the supplied function",
      ...(fn ? { candidates: [{ name: nameOfFn(fn), file: rel(fn.getSourceFile()), line: lineOf(fn) }] } : {}) });
    if (u) addEdge({ source: from.id, target: u.id, kind: "UNKNOWN", basis: "UNKNOWN", at: refOf(host), timing: "callback" });
    return false;
  };
  const walk = (fn: Fn, node: FlowNode, depth: number) => {
    if (!fn.body) return;
    const ctx = contextOf(fn);
    if (expanded.has(`${node.id}|${ctx}`)) return;
    if (depth >= limits.depth || Date.now() - started > limits.ms) { node.truncated = true; truncated = true; reached.add(depth >= limits.depth ? `depth ${limits.depth}` : `${limits.ms} ms`); return; }
    const seen = contexts.get(node.id) ?? new Set<string>();
    if (seen.size >= limits.contexts) { node.truncated = true; truncated = true; reached.add(`${limits.contexts} contexts per function`); return; }
    seen.add(ctx);
    contexts.set(node.id, seen);
    expanded.add(`${node.id}|${ctx}`);
    stack.push(node.id);
    const visit = (n: ts.Node) => {
      // A function written here is not run by being written: it is walked here only when handed to a library's call
      // (arr.map(x => ...), new Promise(...)); one handed to the project's own function is reached through that
      // function's parameter; one held in a variable or a property is reached where it is called.
      if (n !== fn.body && isFunctionLike(n)) {
        const host = handedTo(n);
        if (!host || throughProject(host)) return;
        if (!callbackRuns(host, n, node)) return;
      }
      if (ts.isClassLike(n) && n !== fn.body) return;
      if (ts.isCallExpression(n)) step(n, fn, node, depth);
      // A function named as an argument (`.map(label)`, `subscribe(id, send)`): handed to that call, as one written there.
      if ((ts.isIdentifier(n) || ts.isPropertyAccessExpression(n)) && n.parent && (ts.isCallExpression(n.parent) || ts.isNewExpression(n.parent)) && n.parent.arguments?.includes(n)) handed(n, n.parent, fn, node, depth);
      ts.forEachChild(n, visit);
    };
    visit(fn.body); // the body itself: an arrow's expression body may be the call
    stack.pop();
  };
  const follow = (target: Resolved & { fn: Fn }, from: FlowNode, call: ts.CallExpression, boundary: Fn, depth: number, kind: FlowEdgeKind, basis: FlowBasis, via?: string, handedTiming?: FlowTiming) => {
    const t = codeNode(target.fn, ts.isMethodDeclaration(target.fn) || ts.isConstructorDeclaration(target.fn) ? "method" : "function", basis);
    if (!t) return;
    const recursive = stack.includes(t.id);
    addEdge({ source: from.id, target: t.id, kind, basis, at: refOf(call), timing: handedTiming ?? timingOf(call, boundary, target.fn), ...cond(call, boundary), ...(via || target.via ? { via: via ?? target.via } : {}) });
    if (recursive) return;
    // A function handed to a call is not called by it with these arguments: nothing is bound through it.
    if (!handedTiming) entered.push({ fn: target.fn, call });
    expand(target.fn, t, depth + 1);
    if (!handedTiming) entered.pop();
  };
  /** A project function named as an argument of a library's call (or of one whose code is not known): that call runs it,
   * when or whether is up to it. Handed to the project's own function, it is reached through that function's parameter. */
  const handed = (arg: ts.Expression, host: ts.CallExpression | ts.NewExpression, boundary: Fn, from: FlowNode, depth: number) => {
    if (throughProject(host)) return;
    if (!functionValue(arg)) return;
    const r = fromExpr(arg);
    if (!r || !("fn" in r) || r.factory || !inProject(r.fn)) return;
    const callee = ts.isPropertyAccessExpression(host.expression) ? host.expression.name.text : ts.isIdentifier(host.expression) ? host.expression.text : "";
    if (!callbackRuns(host, arg, from)) return;
    follow(r, from, host as ts.CallExpression, boundary, depth, "FUNCTION_CALL", "INFERENCE", `handed to ${text(host.expression, 40)}`, DEFERRERS.has(callee) ? "deferred" : "callback");
  };
  const cond = (call: ts.Node, boundary: ts.Node) => { const c = conditionOf(call, boundary); return c ? { condition: c } : {}; };

  // A CQRS handler must reference the identical project declaration, not just a matching class name.
  const nestImport=(n:ts.Node)=>{
    const spec=fp.checker.getSymbolAtLocation(n)?.declarations?.find(ts.isImportSpecifier);
    const imp=spec?.parent.parent.parent;
    if(spec && imp && ts.isImportDeclaration(imp) && ts.isStringLiteral(imp.moduleSpecifier)
      && imp.moduleSpecifier.text==="@nestjs/cqrs")return (spec.propertyName??spec.name).text;
  };
  const dispatch=(receiver:ts.Expression,call:ts.CallExpression,boundary:Fn,from:FlowNode,depth:number)=>{
    const field=declOf(symbolOf(receiver));
    if(!field||!(ts.isParameter(field)||ts.isPropertyDeclaration(field))||!field.type||!ts.isTypeReferenceNode(field.type))return false;
    const bus=nestImport(field.type.typeName);
    if(bus!=="CommandBus"&&bus!=="QueryBus")return false;
    const dec=bus==="CommandBus"?"CommandHandler":"QueryHandler";
    const arg=call.arguments[0];
    const command=arg && ts.isNewExpression(arg)?declOf(symbolOf(arg.expression)):undefined;
    const matches:{fn:Fn}[]=[];
    if(command && ts.isClassDeclaration(command) && inProject(command)){
      for(const file of fp.program.getSourceFiles()){
        if(!inProject(file)||!file.text.includes("@nestjs/cqrs"))continue;
        for(const st of file.statements){
          if(!ts.isClassDeclaration(st))continue;
          if(!ts.getDecorators(st)?.some(d=>{
            const x=d.expression;
            return ts.isCallExpression(x)&&nestImport(x.expression)===dec&&x.arguments[0]&&declOf(symbolOf(x.arguments[0]))===command;
          }))continue;
          for(const method of st.members)if(ts.isMethodDeclaration(method)&&method.name.getText()==="execute"&&method.body)matches.push({fn:method});
        }
      }
    }
    const label=bus+".execute";
    if(matches.length===1)follow(matches[0],from,call,boundary,depth,"METHOD_CALL","INFERENCE",label+" → @"+dec);
    else undecided(label,call,matches,call,boundary,from,"METHOD_CALL",dec);
    return true;
  };
  const serviceSites = new Map(input.outbound?.map(h=>[h.file+"#"+h.offset,h]));
  const step = (call: ts.CallExpression, boundary: Fn, from: FlowNode, depth: number) => {
    const hop=serviceSites.size && serviceSites.get(rel(call.getSourceFile())+"#"+call.getStart());
    if(hop){
      const event=hop.route.method==="EMIT";
      const node=addNode({id:"rpc:"+hop.id,kind:"boundary",name:hop.route.method+" · "+hop.route.path,
        file:hop.file,startLine:lineOf(call),containerId:input.containerId,basis:"INFERENCE",note:"service-target-unverified"});
      if(node)addEdge({source:from.id,target:node.id,kind:event?"EVENT_EMIT":"METHOD_CALL",basis:"INFERENCE",
        at:refOf(call),timing:event?"fire-and-forget":timingOf(call,boundary),...cond(call,boundary),via:hop.route.method});
      return;
    }
    // `this.run!(...)`, `(fn)(...)`: the same function as `this.run(...)`.
    let callee: ts.Expression = call.expression;
    while (ts.isNonNullExpression(callee) || ts.isParenthesizedExpression(callee)) callee = callee.expression;
    const member = ts.isPropertyAccessExpression(callee) ? callee.name.text : undefined;
    const receiver = ts.isPropertyAccessExpression(callee) ? callee.expression : undefined;
    // A dynamic ClientProxy pattern (or multiple potential receivers) has no unique
    // service hop. Keep the branch open instead of claiming a complete trace.
    if(receiver && (member==="send"||member==="emit")){
      const prop=declOf(symbolOf(receiver));
      if(prop&&(ts.isParameter(prop)||ts.isPropertyDeclaration(prop))&&prop.type&&ts.isTypeReferenceNode(prop.type)){
        const spec=checker.getSymbolAtLocation(prop.type.typeName)?.declarations?.find(ts.isImportSpecifier);
        const imp=spec?.parent.parent.parent;
        if(spec&&imp&&ts.isImportDeclaration(imp)&&ts.isStringLiteral(imp.moduleSpecifier)&&
          imp.moduleSpecifier.text==="@nestjs/microservices"&&(spec.propertyName??spec.name).text==="ClientProxy")
          return undecided("ClientProxy."+member,call,[],call,boundary,from,"METHOD_CALL","receiver not resolved");
      }
    }
    if(receiver && member && ["get","set","del","hGet","hSet","mGet","mSet","exists"].includes(member)){
      const property=declOf(symbolOf(receiver));
      if(property && (ts.isParameter(property)||ts.isPropertyDeclaration(property)) && property.type && ts.isTypeReferenceNode(property.type)){
        const spec=checker.getSymbolAtLocation(property.type.typeName)?.declarations?.find(ts.isImportSpecifier);
        const imp=spec?.parent.parent.parent;
        if(spec && imp && ts.isImportDeclaration(imp) && ts.isStringLiteral(imp.moduleSpecifier)
           && imp.moduleSpecifier.text==="redis" && (spec.propertyName??spec.name).text==="RedisClientType"){
          const kind=["get","hGet","mGet","exists"].includes(member)?"DATABASE_READ":"DATABASE_WRITE";
          const store=neighbour("datastore",id=>id.includes("redis"));
          const target=addNode({id:"store:redis",name:store.length===1?store[0].name:"Redis",kind:"datastore",basis:"INFERENCE"});
          if(target)addEdge({source:from.id,target:target.id,kind,basis:"INFERENCE",timing:timingOf(call,boundary),at:refOf(call),via:"RedisClientType."+member,...cond(call,boundary)});
          return;
        }
      }
    }
    if(receiver && member==="execute" && dispatch(receiver,call,boundary,from,depth))return;
    const root = rootOf(callee);
    const rootName = ts.isIdentifier(root) ? root.text : undefined;
    if (ts.isIdentifier(callee) && (DEFERRERS.has(callee.text) || callee.text === "require")) return;
    if (rootName && FRAMEWORK_ROOTS.has(rootName) && !(rootName === "process" && member === "nextTick")) {
      const d = declOf(symbolOf(root));
      if (!d || !inProject(d) || ts.isParameter(d)) return;
    }

    // A database operation on a model: read or write by the method called.
    if (receiver && member && (READS.has(member) || WRITES.has(member))) {
      const model = operationOf(receiver, member);
      if (model) {
        const kind: FlowEdgeKind = WRITES.has(member) ? "DATABASE_WRITE" : "DATABASE_READ";
        const mNode = addNode({ id: `model:${model.orm}:${model.name}`, kind: "model", name: model.name, basis: "INFERENCE", note: `${model.orm} model` });
        if (!mNode) return;
        addEdge({ source: from.id, target: mNode.id, kind, basis: "INFERENCE", at: refOf(call), timing: timingOf(call, boundary), ...cond(call, boundary), via: `${model.orm}: ${member}()` });
        const stores = neighbour("datastore", id => model.orm === "Mongoose" ? /mongo/.test(id) : /(postgres|mysql|sqlite|sql|maria|mssql)/.test(id));
        if (stores.length === 1) {
          const s = addNode({ id: `store:${stores[0].id}`, kind: "datastore", name: stores[0].name, basis: "INFERENCE", note: `the container's ${model.orm === "Mongoose" ? "MongoDB" : "SQL"} store (C2)` });
          if (s) addEdge({ source: mNode.id, target: s.id, kind: "DATABASE_ACCESS", basis: "INFERENCE", count: 1, timing: "sync" } as Omit<FlowEdge, "id" | "count">);
        } else mNode.note = `${model.orm} model; the database it is stored in is not determined (${stores.length} candidate stores)`;
        return;
      }
    }

    // A call the compiler resolves into the project's code.
    const sig = (() => { try { return checker.getResolvedSignature(call); } catch { return undefined; } })();
    let decl: ts.Node | undefined = sig?.declaration && !ts.isJSDocSignature(sig.declaration) ? sig.declaration : undefined;
    // A call through a function-typed property or parameter (`now: () => Date`): what is called is that property.
    if (decl && (ts.isFunctionTypeNode(decl) || ts.isTypeLiteralNode(decl.parent))) { const d = declOf(symbolOf(callee)); if (d && inProject(d)) decl = d; }
    if (!decl || !inProject(decl)) { const d = declOf(symbolOf(callee)); if (d && inProject(d)) decl = d; else decl = decl && inProject(decl) ? decl : undefined; }
    const kind: FlowEdgeKind = receiver ? "METHOD_CALL" : "FUNCTION_CALL";
    if (decl) {
      const r = fromDecl(decl, 0);
      if (r && "fn" in r) return follow(r as Resolved & { fn: Fn }, from, call, boundary, depth, kind, r.basis ?? "FACT");
      if (r && "member" in r) {
        const impls = implementationsOf(r.member);
        const o = r.member.parent;
        const owner = o && (ts.isInterfaceDeclaration(o) || ts.isClassDeclaration(o)) ? o.name?.text
          : o && ts.isTypeLiteralNode(o) && o.parent && ts.isTypeAliasDeclaration(o.parent) ? o.parent.name.text : undefined;
        // A method of a type written inline (a cast, a parameter's shape) with nothing bound to it: data, not a step.
        if (!owner && !impls.length) return;
        const label = `${owner ?? "(inline type)"}.${r.member.name?.getText() ?? "?"}`;
        if (impls.length === 1) return follow(impls[0], from, call, boundary, depth, kind, "INFERENCE", `${label} → its one implementation${impls[0].via ? ` (${impls[0].via})` : ""}`);
        return undecided(label, r.member, impls, call, boundary, from, kind);
      }
      // A function passed in (a parameter or a field) bound to several functions, or to none found.
      if (ts.isParameter(decl) || (ts.isPropertyDeclaration(decl) && !decl.initializer)) {
        const b = bindingsOf(decl, 0);
        if (!b.found.length && !b.others && b.lib) return; // the language's or a package's function (Math.random, fetch, resolve)
        return undecided(text(callee, 60), decl, b.found, call, boundary, from, kind, `a function passed in (parameter or field)${b.others + b.lib ? `; ${b.others + b.lib} bound value(s) outside the project's code` : ""}`, b.others + b.lib);
      }
    }

    // A package: an external system's client, an HTTP client, a queue, an event emitter, a raw query to a store.
    const pkg = receiver ? moduleOfExpr(receiver) : ts.isIdentifier(callee) ? moduleOfSymbol(checker.getSymbolAtLocation(callee), 0) : undefined;
    const globalFetch = ts.isIdentifier(callee) && callee.text === "fetch" && !declOf(symbolOf(callee));
    if (pkg || globalFetch) {
      const ext = pkg ? INTEGRATIONS.find(i => i.kind === "external" && i.packages && Object.keys(i.packages).some(p => p === pkg)) : undefined;
      const store = pkg ? INTEGRATIONS.find(i => i.kind === "datastore" && i.packages && Object.keys(i.packages).some(p => p === pkg)) : undefined;
      if (ext) {
        const match = neighbour("external", id => id.includes(ext.key));
        const n = addNode({ id: `ext:${ext.key}`, kind: "external", name: match[0]?.name ?? ext.name, basis: "INFERENCE", note: `${ext.packages![pkg!]} client (${pkg})` });
        if (n) addEdge({ source: from.id, target: n.id, kind: "EXTERNAL_API", basis: "INFERENCE", at: refOf(call), timing: timingOf(call, boundary), ...cond(call, boundary), via: text(callee, 60) });
        return;
      }
      if (globalFetch || HTTP_CLIENTS.has(pkg!)) {
        const n = addNode({ id: `ext:http:${pkg ?? "fetch"}`, kind: "external", name: `HTTP request (${pkg ?? "fetch"})`, basis: "UNKNOWN", note: "an outgoing HTTP request; its target is matched in the container view (C2), not here" });
        if (n) addEdge({ source: from.id, target: n.id, kind: "EXTERNAL_API", basis: "INFERENCE", at: refOf(call), timing: timingOf(call, boundary), ...cond(call, boundary), via: text(callee, 60) });
        return;
      }
      if (store && member && RAW_SQL.has(member)) {
        const sql = call.arguments[0] && (ts.isStringLiteralLike(call.arguments[0]) || ts.isTemplateExpression(call.arguments[0])) ? call.arguments[0].getText().replace(/^[`'"]\s*/, "").slice(0, 12).toUpperCase() : "";
        const kindOf: FlowEdgeKind = /^SELECT|^WITH/.test(sql) ? "DATABASE_READ" : /^(INSERT|UPDATE|DELETE|MERGE|UPSERT)/.test(sql) ? "DATABASE_WRITE" : "DATABASE_ACCESS";
        const match = neighbour("datastore", id => id.includes(store.key));
        const n = addNode({ id: `store:${match[0]?.id ?? store.key}`, kind: "datastore", name: match[0]?.name ?? store.name, basis: "INFERENCE", note: `${pkg} ${member}()` });
        if (n) addEdge({ source: from.id, target: n.id, kind: kindOf, basis: kindOf === "DATABASE_ACCESS" ? "UNKNOWN" : "INFERENCE", at: refOf(call), timing: timingOf(call, boundary), ...cond(call, boundary), via: `${pkg}: ${member}()` });
        return;
      }
      if (QUEUES.has(pkg!) && member && PUBLISH.has(member)) {
        const first = call.arguments[0];
        const name = first ? (ts.isStringLiteralLike(first) ? first.text : text(first, 50)) : "?";
        const n = addNode({ id: `boundary:queue:${pkg}:${name}`, kind: "boundary", name: `${pkg}: ${name}`, basis: "UNKNOWN", note: "a message or job is sent; who consumes it is not followed in v0" });
        if (n) addEdge({ source: from.id, target: n.id, kind: "QUEUE_PUBLISH", basis: "INFERENCE", at: refOf(call), timing: "fire-and-forget", ...cond(call, boundary), via: text(callee, 60) });
        return;
      }
      if (EVENT_MODULES.has(pkg!) && member === "emit") return emitted(call, boundary, from, depth, pkg);
      return; // another package's call: not a step of the flow
    }
    if (member === "emit" && call.arguments[0] && ts.isStringLiteralLike(call.arguments[0])) return emitted(call, boundary, from, depth);
    // Resolved by the compiler into the language's library (an array's includes, a date's toISOString): not a step.
    if ((sig?.declaration && !inProject(sig.declaration)) || (() => { const d = declOf(symbolOf(callee)); return !!d && !inProject(d); })()) return;

    // A call on the project's own object the compiler could not resolve (no type): the branch ends here, said so.
    if (receiver && member) {
      const r = rootOf(receiver);
      // Only a project object: a field of this class (dependency injection) or a binding imported from another project
      // file, called directly (not the result of a call, not local data, which the compiler may not type).
      let chained = false;
      for (let x: ts.Expression = receiver; ts.isPropertyAccessExpression(x) || ts.isCallExpression(x) || ts.isNonNullExpression(x) || ts.isElementAccessExpression(x); x = x.expression) if (ts.isCallExpression(x) || ts.isElementAccessExpression(x)) chained = true;
      const imported = () => {
        if (!ts.isIdentifier(r)) return false;
        const s = checker.getSymbolAtLocation(r);
        if (!s || !(s.flags & ts.SymbolFlags.Alias)) return false;
        const d = declOf(aliased(s));
        return !!d && inProject(d);
      };
      const dynamicResult = () => {
        if (!ts.isIdentifier(r) || /^(map|flatMap|filter|forEach|reduce|find|some|every|trim|slice|sort|push|join|includes|toString|split|replace|toLowerCase|toUpperCase|startsWith|endsWith|indexOf|then|catch|finally)$/.test(member)) return false;
        const decl = declOf(symbolOf(r));
        if (!decl || !ts.isVariableDeclaration(decl) || !decl.initializer) return false;
        let expr = decl.initializer;
        while (ts.isAwaitExpression(expr) || ts.isAsExpression(expr) || ts.isParenthesizedExpression(expr)) expr = expr.expression;
        if (!ts.isCallExpression(expr)) return false;
        const target = declOf(symbolOf(expr.expression));
        return !!target && inProject(target) && !!(checker.getTypeAtLocation(receiver).flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown));
      };
      const own = !chained && (dynamicResult() || r.kind === ts.SyntaxKind.ThisKeyword || ts.isPropertyAccessExpression(r) && r.expression.kind === ts.SyntaxKind.ThisKeyword || imported());
      if (own && !(rootName && FRAMEWORK_ROOTS.has(rootName))) {
        const label = text(callee, 70);
        const n = addNode({ id: `unresolved:${rel(call.getSourceFile())}:${lineOf(call)}:${label}`, kind: "unresolved", name: `${label}()`, basis: "UNKNOWN", file: rel(call.getSourceFile()), startLine: lineOf(call), note: "the compiler could not resolve this call (no type for the receiver)" });
        if (n) addEdge({ source: from.id, target: n.id, kind: "UNKNOWN", basis: "UNKNOWN", at: refOf(call), timing: timingOf(call, boundary), ...cond(call, boundary) });
      }
    }
  };
  /** A call whose target is not decided: several candidates (AMBIGUOUS, none chosen) or none found (UNKNOWN). */
  const undecided = (label: string, at: ts.Node, impls: (Resolved & { fn: Fn })[], call: ts.CallExpression, boundary: Fn, from: FlowNode, kind: FlowEdgeKind, what = "", others = 0) => {
    const several = impls.length + others > 1;
    const n = addNode({
      id: `${several ? "ambiguous" : "unresolved"}:${rel(at.getSourceFile())}:${lineOf(at)}:${label}`, kind: "unresolved", name: label, basis: several ? "AMBIGUOUS" : "UNKNOWN",
      file: rel(at.getSourceFile()), startLine: lineOf(at), endLine: endLineOf(at),
      note: several ? `${what ? `${what}: ` : ""}${impls.length + others} candidates; none chosen` : impls.length ? `${what}` : `${what ? `${what}: ` : ""}no implementation found in the container's code`,
      ...(impls.length ? { candidates: impls.slice(0, 20).map(m => ({ name: nameOfFn(m.fn), file: rel(m.fn.getSourceFile()), line: lineOf(m.fn) })) } : {}),
    });
    if (n) addEdge({ source: from.id, target: n.id, kind, basis: n.basis, at: refOf(call), timing: timingOf(call, boundary), ...cond(call, boundary), via: label });
  };
  /** Which emitter an expression is: the declaration holding it, and whether that declaration makes its own instance
   * (`new EventEmitter()`). `this` is the instance of its class. Undefined when it cannot be told. */
  const emitterOf = (e: ts.Expression, depth = 0): { key: string; own: boolean } | undefined => {
    if (depth > 6) return undefined;
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return emitterOf(e.expression, depth + 1);
    if (e.kind === ts.SyntaxKind.ThisKeyword) {
      let c: ts.Node | undefined = e.parent;
      while (c && !ts.isClassLike(c)) c = c.parent;
      return c ? { key: `class:${keyOf(c)}`, own: false } : undefined;
    }
    if (!ts.isIdentifier(e) && !ts.isPropertyAccessExpression(e)) return undefined;
    const d = declOf(symbolOf(e));
    if (!d || !inProject(d)) return undefined;
    if ((ts.isVariableDeclaration(d) || ts.isPropertyDeclaration(d) || ts.isPropertyAssignment(d)) && d.initializer) {
      let init: ts.Expression = d.initializer;
      while (ts.isParenthesizedExpression(init) || ts.isAsExpression(init) || ts.isNonNullExpression(init)) init = init.expression;
      if (ts.isIdentifier(init) || ts.isPropertyAccessExpression(init)) return emitterOf(init, depth + 1) ?? { key: keyOf(d), own: false };
      if (ts.isPropertyDeclaration(d) && ts.isPropertyAccessExpression(e) && ts.isNewExpression(init)
          && !d.modifiers?.some(m => m.kind === ts.SyntaxKind.StaticKeyword)) {
        const owner = emitterOf(e.expression, depth + 1);
        if (!owner) return undefined;
        return { key: owner.key + "." + keyOf(d), own: owner.own };
      }
      return { key: keyOf(d), own: ts.isNewExpression(init) };
    }
    return { key: keyOf(d), own: false }; // a parameter, an injected field: which instance it holds is not known here
  };
  const emitted = (call: ts.CallExpression, boundary: Fn, from: FlowNode, depth: number, pkg?: string) => {
    const first = call.arguments[0];
    if (!first || !ts.isStringLiteralLike(first)) return;
    const event = first.text;
    const receiver = ts.isPropertyAccessExpression(call.expression) ? call.expression.expression : undefined;
    const source = receiver ? emitterOf(receiver) : undefined;
    const n = addNode({ id: `boundary:event:${event}:${source?.key ?? "?"}`, kind: "boundary", name: `event "${event}"`, basis: "FACT", note: "an event is emitted; it is joined to the listeners registered on the same emitter under the same name" });
    if (!n) return;
    addEdge({ source: from.id, target: n.id, kind: "EVENT_EMIT", basis: "FACT", at: refOf(call), timing: "sync", ...cond(call, boundary) });
    const unsure: (Resolved & { fn: Fn })[] = [];
    for (const l of listenersOf(event)) {
      const r = ts.isMethodDeclaration(l.handler) ? { fn: l.handler as Fn } : fromExpr(l.handler);
      if (!r || !("fn" in r)) continue;
      // Joined: the same emitter, or @OnEvent with the framework's event bus. Never: two emitters each made on their own,
      // or two classes' own instances. Otherwise the listener is a candidate, not followed.
      let join: string | undefined;
      if (ts.isDecorator(l.at)) {
        if (pkg === "@nestjs/event-emitter") join = "@OnEvent: the framework's event bus";
        else if (pkg) continue;
      } else {
        const on = ts.isCallExpression(l.at) && ts.isPropertyAccessExpression(l.at.expression) ? emitterOf(l.at.expression.expression) : undefined;
        if (source && on && source.key === on.key) join = `listener of "${event}" on the same emitter`;
        else if (source && on && ((source.own && on.own) || (source.key.startsWith("class:") && on.key.startsWith("class:")))) continue;
      }
      if (!join) { unsure.push({ fn: r.fn, via: `registered at ${rel(l.at.getSourceFile())}:${lineOf(l.at)}` }); continue; }
      const t = codeNode(r.fn, "function", "INFERENCE");
      if (!t) continue;
      addEdge({ source: n.id, target: t.id, kind: "EVENT_HANDLER", basis: "INFERENCE", at: refOf(l.at), timing: "callback", via: join });
      if (!stack.includes(t.id)) expand(r.fn, t, depth + 1);
    }
    if (unsure.length) {
      const several = unsure.length > 1;
      const u = addNode({ id: `listeners:${event}:${keyOf(call)}`, kind: "unresolved", name: `listeners of "${event}" (emitter not identified)`, basis: several ? "AMBIGUOUS" : "UNKNOWN",
        note: `${unsure.length} listener(s) registered under this name on an emitter not shown to be the one emitting; none followed`,
        candidates: unsure.slice(0, 20).map(c => ({ name: nameOfFn(c.fn), file: rel(c.fn.getSourceFile()), line: lineOf(c.fn) })) });
      if (u) addEdge({ source: n.id, target: u.id, kind: "EVENT_HANDLER", basis: u.basis, timing: "callback", via: `same event name; emitter not identified` });
    }
  };

  // ---------- the route ----------
  const sf = program.getSourceFile(ROOT + input.route.file);
  const { route } = input;
  const entry: FlowNode = { id: "entry", kind: "endpoint", name: `${route.method} ${route.path}`, file: route.file, startLine: route.line, containerId: input.containerId, basis: "FACT",
    ...(() => { const c = component(route.file); return c ? { componentId: c.id, componentName: c.name } : {}; })() };
  nodes.set(entry.id, entry);
  if (!sf) return { nodes: [...nodes.values()], edges: [], limitations: ["route-file-not-in-program (the file declaring the route is not among the container's files read)"], truncated: false, entryFound: false };

  // Express style: the registration call on the route's line; NestJS: the decorated method on that line. Several on one
  // line are told apart as the container view (C2) told the routes apart: the method, the path written (the route's
  // path ends with it, whatever prefix the router is mounted under) and the handler's text; never by their order.
  const at = (n: ts.Node) => lineOf(n) === route.line;
  const regs: ts.CallExpression[] = [];
  const nests: ts.MethodDeclaration[] = [];
  const serviceEntry=["GRPC","SEND","EMIT"].includes(route.method);
  const sameMethod = (m: string) => m === route.method.toLowerCase() || m === "all" || (m === "del" && route.method === "DELETE");
  const find = (n: ts.Node) => {
    if(serviceEntry){
      if(ts.isMethodDeclaration(n) && n.name.getText()===route.handler &&
        ts.getDecorators(n)?.some(d=>ts.isCallExpression(d.expression) && d.expression.getStart()===route.offset && at(d.expression)))nests.push(n);
      ts.forEachChild(n,find);
      return;
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && METHODS.has(n.expression.name.text) && (at(n.expression.name) || n.expression.name.getStart() === route.offset) && sameMethod(n.expression.name.text)) regs.push(n);
    else if (ts.isMethodDeclaration(n) && (at(n) || at(n.name)) && (ts.getDecorators(n) ?? []).some(d => ts.isCallExpression(d.expression) && NEST_METHODS.has(text(d.expression.expression)))) nests.push(n);
    ts.forEachChild(n, find);
  };
  find(sf);
  if (!serviceEntry && !regs.length && !nests.length) {
    // A registration whose method name sits on another line than the route's (a long chain): a route call starting there.
    const loose = (n: ts.Node) => { if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && METHODS.has(n.expression.name.text) && at(n) && sameMethod(n.expression.name.text)) regs.push(n); ts.forEachChild(n, loose); };
    loose(sf);
  }
  const norm = (p: string) => `/${p}`.replace(/\/+/g, "/").replace(/(.)\/$/, "$1");
  /** The path a registration writes: its first argument, or the path of the .route() its chain starts from. */
  const pathOf = (c: ts.CallExpression): string | undefined => {
    const first = c.arguments[0];
    if (first && ts.isStringLiteralLike(first)) return first.text;
    for (let e: ts.Expression = c.expression; ts.isPropertyAccessExpression(e) && ts.isCallExpression(e.expression); e = e.expression.expression) {
      const inner = e.expression;
      if (ts.isPropertyAccessExpression(inner.expression) && inner.expression.name.text === "route") return inner.arguments[0] && ts.isStringLiteralLike(inner.arguments[0]) ? inner.arguments[0].text : undefined;
    }
    return undefined;
  };
  const handlerTextOf = (c: ts.CallExpression) => { const last = c.arguments[c.arguments.length - 1]; return !last ? undefined : ts.isArrowFunction(last) || ts.isFunctionExpression(last) ? "(inline handler)" : last.getText().replace(/\s+/g, " ").slice(0, 80); };
  const suffix = (c: ts.CallExpression) => { const p = pathOf(c); if (p === undefined) return -1; const n = norm(p); const full = norm(route.path); return n === "/" ? 0 : full === n || full.endsWith(n) ? n.length : -2; };
  const position = regs.find(c => ts.isPropertyAccessExpression(c.expression) && c.expression.name.getStart() === route.offset);
  if (route.repeated || (position && regs.some(c => c !== position && pathOf(c) !== undefined && pathOf(c) === pathOf(position)))) {
    limitations.push("route-registered-again (line " + route.line + ", first registration)");
  }
  let candidates = position ? [position] : regs;
  if (candidates.length > 1 && route.handler) { const h = candidates.filter(c => handlerTextOf(c) === route.handler); if (h.length) candidates = h; }
  if (candidates.length > 1) {
    const best = Math.max(...candidates.map(suffix));
    if (best >= 0) candidates = candidates.filter(c => suffix(c) === best);
  }
  // Still several, with different handlers: none is chosen.
  const ambiguousRoute = candidates.length > 1;
  const registration: ts.CallExpression | undefined = ambiguousRoute ? undefined : candidates[0];
  const nest: ts.MethodDeclaration | undefined = nests.length > 1 && route.handler ? nests.find(m => nameOfFn(m) === route.handler) ?? (new Set(nests.map(m => nameOfFn(m))).size === 1 ? nests[0] : undefined) : nests[0];

  if (nest) {
    const handler = codeNode(nest, "handler", "FACT");
    if (handler) {
      addEdge({ source: entry.id, target: handler.id, kind: "ROUTE_HANDLER", basis: "FACT", at: refOf(nest.name), timing: "sync" });
      // Guards on the method or its class run before it: listed, not followed.
      const guards = [...(ts.getDecorators(nest) ?? []), ...(ts.isClassLike(nest.parent) ? ts.getDecorators(nest.parent) ?? [] : [])]
        .filter(d => ts.isCallExpression(d.expression) && text(d.expression.expression) === "UseGuards");
      for (const g of guards) for (const a of (g.expression as ts.CallExpression).arguments) {
        const d = declOf(symbolOf(a));
        const cls = d && (ts.isClassDeclaration(d) ? d : undefined);
        const can = cls?.members.find((m): m is ts.MethodDeclaration => ts.isMethodDeclaration(m) && m.name.getText() === "canActivate");
        const mw = can ? codeNode(can, "middleware", "FACT") : addNode({ id: `middleware:${text(a)}`, kind: "middleware", name: text(a), basis: "UNKNOWN", note: "a guard the compiler could not resolve" });
        if (mw) { mw.note = "guard (authorization or validation), run before the handler; not followed"; addEdge({ source: entry.id, target: mw.id, kind: "MIDDLEWARE", basis: mw.basis, at: refOf(g), timing: "sync" }); }
      }
      expand(nest as Fn, handler, 0);
    }
  } else if (registration) {
    const args = [...registration.arguments];
    const handlers = args.length && (ts.isStringLiteralLike(args[0]) || ts.isTemplateExpression(args[0]) || ts.isRegularExpressionLiteral(args[0]) || ts.isArrayLiteralExpression(args[0])) ? args.slice(1) : args;
    const last = handlers[handlers.length - 1];
    // `...read`: the elements of the array the spread names, in order (each listed where the array declares it).
    const flat = (a: ts.Expression, depth = 0): ts.Expression[] => {
      const inner = ts.isSpreadElement(a) ? a.expression : ts.isArrayLiteralExpression(a) ? a : undefined;
      if (!inner || depth > 3) return [a];
      if (ts.isArrayLiteralExpression(inner)) return inner.elements.flatMap(e => flat(e, depth + 1));
      const d = declOf(symbolOf(inner));
      return d && ts.isVariableDeclaration(d) && d.initializer && ts.isArrayLiteralExpression(d.initializer) ? d.initializer.elements.flatMap(e => flat(e, depth + 1)) : [a];
    };
    handlers.slice(0, -1).flatMap(a => flat(a)).forEach((a, i) => {
      const r = fromExpr(a);
      const pkg = r && "fn" in r ? undefined : moduleOfExpr(a);
      const mw = r && "fn" in r ? codeNode(r.fn, "middleware", r.basis ?? "FACT", r.factory ? text(a, 60) : nameOfFn(r.fn))
        : pkg ? addNode({ id: `middleware:pkg:${text(a, 60)}`, kind: "middleware", name: text(a, 60), basis: "FACT", note: `middleware from the package ${pkg}; not followed` })
          : addNode({ id: `middleware:${i}:${text(a, 40)}`, kind: "middleware", name: text(a, 60), basis: "UNKNOWN", note: "middleware the compiler could not resolve" });
      if (mw) {
        if (!mw.note) mw.note = /auth|role|permission|guard|admin|owner|verify|jwt|token/i.test(mw.name) ? "middleware, named like an access check (INFERENCE from its name); not followed" : "middleware run before the handler; not followed";
        addEdge({ source: entry.id, target: mw.id, kind: "MIDDLEWARE", basis: mw.basis, at: refOf(a), timing: "sync", via: `#${i + 1}${r && "fn" in r && r.via ? ` ${r.via}` : ""}` });
      }
    });
    const r = last ? fromExpr(last) : undefined;
    if (r && "fn" in r) {
      const name = ts.isArrowFunction(r.fn) || ts.isFunctionExpression(r.fn) ? (nameOfFn(r.fn).startsWith("(") ? `(inline handler)` : nameOfFn(r.fn)) : nameOfFn(r.fn);
      const handler = codeNode(r.fn, "handler", "FACT", name);
      if (handler) {
        addEdge({ source: entry.id, target: handler.id, kind: "ROUTE_HANDLER", basis: "FACT", at: refOf(last), timing: "sync", ...(r.via ? { via: r.via } : {}) });
        expand(r.fn, handler, 0);
      }
    } else {
      const pkg = last ? moduleOfExpr(last) : undefined;
      const n = pkg
        ? addNode({ id: "handler:pkg", kind: "handler", name: text(last!, 60), basis: "FACT", file: route.file, startLine: route.line, note: `a handler from the package ${pkg}; its code is not in the repository and is not followed` })
        : addNode({ id: "unresolved:handler", kind: "handler", name: last ? text(last, 60) : "?", basis: "UNKNOWN", file: route.file, startLine: route.line, note: "the handler the route names could not be resolved to a function" });
      if (n) addEdge({ source: entry.id, target: n.id, kind: "ROUTE_HANDLER", basis: n.basis, at: last ? refOf(last) : undefined, timing: "sync" });
      limitations.push(pkg ? `handler-in-package (${pkg})` : "handler-not-resolved");
    }
    limitations.push("router-middleware-not-shown (middleware mounted with use() on a router or the app runs too; only the middleware named on the route is listed)");
  } else if (ambiguousRoute || nests.length > 1) {
    const n = addNode({ id: "ambiguous:handler", kind: "handler", name: `${candidates.length || nests.length} registrations on the route's line`, basis: "AMBIGUOUS", file: route.file, startLine: route.line,
      note: "several route registrations on this line match the route's method and path; none is chosen",
      candidates: (ambiguousRoute ? candidates.map(c => ({ name: handlerTextOf(c) ?? "?", file: route.file, line: route.line })) : nests.map(m => ({ name: nameOfFn(m), file: route.file, line: lineOf(m) }))) });
    if (n) addEdge({ source: entry.id, target: n.id, kind: "ROUTE_HANDLER", basis: "AMBIGUOUS", timing: "sync" });
    limitations.push("route-registration-ambiguous (several registrations on the route's line; none chosen)");
  } else limitations.push("route-registration-not-found (no route call or decorated method on the route's line)");

  drain();
  if (storedCallbacks) limitations.push("callbacks-not-called (" + storedCallbacks + " callbacks)");
  if (truncated) limitations.push(`truncated (${[...reached].join(", ")} reached: some calls were not followed)`);
  return { nodes: [...nodes.values()], edges: [...edges.values()], limitations, truncated, entryFound: !!(registration || nest || ambiguousRoute || nests.length > 1) };
}
