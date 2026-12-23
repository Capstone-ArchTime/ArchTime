import { useEffect, useState } from 'react';
import { getOnboardingGuide } from '@/features/onboarding-guide';
import type { Step } from '@/features/c4/timeline';
import { checkedGuide, guideOf, type GuideState } from '../lib/guide';
import type { Hybrid } from './useHybrid';

/**
 * The reading order of one workspace at one commit. It is kept with the question it answers: after another commit is
 * chosen, or when its own request fails, the guide read before is never shown in its place.
 */
export function useGuide(h: Pick<Hybrid, 'id' | 'sample'>, step: Step | undefined): GuideState & { retry: () => void } {
  const [turn, setTurn] = useState(0), retry = () => setTurn(turn + 1);
  const key = h.sample || !step ? '' : `${h.id}|${step.id}|${turn}`;
  const [state, setState] = useState<{ key: string; value: GuideState }>();
  useEffect(() => {
    if (!key) return;
    const c = new AbortController();
    void checkedGuide(getOnboardingGuide(h.id, c.signal, step!.id), step!).then(value => { if (!c.signal.aborted) setState({ key, value }); });
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the workspace, the snapshot and the attempt
  }, [key]);
  return { ...guideOf(key, state), retry };
}
