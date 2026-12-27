import { Button, Tag, Tooltip } from 'antd';
import { useMessages } from '@/i18n/define';
import { arrowKey, type ReviewedArrow } from '@/features/diagram-setup';
import { panel } from '../workspace-store';
import { SETUP } from './messages';

/** The dependencies of the code, one line each: allowed or not. This takes the place of writing rules by hand. */
export function ArrowReview({ arrows, nameOf, locked, onAllow, onForbid, onAllowRest }: {
  arrows: ReviewedArrow[];
  nameOf: (id: string) => string;
  locked: boolean;
  onAllow: (arrow: ReviewedArrow) => void;
  onForbid: (arrow: ReviewedArrow) => void;
  onAllowRest: () => void;
}) {
  const m = useMessages(SETUP);
  const undecided = arrows.filter(a => a.state === 'undecided').length;
  const allowed = arrows.filter(a => a.state === 'allowed');
  const row = (a: ReviewedArrow) => { const source = nameOf(a.source), target = nameOf(a.target); return <li key={arrowKey(a.source, a.target)} className="py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <div className="min-w-0">
      <p className="text-sm break-words flex flex-wrap items-center gap-x-2">{source} → {target}{a.circle && a.state !== 'allowed' && <Tooltip title={m('circleHint')}><Tag color="orange" tabIndex={0}>{m('circle')}</Tag></Tooltip>}</p>
      <p className="text-xs text-[var(--at-muted)] break-all">{m('importsCount', { count: a.count })} · <span className="font-mono">{a.example.from} → {a.example.to}</span></p>
    </div>
    <div role="group" aria-label={m('decide', { source, target })} className="flex gap-1 shrink-0">
      <Button size="small" type={a.state === 'allowed' ? 'primary' : 'default'} aria-pressed={a.state === 'allowed'} disabled={locked} onClick={() => onAllow(a)}>{m('allowed')}</Button>
      <Button size="small" danger type={a.state === 'forbidden' ? 'primary' : 'default'} aria-pressed={a.state === 'forbidden'} disabled={locked} onClick={() => onForbid(a)}>{m('notAllowed')}</Button>
    </div>
  </li>; };
  return <section className={panel} aria-label={m('reviewTitle')}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-80"><h3 className="font-semibold flex flex-wrap items-center gap-2">{m('reviewTitle')}{arrows.length > 0 && <Tag color={undecided ? 'gold' : 'green'}>{undecided ? m('undecided', { count: undecided }) : m('allDecided')}</Tag>}</h3><p className="text-xs text-[var(--at-muted)] mt-1">{arrows.length ? m('reviewHint') : m('noArrows')}</p></div>
      {undecided > 0 && <Button size="small" disabled={locked} onClick={onAllowRest}>{m('allowRest', { count: undecided })}</Button>}
    </div>
    <ul className="divide-y divide-[var(--at-line)] mt-2">{arrows.filter(a => a.state !== 'allowed').map(row)}</ul>
    {allowed.length > 0 && <details className="mt-2"><summary className="text-sm cursor-pointer">{m('showAllowed', { count: allowed.length })}</summary><ul className="divide-y divide-[var(--at-line)]">{allowed.map(row)}</ul></details>}
  </section>;
}
