import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';
import type { Step } from '@/features/c4/timeline';
import type { MonthRow } from '@/features/mining-coverage';
import { formatDate } from '@/i18n/format';
import { useMessages } from '@/i18n/define';
import { barAt, barsOf, changeOf, gapBefore, heightOf, ticksOf } from '../lib/line';
import { HY } from '../words';

type Value = { kind: 'point'; at: number } | { kind: 'range'; a: number; b: number };
type Handle = 'at' | 'a' | 'b';
const shortDay = (iso: string, unit: 'day' | 'month' = 'day') => formatDate(iso, unit === 'month' ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });

/**
 * The architecture timeline: a bar per mined commit (or per run of commits on a long line), as tall as the file
 * dependencies it changed; the history that was not mined, hatched, before it; and the commit shown, or the two compared.
 * Everything a pointer does here the keyboard does too: the handles are sliders (arrows, Page Up/Down, Home, End).
 */
export default function Timeline({ line, months, value, onChange, playing, onPlay, busy, expert, note, compact, origin, children }: {
  line: Step[]; months: readonly MonthRow[]; value: Value; onChange: (v: Value) => void;
  playing: boolean; onPlay: (on: boolean) => void; busy?: boolean; expert: boolean; /** Said under the play button instead of what it does (getting ready). */ note?: string;
  /** One low row, over a drawing. */ compact?: boolean; /** The commit the reader came from. */ origin?: { at: number; label: string }; /** Beside the bars. */ children?: ReactNode;
}) {
  const BARS_H = compact ? 24 : 52;
  const m = useMessages(HY);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const n = line.length;
  const bars = useMemo(() => barsOf(line, Math.max(24, Math.floor(width / 7))), [line, width]);
  const max = useMemo(() => Math.max(1, ...bars.map(b => b.added + b.removed)), [bars]);
  const step = bars.length ? width / bars.length : 0, thick = Math.max(3, Math.min(12, step * 0.46));
  // Over more than a year a day and a month do not say when: the year is part of every date.
  const long = n > 1 && Date.parse(line[n - 1].date) - Date.parse(line[0].date) > 330 * 86_400_000;
  const ticks = useMemo(() => ticksOf(line, bars, Math.max(1, Math.ceil((long ? 92 : 64) / Math.max(1, step)))), [line, bars, step, long]);
  const gap = useMemo(() => gapBefore(months, line[0]?.date), [months, line]);
  const xOf = (index: number) => (barAt(bars, index) + 0.5) * step;

  // While a handle is held the drawing waits: the commit is chosen on release.
  const [held, setHeld] = useState<{ handle: Handle; index: number }>();
  const [over, setOver] = useState<number>();
  const now = (h: Handle) => held?.handle === h ? held.index : value.kind === 'point' ? value.at : h === 'a' ? value.a : value.b;
  const clamp = useCallback((h: Handle, i: number) => {
    if (value.kind === 'point') return Math.max(0, Math.min(n - 1, i));
    return h === 'a' ? Math.max(0, Math.min(value.b - 1, i)) : Math.max(value.a + 1, Math.min(n - 1, i));
  }, [value, n]);
  const choose = (h: Handle, i: number) => {
    const to = clamp(h, i);
    onChange(value.kind === 'point' ? { kind: 'point', at: to } : h === 'a' ? { ...value, a: to } : { ...value, b: to });
  };
  const indexAt = (clientX: number) => {
    const r = box.current!.getBoundingClientRect(), b = bars[Math.max(0, Math.min(bars.length - 1, Math.floor((clientX - r.left) / Math.max(1, step))))];
    return b ? b.to : 0;
  };
  const grab = (h: Handle) => (e: PointerEvent<HTMLElement>) => { e.preventDefault(); e.currentTarget.focus(); e.currentTarget.setPointerCapture(e.pointerId); onPlay(false); setHeld({ handle: h, index: now(h) }); };
  const move = (h: Handle) => (e: PointerEvent) => { if (held?.handle === h) setHeld({ handle: h, index: clamp(h, indexAt(e.clientX)) }); };
  const drop = (h: Handle) => () => { if (held?.handle === h) { choose(h, held.index); setHeld(undefined); } };
  const key = (h: Handle) => (e: KeyboardEvent) => {
    const at = now(h), far = Math.max(5, Math.round(n / 20));
    const to = ({ ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, PageDown: at - far, PageUp: at + far, Home: 0, End: n - 1 } as Record<string, number>)[e.key];
    if (to === undefined) return;
    e.preventDefault(); onPlay(false); choose(h, to);
  };
  const press = (e: PointerEvent) => {
    onPlay(false);
    const i = indexAt(e.clientX);
    if (value.kind === 'point') return choose('at', i);
    choose(Math.abs(i - value.a) <= Math.abs(i - value.b) ? 'a' : 'b', i);
  };

  const lead: Handle = value.kind === 'point' ? 'at' : 'b';
  const leadAt = now(lead), handles: Handle[] = value.kind === 'point' ? ['at'] : ['a', 'b'];
  const lo = value.kind === 'range' ? now('a') : -1, hi = value.kind === 'range' ? now('b') : -1;
  const shown = held ? barAt(bars, held.index) : over;
  const tip = shown !== undefined && shown >= 0 ? bars[shown] : undefined;
  const tipStep = tip && line[held ? held.index : tip.to];
  // Dates over the two handles, kept apart when they are close.
  const near = value.kind === 'range' && Math.abs(xOf(hi) - xOf(lo)) < 76;
  // Stops where it arrives at the newest commit. Started from there, it first goes back, and the address says so a moment later.
  const was = useRef(leadAt);
  useEffect(() => { if (playing && leadAt >= n - 1 && was.current < n - 1) onPlay(false); was.current = leadAt; }, [playing, leadAt, n, onPlay]);

  return <section aria-label={m('tl')} className={compact ? 'flex min-w-0 shrink-0 items-center gap-4' : 'hy-panel flex shrink-0 items-stretch gap-4 py-2.5 pl-2 pr-5'} data-timeline>
    <div className="flex shrink-0 flex-col items-center justify-center gap-1 pl-1"><div className="flex items-center gap-1">
      <button type="button" aria-label={m('prev')} title={m('prev')} disabled={leadAt <= (value.kind === 'range' ? value.a + 1 : 0)} onClick={() => { onPlay(false); choose(lead, leadAt - 1); }} className="flex h-9 w-7 items-center justify-center rounded-md text-[var(--at-muted)] hover:text-[var(--at-text)] disabled:opacity-30"><ChevronLeft size={18} aria-hidden /></button>
      <button type="button" onClick={() => onPlay(!playing)} disabled={n < 2} aria-label={playing ? m('pause') : `${m('play')}. ${m(value.kind === 'range' ? 'playHelpT' : 'playHelp')}`} title={playing ? m('pause') : m(value.kind === 'range' ? 'playHelpT' : 'playHelp')}
        className={`flex ${compact ? 'h-9 w-9' : 'h-12 w-12'} items-center justify-center rounded-full bg-[var(--at-fill)] text-[var(--at-on-fill)] transition-colors hover:bg-[var(--at-fill-hover)] disabled:opacity-40`}>
        {playing ? <Pause size={compact ? 15 : 20} fill="currentColor" aria-hidden /> : <Play size={compact ? 15 : 20} fill="currentColor" className="translate-x-px" aria-hidden />}
      </button>
      <button type="button" aria-label={m('next')} title={m('next')} disabled={leadAt >= n - 1} onClick={() => { onPlay(false); choose(lead, leadAt + 1); }} className="flex h-9 w-7 items-center justify-center rounded-md text-[var(--at-muted)] hover:text-[var(--at-text)] disabled:opacity-30"><ChevronRight size={18} aria-hidden /></button></div>
      {!compact && <p className="w-[132px] truncate text-center text-xs text-[var(--at-muted)]" data-play-note>{note ?? (playing ? m('playingAt', { n: value.kind === 'range' ? leadAt - value.a : leadAt + 1, total: value.kind === 'range' ? n - 1 - value.a : n }) : value.kind === 'range' ? m('playWhatT') : m('playWhat', { count: n }))}</p>}
    </div>

    {gap && !compact && <div className="hidden shrink-0 pt-[22px] md:block" style={{ width: 150 }} title={`${m(expert ? 'notMined' : 'notMinedS')}: ${m('commits', { count: gap.commits })}`}>
      <div className="hy-hatch flex items-center justify-center rounded-md border border-dashed border-[var(--at-line-strong)] text-xs font-medium text-[var(--at-muted)]" style={{ height: BARS_H }}>
        <span className="rounded bg-[var(--at-panel)] px-1.5">{expert ? m('commits', { count: gap.commits }) : m('notMinedS')}</span></div>
      <p className="mt-1.5 truncate text-center text-xs text-[var(--hy-faint)]">{expert && m('notMined')} {gap.from.slice(5)}{gap.to !== gap.from && `–${gap.to.slice(5)}`}/{gap.to.slice(0, 4)}</p>
    </div>}

    <div className="relative min-w-0 flex-1 pt-[22px]">
      <div ref={box} className="relative cursor-pointer touch-none" style={{ height: BARS_H }} onPointerDown={e => { if (e.button === 0 && !(e.target as HTMLElement).closest('[role=slider]')) press(e); }}
        onPointerMove={e => { if (!held && step) setOver(Math.max(0, Math.min(bars.length - 1, Math.floor((e.clientX - box.current!.getBoundingClientRect().left) / step)))); }} onPointerLeave={() => setOver(undefined)}>
        {value.kind === 'range' && step > 0 && <div aria-hidden className="absolute -top-1 bottom-0 bg-[var(--hy-accent-soft)]" style={{ left: xOf(lo), width: xOf(hi) - xOf(lo) }} />}
        <svg aria-hidden className="absolute inset-0 overflow-visible" width={width} height={BARS_H}>
          {step > 0 && bars.map((b, i) => {
            const inside = value.kind === 'range' ? i > barAt(bars, lo) && i <= barAt(bars, hi) : i === barAt(bars, leadAt);
            const h = b.counted ? Math.max(3, heightOf(b, max) * (BARS_H - 6)) : 10, x = (i + 0.5) * step - thick / 2;
            const tone = inside ? 'var(--at-accent)' : 'var(--hy-bar)';
            return b.counted
              ? <rect key={i} x={x} y={BARS_H - h} width={thick} height={h} rx={Math.min(2, thick / 3)} fill={tone} fillOpacity={b.added + b.removed ? (i === over && !inside ? 1 : inside ? 0.95 : 0.8) : 0.45} />
              // Not counted: an outline, never a bar of height zero.
              : <rect key={i} x={x + 0.5} y={BARS_H - h} width={Math.max(2, thick - 1)} height={h - 0.5} rx={1.5} fill="none" stroke={tone} strokeDasharray="2 2" />;
          })}
          <path d={`M0 ${BARS_H + 0.5}H${width}`} stroke="var(--at-line-strong)" />
          {step > 0 && bars.map((b, i) => b.marks.length ? <path key={`m${i}`} d={`M${(i + 0.5) * step} ${BARS_H - 5}l5.5 5.5 -5.5 5.5 -5.5 -5.5z`} fill="var(--at-text)" stroke="var(--at-panel)" strokeWidth="1.5" /> : null)}
        </svg>
        {origin && step > 0 && <span aria-hidden data-origin title={origin.label} className="absolute -bottom-1 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-2 border-[var(--at-panel)] bg-[var(--at-text)]" style={{ left: xOf(origin.at) }} />}
        {step > 0 && handles.map(h => {
          const i = now(h), s = line[i], want = near ? (h === 'a' ? -34 : 34) : 0, shift = Math.max(30 - xOf(i), Math.min(width - 26 - xOf(i), want)) - (near && h === 'a' ? Math.max(0, xOf(hi) + 34 - (width - 26)) : 0);
          return <div key={h} role="slider" tabIndex={0} aria-label={m(h === 'at' ? 'at' : h === 'a' ? 'from' : 'to')} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={i} aria-valuetext={`${expert ? `${s.hash}, ` : ''}${formatDate(s.date)}, ${s.title.split('\n')[0]}`}
            onPointerDown={grab(h)} onPointerMove={move(h)} onPointerUp={drop(h)} onPointerCancel={() => setHeld(undefined)} onKeyDown={key(h)}
            className="absolute -top-6 bottom-0 z-10 w-6 -translate-x-1/2 cursor-ew-resize touch-none rounded" style={{ left: xOf(i), transition: held ? undefined : 'left 220ms ease-out' }}>
            <span aria-hidden className="absolute bottom-0 left-1/2 top-6 w-0.5 -translate-x-1/2 bg-[var(--at-accent)]" />
            <span aria-hidden className="absolute left-1/2 top-[18px] h-3 w-3 -translate-x-1/2 rounded-full border-2 border-[var(--at-panel)] bg-[var(--at-accent)]" />
            <span aria-hidden className="absolute -top-1 left-1/2 whitespace-nowrap rounded-md border border-[var(--at-accent)] bg-[var(--at-panel)] px-2 text-xs font-medium leading-5" style={{ transform: `translateX(calc(-50% + ${shift}px))` }}>{shortDay(s.date, long ? 'month' : 'day')}</span>
          </div>;
        })}
        {tip && tipStep && <div role="status" className="hy-panel pointer-events-none absolute top-full z-30 mt-2 w-72 p-3 text-xs shadow-xl" style={{ left: Math.max(0, Math.min(width - 288, (shown! + 0.5) * step - 144)), background: 'var(--at-panel-2)' }}>
          <p className="flex items-center gap-2 text-[var(--at-muted)]">{expert && <code className="hy-mono text-[var(--at-text)]">{tipStep.hash}</code>}{formatDate(tipStep.date)}{tip.to > tip.from && !held && <span>· {m('bin', { n: tip.to - tip.from + 1 })}</span>}</p>
          <p className="mt-1 line-clamp-2 text-[13px] font-medium">{tipStep.title.split('\n')[0]}</p>
          <p className="mt-1.5">{(() => {
            const c = held ? changeOf(tipStep) : tip.counted ? tip : null;
            return !c ? <span className="text-[var(--at-muted)]">{m('notCompared')}</span> : c.added + c.removed ? <><b className="text-[var(--at-success)]">+{c.added}</b> <b className="text-[var(--at-danger)]">−{c.removed}</b> <span className="text-[var(--at-muted)]">{m('deps')}</span></> : <span className="text-[var(--at-muted)]">{m('noDeps')}</span>;
          })()}{tip.marks.length > 0 && <span className="ml-2 font-medium">◆ {tip.marks.slice(0, 3).join(', ')}</span>}</p>
        </div>}
      </div>
      {!compact && <div aria-hidden className="relative mt-1.5 h-[18px] text-xs text-[var(--hy-faint)]" title={m('barHelp')}>{step > 0 && ticks.filter(t => t.bar === 0 || t.bar * step <= width - (long ? 78 : 56)).map(t => <span key={t.bar} className="absolute whitespace-nowrap" style={{ left: t.bar * step }}>{shortDay(t.date, t.unit)}</span>)}</div>}
      {busy && <span role="status" className="sr-only">{m('loading')}</span>}
    </div>
    {children}
  </section>;
}
