import type { ArchitectureView, ValidationResult } from './types.ts';

// What kind of architecture a snapshot has (council feedback CF-02/CF-03, design 06 §5 and 07 §2), as the server reports
// it from GET /projects/:id/architecture/overview. Pure: no React, so it is tested under Node.

export type Layer =
  | 'presentation' | 'application' | 'domain' | 'infrastructure' | 'model'
  | 'ui-page' | 'ui-component' | 'ui-state' | 'shared' | 'config' | 'other';
export type Style = 'clean' | 'layered' | 'hexagonal' | 'mvc' | 'frontend-components' | 'modular-monolith';
export type Level = 'strong' | 'moderate' | 'weak' | 'none';
/** `model`: the layers drawn in the shape of their pattern (model-view.ts). */
export type ViewSource = 'model' | 'folder' | 'components';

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
/** CF-04 (design 06 §6): what ArchTime can show for the repository; `level` is refined by the snapshot's coverage. */
export type SuitabilityLevel = 'supported' | 'partial' | 'limited' | 'unsupported';
export interface Suitability {
  level: SuitabilityLevel;
  scanLevel: SuitabilityLevel;
  reasons: { code: string; text: string }[];
  primaryLanguage: string | null;
  tsJsShare: number;
  sourceFiles: number;
  languages: { language: string; files: number }[];
  tags: number;
  monorepo: boolean;
  frameworks: string[];
  checkedAt: string;
}
export interface ArchitectureOverview {
  snapshot: { id: string; hash: string; title: string; date: string };
  identification: { coverage: { connected: number; files: number; ratio: number }; scopes: ScopeResult[]; thresholds: { weakBelowCoverage: number; strongCoverage: number } };
  folder: { depth: number; view: ArchitectureView | null; validation: ValidationResult | null };
  /** Null before a scan recorded it (or from an older server). */
  suitability: Suitability | null;
  /** How the snapshot was chosen when none was asked for (decision Q-30); absent when one was asked for, or from an older server. */
  timeline?: TimelineInfo;
}

/** The server's answer on the default snapshot (BE domain/mining/timeline.ts). */
export interface TimelineInfo {
  /**
   * 'default-branch': the newest mined commit of the default branch's first-parent line; 'latest-date': that line is not
   * read yet; 'default-branch-unmined': the line was read but none of its commits is mined, so the newest snapshot by date
   * is shown and may belong to another branch.
   */
  basis: 'default-branch' | 'latest-date' | 'default-branch-unmined';
  branch: string | null;
  /** Full hash of the branch's tip when mining read it. */
  head: string | null;
  /** Whether the snapshot shown is that tip (false: the tip is not mined yet, an older commit of the line is shown). */
  headMined: boolean;
}

/** The timeline in a server answer, or undefined when it is missing or not understood. */
export function parseTimeline(value: unknown): TimelineInfo | undefined {
  const t = value as Partial<TimelineInfo> | null | undefined;
  if (!t || (t.basis !== 'default-branch' && t.basis !== 'latest-date' && t.basis !== 'default-branch-unmined')) return undefined;
  return {
    basis: t.basis,
    branch: typeof t.branch === 'string' && t.branch ? t.branch : null,
    head: typeof t.head === 'string' && t.head ? t.head : null,
    headMined: t.headMined === true,
  };
}

/**
 * What the header says about the snapshot shown by default: the default branch's tip ('tip'), an older commit of that
 * branch because the tip is not mined yet ('behind', with the tip's short hash), or the newest snapshot by date because
 * mining has not read the default branch yet ('date'), or because none of the default branch's commits is mined yet
 * ('unmined', with the branch's tip).
 */
export function describeTimeline(t: TimelineInfo | undefined): { kind: 'tip' | 'behind' | 'date' | 'unmined'; branch: string; head: string } | null {
  if (!t) return null;
  const branch = t.branch ?? '';
  if (t.basis === 'latest-date') return { kind: 'date', branch, head: '' };
  if (t.basis === 'default-branch-unmined') return { kind: 'unmined', branch, head: t.head ? t.head.slice(0, 7) : '' };
  return t.headMined || !t.head ? { kind: 'tip', branch, head: '' } : { kind: 'behind', branch, head: t.head.slice(0, 7) };
}

const SUITABILITY: SuitabilityLevel[] = ['supported', 'partial', 'limited', 'unsupported'];

/** The suitability in a server answer, or null when it is missing or not understood. */
export function parseSuitability(value: unknown): Suitability | null {
  const s = value as Partial<Suitability> | null | undefined;
  if (!s || !SUITABILITY.includes(s.level as SuitabilityLevel)) return null;
  return {
    level: s.level as SuitabilityLevel,
    scanLevel: SUITABILITY.includes(s.scanLevel as SuitabilityLevel) ? s.scanLevel as SuitabilityLevel : s.level as SuitabilityLevel,
    reasons: Array.isArray(s.reasons) ? s.reasons.filter(r => r && typeof r.code === 'string' && typeof r.text === 'string') : [],
    primaryLanguage: typeof s.primaryLanguage === 'string' ? s.primaryLanguage : null,
    tsJsShare: Number(s.tsJsShare) || 0, sourceFiles: Number(s.sourceFiles) || 0,
    languages: Array.isArray(s.languages) ? s.languages.filter(l => l && typeof l.language === 'string').map(l => ({ language: l.language, files: Number(l.files) || 0 })) : [],
    tags: Number(s.tags) || 0, monorepo: s.monorepo === true,
    frameworks: Array.isArray(s.frameworks) ? s.frameworks.filter((f): f is string => typeof f === 'string') : [],
    checkedAt: typeof s.checkedAt === 'string' ? s.checkedAt : '',
  };
}

/** Components are labelled experimental and the Folder view opens first for limited repositories (design 06 §6.2). */
export const isExperimental = (s: Pick<Suitability, 'level'> | null | undefined) => s?.level === 'limited' || s?.level === 'unsupported';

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
  d.suitability = parseSuitability(d.suitability);
  const timeline = parseTimeline(d.timeline);
  if (timeline) d.timeline = timeline; else delete d.timeline;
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
 * Which view opens first (design 07 §4, US-ARC-01, Q-20): the Folder view (FACT) when there are no components yet or when
 * too few files have dependencies to trust a grouping; else the suggested components, which answer "what are the parts
 * and how do they connect". The pattern drawing ("As its pattern") is one click away, never the first picture. A choice
 * in the URL always wins.
 */
/** The exact share of files with an import, for comparing with a threshold; `coverage.ratio` is rounded for showing. */
export const coverageShare = (coverage: { connected: number; files: number }) => (coverage.files ? coverage.connected / coverage.files : 0);

export function defaultSource(input: { chosen?: ViewSource; hasComponents: boolean; coverage: number | null; threshold: number; experimental?: boolean }): ViewSource {
  if (input.chosen) return input.chosen;
  if (!input.hasComponents || input.experimental) return 'folder';
  if (input.coverage !== null && input.coverage < input.threshold) return 'folder';
  return 'components';
}

/**
 * The overview to show, or null while it is loading: the one asked for this page (`key`), and never one of another snapshot
 * than the page's data (after mining, the data can name the new snapshot before its overview arrives; exports and file
 * links would then name a commit the drawing is not of). A refinement of the same snapshot keeps the overview shown.
 */
export function shownOverview<T extends { snapshot: { id: string } }>(load: { key: string; data: T | null } | null, key: string, snapshotId: string | null | undefined): T | null {
  if (!load || load.key !== key || !load.data) return null;
  return snapshotId && load.data.snapshot.id !== snapshotId ? null : load.data;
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
  /** Whether the part exists in both versions, or only in the earlier or the later one (the parts were split differently). */
  presence: 'both' | 'before' | 'after';
  /** The main style or its level differs between the two versions; never for a part that exists in one version only. */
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
      presence: b && a ? 'both' : b ? 'before' : 'after',
      styleChanged: !!b && !!a && (bs?.style !== as?.style || bs?.level !== as?.level),
      files: [b?.files ?? 0, a?.files ?? 0],
      layers,
    };
  });
}

/**
 * The two versions were split into different parts (V-08): a folder grew past or fell below the size that makes it a part
 * of its own. The architecture of the code may be the same; comparing part by part then says little.
 */
export function partsChanged(before: ArchitectureOverview, after: ArchitectureOverview): boolean {
  const key = (o: ArchitectureOverview) => o.identification.scopes.map(s => s.scope).sort().join('\n');
  return key(before) !== key(after);
}
