// What the three preview screens read about one workspace. The same requests as the pages in use today; a part the
// server cannot give stays unknown and is said so, it is never replaced by another snapshot's data or by the sample.
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '@/api/client';
import { apiC4Source, type ArchitectureC4DataSource } from '@/features/c4/source';
import { buildLine, type Point, type Step } from '@/features/c4/timeline';
import { getArchitectureVersions, type ArchitectureVersion } from '@/features/change-review';
import { getMiningOverview, type MiningOverview } from '@/features/mining-api';
import { getWorkspace } from '@/features/workspace-summary';
import type { C4Result, ComponentView, ContainerView } from '@/features/c4/types';
import { SAMPLE_ID, sampleMining, samplePoints, sampleSource } from './sample';

export interface Hybrid {
  id: string; sample: boolean; name: string;
  repo?: { path: string; url: string };
  /** The branch the line follows; undefined until the server says it. */
  branch?: string;
  /** Mined commits of the default branch's first-parent line, oldest first. */
  line: Step[];
  /** Mined commits that are not on that line (other branches): not drawn, only counted. */
  offLine: number;
  mining: MiningOverview | null;
  canMaintain: boolean;
  source: ArchitectureC4DataSource;
}
export type HybridState = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: Hybrid };

const repoOf = (url: string) => {
  const m = /^(?:https?:\/\/(?:[^@/]+@)?|git@)([^/:]+)[/:]([^?#]+?)(?:\.git)?\/?$/i.exec(url.trim());
  return m ? { path: m[2], url: `https://${m[1]}/${m[2]}` } : undefined;
};

/** The last answer per workspace: moving between the three screens shows it at once while it is read again. */
const known = new Map<string, HybridState>();

export function useHybrid(projectId: string): HybridState {
  const [state, setState] = useState<{ id: string; value: HybridState } | undefined>(() => { const value = known.get(projectId); return value && { id: projectId, value }; });
  useEffect(() => {
    const controller = new AbortController(), { signal } = controller;
    const put = (value: HybridState) => { if (signal.aborted) return; if (value.status === 'ready') known.set(projectId, value); setState({ id: projectId, value }); };
    if (projectId === SAMPLE_ID) {
      put({ status: 'ready', data: { id: SAMPLE_ID, sample: true, name: 'Sample shop', branch: 'main', line: buildLine(samplePoints, []), offLine: 0, mining: sampleMining, canMaintain: false, source: sampleSource } });
      return () => controller.abort();
    }
    void (async () => {
      const [workspace, body, versions, mining] = await Promise.all([
        getWorkspace(projectId, signal),
        apiRequest<{ data?: { snapshots?: Point[] } }>(`/projects/${encodeURIComponent(projectId)}/snapshots?summary=1`, { signal }),
        getArchitectureVersions(projectId).catch(() => [] as ArchitectureVersion[]),
        getMiningOverview(projectId, signal).catch(() => null),
      ]);
      const points = body.data?.snapshots ?? [], line = buildLine(points, versions);
      const data: Hybrid = { id: projectId, sample: false, name: workspace.name, repo: repoOf(workspace.repoUrl), line, offLine: points.length - line.length, mining, canMaintain: workspace.canMaintain, source: apiC4Source };
      const before = known.get(projectId);
      if (before?.status === 'ready') data.branch = before.data.branch;
      put({ status: 'ready', data });
      const last = line.at(-1);
      if (last && apiC4Source.getTimelineContext) {
        const context = await apiC4Source.getTimelineContext(projectId, last.id, signal).catch(() => null);
        if (context && 'data' in context) put({ status: 'ready', data: { ...data, branch: context.data.branch } });
      }
    })().catch(e => put({ status: 'error', message: e instanceof Error ? e.message : String(e) }));
    return () => controller.abort();
  }, [projectId]);
  return state?.id === projectId ? state.value : { status: 'loading' };
}

// ---- the drawings, per snapshot ----

export type ViewState<T> = { status: 'loading' } | { status: 'ready'; data: T; partial: boolean } | { status: 'none'; reason: string } | { status: 'error'; message: string };
const kept = new Map<string, Promise<ViewState<ContainerView | ComponentView>>>();
/** Enough for a play over a few dozen commits: it is read ahead, so no part has to move while it runs. */
const KEEP = 90;

const settle = <T extends ContainerView | ComponentView>(r: C4Result<T>, step: Step): ViewState<T> => {
  if (r.status === 'analyzing') return { status: 'none', reason: r.reason ?? 'analyzing' };
  if (r.status === 'error') return { status: 'error', message: r.message };
  if (!('data' in r)) return { status: 'none', reason: r.reason };
  // An answer read at another commit is refused: the drawing would name one snapshot and show another.
  if (r.data.provenance.snapshot.hash.slice(0, 7) !== step.hash.slice(0, 7)) return { status: 'error', message: 'snapshot-mismatch' };
  return { status: 'ready', data: r.data, partial: r.status === 'degraded' };
};

/** One snapshot's containers (`container` empty) or one container's components, kept for this visit. */
export function readView(h: Pick<Hybrid, 'id' | 'source'>, step: Step, container = ''): Promise<ViewState<ContainerView | ComponentView>> {
  const key = `${h.id}|${step.id}|${container}`;
  const had = kept.get(key);
  if (had) return had;
  const asked: Promise<ViewState<ContainerView | ComponentView>> = (container ? h.source.getComponents(h.id, container, step.id).then(r => settle(r, step)) : h.source.getContainers(h.id, step.id).then(r => settle(r, step)))
    .catch(e => ({ status: 'error' as const, message: e instanceof Error ? e.message : String(e) }));
  kept.set(key, asked);
  // Only an answer worth keeping stays; a failure is asked again next time.
  void asked.then(v => { if (v.status === 'error' || v.status === 'none') kept.delete(key); });
  while (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  return asked;
}

/** The view of a step; while another is read, `shown` keeps the last one so the drawing changes in place. */
export function useView(h: Pick<Hybrid, 'id' | 'source'>, step: Step | undefined, container = ''): { now: ViewState<ContainerView | ComponentView>; shown?: { step: Step; container: string; data: ContainerView | ComponentView; partial: boolean } } {
  const key = `${h.id}|${step?.id ?? ''}|${container}`;
  const [now, setNow] = useState<{ key: string; value: ViewState<ContainerView | ComponentView> }>();
  const [shown, setShown] = useState<{ id: string; step: Step; container: string; data: ContainerView | ComponentView; partial: boolean }>();
  useEffect(() => {
    if (!step) return;
    let live = true;
    void readView(h, step, container).then(value => {
      if (!live) return;
      setNow({ key, value });
      if (value.status === 'ready') setShown({ id: h.id, step, container, data: value.data, partial: value.partial });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the workspace, the step and the container
  }, [key]);
  return useMemo(() => ({ now: now?.key === key ? now.value : { status: 'loading' }, shown: shown?.id === h.id && shown.container === container ? shown : undefined }), [now, shown, key, h.id, container]);
}
