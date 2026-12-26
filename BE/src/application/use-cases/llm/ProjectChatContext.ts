import { BadRequestError } from "../../../shared/errors/AppError.js";
import type { ChatCitationItem, ChatCitations } from "../../../domain/entities/ChatConversation.js";
import { wholeLines, wholePaths } from "../../../domain/mentor/architectureContext.js";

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
  /** Resolved file dependencies (Snapshot.resolvedAdded): absent on snapshots counted before they were kept. */
  resolvedAdded?: number | null; resolvedRemoved?: number | null;
  /** Position on the default branch's line (decision Q-30): a number on it, null off it, absent before mining read it. */
  timelineIndex?: number | null;
  /** What read the commit (config/method.ts extractorLabel): absent on snapshots mined before it was kept. */
  extractor?: string | null;
}

/**
 * Which count the mentor gives (decision Q-29). 'raw' is the research path (scripts/rq2.ts, mentor-trial.ts, and
 * ARCHTIME_METHOD=v1): the context and citations are exactly as before. 'resolved' is the product: file dependencies
 * first, raw imports named apart.
 */
export type CountBasis = "resolved" | "raw";
type Counted = { depAdded?: number; depRemoved?: number; depsAdded?: number; depsRemoved?: number; resolvedAdded?: number | null; resolvedRemoved?: number | null };
const hasResolved = (r: Counted): r is Counted & { resolvedAdded: number; resolvedRemoved: number } =>
  typeof r.resolvedAdded === "number" && typeof r.resolvedRemoved === "number";
const rawOf = (r: Counted) => ({ added: r.depsAdded ?? r.depAdded ?? 0, removed: r.depsRemoved ?? r.depRemoved ?? 0 });
/** The product's wording of one row's counts: file dependencies with raw imports beside them, or raw imports only, said so. */
function countsText(r: Counted, what: string): string {
  const raw = rawOf(r);
  if (hasResolved(r)) return `+${r.resolvedAdded}/-${r.resolvedRemoved} file dependencies, raw imports +${raw.added}/-${raw.removed}`;
  return `raw imports +${raw.added}/-${raw.removed} (file dependencies not counted for this ${what})`;
}
export interface ChatEvidence {
  commit: string; changeTitle: string; type: string; date: Date | string; files: number; summary: string;
  depsAdded: number; depsRemoved: number; sourceFiles: string[];
  /** What the change covers (Evidence.scope): absent on older records. */
  scope?: "commit" | "merge" | "range"; rangeCommits?: number | null; baseHash?: string;
  /** Resolved file dependencies (Evidence.resolvedAdded): absent on older records, whose counts are raw imports only. */
  resolvedAdded?: number | null; resolvedRemoved?: number | null;
}

/** " [cumulative over 4 commits since abc1234]" for a range, " [merge]" for a merge; '' for one commit or an older record. */
/** The counts of an evidence line: as before on the research path; both counts named in the product. */
function evidenceCountsText(e: ChatEvidence, counts: CountBasis): string {
  return counts === "raw" ? `+${e.depsAdded}/-${e.depsRemoved} dependencies` : countsText(e, "record");
}

/** What the counts mean, in the product only; `topChanges` says which count the LARGEST DEPENDENCY CHANGES section uses. */
function countsLegend(topChanges: CountBasis | null | undefined): string[] {
  const lines = [
    "COUNTS: \"file dependencies\" are imports between files of the repository, as the architecture views read them; \"raw imports\" count every import edge, packages and unresolved imports included. Describe changes by file dependencies; mention raw imports only as such.",
  ];
  if (topChanges === "resolved") lines.push("The LARGEST DEPENDENCY CHANGES section below counts file dependencies.");
  if (topChanges === "raw") lines.push("The LARGEST DEPENDENCY CHANGES section below counts raw imports: this workspace was mined before file dependencies were counted.");
  return lines;
}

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
  /**
   * Product only: the commits the question names (decision Q-30 keeps the SNAPSHOTS list on the default branch's
   * first-parent line), each found, ambiguous or unknown. The research path never sets it, so its context is unchanged.
   */
  named?: NamedCommit[];
  /** 1.4: the commits given anywhere in the data whose numbers may leave out Kotlin files that the newest snapshot has. */
  noKotlin?: string[];
}

/**
 * A commit-like token of the question (7 to 40 hex characters, as typed) and what it names among the mined commits that
 * are still in the repository: one commit ('found'), several ('ambiguous': no data is given, the user is asked for a
 * longer hash) or none ('unknown'). `prefixOnly`: the commit's snapshot predates full hashes, so only its first 7
 * characters could be compared.
 */
export type NamedCommit =
  | { token: string; status: "found"; snapshot: ChatSnapshot; prefixOnly?: boolean }
  | { token: string; status: "ambiguous"; candidates: string[] }
  | { token: string; status: "unknown" };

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
 * 1.4: 1.3 that says which commit and which files each number counts, and never cuts a file path. The app uses 1.4; RQ2
 * was run with 1.3 and keeps asking for it (RQ2_CONTEXT_VERSION), so the texts of 1.2 and 1.3 must not change.
 */
export type MentorContextVersion = "1.2" | "1.3" | "1.4";
export const MENTOR_CONTEXT_VERSION: MentorContextVersion = "1.4";
/** Character budget of the snapshot/evidence part since 1.3; the ARCHITECTURE block has its own (9,000). */
export const BASE_CONTEXT_CHARS_13 = 15_000;

/**
 * What the file numbers of this part count (1.4). The kinds of files and the folders left out are those of the extractor
 * (DependencyExtractor.ts); tests/mentor-context-14.test.mjs checks that the two agree.
 */
export const FILES_LEGEND = "FILES: \"source files\" are the files ArchTime reads at a commit: .ts, .tsx, .js, .jsx, .java, .kt, .cs, .py, .go, .rb, .c, .cpp, .h and .hpp, tests included, without declaration files (.d.ts) and without the folders node_modules, bin, obj, target, dist, build and __pycache__. The repository holds more files than that. \"Changed files\" are the files of any type that a change touched.";
/** Room for the paths of one CHANGE EVIDENCE line in 1.4: what six paths cut at 80 characters could take before. */
const EVIDENCE_PATH_CHARS = 480;

/** The files of an evidence line: six paths cut at 80 characters, or (1.4) the ones that fit whole and how many are left out. */
function evidenceFilesText(sourceFiles: string[], whole: boolean): string {
  const first = sourceFiles.slice(0, 6);
  if (!whole) return first.length ? `; files: ${first.map(f => clip(f, 80)).join(", ")}` : "";
  const shown = wholePaths(first, EVIDENCE_PATH_CHARS);
  const rest = sourceFiles.length - shown.length;
  return `${shown.length ? `; files: ${shown.join(", ")}` : ""}${rest ? `; ${rest} more files not listed` : ""}`;
}

/** Room kept for the header of CHANGE EVIDENCE, which is written after the lines are chosen. */
const EVIDENCE_HEADER_CHARS = 120;

/** The first records whose lines fit into `maxChars` together. */
function fitting<T>(records: T[], lineOf: (record: T) => string, maxChars: number): T[] {
  let left = maxChars;
  const end = records.findIndex(r => (left -= lineOf(r).length + 1) < 0);
  return end < 0 ? records : records.slice(0, end);
}

/** Plain-text project data for the prompt. Never includes the project's access token. */
export function buildProjectContext(
  input: ChatContextInput,
  options: { version?: MentorContextVersion; counts?: CountBasis; topChanges?: CountBasis | null } = {},
): { text: string; knownCommits: string[] } {
  const version = options.version ?? "1.2";
  const counts = options.counts ?? "raw";
  const { project, snapshots } = input;
  const v14 = version === "1.4";
  // 1.3 replaces the list of file names by the folder summary of the ARCHITECTURE block.
  const structure = version === "1.2" ? input.structure : null;
  const changesLabel = version === "1.2" ? "architectural changes" : "dependency changes";
  const maxChars = version === "1.2" ? CHAT_LIMITS.maxContextChars : BASE_CONTEXT_CHARS_13;
  const sourceFiles = v14 ? "source files" : "files";
  const known = new Set<string>();
  const lines: string[] = [];

  lines.push(`PROJECT: ${clip(project.name, 120)}`);
  lines.push(`Repository: ${publicRepoUrl(project.repoUrl)}`);
  if (project.description) lines.push(`Description: ${clip(project.description, 400)}`);
  if (v14) lines.push(FILES_LEGEND);
  const noKotlin = v14 ? [...new Set((input.noKotlin ?? []).map(shortHash))] : [];
  if (noKotlin.length) lines.push(`The numbers of ${noKotlin.map(h => `\`${h}\``).join(", ")} may leave out Kotlin files (.kt), which an older version of ArchTime did not read: do not compare them with the numbers of the other commits.`);
  for (const h of noKotlin) known.add(h);
  if (counts === "resolved") lines.push(...countsLegend(options.topChanges));

  lines.push("", `SNAPSHOTS (newest first; showing ${snapshots.length} of ${input.snapshotTotal}):`);
  if (snapshots.length === 0) lines.push("- none recorded yet");
  for (const s of snapshots) {
    if (shortHash(s.hash)) known.add(shortHash(s.hash));
    const version = s.version ? ` ${clip(s.version, 30)}` : "";
    lines.push(`- \`${shortHash(s.hash)}\`${version} ${day(s.date)} "${clip(s.title, 120)}" by ${clip(s.author, 60)}: ${s.files} ${sourceFiles}, ${counts === "raw" ? `${s.archChanges} ${changesLabel}, +${s.depAdded}/-${s.depRemoved} dependencies` : countsText(s, "snapshot")}`);
  }

  if (input.named?.length) {
    lines.push("", "COMMITS NAMED IN THE QUESTION (any branch; the SNAPSHOTS list above follows the first-parent line of the default branch):");
    for (const n of input.named) {
      if (n.status === "ambiguous") {
        lines.push(`- \`${n.token}\`: AMBIGUOUS, ${n.candidates.length} mined commits start with it (${n.candidates.map(c => `\`${c}\``).join(", ")}). No data is given for it: ask the user for a longer hash.`);
        continue;
      }
      if (n.status === "unknown") {
        lines.push(`- \`${n.token}\`: UNKNOWN, no mined commit still in the repository starts with it (not mined, removed from the history, or mistyped).`);
        continue;
      }
      const s = n.snapshot;
      if (shortHash(s.hash)) known.add(shortHash(s.hash));
      const shown = String(s.fullHash || s.hash).toLowerCase().slice(0, Math.max(7, n.prefixOnly ? 7 : n.token.length));
      // First-parent position only: a commit off that line may still be in the branch's history through a merge.
      const line = s.timelineIndex === null ? " (not on the first-parent line of the default branch; it may still be in that branch's history through a merge)"
        : typeof s.timelineIndex === "number" ? " (on the first-parent line of the default branch)" : "";
      const prefix = n.prefixOnly ? " (older snapshot without a full hash: only its first 7 characters could be compared)" : "";
      lines.push(`- \`${shown}\`${line}${prefix} ${day(s.date)} "${clip(s.title, 120)}" by ${clip(s.author, 60)}: ${s.files} ${sourceFiles}, ${counts === "raw" ? `${s.archChanges} ${changesLabel}, +${s.depAdded}/-${s.depRemoved} dependencies` : countsText(s, "snapshot")}`);
    }
  }

  const evidenceLine = (e: ChatEvidence) =>
    `- [${clip(e.type, 40)}] \`${shortHash(e.commit)}\`${evidenceScopeText(e)} ${day(e.date)} "${clip(e.changeTitle, 120)}": ${clip(e.summary, 300)} (${e.files} ${v14 ? "changed files" : "files"}, ${evidenceCountsText(e, counts)}${evidenceFilesText(e.sourceFiles ?? [], v14)})`;
  // 1.4 leaves out the oldest records that do not fit, so that no line is cut and the header gives the number shown.
  const evidences = v14 ? fitting(input.evidences, evidenceLine, maxChars - lines.join("\n").length - EVIDENCE_HEADER_CHARS) : input.evidences;
  // The snapshots above may follow the default branch alone; the evidence covers every mined branch, and 1.4 says so.
  lines.push("", `CHANGE EVIDENCE (${v14 ? "commits of every branch, " : ""}newest first; showing ${evidences.length} of ${input.evidenceTotal}):`);
  if (input.evidences.length === 0) lines.push("- none recorded yet");
  for (const e of evidences) {
    if (shortHash(e.commit)) known.add(shortHash(e.commit));
    lines.push(evidenceLine(e));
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
  if (text.length > maxChars) text = `${v14 ? wholeLines(text, maxChars) : text.slice(0, maxChars)}\n(project data truncated)`;
  return { text, knownCommits: [...known] };
}

/** Commits the answer names that exist in the project data, with the size of the changes they belong to. */
export function citedEvidence(answer: string, evidences: ChatEvidence[], snapshots: ChatSnapshot[], options: { counts?: CountBasis } = {}): ChatCitations | null {
  const counts = options.counts ?? "raw";
  // In the product each item says what its numbers count; on the research path the items are as they always were.
  const itemCounts = (r: Counted): Pick<ChatCitationItem, "dependencies" | "dependencyBasis" | "rawDependencies"> => {
    const raw = rawOf(r);
    if (counts === "raw") return { dependencies: raw };
    return hasResolved(r)
      ? { dependencies: { added: r.resolvedAdded, removed: r.resolvedRemoved }, dependencyBasis: "resolved", rawDependencies: raw }
      : { dependencies: raw, dependencyBasis: "raw", rawDependencies: raw };
  };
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
      files: e.files, ...itemCounts(e),
      sourceFiles: sourceFiles.slice(0, CHAT_LIMITS.citedFiles).map(f => clip(f, 160)), moreFiles: Math.max(0, sourceFiles.length - CHAT_LIMITS.citedFiles),
    });
  }
  for (const s of citedSnapshots) {
    const key = shortHash(s.hash);
    if (items.has(key)) continue;
    items.set(key, {
      commit: key, kind: "snapshot", title: clip(s.title, 120), type: "SNAPSHOT", date: isoDate(s.date), author: clip(s.author, 60),
      files: s.files, ...itemCounts(s), sourceFiles: [], moreFiles: 0,
    });
  }
  if (commits.size === 0) return null;
  const listed = [...commits].flatMap(c => items.get(c) ?? []);
  if (counts === "raw") return { commits: [...commits], files, dependencies: { added, removed }, items: listed };
  // The totals add up the evidence items in one unit: file dependencies when every one has them, raw imports otherwise.
  const counted = listed.filter(i => i.kind === "evidence");
  const resolved = counted.every(i => i.dependencyBasis === "resolved");
  const sum = (pick: (i: ChatCitationItem) => { added: number; removed: number }) =>
    counted.reduce((t, i) => ({ added: t.added + pick(i).added, removed: t.removed + pick(i).removed }), { added: 0, removed: 0 });
  const raw = sum(i => i.rawDependencies ?? i.dependencies);
  return { commits: [...commits], files, dependencies: resolved ? sum(i => i.dependencies) : raw, dependencyBasis: resolved ? "resolved" : "raw", rawDependencies: raw, items: listed };
}
