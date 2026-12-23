// The Java and Kotlin part of a repository for the C4 container analysis, read as text (nothing is compiled, built or resolved from
// the network): the modules its build files declare, what each source file starts, imports and connects to, the classes a
// web.xml names, and from Spring configuration only the kind of store, the port, the path prefix,
// the application's name and the addresses of the services beside it.
import path from "node:path";
import { SERVICE_PATHS } from "../../domain/c4/integrations.js";
import type { FileSignals, JavaFacts, JavaFileFact, JavaModuleFact, SourceRef } from "../../domain/c4/types.js";
import { declaredIn, isJvmSource, javaDependencies, javaText, jvmCode, jvmImports, jvmText, packageOf } from "../services/javaDependencies.js";
import { lineReader } from "./javaSyntax.js";

const p = path.posix;
const dirOf = (file: string) => (p.dirname(file) === "." ? "" : p.dirname(file));
const uniq = <T>(xs: T[]) => [...new Set(xs)];

export const isJavaSource = (f: string) => isJvmSource(f) && !/(^|\/)(package|module)-info\.java$/.test(f);
export const isJavaBuild = (f: string) => /(^|\/)(pom\.xml|build\.gradle(\.kts)?|settings\.gradle(\.kts)?|build\.xml)$/.test(f) && !/(^|\/)src\/(main|test)\/resources\//.test(f);
const isWebXml = (f: string) => /(^|\/)WEB-INF\/web\.xml$/.test(f) && !/(^|\/)(src\/test|tests?)\//.test(f);
const isSpringConfig = (f: string) => /(^|\/)src\/main\/resources\/(config\/)?(application|bootstrap)(-[\w.-]+)?\.(properties|ya?ml)$/.test(f);
/** What a configuration server keeps for the others: one file an application, named after it. */
const SERVED = /(^|\/)src\/main\/resources\/(?:shared|configs?|config-repo|configurations?)\/([\w-]+)\.(properties|ya?ml)$/;
const isServedConfig = (f: string) => SERVED.test(f) && !isSpringConfig(f);
/** Files of the Java part other than its sources. */
export const isJavaConfig = (f: string) => isJavaBuild(f) || isWebXml(f) || isSpringConfig(f) || isServedConfig(f);

// ---------- build files ----------

interface XmlNode { path: string; text: string; line: number; attrs: Record<string, string>; /** The element's number, and its parent's. */ id: number; parent: number }

/** The elements of an XML text in document order, with the text directly inside each. No entity or include is resolved. */
export function xmlNodes(text: string): XmlNode[] {
  const lineAt = lineReader(text);
  const out: XmlNode[] = [];
  const stack: XmlNode[] = [];
  let end = 0;
  for (const m of text.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g)) {
    const top = stack[stack.length - 1];
    if (top) top.text += text.slice(end, m.index);
    end = m.index + m[0].length;
    if (!m[2]) continue;
    const name = m[2].replace(/^.*:/, "");
    if (m[1]) {
      // A closing tag ends its element, and whatever was left open inside it.
      const at = stack.map(n => n.path.split("/").pop()).lastIndexOf(name);
      if (at >= 0) stack.length = at;
      continue;
    }
    const attrs = Object.fromEntries([...m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(a => [a[1], a[2] ?? a[3] ?? ""]));
    const node: XmlNode = { path: top ? `${top.path}/${name}` : name, text: "", line: lineAt(m.index), attrs, id: out.length, parent: top ? top.id : -1 };
    out.push(node);
    if (!m[4]) stack.push(node);
  }
  for (const n of out) n.text = n.text.trim();
  return out;
}

const emptyModule = (file: string, build: JavaModuleFact["build"]): JavaModuleFact => ({ path: file, dir: dirOf(file), build, dependencies: [], testDependencies: [], projects: [], plugins: [], mainClasses: [], lines: {} });

export function readPom(file: string, text: string): JavaModuleFact | null {
  const nodes = xmlNodes(text);
  if (nodes[0]?.path !== "project") return null;
  const m = emptyModule(file, "maven");
  const props = new Map(nodes.filter(n => /^project\/properties\/[^/]+$/.test(n.path)).map(n => [n.path.split("/").pop()!, n.text]));
  const value = (t: string) => t.replace(/\$\{([^}]+)\}/g, (all, k: string) => props.get(k) ?? all);
  const first = (at: string) => nodes.find(n => n.path === at)?.text;
  const name = first("project/artifactId");
  if (name) m.name = name;
  const description = first("project/description")?.replace(/\s+/g, " ");
  if (description) m.description = description.slice(0, 240);
  m.packaging = first("project/packaging") || "jar";
  const childrenOf = new Map<number, XmlNode[]>();
  for (const n of nodes) childrenOf.set(n.parent, [...(childrenOf.get(n.parent) ?? []), n]);
  const child = (n: XmlNode, key: string) => childrenOf.get(n.id)?.find(c => c.path === `${n.path}/${key}`)?.text;
  for (const d of nodes.filter(n => n.path === "project/dependencies/dependency")) {
    const key = `${value(child(d, "groupId") ?? "")}:${child(d, "artifactId") ?? ""}`;
    (child(d, "scope") === "test" ? m.testDependencies : m.dependencies).push(key);
    m.lines[key] ??= d.line;
  }
  for (const g of nodes.filter(n => n.path === "project/build/plugins/plugin")) {
    const artifact = child(g, "artifactId");
    if (artifact) m.plugins.push(artifact);
  }
  // The main class a plugin (jar, shade, assembly, exec, Spring Boot...) or the start-class property names.
  for (const n of nodes) {
    if (!(/^project\/(build|profiles)\/.*\/(mainClass|Main-Class)$/.test(n.path) || n.path === "project/properties/start-class")) continue;
    const main = value(n.text);
    if (/^[\w$.]+$/.test(main)) m.mainClasses.push({ name: main, line: n.line });
  }
  return m;
}

const GRADLE_TEST = /^(test|androidTest|integrationTest|databaseTest|jmh|.*Test(Implementation|Compile|CompileOnly|Runtime|RuntimeOnly)$)/;
const GRADLE_NOT_RUN = /^(classpath|annotationProcessor|kapt|ksp|checkstyle|pmd|spotbugs|findbugs|errorprone|staticAnalysis|antlr\w*|force|exclude)$/;

/** Gradle scripts are programs: only what is written literally is read (dependencies, plugins, the main class). */
export function readGradle(file: string, text: string): JavaModuleFact {
  const m = emptyModule(file, "gradle");
  const code = javaText(text); // Groovy and Kotlin share Java's comments
  const lineAt = lineReader(code);
  for (const x of code.matchAll(/\bid\s*\(?\s*["']([\w.-]+)["']|\bapply\s*\(?\s*plugin\s*[:=]\s*["']([\w.-]+)["']/g)) m.plugins.push(x[1] ?? x[2]);
  for (const x of code.matchAll(/\balias\s*\(\s*(libs\.[\w.]+)\s*\)/g)) m.plugins.push(x[1]);
  for (const block of code.matchAll(/\bplugins\s*\{([^}]*)\}/g)) for (const x of block[1].matchAll(/^\s*`?(application|war|java-library|java)`?\s*$/gm)) m.plugins.push(x[1]);
  if (m.plugins.includes("war")) m.packaging = "war";
  // A dependency belongs to the configuration written before it, on its line or above ("compile 'a:b:1',\n 'c:d:2'").
  let configuration = "";
  for (const x of code.matchAll(/(?:^|[\s{(;])([a-z]\w*)\s*(?=\(?\s*(?:platform\s*\(\s*)?(?:["']|project\s*\(|libs\.))|["']([\w.-]+):([\w.-]+)(?::[^"'\n]*)?["']|\bproject\s*\(\s*(?:path\s*[:=]\s*)?["'](:[\w:.-]+)["']|\blibs\.([\w.]+)/gm)) {
    if (x[1]) { if (!["platform", "project", "path"].includes(x[1])) configuration = x[1]; continue; }
    if (GRADLE_NOT_RUN.test(configuration)) continue;
    const test = GRADLE_TEST.test(configuration);
    if (x[4]) { if (!test) m.projects.push(x[4]); continue; }
    const key = x[5] ? `libs:${x[5].replace(/\./g, "-")}` : `${x[2]}:${x[3]}`;
    (test ? m.testDependencies : m.dependencies).push(key);
    m.lines[key] ??= lineAt(x.index);
  }
  for (const x of code.matchAll(/\b(?:mainClassName|mainClass|main-class|["']Main-Class["'])\s*(?:\.set\s*\(|[:=]|to\b)\s*["']([\w$.]+)["']/g)) m.mainClasses.push({ name: x[1], line: lineAt(x.index) });
  return m;
}

/** settings.gradle: the root's name and the folders of the projects it includes. */
function readSettings(file: string, text: string): { dir: string; name?: string; includes: { dir: string; name: string; line: number }[] } {
  const code = javaText(text);
  const lineAt = lineReader(code);
  const root = dirOf(file);
  const moved = new Map([...code.matchAll(/project\s*\(\s*["'](:[\w:.-]+)["']\s*\)\.projectDir\s*=\s*(?:new\s+File\s*\(\s*(?:\w+\s*,\s*)?|file\s*\(\s*)["']([^"'$]+)["']/g)].map(x => [x[1], x[2]]));
  const includes: { dir: string; name: string; line: number }[] = [];
  for (const x of code.matchAll(/^\s*include\b\s*\(?((?:\s*["'][^"'\n]+["']\s*,)*\s*["'][^"'\n]+["'])/gm)) {
    for (const q of x[1].matchAll(/["']([^"']+)["']/g)) {
      const id = q[1].startsWith(":") ? q[1] : `:${q[1]}`;
      const local = moved.get(id) ?? id.slice(1).replace(/:/g, "/");
      includes.push({ dir: p.normalize(p.join(root, local)).replace(/^\.$/, ""), name: id.split(":").pop()!, line: lineAt(x.index) });
    }
  }
  const name = /rootProject\.name\s*=\s*["']([^"']+)["']/.exec(code)?.[1];
  return { dir: root, ...(name ? { name } : {}), includes };
}

export function readAnt(file: string, text: string): JavaModuleFact | null {
  const nodes = xmlNodes(text);
  if (nodes[0]?.path !== "project") return null;
  const m = emptyModule(file, "ant");
  if (nodes[0].attrs.name) m.name = nodes[0].attrs.name;
  if (nodes.some(n => /\/war$/.test(n.path))) m.packaging = "war";
  const props = new Map(nodes.filter(n => /\/property$/.test(n.path) && n.attrs.name && n.attrs.value !== undefined).map(n => [n.attrs.name, n.attrs.value]));
  for (const n of nodes) {
    if (!/\/attribute$/.test(n.path) || n.attrs.name !== "Main-Class") continue;
    const main = (n.attrs.value ?? "").replace(/\$\{([^}]+)\}/g, (all, k: string) => props.get(k) ?? all);
    if (/^[\w$.]+$/.test(main)) m.mainClasses.push({ name: main, line: n.line });
  }
  return m;
}

const BUILD_ORDER = { maven: 0, gradle: 1, ant: 2 } as const;

function readModules(texts: Map<string, string>, notes: string[]): JavaModuleFact[] {
  const found: JavaModuleFact[] = [];
  const settings: ReturnType<typeof readSettings>[] = [];
  for (const [file, text] of texts) {
    const base = p.basename(file);
    if (base === "pom.xml" || base === "build.xml") {
      const m = base === "pom.xml" ? readPom(file, text) : readAnt(file, text);
      if (m) found.push(m); else if (base === "pom.xml") notes.push(`manifest-unreadable: ${file}`);
    } else if (/^build\.gradle/.test(base)) found.push(readGradle(file, text));
    else if (/^settings\.gradle/.test(base)) settings.push(readSettings(file, text));
  }
  // One module a folder: Maven before Gradle before Ant when a project keeps several builds.
  const byDir = new Map<string, JavaModuleFact>();
  for (const m of found.sort((a, b) => BUILD_ORDER[a.build] - BUILD_ORDER[b.build] || (a.path < b.path ? -1 : 1))) if (!byDir.has(m.dir)) byDir.set(m.dir, m);
  for (const s of settings.sort((a, b) => a.dir.length - b.dir.length)) {
    const settingsFile = [...texts.keys()].find(f => dirOf(f) === s.dir && /^settings\.gradle/.test(p.basename(f)))!;
    const root = byDir.get(s.dir);
    if (root && s.name) root.name ??= s.name;
    for (const i of s.includes) {
      const known = byDir.get(i.dir);
      if (known) known.name ??= i.name;
      else byDir.set(i.dir, { ...emptyModule(settingsFile, "gradle"), dir: i.dir, name: i.name });
    }
    // project(':core') as the folder it stands for.
    for (const m of byDir.values()) if (m.build === "gradle") m.projects = m.projects.map(x => (x.startsWith(":") ? s.includes.find(i => i.dir === p.normalize(p.join(s.dir, x.slice(1).replace(/:/g, "/"))) || `:${i.name}` === x)?.dir ?? x : x));
  }
  for (const m of byDir.values()) { m.dependencies = uniq(m.dependencies); m.testDependencies = uniq(m.testDependencies); m.projects = uniq(m.projects); m.plugins = uniq(m.plugins); }
  return [...byDir.values()].sort((a, b) => (a.dir < b.dir ? -1 : 1));
}

// ---------- web.xml and Spring configuration ----------

function readWebXml(file: string, text: string): JavaFacts["webXml"][number] {
  const nodes = xmlNodes(text);
  const classes = nodes.filter(n => /\/(servlet|filter|listener)-class$/.test(n.path) && n.text).map(n => ({ name: n.text, line: n.line }));
  const at = (parent: number, key: string) => nodes.filter(n => n.parent === parent && n.path.endsWith(`/${key}`));
  const classOf = new Map(nodes.filter(n => /\/servlet$/.test(n.path)).map(n => [at(n.id, "servlet-name")[0]?.text, at(n.id, "servlet-class")[0]?.text]));
  const servlets = nodes.filter(n => /\/servlet-mapping$/.test(n.path)).flatMap(n => {
    const name = classOf.get(at(n.id, "servlet-name")[0]?.text);
    return name ? at(n.id, "url-pattern").map(u => ({ name, pattern: u.text, line: u.line })) : [];
  });
  return { file, classes, servlets };
}

/** "a.b.c" -> value of a properties file or a YAML text (nested keys, "a.b:" keys; lists and anchors are not followed). */
function configEntries(file: string, text: string): { key: string; value: string; line: number }[] {
  const out: { key: string; value: string; line: number }[] = [];
  const lines = text.split(/\r?\n/);
  if (file.endsWith(".properties")) {
    lines.forEach((l, i) => { const m = l.match(/^\s*([^#!\s=:][^\s=:]*)\s*[=:]\s*(.*)$/); if (m) out.push({ key: m[1], value: m[2].trim(), line: i + 1 }); });
    return out;
  }
  const stack: { indent: number; key: string }[] = [];
  lines.forEach((l, i) => {
    const m = l.match(/^(\s*)([\w.-]+)\s*:(?:\s+(.*))?$/);
    if (!m) return;
    const indent = m[1].length;
    while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
    const value = (m[3] ?? "").replace(/\s+#.*$/, "").trim().replace(/^(["'])(.*)\1$/, "$2");
    if (value) out.push({ key: [...stack.map(s => s.key), m[2]].join("."), value, line: i + 1 });
    else stack.push({ indent, key: m[2] });
  });
  return out;
}

/** The kind of store a connection URL names ("jdbc:mysql://..." -> "mysql"), or null. Nothing else of the URL is kept. */
const dialectOf = (value: string): string | null => {
  const m = value.match(/(?:^|[:{])jdbc:(?:p6spy:|log4jdbc:|tc:)?([a-z][a-z0-9]*)/i) ?? value.match(/(?:^|:)(mongodb)(?:\+srv)?:\/\//i);
  return m ? m[1].toLowerCase() : null;
};

/** Where a gateway sends requests: the routes of Spring Cloud Gateway (uri: lb://orders, - Path=/api/orders/**) and Zuul. */
function gatewayTargets(file: string, text: string, entries: ReturnType<typeof configEntries>): NonNullable<JavaFacts["config"][number]["gateway"]> {
  const out: NonNullable<JavaFacts["config"][number]["gateway"]> = [];
  const target = (value: string, line: number, paths: string[]) => {
    const m = value.match(/^["']?(?:lb(?::https?)?|https?):\/\/([\w.-]+)(?::(\d+))?/i);
    if (m) out.push({ host: m[1].toLowerCase(), ...(m[2] ? { port: Number(m[2]) } : {}), paths, line });
  };
  if (file.endsWith(".properties")) {
    for (const e of entries) {
      const at = e.key.match(/^(spring\.cloud\.gateway\.(?:[\w.]+\.)?routes\[\d+\])\.uri$/)?.[1];
      if (at) target(e.value, e.line, entries.filter(x => x.key.startsWith(`${at}.predicates`)).flatMap(x => [...x.value.matchAll(/Path=([^\s"']+)/g)].flatMap(m => m[1].split(","))));
    }
  } else if (/^\s*gateway\s*:|spring\.cloud\.gateway/m.test(text) && /^\s*(?:[\w.]+\.)?routes\s*:/m.test(text)) {
    let open: { uri?: string; line: number; paths: string[] } = { line: 0, paths: [] };
    const close = () => { if (open.uri) target(open.uri, open.line, open.paths); open = { line: 0, paths: [] }; };
    text.split(/\r?\n/).forEach((l, i) => {
      if (/^\s*#/.test(l)) return;
      if (/^\s*-\s+(id|uri|predicates|filters)\s*:/.test(l) || l.startsWith("---")) close();
      const uri = l.match(/^\s*(?:-\s+)?uri\s*:\s*(\S+)/)?.[1];
      if (uri) { open.uri = uri; open.line = i + 1; }
      const path = l.match(/\bPath=([^\s"'#]+)/)?.[1];
      if (path) open.paths.push(...path.split(","));
    });
    close();
  }
  const zuul = new Map<string, { to?: string; line: number; path?: string }>();
  for (const e of entries) {
    const m = e.key.match(/^zuul\.routes\.([\w-]+)\.(serviceId|service-id|url|path)$/);
    if (!m) continue;
    const r = zuul.get(m[1]) ?? { line: e.line };
    if (m[2] === "path") r.path = e.value; else { r.to = m[2] === "url" ? e.value : `lb://${e.value}`; r.line = e.line; }
    zuul.set(m[1], r);
  }
  for (const r of zuul.values()) if (r.to) target(r.to, r.line, r.path ? [r.path] : []);
  return out;
}

function readSpringConfig(file: string, text: string): JavaFacts["config"][number] {
  const out: JavaFacts["config"][number] = { file, stores: [] };
  const served = isServedConfig(file) ? SERVED.exec(file)![2] : undefined;
  if (served) out.application = served;
  const main = !!served || /(application|bootstrap)\.[a-z]+$/.test(file); // a profile's port and prefix hold only when it is active
  const entries = configEntries(file, text);
  const gateway = gatewayTargets(file, text, entries);
  if (gateway.length) out.gateway = gateway;
  for (const e of entries) {
    const dialect = /(url|uri)$/i.test(e.key) ? dialectOf(e.value) : null;
    if (dialect) out.stores.push({ dialect, line: e.line });
    if (!main) continue;
    if (e.key === "server.port") {
      const port = e.value.match(/^(\d+)$/) ?? e.value.match(/^\$\{[^:}]+:(\d+)\}$/);
      if (port) out.port = { value: Number(port[1]), fromDefault: e.value.startsWith("$"), line: e.line };
    }
    if (/^(server\.(servlet\.)?context-?path|spring\.webflux\.base-path)$/i.test(e.key) && /^\/[\w./-]*$/.test(e.value)) out.contextPath = e.value;
    if (e.key === "spring.application.name" && /^[\w.-]+$/.test(e.value)) out.name = e.value;
    // The address of a service beside this one: a host without a dot. Any other address is not kept.
    if (/^https?:\/\/(localhost|127\.0\.0\.1|[a-z][a-z0-9_-]*)(:\d+)?(\/[\w./-]*)?$/i.test(e.value)) (out.urls ??= []).push({ key: e.key, url: e.value });
  }
  return out;
}

// ---------- source files ----------

/** Calls that open a client: when the file imports from `from` and its code matches. */
const JAVA_CALLS: { from: string; code: RegExp; name: string }[] = [
  { from: "com.mongodb", code: /\bMongoClients\s*\.\s*create\s*\(|\bnew\s+MongoClient\s*\(/, name: "mongodb.client" },
  { from: "redis.clients.jedis", code: /\bnew\s+Jedis\w*\s*\(/, name: "redis.client" },
  { from: "io.lettuce", code: /\bRedisClient\s*\.\s*create\s*\(/, name: "redis.client" },
  { from: "org.redisson", code: /\bRedisson\s*\.\s*create\s*\(/, name: "redis.client" },
  { from: "javax.mail", code: /\bTransport\s*\.\s*send\s*\(/, name: "java.mail" },
  { from: "jakarta.mail", code: /\bTransport\s*\.\s*send\s*\(/, name: "java.mail" },
  { from: "org.eclipse.jgit", code: /\bGit\s*\.\s*cloneRepository\s*\(/, name: "git.clone" },
];
const SERVER_STARTS: { from: RegExp; code: RegExp; tech: string }[] = [
  { from: /^org\.eclipse\.jetty\./, code: /\bnew\s+Server\s*\(/, tech: "Jetty" },
  { from: /^org\.apache\.catalina\./, code: /\bnew\s+Tomcat\s*\(/, tech: "Tomcat" },
  { from: /^io\.undertow\./, code: /\bUndertow\s*\.\s*builder\s*\(/, tech: "Undertow" },
  { from: /^io\.javalin\./, code: /\bJavalin\s*\.\s*(create|start)\s*\(/, tech: "Javalin" },
  { from: /^com\.sun\.net\.httpserver\./, code: /\bHttps?Server\s*\.\s*create\s*\(/, tech: "JDK HttpServer" },
  { from: /^io\.vertx\./, code: /\.\s*createHttpServer\s*\(/, tech: "Vert.x" },
  { from: /^io\.dropwizard\./, code: /\bextends\s+Application\s*</, tech: "Dropwizard" },
  { from: /^io\.micronaut\.runtime\./, code: /\bMicronaut\s*\.\s*(run|build)\s*\(/, tech: "Micronaut" },
  { from: /^io\.ktor\.server\./, code: /\bembeddedServer\s*\(|\bEngineMain\b|\bfun\s+(?:[\w.]+\.)?Application\s*\.\s*\w+\s*\(/, tech: "Ktor" },
  { from: /^spark\./, code: /\b(?:Spark\s*\.\s*)?(get|post|port)\s*\(/, tech: "Spark Java" },
  { from: /^org\.glassfish\.(jersey|grizzly)\./, code: /\b(Grizzly|Jetty|JdkHttp)\w*Factory\s*\.\s*create\w*\s*\(/, tech: "Jersey" },
  { from: /^io\.grpc\./, code: /\b\w*ServerBuilder\s*\.\s*forPort\s*\(/, tech: "gRPC" },
];
const CONSUMERS: { code: RegExp; tech: string }[] = [
  { code: /@KafkaListener\b|\bnew\s+KafkaConsumer\b/, tech: "Kafka" }, { code: /@Rabbit(Listener|Handler)\b|\.\s*basicConsume\s*\(/, tech: "RabbitMQ" },
  { code: /@JmsListener\b/, tech: "JMS" }, { code: /@SqsListener\b/, tech: "Amazon SQS" },
];
const WINDOWS: { from: RegExp; code: RegExp; tech: string }[] = [
  { from: /^javafx\./, code: /\bextends\s+(\w+\.)*Application\b|\bnew\s+Stage\s*\(/, tech: "JavaFX" },
  { from: /^(javax\.swing|java\.awt)\b/, code: /\bextends\s+JFrame\b|\bnew\s+JFrame\s*\(/, tech: "Swing" },
  { from: /^androidx\.compose\.ui\.window\b/, code: /\bWindow\s*\(/, tech: "Compose" },
  { from: /^org\.eclipse\.swt\./, code: /\bnew\s+Shell\s*\(/, tech: "SWT" },
];
const MAIN = /\bstatic\s+(?:final\s+)?(?:synchronized\s+)?void\s+main\s*\(\s*(?:final\s+)?(?:java\s*\.\s*lang\s*\.\s*)?String\s*(?:\[\s*\]|\.\.\.|\s\w+\s*\[)/;

const KOTLIN_MAIN = /(?:^|\n)(?:suspend\s+)?fun\s+main\s*\(|@JvmStatic\s+(?:\w+\s+)*fun\s+main\s*\(/;
/** The same sign in Kotlin: an object is made without "new", a class extends another after ":" with a call. */
const inKotlin = (re: RegExp) => new RegExp(re.source.replace(/\\bnew\\s\+/g, "\\b").replace(/\\bextends\\s\+((?:\([^)]*\)\*)?)([\w\\*]+?)(\\b|\\s\*<)/g, ":\\s*$1$2\\s*[(<]"));

function readJavaFile(file: string, content: string, targets: readonly string[], namesOf: Map<string, string[]>, packages: Set<string>): { fact: JavaFileFact; signals: FileSignals } {
  const kotlin = file.endsWith(".kt");
  const code = jvmCode(file, content), text = jvmText(file, content);
  const lineAt = lineReader(content);
  const raw = content.split("\n");
  const at = (offset: number): SourceRef & { line: number } => { const line = lineAt(offset); return { file, line, code: (raw[line - 1] ?? "").trim().slice(0, 200) }; };
  const find = (java: RegExp) => { const re = kotlin ? inKotlin(java) : java; const m = re.exec(code); return m ? at(m.index + (m[0].length - m[0].trimStart().length)) : undefined; };

  const pkg = packageOf(file, code);
  const folder = dirOf(file), tail = pkg.replace(/\./g, "/");
  // Kotlin may leave the first packages out of the folders.
  const set = kotlin ? /^(?:.*\/)?src\/[^/]+\/(?:kotlin|java)(?=\/|$)/.exec(folder)?.[0] : undefined;
  const sourceRoot = set !== undefined ? set : !tail ? folder : folder === tail ? "" : folder.endsWith(`/${tail}`) ? folder.slice(0, -tail.length - 1) : folder;
  const fact: JavaFileFact = { file, lines: raw.length, pkg, type: namesOf.get(file)![0], sourceRoot, ...(namesOf.get(file)!.length > 1 ? { types: namesOf.get(file)!.slice(1) } : {}) };

  // Imports of repository files (one line each: the import, or where the code first names the type) and of libraries.
  const imports: FileSignals["imports"] = [];
  const left = new Set(targets);
  let bodyFrom = 0;
  for (const m of jvmImports(file, code)) {
    const line = lineAt(m.at);
    bodyFrom = m.end;
    const hits = targets.filter(t => namesOf.get(t)!.some(name => m.name === name || m.name.startsWith(`${name}.`)));
    for (const t of hits) if (left.delete(t)) imports.push({ spec: m.name, line, typeOnly: false, dynamic: false, resolved: t });
    if (!hits.length && !(m.wildcard && packages.has(m.name))) imports.push({ spec: m.name + (m.wildcard ? ".*" : ""), line, typeOnly: false, dynamic: false });
  }
  if (left.size) {
    const seen = new Map<string, number>();
    for (const m of code.slice(bodyFrom).matchAll(/[A-Za-z_$][\w$]*/g)) if (!seen.has(m[0])) seen.set(m[0], bodyFrom + m.index);
    for (const t of left) {
      const names = namesOf.get(t)!, name = names.find(n => seen.has(n.split(".").pop()!)) ?? names[0];
      imports.push({ spec: name, line: lineAt(seen.get(name.split(".").pop()!) ?? bodyFrom), typeOnly: false, dynamic: false, resolved: t });
    }
  }
  const from = (test: (spec: string) => boolean) => imports.some(i => !i.resolved && test(i.spec));

  fact.main = kotlin ? (() => { const m = KOTLIN_MAIN.exec(code); return m ? at(m.index + (m[0].length - m[0].trimStart().length)) : undefined; })() : find(MAIN);
  fact.springBoot = find(/@SpringBootApplication\b|@EnableAutoConfiguration\b/) ?? (from(s => s.startsWith("org.springframework.boot.")) ? find(/\bSpringApplication\s*\.\s*run\s*\(|\brunApplication\s*</) : undefined);
  if (from(s => /^(javax|jakarta)\.servlet\./.test(s))) fact.servlet = find(/@Web(Servlet|Filter|Listener)\b/);
  if (from(s => /^(javax|jakarta)\.ws\.rs\./.test(s))) fact.jaxrs = find(/@(ApplicationPath|Path)\b/);
  if (from(s => s.startsWith("org.springframework."))) { const c = find(/@(Rest)?Controller\b/); if (c) fact.controller = { ...c, ...(/@(RestController|ResponseBody)\b|\bResponseEntity\b/.test(code) ? { rest: true } : {}) }; }
  for (const s of SERVER_STARTS) { if (fact.serverStart || !from(x => s.from.test(x))) continue; const hit = find(s.code); if (hit) fact.serverStart = { ...hit, tech: s.tech }; }
  for (const c of CONSUMERS) { if (fact.consumer) break; const hit = find(c.code); if (hit) fact.consumer = { ...hit, tech: c.tech }; }
  for (const w of WINDOWS) { if (fact.window || !from(x => w.from.test(x))) continue; const hit = find(w.code); if (hit) fact.window = { ...hit, tech: w.tech }; }
  if (from(s => /^javafx\.application\.(Application|\*)$/.test(s))) { const hit = find(/\bextends\s+(?:\w+\.)*Application\b/); if (hit) fact.uiEntry = { ...hit, tech: "JavaFX" }; }
  else if (from(s => /^(android|androidx)\./.test(s))) { const hit = find(/\bextends\s+\w*Activity\b/); if (hit) fact.uiEntry = { ...hit, tech: "Android" }; }
  for (const k of ["main", "springBoot", "servlet", "jaxrs"] as const) if (!fact[k]) delete fact[k];

  const signals: FileSignals = { file, imports, calls: [], urls: [] };
  for (const m of text.matchAll(/"""([\s\S]*?)"""|'(?:\\.|[^'\\\n])*'|"((?:\\.|[^"\\\n])*)"/g)) {
    const value = m[1] ?? m[2];
    if (!value) continue;
    const dialect = value.startsWith("jdbc:") ? dialectOf(value) : null;
    if (dialect) signals.calls.push({ name: "jdbc.url", line: lineAt(m.index), code: `"jdbc:${dialect}:..."`, dialect });
    else if (/^https?:\/\//i.test(value) || SERVICE_PATHS.some(([re]) => re.test(value))) { const r = at(m.index); signals.urls.push({ url: value, line: r.line, code: r.code }); }
  }
  for (const c of JAVA_CALLS) { if (!from(s => s === c.from || s.startsWith(`${c.from}.`))) continue; const hit = find(c.code); if (hit) signals.calls.push({ name: c.name, line: hit.line, code: hit.code }); }
  return { fact, signals };
}

/** The Java and Kotlin facts of the texts read, with the signals of every source file; null when there is none. */
export function readJava(texts: Map<string, string>, notes: string[]): { java: JavaFacts; signals: Map<string, FileSignals> } | null {
  const sources = new Map([...texts].filter(([f]) => isJavaSource(f)).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  if (!sources.size) return null;
  const targets = javaDependencies(sources);
  // The full names a file declares, first the one it is known by: the type it is named after, else its first type.
  const namesOf = new Map<string, string[]>();
  const packages = new Set<string>();
  for (const [f, content] of sources) {
    const code = jvmCode(f, content), pkg = packageOf(f, code), base = p.basename(f).replace(/\.(java|kt)$/, "");
    packages.add(pkg);
    const { types, functions } = declaredIn(f, code);
    const first = types.includes(base) ? base : functions.includes("main") ? `${base}Kt` : types.find(t => t !== `${base}Kt`) ?? `${base}Kt`;
    namesOf.set(f, uniq([first, ...types, ...functions]).map(n => (pkg ? `${pkg}.${n}` : n)));
  }
  const files = new Map<string, JavaFileFact>();
  const signals = new Map<string, FileSignals>();
  for (const [f, content] of sources) {
    const read = readJavaFile(f, content, targets.get(f) ?? [], namesOf, packages);
    files.set(f, read.fact);
    signals.set(f, read.signals);
  }
  const of = (is: (f: string) => boolean) => [...texts].filter(([f]) => is(f)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return {
    java: {
      modules: readModules(new Map(of(isJavaBuild)), notes), files,
      webXml: of(isWebXml).map(([f, t]) => readWebXml(f, t)),
      config: of(f => isSpringConfig(f) || isServedConfig(f)).map(([f, t]) => readSpringConfig(f, t)),
    },
    signals,
  };
}
