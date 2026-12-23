// The walk behind the question offered first: the same flow, path and scenes as Feature Journey, so the number of steps
// said here is the number of steps there.
import { useEffect, useState } from 'react';
import type { FeatureFlow } from '@/features/c4/flow';
import { resolveJourney, startJourney, TO_DATA } from '@/features/c4/journey';
import { fromScreen, type ScreenView } from '@/features/c4/screens';
import { buildScenes, outlineOf, type Feature, type Scene } from '@/features/c4/story';
import type { Hybrid } from './useHybrid';

export type Walk = { status: 'loading' } | { status: 'none' } | { status: 'ready'; scenes: Scene[]; /** The scenes, and the one that opens the last function when Feature Journey has it. */ count: number; flow: FeatureFlow };

export function useWalk(h: Pick<Hybrid, 'id' | 'source'>, f: Feature | undefined, snapshotId: string | undefined): Walk {
  const key = f && snapshotId ? `${h.id}|${snapshotId}|${f.id}` : '';
  const [state, setState] = useState<{ key: string; value: Walk }>();
  useEffect(() => {
    if (!f || !snapshotId || !h.source.getFlow) return;
    const c = new AbortController();
    void (async (): Promise<Walk> => {
      const [r, s] = await Promise.all([h.source.getFlow!(h.id, f.entry.container, f.entry.id, snapshotId, c.signal), f.screen && h.source.getScreens ? h.source.getScreens(h.id, f.screen.container, snapshotId, c.signal) : undefined]);
      // Read at another snapshot than asked for: the steps would be those of other code.
      if (!('data' in r) || r.data.snapshotId !== snapshotId) return { status: 'none' };
      let flow = r.data;
      if (f.screen && f.action && f.call && s && 'data' in s) {
        const view = s.data as ScreenView, screen = view.screens.find(x => x.id === f.screen!.id), action = screen?.actions.find(a => a.id === f.action!.id), call = action?.calls.find(x => x.id === f.call!.id);
        if (screen && action && call) flow = fromScreen(flow, view, screen, action, call) ?? flow;
      }
      const target = resolveJourney(flow, TO_DATA), journey = target ? startJourney(flow, target) : undefined;
      if (!journey) return { status: 'none' };
      const scenes = buildScenes(journey.steps);
      return { status: 'ready', scenes, count: scenes.length + (outlineOf(flow, journey.steps) ? 1 : 0), flow };
    })().catch((): Walk => ({ status: 'none' })).then(value => { if (!c.signal.aborted) setState({ key, value }); });
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the workspace, the snapshot and the feature
  }, [key]);
  return state?.key === key ? state.value : { status: key ? 'loading' : 'none' };
}
