import { COMPONENT_ROLES } from './types.ts';
import type { ComponentRole } from './types.ts';
import type { ReachDirection } from './queries.ts';

// Shareable viewer state kept in the URL hash: #view=shophub&focus=order&reach=upstream&route=web~payment&lens=service~controller&detail=order&edge=a->b
export interface ViewerState {
  /** A built-in sample view, or (when absent) the server project named by `project`. */
  view?: string;
  project?: string;
  snapshot?: string;
  /** Folder view (FACT) or suggested components (INFERENCE); absent = the default for the snapshot. */
  source?: 'model' | 'folder' | 'components';
  focus?: string;
  reach?: ReachDirection;
  route?: [string, string];
  lens?: ComponentRole[];
  detail?: string;
  edge?: string;
}
const SERVER_ID = /^[A-Za-z0-9_-]{1,64}$/;
type IdSet = Pick<ReadonlySet<string>, 'has'>;
export interface KnownIds { views: IdSet; components: IdSet; edges: IdSet }

export function parseHash(hash: string, known?: Partial<KnownIds>): ViewerState {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const state: ViewerState = {};
  const view = params.get('view');
  if (view && (!known?.views || known.views.has(view))) state.view = view;
  const project = params.get('project');
  if (!state.view && project && SERVER_ID.test(project)) {
    state.project = project;
    const snapshot = params.get('snapshot');
    if (snapshot && SERVER_ID.test(snapshot)) state.snapshot = snapshot;
    const source = params.get('source');
    if (source === 'model' || source === 'folder' || source === 'components') state.source = source;
  }
  const comp = (v: string | null) => (v && (!known?.components || known.components.has(v)) ? v : undefined);
  const focus = comp(params.get('focus'));
  if (focus) {
    state.focus = focus;
    const reach = params.get('reach');
    if (reach === 'upstream' || reach === 'downstream') state.reach = reach;
  }
  const route = params.get('route')?.split('~');
  if (route?.length === 2 && comp(route[0]) && comp(route[1]) && route[0] !== route[1]) state.route = [route[0], route[1]];
  const lens = (params.get('lens')?.split('~') ?? []).filter((r): r is ComponentRole => COMPONENT_ROLES.includes(r as ComponentRole));
  if (lens.length) state.lens = [...new Set(lens)];
  const detail = comp(params.get('detail'));
  if (detail) state.detail = detail;
  const edge = params.get('edge');
  if (edge && (!known?.edges || known.edges.has(edge))) state.edge = edge;
  return state;
}

/**
 * The route probe after one of its ends is chosen or cleared. Only a route with both ends goes in the URL; until then the
 * end chosen is kept as a draft, so the "From" box keeps what was picked instead of emptying itself. Choosing "To" with
 * no start starts from the focused component, as before.
 */
export function routeAfter(current: readonly [string, string] | undefined, end: 0 | 1, id: string | undefined, focus?: string): { route?: [string, string]; draft?: [string, string] } {
  const next: [string, string] = [current?.[0] ?? '', current?.[1] ?? ''];
  next[end] = id ?? '';
  if (end === 1 && id && !next[0] && focus && focus !== id) next[0] = focus;
  if (next[0] && next[1] && next[0] !== next[1]) return { route: next };
  return next[0] || next[1] ? { draft: next } : {};
}

export function serializeHash(state: ViewerState): string {
  const params = new URLSearchParams();
  if (state.view) params.set('view', state.view);
  else if (state.project) {
    params.set('project', state.project);
    if (state.snapshot) params.set('snapshot', state.snapshot);
    if (state.source) params.set('source', state.source);
  }
  if (state.focus) { params.set('focus', state.focus); if (state.reach) params.set('reach', state.reach); }
  if (state.route) params.set('route', state.route.join('~'));
  if (state.lens?.length) params.set('lens', state.lens.join('~'));
  if (state.detail) params.set('detail', state.detail);
  if (state.edge) params.set('edge', state.edge);
  const text = params.toString();
  return text ? `#${text}` : '';
}
