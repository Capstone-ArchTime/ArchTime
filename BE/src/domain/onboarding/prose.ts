// J2: an AI writes the explanation of each component of a learning-path draft, and suggests one check question per
// component. Every sentence carries a label (FACT / INFERENCE / UNKNOWN), and verifyProse drops any sentence or question
// that names a file, a commit or a component the workspace does not have (as architecture/llm/verify.ts does for an
// architecture). The result stays a draft: the mentor edits it before saving.
//
// Only metadata goes to the model: component names, file paths, import counts, hotspot counts, decision titles and the
// titles of confirmed commits. No source code.

import { LlmError, type LlmClient, type LlmErrorKind, type LlmMessage, type LlmUsage } from "../architecture/llm/types.js";
import type { DraftLanguage, DraftStepOut, PathDraftOut } from "./draft.js";
import { DRAFT_MAX_STEPS } from "./draft.js";

export const PROSE_LABELS = ["FACT", "INFERENCE", "UNKNOWN"] as const;
export type ProseLabel = (typeof PROSE_LABELS)[number];

export const PROSE_LIMITS = { components: 25, filesPerComponent: 20, sentences: 5, sentence: 300, prompt: 300, option: 150, explanation: 400, attempts: 2 } as const;

/** What the model is told about one component, and what its sentences are checked against. */
export interface ProseComponentFacts {
  id: string;
  name: string;
  fileCount: number;
  /** A sample of its files (paths), at most PROSE_LIMITS.filesPerComponent. */
  files: string[];
  dependsOn: { name: string; imports: number }[];
  usedBy: { name: string; imports: number }[];
  /** Commits in the hotspot window, and its level; absent without hotspots. */
  hotspot?: { commits: number; level: string; days: number };
  decisions: string[];
  /** Confirmed architecture changes touching it (J3). */
  changes: { hash: string; title: string }[];
}

export interface ProseFacts {
  workspaceName: string;
  components: ProseComponentFacts[];
  /** Every file of the snapshot: what a sentence may name. */
  allFiles: readonly string[];
  /** Full hashes a sentence may name (by a prefix of 7 characters or more). */
  commits: readonly string[];
}

export interface ProseSentence { text: string; label: ProseLabel }
export interface ProseQuestion { prompt: string; options: string[]; correctIndex: number; explanation: string }
export interface ComponentProse { componentId: string; sentences: ProseSentence[]; question: ProseQuestion | null }

/** Why a sentence or question was left out (stable codes). */
export type ProseIssueCode =
  | "P001" // malformed answer
  | "P002" // a component the draft does not have
  | "P003" // names a file that does not exist
  | "P004" // names a component that does not exist
  | "P005" // names a commit that does not exist
  | "P006" // label missing, text empty or too long
  | "P007"; // question not well formed
export interface ProseIssue { code: ProseIssueCode; componentId?: string; text?: string; message: string }

export interface VerifiedProse { components: ComponentProse[]; dropped: ProseIssue[] }

// ── Prompt ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["components"],
  properties: {
    components: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["componentId", "sentences", "question"],
        properties: {
          componentId: { type: "string" },
          sentences: {
            type: "array",
            items: { type: "object", additionalProperties: false, required: ["text", "label"], properties: { text: { type: "string" }, label: { type: "string", enum: [...PROSE_LABELS] } } },
          },
          question: {
            type: ["object", "null"],
            additionalProperties: false,
            required: ["prompt", "options", "correctIndex", "explanation"],
            properties: { prompt: { type: "string" }, options: { type: "array", items: { type: "string" } }, correctIndex: { type: "integer" }, explanation: { type: "string" } },
          },
        },
      },
    },
  },
} as const;

export function buildProseMessages(facts: ProseFacts, language: DraftLanguage, issues: ProseIssue[] = []): LlmMessage[] {
  const lang = language === "vi" ? "Vietnamese" : "English";
  const system = [
    "You help a new developer start on a codebase. For each component given, write 2 to 4 short sentences that explain what it is for and how to start reading it, and suggest one multiple-choice check question.",
    `Write in ${lang}. Plain sentences, no markdown headings, no lists.`,
    "Label every sentence:",
    "- FACT: stated by the facts given (names, files, counts, dependencies, decisions, commits).",
    "- INFERENCE: a reasonable guess from names and structure that the facts do not state.",
    "- UNKNOWN: something the facts do not tell, that the newcomer should ask a teammate about.",
    "Rules for naming things (sentences that break them are removed):",
    "- a file or folder only in backticks and exactly as listed, e.g. `src/orders/service.ts`;",
    "- a component only as [[Its name]], exactly as listed;",
    "- a commit only by a hash from the list (7 characters or more).",
    "The question must be answerable from the FACT sentences; give 3 or 4 distinct options and the index of the right one (0-based), and one sentence of explanation. Use null when no fair question can be asked.",
    'Answer with JSON only: {"components":[{"componentId":"...","sentences":[{"text":"...","label":"FACT"}],"question":{"prompt":"...","options":["..."],"correctIndex":0,"explanation":"..."}}]}',
  ].join("\n");
  const user = {
    workspace: facts.workspaceName,
    components: facts.components.slice(0, PROSE_LIMITS.components).map(c => ({
      componentId: c.id, name: c.name, files: c.fileCount, sampleFiles: c.files.slice(0, PROSE_LIMITS.filesPerComponent),
      dependsOn: c.dependsOn, usedBy: c.usedBy, ...(c.hotspot ? { recentChanges: c.hotspot } : {}),
      decisions: c.decisions, confirmedChanges: c.changes,
    })),
  };
  const messages: LlmMessage[] = [{ role: "system", content: system }, { role: "user", content: JSON.stringify(user) }];
  if (issues.length) {
    messages.push({ role: "user", content: `Your last answer could not be used: ${issues.map(i => i.message).join(" ")} Answer again with JSON only.` });
  }
  return messages;
}

export const PROSE_SCHEMA = SCHEMA;

// ── Checks ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const SOURCE_EXT = "(?:ts|tsx|js|jsx|mjs|cjs|py|java|kt|go|rb|cs|php|vue|svelte|scala|rs|swift|c|cc|cpp|h|hpp|json|ya?ml|sql)";
const BACKTICK = /`([^`\n]+)`/g;
const BRACKETED = /\[\[([^\]\n]+)\]\]/g;
const PATH_TOKEN = /(?:^|[\s("'])((?:[\w@.-]+\/)+[\w@.-]+)/g;
const FILE_NAME = new RegExp(`\\b([\\w.-]+\\.${SOURCE_EXT})\\b`, "g");
const HASH = /\b[0-9a-f]{7,40}\b/g;

/** What the facts allow a sentence to name. */
export function knownThings(facts: ProseFacts) {
  const files = new Set(facts.allFiles);
  const folders = new Set<string>();
  const baseNames = new Set<string>();
  for (const file of facts.allFiles) {
    const parts = file.split("/");
    baseNames.add(parts.at(-1)!);
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
  }
  const components = new Set(facts.components.map(c => c.name.trim().toLowerCase()));
  return { files, folders, baseNames, components, commits: facts.commits.map(h => h.toLowerCase()) };
}
type Known = ReturnType<typeof knownThings>;

const cleanPath = (p: string) => p.trim().replace(/^\.\//, "").replace(/\/+$/, "").replace(/[.,;:]+$/, "");
const isKnownPath = (p: string, known: Known) => { const c = cleanPath(p); return known.files.has(c) || known.folders.has(c); };

/** The first thing a text names that the facts do not have, or null. */
export function unknownReference(text: string, known: Known): { code: "P003" | "P004" | "P005"; what: string } | null {
  for (const [, inside] of text.matchAll(BACKTICK)) {
    const value = inside.trim();
    if (value.includes("/") || new RegExp(`\\.${SOURCE_EXT}$`).test(value)) {
      if (!isKnownPath(value, known) && !known.baseNames.has(value)) return { code: "P003", what: value };
    }
  }
  for (const [, name] of text.matchAll(BRACKETED)) {
    if (!known.components.has(name.trim().toLowerCase())) return { code: "P004", what: name };
  }
  const outside = text.replace(BACKTICK, " ").replace(BRACKETED, " ");
  for (const [, token] of outside.matchAll(PATH_TOKEN)) {
    if (token.includes("://") || /^\d+\/\d+$/.test(token)) continue;
    if (!isKnownPath(token, known)) return { code: "P003", what: cleanPath(token) };
  }
  for (const [, name] of outside.matchAll(FILE_NAME)) {
    if (!known.baseNames.has(name) && !isKnownPath(name, known)) return { code: "P003", what: name };
  }
  for (const [hash] of text.matchAll(HASH)) {
    if (!/\d/.test(hash) || !/[a-f]/.test(hash)) continue; // a plain number or a word like "deadbeef" is not a hash
    if (!known.commits.some(full => full.startsWith(hash))) return { code: "P005", what: hash };
  }
  return null;
}

/**
 * Checks the model's answer against the facts. A malformed answer (P001) is not usable at all; otherwise every sentence or
 * question that names something the workspace does not have is dropped, and reported, and the rest is kept.
 */
export function verifyProse(raw: unknown, facts: ProseFacts): { ok: boolean; value?: VerifiedProse; issues: ProseIssue[] } {
  const list = isRec(raw) ? raw.components : undefined;
  if (!Array.isArray(list)) return { ok: false, issues: [{ code: "P001", message: 'The answer must be an object with a "components" array.' }] };
  const known = knownThings(facts);
  const ids = new Set(facts.components.map(c => c.id));
  const seen = new Set<string>();
  const out: ComponentProse[] = [];
  const dropped: ProseIssue[] = [];

  for (const item of list) {
    if (!isRec(item) || typeof item.componentId !== "string" || !Array.isArray(item.sentences)) {
      return { ok: false, issues: [{ code: "P001", message: 'Each component needs a string "componentId" and a "sentences" array.' }] };
    }
    const componentId = item.componentId;
    if (!ids.has(componentId) || seen.has(componentId)) {
      dropped.push({ code: "P002", componentId, message: `"${componentId}" is not one of the components given, or came twice.` });
      continue;
    }
    seen.add(componentId);
    const sentences: ProseSentence[] = [];
    for (const s of item.sentences) {
      const text = isRec(s) && typeof s.text === "string" ? s.text.trim() : "";
      const label = isRec(s) ? s.label : undefined;
      if (!text || text.length > PROSE_LIMITS.sentence || !PROSE_LABELS.includes(label as ProseLabel)) {
        dropped.push({ code: "P006", componentId, text: text.slice(0, 120), message: "A sentence needs a label (FACT, INFERENCE or UNKNOWN) and 1 to 300 characters." });
        continue;
      }
      const bad = unknownReference(text, known);
      if (bad) {
        dropped.push({ code: bad.code, componentId, text, message: `Names ${bad.code === "P003" ? "a file" : bad.code === "P004" ? "a component" : "a commit"} that does not exist: ${bad.what}.` });
        continue;
      }
      if (sentences.length < PROSE_LIMITS.sentences) sentences.push({ text, label: label as ProseLabel });
    }
    out.push({ componentId, sentences, question: checkQuestion(item.question, componentId, known, dropped) });
  }
  return { ok: true, value: { components: out, dropped }, issues: [] };
}

function checkQuestion(raw: unknown, componentId: string, known: Known, dropped: ProseIssue[]): ProseQuestion | null {
  if (raw === null || raw === undefined) return null;
  const malformed = (message: string) => { dropped.push({ code: "P007", componentId, message }); return null; };
  if (!isRec(raw) || typeof raw.prompt !== "string" || !Array.isArray(raw.options) || !Number.isInteger(raw.correctIndex)) {
    return malformed("A question needs a prompt, options and the index of the right one.");
  }
  const prompt = raw.prompt.trim();
  const options = raw.options.map(o => (typeof o === "string" ? o.trim() : ""));
  const explanation = typeof raw.explanation === "string" ? raw.explanation.trim() : "";
  const correctIndex = raw.correctIndex as number;
  if (!prompt || prompt.length > PROSE_LIMITS.prompt) return malformed("The prompt must be 1 to 300 characters.");
  if (options.length < 2 || options.length > 6 || options.some(o => !o || o.length > PROSE_LIMITS.option)) return malformed("A question needs 2 to 6 options of 1 to 150 characters.");
  if (new Set(options.map(o => o.toLowerCase())).size !== options.length) return malformed("The options of a question must be distinct.");
  if (correctIndex < 0 || correctIndex >= options.length) return malformed("The right answer must be one of the options.");
  for (const text of [prompt, ...options, explanation]) {
    const bad = unknownReference(text, known);
    if (bad) {
      dropped.push({ code: bad.code, componentId, text: prompt, message: `The question names something that does not exist: ${bad.what}.` });
      return null;
    }
  }
  return { prompt, options, correctIndex, explanation: explanation.slice(0, PROSE_LIMITS.explanation) };
}

// ── Asking the model ─────────────────────────────────────────────────────────────────────────────────────────────────

export interface ProseRun {
  accepted: boolean;
  value?: VerifiedProse;
  attempts: { issues: ProseIssue[]; errorKind?: LlmErrorKind }[];
  usage: LlmUsage & { totalTokens: number };
  latencyMs: number;
  failure?: string;
}

const parseJson = (text: string): unknown => {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try { return JSON.parse(trimmed); } catch { return undefined; }
};

/** Asks the model, checks the answer, and asks once more when it was malformed. A fatal provider error stops at once. */
export async function writeProse(input: { client: LlmClient; facts: ProseFacts; language: DraftLanguage; signal?: AbortSignal }): Promise<ProseRun> {
  const usage = { inputTokens: 0, outputTokens: 0, estimated: false, totalTokens: 0 };
  let latencyMs = 0;
  const attempts: ProseRun["attempts"] = [];
  let issues: ProseIssue[] = [];
  for (let i = 0; i < PROSE_LIMITS.attempts; i++) {
    try {
      const text = await input.client.complete(buildProseMessages(input.facts, input.language, issues), {
        schema: SCHEMA as unknown as Record<string, unknown>, maxTokens: 6000, signal: input.signal,
        onUsage: (u, ms) => {
          usage.inputTokens += u.inputTokens; usage.outputTokens += u.outputTokens; usage.estimated ||= u.estimated;
          usage.totalTokens = usage.inputTokens + usage.outputTokens; latencyMs += ms;
        },
      });
      const checked = verifyProse(parseJson(text), input.facts);
      if (checked.ok && checked.value) {
        attempts.push({ issues: checked.value.dropped });
        return { accepted: true, value: checked.value, attempts, usage, latencyMs };
      }
      issues = checked.issues;
      attempts.push({ issues });
    } catch (error) {
      if (!(error instanceof LlmError)) throw error;
      attempts.push({ issues: [], errorKind: error.kind });
      if (error.fatal) return { accepted: false, attempts, usage, latencyMs, failure: `${error.kind}: ${error.message}` };
    }
  }
  return { accepted: false, attempts, usage, latencyMs, failure: issues.map(i => i.message).join(" ") || "the model gave no usable answer" };
}

// ── Into the draft ───────────────────────────────────────────────────────────────────────────────────────────────────

const NOTE = {
  en: (model: string) => `Written by AI (${model}). FACT: from the code facts; INFERENCE: a guess to check; UNKNOWN: ask a teammate. Check every sentence before you save.`,
  vi: (model: string) => `Do AI viết (${model}). FACT: lấy từ dữ kiện của mã nguồn; INFERENCE: suy luận, cần kiểm tra; UNKNOWN: chưa rõ, hãy hỏi đồng đội. Kiểm tra từng câu trước khi lưu.`,
};
const QUESTION_TITLE = { en: (name: string) => `Check: ${name}`, vi: (name: string) => `Kiểm tra: ${name}` };

/** One sentence as it goes into a step: its label first, component names without their brackets. */
export const renderSentence = (s: ProseSentence) => `[${s.label}] ${s.text.replace(BRACKETED, "$1")}`;

/**
 * The draft with the AI's sentences at the top of each component step (above the facts the draft already had) and its
 * question as a new step right after it. Questions that do not fit under the step limit are counted as dropped.
 */
export function applyProse(draft: PathDraftOut, prose: VerifiedProse, names: Map<string, string>, language: DraftLanguage, model: string): PathDraftOut {
  const byId = new Map(prose.components.map(c => [c.componentId, c]));
  const steps: DraftStepOut[] = [];
  let dropped = draft.droppedSteps;
  for (const step of draft.steps) {
    const written = step.kind === "component" && step.componentId ? byId.get(step.componentId) : undefined;
    if (!written || (!written.sentences.length && !written.question)) { steps.push(step); continue; }
    const lines = written.sentences.map(renderSentence);
    const body = lines.length ? [...lines, "", NOTE[language](model), "", step.body].join("\n") : step.body;
    steps.push({ ...step, body: body.length <= 4000 ? body : `${body.slice(0, 3999)}…` });
    if (written.question) {
      if (steps.length + 1 > DRAFT_MAX_STEPS) { dropped++; continue; }
      const q = written.question;
      steps.push({
        kind: "question", title: QUESTION_TITLE[language](names.get(step.componentId!) ?? step.title).slice(0, 120), body: "",
        question: { prompt: q.prompt.replace(BRACKETED, "$1"), options: q.options.map(o => o.replace(BRACKETED, "$1")), correctIndex: q.correctIndex, explanation: q.explanation.replace(BRACKETED, "$1") },
      });
    }
  }
  return { ...draft, steps: steps.slice(0, DRAFT_MAX_STEPS), droppedSteps: dropped + Math.max(0, steps.length - DRAFT_MAX_STEPS) };
}
