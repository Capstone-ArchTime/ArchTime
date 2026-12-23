// C2 containers of a repository: the applications that run or are deployed on their own (a web application, an API, a
// worker), read from package manifests and from what the source files do (a client root, a server app, a port listened
// on). A folder, a workspace, a library or a package is never a container by itself; test, script and seed files are
// kept out of the runtime container they sit in. Pure: the facts come from infrastructure/c4 (read at one commit).
import { detectJavaContainers } from "./javaContainers.js";
import { isJvmFile } from "./integrations.js";
import type { C4Confidence, ContainerDetection, DetectedContainer, FileOwner, ManifestFact, PackageRole, RepositoryFacts, SourceRef } from "./types.js";

/** Front-end frameworks, by package name, with the name shown. */
const WEB_FRAMEWORKS: [string, string][] = [
  ["next", "Next.js"], ["nuxt", "Nuxt"], ["@remix-run/react", "Remix"], ["react-dom", "React"], ["react", "React"], ["vue", "Vue"],
  ["@angular/core", "Angular"], ["svelte", "Svelte"], ["solid-js", "Solid"], ["preact", "Preact"],
];
/** Frameworks that render on the server and serve pages themselves: the package is a web application without a client root. */
const SERVER_RENDERED = new Set(["next", "nuxt", "@remix-run/react"]);
const BUILD_TOOLS: [string, string][] = [["vite", "Vite"], ["react-scripts", "Create React App"], ["@angular/cli", "Angular CLI"], ["webpack", "webpack"], ["parcel", "Parcel"]];
const SERVER_FRAMEWORKS: [string, string][] = [
  ["@nestjs/core", "NestJS"], ["express", "Express"], ["koa", "Koa"], ["fastify", "Fastify"], ["@hapi/hapi", "hapi"], ["hapi", "hapi"],
  ["hono", "Hono"], ["restify", "restify"],
];
/** Queue consumers: a package that only consumes jobs, with its own entry, is a worker. */
const WORKER_LIBRARIES = ["bullmq", "bull", "bee-queue", "amqplib", "kafkajs", "agenda", "@aws-sdk/client-sqs"];

const TEST_PATH = /(^|\/)(__tests__|__mocks__|tests?|spec|specs|e2e|cypress|playwright|fixtures?|mocks?)\/|\.(test|spec|stories|cy)\.[cm]?[jt]sx?$|(^|\/)(jest|vitest|playwright|cypress)\.config\./;
/** Folders and files that are run by hand or by tooling, not by the deployed application. */
const TOOLING_PATH = /(^|\/)(scripts?|tools?|bin|seeds?|seeders?|migrations?|benchmarks?|docs?|examples?)\/|(^|\/)[^/]*\.config\.[cm]?[jt]s$|(^|\/)(eslint|prettier|babel|postcss|tailwind|commitlint)\.[^/]*$/;
const TOOLING_PACKAGE = /(^|\/)(scripts?|tools?|e2e|tests?|cypress|playwright|docs?|examples?|benchmarks?|demo)$/;

/** Java and Kotlin files are told apart by their source folder (javaContainers.ts): a package may well be named "test" or "spec". */
export const isTestPath = (file: string) => !isJvmFile(file) && TEST_PATH.test(file);
export const isToolingPath = (file: string) => TOOLING_PATH.test(file);

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "root";
const within = (dir: string, file: string) => dir === "" || file === dir || file.startsWith(`${dir}/`);

/** The nearest manifest folder holding `file` (the deepest one), or null. */
export function packageOf(manifests: ManifestFact[], file: string): ManifestFact | null {
  let best: ManifestFact | null = null;
  for (const m of manifests) if (within(m.dir, file) && (!best || m.dir.length > best.dir.length)) best = m;
  return best;
}

const named = (list: [string, string][], deps: Set<string>) => list.filter(([pkg]) => deps.has(pkg)).map(([, name]) => name);
const uniq = (names: string[]) => [...new Set(names)];
const manifestRef = (m: ManifestFact, dep: string): SourceRef => ({ file: m.path, ...(m.lines[dep] ? { line: m.lines[dep] } : {}), code: `"${dep}"` });

interface PackageReading {
  manifest: ManifestFact;
  files: string[];
  role: PackageRole;
  reason: string;
  web?: { technology: string[]; entries: string[]; evidence: SourceRef[]; confidence: C4Confidence };
  api?: { technology: string[]; entries: string[]; evidence: SourceRef[]; confidence: C4Confidence };
  worker?: { technology: string[]; entries: string[]; evidence: SourceRef[]; confidence: C4Confidence };
}

function readPackage(facts: RepositoryFacts, manifest: ManifestFact, files: string[], usedByOthers: boolean): PackageReading {
  const runtime = new Set(manifest.dependencies);
  const all = new Set([...manifest.dependencies, ...manifest.devDependencies]);
  const source = files.filter(f => facts.signals.has(f) && !isTestPath(f));
  const signals = source.map(f => facts.signals.get(f)!);
  const typescript = all.has("typescript") || source.some(f => /\.tsx?$/.test(f));
  const reading: PackageReading = { manifest, files, role: "unknown", reason: "" };

  // Web application: a front-end framework, and the place the browser application starts (or a framework that serves pages).
  const webNames = uniq(named(WEB_FRAMEWORKS, all));
  if (webNames.length) {
    const roots = signals.filter(s => s.clientRoot).map(s => s.clientRoot!);
    const serverRendered = [...SERVER_RENDERED].filter(p => all.has(p));
    const html = facts.htmlEntries.filter(h => within(manifest.dir, h.file) && !isTestPath(h.file));
    const build = named(BUILD_TOOLS, all);
    if (roots.length || serverRendered.length || (html.length && build.length)) {
      const framework = WEB_FRAMEWORKS.find(([pkg]) => all.has(pkg))![0];
      reading.web = {
        technology: uniq([...webNames, ...(typescript ? ["TypeScript"] : []), ...build]),
        entries: uniq(roots.map(r => r.file)).sort(),
        evidence: [manifestRef(manifest, framework), ...roots.slice(0, 3), ...html.slice(0, 1).map(h => ({ file: h.file, line: h.line, code: `<script type="module" src="${h.script}">` }))],
        confidence: roots.length || serverRendered.length ? "high" : "medium",
      };
    }
  }

  // API: a server framework the package depends on at runtime, and a file that creates the server app or listens on a port.
  const serverNames = uniq(named(SERVER_FRAMEWORKS, runtime));
  if (serverNames.length) {
    const apps = signals.filter(s => s.serverApp).map(s => s.serverApp!);
    const listens = signals.filter(s => s.listen).map(s => s.listen!);
    if (apps.length || listens.length) {
      const framework = SERVER_FRAMEWORKS.find(([pkg]) => runtime.has(pkg))![0];
      reading.api = {
        technology: uniq(["Node.js", ...serverNames, ...(typescript ? ["TypeScript"] : [])]),
        entries: uniq([...apps, ...listens].map(r => r.file)).sort(),
        evidence: [manifestRef(manifest, framework), ...apps.slice(0, 2), ...listens.slice(0, 1)],
        confidence: apps.length ? "high" : "medium",
      };
    }
  }

  // Worker: consumes a queue with an entry of its own, and serves no HTTP itself.
  if (!reading.api && !reading.web) {
    const lib = WORKER_LIBRARIES.find(l => runtime.has(l));
    const consumers = signals.flatMap(s => s.calls.filter(c => c.name === "queue:consume").map(c => ({ file: s.file, line: c.line, ...(c.code ? { code: c.code } : {}) })));
    if (lib && consumers.length) {
      reading.worker = {
        technology: uniq(["Node.js", lib, ...(typescript ? ["TypeScript"] : [])]),
        entries: uniq(consumers.map(c => c.file)).sort(),
        evidence: [manifestRef(manifest, lib), ...consumers.slice(0, 2)],
        confidence: "medium",
      };
    }
  }

  if (reading.web || reading.api || reading.worker) {
    reading.role = reading.api ? "api" : reading.web ? "web" : "worker";
    reading.reason = "application";
  } else if (manifest.workspaces.length && !source.length) {
    reading.role = "workspace-root"; reading.reason = "workspace root: holds other packages, runs nothing itself";
  } else if (TOOLING_PACKAGE.test(manifest.dir)) {
    reading.role = "tooling"; reading.reason = "tests, scripts or documentation";
  } else if (manifest.publishes || usedByOthers) {
    reading.role = "library"; reading.reason = usedByOthers ? "used by other packages of the repository" : "publishes exports or a bin";
  } else if (!source.length) {
    reading.role = "unknown"; reading.reason = "no source files";
  } else {
    reading.role = "unknown"; reading.reason = webNames.length ? "front-end framework without a client entry" : serverNames.length ? "server framework without a server app" : "no application entry found";
  }
  return reading;
}

/** Files reachable from `entries` over resolved imports (static, dynamic and require). */
function reachable(facts: RepositoryFacts, entries: string[]): Set<string> {
  const seen = new Set<string>();
  const stack = [...entries];
  while (stack.length) {
    const f = stack.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const i of facts.signals.get(f)?.imports ?? []) if (i.resolved && !seen.has(i.resolved)) stack.push(i.resolved);
  }
  return seen;
}

/**
 * Files whose code runs when `entries` run, and for each the import in the container's own code (`own`) that leads
 * there. Unlike `reachable`, this follows names: importing { RedisModule } from a barrel runs the module that declares
 * RedisModule, not every module the barrel re-exports; a type-only import runs nothing. A namespace import, a require,
 * a dynamic or a bare import takes the whole module. A name no re-export is known to provide keeps the module itself.
 */
export function runtimeReach(facts: RepositoryFacts, entries: string[], own: (file: string) => boolean): Map<string, SourceRef | null> {
  type Need = "local" | "all" | string[];
  const via = new Map<string, SourceRef | null>();
  const localDone = new Set<string>();
  const allDone = new Set<string>();
  const namesDone = new Map<string, Set<string>>();
  const memo = new Map<string, boolean>();
  const provides = (file: string, name: string, depth = 0): boolean => {
    const key = `${file}#${name}`;
    if (memo.has(key)) return memo.get(key)!;
    memo.set(key, false); // a cycle of re-exports provides nothing more
    const s = facts.signals.get(file);
    let found = false;
    if (s && depth < 12) {
      if (s.exports?.includes(name)) found = true;
      for (const i of s.imports) {
        if (found) break;
        if (!i.reexport || i.typeOnly || !i.resolved) continue;
        if (i.reexport === "*") found = name !== "default" && provides(i.resolved, name, depth + 1);
        else found = name in i.reexport;
      }
    }
    memo.set(key, found);
    return found;
  };
  const stack: { file: string; need: Need; from: SourceRef | null }[] = entries.map(file => ({ file, need: "local" as Need, from: null }));
  while (stack.length) {
    const { file, need, from } = stack.pop()!;
    const s = facts.signals.get(file);
    if (!s) continue;
    if (!via.has(file)) via.set(file, from);
    const link = (i: { spec: string; line: number }): SourceRef | null => (own(file) ? { file, line: i.line, code: `import "${i.spec}"` } : from);
    const plain = s.imports.filter(i => !i.reexport && !i.typeOnly && i.resolved);
    const re = s.imports.filter(i => i.reexport && !i.typeOnly && i.resolved);
    const runLocal = () => {
      if (localDone.has(file)) return;
      localDone.add(file);
      for (const i of plain) stack.push({ file: i.resolved!, need: i.names ?? "all", from: link(i) });
    };
    if (need === "local") { runLocal(); continue; }
    if (need === "all") {
      if (allDone.has(file)) continue;
      allDone.add(file);
      runLocal();
      for (const i of re) {
        const targets = i.reexport === "*" ? "*" : Object.values(i.reexport!);
        stack.push({ file: i.resolved!, need: targets === "*" || targets.includes("*") ? "all" : targets, from: link(i) });
      }
      continue;
    }
    if (allDone.has(file)) continue;
    const done = namesDone.get(file) ?? new Set<string>();
    namesDone.set(file, done);
    const fresh = need.filter(n => !done.has(n));
    if (!fresh.length) continue;
    fresh.forEach(n => done.add(n));
    const local = new Set(s.exports ?? []);
    if (!re.length) { runLocal(); continue; }
    for (const n of fresh) {
      let provided = local.has(n);
      if (provided) runLocal();
      for (const i of re) {
        if (i.reexport === "*") {
          if (n !== "default" && provides(i.resolved!, n)) { provided = true; stack.push({ file: i.resolved!, need: [n], from: link(i) }); }
        } else if (n in i.reexport!) {
          provided = true;
          const t = i.reexport![n];
          stack.push({ file: i.resolved!, need: t === "*" ? "all" : [t], from: link(i) });
        }
      }
      if (!provided) runLocal();
    }
  }
  return via;
}

const DEFAULT_NAMES: Record<"web-app" | "api" | "worker", string> = { "web-app": "Web Application", api: "Backend API", worker: "Worker" };

/** An application split out of a package: the package's description is about the whole package, not about it. */
const withoutDescription = ({ description: _unused, ...rest }: DetectedContainer): DetectedContainer => rest;

/**
 * The containers of the repository, and the container (or the reason for none) of every source file. The JavaScript /
 * TypeScript part and the Java part are read apart (each by its own manifests and entries) and put together here.
 */
export function detectContainers(facts: RepositoryFacts): ContainerDetection {
  if (!facts.java) return detectScriptContainers(facts);
  const scripts = detectScriptContainers({ ...facts, signals: new Map([...facts.signals].filter(([f]) => !facts.java!.files.has(f))) });
  const java = detectJavaContainers(facts, facts.java);
  // Two applications of one kind, one in each part: each is called by its package, module or folder.
  const label = (c: DetectedContainer) => facts.manifests.find(m => m.path === c.manifest)?.name ?? facts.java!.modules.find(m => m.path === c.manifest && m.dir === c.root)?.name ?? (c.root || "root");
  for (const [mine, others] of [[scripts.containers, java.containers], [java.containers, scripts.containers]]) for (const c of mine) {
    if (!c.qualifier && others.some(o => (o.key ?? o.kind) === (c.key ?? c.kind))) { c.qualifier = label(c); c.name = `${c.name} (${c.qualifier})`; }
  }
  const taken = new Set(scripts.containers.map(c => c.id));
  const idOf = new Map(java.containers.map(c => [c.id, taken.has(c.id) ? `${c.id}-java` : c.id]));
  const renamed = <T>(m: Map<string, T>) => [...m].map(([id, v]) => [idOf.get(id)!, v] as const);
  const containers = [...scripts.containers, ...java.containers.map(c => ({ ...c, id: idOf.get(c.id)! }))];
  const limitations = [...scripts.limitations.filter(l => l !== "no-manifest" && l !== "no-application-container"), ...java.limitations.map(l => l.replace(/^([\w-]+):/, (all, id: string) => (idOf.has(id) ? `${idOf.get(id)}:` : all)))];
  if (!containers.length) limitations.push("no-application-container");
  if (java.containers.length && containers.length > 1) limitations.push("java-http-clients-known (HTTP calls of Java and Kotlin code are read for the usual clients: RestTemplate, WebClient, RestClient, Feign, Retrofit, java.net.http, OkHttp, Apache HttpClient, Ktor; a call through another client is not seen)");
  // Pages' own scripts, packed with a server and served by it, are nobody's: they are not the server's code.
  const served = [...scripts.owners].filter(([f, o]) => "none" in o && o.none === "unassigned" && /(^|\/)(src\/main\/(webapp|resources)|WebContent|WebRoot)\//.test(f) && java.containers.some(c => c.kind === "api" && within(c.root, f)));
  if (served.length) limitations.push(`browser-scripts-not-assigned (${served.length} JavaScript files a Java server serves)`);
  return {
    containers, packages: [...scripts.packages, ...java.packages],
    owners: new Map([...scripts.owners, ...[...java.owners].map(([f, o]) => [f, "container" in o ? { container: idOf.get(o.container)! } : o] as const)]),
    shared: new Map([...scripts.shared, ...renamed(java.shared)]), runtime: new Map([...scripts.runtime, ...renamed(java.runtime)]), limitations,
  };
}

function detectScriptContainers(facts: RepositoryFacts): ContainerDetection {
  const limitations = [...facts.limitations];
  const owners = new Map<string, FileOwner>();
  const sourceFiles = [...facts.signals.keys()].sort();
  if (!facts.manifests.length) {
    for (const f of sourceFiles) owners.set(f, { none: isTestPath(f) ? "test" : "unassigned" });
    return { containers: [], packages: [], owners, shared: new Map(), runtime: new Map(), limitations: [...limitations, "no-manifest"] };
  }

  const manifests = [...facts.manifests].sort((a, b) => a.dir.localeCompare(b.dir));
  const names = new Set(manifests.map(m => m.name).filter(Boolean) as string[]);
  const dependedOn = new Set(manifests.flatMap(m => [...m.dependencies, ...m.devDependencies]).filter(d => names.has(d)));
  const filesOf = new Map<string, string[]>(manifests.map(m => [m.dir, []]));
  for (const f of facts.files) { const m = packageOf(manifests, f); if (m) filesOf.get(m.dir)!.push(f); }

  const readings = manifests.map(m => readPackage(facts, m, filesOf.get(m.dir)!, !!m.name && dependedOn.has(m.name)));
  const containers: DetectedContainer[] = [];
  const counts = { "web-app": 0, api: 0, worker: 0 };
  for (const r of readings) for (const kind of ["web-app", "api", "worker"] as const) if (r[kind === "web-app" ? "web" : kind]) counts[kind]++;

  for (const r of readings) {
    for (const kind of ["web-app", "api", "worker"] as const) {
      const part = r[kind === "web-app" ? "web" : kind];
      if (!part) continue;
      const qualifier = counts[kind] > 1 ? (r.manifest.name ?? (r.manifest.dir || "root")) : undefined;
      containers.push({
        id: `${kind}-${slug(r.manifest.dir)}`,
        kind,
        name: qualifier ? `${DEFAULT_NAMES[kind]} (${qualifier})` : DEFAULT_NAMES[kind],
        root: r.manifest.dir,
        manifest: r.manifest.path,
        technology: part.technology,
        ...(r.manifest.description ? { description: r.manifest.description } : {}),
        entries: part.entries,
        evidence: part.evidence,
        confidence: part.confidence,
        ...(qualifier ? { qualifier } : {}),
      } as DetectedContainer);
    }
  }

  // A file that imports an entry and that nothing imports starts the process too (server.ts: app.listen on the app of app.ts).
  const importedBy = new Map<string, number>();
  for (const s of facts.signals.values()) for (const i of s.imports) if (i.resolved) importedBy.set(i.resolved, (importedBy.get(i.resolved) ?? 0) + 1);
  for (const c of containers) {
    const entries = new Set(c.entries);
    for (const s of facts.signals.values()) {
      if (entries.has(s.file) || importedBy.get(s.file) || isTestPath(s.file) || packageOf(manifests, s.file)?.dir !== c.root) continue;
      if (s.imports.some(i => i.resolved && entries.has(i.resolved)) && !isToolingPath(s.file.slice(c.root ? c.root.length + 1 : 0))) c.entries.push(s.file);
    }
    // Prefer the roots nothing imports (main.tsx over a module that also renders detached, for an export).
    const importedRoots = c.entries.filter(f => importedBy.get(f));
    if (importedRoots.length < c.entries.length) c.entries = c.entries.filter(f => !importedBy.get(f));
    c.entries.sort();
  }

  // One package, several applications: each entry in a folder of its own (apps/auth/src/main.ts, apps/user/src/main.ts)
  // starts its own process, so each is a container; code they share is shared, not anyone's.
  const appFolder = (c: DetectedContainer, entry: string) => {
    const parts = entry.slice(c.root ? c.root.length + 1 : 0).split("/");
    const src = parts.indexOf("src");
    const local = src > 0 ? parts.slice(0, src).join("/") : src === 0 ? "" : parts.slice(0, -1).join("/");
    return local ? (c.root ? `${c.root}/${local}` : local) : null;
  };
  const split: DetectedContainer[] = [];
  for (const c of containers) {
    const folders = c.entries.map(e => appFolder(c, e));
    const separate = c.entries.length > 1 && folders.every(Boolean) && new Set(folders).size === folders.length
      && folders.every((a, i) => folders.every((b, j) => i === j || !(b!.startsWith(`${a}/`))));
    if (!separate) { split.push({ ...c, scope: c.root }); continue; }
    c.entries.forEach((entry, i) => {
      const folder = folders[i]!;
      const qualifier = folder.split("/").pop()!;
      const sig = facts.signals.get(entry);
      const start = sig?.serverApp ?? sig?.clientRoot ?? sig?.listen;
      split.push({ ...withoutDescription(c), id: `${c.kind}-${slug(folder)}`, name: `${DEFAULT_NAMES[c.kind as keyof typeof DEFAULT_NAMES]} (${qualifier})`, qualifier, scope: folder, entries: [entry], evidence: [c.evidence[0], ...(start ? [start] : [{ file: entry }])] });
    });
  }
  containers.splice(0, containers.length, ...split);

  // Each source file: tests out; inside an application package, the files its entries reach; the rest by folder rules.
  const byPackage = new Map(readings.map(r => [r.manifest.dir, r]));
  const reach = new Map(containers.map(c => [c.id, reachable(facts, c.entries)]));
  const runtime = new Map(containers.map(c => [c.id, runtimeReach(facts, c.entries, f => within(c.scope ?? c.root, f) && !isTestPath(f))]));
  for (const c of containers) {
    const pkgSource = (filesOf.get(c.root) ?? []).filter(f => facts.signals.has(f) && !isTestPath(f) && within(c.scope ?? c.root, f));
    const reached = pkgSource.filter(f => reach.get(c.id)!.has(f)).length;
    if (!c.entries.length || reached < pkgSource.length * 0.5) {
      limitations.push(`${c.id}: entry-reachability-low (${reached}/${pkgSource.length} files reached from the entry; the rest assigned by folder)`);
      reach.set(c.id, new Set(pkgSource.filter(f => !isToolingPath(f.slice(c.root ? c.root.length + 1 : 0)))));
      // Assigned by folder: its files are taken to run, the shared code they reach by name as well.
      const byFolder = runtimeReach(facts, [...reach.get(c.id)!], f => within(c.scope ?? c.root, f) && !isTestPath(f));
      runtime.set(c.id, byFolder);
    }
  }
  const importers = importedBy;

  for (const f of sourceFiles) {
    if (isTestPath(f)) { owners.set(f, { none: "test" }); continue; }
    const m = packageOf(manifests, f);
    const reading = m ? byPackage.get(m.dir)! : null;
    const mine = containers.filter(c => m && c.root === m.dir);
    const reachedBy = mine.filter(c => reach.get(c.id)!.has(f));
    if (reachedBy.length > 1) { owners.set(f, { none: "library" }); continue; } // shared by several applications of the package
    const hit = reachedBy[0] ?? containers.find(c => reach.get(c.id)!.has(f));
    if (hit) { owners.set(f, { container: hit.id }); continue; }
    if (reading?.role === "library") { owners.set(f, { none: "library" }); continue; }
    if (reading?.role === "tooling") { owners.set(f, { none: "tooling" }); continue; }
    const local = m ? f.slice(m.dir ? m.dir.length + 1 : 0) : f;
    // A file no runtime entry reaches: a script run by hand (its own folder, a config file, or a file at the package's
    // top level that nothing imports). Unreached code inside the source folders stays unassigned (it may be dead code).
    // "Outside the source folders": not under the top folder of any of the package's entries (src/ for src/server.js).
    const sourceRoots = new Set(mine.flatMap(c => c.entries.map(e => e.slice(c.root ? c.root.length + 1 : 0).split("/")).map(parts => (parts.length > 1 ? parts[0] : ""))));
    const outsideSource = !local.includes("/") || (!sourceRoots.has("") && sourceRoots.size > 0 && !sourceRoots.has(local.split("/")[0]));
    if (isToolingPath(local) || (mine.length && !importers.get(f) && outsideSource)) { owners.set(f, { none: "tooling" }); continue; }
    owners.set(f, { none: "unassigned" });
  }
  // Code only scripts use (a research or a seed module imported by a script) is tooling as well.
  const tooling = [...owners].filter(([, o]) => "none" in o && o.none === "tooling").map(([f]) => f);
  for (const f of reachable(facts, tooling)) if (owners.get(f) && "none" in owners.get(f)! && (owners.get(f) as { none: string }).none === "unassigned") owners.set(f, { none: "tooling" });

  const packages = readings.filter(r => r.reason !== "application").map(r => ({ dir: r.manifest.dir, manifest: r.manifest.path, role: r.role, reason: r.reason }));
  if (!containers.length) limitations.push("no-application-container");
  const shared = new Map(containers.map(c => [c.id, [...runtime.get(c.id)!.keys()].filter(f => { const o = owners.get(f); return !!o && "none" in o && o.none === "library" && !isTestPath(f); }).sort()]));
  return { containers, packages, owners, shared, runtime, limitations };
}
