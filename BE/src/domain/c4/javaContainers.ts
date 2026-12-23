// C2 containers of the Java and Kotlin part of a repository. A module of the build (Maven, Gradle, Ant) produces one artifact, so it
// is one container when that artifact starts something: a server (Spring Boot, a servlet application, JAX-RS, an embedded
// HTTP server), a queue consumer, or a program a person starts (desktop, command line, Android). A module nothing starts is
// a library: its files belong to the one container that depends on it, or to none when several do. Pure: the facts come
// from infrastructure/c4/javaFacts.ts.
import { DIALECTS, JDBC_DRIVERS, JDBC_NAMES } from "./integrations.js";
import type { C4Confidence, ContainerDetection, DetectedContainer, FileOwner, JavaFacts, JavaFileFact, JavaModuleFact, PackageRole, RepositoryFacts, SourceRef } from "./types.js";

const uniq = <T>(xs: T[]) => [...new Set(xs)];
const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "root";
const within = (dir: string, file: string) => dir === "" || file === dir || file.startsWith(`${dir}/`);
const local = (dir: string, file: string) => (dir && within(dir, file) ? file.slice(dir.length + 1) : file);

/** Folders that name tests, or code run by hand. They are looked for in the path above the packages only: a package may be
 * called "test" or "tools" (org.apache.tools.ant). */
const TEST_FOLDER = /(^|\/)(tests?|testing|it|testFixtures|androidTest|[a-z]+Tests?|\w+[-_]tests?|tests?[-_][\w-]+)(\/|$)/;
const TOOLING_FOLDER = /(^|\/)(scripts?|tools?|seeds?|migrations?|benchmarks?|jmh|docs?|documentation|examples?|samples?|demos?|proposals?)(\/|$)/;
/** Names a class that starts an application usually has. */
const START_NAME = /^(Main|App|Application|Launcher|Start|Startup|Bootstrap|Server|Client|Cli|CLI|Run|Runner|Program)$|^(?!Test|Demo|Example|Sample).*(Main|App|Application|Launcher)$/;
/** A main class the build does not name starts the module only if it uses at least this share of its files: libraries often
 * carry small utilities with a main method. */
const MIN_REACH = 0.25;

type Use = "main" | "test" | "tooling";

/** Whether a Java file is part of what its module ships. */
function useOf(fact: JavaFileFact, module: JavaModuleFact, standard: Set<string>): Use {
  const root = local(module.dir, fact.sourceRoot === module.dir ? "" : fact.sourceRoot);
  const set = /(?:^|\/)src\/([^/]+)(?:\/|$)/.exec(root)?.[1];
  if (set === "main") return "main";
  if (TEST_FOLDER.test(root)) return "test";
  // With src/main present, any other source set (src/jmh, src/client) is not in the artifact.
  if (set && standard.has(module.dir)) return "tooling";
  return TOOLING_FOLDER.test(root) ? "tooling" : "main";
}

const FRAMEWORKS: [RegExp, string][] = [
  [/spring-boot/, "Spring Boot"], [/io\.quarkus/, "Quarkus"], [/io\.micronaut/, "Micronaut"], [/^org\.springframework:|libs:spring/, "Spring"], [/^io\.dropwizard:/, "Dropwizard"],
];
const WEB_DEPENDENCY = /spring-boot-starter-(web|webflux|webmvc|jersey|data-rest|websocket|graphql|web-services)\b|spring-cloud-config-server|eureka-server|spring-boot-admin-(starter-)?server|spring-cloud-(starter-)?gateway|spring-cloud-starter-(netflix-)?(zuul|hystrix-dashboard|turbine[\w-]*)/;

interface Reading {
  module: JavaModuleFact;
  main: string[];
  role: PackageRole;
  reason: string;
  kind?: DetectedContainer["kind"];
  key?: string;
  technology: string[];
  entries: string[];
  evidence: SourceRef[];
  confidence: C4Confidence;
  /** The framework finds classes by itself (component scan, web.xml): everything packaged may run. */
  scans: boolean;
}

/** The configuration of the application in a folder: its own files, and those a configuration server keeps for its name. */
export function configsOf(java: JavaFacts, owns: (file: string) => boolean): JavaFacts["config"] {
  const own = java.config.filter(c => !c.application && owns(c.file));
  const names = own.map(c => c.name);
  return [...own, ...java.config.filter(c => c.application && names.includes(c.application))];
}

export const JAVA_NAMES: Record<string, string> = { api: "Backend API", worker: "Worker", "server-app": "Server Application", "desktop-app": "Desktop Application", "cli-app": "Command-line Application", "mobile-app": "Mobile Application" };

export function detectJavaContainers(facts: RepositoryFacts, java: JavaFacts): ContainerDetection {
  const files = [...java.files.keys()].sort();
  // Files outside every module (a plain source folder without a build file) make a module of their own.
  const modules = [...java.modules];
  const moduleOf = (file: string) => { let best: JavaModuleFact | null = null; for (const m of modules) if (within(m.dir, file) && (!best || m.dir.length > best.dir.length)) best = m; return best; };
  if (files.some(f => !moduleOf(f))) modules.push({ path: "", dir: "", build: "ant", dependencies: [], testDependencies: [], projects: [], plugins: [], mainClasses: [], lines: {} });
  const byDir = new Map(modules.map(m => [m.dir, m]));
  const home = new Map(files.map(f => [f, moduleOf(f)!]));
  const standard = new Set(files.filter(f => /(^|\/)src\/main\//.test(local(home.get(f)!.dir, f))).map(f => home.get(f)!.dir));
  const use = new Map<string, Use>(files.map(f => [f, useOf(java.files.get(f)!, home.get(f)!, standard)]));
  const mainOf = new Map<string, string[]>(modules.map(m => [m.dir, []]));
  for (const f of files) if (use.get(f) === "main") mainOf.get(home.get(f)!.dir)!.push(f);

  const byType = new Map<string, string[]>();
  for (const f of files) if (use.get(f) !== "test") for (const t of [java.files.get(f)!.type, ...(java.files.get(f)!.types ?? [])]) byType.set(t, [...(byType.get(t) ?? []), f]);
  const fileOfType = (name: string, module: JavaModuleFact) => { const all = byType.get(name) ?? []; return all.find(f => home.get(f) === module) ?? (all.length === 1 ? all[0] : undefined); };
  const importsOf = (f: string) => (facts.signals.get(f)?.imports ?? []).filter(i => i.resolved && use.get(i.resolved) !== "test");
  const importedBy = new Set(files.filter(f => use.get(f) === "main").flatMap(f => importsOf(f).map(i => i.resolved!)));
  const reachFrom = (entries: string[], own: (f: string) => boolean) => {
    const via = new Map<string, SourceRef | null>(entries.map(f => [f, null]));
    const queue = [...entries];
    for (let i = 0; i < queue.length; i++) for (const x of importsOf(queue[i])) {
      if (via.has(x.resolved!)) continue;
      via.set(x.resolved!, own(queue[i]) ? { file: queue[i], line: x.line, code: `import ${x.spec}` } : via.get(queue[i])!);
      queue.push(x.resolved!);
    }
    return via;
  };

  // The modules a module depends on, through others too: project(':x'), or an artifact of the repository.
  const byArtifact = new Map(modules.filter(m => m.name).map(m => [m.name!, m]));
  const direct = (m: JavaModuleFact) => [...m.projects.map(d => byDir.get(d)), ...(m.build === "maven" ? m.dependencies.map(d => byArtifact.get(d.split(":")[1])) : [])].filter((x): x is JavaModuleFact => !!x && x !== m);
  const dependsOn = (m: JavaModuleFact) => { const seen = new Set<JavaModuleFact>([m]); for (const x of seen) for (const d of direct(x)) seen.add(d); seen.delete(m); return [...seen]; };
  const usedByOthers = new Set(modules.flatMap(direct));

  const read = (m: JavaModuleFact): Reading => {
    const main = mainOf.get(m.dir)!;
    const fact = (f: string) => java.files.get(f)!;
    const r: Reading = { module: m, main, role: "unknown", reason: "", technology: [], entries: [], evidence: [], confidence: "high", scans: false };
    if (!main.length) { r.role = m.packaging === "pom" || m.build === "gradle" ? "workspace-root" : "unknown"; r.reason = "no source files"; return r; }
    if (m.dir && (TEST_FOLDER.test(m.dir) || TOOLING_FOLDER.test(m.dir))) { r.role = "tooling"; r.reason = "tests, examples or documentation"; return r; }

    const around = [m, ...dependsOn(m)];
    const dependencies = uniq([...around.flatMap(x => x.dependencies), ...m.plugins]);
    const frameworks = FRAMEWORKS.filter(([re]) => dependencies.some(d => re.test(d))).map(([, name]) => name).filter((n, _, all) => n !== "Spring" || !all.includes("Spring Boot"));
    const languages = [...(main.some(f => f.endsWith(".java")) ? ["Java"] : []), ...(main.some(f => f.endsWith(".kt")) ? ["Kotlin"] : [])];
    const packaged = around.flatMap(x => mainOf.get(x.dir)!);
    const having = (k: "springBoot" | "servlet" | "jaxrs" | "controller" | "uiEntry", from = main) => from.filter(f => fact(f)[k]);
    const found = (kind: Reading["kind"], key: string | undefined, technology: string[], entries: string[], evidence: (SourceRef | undefined)[], confidence: C4Confidence, scans = false): Reading => ({
      ...r, role: kind === "api" ? "api" : kind === "worker" ? "worker" : "unknown", reason: "application", kind, ...(key ? { key } : {}),
      technology: uniq([...languages, ...technology]), entries: uniq(entries).sort(), evidence: evidence.filter((e): e is SourceRef => !!e), confidence, scans,
    });
    const ref = (s: SourceRef): SourceRef => ({ file: s.file, ...(s.line ? { line: s.line } : {}), ...(s.code ? { code: s.code } : {}) });
    const consumers = (from: string[]) => from.filter(f => fact(f).consumer);
    // Pages rendered by the server (JSP, templates) make it more than an API; the name says so.
    const serverKey = (from: string[]) => (from.some(f => fact(f).controller?.rest || fact(f).jaxrs) ? undefined : "server-app");

    const boot = having("springBoot");
    if (boot.length) {
      const controllers = having("controller", packaged);
      const web = dependencies.find(d => WEB_DEPENDENCY.test(d));
      const start = boot.slice(0, 2).map(f => ref(fact(f).springBoot!));
      const names = uniq(["Spring Boot", ...frameworks]);
      if (controllers.length || web) return found("api", serverKey(packaged), names, boot, [...start, controllers.length ? ref(fact(controllers[0]).controller!) : undefined], "high", true);
      const queue = consumers(packaged);
      if (queue.length) return found("worker", undefined, [...names, ...queue.map(f => fact(f).consumer!.tech)], boot, [...start, ref(fact(queue[0]).consumer!)], "high", true);
      return found("app", "cli-app", names, boot, start, "medium", true);
    }

    // A web application run by a servlet container: a web.xml, or a WAR with annotated classes.
    const descriptors = java.webXml.filter(w => moduleOf(w.file) === m);
    const declared = descriptors.flatMap(w => w.classes.map(c => ({ file: fileOfType(c.name, m), at: { file: w.file, line: c.line, code: c.name } }))).filter((x): x is { file: string; at: SourceRef & { line: number; code: string } } => !!x.file && use.get(x.file) === "main");
    const annotated = uniq([...having("servlet", packaged), ...having("jaxrs", packaged), ...having("controller", packaged)]);
    const embedded = frameworks.some(n => n === "Quarkus" || n === "Micronaut");
    if (declared.length || (annotated.length && (m.packaging === "war" || descriptors.length || embedded || m.plugins.includes("war") || having("servlet").length))) {
      const names = [...frameworks, ...(having("servlet", packaged).length || declared.length ? ["Servlet"] : []), ...(having("jaxrs", packaged).length ? ["JAX-RS"] : []), ...(facts.files.some(f => f.endsWith(".jsp") && within(m.dir, f)) ? ["JSP"] : [])];
      const shown = annotated.slice(0, 2).map(f => ref((fact(f).servlet ?? fact(f).jaxrs ?? fact(f).controller)!));
      return found("api", serverKey(packaged), names, [...declared.map(d => d.file), ...annotated], [...declared.slice(0, 3).map(d => d.at), ...shown], "high", true);
    }

    const mobile = m.plugins.some(x => /^(com\.android\.application|libs[.\w]*\bandroid[.\w]*\bapplication)$/.test(x)) ? having("uiEntry") : [];
    if (mobile.length) return found("app", "mobile-app", ["Android"], mobile, mobile.slice(0, 2).map(f => ref(fact(f).uiEntry!)), "high", true);

    // A program with a main class: the one the build names, else the only one with a usual name, else the only one
    // nothing else uses.
    const named = m.mainClasses.map(c => ({ file: fileOfType(c.name, m), at: { file: m.path, line: c.line, code: c.name } })).filter((x): x is { file: string; at: SourceRef & { line: number; code: string } } => !!x.file);
    // A main of Kotlin compiled to JavaScript runs in a page, not as a program of its own.
    const inPage = (f: string) => /(^|\/)src\/(js|wasm\w*)Main\//.test(f);
    const free = main.filter(f => fact(f).main && !importedBy.has(f) && !inPage(f));
    const startNamed = main.filter(f => fact(f).main && !inPage(f) && START_NAME.test(fact(f).type.split(".").pop()!.replace(/Kt$/, "")));
    const fx = having("uiEntry").filter(f => fact(f).uiEntry!.tech === "JavaFX");
    const candidate = startNamed.length === 1 ? startNamed : free.length === 1 ? free : [];
    const guessed = candidate.length && [...reachFrom(candidate, () => false).keys()].filter(f => home.get(f) === m).length >= main.length * MIN_REACH ? candidate : [];
    // Ktor's own main class, named by the build, starts the modules the application declares.
    const ktor = m.mainClasses.filter(c => /^io\.ktor\.server\.\w+\.EngineMain$/.test(c.name));
    const engine = ktor.length && !named.length ? main.filter(f => fact(f).serverStart?.tech === "Ktor") : [];
    if (engine.length) return found("api", undefined, [...frameworks, "Ktor"], engine, [{ file: m.path, line: ktor[0].line, code: ktor[0].name }, ref(fact(engine[0]).serverStart!)], "high");
    const entries = uniq(named.length ? named.map(n => n.file) : guessed.length ? guessed : fx.length === 1 ? fx : []);
    if (!entries.length) {
      r.role = "library";
      r.reason = free.length > 1 ? `main methods in ${free.length} classes, none named by the build` : candidate.length ? "a main class that uses few of its files, not named by the build" : usedByOthers.has(m) ? "used by other modules of the repository" : "no main class, web application or server found";
      return r;
    }
    const confidence: C4Confidence = named.length ? "high" : startNamed.length || fx.length ? "medium" : "low";
    const starts = [...named.slice(0, 2).map(n => n.at), ...entries.slice(0, 2).map(f => fact(f).main ?? fact(f).uiEntry).filter((s): s is NonNullable<typeof s> => !!s).map(ref)];
    const reached = [...reachFrom(entries, () => false).keys()];
    const windows = reached.filter(f => fact(f).window);
    if (windows.length) return found("app", "desktop-app", [...frameworks, ...uniq(windows.map(f => fact(f).window!.tech)).sort()], entries, [...starts, ref(fact(windows[0]).window!)], confidence);
    const servers = reached.filter(f => fact(f).serverStart);
    if (servers.length) return found("api", undefined, [...frameworks, ...uniq(servers.map(f => fact(f).serverStart!.tech)).sort()], entries, [...starts, ref(fact(servers[0]).serverStart!)], confidence);
    const queue = consumers(reached);
    if (queue.length) return found("worker", undefined, [...frameworks, ...uniq(queue.map(f => fact(f).consumer!.tech)).sort()], entries, [...starts, ref(fact(queue[0]).consumer!)], confidence);
    return found("app", "cli-app", frameworks, entries, starts, confidence);
  };

  const readings = modules.map(read).sort((a, b) => (a.module.dir < b.module.dir ? -1 : 1));
  const running = readings.filter(r => r.kind);
  const limitations: string[] = [];
  const same = (r: Reading) => running.filter(x => (x.key ?? x.kind) === (r.key ?? r.kind)).length;
  const containers = running.map((r): DetectedContainer => {
    const m = r.module;
    const name = JAVA_NAMES[r.key ?? r.kind!];
    const qualifier = same(r) > 1 ? m.name ?? (m.dir || "root") : undefined;
    // Stores named by the configuration or by the JDBC drivers the module is run with (nothing imports a driver).
    const around = [m, ...dependsOn(m)];
    const configured = configsOf(java, f => around.some(x => moduleOf(f) === x)).flatMap(c => c.stores.map(s => ({ key: DIALECTS[s.dialect] ?? "sql", tech: JDBC_NAMES[s.dialect] ?? "MongoDB driver", configured: true, evidence: { file: c.file, line: s.line, code: s.dialect === "mongodb" ? "mongodb://..." : `jdbc:${s.dialect}:...` } })));
    const drivers = around.flatMap(x => x.dependencies.flatMap(d => JDBC_DRIVERS.filter(([re]) => re.test(d)).map(([, key, tech]) => ({ key, tech, configured: false, evidence: { file: x.path, ...(x.lines[d] ? { line: x.lines[d] } : {}), code: d } }))));
    // What the configuration names is what is used; an embedded database beside a server one is there for tests.
    const relational = configured.some(s => s.key !== "mongodb") ? configured : [...configured, ...(drivers.some(d => d.key !== "sql") ? drivers.filter(d => d.key !== "sql") : drivers)];
    const stores = relational.some(s => s.key !== "sql" && s.key !== "mongodb") ? relational.filter(s => !["H2", "HSQLDB", "Derby"].includes(s.tech)) : relational;
    return {
      id: `${r.kind}-${slug(m.dir)}`, kind: r.kind!, ...(r.key ? { key: r.key } : {}), name: qualifier ? `${name} (${qualifier})` : name,
      root: m.dir, scope: m.dir, manifest: m.path || r.entries[0], technology: r.technology, ...(m.description ? { description: m.description } : {}),
      entries: r.entries, evidence: r.evidence, confidence: r.confidence, ...(qualifier ? { qualifier } : {}), ...(stores.length ? { stores } : {}),
    };
  });
  const containerOf = new Map(running.map((r, i) => [r.module, containers[i]]));

  // Files: what a module ships belongs to its container; a library's files to the one container that depends on it (by the
  // build, else by imports), or to none when several do.
  const reach = new Map(running.map(r => [r, reachFrom(r.scans ? uniq([...r.entries, ...r.main]) : r.entries, f => home.get(f) === r.module)]));
  const users = new Map(readings.filter(r => !r.kind).map(r => [r.module, running.filter(x => dependsOn(x.module).includes(r.module))]));
  const owners = new Map<string, FileOwner>();
  for (const f of files) {
    const m = home.get(f)!;
    const own = containerOf.get(m);
    if (use.get(f) === "test") { owners.set(f, { none: "test" }); continue; }
    if (own && use.get(f) === "main") { owners.set(f, { container: own.id }); continue; }
    if (use.get(f) === "tooling") {
      // A source folder outside src/main the application does use (generated or replaceable code).
      const by = running.filter(r => r.module === m && reach.get(r)!.has(f));
      owners.set(f, by.length ? { container: containerOf.get(m)!.id } : { none: "tooling" });
      continue;
    }
    if (readings.find(r => r.module === m)!.role === "tooling") { owners.set(f, { none: "tooling" }); continue; }
    const by = users.get(m)!.length ? users.get(m)! : running.filter(r => reach.get(r)!.has(f));
    owners.set(f, by.length === 1 ? { container: containerOf.get(by[0].module)!.id } : { none: "library" });
  }

  const runtime = new Map<string, Map<string, SourceRef | null>>();
  const shared = new Map<string, string[]>();
  for (const r of running) {
    const c = containerOf.get(r.module)!;
    const mine = files.filter(f => { const o = owners.get(f)!; return "container" in o && o.container === c.id; });
    const own = (f: string) => { const o = owners.get(f); return !!o && "container" in o && o.container === c.id; };
    let run = reachFrom(r.scans ? mine : r.entries, own);
    const reached = mine.filter(f => run.has(f)).length;
    if (!r.scans && reached < mine.length * 0.5) {
      limitations.push(`${c.id}: entry-reachability-low (${reached}/${mine.length} files reached from the entry; the rest assigned by folder)`);
      run = reachFrom(mine, own);
    }
    runtime.set(c.id, run);
    shared.set(c.id, [...run.keys()].filter(f => { const o = owners.get(f); return !!o && "none" in o && o.none === "library"; }).sort());
  }

  const packages = readings.filter(r => !r.kind && r.main.length).map(r => ({ dir: r.module.dir, manifest: r.module.path || "(no build file)", role: r.role, reason: r.reason }));
  return { containers, packages, owners, shared, runtime, limitations };
}
