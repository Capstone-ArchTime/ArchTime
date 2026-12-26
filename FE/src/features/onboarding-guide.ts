import { apiRequest } from '@/api/client';
import { newStep } from './onboarding-view.ts';
import type { PathDraft } from './onboarding-view.ts';
import type { ArchitectureBasis } from './onboarding-api.ts';

// Facts for a newcomer, computed by the server without an AI: the order to read the components in and where the code
// changed most before the snapshot (GET /projects/:id/onboarding/guide).

export type HotspotLevel = 'hot' | 'active' | 'stable';
export interface GuideStep {
  order: number;
  componentIds: string[];
  names: string[];
  buildsOn: string[];
  usedBy: number;
  reason: 'foundation' | 'builds-on' | 'cycle';
}
export interface GuideFile { file: string; componentId: string | null; commits: number }
export interface GuideHotspot {
  componentId: string; name: string; files: number; commits: number; changedFiles: number; level: HotspotLevel; topFiles: GuideFile[];
}
export interface OnboardingGuide {
  snapshot: { id: string; hash: string; version: string; date: string };
  source: 'mapping' | 'folders';
  components: { id: string; name: string; files: number }[];
  dependencies: { from: string; to: string; imports: number }[];
  readingOrder: GuideStep[];
  hotspots: { window: { from: string; to: string; days: number }; commits: number; components: GuideHotspot[]; files: GuideFile[]; truncated: boolean } | null;
  hotspotsUnavailable?: 'no-clone' | 'git-failed';
}

/** The guide of a workspace at one snapshot (the latest when none is named). */
export async function getOnboardingGuide(projectId: string, signal?: AbortSignal, snapshotId?: string): Promise<OnboardingGuide> {
  const query = snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : '';
  const body = await apiRequest<{ data?: { guide?: OnboardingGuide } }>(`/projects/${encodeURIComponent(projectId)}/onboarding/guide${query}`, { signal });
  const guide = body?.data?.guide;
  if (!guide || !Array.isArray(guide.readingOrder) || !Array.isArray(guide.components)) throw new Error('The server returned an invalid guide.');
  return guide;
}

const RANK: Record<HotspotLevel, number> = { stable: 0, active: 1, hot: 2 };

/** One row to show per reading step: its components, how many files and commits, and the hottest level among them. */
export interface GuideRow {
  order: number;
  names: string[];
  /** The components of the step, in the order of `names`. */
  componentIds: string[];
  reason: GuideStep['reason'];
  files: number;
  usedBy: number;
  /** Names of the components it builds on (read earlier). */
  buildsOn: string[];
  /** Null when there are no hotspots (no clone). */
  level: HotspotLevel | null;
  commits: number | null;
}

export function guideRows(guide: OnboardingGuide): GuideRow[] {
  const name = new Map(guide.components.map(c => [c.id, c.name]));
  const files = new Map(guide.components.map(c => [c.id, c.files]));
  const hot = new Map((guide.hotspots?.components ?? []).map(h => [h.componentId, h]));
  return guide.readingOrder.map(step => {
    const spots = step.componentIds.map(id => hot.get(id)).filter((h): h is GuideHotspot => !!h);
    const level = guide.hotspots
      ? spots.reduce<HotspotLevel>((best, h) => (RANK[h.level] > RANK[best] ? h.level : best), 'stable')
      : null;
    return {
      order: step.order,
      names: step.names,
      componentIds: step.componentIds,
      reason: step.reason,
      files: step.componentIds.reduce((n, id) => n + (files.get(id) ?? 0), 0),
      usedBy: step.usedBy,
      buildsOn: step.buildsOn.map(id => name.get(id) ?? id),
      level,
      commits: guide.hotspots ? spots.reduce((n, h) => Math.max(n, h.commits), 0) : null,
    };
  });
}

/** The files that changed most, for the "be careful here" list: only files changed by at least `min` commits. */
export function busiestFiles(guide: OnboardingGuide, limit = 5, min = 2): GuideFile[] {
  return (guide.hotspots?.files ?? []).filter(f => f.commits >= min).slice(0, limit);
}

// ---------- a first draft of a learning path (mentors) ----------

/**
 * A drafted step; a "commit" step is a confirmed architecture change and carries the full hash of its commit, and a
 * "question" step is a check question an AI suggested (J2).
 */
export interface PathDraftStep {
  kind: 'component' | 'adr' | 'commit' | 'question'; title: string; body: string; componentId?: string; adrId?: string; commit?: string;
  question?: { prompt: string; options: string[]; correctIndex: number; explanation: string };
}

/** J2: what the AI wrote, how its sentences are labelled, and what was left out because it named something that does not exist. */
export interface AiDraftInfo {
  model: string;
  external: boolean;
  labels: { FACT: number; INFERENCE: number; UNKNOWN: number };
  questions: number;
  dropped: { code: string; componentId: string | null; text: string | null; reason: string }[];
}
export interface ServerPathDraft {
  title: string;
  description: string;
  steps: PathDraftStep[];
  skippedComponents: string[];
  droppedSteps: number;
  unmappedFiles: number;
  snapshot: { id: string; hash: string; version: string; date: string };
  hotspotsUnavailable?: 'no-clone' | 'git-failed';
  /** What the draft was made from (older servers leave it out). */
  architecture?: ArchitectureBasis;
  /** Only on a draft written by an AI. */
  ai?: AiDraftInfo;
}

export async function getPathDraft(projectId: string, language: 'en' | 'vi', signal?: AbortSignal): Promise<ServerPathDraft> {
  const body = await apiRequest<{ data?: { draft?: ServerPathDraft } }>(
    `/projects/${encodeURIComponent(projectId)}/onboarding/guide/draft?language=${language}`, { signal });
  const draft = body?.data?.draft;
  if (!draft || !Array.isArray(draft.steps)) throw new Error('The server returned an invalid draft.');
  return draft;
}

/** The model writes every component's text in one answer and may retry: far longer than the default 15 s request limit. */
const AI_DRAFT_TIMEOUT_MS = 180_000;

/** J2: the same draft with an AI's labelled explanations and suggested questions. Uses AI credit; nothing is saved. */
export async function getAiPathDraft(projectId: string, language: 'en' | 'vi', modelId?: string): Promise<ServerPathDraft> {
  const body = await apiRequest<{ data?: { draft?: ServerPathDraft } }>(`/projects/${encodeURIComponent(projectId)}/onboarding/guide/draft/ai`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ language, ...(modelId ? { modelId } : {}) }),
  }, AI_DRAFT_TIMEOUT_MS);
  const draft = body?.data?.draft;
  if (!draft || !Array.isArray(draft.steps)) throw new Error('The server returned an invalid draft.');
  return draft;
}

/** J2: where a line of an AI-written body says what it is; null for a line without a label. */
export function sentenceLabel(line: string): 'FACT' | 'INFERENCE' | 'UNKNOWN' | null {
  const match = /^\[(FACT|INFERENCE|UNKNOWN)\] /.exec(line);
  return match ? (match[1] as 'FACT' | 'INFERENCE' | 'UNKNOWN') : null;
}

/**
 * The editor's path with the server's draft in it: its steps replace the current ones, its title and description fill
 * only empty fields, and the path stays a draft (only the mentor sees it) until the mentor publishes it.
 */
export function applyPathDraft(current: PathDraft, draft: ServerPathDraft, keyOf: () => string): PathDraft {
  return {
    ...current,
    title: current.title.trim() ? current.title : draft.title,
    description: current.description.trim() ? current.description : draft.description,
    status: 'draft',
    steps: draft.steps.map(step => ({
      ...newStep(step.kind, keyOf()),
      title: step.title, body: step.body, componentId: step.componentId ?? '', adrId: step.adrId ?? '', commit: step.commit ?? '',
      ...(step.kind === 'question' && step.question
        ? { question: { prompt: step.question.prompt, options: [...step.question.options], correctIndex: step.question.correctIndex, explanation: step.question.explanation } }
        : {}),
    })),
  };
}
