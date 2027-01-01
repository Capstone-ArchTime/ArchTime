import { apiRequest } from '@/api/client';
import type { ArchitectureView, ValidationResult } from './types';
import { parseLineage } from './evolution';
import type { LineagePayload } from './evolution';
import { parseOverview } from './overview';
import type { ArchitectureOverview } from './overview';
import { parseAiReading } from './ai-reading';
import type { AiReading } from './ai-reading';
import { parseSnapshotChanges } from './heat';
import type { SnapshotChanges } from './heat';
import type { Staleness } from './grouping-state';
import { parseRefinement, parseRefinementDetail } from './refine-proposal';
import type { Refinement, RefinementDetail } from './refine-proposal';

/** onTimeline (decision Q-30): whether the snapshot sits on the default branch's first-parent line (not branch membership: a merged commit can be off it); absent before mining read it. */
export interface SnapshotSummary { id: string; hash: string; title: string; date: string; onTimeline?: boolean }
export interface RefineReceipt {
  mode: 'refine' | 'name-only';
  /** Why the model was asked for names only (its request limit). */
  narrowed?: string;
  provider: string;
  model: string;
  external: boolean;
  filesSent: number;
  attempts: { n: number; ok: boolean; issues: { code: string; message: string; /** How many times; one when absent. */ count?: number }[]; /** The model gave the same answer as before. */ repeated?: boolean; usage?: { inputTokens: number; outputTokens: number }; latencyMs?: number }[];
  accepted: boolean;
  fallbackReason?: string;
  /** Why no AI answer was used, as a code; the grouping shown is then the one made without AI. Absent on older results. */
  fallback?: { code: string; retryable?: boolean; retryAfterSeconds?: number } | null;
  movedRatio?: number;
  notes?: string[];
  /** Summed over every attempt (failed ones were paid for too). Absent on results made before usage was recorded. */
  usage?: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; reasoningTokens?: number; totalTokens: number; estimated?: boolean };
  latencyMs?: number;
  cost?: { amount: number; currency: string; priced?: boolean };
  runId?: string;
  modelId?: string;
}
export interface LlmCapability { enabled: boolean; provider: string | null; model: string | null; host: string | null; external: boolean; reason?: string; modelId?: string | null; displayName?: string | null }
export interface ArchitecturePayload {
  status: 'ready' | 'missing';
  snapshot: SnapshotSummary | null;
  view: ArchitectureView | null;
  validation: ValidationResult | null;
  /** confirmed: a manager confirmed these components (absent from older servers). */
  mapping: ({ generator: string; algorithmVersion: string; createdAt: string; confirmed?: boolean; receipt: RefineReceipt | null } & Staleness) | null;
  /** The newest AI refinement of this snapshot, used or not; null when there is none (or on an older server). */
  refinement: Refinement | null;
  llm: LlmCapability;
  /** How meaningful the view is; null for older servers. */
  quality?: ViewQuality | null;
}
export interface ReferenceComponent { name: string; prefixes: string[] }
export interface ViewQuality {
  grounding: { score: number; ungrounded: string[] };
  acyclicity: { score: number; cycles: string[][] };
  layering: { score: number; violations: { source: string; target: string; weight: number }[] };
  balance: number;
  components: number;
  agreement?: { score: number; common: number };
  stability?: { score: number; common: number; snapshotId: string };
}

const base = (projectId: string) => `/projects/${encodeURIComponent(projectId)}`;

export async function getSnapshotSummaries(projectId: string, signal?: AbortSignal): Promise<SnapshotSummary[]> {
  const body = await apiRequest<{ data?: { snapshots?: Record<string, unknown>[] } }>(`${base(projectId)}/snapshots?summary=1`, { signal });
  const rows = body?.data?.snapshots;
  if (!Array.isArray(rows)) throw new Error('The server returned an invalid snapshot list.');
  return rows.filter(s => typeof s.id === 'string' && typeof s.hash === 'string').map(s => ({ id: String(s.id), hash: String(s.hash), title: typeof s.title === 'string' ? s.title : '', date: typeof s.date === 'string' ? s.date : '' }));
}

function parsePayload(body: { data?: ArchitecturePayload } | undefined): ArchitecturePayload {
  const data = body?.data;
  if (!data || (data.status !== 'ready' && data.status !== 'missing')) throw new Error('The server returned an invalid architecture response.');
  if (!data.llm || typeof data.llm.enabled !== 'boolean') data.llm = { enabled: false, provider: null, model: null, host: null, external: false };
  if (data.status === 'ready' && (!data.view || typeof data.view !== 'object')) throw new Error('The server returned an architecture without a view.');
  data.refinement = parseRefinement(data.refinement);
  return data;
}

export async function getArchitecture(projectId: string, snapshotId?: string, signal?: AbortSignal): Promise<ArchitecturePayload> {
  const query = snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : '';
  return parsePayload(await apiRequest(`${base(projectId)}/architecture${query}`, { signal }));
}

export async function generateArchitecture(projectId: string, snapshotId?: string, signal?: AbortSignal): Promise<ArchitecturePayload> {
  return parsePayload(await apiRequest(`${base(projectId)}/architecture`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshotId ? { snapshotId } : {}), signal,
  }));
}

/** Starts the background job that groups the snapshot and asks an AI model (the chosen one, else the default) to name and refine it. */
export async function refineArchitecture(projectId: string, snapshotId?: string, modelId?: string, signal?: AbortSignal): Promise<string> {
  const body = await apiRequest<{ data?: { jobId?: string } }>(`${base(projectId)}/architecture/refine`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...(snapshotId ? { snapshotId } : {}), ...(modelId ? { modelId } : {}) }), signal,
  });
  if (typeof body?.data?.jobId !== 'string') throw new Error('The server did not start the job.');
  return body.data.jobId;
}

const refinementPath = (projectId: string, id: string) => `${base(projectId)}/architecture/refinements/${encodeURIComponent(id)}`;
/** One AI refinement with what it would change; only for those who may decide on it. */
export async function getRefinement(projectId: string, id: string, signal?: AbortSignal): Promise<RefinementDetail> {
  const detail = parseRefinementDetail((await apiRequest<{ data?: unknown }>(refinementPath(projectId, id), { signal }))?.data);
  if (!detail) throw new Error('The server returned an invalid refinement.');
  return detail;
}
/** Puts a proposal in place of the map in use. `acknowledge`: what the person agreed to, item by item. */
export async function applyRefinement(projectId: string, detail: Pick<RefinementDetail, 'id' | 'snapshotId'>, acknowledge: string[]): Promise<ArchitecturePayload> {
  return parsePayload(await apiRequest(`${refinementPath(projectId, detail.id)}/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ snapshotId: detail.snapshotId, acknowledge }) }));
}
export async function discardRefinement(projectId: string, id: string): Promise<ArchitecturePayload> {
  return parsePayload(await apiRequest(`${refinementPath(projectId, id)}/discard`, { method: 'POST' }));
}

/** Components followed through the snapshots that have them (GET /architecture/lineage), for the evolution marks on the map. */
export async function getLineage(projectId: string, signal?: AbortSignal): Promise<LineagePayload> {
  const body = await apiRequest<{ data?: unknown }>(`${base(projectId)}/architecture/lineage`, { signal });
  return parseLineage(body?.data);
}

export async function getReference(projectId: string, signal?: AbortSignal): Promise<ReferenceComponent[]> {
  const body = await apiRequest<{ data?: { components?: ReferenceComponent[] } }>(`${base(projectId)}/architecture/reference`, { signal });
  return Array.isArray(body?.data?.components) ? body.data.components : [];
}

export async function saveReference(projectId: string, components: ReferenceComponent[]): Promise<ReferenceComponent[]> {
  const body = await apiRequest<{ data?: { components?: ReferenceComponent[] } }>(`${base(projectId)}/architecture/reference`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ components }),
  });
  return body?.data?.components ?? components;
}

/** The folder depths the server accepts for the Folder view; without one it picks the depth itself (5-20 folders). */
export const FOLDER_DEPTH_MIN = 1;
export const FOLDER_DEPTH_MAX = 6;

/** Styles with their evidence, layers, and the Folder view of a snapshot (the latest when none is given), at `depth` or the server's own choice. */
export async function getArchitectureOverview(projectId: string, snapshotId?: string, signal?: AbortSignal, depth?: number): Promise<ArchitectureOverview> {
  const params = new URLSearchParams();
  if (snapshotId) params.set('snapshotId', snapshotId);
  if (depth !== undefined) params.set('depth', String(depth));
  const query = params.toString() ? `?${params.toString()}` : '';
  const body = await apiRequest<{ data?: unknown }>(`${base(projectId)}/architecture/overview${query}`, { signal });
  return parseOverview(body?.data);
}

/** The stored AI reading of a snapshot's architectural pattern, or null when nobody has asked yet. */
export async function getAiReading(projectId: string, snapshotId?: string, signal?: AbortSignal): Promise<AiReading | null> {
  const query = snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : '';
  const body = await apiRequest<{ data?: { reading?: unknown } }>(`${base(projectId)}/architecture/ai-reading${query}`, { signal });
  return parseAiReading(body?.data?.reading);
}

/** Asks a model on the server's own network to read the pattern; a local model can take a few minutes, hence the long wait. */
export async function runAiReading(projectId: string, input: { snapshotId?: string; modelId?: string; language: 'en' | 'vi' }, signal?: AbortSignal): Promise<AiReading> {
  const body = await apiRequest<{ data?: { reading?: unknown } }>(`${base(projectId)}/architecture/ai-reading`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal,
    body: JSON.stringify({ ...(input.snapshotId ? { snapshotId: input.snapshotId } : {}), ...(input.modelId ? { modelId: input.modelId } : {}), language: input.language }),
  }, 240_000);
  const reading = parseAiReading(body?.data?.reading);
  if (!reading) throw new Error('The server returned an invalid AI reading.');
  return reading;
}

/** The snapshot's files each commit in the days before it changed (GET /onboarding/changes), for the hotspots on the map. */
export async function getSnapshotChanges(projectId: string, snapshotId?: string, signal?: AbortSignal): Promise<SnapshotChanges> {
  const query = snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : '';
  const body = await apiRequest<{ data?: { changes?: unknown } }>(`${base(projectId)}/onboarding/changes${query}`, { signal });
  return parseSnapshotChanges(body?.data?.changes);
}
