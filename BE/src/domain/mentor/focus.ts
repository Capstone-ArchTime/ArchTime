// The FOCUS block of the mentor's PROJECT DATA: what the user was looking at when they asked (a component, a file or a
// dependency between two components on the architecture map), described from the mined snapshot alone. Pure and
// deterministic; the product's mentor adds it to the context only when a question comes with a focus, so the research
// path (scripts/rq2.ts) and every question without one see the same context as before.

import { BadRequestError } from "../../shared/errors/AppError.js";

export type FocusKind = "component" | "file" | "dependency";
/** Something of the workspace that is not on the map: a step of the asker's learning path, a Jira issue, a conformance finding. */
export type WorkFocusKind = "learning" | "jira" | "finding";
/** One end of a focus: an id on the map, its name as the page shows it, and (for a component) its files. */
export interface FocusPart { id: string; name?: string; files?: string[] }
export interface ElementFocus extends FocusPart { kind: FocusKind; to?: FocusPart; snapshotId?: string }
/**
 * `id`: the step's id (with the assigned path's id in `pathId`), the issue key, or the finding's id. See workFocus.ts.
 * `fileId`: the learning document that is open; then `id` may be empty and the server finds the step. `scope` "path": the
 * person asked for every document of the path; without it only the open one is read.
 */
export interface WorkFocus { kind: WorkFocusKind; id: string; name?: string; pathId?: string; fileId?: string; scope?: "path" }
export type ChatFocus = ElementFocus | WorkFocus;

const WORK_KINDS: readonly unknown[] = ["learning", "jira", "finding"];
export const isWorkFocus = (focus: ChatFocus): focus is WorkFocus => WORK_KINDS.includes(focus.kind);

export const FOCUS_LIMITS = { id: 500, name: 120, files: 400, listed: 15, commits: 5, decisions: 5, imports: 15 } as const;

const text = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return t ? t.slice(0, max) : undefined;
};

function part(raw: unknown, where: string): FocusPart {
  const r = (raw ?? {}) as Record<string, unknown>;
  const id = text(r.id, FOCUS_LIMITS.id);
  if (!id) throw new BadRequestError(`${where}.id is required.`);
  const files = Array.isArray(r.files)
    ? [...new Set(r.files.map(f => text(f, FOCUS_LIMITS.id)).filter((f): f is string => !!f))].slice(0, FOCUS_LIMITS.files)
    : undefined;
  const name = text(r.name, FOCUS_LIMITS.name);
  return { id, ...(name ? { name } : {}), ...(files?.length ? { files } : {}) };
}

/** The focus of a chat request, or null when there is none. A focus that is present but malformed is refused. */
export function parseFocus(raw: unknown): ChatFocus | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) throw new BadRequestError("focus must be an object.");
  const r = raw as Record<string, unknown>;
  if (WORK_KINDS.includes(r.kind)) {
    const kind = r.kind as WorkFocusKind;
    const fileId = kind === "learning" ? text(r.fileId, FOCUS_LIMITS.id) : undefined;
    if (kind === "learning" && r.fileId !== undefined && !fileId) throw new BadRequestError("focus.fileId is not valid.");
    if (kind === "learning" && r.scope !== undefined && r.scope !== "path") throw new BadRequestError('focus.scope can only be "path".');
    const name = text(r.name, FOCUS_LIMITS.name);
    const id = fileId ? text(r.id, FOCUS_LIMITS.id) ?? "" : part(r, "focus").id;
    if (kind !== "learning") return { kind, id: kind === "jira" ? id.toUpperCase() : id, ...(name ? { name } : {}) };
    const pathId = text(r.pathId, FOCUS_LIMITS.id);
    if (!pathId) throw new BadRequestError("focus.pathId is required for a learning step.");
    return { kind, id, ...(name ? { name } : {}), pathId, ...(fileId ? { fileId } : {}), ...(r.scope === "path" ? { scope: "path" as const } : {}) };
  }
  if (r.kind !== "component" && r.kind !== "file" && r.kind !== "dependency") throw new BadRequestError("focus.kind must be component, file, dependency, learning, jira or finding.");
  const base = part(r, "focus");
  const snapshotId = typeof r.snapshotId === "string" && /^[0-9a-f]{24}$/i.test(r.snapshotId) ? r.snapshotId : undefined;
  const to = r.kind === "dependency" ? part(r.to, "focus.to") : undefined;
  return { kind: r.kind, ...base, ...(to ? { to } : {}), ...(snapshotId ? { snapshotId } : {}) };
}

/** The snapshot the user is viewing, or null when none is given. A malformed id is refused, never read as "the newest". */
export function parseSnapshotId(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === "") return null;
  if (typeof raw !== "string" || !/^[0-9a-f]{24}$/i.test(raw)) throw new BadRequestError("snapshotId is not valid.");
  return raw.toLowerCase();
}

/** Bytes of file paths kept with a saved question, per end of the focus, so a full conversation stays one small document. */
const STORED_FILE_BYTES = 40_000;

/** A focus as it is kept with the question it came with. */
export function focusToStore(focus: ChatFocus, name?: string): ChatFocus {
  if (isWorkFocus(focus)) return { ...focus, ...(focus.name || !name ? {} : { name: name.slice(0, FOCUS_LIMITS.name) }) };
  const trim = <T extends FocusPart>(p: T): T => {
    if (!p.files) return p;
    let left = STORED_FILE_BYTES;
    return { ...p, files: p.files.filter(f => (left -= Buffer.byteLength(f)) >= 0) };
  };
  return { ...trim(focus), ...(focus.to ? { to: trim(focus.to) } : {}) };
}

/** A grouping stored for the snapshot (ArchitectureMapping): its components with their files. */
export interface FocusComponent { id: string; name: string; role?: string; description?: string; memberIds: string[] }
export interface FocusDecision { number: number; title: string; status: string; componentIds: string[] }
/** A canonical-map component (Workspace.diagram), which ADRs point at. */
export interface FocusDiagramComponent { id: string; name: string; pathPrefixes?: string[] }
export interface FocusCommit { hash: string; date: Date | string; title?: string; files: string[] }

export interface FocusInput {
  focus: ElementFocus;
  snapshot: { hash: string };
  /** Source files of the snapshot and the imports between them (fileDependencies). */
  files: string[];
  edges: { source: string; target: string }[];
  components: FocusComponent[];
  diagram: FocusDiagramComponent[];
  decisions: FocusDecision[];
  /** Commits that changed any of the focus's files, newest first. */
  commits: FocusCommit[];
  /** The commits are the mined ones only: the block says so, as a commit that was not mined can be the last change. */
  minedOnly?: boolean;
}

export interface FocusContext {
  text: string;
  /** The files the block is about, for the caller's commit lookup. */
  files: string[];
  found: boolean;
}

const short = (h: string) => String(h ?? "").trim().toLowerCase().slice(0, 7);
const day = (v: Date | string) => { const d = new Date(v); return Number.isNaN(d.getTime()) ? "unknown date" : d.toISOString().slice(0, 10); };
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const listed = (items: string[], max: number = FOCUS_LIMITS.listed) =>
  items.length > max ? `${items.slice(0, max).join(", ")} (and ${items.length - max} more)` : items.join(", ");

/**
 * The files of one end of the focus: a component's files from the stored grouping (by id), else the files the page sent,
 * else the file itself. Only files of the snapshot count, so a page cannot bring in a path that was not mined.
 */
export function focusFiles(p: FocusPart, kind: "component" | "file", input: Pick<FocusInput, "files" | "components">): { files: string[]; component: FocusComponent | null } {
  const known = new Set(input.files);
  if (kind === "file") return { files: known.has(p.id) ? [p.id] : [], component: null };
  const component = input.components.find(c => c.id === p.id) ?? null;
  const candidates = component ? component.memberIds : p.files ?? [];
  return { files: candidates.filter(f => known.has(f)), component };
}

/** The components of the map that `files` import (outgoing) or are imported by (incoming), largest first. */
function neighbours(files: Set<string>, input: FocusInput, outgoing: boolean): string[] {
  const owner = new Map<string, string>();
  for (const c of input.components) for (const f of c.memberIds) owner.set(f, c.name);
  const counts = new Map<string, number>();
  for (const e of input.edges) {
    const [from, to] = outgoing ? [e.source, e.target] : [e.target, e.source];
    if (!files.has(from) || files.has(to)) continue;
    const name = owner.get(to) ?? to;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([name, n]) => `${name} (${plural(n, "import")})`);
}

function decisionsFor(files: string[], input: FocusInput): string[] {
  if (!input.diagram.length || !input.decisions.length) return [];
  const ids = new Set<string>();
  for (const f of files) {
    let best: { id: string; length: number } | null = null;
    for (const c of input.diagram) for (const prefix of c.pathPrefixes ?? []) {
      if (prefix && (f === prefix || f.startsWith(`${prefix}/`)) && (!best || prefix.length > best.length)) best = { id: c.id, length: prefix.length };
    }
    if (best) ids.add(best.id);
  }
  return input.decisions
    .filter(d => d.componentIds.some(id => ids.has(id)))
    .sort((a, b) => b.number - a.number)
    .slice(0, FOCUS_LIMITS.decisions)
    .map(d => `ADR-${d.number} "${d.title}" (${d.status})`);
}

function commitLines(files: string[], input: FocusInput): string[] {
  const set = new Set(files);
  return input.commits
    .filter(c => c.files.some(f => set.has(f)))
    .slice(0, FOCUS_LIMITS.commits)
    .map(c => `\`${short(c.hash)}\` ${day(c.date)}${c.title ? ` "${c.title.split("\n")[0].slice(0, 100)}"` : ""} (changed ${c.files.filter(f => set.has(f)).length} of these files)`);
}

/** The FOCUS block for the mentor's PROJECT DATA. Names written by the AI are marked as generated. */
export function focusContext(input: FocusInput): FocusContext {
  const { focus } = input;
  const which = input.minedOnly ? " (mined commits only)" : "";
  const at = `snapshot \`${short(input.snapshot.hash)}\``;
  const lines: string[] = ["FOCUS (the user asked while looking at this element of the architecture map)"];

  if (focus.kind === "dependency") {
    const from = focusFiles(focus, "component", input);
    const to = focusFiles(focus.to!, "component", input);
    const fromName = from.component?.name ?? focus.name ?? focus.id;
    const toName = to.component?.name ?? focus.to!.name ?? focus.to!.id;
    lines.push(`Kind: dependency, at ${at}`, `From: ${fromName}`, `To: ${toName}`);
    if (!from.files.length || !to.files.length) {
      lines.push("Not found: one end has no file in this snapshot.");
      return { text: lines.join("\n"), files: [], found: false };
    }
    const targets = new Set(to.files);
    const imports = input.edges.filter(e => from.files.includes(e.source) && targets.has(e.target));
    lines.push(`Imports from ${fromName} to ${toName}: ${imports.length}`);
    if (imports.length) lines.push(`Examples: ${listed(imports.map(e => `${e.source} -> ${e.target}`), FOCUS_LIMITS.imports)}`);
    const back = input.edges.filter(e => targets.has(e.source) && from.files.includes(e.target)).length;
    lines.push(`Imports the other way (${toName} to ${fromName}): ${back}`);
    const files = [...new Set([...imports.map(e => e.source), ...imports.map(e => e.target)])];
    const commits = commitLines(files, input);
    if (commits.length) lines.push(`Recent commits that changed these files${which}:`, ...commits.map(c => `- ${c}`));
    return { text: lines.join("\n"), files, found: true };
  }

  const kind = focus.kind;
  const { files, component } = focusFiles(focus, kind, input);
  const name = kind === "file" ? focus.id : component?.name ?? focus.name ?? focus.id;
  lines.push(`Kind: ${kind}, at ${at}`, `Name: ${name}${component && kind === "component" ? " (name generated by the grouping)" : ""}`);
  if (!files.length) {
    lines.push(`Not found: this ${kind} has no source file in this snapshot.`);
    return { text: lines.join("\n"), files: [], found: false };
  }
  const set = new Set(files);
  if (kind === "file") {
    const owner = input.components.find(c => c.memberIds.includes(focus.id));
    if (owner) lines.push(`Component: ${owner.name}`);
    const imports = input.edges.filter(e => e.source === focus.id).map(e => e.target);
    const importedBy = input.edges.filter(e => e.target === focus.id).map(e => e.source);
    lines.push(`Imports (${imports.length}): ${listed(imports) || "none"}`);
    lines.push(`Imported by (${importedBy.length}): ${listed(importedBy) || "none"}`);
  } else {
    if (component?.role) lines.push(`Role (generated): ${component.role}`);
    if (component?.description) lines.push(`Description (generated): ${component.description.slice(0, 300)}`);
    const fanIn = new Map<string, number>();
    for (const e of input.edges) if (set.has(e.target) && !set.has(e.source)) fanIn.set(e.target, (fanIn.get(e.target) ?? 0) + 1);
    const ranked = [...files].sort((a, b) => (fanIn.get(b) ?? 0) - (fanIn.get(a) ?? 0) || (a < b ? -1 : 1));
    lines.push(`Files (${files.length}, most imported first): ${listed(ranked)}`);
    lines.push(`Depends on: ${listed(neighbours(set, input, true)) || "nothing outside it"}`);
    lines.push(`Used by: ${listed(neighbours(set, input, false)) || "nothing outside it"}`);
  }
  const decisions = decisionsFor(files, input);
  if (decisions.length) lines.push(`Design decisions about it: ${decisions.join("; ")}`);
  const commits = commitLines(files, input);
  lines.push(`Recent commits that changed it${which}:${commits.length ? "" : " none recorded"}`);
  lines.push(...commits.map(c => `- ${c}`));
  return { text: lines.join("\n"), files, found: true };
}
