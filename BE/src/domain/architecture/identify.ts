// What kind of architecture a snapshot has, said in a way a newcomer can check (design 06 §5, council feedback CF-02/CF-03).
//
// This is a presentation layer over the mined file dependencies. It never changes the extraction, the clustering or the
// frozen research method (ARCHTIME_METHOD=v1): it only reads `fileDependencies` and folder names. Its results are
// product hints, not research results, and are never reported as such.
//
// Rules (design 06 §5.1):
// - No made-up confidence numbers. Each style is a checklist of required and supporting criteria, each with its evidence;
//   the level follows from how many are met: Strong = every required one + at least two supporting ones (or all, when a
//   style has fewer) and coverage >= 60 %; Moderate = every required one; Weak = at least one required one; else None.
// - Coverage (share of files with at least one internal dependency) is always reported, and below 40 % no style goes
//   above Weak, because the extractor misses dependencies. The 40 / 60 % thresholds are ASSUMPTIONS to be tuned on the dev set.
// - A repository may have several styles (a back end and a front end), or none.

import { groupByDirectory } from './baseline.js';
import type { MappingComponent } from './buildView.js';
import { roleOfFile, titleCase } from './naming.js';
import type { ComponentRole } from './types.js';

export type Layer =
  | 'presentation' | 'application' | 'domain' | 'infrastructure' | 'model'
  | 'ui-page' | 'ui-component' | 'ui-state' | 'shared' | 'config' | 'other';
export type Style = 'clean' | 'layered' | 'hexagonal' | 'mvc' | 'frontend-components' | 'modular-monolith';
export type Level = 'strong' | 'moderate' | 'weak' | 'none';

export interface Criterion {
  id: string;
  required: boolean;
  met: boolean;
  /** Numbers and examples that let a reader check the criterion. */
  evidence: { count?: number; total?: number; ratio?: number; examples?: string[] };
}
export interface StyleResult { style: Style; level: Level; criteria: Criterion[] }
export interface LayerSummary { layer: Layer; files: number; folders: string[] }
export interface LayerEdge { from: Layer; to: Layer; count: number }
export interface ScopeResult {
  /** Folder the scope covers ('' = the whole repository). */
  scope: string;
  name: string;
  files: number;
  coverage: { connected: number; files: number; ratio: number };
  layers: LayerSummary[];
  layerEdges: LayerEdge[];
  styles: StyleResult[];
  /**
   * The style shown first: the highest level; null when nothing reaches Moderate. On a tie Clean comes before Layered: both
   * can only tie when the application does not call infrastructure, which is what makes it Clean.
   */
  primary: Style | null;
}
export interface ArchitectureIdentification {
  coverage: { connected: number; files: number; ratio: number };
  scopes: ScopeResult[];
  thresholds: { weakBelowCoverage: number; strongCoverage: number };
}

export const COVERAGE_CAP = 0.4;
export const STRONG_COVERAGE = 0.6;
const LAYERED_DIRECTION = 0.85;
const MODULE_CROSS_LIMIT = 0.2;
const EXAMPLES = 3;

// A folder name says which layer a file is in; the first folder (from the scope root) that names a layer wins, with two
// exceptions found on public reference repositories: a .NET project folder is read by its last part
// (`Clean.Architecture.Core`), and a shared-code name (lib, common...) or a project folder followed by a core layer folder
// is only where the code lives (`lib/domain/...`, `App.Web/Domain/...`).
const SEGMENT_LAYER: [Layer, RegExp][] = [
  ['presentation', /^(controllers?|routes?|routers?|handlers?|presentation|endpoints?|middlewares?|api|http|rest|graphql|resolvers?)$/],
  ['application', /^(services?|use-?cases?|usecases|application|interactors?|workflows?)$/],
  ['domain', /^(domain|entities|entity|aggregates?|value-?objects?)$/],
  ['infrastructure', /^(infrastructure|infra|repositor(y|ies)|persistence|database|db|dao|daos|adapters?|gateways?|clients?|providers?|integrations?)$/],
  ['model', /^(models?|schemas?)$/],
  ['ui-page', /^(pages|views|screens|templates)$/],
  ['ui-component', /^(components?|widgets?)$/],
  ['ui-state', /^(hooks|stores?|features|contexts?|state|redux|slices)$/],
  ['config', /^(config|configs|configuration|settings)$/],
  ['shared', /^(shared|common|utils?|helpers?|lib|libs)$/],
];
const PORTS = /^(ports?|interfaces|contracts)$/;
const ADAPTERS = /^(adapters?)$/;
/** Ports and adapters named by the file instead of the folder: `user.repository.port.ts`, `PaymentPort.java`, `mail-adapter.ts`. */
const PORT_FILE = /(?:[._-]port|[a-z0-9]Port)$/;
const ADAPTER_FILE = /(?:[._-]adapter|[a-z0-9]Adapter)$/;
const baseName = (file: string) => (file.split('/').pop() ?? '').replace(/\.[^.]+$/, '');
const CORE_LAYERS: Layer[] = ['presentation', 'application', 'domain', 'infrastructure'];
const LAYER_NAME = /^(presentation|application|domain|infrastructure)$/;
/** The last part of a .NET project folder (`NimblePros.SampleToDo.Core`) and the layer it names. */
const PROJECT_LAYER: Record<string, Layer> = {
  core: 'domain', domain: 'domain', usecases: 'application', application: 'application',
  infrastructure: 'infrastructure', infra: 'infrastructure', persistence: 'infrastructure', data: 'infrastructure',
  web: 'presentation', api: 'presentation', webapi: 'presentation', presentation: 'presentation',
};
/** A front end's router folder holds its pages (`src/app/routes/...`), not a back end's HTTP routes. */
const FRONTEND_ROUTES = /^(routes?|routers?)$/;
const FRONTEND_FILE = /\.(tsx|jsx|vue|svelte)$/i;
const CONTROLLERS = /^(controllers?)$/;
const VIEWS = /^(views|templates|pages)$/;
const MODULE_CONTAINERS = /^(modules|features|packages|domains|bounded-contexts|contexts|apps)$/;

/** A share rounded to three decimals, for showing only: thresholds are compared with the exact share (coverageShare). */
const ratio = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : 0);
/** The exact share of files with an import. `coverage.ratio` is rounded, so 999 of 2 500 files would read as 0.4. */
export const coverageShare = (coverage: { connected: number; files: number }) => (coverage.files ? coverage.connected / coverage.files : 0);
const segmentsOf = (file: string, scope: string) => (scope ? file.slice(scope.length + 1) : file).toLowerCase().split('/').slice(0, -1);

const segmentLayer = (segment: string): Layer | null => {
  // A .NET project folder: `Company.Product.Core` is the Core project; a plain folder with a dot (`v1.2`) is not.
  if (segment.includes('.')) return PROJECT_LAYER[segment.split('.').pop()!] ?? null;
  for (const [layer, re] of SEGMENT_LAYER) if (re.test(segment)) return layer;
  return null;
};

/** The layer of a file and the folder name that decided it. */
function layerMatch(file: string, scope: string): { layer: Layer; segment: string | null } {
  const named = segmentsOf(file, scope).map(segment => ({ segment, layer: segmentLayer(segment) })).filter((m): m is { segment: string; layer: Layer } => m.layer !== null);
  if (!named.length) return { layer: 'other', segment: null };
  // `lib/domain/...` and `App.Web/Domain/...`: a shared-code name or a project name only says where the code lives when
  // a core layer folder is named below it.
  // A project folder gives way only to a folder that names the layer outright (`Core/Services` stays in the Core project).
  const inner = named.slice(1).filter(m => CORE_LAYERS.includes(m.layer) && !m.segment.includes('.'));
  if (named[0].layer === 'shared') return inner[0] ?? named[0];
  if (named[0].segment.includes('.')) return inner.find(m => LAYER_NAME.test(m.segment)) ?? named[0];
  return named[0];
}

export function layerOf(file: string, scope = ''): Layer {
  return layerMatch(file, scope).layer;
}
const hasSegment = (file: string, scope: string, re: RegExp) => segmentsOf(file, scope).some(s => re.test(s));

/** The folder a layer was recognised by, for the evidence ("BE/src/domain"). */
function layerFolder(file: string, scope: string): string {
  const parts = file.split('/');
  const offset = scope ? scope.split('/').length : 0;
  const decided = layerMatch(file, scope).segment;
  for (let i = offset; i < parts.length - 1; i++) {
    if (parts[i].toLowerCase() === decided) return parts.slice(0, i + 1).join('/');
  }
  return parts.slice(0, -1).join('/') || '(root)';
}

/**
 * Parts of a repository analysed on their own: first-level folders (below a chain of single folders) holding at least
 * 20 % of the files and 10 files, when there are two or more of them (a back end and a front end). Else the whole repository.
 * Large folders named after layers (domain, application, infrastructure...) are layers of one part, not parts: when two
 * or more of them are large, their parent is analysed as one part, so the layers and the imports between them are kept.
 */
export function scopesOf(files: string[]): string[] {
  let prefix: string[] = [];
  for (;;) {
    const next = new Set(files.map(f => f.split('/')[prefix.length]));
    const deeper = files.every(f => f.split('/').length > prefix.length + 1);
    if (next.size !== 1 || !deeper) break;
    prefix = [...prefix, [...next][0]];
  }
  const counts = new Map<string, number>();
  for (const f of files) {
    const parts = f.split('/');
    if (parts.length <= prefix.length + 1) continue;
    const top = parts.slice(0, prefix.length + 1).join('/');
    counts.set(top, (counts.get(top) ?? 0) + 1);
  }
  const big = [...counts].filter(([, n]) => n >= 10 && n >= files.length * 0.2).map(([folder]) => folder).sort();
  const namesLayer = (folder: string) => layerOf(`${folder.split('/').pop()}/file`) !== 'other';
  if (big.filter(namesLayer).length >= 2) return [prefix.join('/')];
  return big.length >= 2 ? big : [prefix.join('/')];
}

function levelOf(criteria: Criterion[], coverage: number): Level {
  const required = criteria.filter(c => c.required);
  const supporting = criteria.filter(c => !c.required);
  const requiredMet = required.filter(c => c.met).length;
  const supportingMet = supporting.filter(c => c.met).length;
  let level: Level = 'none';
  if (requiredMet === required.length) {
    level = supportingMet >= Math.min(2, supporting.length) && coverage >= STRONG_COVERAGE ? 'strong' : 'moderate';
  } else if (requiredMet > 0) level = 'weak';
  if (coverage < COVERAGE_CAP && (level === 'strong' || level === 'moderate')) level = 'weak';
  return level;
}

const RANK: Partial<Record<Layer, number>> = { presentation: 0, application: 1, infrastructure: 2 };
const LEVEL_ORDER: Level[] = ['none', 'weak', 'moderate', 'strong'];
// On a tie Hexagonal comes first: it can only reach the level of Clean with ports and adapters actually present, the more
// specific claim. Then Clean before Layered (see ScopeResult.primary).
const STYLE_ORDER: Style[] = ['hexagonal', 'clean', 'layered', 'mvc', 'modular-monolith', 'frontend-components'];

function analyseScope(scope: string, allFiles: string[], allEdges: { source: string; target: string }[]): ScopeResult {
  const inScope = (f: string) => !scope || f.startsWith(`${scope}/`);
  const files = allFiles.filter(inScope);
  const fileSet = new Set(files);
  const edges = allEdges.filter(e => fileSet.has(e.source) && fileSet.has(e.target) && e.source !== e.target);
  const connectedSet = new Set(edges.flatMap(e => [e.source, e.target]));
  const coverage = { connected: connectedSet.size, files: files.length, ratio: ratio(connectedSet.size, files.length) };

  // In a front end (most files are components: .tsx, .jsx, .vue, .svelte), a router folder holds pages.
  const frontEnd = files.filter(f => FRONTEND_FILE.test(f)).length >= files.length / 2;
  const layer = new Map(files.map(f => {
    const match = layerMatch(f, scope);
    return [f, frontEnd && match.layer === 'presentation' && match.segment && FRONTEND_ROUTES.test(match.segment) ? 'ui-page' : match.layer];
  }));
  const byLayer = new Map<Layer, string[]>();
  for (const f of files) byLayer.set(layer.get(f)!, [...(byLayer.get(layer.get(f)!) ?? []), f]);
  const layers: LayerSummary[] = [...byLayer].map(([l, members]) => ({
    layer: l, files: members.length, folders: [...new Set(members.map(m => layerFolder(m, scope)))].sort().slice(0, EXAMPLES),
  })).sort((a, b) => b.files - a.files);
  const pairCount = new Map<string, number>();
  for (const e of edges) {
    const from = layer.get(e.source)!, to = layer.get(e.target)!;
    if (from === to) continue;
    pairCount.set(`${from}>${to}`, (pairCount.get(`${from}>${to}`) ?? 0) + 1);
  }
  const layerEdges: LayerEdge[] = [...pairCount].map(([k, count]) => { const [from, to] = k.split('>') as Layer[]; return { from, to, count }; })
    .sort((a, b) => b.count - a.count);
  const has = (l: Layer) => (byLayer.get(l)?.length ?? 0) > 0;
  const edgesBetween = (from: (l: Layer) => boolean, to: (l: Layer) => boolean) => edges.filter(e => from(layer.get(e.source)!) && to(layer.get(e.target)!));
  const sample = (list: { source: string; target: string }[]) => list.slice(0, EXAMPLES).map(e => `${e.source} → ${e.target}`);

  // ── Layered ──
  // `models` (an ORM's models, as in routes → services → models) is the data tier of a layered back end, beside infrastructure.
  const tier = (l: Layer): Layer => (l === 'model' ? 'infrastructure' : l);
  const core: Layer[] = ['presentation', 'application', 'domain', 'infrastructure'];
  const present = core.filter(l => files.some(f => tier(layer.get(f)!) === l));
  const crossLayer = edges.filter(e => {
    const a = tier(layer.get(e.source)!), b = tier(layer.get(e.target)!);
    return a !== b && core.includes(a) && core.includes(b);
  });
  const wrongWay = crossLayer.filter(e => {
    const a = tier(layer.get(e.source)!), b = tier(layer.get(e.target)!);
    if (b === 'domain') return false; // the domain model may be used from every layer
    if (a === 'domain') return true; // the domain depends on nothing above it
    return (RANK[a] ?? 0) > (RANK[b] ?? 0);
  });
  const rightWay = crossLayer.length - wrongWay.length;
  const skipping = edgesBetween(l => l === 'presentation', l => tier(l) === 'infrastructure');
  const fromPresentation = edges.filter(e => layer.get(e.source) === 'presentation' && layer.get(e.target) !== 'presentation');
  const cyclePairs = layerEdges.filter(e => core.includes(e.from) && core.includes(e.to) && pairCount.has(`${e.to}>${e.from}`) && e.from < e.to);
  const layered: Criterion[] = [
    { id: 'layers-present', required: true, met: present.length >= 3, evidence: { count: present.length, total: core.length, examples: present } },
    { id: 'layer-direction', required: true, met: crossLayer.length >= 5 && rightWay / crossLayer.length >= LAYERED_DIRECTION, evidence: { count: rightWay, total: crossLayer.length, ratio: ratio(rightWay, crossLayer.length), examples: sample(wrongWay) } },
    { id: 'no-layer-skipping', required: false, met: fromPresentation.length > 0 && skipping.length / fromPresentation.length < 0.1, evidence: { count: skipping.length, total: fromPresentation.length, ratio: ratio(skipping.length, fromPresentation.length), examples: sample(skipping) } },
    { id: 'no-layer-cycles', required: false, met: crossLayer.length > 0 && cyclePairs.length === 0, evidence: { count: cyclePairs.length, examples: cyclePairs.map(c => `${c.from} ⇄ ${c.to}`) } },
  ];

  // ── Clean architecture ──
  // Clean and Layered share their folder names (domain, application, infrastructure, presentation) and, with the domain at
  // the bottom of Layered, the direction of every import but one: the application calling infrastructure. Layered allows it
  // (services call the data access below them); Clean forbids it (infrastructure implements interfaces the application
  // declares). So dependency inversion is required for Clean, or a classic layered back end reads as Clean.
  // Ports by folder or by file name (`user.repository.port.ts`): importing one is depending on an abstraction, wherever it sits.
  const portFiles = new Set(files.filter(f => hasSegment(f, scope, /^ports?$/) || PORT_FILE.test(baseName(f))));
  const domainOut = edgesBetween(l => l === 'domain', l => l === 'infrastructure' || l === 'presentation' || l === 'application');
  const appToPresentation = edgesBetween(l => l === 'application', l => l === 'presentation');
  const appToInfra = edgesBetween(l => l === 'application', l => l === 'infrastructure').filter(e => !portFiles.has(e.target));
  const appOut = edges.filter(e => layer.get(e.source) === 'application' && layer.get(e.target) !== 'application');
  const inward = edgesBetween(l => l === 'infrastructure', l => l === 'domain' || l === 'application');
  const ports = files.filter(f => hasSegment(f, scope, PORTS) || PORT_FILE.test(baseName(f)));
  const clean: Criterion[] = [
    { id: 'domain-present', required: true, met: has('domain') && has('application'), evidence: { count: (byLayer.get('domain')?.length ?? 0) + (byLayer.get('application')?.length ?? 0), examples: [...(layers.find(l => l.layer === 'domain')?.folders ?? []), ...(layers.find(l => l.layer === 'application')?.folders ?? [])].slice(0, EXAMPLES) } },
    { id: 'domain-independent', required: true, met: has('domain') && domainOut.length === 0, evidence: { count: domainOut.length, examples: sample(domainOut) } },
    { id: 'application-not-presentation', required: false, met: has('application') && appToPresentation.length === 0, evidence: { count: appToPresentation.length, examples: sample(appToPresentation) } },
    { id: 'dependency-inversion', required: true, met: appOut.length > 0 && appToInfra.length / appOut.length < 0.1, evidence: { count: appToInfra.length, total: appOut.length, ratio: ratio(appToInfra.length, appOut.length), examples: sample(appToInfra) } },
    { id: 'interfaces-present', required: false, met: ports.length > 0, evidence: { count: ports.length, examples: ports.slice(0, EXAMPLES) } },
    { id: 'infrastructure-points-inward', required: false, met: inward.length > 0, evidence: { count: inward.length, examples: sample(inward) } },
  ];

  // ── Hexagonal ──
  // Ports and adapters by folder or by file name; with ports present, infrastructure that implements one is an adapter too.
  // Shared code named like one (`common/PersistenceAdapter.java`, an annotation) is not an adapter.
  const adapterFiles = new Set(files.filter(f => !portFiles.has(f) && (hasSegment(f, scope, ADAPTERS) || (ADAPTER_FILE.test(baseName(f)) && layer.get(f) !== 'shared'))));
  for (const e of edges) if (portFiles.has(e.target) && !portFiles.has(e.source) && layer.get(e.source) === 'infrastructure') adapterFiles.add(e.source);
  const coreToAdapters = edges.filter(e => !adapterFiles.has(e.source) && (layer.get(e.source) === 'domain' || layer.get(e.source) === 'application') && adapterFiles.has(e.target));
  const adaptersToPorts = edges.filter(e => adapterFiles.has(e.source) && portFiles.has(e.target));
  const hexagonal: Criterion[] = [
    { id: 'ports-and-adapters', required: true, met: portFiles.size > 0 && adapterFiles.size > 0, evidence: { count: portFiles.size + adapterFiles.size, examples: [...portFiles, ...adapterFiles].slice(0, EXAMPLES) } },
    { id: 'core-not-adapters', required: true, met: adapterFiles.size > 0 && coreToAdapters.length === 0, evidence: { count: coreToAdapters.length, examples: sample(coreToAdapters) } },
    { id: 'adapters-use-ports', required: false, met: adaptersToPorts.length > 0, evidence: { count: adaptersToPorts.length, examples: sample(adaptersToPorts) } },
  ];

  // ── MVC ──
  const controllerFiles = new Set(files.filter(f => hasSegment(f, scope, CONTROLLERS)));
  const modelFiles = new Set(files.filter(f => layer.get(f) === 'model' || hasSegment(f, scope, /^(models?)$/)));
  const viewFiles = new Set(files.filter(f => hasSegment(f, scope, VIEWS)));
  const controllerOut = edges.filter(e => controllerFiles.has(e.source) && !controllerFiles.has(e.target));
  const controllerToModel = controllerOut.filter(e => modelFiles.has(e.target));
  const viewToController = edges.filter(e => viewFiles.has(e.source) && controllerFiles.has(e.target));
  const mvc: Criterion[] = [
    { id: 'mvc-folders', required: true, met: controllerFiles.size > 0 && modelFiles.size > 0 && viewFiles.size > 0, evidence: { count: [controllerFiles, modelFiles, viewFiles].filter(s => s.size > 0).length, total: 3 } },
    { id: 'controllers-use-models', required: true, met: controllerOut.length > 0 && controllerToModel.length / controllerOut.length >= 0.5, evidence: { count: controllerToModel.length, total: controllerOut.length, ratio: ratio(controllerToModel.length, controllerOut.length) } },
    { id: 'views-not-controllers', required: false, met: viewFiles.size > 0 && viewToController.length === 0, evidence: { count: viewToController.length, examples: sample(viewToController) } },
  ];

  // ── Front end built from components ──
  const pages = edgesBetween(l => l === 'ui-page', l => l === 'ui-component');
  const backwards = edgesBetween(l => l === 'ui-component', l => l === 'ui-page');
  const frontend: Criterion[] = [
    { id: 'components-present', required: true, met: has('ui-component'), evidence: { count: byLayer.get('ui-component')?.length ?? 0, examples: layers.find(l => l.layer === 'ui-component')?.folders } },
    { id: 'pages-present', required: true, met: has('ui-page'), evidence: { count: byLayer.get('ui-page')?.length ?? 0, examples: layers.find(l => l.layer === 'ui-page')?.folders } },
    { id: 'state-present', required: true, met: has('ui-state'), evidence: { count: byLayer.get('ui-state')?.length ?? 0, examples: layers.find(l => l.layer === 'ui-state')?.folders } },
    { id: 'pages-use-components', required: false, met: pages.length > 0, evidence: { count: pages.length, examples: sample(pages) } },
    { id: 'components-not-pages', required: false, met: has('ui-component') && backwards.length === 0, evidence: { count: backwards.length, examples: sample(backwards) } },
  ];

  // ── Modular monolith ──
  const moduleOf = new Map<string, string>();
  for (const f of files) {
    const parts = f.split('/');
    const offset = scope ? scope.split('/').length : 0;
    for (let i = offset; i < parts.length - 2; i++) {
      if (MODULE_CONTAINERS.test(parts[i].toLowerCase())) { moduleOf.set(f, parts.slice(0, i + 2).join('/')); break; }
    }
  }
  const moduleSizes = new Map<string, number>();
  for (const m of moduleOf.values()) moduleSizes.set(m, (moduleSizes.get(m) ?? 0) + 1);
  const modules = [...moduleSizes].filter(([, n]) => n >= 3).map(([m]) => m).sort();
  const moduleEdges = edges.filter(e => moduleOf.has(e.source) && moduleOf.has(e.target));
  const crossModule = moduleEdges.filter(e => moduleOf.get(e.source) !== moduleOf.get(e.target));
  const withIndex = modules.filter(m => files.some(f => f.startsWith(`${m}/index.`)));
  const modular: Criterion[] = [
    { id: 'modules-present', required: true, met: modules.length >= 3, evidence: { count: modules.length, examples: modules.slice(0, EXAMPLES) } },
    { id: 'modules-separate', required: true, met: moduleEdges.length > 0 && crossModule.length / moduleEdges.length < MODULE_CROSS_LIMIT, evidence: { count: crossModule.length, total: moduleEdges.length, ratio: ratio(crossModule.length, moduleEdges.length), examples: sample(crossModule) } },
    { id: 'modules-public-api', required: false, met: modules.length > 0 && withIndex.length === modules.length, evidence: { count: withIndex.length, total: modules.length } },
  ];

  const styles: StyleResult[] = ([
    ['clean', clean], ['hexagonal', hexagonal], ['layered', layered], ['mvc', mvc], ['modular-monolith', modular], ['frontend-components', frontend],
  ] as [Style, Criterion[]][]).map(([style, criteria]) => ({ style, criteria, level: levelOf(criteria, coverageShare(coverage)) }));
  const best = [...styles].sort((a, b) => LEVEL_ORDER.indexOf(b.level) - LEVEL_ORDER.indexOf(a.level) || STYLE_ORDER.indexOf(a.style) - STYLE_ORDER.indexOf(b.style))[0];
  const primary = best && (best.level === 'strong' || best.level === 'moderate') ? best.style : null;
  const name = scope ? titleCase(scope.split('/').pop()!) : '';
  return { scope, name, files: files.length, coverage, layers, layerEdges, styles, primary };
}

/** Identifies the architecture styles of a snapshot from its analyzable files and their resolved dependencies. */
export function identifyArchitecture(graph: { files: string[]; edges: { source: string; target: string }[] }): ArchitectureIdentification {
  const files = [...new Set(graph.files)].sort();
  const fileSet = new Set(files);
  const edges = graph.edges.filter(e => fileSet.has(e.source) && fileSet.has(e.target) && e.source !== e.target);
  const connected = new Set(edges.flatMap(e => [e.source, e.target])).size;
  return {
    coverage: { connected, files: files.length, ratio: ratio(connected, files.length) },
    scopes: files.length ? scopesOf(files).map(scope => analyseScope(scope, files, edges)) : [],
    thresholds: { weakBelowCoverage: COVERAGE_CAP, strongCoverage: STRONG_COVERAGE },
  };
}

/** Folder depth used by the Folder view when none is asked for: the shallowest that splits the code into 5–20 folders. */
export function folderDepthFor(files: string[]): number {
  let best = { depth: 1, miss: Infinity };
  for (let depth = 1; depth <= 6; depth++) {
    const n = groupByDirectory(files, depth).length;
    const miss = n < 5 ? 5 - n : n > 20 ? n - 20 : 0;
    if (miss < best.miss) best = { depth, miss };
    if (miss === 0 || n >= files.length) break;
  }
  return best.depth;
}

/**
 * The Folder view (FACT): each folder at `depth` is one box, named after the folder, so the drawing is exactly the
 * repository's structure. Roles come from folder names and stay a hint.
 */
export function folderMapping(files: string[], depth: number): MappingComponent[] {
  return groupByDirectory(files, depth).map(group => {
    const roles = new Map<ComponentRole, number>();
    for (const f of group.memberIds) { const r = roleOfFile(f); if (r) roles.set(r, (roles.get(r) ?? 0) + 1); }
    const role = [...roles].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'other';
    const folder = group.id === '(root)' ? '(root)' : group.id;
    return {
      id: `folder:${folder}`,
      name: folder,
      role,
      label: 'FACT' as const,
      description: `${group.memberIds.length} files in the folder ${folder}.`,
      memberIds: group.memberIds,
    };
  });
}
