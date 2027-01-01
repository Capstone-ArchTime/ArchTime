import type { UserModelOption, UserModels } from '../llm-api.ts';

// What an AI refinement will be allowed to do, known before it starts: regroup the files, or only name the components
// that clustering found; and whether the workspace's AI credit lets it run at all. Pure; the words are in RefineOutlook.tsx.

export type RefineMode = 'refine' | 'name-only';
/** `files`: the snapshot has more files than are ever regrouped. `request-limit`: the model takes less per request.
 * `too-few-files`, `few-clusters`: the least number of components a regrouping must have cannot be reached. */
export type ModeReason = { kind: 'files'; files?: number; maxFiles?: number } | { kind: 'request-limit'; need?: number; limit?: number } | { kind: 'too-few-files'; files?: number; minFiles?: number }
  | { kind: 'few-clusters'; clusters?: number; minComponents?: number };
export interface AiCredit { enforced: boolean; exhausted: boolean; remainingPercent?: number; resetsAt?: string; owner: 'personal' | 'organization'; organizationId?: string }
export interface Outlook { mode: RefineMode | null; reason: ModeReason | null; credit: AiCredit | null; /** Nothing would run: the server refuses it with 402. */ blocked: boolean; /** The model itself cannot be used until an administrator repairs it. */ unavailable?: true }

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);
const modeOf = (v: unknown): RefineMode | null => (v === 'refine' || v === 'name-only' ? v : null);
/** Only the numbers the server sent: what it leaves out is not shown. */
const numbers = <K extends string>(raw: Record<string, unknown>, keys: readonly K[]) =>
  Object.fromEntries(keys.flatMap(k => { const v = num(raw[k]); return v === undefined ? [] : [[k, v]]; })) as Partial<Record<K, number>>;

export function parseModeReason(raw: unknown): ModeReason | null {
  const r = raw as Record<string, unknown> | null | undefined;
  if (r?.kind === 'files') return { kind: 'files', ...numbers(r, ['files', 'maxFiles']) };
  if (r?.kind === 'request-limit') return { kind: 'request-limit', ...numbers(r, ['need', 'limit']) };
  if (r?.kind === 'too-few-files') return { kind: 'too-few-files', ...numbers(r, ['files', 'minFiles']) };
  if (r?.kind === 'few-clusters') return { kind: 'few-clusters', ...numbers(r, ['clusters', 'minComponents']) };
  return null;
}
export function parseCredit(raw: unknown): AiCredit | null {
  const c = raw as Record<string, unknown> | null | undefined;
  if (typeof c?.exhausted !== 'boolean' || c.owner !== 'personal' && c.owner !== 'organization') return null;
  const left = num(c.remainingPercent);
  return {
    enforced: c.enforced === true, exhausted: c.exhausted, owner: c.owner, ...(left === undefined ? {} : { remainingPercent: Math.min(100, left) }),
    ...(typeof c.resetsAt === 'string' && Number.isFinite(Date.parse(c.resetsAt)) ? { resetsAt: c.resetsAt } : {}),
    ...(c.owner === 'organization' && typeof c.organizationId === 'string' ? { organizationId: c.organizationId } : {}),
  };
}

/**
 * Whether a request could run with the model that would be used, and whether another one may be picked when it could not.
 * `enabled` is what the server says of its own default only: a model picked here, or an organization's default, can work
 * without it. Older servers do not say which models work, and then its word is all there is.
 */
export function aiAccess(models: UserModels | null, chosen: UserModelOption | undefined, enabled: boolean): { ready: boolean; mustChoose: boolean } {
  const ready = chosen?.available ?? enabled;
  return { ready, mustChoose: !ready && !!models?.allowUserModelChoice && models.models.some(m => m.available === true && m.id !== chosen?.id) };
}

/** For the model that would be used; an older server tells the mode for the snapshot's size only. */
export function refineOutlook(models: UserModels | null, chosen: UserModelOption | undefined): Outlook {
  const credit = parseCredit(models?.credit), own = modeOf(chosen?.mode), general = modeOf(models?.mode), mode = own ?? general;
  const reason = mode !== 'name-only' ? null
    : parseModeReason(own ? chosen?.modeReason : models?.modeReason) ?? (general === 'name-only' ? { kind: 'files' as const, ...numbers({ files: models?.files }, ['files']) } : null);
  const spent = !!credit && credit.enforced && credit.exhausted, unavailable = !spent && chosen?.available === false;
  return { mode, reason, credit, blocked: spent || unavailable, ...(unavailable ? { unavailable } : {}) };
}
