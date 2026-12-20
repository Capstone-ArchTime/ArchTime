import { evidenceSearch } from './evidencePage.ts';
import type { ScreenView } from './screens.ts';
import type { FeatureFlow, FlowEntries } from './flow.ts';
import type { C4Result, ComponentView, ContainerView, EvidenceQuery, FileView, RelationshipEvidence } from './types.ts';

/**
 * Where the C4 views of a workspace come from. The page only talks to this interface, so the demo source used for the
 * prototype and the API source of the server analysis can be swapped without touching the drawing.
 */
export interface ArchitectureC4DataSource {
  readonly kind: 'demo' | 'api';
  askDiagram?(projectId:string, body:import('./mentor.ts').Request, signal?:AbortSignal): Promise<C4Result<import('./mentor.ts').Answer>>;
  getTimelineContext?(projectId: string, snapshotId: string, signal?: AbortSignal): Promise<C4Result<import('./timeline.ts').Context>>;
  getContainers(projectId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<ContainerView>>;
  getComponents(projectId: string, containerId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<ComponentView>>;
  getComponentFiles(projectId: string, containerId: string, componentId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<FileView>>;
  /** One page of a relationship's evidence (200 items when `query` names no limit), filtered and searched by the source. */
  getRelationshipEvidence(projectId: string, relationshipId: string, snapshotId?: string, signal?: AbortSignal, query?: EvidenceQuery): Promise<C4Result<RelationshipEvidence[]>>;
  /** The HTTP endpoints of an application container (Feature Flow). Only the API source has them. */
  getHealth?(projectId: string, containerId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<import('./health.ts').HealthView>>;
  getResponsibilities?(projectId: string, containerId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<import('./responsibility.ts').ResponsibilityView>>;
  getScreens?(projectId: string, containerId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<ScreenView>>;
  getEntrypoints?(projectId: string, containerId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<FlowEntries>>;
  /** The flow of one endpoint, traced on the server when first asked (Feature Flow). Only the API source has it. */
  getFlow?(projectId: string, containerId: string, entryId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<FeatureFlow>>;
  /** Reads the source again (owners and maintainers; the server checks it). Only the API source has it. */
  analyze?(projectId: string, snapshotId?: string, signal?: AbortSignal): Promise<C4Result<ContainerView>>;
}

/** The id of the demo workspace, opened at /workspace/sample/<id> when the demo is enabled. */
export const C4_DEMO_ID = 'archtime-c4';

/** How the API source sends a request: the app's authorized client (api/client.ts), or a stand-in in tests. */
export type C4Request = <T>(path: string, init: RequestInit) => Promise<T>;

const STATUSES = new Set(['ready', 'degraded', 'analyzing', 'unavailable', 'empty', 'error']);
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) { reject(signal.reason); return; }
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  const stop = () => { clearTimeout(timer); reject(signal?.reason); };
  signal?.addEventListener('abort', stop, { once: true });
});

/**
 * The C4 views from the server's static analysis. Every answer is the server's own C4Result; an answer it cannot read is
 * an error, never demo data. While the server says "analyzing" the source asks again every `pollMs`, at most `polls`
 * times, and stops as soon as the page no longer needs the answer (`signal`).
 */
export function createApiC4Source(request: C4Request, options: { pollMs?: number; polls?: number } = {}): ArchitectureC4DataSource {
  const pollMs = options.pollMs ?? 2500;
  const polls = options.polls ?? 48;
  const project = (id: string) => `/projects/${encodeURIComponent(id)}/architecture`;
  const query = (snapshotId?: string) => (snapshotId ? `?snapshotId=${encodeURIComponent(snapshotId)}` : '');
  async function ask<T>(path: string, init: RequestInit): Promise<C4Result<T>> {
    try {
      const body = await request<{ data?: C4Result<T> }>(path, init);
      const result = body?.data;
      return result && typeof result === 'object' && STATUSES.has((result as { status: string }).status) ? result : { status: 'error', message: 'invalid-response' };
    } catch (error) {
      if (init.signal?.aborted) throw error;
      return { status: 'error', message: error instanceof Error ? error.message : String(error) };
    }
  }
  async function polled<T>(path: string, init: RequestInit): Promise<C4Result<T>> {
    let result = await ask<T>(path, init);
    for (let i = 0; result.status === 'analyzing' && i < polls; i++) {
      await wait(pollMs, init.signal ?? undefined);
      result = await ask<T>(path, { ...init, method: 'GET', body: undefined });
    }
    return result;
  }
  return {
    kind: 'api',
    askDiagram: (projectId, body, signal) => ask(`${project(projectId)}/mentor`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal,
    }),
    getTimelineContext: (projectId, snapshotId, signal) => ask(`${project(projectId)}/timeline${query(snapshotId)}`, { signal }),
    getContainers: (projectId, snapshotId, signal) => polled(`${project(projectId)}/containers${query(snapshotId)}`, { signal }),
    getComponents: (projectId, containerId, snapshotId, signal) =>
      polled(`${project(projectId)}/containers/${encodeURIComponent(containerId)}/components${query(snapshotId)}`, { signal }),
    getComponentFiles: (projectId, containerId, componentId, snapshotId, signal) =>
      polled(`${project(projectId)}/containers/${encodeURIComponent(containerId)}/components/${encodeURIComponent(componentId)}/files${query(snapshotId)}`, { signal }),
    getRelationshipEvidence: (projectId, relationshipId, snapshotId, signal, page) => {
      const search = [snapshotId ? `snapshotId=${encodeURIComponent(snapshotId)}` : '', evidenceSearch(page)].filter(Boolean).join('&');
      return ask(`${project(projectId)}/relationships/${encodeURIComponent(relationshipId)}/evidence${search ? `?${search}` : ''}`, { signal });
    },
    getHealth: (projectId, containerId, snapshotId, signal) =>
      polled(`${project(projectId)}/containers/${encodeURIComponent(containerId)}/health${query(snapshotId)}`, { signal }),
    getResponsibilities: (projectId, containerId, snapshotId, signal) =>
      polled(`${project(projectId)}/containers/${encodeURIComponent(containerId)}/responsibilities${query(snapshotId)}`, { signal }),
    getScreens: (projectId, containerId, snapshotId, signal) =>
      polled(`${project(projectId)}/containers/${encodeURIComponent(containerId)}/screens${query(snapshotId)}`, { signal }),
    getEntrypoints: (projectId, containerId, snapshotId, signal) =>
      polled(`${project(projectId)}/containers/${encodeURIComponent(containerId)}/entrypoints${query(snapshotId)}`, { signal }),
    getFlow: (projectId, containerId, entryId, snapshotId, signal) =>
      polled(`${project(projectId)}/containers/${encodeURIComponent(containerId)}/flows/${encodeURIComponent(entryId)}${query(snapshotId)}`, { signal }),
    analyze: async (projectId, snapshotId, signal) => {
      const first = await ask<ContainerView>(`${project(projectId)}/containers/analyze`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(snapshotId ? { snapshotId } : {}), signal,
      });
      // A long run goes on on the server: follow it like a first opening.
      return first.status === 'analyzing' ? polled(`${project(projectId)}/containers${query(snapshotId)}`, { signal }) : first;
    },
  };
}

/** The API source of the app. The client is loaded on first use, so this module stays importable on its own (tests). */
export const apiC4Source: ArchitectureC4DataSource = createApiC4Source(async <T,>(path: string, init: RequestInit) => {
  const { apiRequest } = await import('@/api/client');
  return apiRequest<T>(path, init, 60_000);
});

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
