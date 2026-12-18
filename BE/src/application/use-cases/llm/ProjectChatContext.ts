import { BadRequestError } from "../../../shared/errors/AppError.js";
import type { ChatCitationItem, ChatCitations } from "../../../domain/entities/ChatConversation.js";

export type { ChatCitationItem, ChatCitations };

export const CHAT_LIMITS = {
  maxMessages: 10,
  maxMessageChars: 4000,
  maxContextChars: 24_000,
  snapshots: 15,
  evidences: 25,
  nodes: 60,
  citedFiles: 8,
} as const;

export interface ChatTurn { role: "user" | "assistant"; content: string }

export interface ChatProject { name: string; description?: string; repoUrl: string }
export interface ChatSnapshot {
  hash: string; fullHash?: string; version?: string; title: string; author: string; date: Date | string;
  files: number; archChanges: number; depAdded: number; depRemoved: number;
}
export interface ChatEvidence {
  commit: string; changeTitle: string; type: string; date: Date | string; files: number; summary: string;
  depsAdded: number; depsRemoved: number; sourceFiles: string[];
  /** What the change covers (Evidence.scope): absent on older records. */
  scope?: "commit" | "merge" | "range"; rangeCommits?: number | null; baseHash?: string;
}

/** " [cumulative over 4 commits since abc1234]" for a range, " [merge]" for a merge; '' for one commit or an older record. */
function evidenceScopeText(e: ChatEvidence): string {
  if (e.scope === "range") return ` [cumulative over ${e.rangeCommits ?? "several"} commits${e.baseHash ? ` since ${e.baseHash.substring(0, 7)}` : ""}, not this commit alone]`;
  if (e.scope === "merge") return " [merge: what it brought in]";
  return "";
}
export interface ChatStructure { hash: string; title: string; nodeCount: number; edgeCount: number; nodes: { name: string; type: string }[] }
export interface ChatContextInput {
  project: ChatProject;
  snapshots: ChatSnapshot[]; snapshotTotal: number;
  evidences: ChatEvidence[]; evidenceTotal: number;
  structure: ChatStructure | null;
}

/** Validates what the browser sent and keeps the most recent turns, starting and ending with the user. */
export function parseChatMessages(input: unknown): ChatTurn[] {
  if (!Array.isArray(input) || input.length === 0) throw new BadRequestError("messages must be a non-empty array.");
  const turns: ChatTurn[] = [];
  for (const item of input) {
    const role = (item as { role?: unknown } | null)?.role;
    const content = (item as { content?: unknown } | null)?.content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") {
      throw new BadRequestError("Each message needs a role (user or assistant) and text content.");
    }
    const text = content.trim();
    if (!text) continue;
    if (text.length > CHAT_LIMITS.maxMessageChars) {
      throw new BadRequestError(`A message is longer than ${CHAT_LIMITS.maxMessageChars} characters.`);
    }
    turns.push({ role, content: text });
  }
  const recent = turns.slice(-CHAT_LIMITS.maxMessages);
  while (recent.length > 0 && recent[0].role !== "user") recent.shift();
  if (recent.length === 0 || recent[recent.length - 1].role !== "user") {
    throw new BadRequestError("The last message must come from the user.");
  }
  return recent;
}

const clip = (text: string, max: number) => {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};
const day = (value: Date | string) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "unknown date" : d.toISOString().slice(0, 10);
};
const isoDate = (value: Date | string) => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
};
export const shortHash = (hash: string) => String(hash ?? "").trim().toLowerCase().slice(0, 7);

/** The repository address without any credentials that may be embedded in it. */
function publicRepoUrl(repoUrl: string): string {
  try {
    const url = new URL(repoUrl);
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return clip(repoUrl, 200);
  }
}

/**
 * Versions of the mentor's PROJECT DATA (docs/rq2-protocol.md). 1.2: snapshots, evidence and the first file names of the
 * latest snapshot, cut at 24,000 characters. 1.3: snapshots and evidence (cut at 15,000 characters, the flag named
 * "dependency changes", no file-name list) followed by the ARCHITECTURE block (domain/mentor/architectureContext.ts).
 */
export type MentorContextVersion = "1.2" | "1.3";
export const MENTOR_CONTEXT_VERSION: MentorContextVersion = "1.3";
/** Character budget of the snapshot/evidence part in 1.3; the ARCHITECTURE block has its own (9,000). */
export const BASE_CONTEXT_CHARS_13 = 15_000;

/** Plain-text project data for the prompt. Never includes the project's access token. */
export function buildProjectContext(input: ChatContextInput, options: { version?: MentorContextVersion } = {}): { text: string; knownCommits: string[] } {
  const version = options.version ?? "1.2";
  const { project, snapshots, evidences } = input;
  // 1.3 replaces the list of file names by the folder summary of the ARCHITECTURE block.
  const structure = version === "1.3" ? null : input.structure;
  const changesLabel = version === "1.3" ? "dependency changes" : "architectural changes";
  const maxChars = version === "1.3" ? BASE_CONTEXT_CHARS_13 : CHAT_LIMITS.maxContextChars;
  const known = new Set<string>();
  const lines: string[] = [];

  lines.push(`PROJECT: ${clip(project.name, 120)}`);
  lines.push(`Repository: ${publicRepoUrl(project.repoUrl)}`);
  if (project.description) lines.push(`Description: ${clip(project.description, 400)}`);

  lines.push("", `SNAPSHOTS (newest first; showing ${snapshots.length} of ${input.snapshotTotal}):`);
  if (snapshots.length === 0) lines.push("- none recorded yet");
  for (const s of snapshots) {
    if (shortHash(s.hash)) known.add(shortHash(s.hash));
    const version = s.version ? ` ${clip(s.version, 30)}` : "";
    lines.push(`- \`${shortHash(s.hash)}\`${version} ${day(s.date)} "${clip(s.title, 120)}" by ${clip(s.author, 60)}: ${s.files} files, ${s.archChanges} ${changesLabel}, +${s.depAdded}/-${s.depRemoved} dependencies`);
  }

  lines.push("", `CHANGE EVIDENCE (newest first; showing ${evidences.length} of ${input.evidenceTotal}):`);
  if (evidences.length === 0) lines.push("- none recorded yet");
  for (const e of evidences) {
    if (shortHash(e.commit)) known.add(shortHash(e.commit));
    const files = (e.sourceFiles ?? []).slice(0, 6).map(f => clip(f, 80)).join(", ");
    lines.push(`- [${clip(e.type, 40)}] \`${shortHash(e.commit)}\`${evidenceScopeText(e)} ${day(e.date)} "${clip(e.changeTitle, 120)}": ${clip(e.summary, 300)} (${e.files} files, +${e.depsAdded}/-${e.depsRemoved} dependencies${files ? `; files: ${files}` : ""})`);
  }

  if (structure) {
    lines.push("", `LATEST STRUCTURE (snapshot \`${shortHash(structure.hash)}\` "${clip(structure.title, 80)}"): ${structure.nodeCount} nodes, ${structure.edgeCount} edges.`);
    const byType = new Map<string, string[]>();
    for (const n of structure.nodes.slice(0, CHAT_LIMITS.nodes)) {
      const list = byType.get(n.type || "node") ?? [];
      list.push(clip(n.name, 60));
      byType.set(n.type || "node", list);
    }
    for (const [type, names] of byType) lines.push(`- ${clip(type, 30)}: ${names.join(", ")}`);
    if (structure.nodeCount > CHAT_LIMITS.nodes) lines.push(`(${structure.nodeCount - CHAT_LIMITS.nodes} more nodes not listed)`);
  }

  let text = lines.join("\n");
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n(project data truncated)`;
  return { text, knownCommits: [...known] };
}

/** Commits the answer names that exist in the project data, with the size of the changes they belong to. */
export function citedEvidence(answer: string, evidences: ChatEvidence[], snapshots: ChatSnapshot[]): ChatCitations | null {
  const tokens = new Set((answer.toLowerCase().match(/\b[0-9a-f]{7,40}\b/g) ?? []));
  if (tokens.size === 0) return null;
  const matches = (hash: string) => {
    const full = String(hash ?? "").trim().toLowerCase();
    if (full.length < 7) return false;
    for (const token of tokens) if (full.startsWith(token) || token.startsWith(full)) return true;
    return false;
  };
  const commits = new Set<string>();
  const items = new Map<string, ChatCitationItem>();
  let files = 0, added = 0, removed = 0;
  const citedSnapshots = snapshots.filter(s => matches(s.fullHash || s.hash) || matches(s.hash));
  for (const s of citedSnapshots) commits.add(shortHash(s.hash));
  for (const e of evidences) {
    if (!matches(e.commit)) continue;
    const key = shortHash(e.commit);
    commits.add(key);
    if (items.has(key)) continue;
    files += e.files; added += e.depsAdded; removed += e.depsRemoved;
    const sourceFiles = e.sourceFiles ?? [];
    items.set(key, {
      commit: key, kind: "evidence", title: clip(e.changeTitle, 120), type: clip(e.type, 40), date: isoDate(e.date), summary: clip(e.summary, 300),
      files: e.files, dependencies: { added: e.depsAdded, removed: e.depsRemoved },
      sourceFiles: sourceFiles.slice(0, CHAT_LIMITS.citedFiles).map(f => clip(f, 160)), moreFiles: Math.max(0, sourceFiles.length - CHAT_LIMITS.citedFiles),
    });
  }
  for (const s of citedSnapshots) {
    const key = shortHash(s.hash);
    if (items.has(key)) continue;
    items.set(key, {
      commit: key, kind: "snapshot", title: clip(s.title, 120), type: "SNAPSHOT", date: isoDate(s.date), author: clip(s.author, 60),
      files: s.files, dependencies: { added: s.depAdded, removed: s.depRemoved }, sourceFiles: [], moreFiles: 0,
    });
  }
  if (commits.size === 0) return null;
  return { commits: [...commits], files, dependencies: { added, removed }, items: [...commits].flatMap(c => items.get(c) ?? []) };
}
