// The AI reading of which architectural pattern a snapshot follows (GET/POST /projects/:id/architecture/ai-reading). It is
// an inference shown beside the rule-based identification, never instead of it: the server already dropped folders that do
// not exist and counted every arrow from the code. Pure, so it is tested under Node.
import type { Style } from './overview.ts';
import type { ModelArrow, ModelRegion, RegionId, ScopeModel } from './model-view.ts';

export const AI_STYLES = [
  'clean', 'layered', 'hexagonal', 'mvc', 'frontend-components', 'modular-monolith', 'microservices', 'event-driven', 'microkernel', 'unclear',
] as const;
export type AiStyle = typeof AI_STYLES[number];
export type AiShape = 'rings' | 'hexagon' | 'stack' | 'triangle' | 'tiers';
export type AiFlagCode = 'dropped-folders' | 'against-imports' | 'low-placement' | 'overlap';

export interface AiRegion { id: string; part: string; label?: string; rank: number; tier: number; files: number; folders: string[] }
export interface AiSystem {
  root: string;
  style: AiStyle;
  confidence: 'high' | 'medium' | 'low';
  summary: string;
  evidence: { folder: string; reason: string }[];
  shape: AiShape | null;
  regions: AiRegion[];
  arrows: { from: string; to: string; count: number; status: 'ok' | 'against' | 'neutral' }[];
  placed: number;
  files: number;
  rule: { scope: string; style: Style | null; agrees: boolean | null };
  flags: { code: AiFlagCode; count: number; total?: number; examples?: string[] }[];
}
export interface AiReading {
  snapshotId: string;
  language: 'en' | 'vi';
  model: { modelId: string | null; provider: string; model: string; host: string; external: boolean; displayName?: string | null };
  systems: AiSystem[];
  attempts: number;
  usage: { inputTokens: number; outputTokens: number; totalTokens: number } | null;
  latencyMs: number;
  createdAt: string;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';

/** Accepts what the server sent, or null when there is no reading; drops systems it cannot draw or describe. */
export function parseAiReading(raw: unknown): AiReading | null {
  if (!isObject(raw) || !isObject(raw.model) || !Array.isArray(raw.systems)) return null;
  const systems = raw.systems.filter((s): s is AiSystem => isObject(s) && AI_STYLES.includes(s.style as AiStyle) && Array.isArray(s.regions) && Array.isArray(s.arrows))
    .map(s => ({ ...s, evidence: Array.isArray(s.evidence) ? s.evidence : [], flags: Array.isArray(s.flags) ? s.flags : [], rule: isObject(s.rule) ? s.rule : { scope: s.root, style: null, agrees: null } }));
  return {
    snapshotId: String(raw.snapshotId ?? ''), language: raw.language === 'vi' ? 'vi' : 'en',
    model: raw.model as AiReading['model'], systems,
    attempts: Number(raw.attempts) || 1, usage: isObject(raw.usage) ? raw.usage as AiReading['usage'] : null,
    latencyMs: Number(raw.latencyMs) || 0, createdAt: String(raw.createdAt ?? ''),
  };
}

export interface ModelOptionLike { id: string; displayName: string; external: boolean; host?: string }
/** The model the AI reading would ask; `external` when it runs outside the server's network (the page asks first). */
export interface AiModelChoice { id?: string; name: string; external: boolean; host?: string }

/**
 * The model the AI reading will use. A model on the server's own network is preferred: the model chosen for drawing when
 * it is local, else the first local one the user may pick. Without one, the chosen model (or the default) is used even when
 * it is external (PO decision 14/12/2026): the reading only sends folder paths and import counts. Null when there is none.
 */
export function aiReadingModelFor(
  models: { models: ModelOptionLike[]; defaultModelId: string | null; allowUserModelChoice: boolean } | null,
  choice: string | undefined,
  fallback: { enabled: boolean; external: boolean; name: string | null; host?: string | null } | null,
): AiModelChoice | null {
  if (models && models.models.length) {
    const pick = (x: ModelOptionLike): AiModelChoice => ({
      ...(x.id !== models.defaultModelId ? { id: x.id } : {}), name: x.displayName, external: x.external, ...(x.host ? { host: x.host } : {}),
    });
    const current = models.models.find(m => m.id === (choice ?? models.defaultModelId ?? undefined));
    if (current && !current.external) return pick(current);
    if (models.allowUserModelChoice) {
      const local = models.models.find(m => !m.external);
      if (local) return pick(local);
    }
    if (current) return pick(current);
    return models.allowUserModelChoice ? pick(models.models[0]) : null;
  }
  return fallback?.enabled ? { name: fallback.name ?? 'AI', external: fallback.external, ...(fallback.host ? { host: fallback.host } : {}) } : null;
}

/** The AI's reading as a drawing: the same shapes as the rule-based model view, plus rows of boxes for services and modules. */
export function aiScopeModel(system: AiSystem): ScopeModel | null {
  if (!system.shape) return null;
  const regions: ModelRegion[] = system.regions.map(r => ({
    id: r.id as RegionId, layers: [], files: r.files, folders: r.folders, rank: r.rank, tier: r.tier, ...(r.label ? { label: r.label } : {}),
  }));
  const arrows: ModelArrow[] = system.arrows.map(a => ({ from: a.from as RegionId, to: a.to as RegionId, count: a.count, status: a.status }));
  return { scope: system.root, name: system.root, style: system.style === 'unclear' ? null : system.style, shape: system.shape, regions, arrows, outside: [], placed: system.placed, files: system.files };
}
