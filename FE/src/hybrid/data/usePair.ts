import { useEffect, useMemo, useRef, useState } from 'react';
import { localizeComponentView, localizeContainerView } from '@/features/c4/localize';
import type { Pair, Side } from '@/features/c4/compare';
import type { Step } from '@/features/c4/timeline';
import type { ComponentView } from '@/features/c4/types';
import { pairOf, sameGrouping, wordedPair } from '../lib/changes';
import { lastAsked } from './latest';
import { readView, type Hybrid, type ViewState } from './useHybrid';

/**
 * Two commits compared, with the commits themselves. The drawing, the dates over it, the sentence, the numbers and the
 * evidence are all read from one Frame, so none of them can be about another pair than the rest.
 */
export interface Frame { a: Step; b: Step; level: string; pair: Pair }
type Missing = Exclude<ViewState<unknown>, { status: 'ready' } | { status: 'loading' }>;
export type PairState = { status: 'loading' } | { status: 'ready'; frame: Frame } | { status: 'mixed' } | { status: 'version' } | { status: 'none'; state: Missing };

/** Two views, when they may be compared: read by one version of the analysis and, for components, grouped one way. */
export async function readFrame(h: Pick<Hybrid, 'id' | 'source'>, a: Step, b: Step, level: string): Promise<PairState> {
  const [x, y] = await Promise.all([readView(h, a, level), readView(h, b, level)]);
  for (const v of [x, y]) if (v.status !== 'ready') return v.status === 'loading' ? { status: 'loading' } : { status: 'none', state: v };
  const p = (x as { data: Side }).data, q = (y as { data: Side }).data;
  if (p.provenance.analysisVersion !== q.provenance.analysisVersion) return { status: 'version' };
  if ('components' in p && 'components' in q && !sameGrouping(p, q)) return { status: 'mixed' };
  return { status: 'ready', frame: { a, b, level, pair: pairOf(p, q) } };
}
export const canCompare = async (h: Pick<Hybrid, 'id' | 'source'>, a: Step, b: Step, level: string) => {
  const [x, y] = await Promise.all([readView(h, a, level), readView(h, b, level)]);
  return x.status === 'ready' && y.status === 'ready' && sameGrouping(x.data as ComponentView, y.data as ComponentView);
};

/**
 * `now`: where the pair asked for stands. `frame`: what is to be drawn, which while that pair is being read is the last
 * one that was, whole, with its own commits (`pending`). A pair that cannot be read or compared leaves nothing drawn.
 */
export function usePair(h: Hybrid, a: Step | undefined, b: Step | undefined, level: string | undefined, lang: 'en' | 'vi') {
  const scene = `${h.id}|${level}`, key = a && b && a.id !== b.id && level !== undefined ? `${scene}|${a.id}|${b.id}` : '';
  const [state, setState] = useState<{ key: string; scene: string; value: PairState }>();
  const asked = useRef<ReturnType<typeof lastAsked<{ key: string; scene: string; value: PairState }>>>(undefined);
  useEffect(() => {
    if (!key) return;
    const line = asked.current ??= lastAsked(setState);
    line.ask(() => readFrame(h, a!, b!, level!).catch((e): PairState => ({ status: 'none', state: { status: 'error', message: e instanceof Error ? e.message : String(e) } })).then(value => ({ key, scene, value })));
    return () => line.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names everything read
  }, [key]);
  const now: PairState = state && state.key === key ? state.value : { status: 'loading' };
  const raw = state?.scene === scene && state.value.status === 'ready' && (now.status === 'ready' || now.status === 'loading') ? state.value.frame : undefined;
  const frame = useMemo<Frame | undefined>(() => raw && { ...raw, pair: wordedPair(raw.pair, v => ('elements' in v ? localizeContainerView(v, lang) : localizeComponentView(v, lang))) }, [raw, lang]);
  return { now, frame, pending: !!frame && now.status === 'loading' };
}
