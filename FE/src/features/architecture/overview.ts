import type { ArchitectureView, ValidationResult } from './types.ts';

// What kind of architecture a snapshot has (council feedback CF-02/CF-03, design 06 §5 and 07 §2), as the server reports
// it from GET /projects/:id/architecture/overview. Pure: no React, so it is tested under Node.

export type Layer =
  | 'presentation' | 'application' | 'domain' | 'infrastructure' | 'model'
  | 'ui-page' | 'ui-component' | 'ui-state' | 'shared' | 'config' | 'other';
export type Style = 'clean' | 'layered' | 'hexagonal' | 'mvc' | 'frontend-components' | 'modular-monolith';
export type Level = 'strong' | 'moderate' | 'weak' | 'none';
export type ViewSource = 'folder' | 'components';

export interface Criterion { id: string; required: boolean; met: boolean; evidence: { count?: number; total?: number; ratio?: number; examples?: string[] } }
export interface StyleResult { style: Style; level: Level; criteria: Criterion[] }
export interface ScopeResult {
  scope: string;
  name: string;
  files: number;
  coverage: { connected: number; files: number; ratio: number };
  layers: { layer: Layer; files: number; folders: string[] }[];
  layerEdges: { from: Layer; to: Layer; count: number }[];
  styles: StyleResult[];
  primary: Style | null;
}
export interface ArchitectureOverview {
  snapshot: { id: string; hash: string; title: string; date: string };
  identification: { coverage: { connected: number; files: number; ratio: number }; scopes: ScopeResult[]; thresholds: { weakBelowCoverage: number; strongCoverage: number } };
  folder: { depth: number; view: ArchitectureView | null; validation: ValidationResult | null };
}

const LEVELS: Level[] = ['none', 'weak', 'moderate', 'strong'];
const STYLES: Style[] = ['clean', 'layered', 'hexagonal', 'mvc', 'frontend-components', 'modular-monolith'];

/** Checks the shape of the server's answer; anything unexpected is an error rather than a half-drawn summary. */
export function parseOverview(data: unknown): ArchitectureOverview {
  const d = data as Partial<ArchitectureOverview> | null;
  if (!d || !d.snapshot || !d.identification || !Array.isArray(d.identification.scopes) || !d.folder) {
    throw new Error('The server returned an invalid architecture overview.');
  }
  for (const scope of d.identification.scopes) {
    if (!Array.isArray(scope.styles) || !Array.isArray(scope.layers) || !Array.isArray(scope.layerEdges)) throw new Error('The server returned an invalid architecture overview.');
    scope.styles = scope.styles.filter(s => STYLES.includes(s.style) && LEVELS.includes(s.level));
  }
  return d as ArchitectureOverview;
}

/** Styles worth showing for a scope, best first: those at Moderate or above, or (when none) the Weak ones as "possible". */
export function shownStyles(scope: ScopeResult): { confirmed: StyleResult[]; possible: StyleResult[] } {
  const sorted = [...scope.styles].sort((a, b) => LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level) || STYLES.indexOf(a.style) - STYLES.indexOf(b.style));
  const confirmed = sorted.filter(s => s.level === 'strong' || s.level === 'moderate');
  // A Weak match only means one required criterion holds; it is shown only when nothing better was found, and only when
  // that criterion is more than a folder name (a met criterion with evidence of dependencies).
  const possible = confirmed.length ? [] : sorted.filter(s => s.level === 'weak' && s.criteria.some(c => c.required && c.met));
  return { confirmed, possible };
}

/**
 * Which view opens first (design 07 §4, US-ARC-01): the Folder view (FACT) when there are no components yet or when too
 * few files have dependencies to trust a grouping; else the suggested components. A choice in the URL always wins.
 */
export function defaultSource(input: { chosen?: ViewSource; hasComponents: boolean; coverage: number | null; threshold: number }): ViewSource {
  if (input.chosen) return input.chosen;
  if (!input.hasComponents) return 'folder';
  if (input.coverage !== null && input.coverage < input.threshold) return 'folder';
  return 'components';
}

const ORDER: Layer[] = ['ui-page', 'presentation', 'ui-component', 'application', 'ui-state', 'model', 'domain', 'infrastructure', 'shared', 'config', 'other'];

/**
 * The layers of a scope in reading order (outside first), with the dependencies between them, for the small layer
 * diagram. Only layers with files; "other" and config go last; at most `limit` dependency arrows, the heaviest first.
 */
export function layerFlow(scope: ScopeResult, limit = 6): { layers: ScopeResult['layers']; edges: ScopeResult['layerEdges'] } {
  const layers = [...scope.layers].filter(l => l.files > 0).sort((a, b) => ORDER.indexOf(a.layer) - ORDER.indexOf(b.layer));
  const known = new Set(layers.map(l => l.layer));
  const edges = scope.layerEdges.filter(e => known.has(e.from) && known.has(e.to) && e.from !== 'other' && e.to !== 'other').slice(0, limit);
  return { layers, edges };
}

export interface StyleSide { style: Style; level: Level }
export interface ScopeChange {
  scope: string;
  name: string;
  before: StyleSide | null;
  after: StyleSide | null;
  /** The main style or its level differs between the two versions. */
  styleChanged: boolean;
  files: [number, number];
  /** Layers whose file count changed, outside first. */
  layers: { layer: Layer; before: number; after: number }[];
}

const mainStyle = (scope: ScopeResult | undefined): StyleSide | null => {
  if (!scope) return null;
  const { confirmed } = shownStyles(scope);
  return confirmed[0] ? { style: confirmed[0].style, level: confirmed[0].level } : null;
};

/**
 * How the architecture changed between two versions, part by part (back end, front end): the main style and its level
 * before and after, and how many files each layer holds. A part present on one side only is listed with zeros on the other.
 */
export function compareOverviews(before: ArchitectureOverview, after: ArchitectureOverview): ScopeChange[] {
  const scopes = new Map<string, { b?: ScopeResult; a?: ScopeResult }>();
  for (const s of before.identification.scopes) scopes.set(s.scope, { ...scopes.get(s.scope), b: s });
  for (const s of after.identification.scopes) scopes.set(s.scope, { ...scopes.get(s.scope), a: s });
  return [...scopes].sort(([x], [y]) => x.localeCompare(y)).map(([scope, { b, a }]) => {
    const bs = mainStyle(b), as = mainStyle(a);
    const counts = new Map<Layer, { before: number; after: number }>();
    for (const l of b?.layers ?? []) counts.set(l.layer, { before: l.files, after: 0 });
    for (const l of a?.layers ?? []) counts.set(l.layer, { before: counts.get(l.layer)?.before ?? 0, after: l.files });
    const layers = [...counts].filter(([, c]) => c.before !== c.after).map(([layer, c]) => ({ layer, ...c }))
      .sort((x, y) => ORDER.indexOf(x.layer) - ORDER.indexOf(y.layer));
    return {
      scope, name: (a ?? b)!.name,
      before: bs, after: as,
      styleChanged: bs?.style !== as?.style || bs?.level !== as?.level,
      files: [b?.files ?? 0, a?.files ?? 0],
      layers,
    };
  });
}
