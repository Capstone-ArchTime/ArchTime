// The architecture drawn in the shape of its own pattern: Clean Architecture as rings, Hexagonal as a hexagon with
// adapters on both sides, a layered system as stacked layers, MVC as a triangle, a component front end as pages over
// components over state. Built only from the server's identification (layers found from folder names, and the imports
// between them), so every box and arrow is a count from the code. Pure, so it is tested under Node.
import type { Layer, ScopeResult, Style } from './overview.ts';

/** `tiers`: rows of boxes, one box per service, module or plug-in (drawn for an AI reading; see ai-reading.ts). */
export type ModelShape = 'rings' | 'hexagon' | 'stack' | 'triangle' | 'tiers';
/** The patterns a drawing can show: the rule-based ones, and those only an AI reading names. */
export type PatternStyle = Style | 'microservices' | 'event-driven' | 'microkernel';
/** A part of the pattern ("Use Cases", "Driven adapters") and the layers ArchTime files under it. */
export type RegionId =
  | 'frameworks' | 'adapters' | 'usecases' | 'entities'
  | 'driving' | 'driven' | 'ports' | 'core'
  | 'presentation' | 'application' | 'domain' | 'infrastructure'
  | 'controller' | 'view' | 'model'
  | 'pages' | 'components' | 'state' | 'shared'
  | 'gateway' | 'services' | 'modules' | 'producers' | 'events' | 'consumers' | 'plugins'
  | `layer:${Layer}`
  /** One box of a part drawn per folder, as `${part}:${folder}`. */
  | `${string}:${string}`;

interface RegionRule { id: RegionId; layers: Layer[]; rank: number }
/**
 * Per pattern, its parts in drawing order (outside or top first). Dependencies are meant to go from a lower rank to a
 * higher one (inwards for rings and the hexagon, downwards for stacks); between parts of the same rank they are neither.
 */
const RULES: Record<Exclude<Style, 'modular-monolith'>, { shape: ModelShape; regions: RegionRule[] }> = {
  clean: { shape: 'rings', regions: [
    { id: 'frameworks', layers: ['infrastructure', 'config'], rank: 0 },
    { id: 'adapters', layers: ['presentation'], rank: 1 },
    { id: 'usecases', layers: ['application'], rank: 2 },
    { id: 'entities', layers: ['domain', 'model'], rank: 3 },
  ] },
  hexagonal: { shape: 'hexagon', regions: [
    { id: 'driving', layers: ['presentation'], rank: 0 },
    { id: 'driven', layers: ['infrastructure', 'config'], rank: 0 },
    { id: 'ports', layers: ['application'], rank: 1 },
    { id: 'core', layers: ['domain', 'model'], rank: 2 },
  ] },
  // The domain model at the bottom: every layer may use it and it uses none of them, as the rule-based checklist counts
  // it (identify.ts); infrastructure serves the application above it. Same order on the server (identifyAi.ts PATTERNS).
  layered: { shape: 'stack', regions: [
    { id: 'presentation', layers: ['presentation'], rank: 0 },
    { id: 'application', layers: ['application'], rank: 1 },
    { id: 'infrastructure', layers: ['infrastructure', 'config'], rank: 2 },
    { id: 'domain', layers: ['domain', 'model'], rank: 3 },
  ] },
  // The controller takes the request, asks the model and picks the view; the view reads the model; the model knows neither.
  mvc: { shape: 'triangle', regions: [
    { id: 'controller', layers: ['presentation'], rank: 0 },
    { id: 'view', layers: ['ui-page'], rank: 1 },
    { id: 'model', layers: ['model', 'domain'], rank: 2 },
  ] },
  'frontend-components': { shape: 'stack', regions: [
    { id: 'pages', layers: ['ui-page'], rank: 0 },
    { id: 'components', layers: ['ui-component'], rank: 1 },
    { id: 'state', layers: ['ui-state'], rank: 2 },
    { id: 'shared', layers: ['shared', 'config'], rank: 3 },
  ] },
};

/** Reading order for a part of the repository whose pattern ArchTime cannot draw (or did not recognise). */
const GENERIC_ORDER: Layer[] = ['ui-page', 'presentation', 'ui-component', 'application', 'ui-state', 'model', 'domain', 'infrastructure', 'shared', 'config'];

export interface ModelRegion {
  id: RegionId;
  layers: Layer[];
  files: number;
  /** Folders behind it, most files first as the server lists them. */
  folders: string[];
  rank: number;
  /** Row in the `tiers` shape. */
  tier?: number;
  /** Folder name for a box of a part drawn per folder. */
  label?: string;
}
export type ArrowStatus = 'ok' | 'against' | 'neutral';
export interface ModelArrow { from: RegionId; to: RegionId; count: number; status: ArrowStatus }
export interface ScopeModel {
  scope: string;
  name: string;
  /** The pattern drawn; null when none was recognised and the layers are only stacked in reading order. */
  style: PatternStyle | null;
  shape: ModelShape;
  regions: ModelRegion[];
  arrows: ModelArrow[];
  /** Layers with files that the pattern has no place for (shared code, "other"), so nothing is silently left out. */
  outside: { layer: Layer; files: number }[];
  /** Files in the scope that sit in a drawn region, out of all its files. */
  placed: number;
  files: number;
}

/**
 * The parts of a pattern drawn in a fixed shape, in drawing order with their ranks; null for a pattern drawn as rows of
 * boxes. An AI reading of the same pattern is drawn with these too (ai-reading.ts), so the two never judge an arrow
 * differently. The server's list for the AI (identifyAi.ts PATTERNS) keeps the same order and ranks.
 */
export function patternRegions(style: string): { id: RegionId; rank: number }[] | null {
  return Object.hasOwn(RULES, style) ? RULES[style as keyof typeof RULES].regions.map(r => ({ id: r.id, rank: r.rank })) : null;
}

/** The pattern to draw: the strongest recognised one ArchTime has a shape for. */
export function modelStyle(scope: Pick<ScopeResult, 'styles' | 'primary'>): Style | null {
  const drawable = (s: Style) => s !== 'modular-monolith';
  if (scope.primary && drawable(scope.primary)) return scope.primary;
  const rank = { strong: 0, moderate: 1, weak: 2, none: 3 } as const;
  const found = scope.styles.filter(s => s.level !== 'none' && drawable(s.style)).sort((a, b) => rank[a.level] - rank[b.level]);
  return found[0]?.style ?? null;
}

export function scopeModel(scope: ScopeResult): ScopeModel {
  const style = modelStyle(scope);
  const files = new Map(scope.layers.map(l => [l.layer, l] as const));
  const rule = style && style !== 'modular-monolith' ? RULES[style] : null;
  const regionRules: RegionRule[] = rule
    ? rule.regions
    : GENERIC_ORDER.filter(l => (files.get(l)?.files ?? 0) > 0).map((l, i) => ({ id: `layer:${l}` as RegionId, layers: [l], rank: i }));
  const regions: ModelRegion[] = regionRules.map(r => ({
    id: r.id, layers: r.layers, rank: r.rank,
    files: r.layers.reduce((n, l) => n + (files.get(l)?.files ?? 0), 0),
    folders: r.layers.flatMap(l => files.get(l)?.folders ?? []),
  }));
  const regionOf = new Map<Layer, ModelRegion>();
  for (const r of regions) for (const l of r.layers) regionOf.set(l, r);

  const merged = new Map<string, ModelArrow>();
  for (const e of scope.layerEdges) {
    const a = regionOf.get(e.from), b = regionOf.get(e.to);
    if (!a || !b || a === b || e.count <= 0) continue;
    const key = `${a.id}>${b.id}`;
    // Without a recognised pattern there is no rule to break, so no arrow is called right or wrong.
    const status: ArrowStatus = !rule || a.rank === b.rank ? 'neutral' : b.rank > a.rank ? 'ok' : 'against';
    const arrow = merged.get(key) ?? { from: a.id, to: b.id, count: 0, status };
    arrow.count += e.count;
    merged.set(key, arrow);
  }
  const arrows = [...merged.values()].sort((x, y) => y.count - x.count || `${x.from}>${x.to}`.localeCompare(`${y.from}>${y.to}`));
  const outside = scope.layers.filter(l => l.files > 0 && !regionOf.has(l.layer)).map(l => ({ layer: l.layer, files: l.files }));
  const placed = regions.reduce((n, r) => n + r.files, 0);
  return { scope: scope.scope, name: scope.name, style, shape: rule?.shape ?? 'stack', regions, arrows, outside, placed, files: scope.files };
}

/** How many arrows each drawing has room for (rings: each way); the rest are listed in words under it. A triangle never has more. */
export const ARROW_ROOM: Record<ModelShape, number> = { rings: 4, hexagon: 8, stack: 6, triangle: 6, tiers: 12 };

/**
 * The arrows a drawing shows, those it has no room for, and, for rows of boxes, the imports inside a row (listed in words,
 * never drawn). Arrows against the pattern come first: they are often a few imports, and they are the ones a reader most
 * needs to see, so the ones left out are the least used arrows that follow the pattern. Then most imports first.
 */
export function drawnArrows(model: Pick<ScopeModel, 'shape' | 'regions' | 'arrows'>): { shown: ModelArrow[]; hidden: ModelArrow[]; sameRow: ModelArrow[] } {
  const room = ARROW_ROOM[model.shape];
  const againstFirst = (arrows: readonly ModelArrow[]) => [...arrows].sort((x, y) => Number(y.status === 'against') - Number(x.status === 'against'));
  const take = (arrows: readonly ModelArrow[]) => { const all = againstFirst(arrows); return { shown: all.slice(0, room), hidden: all.slice(room) }; };
  if (model.shape === 'rings') {
    // Inward arrows run on the left of the rings, outward ones (against the pattern) on the right.
    const inward = take(model.arrows.filter(x => x.status !== 'against')), outward = take(model.arrows.filter(x => x.status === 'against'));
    return { shown: [...inward.shown, ...outward.shown], hidden: [...outward.hidden, ...inward.hidden], sameRow: [] };
  }
  if (model.shape === 'tiers') {
    const tier = new Map(model.regions.map(r => [r.id, r.tier ?? 0]));
    const same = (x: ModelArrow) => tier.get(x.from) === tier.get(x.to);
    return { ...take(model.arrows.filter(x => !same(x))), sameRow: againstFirst(model.arrows.filter(same)) };
  }
  return { ...take(model.arrows), sameRow: [] };
}

/** One model per part of the repository (a back end and a front end are drawn side by side). */
export function architectureModels(scopes: ScopeResult[]): ScopeModel[] {
  return scopes.filter(s => s.layers.some(l => l.files > 0)).map(scopeModel);
}

/** True when a pattern was recognised well enough that its drawing is the clearest first view. */
export function hasModel(scopes: ScopeResult[]): boolean {
  return scopes.some(s => s.styles.some(r => (r.level === 'strong' || r.level === 'moderate') && r.style !== 'modular-monolith'));
}
