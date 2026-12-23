import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleMinus, CirclePlus, Clock3, GitCompareArrows, PencilLine, TriangleAlert } from 'lucide-react';
import type { Step } from '@/features/c4/timeline';
import { coverageRows, type MonthRow } from '@/features/mining-coverage';
import { getMiningOverview } from '@/features/mining-api';
import { formatDate } from '@/i18n/format';
import { Action, Reading } from '../ds/ui';
import { verdictOf, type Counts } from '../lib/changes';
import { gapBefore } from '../lib/line';
import Timeline from '../parts/Timeline';
import type { MapWords } from './MapPilot';
import type { Time } from './useTime';

const nameOf = (s: Step | undefined) => s?.milestone?.label || s?.tags?.[0];

/** How many parts and links came, went and changed inside, as signs and numbers with their words. */
function Moved({ m, c, inside }: { m: MapWords; c: Counts; inside: boolean }) {
  const sum = (k: 'added' | 'removed') => [c.parts[k] && m(inside ? 'tParts' : 'tApps', { count: c.parts[k] }), c.around[k] && m('tAround', { count: c.around[k] }), c.links[k] && m('tLinks', { count: c.links[k] })].filter(Boolean).join(', ');
  const plus = sum('added'), minus = sum('removed'), edited = c.parts.modified;
  return <>{plus && <span className="inline-flex items-center gap-1"><CirclePlus size={13} aria-hidden className="text-[var(--at-success)]" />{m('tMore', { list: plus })}</span>}
    {minus && <span className="inline-flex items-center gap-1"><CircleMinus size={13} aria-hidden className="text-[var(--at-danger)]" />{m('tLess', { list: minus })}</span>}
    {!plus && !minus && !edited && m('tLinkOnly')}
    {edited > 0 && <span className="inline-flex items-center gap-1"><PencilLine size={12} aria-hidden className="text-[var(--at-warn)]" />{m('tEdited', { count: edited })}</span>}</>;
}

/**
 * The architecture's time over its drawing: the moment drawn, the ones before and after it, a replay, and what changed
 * since the moment before. It holds one moment; two are set side by side on the Compare page.
 */
export default function TimeStrip({ m, t, projectId, inside, simple, wide, trip, pending, compare, left, onEnter }: {
  m: MapWords; t: Time; projectId: string; inside: boolean; simple: boolean; wide: boolean;
  /** The moment the reader's journey was read at. */ trip?: { snapshotId: string; hash: string };
  /** The moment on the drawing while the one asked for is read. */ pending?: Step | null;
  compare?: string; /** What went and could not be put on the drawing: how much, and where all of it is listed. */ left?: { count: number; to: string }; /** Into an application that changed inside. */ onEnter: (id: string) => void;
}) {
  const [chose, setOpen] = useState<boolean>(), open = (chose ?? (wide && !trip)) && t.n > 1;
  const [months, setMonths] = useState<MonthRow[]>([]);
  // What was not analysed is said, not guessed: without the mining overview nothing is.
  useEffect(() => {
    if (!open) return;
    const c = new AbortController();
    getMiningOverview(projectId, c.signal).then(o => { if (!c.signal.aborted && o.history) setMonths(coverageRows(o.history.monthly, o.mined.monthly)); }).catch(() => { /* an extra */ });
    return () => c.abort();
  }, [open, projectId]);
  if (t.status === 'loading') return <div className="h-10 shrink-0 border-b border-[var(--at-line)]" data-time="loading" />;
  if (t.status === 'error') return <div className="flex h-10 shrink-0 items-center gap-2 border-b border-[var(--at-line)] px-5 text-[13px] text-[var(--at-muted)]" data-time="error"><Clock3 size={14} aria-hidden />{m('tFailed')}<Action size="s" kind="quiet" onClick={t.retry}>{m('again')}</Action></div>;
  if (!t.n && !t.point) return null;

  const { line, n, at } = t, step = line[t.aim] ?? t.point, name = nameOf(line[t.aim]), origin = trip ? line.findIndex(s => s.id === trip.snapshotId) : -1, gap = gapBefore(months, line[0]?.date), verdict = t.counts && verdictOf(t.counts);
  const when = step && <span className="flex min-w-0 items-baseline gap-2 whitespace-nowrap" data-moment={step.hash.slice(0, 7)}><b className="text-sm font-semibold">{formatDate(step.date)}</b><span className="hy-mono text-xs text-[var(--at-muted)]" title={step.title.split('\n')[0]}>{step.hash.slice(0, 7)}</span>{name && <span className="max-w-32 truncate rounded bg-[var(--hy-accent-soft)] px-1.5 text-xs text-[var(--at-link)]" title={name}>{name}</span>}
    <span className={`min-w-0 truncate text-xs text-[var(--at-muted)] ${open ? '' : 'max-md:hidden'}`}>{t.aim >= 0 ? t.aim === n - 1 ? m('tNewest') : m('tOf', { n: t.aim + 1, total: n }) : ''}</span></span>;
  const news = t.ahead ? <Reading>{m('tPreparing', t.ahead)}</Reading>
    : t.playing ? <span data-playing>{m('tPlaying', { n: Math.max(1, t.turnOf + 1), total: t.playing.stops.length })}{t.playing.stops.length < t.playing.of && ` · ${m('tSome', { n: t.playing.stops.length, total: t.playing.of })}`}</span>
      : pending !== undefined || !t.settled ? <Reading>{pending ? m('tPending', { date: formatDate(pending.date), hash: pending.hash.slice(0, 7) }) : m('tReading')}</Reading>
        : at < 0 ? <span className="text-[var(--at-warn)]">{m('tOff')}</span>
          : t.first ? m('tFirst') : t.comparing ? <Reading>{m('tComparing')}</Reading>
            : t.told && t.told.status !== 'ok' ? <span className="text-[var(--at-warn)]" data-news={t.told.status}>{m(`tNot_${t.told.status}`)}</span>
              : t.counts && t.prev ? <span className="flex items-center gap-x-2.5 max-md:flex-wrap" data-news={verdict}><span title={t.prev.title.split('\n')[0]}>{m('tSince', { date: formatDate(t.prev.date), hash: t.prev.hash.slice(0, 7) })}</span>
                {verdict === 'none' ? m(inside ? 'tSameIn' : 'tSame') : <Moved m={m} c={t.counts} inside={inside} />}
                {t.within && <button type="button" onClick={() => onEnter(t.within!.id)} className="inline-flex items-center gap-1 font-medium text-[var(--at-link)] hover:underline" data-within={t.within.id}>{m('tWithin', { name: t.within.name })}<ArrowRight size={13} aria-hidden /></button>}
                {t.missed > 0 && !simple && <span className="text-[var(--at-warn)]">{m('tMissed', { count: t.missed })}</span>}</span>
                : n > 1 ? m('tHint') : m('tOnly');
  // Beside the words, which may be cut short or put away: it is said at every width, with the strip open or not.
  const missing = left && <Link to={left.to} title={`${m('tLeft', { count: left.count })}. ${m('tLeftHelp')}`} aria-label={m('tLeft', { count: left.count })} className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-[13px] font-medium text-[var(--at-warn)] hover:underline" data-left={left.count}><TriangleAlert size={14} aria-hidden />{left.count}<span className="max-xl:hidden">{m('tLeftShort')}</span></Link>;
  const toggle = n > 1 && <Action size="s" kind="quiet" icon aria-expanded={open} aria-label={m(open ? 'tShut' : 'tOpen')} title={m(open ? 'tShut' : 'tOpen')} onClick={() => setOpen(!open)} data-time-toggle>{open ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}</Action>;
  const beside = compare && <Action size="s" to={compare} title={m('tCompareHelp')} aria-label={m('tCompare')} data-compare><GitCompareArrows size={15} aria-hidden /><span className="max-xl:hidden">{m('tCompare')}</span></Action>;

  return <div className="shrink-0 border-b border-[var(--at-line)] !rounded-none bg-[var(--at-panel)] px-3 md:px-4" data-time={open ? 'open' : 'line'} data-at={at}>
    {open ? <div className="flex flex-col pb-1.5 pt-0.5">
      <Timeline compact line={line} months={months} value={{ kind: 'point', at: t.aim >= 0 ? t.aim : t.near ?? n - 1 }} expert={!simple} onChange={v => { if (v.kind === 'point') t.move(v.at); }} playing={!!t.playing || !!t.ahead} onPlay={on => { if (on) void t.play(); else if (t.playing || t.ahead) t.stop(); }} busy={pending !== undefined || !t.settled}
        origin={origin >= 0 ? { at: origin, label: m('tOrigin') } : undefined}><div className="flex shrink-0 items-center gap-1">{missing}{beside}{toggle}</div></Timeline>
      <p className="mt-1.5 flex min-h-5 flex-wrap items-center md:h-6 md:flex-nowrap md:overflow-hidden gap-x-4 gap-y-0.5 pl-1 text-[13px] leading-5 text-[var(--at-muted)]"><span className="text-[var(--at-text)]">{when}</span>{/* On a phone it has a row of its own, always as high: the map below must not jump with the words. */}<span className="min-w-0 flex-1 max-md:h-10 max-md:basis-full max-md:overflow-y-auto md:shrink-0 md:basis-auto md:whitespace-nowrap" aria-live={t.playing ? 'off' : 'polite'}>{news}</span>
        <span className="min-w-0 truncate text-xs max-lg:hidden" title={gap ? m('tGapHelp', { from: gap.from, to: gap.to }) : m('tBarsHelp')}>{m('tBars')}{gap && ` · ${m('tGap', { count: gap.commits })}`}</span></p></div>
      : <div className="flex min-h-10 items-center gap-x-3 gap-y-0.5 py-1 text-[13px] text-[var(--at-muted)]"><Clock3 size={15} aria-hidden className="shrink-0" /><span className="min-w-0 text-[var(--at-text)] max-md:flex-1 md:shrink-0">{when}</span><span className="min-w-0 flex-1 truncate max-md:hidden" aria-live="polite">{news}</span>
        {at < 0 && t.near !== undefined && <Action size="s" onClick={() => t.move(t.near!)} data-nearest>{m('tNearest')}</Action>}
        {n > 1 && <><Action size="s" kind="quiet" icon aria-label={m('tPrev')} title={m('tPrev')} disabled={t.aim <= 0} onClick={() => t.move(t.aim - 1)} data-time-prev><ChevronLeft size={16} aria-hidden /></Action><Action size="s" kind="quiet" icon aria-label={m('tNext')} title={m('tNext')} disabled={t.aim < 0 || t.aim >= n - 1} onClick={() => t.move(t.aim + 1)} data-time-next><ChevronRight size={16} aria-hidden /></Action></>}
        {missing}{beside}{toggle}</div>}
  </div>;
}
