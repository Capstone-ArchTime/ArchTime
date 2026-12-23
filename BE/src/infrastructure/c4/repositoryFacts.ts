// The facts of a repository at one commit for the C4 container analysis: its manifests, compose services, HTML entries,
// Prisma datasources and the signals of every source file. Only the files the analysis needs are read, within limits;
// nothing is installed, built or run. `factsFromTexts` works on texts already read (tests use it with fixtures);
// `readCommitFacts` reads them from a clone's git objects at a full commit hash.
import path from "node:path";
import type { ComposeServiceFact, FileSignals, ManifestFact, RepositoryFacts } from "../../domain/c4/types.js";
import { isJavaConfig, isJavaSource, readJava } from "./javaFacts.js";
import { listTree, readBlobs, type TreeEntry } from "./gitTree.js";
import { SourceIndex, fileSignals } from "./sourceSignals.js";

const p = path.posix;
export const LIMITS = { sourceFiles: 8000, fileBytes: 400_000, totalBytes: 48_000_000, manifests: 200, javaConfigs: 1000 };

const SOURCE = /\.(m?[jt]sx?|c[jt]s)$/;
const isSource = (f: string) => SOURCE.test(f) && !/\.d\.[cm]?ts$/.test(f) && !/\.min\.js$/.test(f);
const isManifest = (f: string) => p.basename(f) === "package.json";
const isConfig = (f: string) => /^(tsconfig[^/]*|jsconfig)\.json$/.test(p.basename(f));
const isCompose = (f: string) => /^(docker-)?compose[^/]*\.ya?ml$/.test(p.basename(f));
const isHtml = (f: string) => p.basename(f) === "index.html" && f.split("/").length <= 4;
const isPrisma = (f: string) => f.endsWith(".prisma");

/** Which tree entries are read, and why the rest is not. */
export function selectFiles(entries: TreeEntry[]): { read: string[]; limitations: string[] } {
  const limitations: string[] = [];
  const read: string[] = [];
  let bytes = 0, sources = 0, tooLarge = 0, overCount = 0, manifests = 0;
  // Java files have limits of their own: they never take the place of the others.
  let javaBytes = 0, javaSources = 0, javaBuilds = 0;
  for (const e of entries) {
    if (isJavaSource(e.path) || isJavaConfig(e.path)) {
      const java = isJavaSource(e.path);
      if (e.size > LIMITS.fileBytes) { tooLarge++; continue; }
      if (!java && ++javaBuilds > LIMITS.javaConfigs) continue;
      if (java && (javaSources >= LIMITS.sourceFiles || javaBytes + e.size > LIMITS.totalBytes)) { overCount++; continue; }
      if (java) { javaSources++; javaBytes += e.size; }
      read.push(e.path);
      continue;
    }
    const source = isSource(e.path);
    if (!source && !isManifest(e.path) && !isConfig(e.path) && !isCompose(e.path) && !isHtml(e.path) && !isPrisma(e.path)) continue;
    if (e.size > LIMITS.fileBytes) { tooLarge++; continue; }
    if (isManifest(e.path) && ++manifests > LIMITS.manifests) continue;
    if (source && (sources >= LIMITS.sourceFiles || bytes + e.size > LIMITS.totalBytes)) { overCount++; continue; }
    if (source) sources++;
    bytes += e.size;
    read.push(e.path);
  }
  if (tooLarge) limitations.push(`files-too-large (${tooLarge} over ${LIMITS.fileBytes} bytes not read)`);
  if (overCount) limitations.push(`source-limit (${overCount} source files over the limit of ${LIMITS.sourceFiles} files / ${LIMITS.totalBytes} bytes not read)`);
  if (manifests > LIMITS.manifests) limitations.push(`manifest-limit (${manifests - LIMITS.manifests} manifests not read)`);
  if (javaBuilds > LIMITS.javaConfigs) limitations.push(`manifest-limit (${javaBuilds - LIMITS.javaConfigs} Java build and configuration files not read)`);
  return { read, limitations };
}

/** A package.json as the analysis reads it; null when it is not valid JSON. */
export function readManifest(file: string, text: string): ManifestFact | null {
  let json: Record<string, unknown>;
  try { json = JSON.parse(text) as Record<string, unknown>; } catch { return null; }
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const names = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v as object).sort() : []);
  const lines: Record<string, number> = {};
  text.split(/\r?\n/).forEach((l, i) => { const m = l.match(/^\s*"([^"]+)"\s*:/); if (m && lines[m[1]] === undefined) lines[m[1]] = i + 1; });
  const scripts = json.scripts && typeof json.scripts === "object" ? Object.fromEntries(Object.entries(json.scripts as object).filter(([, v]) => typeof v === "string")) as Record<string, string> : {};
  const workspaces = Array.isArray(json.workspaces) ? json.workspaces : json.workspaces && typeof json.workspaces === "object" && Array.isArray((json.workspaces as { packages?: unknown }).packages) ? (json.workspaces as { packages: unknown[] }).packages : [];
  const dir = p.dirname(file) === "." ? "" : p.dirname(file);
  return {
    path: file, dir,
    ...(typeof json.name === "string" ? { name: json.name } : {}),
    ...(typeof json.description === "string" && json.description.trim() ? { description: json.description.trim().slice(0, 240) } : {}),
    dependencies: names(json.dependencies), devDependencies: [...names(json.devDependencies), ...names(json.peerDependencies)].sort(),
    scripts, ...(typeof json.main === "string" ? { main: json.main } : {}),
    publishes: !!(json.exports || json.types || json.typings || json.bin),
    workspaces: workspaces.filter((w): w is string => typeof w === "string"),
    lines,
  };
}

/** Services of a compose file, read line by line (name, image, build); anchors and includes are not followed. */
export function readCompose(file: string, text: string): ComposeServiceFact[] {
  const out: ComposeServiceFact[] = [];
  const lines = text.split(/\r?\n/);
  let inServices = false, indent = -1, current: ComposeServiceFact | null = null, list: "ports" | "expose" | null = null;
  lines.forEach((raw, i) => {
    if (!raw.trim() || raw.trim().startsWith("#")) return;
    const lead = raw.length - raw.trimStart().length;
    if (lead === 0) { inServices = /^services\s*:/.test(raw); current = null; indent = -1; return; }
    if (!inServices) return;
    // Items of a service's ports / expose list: "9000:3001", "127.0.0.1:9000:3001/tcp", "3001", 3001.
    const item = raw.trim().match(/^-\s*["']?([^"'#\s]+)["']?/);
    if (item && current && list && lead > indent) {
      const parts = item[1].replace(/\/(tcp|udp)$/, "").split(":");
      const target = Number(parts[parts.length - 1]);
      const published = parts.length > 1 ? Number(parts[parts.length - 2]) : undefined;
      if (Number.isInteger(target) && target > 0) {
        if (list === "expose") (current.expose ??= []).push(target);
        else (current.ports ??= []).push({ target, ...(published && Number.isInteger(published) ? { published } : {}) });
      }
      return;
    }
    const key = raw.trim().match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (!key) return;
    if (current && lead > indent) list = key[1] === "ports" || key[1] === "expose" ? key[1] : (key[1] === "target" || key[1] === "published" ? list : null);
    if (indent < 0 || lead === indent) {
      indent = lead;
      list = null;
      current = { file, name: key[1], line: i + 1 };
      out.push(current);
    } else if (current && lead > indent) {
      const value = key[2].replace(/^["']|["']$/g, "").trim();
      if (key[1] === "image" && value) current.image = value;
      if (key[1] === "build") current.build = value || ".";
      if (key[1] === "context" && value && current.build === ".") current.build = value; // build: { context: ./api }
    }
  });
  return out;
}

/** Facts from texts already read. `paths`: every path of the tree considered; `texts`: the files read, by path. */
export function factsFromTexts(paths: string[], texts: Map<string, string>, limitations: string[] = []): { facts: RepositoryFacts; index: SourceIndex } {
  const manifests: ManifestFact[] = [];
  const compose: ComposeServiceFact[] = [];
  const configs = new Map<string, string>();
  const sources = new Map<string, string>();
  const htmlEntries: RepositoryFacts["htmlEntries"] = [];
  const prismaProviders: RepositoryFacts["prismaProviders"] = [];
  const notes = [...limitations];
  for (const [file, text] of texts) {
    if (isManifest(file)) { const m = readManifest(file, text); if (m) manifests.push(m); else notes.push(`manifest-unreadable: ${file}`); }
    else if (isConfig(file)) configs.set(file, text);
    else if (isCompose(file)) compose.push(...readCompose(file, text));
    else if (isHtml(file)) {
      const lines = text.split(/\r?\n/);
      lines.forEach((l, i) => { const m = l.match(/<script[^>]*type=["']module["'][^>]*src=["']([^"']+)["']/i) ?? l.match(/<script[^>]*src=["']([^"']+)["'][^>]*type=["']module["']/i); if (m) htmlEntries.push({ file, script: m[1], line: i + 1 }); });
    } else if (isPrisma(file)) {
      text.split(/\r?\n/).forEach((l, i) => { const m = l.match(/^\s*provider\s*=\s*"([a-z]+)"/); if (m && m[1] !== "prisma-client-js") prismaProviders.push({ file, provider: m[1], line: i + 1 }); });
    } else if (isSource(file)) sources.set(file, text);
  }
  const all = new Set(paths);
  const index = new SourceIndex(sources, configs, all);
  const signals = new Map<string, FileSignals>();
  for (const mod of index.mods.values()) signals.set(mod.file, fileSignals(index, mod));
  const java = readJava(texts, notes);
  if (java) {
    for (const [file, s] of java.signals) { signals.set(file, s); index.javaTexts.set(file, texts.get(file)!); }
  }
  const dockerfiles = paths.filter(f => /(^|\/)Dockerfile[^/]*$/.test(f)).map(f => (p.dirname(f) === "." ? "" : p.dirname(f)));
  return {
    facts: { files: [...paths].sort(), manifests: manifests.sort((a, b) => a.dir.localeCompare(b.dir)), compose, dockerfiles, htmlEntries, signals, prismaProviders, ...(java ? { java: java.java } : {}), limitations: notes },
    index,
  };
}

/** Facts of the commit `fullHash` in the clone at `dir`, read from git objects. */
export async function readCommitFacts(dir: string, fullHash: string): Promise<{ facts: RepositoryFacts; index: SourceIndex }> {
  const entries = await listTree(dir, fullHash);
  const { read, limitations } = selectFiles(entries);
  const texts = await readBlobs(dir, fullHash, read);
  return factsFromTexts(entries.map(e => e.path), texts, limitations);
}
