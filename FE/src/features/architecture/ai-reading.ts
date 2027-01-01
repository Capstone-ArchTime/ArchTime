// The AI reading of which architectural pattern a snapshot follows (GET/POST /projects/:id/architecture/ai-reading). It is
// an inference shown beside the rule-based identification, never instead of it: the server already dropped folders that do
// not exist and counted every arrow from the code. Pure, so it is tested under Node.
import type { Style } from './overview.ts';
import { patternRegions } from './model-view.ts';
import type { ModelArrow, ModelRegion, RegionId, ScopeModel } from './model-view.ts';

export const AI_STYLES = [
  'clean', 'layered', 'hexagonal', 'mvc', 'frontend-components', 'modular-monolith', 'microservices', 'event-driven', 'microkernel', 'unclear',
] as const;
export type AiStyle = typeof AI_STYLES[number];
export type AiShape = 'rings' | 'hexagon' | 'stack' | 'triangle' | 'tiers';
export type AiFlagCode = 'dropped-folders' | 'against-imports' | 'low-placement' | 'overlap';
export type AiConfidence = 'high' | 'medium' | 'low';
export type AiConfidenceReason = 'no-evidence' | 'low-placement' | 'against-imports';
type AiFlag = { code: AiFlagCode; count: number; total?: number; examples?: string[] };

export interface AiRegion { id: string; part: string; label?: string; rank: number; tier: number; files: number; folders: string[] }
export interface AiSystem {
  root: string;
  style: AiStyle;
  confidence: AiConfidence;
  /** Set when the confidence shown was lowered: what the model said and why (see aiConfidence). */
  confidenceLowered?: { claimed: AiConfidence; reasons: AiConfidenceReason[] };
  summary: string;
  evidence: { folder: string; reason: string }[];
  shape: AiShape | null;
  regions: AiRegion[];
  arrows: { from: string; to: string; count: number; status: 'ok' | 'against' | 'neutral' }[];
  placed: number;
  files: number;
  /** `parts`: the system covers that many rule-based parts, so there is no single result to compare it with. */
  rule: { scope: string; style: Style | null; agrees: boolean | null; parts?: number };
  flags: AiFlag[];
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

export interface ModelOptionLike { id: string; displayName: string; external: boolean; host?: string; available?: boolean }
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
    const usable = models.models.filter(m => m.available !== false);
    const current = usable.find(m => m.id === (choice ?? models.defaultModelId ?? undefined));
    if (current && !current.external) return pick(current);
    if (models.allowUserModelChoice) {
      const local = usable.find(m => !m.external);
      if (local) return pick(local);
    }
    if (current) return pick(current);
    return models.allowUserModelChoice && usable.length ? pick(usable[0]) : null;
  }
  return fallback?.enabled ? { name: fallback.name ?? 'AI', external: fallback.external, ...(fallback.host ? { host: fallback.host } : {}) } : null;
}

const total = (arrows: readonly { count: number }[]) => arrows.reduce((n, a) => n + a.count, 0);

/**
 * The confidence a reading is shown with, as the server decides it (BE identifyAi.ts aiConfidence): the model's own word
 * is shown as "low" when no cited folder is left as evidence, when it placed less than half of the files, or when most
 * imports between the parts go against the pattern. Applied again here so a reading stored before this check, or judged
 * again by the drawing's ranks, is shown the same way.
 */
export function aiConfidence(claimed: AiConfidence, evidence: number, flags: readonly AiFlag[]): Pick<AiSystem, 'confidence' | 'confidenceLowered'> {
  const reasons: AiConfidenceReason[] = [];
  if (evidence === 0) reasons.push('no-evidence');
  if (flags.some(f => f.code === 'low-placement')) reasons.push('low-placement');
  const against = flags.find(f => f.code === 'against-imports');
  if (against && against.total && against.count * 2 > against.total) reasons.push('against-imports');
  return claimed === 'low' || reasons.length === 0 ? { confidence: claimed } : { confidence: 'low', confidenceLowered: { claimed, reasons } };
}

/** `system` with its confidence checked again against its own evidence and flags; the same object when nothing changes. */
const checked = (system: AiSystem): AiSystem => {
  const next = aiConfidence(system.confidenceLowered?.claimed ?? system.confidence, system.evidence.length, system.flags);
  if (next.confidence === system.confidence && JSON.stringify(next.confidenceLowered) === JSON.stringify(system.confidenceLowered)) return system;
  const { confidenceLowered: _, ...rest } = system;
  return { ...rest, ...next };
};

/**
 * A reading as the page shows it. A pattern drawn in a fixed shape (rings, hexagon, stack, triangle) gets every one of its
 * parts, an empty one drawn as such, in the order and with the ranks of the rule-based drawing; its arrows, and the flag
 * that counts those going against the pattern, are judged again by those ranks. So a reading that names only some parts
 * is still drawn, and one stored before a rule changed agrees with the drawing beside it. Rows of boxes (services,
 * modules, plug-ins) are kept as the server sent them.
 */
export function drawnAiSystem(system: AiSystem): AiSystem {
  const parts = system.style === 'unclear' || system.shape === 'tiers' ? null : patternRegions(system.style);
  if (!parts) return checked(system);
  const rank = new Map<string, number>(parts.map(p => [p.id, p.rank]));
  const given = new Map(system.regions.map(r => [r.id, r]));
  // The server only sends parts of the pattern, so every region it sent has a place here.
  const regions: AiRegion[] = parts.map(p => ({ ...(given.get(p.id) ?? { id: p.id, part: p.id, tier: p.rank, files: 0, folders: [] }), rank: p.rank }));
  const arrows = system.arrows.map(a => {
    const from = rank.get(a.from), to = rank.get(a.to);
    if (from === undefined || to === undefined) return a;
    const status: AiSystem['arrows'][number]['status'] = from === to ? 'neutral' : to > from ? 'ok' : 'against';
    return { ...a, status };
  });
  const against = arrows.filter(a => a.status === 'against');
  const flags: AiSystem['flags'] = [
    ...system.flags.filter(f => f.code !== 'against-imports' && f.code !== 'low-placement'),
    ...(against.length ? [{ code: 'against-imports' as const, count: total(against), total: total(arrows), examples: against.slice(0, 3).map(a => `${a.from} → ${a.to}`) }] : []),
    ...system.flags.filter(f => f.code === 'low-placement'),
  ];
  return checked({ ...system, regions, arrows, flags });
}

/** The AI's reading as a drawing: the same shapes as the rule-based model view, plus rows of boxes for services and modules. */
export function aiScopeModel(reading: AiSystem): ScopeModel | null {
  const system = drawnAiSystem(reading);
  if (!system.shape) return null;
  const regions: ModelRegion[] = system.regions.map(r => ({
    id: r.id as RegionId, layers: [], files: r.files, folders: r.folders, rank: r.rank, tier: r.tier, ...(r.label ? { label: r.label } : {}),
  }));
  const arrows: ModelArrow[] = system.arrows.map(a => ({ from: a.from as RegionId, to: a.to as RegionId, count: a.count, status: a.status }));
  return { scope: system.root, name: system.root, style: system.style === 'unclear' ? null : system.style, shape: system.shape, regions, arrows, outside: [], placed: system.placed, files: system.files };
}
