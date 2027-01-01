// The PDF preview of a learning document. A PDF is shown as it is; Word and PowerPoint files are converted on this computer by
// LibreOffice, without a window, without macros and without a network. Nothing is sent to another service.
import { execFileSync, fork, spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { cp, mkdir, open, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Readable } from "node:stream";
import type { UploadedMaterialType } from "../../domain/onboarding/materialFile.js";
import { ReasonedError, UnprocessableEntityError } from "../../shared/errors/AppError.js";
import type { PreviewIndex } from "./documentSources.js";
import { heavyWork, type HeavyWork } from "./heavyWork.js";

type OfficeType = Exclude<UploadedMaterialType, "pdf">;
export interface PreviewOptions { dir: string; converter: () => string | null; timeoutMs: number; maxBytes: number; maxAgeMs: number; /** LibreOffice at the same time; absent: 1. */ running?: number; /** What must not work beside it; absent: that of the server. */ heavy?: HeavyWork }

/** Part of the cache key: raise it when the conversion changes. */
const VERSION = 1;
const WAITING = 8;
const whole = (value: string | undefined, fallback: number, least: number, most: number) => { const n = Number(value); return value?.trim() && Number.isInteger(n) && n >= least ? Math.min(n, most) : fallback; };
/**
 * One conversion at a time unless the server says otherwise: LibreOffice takes some 200 to 300 MB, and two beside the
 * server do not fit in the 512 MB of a small instance.
 */
export const previewsAtOnce = (env: NodeJS.ProcessEnv = process.env) => whole(env.ARCHTIME_PREVIEW_CONCURRENCY, 1, 1, 4);
/** Memory for reading a file or its preview, in MB. */
export const previewHeapMb = (env: NodeJS.ProcessEnv = process.env) => whole(env.ARCHTIME_PREVIEW_HEAP_MB, 256, 64, 2048);
const JOB_LEFTOVER_MS = 60 * 60_000;

/** ARCHTIME_SOFFICE, else the portable copy of this user, else an installed LibreOffice. */
export function findConverter(env: NodeJS.ProcessEnv = process.env): string | null {
  if (env.ARCHTIME_SOFFICE) return existsSync(env.ARCHTIME_SOFFICE) ? env.ARCHTIME_SOFFICE : null;
  const windows = process.platform === "win32", program = windows ? "program/soffice.com" : "program/soffice";
  const own = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, "ArchTime") : "";
  let portable: string[] = [];
  try { portable = own ? readdirSync(own).filter(name => /^libreoffice-[\d.]+$/i.test(name)).sort((a, b) => b.localeCompare(a, "en", { numeric: true })).map(name => path.join(own, name, program)) : []; } catch { /* no portable copy */ }
  const installed = windows
    ? [env.ProgramFiles, env["ProgramFiles(x86)"]].flatMap(root => root ? [path.join(root, "LibreOffice", program)] : [])
    : ["/usr/bin/soffice", "/usr/lib/libreoffice/program/soffice", "/opt/libreoffice/program/soffice", "/Applications/LibreOffice.app/Contents/MacOS/soffice"];
  return [...portable, ...installed].find(file => existsSync(file)) ?? null;
}

const unavailable = (message: string, reason: "no_converter" | "timeout" | "busy") => new ReasonedError(503, "SERVICE_UNAVAILABLE", message, reason);
const failed = () => new UnprocessableEntityError("This document could not be converted for preview. It may be damaged or protected by a password. You can still download it.");

/** Settings of the throwaway profile: no macros, no active content, no linked files, and a proxy that leads nowhere. */
const setting = (at: string, name: string, type: string, value: string) => `<item oor:path="/org.openoffice.${at}"><prop oor:name="${name}" oor:op="fuse" oor:type="xs:${type}"><value>${value}</value></prop></item>`;
const PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${[
  setting("Office.Common/Security/Scripting", "DisableMacrosExecution", "boolean", "true"),
  setting("Office.Common/Security/Scripting", "MacroSecurityLevel", "int", "3"),
  setting("Office.Common/Security/Scripting", "BlockUntrustedRefererLinks", "boolean", "true"),
  setting("Office.Common/Security/Scripting", "DisableActiveContent", "boolean", "true"),
  setting("Inet/Settings", "ooInetProxyType", "int", "1"),
  ...["HTTP", "HTTPS"].flatMap(p => [setting("Inet/Settings", `ooInet${p}ProxyName`, "string", "127.0.0.1"), setting("Inet/Settings", `ooInet${p}ProxyPort`, "int", "9")]),
].join("")}</oor:items>`;

const EXPORT: Record<OfficeType, string> = {
  docx: 'pdf:writer_pdf_Export:{"ReduceImageResolution":{"type":"boolean","value":"false"},"Quality":{"type":"long","value":"92"}}',
  pptx: 'pdf:impress_pdf_Export:{"ExportHiddenSlides":{"type":"boolean","value":"true"},"ReduceImageResolution":{"type":"boolean","value":"false"},"Quality":{"type":"long","value":"92"}}',
};

async function newProfile(job: string) {
  await mkdir(path.join(job, "profile", "user"), { recursive: true });
  await writeFile(path.join(job, "profile", "user", "registrymodifications.xcu"), PROFILE);
}

const children = new Set<number>();
function kill(pid: number | undefined) {
  if (!pid) return;
  try {
    // soffice starts a second process that does the work: end both.
    if (process.platform === "win32") execFileSync(path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe"), ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else process.kill(-pid, "SIGKILL");
  } catch { /* already gone */ }
}
process.once("exit", () => { for (const pid of children) kill(pid); });

function convert(converter: string, type: OfficeType | "txt", job: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(converter, [
      `-env:UserInstallation=${pathToFileURL(path.join(job, "profile")).href}`, "--headless", "--invisible", "--nologo", "--nodefault", "--norestore", "--nolockcheck",
      "--convert-to", type === "txt" ? "pdf" : EXPORT[type], "--outdir", path.join(job, "out"), path.join(job, `in.${type}`),
    ], {
      cwd: job, windowsHide: true, stdio: "ignore", detached: process.platform !== "win32",
      // None of the server's own settings, which hold its secrets.
      env: { SystemRoot: process.env.SystemRoot, PATH: process.platform === "win32" ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32") : "/usr/bin:/bin", TEMP: job, TMP: job, TMPDIR: job, HOME: job, USERPROFILE: job, APPDATA: job, LOCALAPPDATA: job },
    });
    if (child.pid) children.add(child.pid);
    let late = false;
    const timer = setTimeout(() => { late = true; kill(child.pid); }, timeoutMs);
    child.once("error", () => { clearTimeout(timer); if (child.pid) children.delete(child.pid); reject(unavailable("Document preview is not available on this server. You can still download the document.", "no_converter")); });
    child.once("exit", code => {
      clearTimeout(timer);
      if (child.pid) children.delete(child.pid);
      if (late) reject(unavailable("Converting this document took too long. You can still download it.", "timeout"));
      else if (code) reject(failed());
      else resolve();
    });
  });
}

function worker<T>(kind: "inspect" | "index", file: string, timeoutMs: number): Promise<T> {
  const source = import.meta.url.endsWith(".ts");
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL(source ? "./previewWorker.ts" : "./previewWorker.js", import.meta.url)), [], {
      execArgv: [`--max-old-space-size=${previewHeapMb()}`, ...(source ? ["--import", "tsx"] : [])], serialization: "advanced", stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP },
    });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("exit", () => { clearTimeout(timer); reject(failed()); });
    child.once("message", (answer: { ok: boolean; value?: T; unsafe?: boolean }) => {
      if (answer.ok) resolve(answer.value as T);
      else reject(answer.unsafe ? new UnprocessableEntityError("This document has macros, embedded objects, or content linked from elsewhere, so it is not opened for preview. You can still download it.") : failed());
    });
    child.send({ kind, path: file }, error => { if (error) reject(error); });
  });
}

export const previewKey = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/**
 * Converted files are kept by the content they were made from, so one is never shown for another document. Whoever asks is
 * checked by the caller, every time, before anything is looked up here.
 */
export class MaterialPreviews {
  private readonly jobs = new Map<string, Promise<string>>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private readonly indexes = new Map<string, PreviewIndex>();
  private swept = false;
  private profile?: Promise<string | null>;

  constructor(private readonly options: PreviewOptions) { this.heavy = options.heavy ?? heavyWork; }
  private readonly heavy: HeavyWork;

  private file(key: string, ending: "pdf" | "json") { return path.join(this.options.dir, `v${VERSION}-${key}.${ending}`); }

  /** The preview as a file ready to send. Two people asking for the same document wait for one conversion. */
  async open(type: OfficeType, bytes: Buffer): Promise<{ size: number; stream: Readable }> {
    const file = await this.ready(type, previewKey(bytes), bytes);
    const handle = await open(file, "r");
    const { size } = await handle.stat();
    await utimes(file, new Date(), new Date()).catch(() => {});
    return { size, stream: createReadStream("", { fd: handle }) };
  }

  private checked?: { until: number; result: Promise<"ready" | "failed"> };
  /** Whether Word and PowerPoint files can be previewed here, proved by converting an empty text. Asked at most every ten minutes. */
  check(): Promise<"ready" | "missing" | "failed" | "checking"> {
    const converter = this.options.converter();
    if (!converter) return Promise.resolve("missing");
    // A small server that mines has no room for the try: it is made when mining is done. Nothing is known to be wrong.
    if ((!this.checked || Date.now() > this.checked.until) && !this.heavy.mayConvert()) return Promise.resolve("checking");
    if (!this.checked || Date.now() > this.checked.until) {
      // The place is taken in the same breath as it was asked for, so that no mining job starts while the folder is swept.
      const ended = this.heavy.begin("conversion");
      const now: { until: number; result: Promise<"ready" | "failed"> } = { until: Date.now() + 10 * 60_000, result: this.sweep().then(() => this.tryConverter(converter)).then(ok => ok ? "ready" as const : "failed" as const, () => "failed" as const).finally(ended) };
      // A busy moment can fail the try: it is made again soon, and not remembered like a success.
      void now.result.then(result => { if (result === "failed") now.until = Date.now() + 60_000; });
      this.checked = now;
    }
    return this.checked.result;
  }

  /** Waits for a place among the conversions. Whoever gets one gives it back with `leave`. */
  private async enter(): Promise<void> {
    if (this.running >= (this.options.running ?? 1)) await new Promise<void>(resolve => this.waiting.push(resolve));
    else this.running++;
  }
  private leave(): void {
    const next = this.waiting.shift();
    if (next) next(); else this.running--;
  }

  /** In line with the documents: a probe must not start a second LibreOffice beside the one a reader waits for. */
  private async tryConverter(converter: string): Promise<boolean> {
    if (this.waiting.length >= WAITING) return false;
    await this.enter();
    try { return await this.convertsText(converter); } finally { this.leave(); }
  }

  private async convertsText(converter: string): Promise<boolean> {
    const job = path.join(this.options.dir, "jobs", randomUUID());
    try {
      await newProfile(job);
      await writeFile(path.join(job, "in.txt"), " ");
      await convert(converter, "txt", job, 60_000);
      return (await readFile(path.join(job, "out", "in.pdf"))).subarray(0, 5).toString("latin1") === "%PDF-";
    } finally { await rm(job, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); }
  }

  /** Starts a conversion nobody waits for, so that the first reader does not have to. */
  warm(type: UploadedMaterialType, bytes: Buffer): void {
    if (type === "pdf" || process.env.ARCHTIME_PREVIEW_WARM === "0" || !this.options.converter()) return;
    this.ready(type, previewKey(bytes), bytes).catch(() => { /* told to the person who opens it */ });
  }

  /** Where text and pictures are in a preview that exists already; never converts, because an answer is waiting for it. */
  async index(key: string): Promise<PreviewIndex | null> {
    const known = this.indexes.get(key);
    if (known) return known;
    try {
      const index = JSON.parse(await readFile(this.file(key, "json"), "utf8")) as PreviewIndex;
      if (this.indexes.size >= 8) this.indexes.delete(this.indexes.keys().next().value!);
      this.indexes.set(key, index);
      return index;
    } catch { return null; }
  }

  private async ready(type: OfficeType, key: string, bytes: Buffer): Promise<string> {
    const file = this.file(key, "pdf");
    if (await stat(file).then(s => s.size > 0, () => false)) return file;
    let job = this.jobs.get(key);
    if (!job) {
      if (this.waiting.length >= WAITING) throw unavailable("Too many documents are being prepared. Try again in a minute.", "busy");
      if (this.options.converter() && !this.heavy.mayConvert()) throw unavailable("This server is reading a repository and has no room for a preview right now. Try again in a few minutes. You can still download the document.", "busy");
      const ended = this.heavy.begin("conversion");
      job = this.make(type, key, bytes).finally(() => { this.jobs.delete(key); ended(); });
      this.jobs.set(key, job);
    }
    return job;
  }

  private async make(type: OfficeType, key: string, bytes: Buffer): Promise<string> {
    const converter = this.options.converter();
    if (!converter) throw unavailable("Document preview is not available on this server. You can still download the document.", "no_converter");
    await this.enter();
    const job = path.join(this.options.dir, "jobs", randomUUID());
    try {
      await this.sweep();
      await mkdir(job);
      const input = path.join(job, `in.${type}`), output = path.join(job, "out", "in.pdf");
      await writeFile(input, bytes);
      await worker<void>("inspect", input, 30_000);
      const clean = await (this.profile ??= this.cleanProfile(converter));
      if (clean) await cp(clean, path.join(job, "profile"), { recursive: true }); else await newProfile(job);
      await convert(converter, type, job, this.options.timeoutMs);
      const made = await readFile(output).catch(() => null);
      if (!made?.length || made.subarray(0, 5).toString("latin1") !== "%PDF-") throw failed();
      // Without the index the preview still opens; only the page of a quote is then left for the reader to find.
      const index = await worker<PreviewIndex>("index", output, 90_000).catch(() => null);
      if (index) { await writeFile(path.join(job, "index.json"), JSON.stringify(index)); await rename(path.join(job, "index.json"), this.file(key, "json")); }
      await rename(output, this.file(key, "pdf"));
      return this.file(key, "pdf");
    } finally {
      this.leave();
      await rm(job, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
    }
  }

  /**
   * LibreOffice takes some ten seconds to set up a new profile. One is made from an empty text, once, and copied for every
   * document, so that none sees what another left. Null when it cannot be made: each document then sets up its own.
   */
  private async cleanProfile(converter: string): Promise<string | null> {
    const made = path.join(this.options.dir, `profile-${VERSION}-${createHash("sha256").update(converter + PROFILE).digest("hex").slice(0, 16)}`);
    if (existsSync(made)) return made;
    const job = path.join(this.options.dir, "jobs", randomUUID());
    try {
      await newProfile(job);
      await writeFile(path.join(job, "in.txt"), " ");
      await convert(converter, "txt", job, 60_000);
      await rename(path.join(job, "profile"), made).catch(error => { if (!existsSync(made)) throw error; });
      return made;
    } catch { return null; }
    finally { await rm(job, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {}); }
  }

  /** Forgets old previews and those over the size limit, least recently opened first, and what a stopped server left behind. */
  private async sweep(): Promise<void> {
    const { dir, maxAgeMs, maxBytes } = this.options, now = Date.now();
    await mkdir(path.join(dir, "jobs"), { recursive: true });
    if (!this.swept) {
      this.swept = true;
      for (const name of await readdir(path.join(dir, "jobs"))) {
        const left = path.join(dir, "jobs", name);
        if (await stat(left).then(s => now - s.mtimeMs > JOB_LEFTOVER_MS, () => false)) await rm(left, { recursive: true, force: true }).catch(() => {});
      }
    }
    const files = (await Promise.all((await readdir(dir)).filter(name => /^v\d+-[0-9a-f]{64}\.pdf$/.test(name)).map(async name => {
      const file = path.join(dir, name), info = await stat(file).catch(() => null);
      return info ? [{ file, size: info.size, at: info.mtimeMs }] : [];
    }))).flat().sort((a, b) => b.at - a.at);
    let total = 0;
    for (const { file, size, at } of files) {
      total += size;
      if (now - at <= maxAgeMs && total <= maxBytes) continue;
      await rm(file, { force: true }).catch(() => {});
      await rm(file.replace(/pdf$/, "json"), { force: true }).catch(() => {});
    }
  }
}

export const materialPreviews = new MaterialPreviews({
  dir: process.env.ARCHTIME_PREVIEW_DIR || path.join(tmpdir(), "archtime-previews"),
  converter: findConverter, timeoutMs: 180_000, maxBytes: 1_000_000_000, maxAgeMs: 7 * 24 * 60 * 60_000, running: previewsAtOnce(),
});
