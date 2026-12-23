import type { ReactNode } from 'react';
import { ChevronDown, Info, TriangleAlert } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import { usePop } from '../ds/usePop';
import { HY } from '../words';

/**
 * What a result rests on, in one place that opens: how many commits, what was not analysed, why it does not start or end
 * where one would expect. `warn`: something is missing that a reader should know of; it shows without opening, in words.
 */
export default function DataNote({ warn, lines, children }: { warn: boolean; lines: readonly (string | false | undefined)[]; children?: ReactNode }) {
  const m = useMessages(HY), { open, setOpen, root } = usePop();
  const Icon = warn ? TriangleAlert : Info;
  return <span ref={root as React.RefObject<HTMLSpanElement & HTMLDivElement>} className="relative inline-flex" data-note={warn ? 'warn' : 'info'}>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ${warn ? 'bg-[var(--hy-warn-soft)] text-[var(--at-warn)]' : 'text-[var(--at-muted)] hover:text-[var(--at-text)]'}`}>
      <Icon size={13} aria-hidden />{m(warn ? 'dnPartial' : 'dnAbout')}<ChevronDown size={13} aria-hidden /></button>
    {open && <span role="dialog" aria-label={m('dnAbout')} className="hy-panel absolute left-0 top-9 z-40 block w-[340px] max-w-[80vw] space-y-2 p-4 text-[13px] leading-5 text-[var(--at-text)]" style={{ background: 'var(--at-panel-2)', boxShadow: 'var(--at-shadow-overlay)' }}>
      <b className="block text-sm font-semibold">{m('dnAbout')}</b>{lines.filter(Boolean).map((x, i) => <span key={i} className="block">{x}</span>)}{children}</span>}
  </span>;
}
