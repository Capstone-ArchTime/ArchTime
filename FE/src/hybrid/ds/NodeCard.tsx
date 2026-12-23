import type { CSSProperties } from 'react';
import { Maximize2, Minus, PencilLine, Plus } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import Art from '../assets/Art';
import { SIZES, type Card, type CardSize } from '../lib/drawing';
import { HY } from '../words';

export const TONE: Record<string, string> = { added: 'var(--at-success)', removed: 'var(--at-danger)', modified: 'var(--at-warn)' };

/** One part of an architecture drawing: its picture, its name, and what the analysis read about it. A change is a mark and an edge, never the colour alone. */
export default function NodeCard({ card, box, size, selected, dim, onSelect, onOpen, expert, showSame, badge }: { card: Card; box: { w: number; h: number }; size: CardSize; selected: boolean; dim: boolean; onSelect: () => void; onOpen?: () => void; expert: boolean; /** How a part changed inside is shown: with a coloured edge, with its small mark only, or not at all. */ showSame?: 'edge' | 'mark'; /** The steps of a way that are at this part. */ badge?: { text: string; now: boolean; label: string } }) {
  const m = useMessages(HY);
  const s = SIZES[size], mark = card.change === 'same' || (card.change === 'modified' && !showSame && !selected) ? undefined : card.change;
  const color = mark && TONE[mark], tint = mark === 'added' ? 'var(--hy-success-soft)' : mark === 'removed' ? 'var(--hy-danger-soft)' : mark === 'modified' && showSame === 'edge' ? 'var(--hy-warn-soft)' : undefined;
  const style: CSSProperties = {
    width: box.w, height: box.h, opacity: dim ? 0.38 : 1, borderColor: selected ? 'var(--at-accent)' : mark === 'modified' && showSame !== 'edge' ? 'var(--at-overlay-edge)' : color ?? (card.hub ? 'color-mix(in srgb, var(--at-accent) 55%, var(--at-line))' : 'var(--at-overlay-edge)'),
    borderStyle: mark === 'removed' || card.group ? 'dashed' : 'solid', boxShadow: selected ? '0 0 0 2px var(--at-accent), var(--at-shadow-card)' : 'var(--at-shadow-card)',
    background: tint ? `linear-gradient(${tint}, ${tint}), var(--at-panel)` : card.around ? 'var(--at-floor-color)' : 'var(--at-panel)',
  };
  const look = 'hy-node relative flex rounded-xl border text-left';
  const steps = badge && <span role="img" aria-label={badge.label} data-steps={badge.text} data-now={badge.now || undefined} className="hy-badge">{badge.text}</span>;
  if (card.group) return <div className="relative" style={{ width: box.w, height: box.h }}>
    <button type="button" data-card={card.id} aria-pressed={selected} onClick={onSelect} onDoubleClick={onOpen} className={`${look} flex-col px-3 pb-2 pt-2.5`} style={style}>
      <span className="pr-9 text-[15px] font-semibold leading-6">{card.name}</span>
      <span className="mt-1 block w-full">{card.group.map(c => <span key={c.id} className="flex h-[30px] items-center gap-2.5 text-[13px]"><Art name={c.art} size={26} eager /><span className="min-w-0 flex-1 truncate">{c.name}</span></span>)}</span>
    </button>
    {steps}{onOpen && <button type="button" onClick={onOpen} aria-label={m('apart')} title={m('apart')} className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-md text-[var(--at-muted)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text)]" data-apart><Maximize2 size={14} aria-hidden /></button>}
  </div>;
  const art = card.hub ? 96 : s.art;
  const sign = mark && <span role="img" aria-label={m(mark === 'added' ? 'legendAdded' : mark === 'removed' ? 'legendRemoved' : 'legendEdited')} data-mark={mark} className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-md text-[var(--at-floor-color)]" style={{ background: color }}>
    {mark === 'added' ? <Plus size={13} strokeWidth={3} aria-hidden /> : mark === 'removed' ? <Minus size={13} strokeWidth={3} aria-hidden /> : <PencilLine size={11} strokeWidth={2.6} aria-hidden />}</span>;
  if (size === 'tall') return <button type="button" data-card={card.id} aria-pressed={selected} onClick={onSelect} onDoubleClick={onOpen} title={card.name} className={`${look} flex-col items-center px-2.5 pb-2 pt-2`} style={{ ...style, textAlign: 'center' }}>
    <Art name={card.art} size={expert ? 64 : art} eager />
    <span className="mt-1 line-clamp-2 w-full text-[15px] font-semibold leading-[1.2] [overflow-wrap:anywhere]">{card.name}</span>
    <span className={`mt-0.5 w-full text-xs leading-[1.3] text-[var(--at-muted)] ${expert ? 'line-clamp-2' : 'line-clamp-1'}`}>{card.sub}</span>{steps}{sign}
  </button>;
  return <button type="button" data-card={card.id} data-hub={card.hub} aria-pressed={selected} onClick={onSelect} onDoubleClick={onOpen} title={card.name} className={`${look} items-center ${size === 'large' ? 'gap-3 px-3.5' : 'gap-2.5 px-3'}`} style={style}>
    <Art name={card.art} size={art} eager />
    <span className="min-w-0 flex-1">
      <span className={`block font-semibold ${card.hub ? 'line-clamp-2 text-lg leading-[1.25]' : size === 'large' ? 'line-clamp-2 text-base leading-[1.25]' : 'line-clamp-2 text-sm leading-tight'}`} style={{ color: color && mark !== 'modified' ? color : undefined }}>{card.name}</span>
      <span className={`mt-1 ${size === 'small' ? 'line-clamp-1' : 'line-clamp-2'} text-[13px] leading-[1.3] text-[var(--at-muted)] ${card.mono && expert ? 'hy-mono !text-xs' : ''}`}>{card.sub}</span>
      {card.hub && <span className="mt-1.5 block text-xs font-medium text-[var(--at-link)]">{m('hubLinks', { count: card.hub })}</span>}
      {expert && size === 'large' && card.node && <span className="hy-mono mt-1 block truncate text-[11px] leading-none text-[var(--hy-faint)]">{card.node.basis}</span>}
    </span>
    {steps}{sign}
  </button>;
}
