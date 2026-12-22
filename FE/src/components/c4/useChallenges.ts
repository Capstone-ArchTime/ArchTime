import { useMemo, useState } from 'react';
import { judge, makeChallenges, type Challenge, type Outcome, type Pick, type Shown } from '@/features/c4/challenges';
import type { ComponentView } from '@/features/c4/types';
import type { Lit } from './C4Diagram';

type Result = { kind: Challenge['kind']; solved: boolean; hints: number };
type State = { round: number; index: number; found: string[]; hints: number; last: Outcome | null; lastPick?: string; revealed: boolean; results: Result[] };
const START: State = { round: 0, index: 0, found: [], hints: 0, last: null, revealed: false, results: [] };

/** The challenge game of one drawing: what is asked, what was found, and what to light on the drawing. */
export function useChallenges(view: ComponentView | null, shown: Shown | null, active: boolean) {
  const [state, setState] = useState<State>(START);
  const list = useMemo(() => (active && view && shown ? makeChallenges(view, shown, state.round) : []), [active, view, shown, state.round]);
  const current: Challenge | undefined = list[state.index];
  const finished = (s: State) => s.last?.done || s.revealed;
  const pick = (choice: Pick) => setState(s => {
    if (!current || finished(s)) return s;
    const last = judge(current, choice, s.found);
    const results = last.done ? [...s.results, { kind: current.kind, solved: true, hints: s.hints }] : s.results;
    return { ...s, found: last.found, last, lastPick: choice.id, results };
  });
  const next = () => setState(s => ({ ...s, index: s.index + 1, found: [], hints: 0, last: null, revealed: false,
    results: finished(s) || !current ? s.results : [...s.results, { kind: current.kind, solved: false, hints: s.hints }] }));
  const lit: Lit | null = (() => {
    if (!current) return null;
    const answers = current.kind === 'owner' ? [current.answer] : current.answers;
    if (state.revealed) return current.kind === 'cycle' ? { nodes: new Set<string>(), edges: new Set(answers) } : { nodes: new Set(answers), edges: new Set<string>() };
    if (current.kind === 'impact' && state.found.length) return { nodes: new Set([current.target, ...state.found]), edges: new Set<string>() };
    return null;
  })();
  return {
    list, current, state, lit,
    pick,
    hint: () => setState(s => ({ ...s, hints: Math.min(2, s.hints + 1) })),
    reveal: () => setState(s => ({ ...s, revealed: true, results: [...s.results, { kind: current!.kind, solved: false, hints: s.hints }] })),
    next,
    again: () => setState(s => ({ ...START, round: s.round + 1 })),
    reset: () => setState(START),
  };
}
export type ChallengeGame = ReturnType<typeof useChallenges>;

