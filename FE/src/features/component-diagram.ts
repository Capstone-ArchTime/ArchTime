import { normalizePathPrefix } from './path-prefixes.ts';
import type { Component, Dependency } from './workspace-sync.ts';
import type { ArchitectureView } from './architecture/types.ts';

// CF-10 (design 08): ways to start a component diagram besides drawing it box by box: import an exported diagram, start
// from a template of a known architecture style, or start from the components ArchTime suggests (the folder view of the
// latest snapshot). Every start is a draft: the project manager edits and confirms it as before. Pure, tested under Node.

export const COMPONENT_KINDS = ['UI', 'Service', 'Database', 'Queue', 'External'] as const;
export const MAX_IMPORTED_COMPONENTS = 200;
export const MAX_IMPORTED_DEPENDENCIES = 1000;

export interface DiagramContent { components: Component[]; dependencies: Dependency[] }
export type ImportResult = { diagram: DiagramContent } | { error: ImportError; detail?: string };
export type ImportError = 'not-json' | 'no-diagram' | 'too-large' | 'no-name' | 'duplicate-name' | 'unknown-endpoint';

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const kindOf = (v: unknown) => (COMPONENT_KINDS as readonly string[]).includes(v as string) ? (v as string) : 'Service';
const coordinate = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(Math.max(v, 0), MAX_COORDINATE)) : undefined);
export const MAX_COORDINATE = 5000;

/**
 * Reads a file exported by this page (`{ project, diagram, source: 'archtime' }`) or a bare `{ components, dependencies }`.
 * Ids are made new, so importing the same file twice, or into another project, never clashes; dependencies follow the
 * new ids. Confirmation, revision and who confirmed are never imported: an imported diagram is a draft.
 */
export function parseDiagramImport(raw: string, newId: () => string): ImportResult {
  let data: any;
  try { data = JSON.parse(raw); } catch { return { error: 'not-json' }; }
  const diagram = data && typeof data === 'object' && data.diagram && typeof data.diagram === 'object' ? data.diagram : data;
  if (!diagram || !Array.isArray(diagram.components) || !Array.isArray(diagram.dependencies)) return { error: 'no-diagram' };
  if (diagram.components.length > MAX_IMPORTED_COMPONENTS || diagram.dependencies.length > MAX_IMPORTED_DEPENDENCIES) return { error: 'too-large' };
  const ids = new Map<string, string>();
  const names = new Set<string>();
  const components: Component[] = [];
  for (const c of diagram.components) {
    const name = text(c?.name, 80);
    if (!name) return { error: 'no-name' };
    if (names.has(name.toLowerCase())) return { error: 'duplicate-name', detail: name };
    names.add(name.toLowerCase());
    const id = newId();
    if (typeof c?.id === 'string' && c.id) ids.set(c.id, id);
    const prefixes = Array.isArray(c?.pathPrefixes) ? c.pathPrefixes.map(normalizePathPrefix).filter((p: string | null): p is string => !!p) : [];
    components.push({ id, name, kind: kindOf(c?.kind), description: text(c?.description, 1000), pathPrefixes: [...new Set<string>(prefixes)], ...position(c) });
  }
  const dependencies: Dependency[] = [];
  const seen = new Set<string>();
  for (const e of diagram.dependencies) {
    const source = ids.get(e?.source), target = ids.get(e?.target);
    if (!source || !target) return { error: 'unknown-endpoint', detail: `${String(e?.source)} → ${String(e?.target)}` };
    if (source === target || seen.has(`${source}>${target}`)) continue;
    seen.add(`${source}>${target}`);
    dependencies.push({ id: newId(), source, target, label: text(e?.label, 40) || 'uses' });
  }
  return { diagram: { components, dependencies } };
}

function position(c: any): { x?: number; y?: number } {
  const x = coordinate(c?.x), y = coordinate(c?.y);
  return x === undefined || y === undefined ? {} : { x, y };
}

export type TemplateKey = 'layered' | 'clean' | 'hexagonal' | 'mvc' | 'modular-monolith';
interface TemplateSpec { components: [name: string, kind: string, description: string][]; dependencies: [from: string, to: string, label: string][] }

/** Five starting points (design 08 §3): the boxes and arrows each style expects. Path prefixes are left for the manager. */
export const TEMPLATES: Record<TemplateKey, TemplateSpec> = {
  layered: {
    components: [
      ['Presentation', 'UI', 'Screens, controllers and request handling.'],
      ['Business logic', 'Service', 'Rules and use cases of the application.'],
      ['Data access', 'Service', 'Repositories that read and write the data.'],
      ['Database', 'Database', 'Where the data is stored.'],
    ],
    dependencies: [['Presentation', 'Business logic', 'calls'], ['Business logic', 'Data access', 'calls'], ['Data access', 'Database', 'SQL/queries']],
  },
  clean: {
    components: [
      ['Presentation', 'UI', 'Controllers, routes and views: the outer ring.'],
      ['Application', 'Service', 'Use cases that orchestrate the domain.'],
      ['Domain', 'Service', 'Entities and rules; depends on nothing else.'],
      ['Infrastructure', 'Service', 'Databases, external services and frameworks behind interfaces.'],
    ],
    dependencies: [['Presentation', 'Application', 'calls'], ['Application', 'Domain', 'uses'], ['Infrastructure', 'Application', 'implements'], ['Infrastructure', 'Domain', 'uses']],
  },
  hexagonal: {
    components: [
      ['Inbound adapters', 'UI', 'HTTP, CLI or message handlers that drive the core.'],
      ['Application core', 'Service', 'Domain and use cases, reached only through ports.'],
      ['Ports', 'Service', 'Interfaces the core offers and needs.'],
      ['Outbound adapters', 'Service', 'Implementations of the ports: persistence, messaging, external APIs.'],
      ['External systems', 'External', 'Databases and services outside the application.'],
    ],
    dependencies: [['Inbound adapters', 'Ports', 'calls'], ['Application core', 'Ports', 'implements'], ['Outbound adapters', 'Ports', 'implements'], ['Outbound adapters', 'External systems', 'uses']],
  },
  mvc: {
    components: [
      ['View', 'UI', 'What the user sees.'],
      ['Controller', 'Service', 'Takes requests and chooses the model and view.'],
      ['Model', 'Service', 'Data and the rules on it.'],
      ['Database', 'Database', 'Where the models are stored.'],
    ],
    dependencies: [['Controller', 'Model', 'uses'], ['Controller', 'View', 'renders'], ['View', 'Model', 'reads'], ['Model', 'Database', 'SQL/queries']],
  },
  'modular-monolith': {
    components: [
      ['Module A', 'Service', 'One business capability with its own data; rename it.'],
      ['Module B', 'Service', 'Another business capability; rename it.'],
      ['Shared kernel', 'Service', 'The few types and helpers every module may use.'],
      ['Database', 'Database', 'One database, one schema per module.'],
    ],
    dependencies: [['Module A', 'Shared kernel', 'uses'], ['Module B', 'Shared kernel', 'uses'], ['Module A', 'Module B', 'public API'], ['Module A', 'Database', 'own schema'], ['Module B', 'Database', 'own schema']],
  },
};

export function templateDiagram(key: TemplateKey, newId: () => string): DiagramContent {
  const spec = TEMPLATES[key];
  const idOf = new Map(spec.components.map(([name]) => [name, newId()]));
  return {
    components: spec.components.map(([name, kind, description]) => ({ id: idOf.get(name)!, name, kind, description, pathPrefixes: [] })),
    dependencies: spec.dependencies.map(([from, to, label]) => ({ id: newId(), source: idOf.get(from)!, target: idOf.get(to)!, label })),
  };
}

/** The deepest folder holding every path, or '' when they share none. */
export function commonFolder(paths: string[]): string {
  const dirs = paths.map(p => p.split('/').slice(0, -1));
  if (!dirs.length) return '';
  const first = dirs[0];
  let n = 0;
  while (n < first.length && dirs.every(d => d[n] === first[n])) n++;
  return first.slice(0, n).join('/');
}

const ROLE_KIND: Record<string, string> = { controller: 'UI', repository: 'Database', external: 'External', gateway: 'External' };

/**
 * The components ArchTime found in a snapshot (the folder view, or the reconstructed components), as a draft diagram:
 * a box per component with the folder its files share as path prefix, and an arrow per dependency labelled with how
 * many imports back it. A folder already given to an earlier box is not given again (one prefix, one component).
 */
export function suggestedDiagram(view: Pick<ArchitectureView, 'components' | 'edges' | 'classes'>, newId: () => string, limit = 40): DiagramContent {
  const pathOf = new Map(view.classes.map(c => [c.id, c.path]));
  const chosen = [...view.components].sort((a, b) => b.memberIds.length - a.memberIds.length || a.name.localeCompare(b.name)).slice(0, limit);
  const idOf = new Map<string, string>();
  const names = new Set<string>();
  const taken = new Set<string>();
  const components: Component[] = [];
  for (const c of chosen) {
    let name = (c.name || c.id).slice(0, 80);
    for (let i = 2; names.has(name.toLowerCase()); i++) name = `${(c.name || c.id).slice(0, 76)} (${i})`;
    names.add(name.toLowerCase());
    const id = newId();
    idOf.set(c.id, id);
    const folder = normalizePathPrefix(commonFolder(c.memberIds.map(m => pathOf.get(m) ?? '').filter(Boolean)));
    const prefixes = folder && !taken.has(folder) ? [folder] : [];
    prefixes.forEach(p => taken.add(p));
    components.push({ id, name, kind: ROLE_KIND[c.role] ?? 'Service', description: c.description?.slice(0, 1000) ?? '', pathPrefixes: prefixes });
  }
  const dependencies = view.edges
    .filter(e => idOf.has(e.source) && idOf.has(e.target) && e.source !== e.target)
    .map(e => ({ id: newId(), source: idOf.get(e.source)!, target: idOf.get(e.target)!, label: `${e.weight} import${e.weight === 1 ? '' : 's'}` }));
  return { components, dependencies };
}

export const BOX = { width: 190, height: 80 };
/** Where each box is drawn: where the manager dragged it, else the next free cell of a three-column grid. */
export function diagramPositions(components: Pick<Component, 'id' | 'x' | 'y'>[]): Map<string, { x: number; y: number }> {
  return new Map(components.map((c, i) => [c.id, typeof c.x === 'number' && typeof c.y === 'number'
    ? { x: c.x, y: c.y }
    : { x: 30 + (i % 3) * 250, y: 40 + Math.floor(i / 3) * 180 }]));
}

/** The canvas: wide enough for the grid and every dragged box. */
export function canvasSize(positions: Map<string, { x: number; y: number }>): { width: number; height: number } {
  let width = 780, height = 280;
  for (const p of positions.values()) {
    width = Math.max(width, p.x + BOX.width + 30);
    height = Math.max(height, p.y + BOX.height + 50);
  }
  return { width, height };
}
