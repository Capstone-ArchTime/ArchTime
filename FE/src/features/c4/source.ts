import type { C4Result, ComponentView, ContainerView, FileView, RelationshipEvidence } from './types.ts';

/**
 * Where the C4 views of a workspace come from. The page only talks to this interface, so the demo source used for the
 * prototype and the API source of the server analysis (C4 phase 4) can be swapped without touching the drawing.
 */
export interface ArchitectureC4DataSource {
  readonly kind: 'demo' | 'api';
  getContainers(projectId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<ContainerView>>;
  getComponents(projectId: string, containerId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<ComponentView>>;
  getComponentFiles(projectId: string, containerId: string, componentId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<FileView>>;
  getRelationshipEvidence(projectId: string, relationshipId: string, signal?: AbortSignal): Promise<C4Result<RelationshipEvidence[]>>;
}

/** The id of the demo workspace, opened at /workspace/sample/<id> when the demo is enabled. */
export const C4_DEMO_ID = 'archtime-c4';

/**
 * The server has no container analysis yet, so this source asks nothing and says so. It never falls back to demo data:
 * a real workspace shows "unavailable" until the analysis exists (PO: demo data never stands in for a failed API).
 */
export const apiC4Source: ArchitectureC4DataSource = {
  kind: 'api',
  async getContainers() { return { status: 'unavailable', reason: 'not-built' }; },
  async getComponents() { return { status: 'unavailable', reason: 'not-built' }; },
  async getComponentFiles() { return { status: 'unavailable', reason: 'not-built' }; },
  async getRelationshipEvidence() { return { status: 'unavailable', reason: 'not-built' }; },
};

type Env = { DEV?: boolean; VITE_C4_DEMO?: string };

/** Set by vite.config.ts: true on the dev server or in a build with VITE_C4_DEMO=true. Absent outside Vite (unit tests). */
declare const __C4_DEMO_BUILD__: boolean | undefined;

/**
 * The demo is shown only where it is allowed: the development server, or a build made with VITE_C4_DEMO=true (an
 * approved preview). Without `env` the build decides; a production build without the flag never offers it.
 */
export function c4DemoEnabled(env?: Env): boolean {
  if (env) return env.DEV === true || env.VITE_C4_DEMO === 'true';
  return typeof __C4_DEMO_BUILD__ !== 'undefined' && __C4_DEMO_BUILD__;
}

/**
 * The demo source, loaded only when asked for. Vite replaces __C4_DEMO_BUILD__ with a literal, so in a production build
 * without the flag this is `false ? import(...) : ...` and the demo data is not even emitted (checked in the build).
 */
export function loadDemoSource(): Promise<ArchitectureC4DataSource> {
  return typeof __C4_DEMO_BUILD__ === 'undefined' || __C4_DEMO_BUILD__
    ? import('./demo/archtime.ts').then(m => m.demoC4Source)
    : Promise.resolve(apiC4Source);
}

/** The source for a workspace: the demo workspace reads the demo (when enabled), every other one the API. */
export async function c4SourceFor(workspace: { sampleId?: string }, env?: Env): Promise<ArchitectureC4DataSource> {
  return workspace.sampleId === C4_DEMO_ID && c4DemoEnabled(env) ? loadDemoSource() : apiC4Source;
}
