import { useEffect, useState } from 'react';
import { c4SourceFor, type ArchitectureC4DataSource } from '@/features/c4/source';
import type { C4Element } from '@/features/c4/types';
import type { FlowEntryPoint } from '@/features/c4/flow';
import type { ScreenView } from '@/features/c4/screens';
import { featureCatalog, type Feature } from '@/features/c4/story';

export type FeatureCatalog =
  | { status: 'loading' }
  | { status: 'ready'; features: Feature[]; screens: number; endpoints: number; hash?: string }
  | { status: 'unavailable' };

const ok = (s: string) => s === 'ready' || s === 'degraded';

/**
 * The features of a workspace (see featureCatalog): the screens of its web applications and the endpoints of its APIs,
 * read at one snapshot (the latest when none is named). Loading a part that fails leaves it out; nothing is made up.
 */
export function useFeatureCatalog(projectId: string, opts: { source?: ArchitectureC4DataSource; snapshotId?: string; containers?: C4Element[]; enabled?: boolean } = {}): FeatureCatalog {
  const [state, setState] = useState<{ key: string; value: FeatureCatalog } | null>(null);
  const { source: given, snapshotId, containers, enabled = true } = opts;
  const key = [enabled ? 'on' : 'off', projectId, snapshotId ?? '', (containers ?? []).map(c => c.id).join(',')].join('|');
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      const source = given ?? await c4SourceFor({});
      if (source.kind !== 'api' || !source.getEntrypoints) return setState({ key, value: { status: 'unavailable' } });
      let elements = containers;
      if (!elements) {
        const view = await source.getContainers(projectId, snapshotId, signal);
        if (!ok(view.status) || !('data' in view)) return setState({ key, value: { status: 'unavailable' } });
        elements = view.data.elements;
      }
      const webs = elements.filter(e => e.kind === 'web-app'), apis = elements.filter(e => e.kind === 'api' || e.kind === 'worker');
      const [views, entries] = await Promise.all([
        Promise.all(webs.map(async c => {
          if (!source.getScreens) return null;
          const r = await source.getScreens(projectId, c.id, snapshotId, signal).catch(() => null);
          return r && ok(r.status) && 'data' in r ? r.data as ScreenView : null;
        })),
        Promise.all(apis.map(async c => {
          const r = await source.getEntrypoints!(projectId, c.id, snapshotId, signal).catch(() => null);
          return { container: c.id, entries: r && ok(r.status) && 'data' in r ? r.data.entries as FlowEntryPoint[] : [], hash: r && 'data' in r ? r.data.fullHash : undefined };
        })),
      ]);
      if (signal.aborted) return;
      const shown = views.filter((v): v is ScreenView => !!v);
      setState({ key, value: {
        status: 'ready', features: featureCatalog(shown, entries),
        screens: shown.reduce((n, v) => n + v.screens.length, 0), endpoints: entries.reduce((n, a) => n + a.entries.length, 0),
        hash: entries.find(e => e.hash)?.hash ?? shown[0]?.fullHash,
      } });
    })().catch(() => { if (!signal.aborted) setState({ key, value: { status: 'unavailable' } }); });
    return () => controller.abort();
    // `key` names the workspace, snapshot and containers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state.value : { status: 'loading' };
}
