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

/**
 * The demo is shown only where it is allowed: the development server, or a build made with VITE_C4_DEMO=true (an
 * approved preview). A production build without that flag never offers it.
 */
export function c4DemoEnabled(env: Env = import.meta.env as Env): boolean {
  return env.DEV === true || env.VITE_C4_DEMO === 'true';
}

/** The demo source, loaded only when asked for, so production bundles never carry its data. */
export async function loadDemoSource(): Promise<ArchitectureC4DataSource> {
  return (await import('./demo/archtime.ts')).demoC4Source;
}

/** The source for a workspace: the demo workspace reads the demo (when enabled), every other one the API. */
export async function c4SourceFor(workspace: { sampleId?: string }, env?: Env): Promise<ArchitectureC4DataSource> {
  return workspace.sampleId === C4_DEMO_ID && c4DemoEnabled(env) ? loadDemoSource() : apiC4Source;
}
