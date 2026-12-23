import { ArrowUpRight } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import { compareHref } from '@/features/compare-link';
import { projectHref } from '@/features/project-routes';
import { Action, StateNote } from '../ds/ui';
import type { Hybrid, ViewState } from '../data/useHybrid';
import { hybridHref } from '../place';
import { HY } from '../words';

/** Nothing mined: what will be here, and what this person can do about it. */
export function NoLine({ h, expert }: { h: Hybrid; expert: boolean }) {
  const m = useMessages(HY);
  return <div className="hy-panel hy-dots flex flex-1"><StateNote art="timeline" title={m('noLine')} body={`${m(expert ? 'noLineBody' : 'noLineBodyS')}${h.canMaintain ? '' : ` ${m(expert ? 'noLineAsk' : 'noLineAskS')}`}`}>
    {h.canMaintain && <Action kind="main" to={projectHref(h.id)}>{m(expert ? 'covManage' : 'covManageS')}<ArrowUpRight size={16} aria-hidden /></Action>}
    <Action to={hybridHref('sample', 'overview')}>{m('trySample')}</Action></StateNote></div>;
}

/** Why there is no drawing for a snapshot. */
export function NoView({ h, state, expert, compare }: { h: Hybrid; expert: boolean; /** The two commits, to set beside each other in the interface in use. */ compare?: { base: string; target: string; level?: string }; state: Exclude<ViewState<unknown>, { status: 'ready' } | { status: 'loading' }> }) {
  const m = useMessages(HY);
  if (state.status === 'error') return <StateNote art="server" title={m('failed')} body={state.message === 'snapshot-mismatch' ? m('mismatch') : state.message} />;
  return <StateNote art="module" title={m('noMap')} body={`${m('noMapBody')}${expert ? ` (${state.reason})` : ''}`}>{!h.sample && compare && <Action kind="main" to={compareHref(h.id, { view: 'overview', ...compare })}>{m('compareFiles')}<ArrowUpRight size={16} aria-hidden /></Action>}{!h.sample && <Action to={`/workspace/${encodeURIComponent(h.id)}?tab=map`}>{m('openDeps')}<ArrowUpRight size={16} aria-hidden /></Action>}</StateNote>;
}
