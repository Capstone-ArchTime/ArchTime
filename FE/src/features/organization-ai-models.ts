// Which AI models the projects of an organization may use (GET/PUT /organizations/:id/ai-models). An administrator offers
// models and says what each may read; an owner of the organization chooses among them. Pure helpers are tested under Node.
import { apiRequest } from '@/api/client';
import type { DataAccess } from './llm-api';

export interface OrgModelOption { id: string; displayName: string; provider: string; model: string; host: string; external: boolean; dataAccess: DataAccess }
export interface OrgAiModels {
  models: OrgModelOption[];
  /** Empty: no limit, every offered model is available. */
  allowed: string[];
  defaultModelId: string | null;
  systemDefaultModelId: string | null;
  canEdit: boolean;
  updatedAt: string | null;
}

const base = (orgId: string) => `/organizations/${encodeURIComponent(orgId)}/ai-models`;

function parse(body: { data?: unknown } | undefined): OrgAiModels {
  const d = body?.data as Partial<OrgAiModels> | undefined;
  if (!d || !Array.isArray(d.models) || !Array.isArray(d.allowed)) throw new Error('The server returned an invalid list of AI models.');
  return {
    models: d.models, allowed: d.allowed, defaultModelId: d.defaultModelId ?? null, systemDefaultModelId: d.systemDefaultModelId ?? null,
    canEdit: d.canEdit === true, updatedAt: d.updatedAt ?? null,
  };
}

export async function getOrgAiModels(orgId: string, signal?: AbortSignal): Promise<OrgAiModels> {
  return parse(await apiRequest(base(orgId), { signal }));
}

export async function saveOrgAiModels(orgId: string, choice: { allowed: string[]; defaultModelId: string | null }): Promise<OrgAiModels> {
  return parse(await apiRequest(base(orgId), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(choice) }));
}

/** The model a project of the organization uses when nobody picks one, as the server works it out (resolveForProject). */
export function effectiveDefault(choice: { allowed: string[]; defaultModelId: string | null }, systemDefaultModelId: string | null): string | null {
  if (!choice.allowed.length) return systemDefaultModelId;
  if (choice.defaultModelId && choice.allowed.includes(choice.defaultModelId)) return choice.defaultModelId;
  return systemDefaultModelId && choice.allowed.includes(systemDefaultModelId) ? systemDefaultModelId : choice.allowed[0];
}

/** A default that is no longer allowed is dropped, so what is saved is always valid. */
export function toggleAllowed(choice: { allowed: string[]; defaultModelId: string | null }, id: string, on: boolean) {
  const allowed = on ? [...new Set([...choice.allowed, id])] : choice.allowed.filter(x => x !== id);
  return { allowed, defaultModelId: choice.defaultModelId && allowed.includes(choice.defaultModelId) ? choice.defaultModelId : null };
}
