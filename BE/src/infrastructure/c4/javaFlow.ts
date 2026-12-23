// Feature Flow of a Java or Kotlin endpoint: the calls its handler makes, read from the source text of the container's
// files (javaTypes.ts). A step is taken when the receiver's type is written in the code or follows from what is written
// (FACT); an interface goes to its one implementation (INFERENCE) or stays AMBIGUOUS; a repository's method is a database
// operation, read or write by its query or its name. A call whose receiver has no known type ends the branch as UNKNOWN
// when the project has a method of that name. Never an execution trace; the TypeScript counterpart is flowTrace.ts.
import { roleOfFile } from "../../domain/architecture/naming.js";
import { INTEGRATIONS, inJavaPackage } from "../../domain/c4/integrations.js";
import { flowRoleOf, redactCode, type FlowBasis, type FlowEdge, type FlowEdgeKind, type FlowNode, type FlowTiming } from "../../domain/c4/flow.js";
import type { TraceInput, TraceResult } from "./flowTrace.js";
import { openingOf } from "./javaCalls.js";
import { attributes, partsOf, typeName, type JvmFile, type JvmMethod, type JvmType, type Span } from "./javaSyntax.js";
import { JvmTypes, enclosing, type Receiver, type Scope } from "./javaTypes.js";

const LIMITS = { depth: 12, nodes: 150, edges: 400, ms: 4000 };
const NOT_CALLS = new Set(["if", "for", "while", "switch", "catch", "synchronized", "return", "super", "this", "when", "fun", "try", "else", "do", "finally", "constructor", "init", "throw", "assert", "yield", "object", "class", "in", "is"]);

/** Spring Data and the libraries like it: an interface (or table object) of the project extending one of these is a store's door. */
const STORES: [RegExp, string][] = [
  [/^(JpaRepository|JpaSpecificationExecutor|JpaRepositoryImplementation|SimpleJpaRepository)$/, "Spring Data JPA"], [/^(Reactive)?MongoRepository$/, "Spring Data MongoDB"], [/^R2dbcRepository$/, "Spring Data R2DBC"],
  [/^(ElasticsearchRepository|CassandraRepository|Neo4jRepository|RedisDocumentRepository)$/, "Spring Data"],
  [/^((List)?CrudRepository|(List)?PagingAndSortingRepository|Reactive(Crud|Sorting)Repository|Coroutine(Crud|Sorting)Repository|Repository|QuerydslPredicateExecutor)$/, "Spring Data"],
  [/^(BaseMapper|ServiceImpl|IService)$/, "MyBatis-Plus"], [/^Panache(Mongo)?Repository(Base)?$/, "Panache"], [/^(Int|Long|UUID)?IdTable$|^Table$/, "Exposed"],
];
const READ = /^(find|get|read|query|search|stream|count|exists|list|select|load|fetch|by|all|lookup|page|slice|contains|one)/i;
const WRITE = /^(save|delete|remove|insert|update|persist|flush|create|add|merge|upsert|batch|replace|store|increment|drop|register|mark|set|put)/i;
/** Clients of a store used directly, by the simple name of their type: the methods that read and those that write. */
const CLIENTS: { type: RegExp; read: RegExp; write: RegExp; tech: string; store: RegExp; model?: boolean }[] = [
  { type: /^EntityManager$/, read: /^(find|getReference|create(Named|Native)?Query|createNamedStoredProcedureQuery)$/, write: /^(persist|merge|remove)$/, tech: "JPA", store: /sql|maria/, model: true },
  { type: /^(Stateless)?Session$/, read: /^(get|load|find|byId|bySimpleNaturalId|create(Named|Native|SQL)?Query|createCriteria|createSelectionQuery)$/, write: /^(save|persist|merge|update|saveOrUpdate|delete|remove|insert|createMutationQuery)$/, tech: "Hibernate", store: /sql|maria/, model: true },
  { type: /^(NamedParameter)?Jdbc(Template|Operations|Client)$|^NamedParameterJdbcOperations$/, read: /^query/, write: /^(update|batchUpdate|execute)$/, tech: "Spring JDBC", store: /sql|maria/ },
  { type: /^SimpleJdbcInsert$/, read: /^$/, write: /^execute/, tech: "Spring JDBC", store: /sql|maria/ },
  { type: /^(Reactive)?Mongo(Template|Operations)$/, read: /^(find(?!AndModify|AndRemove|AndReplace)|count|exists|aggregate|query|stream|estimatedCount)/, write: /^(save|insert|update|upsert|remove|findAnd|bulkOps|dropCollection)/, tech: "MongoTemplate", store: /mongo/, model: true },
  { type: /^MongoCollection$/, read: /^(find$|count|aggregate|distinct|watch)/, write: /^(insert|update|replace|delete|bulkWrite|findOneAnd)/, tech: "MongoDB driver", store: /mongo/ },
  { type: /^((Prepared|Callable)?Statement)$/, read: /^executeQuery$/, write: /^(executeUpdate|executeLargeUpdate|executeBatch)$/, tech: "JDBC", store: /sql|maria/ },
  { type: /^((String|Reactive|ReactiveString)?RedisTemplate|Jedis|ValueOperations|HashOperations|ListOperations|SetOperations|ZSetOperations)$/, read: /^(get|hget|hasKey|exists|keys|entries|range|members|multiGet|size|scan)/, write: /^(set|hset|put|delete|del|expire|increment|leftPush|rightPush|add|remove|setex)/, tech: "Redis", store: /redis/ },
  { type: /^DSLContext$/, read: /^(select|fetch|with)/, write: /^(insert|update|delete|merge|batch|execute)/, tech: "jOOQ", store: /sql|maria/ },
  { type: /^(DatastoreService|Datastore)$/, read: /^(get|prepare|run)/, write: /^(put|delete|add|update)/, tech: "Datastore client", store: /datastore/ },
];
const HTTP: { type: RegExp; call: RegExp }[] = [
  { type: /^Rest(Template|Operations)$/, call: /^(getFor|postFor|patchFor|headFor|optionsFor|put$|delete$|exchange$|execute$)/ },
  { type: /^(Web|Rest)Client$/, call: /^(get|post|put|patch|delete|head|options|method)$/ },
  { type: /^HttpClient$|^CloseableHttpClient$/, call: /^(send|sendAsync|execute|get|post|put|patch|delete|head|request)$/ },
  { type: /^OkHttpClient$/, call: /^newCall$/ }, { type: /^URL$/, call: /^(openConnection|openStream)$/ },
];
const QUEUE = { type: /^(KafkaTemplate|KafkaOperations|RabbitTemplate|AmqpTemplate|RabbitOperations|JmsTemplate|JmsOperations|StreamBridge|SqsTemplate|SnsTemplate|KafkaProducer|PubSubTemplate|Channel)$/, call: /^(send|convertAndSend|convertSendAndReceive|sendDefault|publish|basicPublish|sendMessage)$/ };
/** A command, a query or an event handed to a bus (Axon, Guava), which gives it to the method that takes its type. */
const DISPATCH = { type: /^(Reactor)?(CommandGateway|QueryGateway|EventGateway)$|^(Async)?EventBus$|^(CommandBus|QueryBus)$/, call: /^(send|sendAndWait|process|query|publish|post|dispatch)$/ };
const GUARDS = /^(PreAuthorize|PostAuthorize|Secured|RolesAllowed|DenyAll|RequiresPermissions|RequiresRoles|RequiresAuthentication|SaCheckLogin|SaCheckRole|SaCheckPermission)$/;
/** Names of the language's own methods: a value of unknown type with one of these is data, not a step. */
const LANGUAGE = /^(equals|hashCode|toString|compareTo|length|size|isEmpty|isBlank|contains\w*|get|put|add|addAll|remove|clear|map|flatMap|filter|forEach|collect|stream|sorted|reduce|orElse\w*|isPresent|ifPresent|of|valueOf|name|ordinal|format|split|trim|replace\w*|substring|indexOf|startsWith|endsWith|append|join|close|next|hasNext|then\w*|subscribe|apply|accept|test|run|call|let|also|with|copy|first\w*|last\w*|any|all|none|toList|toSet|joinToString)$/;

type Condition = string | undefined;

/** How a call at `at` runs inside `body`: the nearest branch around it, and whether a function handed to a call holds it. */
export function contextOf(f: JvmFile, body: Span, at: number): { condition: Condition; timing: FlowTiming } {
  // Written code nests a handful of levels; the nearest ones are what counts in a generated text of thousands.
  const opens = enclosing(f, body, at).slice(-40);
  let condition: Condition, timing: FlowTiming = "sync";
  const shown = (from: number, to: number) => redactCode(f.text.slice(from, to).replace(/\s+/g, " ").trim()).slice(0, 60);
  /** The word before a bracket, and before the parameters in front of it: `if (x) {`, `orders.map {`. */
  const wordBefore = (open: number): string => {
    let i = open - 1;
    while (i >= 0 && /\s/.test(f.code[i])) i--;
    if (f.code[i] === ")") { i = (openingOf(f, i) ?? i) - 1; while (i >= 0 && /\s/.test(f.code[i])) i--; }
    return /[\w$]+$/.exec(f.code.slice(Math.max(0, i - 60), i + 1))?.[0] ?? "";
  };
  for (let level = opens.length; level >= 0; level--) {
    const from = level ? opens[level - 1] + 1 : body[0], to = level < opens.length ? opens[level] : at;
    const bracket = level ? f.code[opens[level - 1]] : "{";
    const header = level && bracket === "{" ? wordBefore(opens[level - 1]) : "";
    const branches = header === "switch" || (f.kotlin && header === "when");
    // The statement the place is in, with what its brackets hold left out.
    let start = from, flat = "";
    const reset = (i: number) => { start = i; flat = ""; };
    let label: Condition;
    for (let i = from; i < to; i++) {
      const c = f.code[i];
      if (c === "(" || c === "[" || c === "{") {
        const close = Math.min(f.closing.get(i) ?? to, to - 1);
        flat += c + " ".repeat(Math.max(0, close - i - 1)) + (close > i ? f.code[close] : "");
        i = close;
        if (c === "{" && !/^\s*(else|catch|finally|while|[.,)?:;&|+*/=-]|::)/.test(f.code.slice(close + 1, close + 200))) reset(close + 1);
        continue;
      }
      if (c === ";" || (f.kotlin && c === "\n" && !/^\s*(\.|\?[.:]|&&|\|\||else\b|catch\b|finally\b|\))/.test(f.code.slice(i, i + 200)) && !/(?:[=+,(&|?:]|->)\s*$/.test(flat))) { reset(i + 1); continue; }
      flat += c;
      if (branches && (c === ":" || (c === ">" && f.code[i - 1] === "-"))) {
        const m = /\b(case\b\s*[\s\S]*|default\s*)(?::|->)$/.exec(flat) ?? (f.kotlin ? /^\s*([\s\S]*)->$/.exec(flat) : null);
        if (m) { const cut = start + flat.length - (c === ":" ? 1 : 2); label = /^\s*(default|else)/.test(m[1]) ? "default" : f.kotlin ? `case ${shown(start, cut)}` : `case ${shown(start + m.index + (/^\w/.test(m[0]) ? 0 : 1), cut).replace(/^case\s+/, "")}`.slice(0, 45); reset(i + 1); }
      }
    }
    // The nearest thing in the statement that decides whether the place is reached.
    let own: Condition, boundary = 0, question: string | undefined, lambda = false, tested: string | undefined;
    for (const m of flat.matchAll(/\bif\s*\(\s*\)|\bif\s*(?=\()|\belse\b|\bcatch\s*\(\s*\)|->|&&|\|\||\?:|\?(?![.:>\]])|:(?!:)|\breturn\b|(?<![=!<>])=(?!=)|,/g)) {
      const t = m[0], k = m.index;
      if (/^if/.test(t)) { const open = f.code.indexOf("(", start + k); const close = f.closing.get(open) ?? open; if (close < to) { tested = `if (${shown(open + 1, close)})`; own = tested; } boundary = close - start + 1; }
      else if (t === "else") { own = tested ? `${tested} else` : own; boundary = k + 4; }
      else if (/^catch/.test(t)) own = "catch";
      else if (t === "->") { if (!branches) { lambda = true; own = undefined; tested = undefined; } boundary = k + 2; }
      else if (t === "&&" || t === "||") own = `${shown(start + boundary, start + k).slice(0, 50)} ${t}`;
      else if (t === "?:" && f.kotlin) own = `${shown(start + boundary, start + k).slice(0, 50)} ??`;
      else if (t === "?" && !f.kotlin && !/[<,]\s*$/.test(flat.slice(0, k))) { question = shown(start + boundary, start + k); own = `${question} ?`; }
      else if (t === ":" && question !== undefined) { own = `${question} ? … :`; question = undefined; }
      else if (t === "return" || t === "=" || t === ",") { boundary = k + t.length; if (t !== "=" || !/\bif\b/.test(flat.slice(0, k))) { if (own && own !== tested && !own.startsWith("if (") && own !== "catch") own = undefined; } }
    }
    condition ??= own ?? label;
    // A block that is neither the body nor a branch: a function handed to the call in front of it.
    const block = level > 0 && bracket === "{" && f.kotlin && !/^(if|else|for|while|do|try|catch|finally|when|synchronized|run|let|also|apply|with|use|withContext|coroutineScope|transaction)$/.test(header) && !/->\s*$/.test(f.code.slice(Math.max(0, opens[level - 1] - 40), opens[level - 1]));
    if (lambda || block) {
      const host = bracket === "(" ? wordBefore(opens[level - 1] ?? 0) : header;
      timing = /^(runAsync|supplyAsync|submit|launch)$/.test(host) ? "fire-and-forget" : /^(schedule|scheduleAtFixedRate|scheduleWithFixedDelay|delayedExecutor)$/.test(host) ? "deferred" : timing === "sync" ? "callback" : timing;
    }
  }
  return { condition, timing };
}

export function traceJavaRoute(types: JvmTypes, input: TraceInput): TraceResult {
  const limits = { ...LIMITS, ...input.limits };
  const started = Date.now();
  const nodes = new Map<string, FlowNode>();
  const edges = new Map<string, FlowEdge>();
  const limitations: string[] = [];
  const reached = new Set<string>();
  let truncated = false, constructed = 0;
  const { route } = input;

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
    if (seen) { seen.count++; if (!e.condition) delete seen.condition; return; }
    if (edges.size >= limits.edges) { truncated = true; reached.add(`${limits.edges} edges`); return; }
    edges.set(id, { id, count: 1, ...e });
  };
  const lineText = (f: JvmFile, line: number) => redactCode(f.text.split("\n")[line - 1] ?? "");
  const refAt = (f: JvmFile, offset: number) => { const line = f.lineAt(offset); return { file: f.file, line, code: lineText(f, line) }; };
  const nameOf = (m: JvmMethod) => (m.owner ? `${m.owner.name === "Companion" ? m.owner.outer?.name ?? "Companion" : m.owner.name}.${m.name}` : m.receiver ? `${typeName(m.receiver).name}.${m.name}` : m.name);
  const codeNode = (m: JvmMethod, kind: FlowNode["kind"], basis: FlowBasis): FlowNode | undefined => {
    const f = types.fileOf(m), name = nameOf(m), line = f.lineAt(m.at);
    // What Spring is told the class is, else its name ("OrderServiceImpl"), else its folder.
    const marked = m.owner?.annotations.map(a => /^(?:Rest)?(Controller)$|^(Service|Repository)$/.exec(a.name)).find(Boolean);
    const role = marked ? (marked[1] ?? marked[2]).toLowerCase() as "controller" | "service" | "repository" : flowRoleOf(f.file, name.replace(/Impl\./, "."), roleOfFile);
    return addNode({ id: `${f.file}#${line}:${name}`, kind, name, file: f.file, startLine: line, endLine: f.lineAt(Math.max(m.at, m.end - 1)), containerId: input.containerId, ...(role ? { role, folderRole: roleOfFile(f.file) ?? undefined } : {}), basis });
  };
  const candidate = (m: JvmMethod) => { const f = types.fileOf(m); return { name: nameOf(m), file: f.file, line: f.lineAt(m.at) }; };
  const neighbour = (match: (id: string) => boolean, kind: "datastore" | "external" = "datastore") => (input.neighbours ?? []).filter(n => n.kind === kind && match(n.id));

  const entry: FlowNode = { id: "entry", kind: "endpoint", name: `${route.method} ${route.path}`, file: route.file, startLine: route.line, containerId: input.containerId, basis: "FACT" };
  nodes.set(entry.id, entry);
  const file = types.files.get(route.file);
  if (!file) return { nodes: [entry], edges: [], limitations: ["route-file-not-in-program (the file declaring the route is not among the container's files read)"], truncated: false, entryFound: false };

  // ---------- what a type of the project is to the flow ----------

  /** The store a type of the project is the door of (a Spring Data repository, a MyBatis mapper), with its entity. */
  const doors = new Map<JvmType, { orm: string; entity: string } | null>();
  const doorOf = (t: JvmType | undefined): { orm: string; entity: string } | null => {
    if (!t) return null;
    const known = doors.get(t);
    if (known !== undefined) return known;
    let door: { orm: string; entity: string } | null = null;
    for (const s of types.ancestors(t)) {
      if (s.type) continue;
      const { name, args } = typeName(s.written);
      const hit = STORES.find(([re]) => re.test(name));
      if (!hit) continue;
      const from = types.library(s.written, s.file) ?? "";
      if (name === "Repository" && !/springframework\.data/.test(from)) continue;
      if (/^Exposed$/.test(hit[1]) && !/exposed/.test(from)) continue;
      const entity = hit[1] === "MyBatis-Plus" && name === "ServiceImpl" ? args[1] : args[0];
      door = { orm: hit[1] === "Spring Data" && /mongo/i.test(from) ? "Spring Data MongoDB" : hit[1], entity: entity && !/^[A-Z]$/.test(entity) ? typeName(entity).name : t.name };
      break;
    }
    if (!door && t.kind === "interface") {
      const f = types.fileOf(t);
      const mapper = t.annotations.some(a => a.name === "Mapper") && /ibatis/.test(types.library("Mapper", f) ?? "");
      if (mapper || (f.imports.some(i => i.name.startsWith("org.apache.ibatis")) && t.methods.some(m => m.annotations.some(a => /^(Select|Insert|Update|Delete)(Provider)?$/.test(a.name))))) door = { orm: "MyBatis", entity: t.name };
    }
    if (!door && t.annotations.some(a => a.name === "RepositoryDefinition")) door = { orm: "Spring Data", entity: t.name };
    doors.set(t, door);
    return door;
  };
  /** An interface whose methods are HTTP requests, with the client that makes them. */
  const clientOf = (t: JvmType | undefined): { name: string; tech: string } | null => {
    if (!t || t.kind !== "interface") return null;
    const f = types.fileOf(t);
    const feign = t.annotations.find(a => a.name === "FeignClient");
    if (feign) { const at = attributes(f.code, f.text, feign.args); const n = (at.get("name") ?? at.get("value") ?? "").match(/^"([\w.-]+)"$/)?.[1]; return { name: n ?? t.name, tech: "Feign" }; }
    if (t.annotations.some(a => a.name === "HttpExchange") || t.methods.some(m => m.annotations.some(a => /^(Get|Post|Put|Patch|Delete)Exchange$/.test(a.name)))) return { name: t.name, tech: "HttpExchange" };
    if (f.imports.some(i => i.name.startsWith("retrofit2.http"))) return { name: t.name, tech: "Retrofit" };
    return null;
  };

  /** A field's getter or setter, or a language method written out: data, not a step. */
  const trivial = (m: JvmMethod) => {
    if (/^(equals|hashCode|toString|compareTo)$/.test(m.name)) return true;
    if (!m.body) return false;
    const body = types.fileOf(m).code.slice(...m.body).trim();
    if (!body || /\bnull\b/.test(body)) return false;
    return /^(return\s+)?(this\s*\.\s*)?[\w$]+\s*;?$/.test(body) || /^(this\s*\.\s*)?[\w$]+\s*=\s*[\w$]+\s*;?(\s*return\s+(this|[\w$]+)\s*;)?$/.test(body);
  };

  // ---------- walking ----------

  interface Work { scope: Scope; body: Span; node: FlowNode; depth: number; stack: string[] }
  const queue: Work[] = [];
  const expanded = new Set<string>();
  const enter = (m: JvmMethod, node: FlowNode, depth: number, stack: string[], self?: JvmType) => {
    if (m.body) queue.push({ scope: { file: types.fileOf(m), type: m.owner, method: m, ...(self && self !== m.owner ? { self } : {}) }, body: m.body, node, depth, stack });
  };

  const walk = (w: Work) => {
    const { scope, body, node: from, depth } = w;
    const f = scope.file;
    const key = `${from.id}|${scope.self?.name ?? ""}`;
    if (expanded.has(key)) return;
    if (depth >= limits.depth || Date.now() - started > limits.ms) { from.truncated = true; truncated = true; reached.add(depth >= limits.depth ? `depth ${limits.depth}` : `${limits.ms} ms`); return; }
    expanded.add(key);
    const stack = [...w.stack, from.id];

    const how = (at: number) => { const c = contextOf(f, body, at); return { at: refAt(f, at), timing: c.timing, ...(c.condition ? { condition: c.condition } : {}) }; };
    const follow = (m: JvmMethod, at: number, basis: FlowBasis, via?: string, handed = false, self?: JvmType) => {
      if (trivial(m)) return;
      const t = codeNode(m, m.owner ? "method" : "function", basis);
      if (!t) return;
      const run = how(at);
      const timing: FlowTiming = m.annotations.some(a => a.name === "Async") ? "fire-and-forget" : handed && run.timing === "sync" ? "callback" : run.timing;
      addEdge({ source: from.id, target: t.id, kind: m.owner ? "METHOD_CALL" : "FUNCTION_CALL", basis, ...run, timing, ...(via ? { via } : {}) });
      if (!stack.includes(t.id)) enter(m, t, depth + 1, stack, self);
    };
    const undecided = (label: string, m: JvmMethod, found: JvmMethod[], at: number, note: string) => {
      const several = found.length > 1, g = types.fileOf(m), line = g.lineAt(m.at);
      const n = addNode({ id: `${several ? "ambiguous" : "unresolved"}:${g.file}:${line}:${label}`, kind: "unresolved", name: label, basis: several ? "AMBIGUOUS" : "UNKNOWN", file: g.file, startLine: line, note, ...(found.length ? { candidates: found.slice(0, 20).map(candidate) } : {}) });
      if (n) addEdge({ source: from.id, target: n.id, kind: "METHOD_CALL", basis: n.basis, ...how(at), via: label });
    };
    const store = (at: number, kind: FlowEdgeKind, tech: string, match: RegExp, call: string) => {
      const found = neighbour(id => match.test(id));
      const n = addNode({ id: `store:${found[0]?.id ?? tech}`, kind: "datastore", name: found[0]?.name ?? tech, basis: "INFERENCE", note: `${tech} ${call}` });
      if (n) addEdge({ source: from.id, target: n.id, kind, basis: kind === "DATABASE_ACCESS" ? "UNKNOWN" : "INFERENCE", ...how(at), via: `${tech}: ${call}` });
    };
    const model = (at: number, kind: FlowEdgeKind, orm: string, name: string, call: string) => {
      const n = addNode({ id: `model:${orm}:${name}`, kind: "model", name, basis: "INFERENCE", note: `${orm} ${orm === "MyBatis" ? "mapper" : orm === "Exposed" ? "table" : "entity"}` });
      if (!n) return;
      addEdge({ source: from.id, target: n.id, kind, basis: kind === "DATABASE_ACCESS" ? "UNKNOWN" : "INFERENCE", ...how(at), via: `${orm}: ${call}` });
      const stores = neighbour(id => (/mongo/i.test(orm) ? /mongo/ : /JPA|MyBatis|Exposed|Hibernate|R2DBC/.test(orm) ? /sql|maria/ : /./).test(id));
      if (stores.length === 1) {
        const s = addNode({ id: `store:${stores[0].id}`, kind: "datastore", name: stores[0].name, basis: "INFERENCE", note: "the container's data store (C2)" });
        if (s && !edges.has(`${n.id}>${s.id}:DATABASE_ACCESS`)) addEdge({ source: n.id, target: s.id, kind: "DATABASE_ACCESS", basis: "INFERENCE", timing: "sync" });
      } else n.note = `${n.note}; the database it is stored in is not determined (${stores.length} candidate stores)`;
    };
    /** Read or write: by the query written on the method, else by the method's name. */
    const operation = (name: string, m?: JvmMethod): FlowEdgeKind => {
      if (m) {
        const g = types.fileOf(m);
        if (m.annotations.some(a => /^(Modifying|Insert|Update|Delete)(Provider)?$/.test(a.name))) return "DATABASE_WRITE";
        if (m.annotations.some(a => /^Select(Provider)?$/.test(a.name))) return "DATABASE_READ";
        const query = m.annotations.find(a => a.name === "Query");
        if (query) return /^[\s"[({]*(?:\w+\s*=\s*"+\s*)?(update|delete|insert|merge)\b/i.test(g.text.slice(...(query.args ?? [0, 0]))) ? "DATABASE_WRITE" : "DATABASE_READ";
      }
      return READ.test(name) ? "DATABASE_READ" : WRITE.test(name) ? "DATABASE_WRITE" : "DATABASE_ACCESS";
    };
    const args = (open: number) => (f.code[open] === "(" ? partsOf(f.code, [open + 1, f.closing.get(open) ?? open + 1], f.text) : []);
    /** The entity an operation names: Order.class, Order::class, "FROM Order", or the type of what is passed. */
    const entityIn = (open: number): string | undefined => {
      const list = args(open);
      for (const a of list) { const c = /([A-Z][\w$]*)\s*(?:\.\s*class|::\s*class)\b/.exec(f.code.slice(...a))?.[1]; if (c && types.resolve(c, f, scope.type)) return c; }
      const sql = list[0] ? /\b(?:from|into|update)\s+([A-Z][\w]*)/i.exec(f.text.slice(...list[0]))?.[1] : undefined;
      if (sql && types.resolve(sql, f)) return sql;
      const t = list[0] ? types.typeOf(list[0], scope) : undefined;
      return t?.type ? t.type.name : undefined;
    };

    const onLibrary = (r: Receiver, name: string, at: number, open: number) => {
      const door = doorOf(r.type);
      if (door) return model(at, operation(name), door.orm, door.entity, `${name}()`);
      const simple = r.name.split(".").pop()!;
      const library = r.library ?? "";
      const label = `${name}()`;
      if (!r.type && (simple === "Objectify" || /^com\.googlecode\.objectify\b/.test(library))) {
        if (/^(load|save|delete)$/.test(name)) store(at, name === "load" ? "DATABASE_READ" : "DATABASE_WRITE", "Objectify", /datastore/, label);
        return;
      }
      // A project's class of the same name as a library's is not the library's.
      if (!r.type) {
        const client = CLIENTS.find(c => c.type.test(simple));
        if (client) {
          const literal = args(open)[0] ? f.text.slice(...args(open)[0]) : "";
          const verb = /^\s*"+\s*(\w+)/.exec(literal)?.[1].toLowerCase();
          const kind: FlowEdgeKind | undefined = client.write.test(name) ? (verb === "select" ? "DATABASE_READ" : "DATABASE_WRITE") : client.read.test(name) ? (verb && /^(update|delete|insert|merge)$/.test(verb) ? "DATABASE_WRITE" : "DATABASE_READ") : undefined;
          if (!kind) return;
          const entity = client.model ? entityIn(open) : undefined;
          return entity ? model(at, kind, client.tech, entity, label) : store(at, kind, client.tech, client.store, label);
        }
        if (QUEUE.type.test(simple) && QUEUE.call.test(name)) {
          const first = args(open)[simple === "Channel" ? 1 : 0];
          const topic = first ? /^\s*"([^"]*)"\s*$/.exec(f.text.slice(...first))?.[1] ?? f.code.slice(...first).trim().slice(0, 50) : "?";
          const n = addNode({ id: `boundary:queue:${simple}:${topic}`, kind: "boundary", name: `${simple}: ${topic || "?"}`, basis: "UNKNOWN", note: "a message or job is sent; who consumes it is not followed in v0" });
          if (n) addEdge({ source: from.id, target: n.id, kind: "QUEUE_PUBLISH", basis: "INFERENCE", ...how(at), timing: "fire-and-forget", via: `${simple}.${name}` });
          return;
        }
        if (/^(ApplicationEventPublisher|ApplicationContext|Event)$/.test(simple) && /^(publishEvent|fire|fireAsync)$/.test(name)) return emitted(at, open, "event");
        if (DISPATCH.type.test(simple) && DISPATCH.call.test(name)) return emitted(at, open, /Command/.test(simple) ? "command" : /Query/.test(simple) ? "query" : "event");
        if (HTTP.some(h => h.type.test(simple) && h.call.test(name))) {
          const n = addNode({ id: `ext:http:${simple}`, kind: "external", name: `HTTP request (${simple})`, basis: "UNKNOWN", note: "an outgoing HTTP request; its target is matched in the container view (C2), not here" });
          if (n) addEdge({ source: from.id, target: n.id, kind: "EXTERNAL_API", basis: "INFERENCE", ...how(at), via: `${simple}.${name}` });
          return;
        }
        const ext = INTEGRATIONS.find(i => i.kind === "external" && i.java?.some(([p]) => library.split("|").some(l => inJavaPackage(l, p))) && !library.includes("|"));
        if (ext && !/^(get|set|is|with|builder|build|of|add)/.test(name)) {
          const match = neighbour(id => id.includes(ext.key), "external");
          const n = addNode({ id: `ext:${ext.key}`, kind: "external", name: match[0]?.name ?? ext.name, basis: "INFERENCE", note: `${simple} (${library})` });
          if (n) addEdge({ source: from.id, target: n.id, kind: "EXTERNAL_API", basis: "INFERENCE", ...how(at), via: `${simple}.${name}` });
        }
      }
    };
    const emitted = (at: number, open: number, what: "event" | "command" | "query") => {
      const event = args(open)[0] ? types.typeOf(args(open)[0], scope) : undefined;
      const label = event?.name ?? "?";
      const n = addNode({ id: `boundary:event:${label}`, kind: "boundary", name: `${what} "${label}"`, basis: event ? "FACT" : "UNKNOWN", note: `${what === "event" ? "an event is published" : `a ${what} is sent`}; it is joined to the methods that take its type` });
      if (!n) return;
      addEdge({ source: from.id, target: n.id, kind: "EVENT_EMIT", basis: "FACT", ...how(at) });
      if (!event) return;
      const kinds = new Set([label, ...(event.type ? types.ancestors(event.type).map(s => typeName(s.written).name) : [])]);
      for (const g of types.files.values()) for (const t of g.all) for (const m of t.methods) {
        const mark = m.annotations.find(a => (what === "event" ? /^((Transactional)?EventListener|EventHandler|Subscribe)$/ : what === "command" ? /^CommandHandler$/ : /^QueryHandler$/).test(a.name));
        const listens = mark ? typeName(m.params[0]?.type ?? "").name || /([A-Z]\w*)\s*(?:\.|::)\s*class/.exec(g.code.slice(...(mark.args ?? [0, 0])))?.[1] : m.name === "onApplicationEvent" ? typeName(m.params[0]?.type ?? "").name : undefined;
        if (!listens || !kinds.has(listens)) continue;
        const target = codeNode(m, "method", "INFERENCE");
        if (!target) continue;
        addEdge({ source: n.id, target: target.id, kind: "EVENT_HANDLER", basis: "INFERENCE", at: refAt(g, m.at), timing: m.annotations.some(a => a.name === "Async") ? "fire-and-forget" : "callback", via: `listens for ${listens}` });
        if (!stack.includes(target.id)) enter(m, target, depth + 1, stack);
      }
    };

    /** A call that reaches methods of the project. `on`: the type the receiver is written as. */
    const reach = (methods: JvmMethod[], on: JvmType | undefined, receiver: Receiver | undefined, field: string | undefined, name: string, at: number, handed: boolean) => {
      const m = methods[0];
      const label = `${on?.name ?? m.owner?.name ?? ""}${on || m.owner ? "." : ""}${name}`;
      const http = clientOf(on) ?? clientOf(m.owner);
      if (http && !m.body) {
        const n = addNode({ id: `ext:http:${http.tech}:${http.name}`, kind: "external", name: `HTTP request (${http.tech}: ${http.name})`, basis: "UNKNOWN", note: "an outgoing HTTP request; its target is matched in the container view (C2), not here" });
        if (n) addEdge({ source: from.id, target: n.id, kind: "EXTERNAL_API", basis: "INFERENCE", ...how(at), via: label });
        return;
      }
      if (methods.length > 1) {
        if (methods.every(trivial)) return;
        const door = doorOf(on);
        if (door && methods.every(x => !x.body)) return model(at, operation(name, m), door.orm, door.entity, `${name}()`);
        return undecided(label, m, methods, at, `${methods.length} methods of this name take as many arguments; none chosen`);
      }
      // The receiver is an object of this very type: what it overrides is known.
      if (m.body && !receiver?.isStatic && on && scope.self === on) return follow(m, at, "FACT", undefined, handed, on);
      if (m.body) return follow(m, at, "FACT", undefined, handed, on !== m.owner ? on : undefined);
      const owner = m.owner;
      const self = scope.self && on === scope.self ? scope.self : undefined;
      let found = owner ? types.implementations(self ?? on ?? owner, m) : [];
      if (!found.length && owner && on && on !== owner) found = types.implementations(owner, m);
      const door = doorOf(on) ?? doorOf(owner);
      if (!found.length && door) return model(at, operation(name, m), door.orm, door.entity, `${name}()`);
      if (found.length > 1) {
        // Named where it is injected (@Qualifier, @Resource), or marked as the one to use.
        const wanted = field ? qualifierOf(scope, field) : undefined;
        const beans = found.filter(x => x.owner && (wanted ? beanName(x.owner) === wanted.toLowerCase() : x.owner.annotations.some(a => a.name === "Primary")));
        if (beans.length === 1) return follow(beans[0], at, "INFERENCE", `${label} → ${beans[0].owner!.name} (${wanted ? `@Qualifier "${wanted}"` : "@Primary"})`, handed, beans[0].owner);
        return undecided(label, m, found, at, `${found.length} candidates; none chosen`);
      }
      if (found.length === 1) return follow(found[0], at, "INFERENCE", `${label} → its one implementation`, handed, found[0].owner);
      // Written by a generator at build time (MapStruct): no code to read, and only data conversion.
      if (owner?.annotations.some(a => a.name === "Mapper")) return;
      undecided(label, m, [], at, "no implementation found in the container's code");
    };
    const qualifierOf = (s: Scope, field: string): string | undefined => {
      const at = types.fieldOf(s.type, field);
      if (!at) return undefined;
      const g = types.fileOf(at.type);
      const marks = [...at.field.annotations, ...at.type.methods.filter(m => m.constructor === true).flatMap(m => m.params.filter(p => p.name === field).flatMap(p => p.annotations))];
      for (const a of marks) if (/^(Qualifier|Named|Resource)$/.test(a.name)) { const v = attributes(g.code, g.text, a.args); const n = /^"([^"]+)"$/.exec(v.get("value") ?? v.get("name") ?? "")?.[1]; if (n) return n; }
      return undefined;
    };
    const beanName = (t: JvmType): string => {
      const g = types.fileOf(t);
      for (const a of t.annotations) if (/^(Service|Component|Repository|Named|Qualifier|Controller)$/.test(a.name)) { const n = /^"([^"]+)"$/.exec(attributes(g.code, g.text, a.args).get("value") ?? "")?.[1]; if (n) return n.toLowerCase(); }
      return t.name.toLowerCase();
    };

    const text = f.code.slice(...body);
    const calls = f.kotlin ? text.matchAll(/([A-Za-z_$][\w$]*)[ \t]*(?:<[\w$.<>?, *]*>[ \t]*)?[({]/g) : text.matchAll(/([A-Za-z_$][\w$]*)\s*\(/g);
    for (const c of calls) {
      if (nodes.size >= limits.nodes && edges.size >= limits.edges) break;
      if (Date.now() - started > limits.ms) { from.truncated = true; truncated = true; reached.add(`${limits.ms} ms`); break; }
      const name = c[1], at = body[0] + c.index, open = at + c[0].length - 1;
      if (NOT_CALLS.has(name) || /[\w$@]/.test(f.code[at - 1] ?? "")) continue;
      const before = f.code.slice(Math.max(0, at - 40), at);
      if (/\bnew\s+(?:[\w$]+\s*\.\s*)*$/.test(before) || (f.kotlin && /^[A-Z]/.test(name) && !/\.\s*$/.test(before))) {
        const t = types.resolve(name, f, scope.type);
        const made = t?.methods.find(m => m.constructor === true && m.body && /[\w$]\s*\(/.test(types.fileOf(m).code.slice(...m.body).replace(/\b(super|this|requireNonNull|if|for|while)\s*\(/g, "")));
        if (made) constructed++;
        if (!f.kotlin || t || !types.named(name).length) continue;
      }
      // A method declared here (an anonymous class): "void run(".
      if (/(?:[\w$>\]])\s+$/.test(before) && !/\b(return|else|throw|in|do|yield|case|and|or|to|until|is|as|new|await|not)\s+$/.test(before)) continue;
      if (/\bfun\s+(?:[\w.<>]+\.)?$/.test(before)) continue;
      const target = types.callAt(at, name, open, scope);
      if (target.kind === "project") {
        const span = types.receiverSpan(f, at);
        const field = span && span !== "literal" ? /^(?:this\s*\.\s*)?([\w$]+)$/.exec(f.code.slice(...span).trim())?.[1] : undefined;
        reach(target.methods, target.on, target.receiver, field, name, at, false);
      } else if (target.kind === "library") onLibrary(target.receiver, name, at, open);
      else if (target.receiver && /^(this\s*\.\s*)?[\w$]+$/.test(target.receiver) && !LANGUAGE.test(name)) {
        const known = types.named(name).filter(m => !trivial(m) && (m.body || m.owner?.kind === "interface"));
        if (!known.length) continue;
        const line = f.lineAt(at), label = `${target.receiver}.${name}`;
        const n = addNode({ id: `unresolved:${f.file}:${line}:${label}`, kind: "unresolved", name: `${label}()`, basis: "UNKNOWN", file: f.file, startLine: line, note: "the type of the receiver is not written in the code", candidates: known.slice(0, 20).map(candidate) });
        if (n) addEdge({ source: from.id, target: n.id, kind: "UNKNOWN", basis: "UNKNOWN", ...how(at) });
      }
    }
    // orders.map(this::toDto), service::handle: handed to the call around it.
    for (const c of text.matchAll(/(?<![\w$.])((?:this|super|[\w$]+)(?:\s*\.\s*[\w$]+)*)?\s*::\s*([a-z_$][\w$]*)/g)) {
      const name = c[2], at = body[0] + c.index + c[0].length - name.length;
      if (name === "class" || name === "new" || name === "javaClass") continue;
      const span: Span = [body[0] + c.index, body[0] + c.index + (c[1]?.length ?? 0)];
      const on = c[1] ? types.typeOf(span, scope) : undefined;
      if (c[1] && !on) continue;
      if (on?.type) { const found = types.methodsOn(on.type, name, -1); if (found.length) reach([found.find(m => m.params.length === 1) ?? found[0]], on.type, on, undefined, name, at, true); else if (doorOf(on.type)) onLibrary(on, name, at, at); }
      else if (!c[1] && f.kotlin) { const free = types.named(name).filter(m => !m.owner || m.owner === scope.type); if (free.length === 1) follow(free[0], at, "FACT", undefined, true); }
    }
  };

  // ---------- the route ----------

  const inline = route.handler === "(inline handler)";
  let found = false;
  if (inline) {
    // The block written with the route: get("/x") { ... } in Ktor, app.get("/x", ctx -> ...) in Javalin and Spark.
    const verb = route.offset ?? file.code.split("\n").slice(0, route.line - 1).join("\n").length + (route.line > 1 ? 1 : 0);
    let open = /[({]/.exec(file.code.slice(verb))?.index ?? -1;
    if (open >= 0) {
      open += verb;
      let body: Span = [open + 1, file.closing.get(open) ?? open + 1];
      if (file.code[open] === "(") {
        const after = /^\s*\{/.exec(file.code.slice(body[1] + 1));
        if (after) { const block = body[1] + after[0].length; body = [block + 1, file.closing.get(block) ?? block + 1]; }
        else { const list = partsOf(file.code, body, file.text); if (list.length > 1) body = [list[1][0], body[1]]; }
      }
      const type = file.all.filter(t => t.body[0] <= verb && verb < t.body[1]).sort((a, b) => b.body[0] - a.body[0])[0];
      const method = [...file.functions, ...(type?.methods ?? [])].find(m => m.body && m.body[0] <= verb && verb < m.body[1]);
      const line = file.lineAt(verb);
      const handler = addNode({ id: `${file.file}#${line}:(inline handler)`, kind: "handler", name: "(inline handler)", file: file.file, startLine: line, endLine: file.lineAt(body[1]), containerId: input.containerId, basis: "FACT", ...(roleOfFile(file.file) ? { role: roleOfFile(file.file)!, folderRole: roleOfFile(file.file)! } : {}) });
      if (handler) {
        found = true;
        addEdge({ source: entry.id, target: handler.id, kind: "ROUTE_HANDLER", basis: "FACT", at: refAt(file, verb), timing: "sync" });
        queue.push({ scope: { file, ...(type ? { type } : {}), ...(method ? { method } : {}) }, body, node: handler, depth: 0, stack: [] });
      }
    }
  } else {
    const [typeOfHandler, name] = (route.handler ?? ".").split(".");
    const type = file.all.find(t => t.name === typeOfHandler) ?? file.types[0];
    const own = (type?.methods ?? []).filter(m => m.name === name);
    // Several of one name: the one whose annotations hold the route's line.
    const handlers = own.length > 1 ? own.filter(m => file.lineAt(m.header[0]) <= route.line && route.line <= file.lineAt(m.header[1])) : own.length ? own : type && name ? types.methodsOn(type, name, -1).slice(0, 1) : [];
    const handler = handlers.length === 1 ? handlers[0] : undefined;
    const node = handler ? codeNode(handler, "handler", "FACT") : undefined;
    if (handler && node) {
      found = true;
      const g = types.fileOf(handler);
      addEdge({ source: entry.id, target: node.id, kind: "ROUTE_HANDLER", basis: "FACT", at: refAt(g, handler.at), timing: "sync" });
      for (const a of [...handler.annotations, ...(type?.annotations ?? [])]) {
        if (!GUARDS.test(a.name)) continue;
        const holder = handler.annotations.includes(a) ? g : file;
        const label = redactCode(`@${a.name}${a.args ? `(${holder.text.slice(...a.args).trim()})` : ""}`).slice(0, 80);
        const mw = addNode({ id: `middleware:${label}`, kind: "middleware", name: label, basis: "FACT", note: "guard (authorization or validation), run before the handler; not followed" });
        if (mw) addEdge({ source: entry.id, target: mw.id, kind: "MIDDLEWARE", basis: "FACT", at: refAt(holder, a.at), timing: "sync" });
      }
      // Spring runs the controller's @ModelAttribute methods before each of its handlers.
      if (/^[A-Z]/.test(route.handler ?? "")) for (const m of type?.methods ?? []) {
        if (m === handler || !m.body || !m.annotations.some(a => a.name === "ModelAttribute") || m.annotations.some(a => /Mapping$/.test(a.name))) continue;
        const before = codeNode(m, "method", "FACT");
        if (!before) continue;
        addEdge({ source: entry.id, target: before.id, kind: "METHOD_CALL", basis: "FACT", at: refAt(file, m.at), timing: "sync", via: "@ModelAttribute: runs before the handler" });
        enter(m, before, 0, []);
      }
      enter(handler, node, 0, [], type && handler.owner !== type ? type : undefined);
    } else if (handlers.length > 1) {
      const n = addNode({ id: "ambiguous:handler", kind: "handler", name: `${handlers.length} methods on the route's line`, basis: "AMBIGUOUS", file: route.file, startLine: route.line, note: "several route registrations on this line match the route's method and path; none is chosen", candidates: handlers.map(candidate) });
      if (n) addEdge({ source: entry.id, target: n.id, kind: "ROUTE_HANDLER", basis: "AMBIGUOUS", timing: "sync" });
      limitations.push("route-registration-ambiguous (several registrations on the route's line; none chosen)");
      found = true;
    } else limitations.push("route-registration-not-found (no route call or annotated method on the route's line)");
  }

  while (queue.length) walk(queue.shift()!);
  if (found) limitations.push("server-filters-not-shown (filters, interceptors and security rules set up for the whole application run too; only the guards written on the handler or its class are listed)");
  limitations.push("java-types-as-written (read from the source text: the type of a receiver is the one written in the code; overriding by a subclass, proxies and reflection are not followed)");
  if (constructed) limitations.push(`constructors-not-followed (${constructed} objects made with a constructor that runs code)`);
  if (truncated) limitations.push(`truncated (${[...reached].join(", ")} reached: some calls were not followed)`);
  return { nodes: [...nodes.values()], edges: [...edges.values()], limitations, truncated, entryFound: found };
}
