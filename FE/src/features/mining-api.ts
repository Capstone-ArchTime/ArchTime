import { apiRequest } from '../api/client.ts';
import type { MonthCount } from './mining-coverage';

export type MiningJobState = {
  id: string; kind: 'scan' | 'mine' | 'abstract'; status: string; stage: string; progress: number; error?: string;
  total: number; processed: number; failedCommits: number; batchIndex: number; batchCount: number;
  /** Why it failed, as a code, and whether starting it again can help; absent on an older server. */
  errorCode?: string; retryable?: boolean;
};
export type MiningOverview = {
  project: { id: string; name: string; status: string };
  history: { totalCommits: number; firstCommitDate?: string; lastCommitDate?: string; monthly: MonthCount[] } | null;
  mined: { count: number; firstDate: string | null; lastDate: string | null; monthly: MonthCount[] };
  remaining: number | null;
  activeJob: MiningJobState | null;
  lastJob: MiningJobState | null;
  /** How often the server checks confirmed workspaces for new commits by itself (minutes); 0 or absent when it does not. */
  autoCheckMinutes?: number;
  /** How long this workspace's own finished jobs took per commit; null when none is known (or an older server). */
  pace?: MiningPace | null;
  /** What the server has left to work with; null when it does not say. */
  resources?: MiningResources | null;
};
export type MiningPace = { secondsPerCommit: number; commits: number };
export type MiningResources = { freeMemoryMb?: number; freeDiskMb?: number; otherJobs?: number };
export type MiningEstimate = { inRange: number; alreadyMined: number; toMine: number; batchSize: number; batchCount: number };
export type MineRequest =
  | { mode: 'remaining'; model?: string }
  | { mode: 'range'; since: string; until: string; force?: boolean; model?: string }
  /** Tagged commits (releases) first, then the rest unless milestonesOnly; nothing already mined is mined again. */
  | { mode: 'milestones'; milestonesOnly?: boolean; model?: string };

export const ACTIVE_STATUSES = ['queued', 'running'];
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

export function parseJobState(raw: unknown): MiningJobState | null {
  const job = raw as Record<string, unknown> | null;
  if (!job || typeof job.status !== 'string') return null;
  const id = String(job.id ?? job._id ?? '');
  if (!id) return null;
  return {
    id, kind: job.kind === 'scan' || job.kind === 'abstract' ? job.kind : 'mine', status: job.status, stage: typeof job.stage === 'string' ? job.stage : '',
    progress: Math.min(100, Math.max(0, num(job.progress))), error: typeof job.error === 'string' ? job.error : undefined,
    total: num(job.total), processed: num(job.processed), failedCommits: num(job.failedCommits), batchIndex: num(job.batchIndex), batchCount: num(job.batchCount),
    ...(typeof job.errorCode === 'string' ? { errorCode: job.errorCode } : {}), ...(typeof job.retryable === 'boolean' ? { retryable: job.retryable } : {}),
  };
}

const positive = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
export function parsePace(raw: unknown): MiningPace | null {
  const p = raw as Record<string, unknown> | null | undefined, seconds = positive(p?.secondsPerCommit), commits = positive(p?.commits);
  return seconds && commits ? { secondsPerCommit: seconds, commits } : null;
}
export function parseResources(raw: unknown): MiningResources | null {
  const r = raw as Record<string, unknown> | null | undefined;
  const known = Object.fromEntries((['freeMemoryMb', 'freeDiskMb', 'otherJobs'] as const).flatMap(k => { const v = positive(r?.[k]); return v === undefined ? [] : [[k, v]]; }));
  return Object.keys(known).length ? known : null;
}

export async function getMiningOverview(projectId: string, signal?: AbortSignal): Promise<MiningOverview> {
  const body = await apiRequest<{ data?: Record<string, any> }>(`/projects/${encodeURIComponent(projectId)}/mining`, { signal });
  const d = body?.data;
  if (!d?.project || !d.mined) throw new Error('The server returned an invalid mining overview.');
  return {
    project: d.project, history: d.history ?? null,
    mined: { count: num(d.mined.count), firstDate: d.mined.firstDate ?? null, lastDate: d.mined.lastDate ?? null, monthly: Array.isArray(d.mined.monthly) ? d.mined.monthly : [] },
    remaining: typeof d.remaining === 'number' ? d.remaining : null,
    activeJob: parseJobState(d.activeJob), lastJob: parseJobState(d.lastJob),
    autoCheckMinutes: typeof d.autoCheckMinutes === 'number' && d.autoCheckMinutes > 0 ? d.autoCheckMinutes : 0,
    pace: parsePace(d.pace), resources: parseResources(d.resources),
  };
}

/** `force`: count the commits already mined too, as startMining with `force` mines them again. */
export async function getMiningEstimate(projectId: string, since: string, until: string, force: boolean, signal?: AbortSignal): Promise<MiningEstimate> {
  const query = new URLSearchParams({ since, until, ...(force ? { force: 'true' } : {}) });
  const body = await apiRequest<{ data?: MiningEstimate }>(`/projects/${encodeURIComponent(projectId)}/mining/estimate?${query}`, { signal });
  if (!body?.data || typeof body.data.toMine !== 'number') throw new Error('The server returned an invalid estimate.');
  return body.data;
}

/** How many release commits (tagged in Git) are not mined yet. */
export async function getReleaseEstimate(projectId: string): Promise<MiningEstimate> {
  const body = await apiRequest<{ data?: MiningEstimate }>(`/projects/${encodeURIComponent(projectId)}/mining/estimate?mode=milestones&milestonesOnly=true`);
  if (!body?.data || typeof body.data.toMine !== 'number') throw new Error('The server returned an invalid estimate.');
  return body.data;
}

const post = (path: string, payload?: unknown) => apiRequest<{ data?: Record<string, any> }>(path, {
  method: 'POST', headers: payload ? { 'Content-Type': 'application/json' } : undefined, body: payload ? JSON.stringify(payload) : undefined,
});
export const startScan = (projectId: string) => post(`/projects/${encodeURIComponent(projectId)}/scan`);
export const startMining = (projectId: string, request: MineRequest) => post(`/projects/${encodeURIComponent(projectId)}/mine`, request);
export const cancelMiningJob = (jobId: string) => post(`/projects/jobs/${encodeURIComponent(jobId)}/cancel`);
