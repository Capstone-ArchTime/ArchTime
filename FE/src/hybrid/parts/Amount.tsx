import { Check, ChevronUp, Layers } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import type { Drawing } from '../lib/drawing';
import { usePop } from '../ds/usePop';
import { HY } from '../words';

/**
 * How much of a view is drawn. `short`: the parts and links worth seeing first. `parts`: every part, with the strongest
 * links. `all`: every part and every link. They are three answers, not one switch: a drawing with every part still leaves
 * links out, and must not be taken for the whole.
 */
export type Amount = 'short' | 'parts' | 'all';

/** Says that a drawing leaves something out, and lets a person choose how much of it to see. Nothing when it is whole and was from the start. */
export default function AmountMenu({ drawing, amount, onAmount, expert }: { drawing: Drawing; amount: Amount; onAmount: (a: Amount) => void; expert: boolean }) {
  const m = useMessages(HY), { open, setOpen, root } = usePop();
  const { parts, links } = drawing, cut = parts.shown < parts.total || links.shown < links.total;
  if (!cut && amount === 'short') return null;
  const options: [Amount, string, string][] = [
    ['short', m('amShort'), m('amShortHelp')],
    ...(amount === 'short' && parts.shown >= parts.total ? [] : [['parts', m('amParts', { count: parts.total }), m('amPartsHelp')] as [Amount, string, string]]),
    ['all', m('amAll', { parts: parts.total, links: links.total }), m(links.total > 60 ? 'amAllMany' : 'amAllHelp')],
  ];
  return <div ref={root} className="relative" data-cut data-amount={amount} data-parts={`${parts.shown}/${parts.total}`} data-links={`${links.shown}/${links.total}`}>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} className="flex h-8 items-center gap-2 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] px-3 text-xs text-[var(--at-muted)] hover:text-[var(--at-text)]">
      <Layers size={14} aria-hidden />{expert && cut ? `${m('partsCut', parts)} · ${m('linksDrawn', links)}` : m(!cut ? 'amWhole' : amount === 'parts' ? 'amSomeLinks' : 'amShortened')}<ChevronUp size={13} aria-hidden /></button>
    {open && <div role="dialog" aria-label={m('amTitle')} className="hy-panel absolute bottom-10 left-0 z-30 w-[330px] p-2" style={{ background: 'var(--at-panel-2)', boxShadow: 'var(--at-shadow-overlay)' }}>
      <p className="px-2.5 pb-1.5 pt-1 text-[13px]"><b className="font-semibold">{m('amTitle')}</b><span className="mt-0.5 block text-[var(--at-muted)]" data-drawn>{m('amDrawn', { a: parts.shown, b: parts.total, c: links.shown, d: links.total })}</span></p>
      <div role="group" aria-label={m('amTitle')}>{options.map(([key, name, help]) => <button key={key} type="button" aria-pressed={amount === key} data-choose={key} onClick={() => { onAmount(key); setOpen(false); }} className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--at-hover)]">
        <Check size={15} aria-hidden className={`mt-0.5 shrink-0 text-[var(--at-link)] ${amount === key ? '' : 'invisible'}`} /><span className="min-w-0 text-[13px] font-medium">{name}<span className="block text-xs font-normal text-[var(--at-muted)]">{help}</span></span></button>)}</div>
    </div>}
  </div>;
}
