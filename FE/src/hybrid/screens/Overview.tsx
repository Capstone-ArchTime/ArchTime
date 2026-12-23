import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, ChevronRight, CircleDot, Combine } from 'lucide-react';
import { useStill } from '@/components/c4/useStill';
import type { Pair } from '@/features/c4/compare';
import { localizeComponentView, localizeContainerView } from '@/features/c4/localize';
import type { ComponentView, ContainerView } from '@/features/c4/types';
import { coverageRows } from '@/features/mining-coverage';
import { projectHref } from '@/features/project-routes';
import { useMessages } from '@/i18n/define';
import { formatDate } from '@/i18n/format';
import { readView, useView, type Hybrid } from '../data/useHybrid';
import { Action, Badge, Reading } from '../ds/ui';
import { changesOf, countsOf, pairOf, sameGrouping, structural, verdictOf, wordedPair } from '../lib/changes';
import { drawingOf } from '../lib/drawing';
import { changeOf, lastChange } from '../lib/line';
import { hybridHref, type usePlace } from '../place';
import AmountMenu, { type Amount } from '../parts/Amount';
import Inspector from '../parts/Inspector';
import Stage, { StageButtons, useCamera } from '../parts/Stage';
import { NoLine, NoView } from '../parts/States';
import Timeline from '../parts/Timeline';
import { useSay } from '../parts/useSay';
import { HY } from '../words';

export default function Overview({ h, nav }: { h: Hybrid; nav: ReturnType<typeof usePlace> }) {
  const m = useMessages(HY);
  const say = useSay();
  const { place, go } = nav, expert = place.mode === 'expert';
  const { line } = h, found = place.at ? line.findIndex(s => s.hash === place.at) : -1, at = found < 0 ? line.length - 1 : found, asked = line[at];
  const level = place.level ?? '';
  const { now, shown } = useView(h, asked, level);
  // The commit on screen: the one drawn. While the one asked for is read, the drawing, the date over it and the line
  // under it all stay on the last one; when it cannot be read there is no drawing, and the page says so for it.
  const ready = now.status !== 'loading', step = !ready && shown ? shown.step : asked, on = shown && shown.step.id === step?.id ? shown : undefined;
  const base = useView(h, step?.baseline ? line.find(s => s.id === step.baseline!.id) : undefined, level);
  const still = useStill();
  const [playing, setPlaying] = useState(false);
  const [amount, setAmount] = useState<Amount>('short'), [wire, setWire] = useState<string>(), [apart, setApart] = useState(false);
  const cam = useCamera(), panel = useRef<HTMLElement>(null);
  const [aspect, setAspect] = useState(2), narrow = window.innerWidth;
  useEffect(() => { const el = panel.current; if (!el) return; const w = new ResizeObserver(() => setAspect(el.clientWidth / Math.max(1, el.clientHeight - 56))); w.observe(el); return () => w.disconnect(); }, []);

  // Playing waits for each drawing to arrive: a frame is shown when it is read, never guessed.
  useEffect(() => {
    if (!playing || !ready || at >= line.length - 1) return;
    const next = line[at + 1];
    void readView(h, next, level);
    const t = setTimeout(() => go({ at: next.hash }, { quiet: true }), still ? 1600 : 1000);
    return () => clearTimeout(t);
  }, [playing, ready, at, line, h, level, go, still]);

  // The commit on screen against the one before it.
  const pair = useMemo<Pair | undefined>(() => {
    const a = base.now;
    if (a.status !== 'ready' || !on) return undefined;
    const x = a.data as ContainerView | ComponentView, y = on.data;
    if ('elements' in x !== 'elements' in y || x.provenance.analysisVersion !== y.provenance.analysisVersion || ('components' in x && 'components' in y && !sameGrouping(x, y))) return undefined;
    return wordedPair(pairOf(x, y), v => ('elements' in v ? localizeContainerView(v, m.language) : localizeComponentView(v, m.language)));
  }, [base.now, on, m.language]);
  const drawing = useMemo(() => {
    if (!on) return undefined;
    const view = 'elements' in on.data ? localizeContainerView(on.data, m.language) : localizeComponentView(on.data, m.language);
    const d = drawingOf(view, say, { aspect: Math.round(aspect * 4) / 4, maxParts: expert ? 24 : 12, maxWires: expert || amount === 'parts' ? 40 : 14, all: amount !== 'short', allLinks: amount === 'all', gather: !expert && !apart, keep: place.sel, wire, scene: `${h.id}|${on.container}|${expert}|${amount !== 'short'}|${Math.round(aspect * 2)}` });
    if (!pair) return d;
    // What this commit itself brought is marked; what it took away is on the Time page, where both sides are drawn.
    const fresh = new Set(pair.diff.rows.filter(r => r.change === 'added').map(r => r.after!.id));
    return { ...d, cards: d.cards.map(c => (fresh.has(c.id) ? { ...c, change: 'added' as const } : c)), wires: d.wires.map(w => (fresh.has(w.id) ? { ...w, change: 'added' as const } : w)) };
  }, [on, m.language, say, aspect, expert, amount, apart, place.sel, wire, pair, h.id]);

  if (!step) return <><h1>{m('oTitle')}</h1><NoLine h={h} expert={expert} /></>;
  const root = on && 'container' in on.data ? on.data.container : undefined;
  const card = drawing?.cards.find(c => c.id === place.sel), link = drawing?.wires.flatMap(w => w.group ?? [w]).find(w => w.id === wire);
  const open = (id: string) => { cam.set(null); setAmount('short'); setWire(undefined); go({ level: id || undefined, sel: undefined }); };
  const enter = (c: { drill?: string; group?: unknown }) => { if (c.group) { cam.set(null); setApart(true); go({ sel: undefined }, { quiet: true }); } else open(c.drill!); };
  const outside = drawing?.cards.filter(c => c.outside && !c.group).length ?? 0;
  const change = lastChange(line, line.indexOf(step)), count = change && changeOf(change), mine = pair && change?.id === step.id ? pair : undefined, structure = mine ? structural(changesOf(mine)) : [], verdict = mine && verdictOf(countsOf(mine));
  const files = !change || !count ? m(line.slice(0, line.indexOf(step) + 1).every(s => changeOf(s)) ? 'lcNone' : 'lcUnknown') : count.added && count.removed ? m('lcDeps', { added: count.added, removed: count.removed }) : count.added ? m('lcOnlyAdded', { added: count.added }) : m('lcOnlyRemoved', { removed: count.removed });
  const text = structure.length ? structure.slice(0, 2).map(i => m(`r_${i.reading}`, { name: i.row.name })).join(', ') : files;

  return <>
    <div className="flex shrink-0 items-center gap-4"><h1 className="min-w-0 flex-1 truncate max-xl:!text-[26px]">{m('oTitle')}</h1>
      {place.at && found < 0 && <Badge tone="warn">{m('notOnLine', { hash: place.at.slice(0, 10) })}</Badge>}
      <span className="flex items-center gap-3 text-sm text-[var(--at-muted)]" data-commit={step.hash}>{expert ? <><span className="hy-mono rounded-lg border border-[var(--at-overlay-edge)] bg-[var(--at-panel)] px-3 py-1.5 text-[var(--at-text)]" title={step.title}>{step.hash}</span>{formatDate(step.date)}</> : m('asOf', { date: formatDate(step.date) })}</span></div>
    <Timeline line={line} months={h.mining?.history ? coverageRows(h.mining.history.monthly, h.mining.mined.monthly) : []} value={{ kind: 'point', at }} expert={expert} onChange={v => { if (v.kind === 'point' && v.at !== at) go({ at: line[v.at].hash }); }}
      playing={playing} onPlay={on => { setPlaying(on); if (on && at >= line.length - 1) go({ at: line[0].hash }, { quiet: true }); }} busy={!ready} />
    <section ref={panel} aria-label={m('oMap')} className="hy-panel relative flex min-h-[300px] flex-1 flex-col overflow-hidden" data-pending={!ready && !!shown || undefined}>
      <div className="flex h-14 shrink-0 items-center gap-2 pl-5 pr-3">
        {level ? <nav aria-label={m('oMap')} className="flex min-w-0 items-center gap-1.5 text-base"><button type="button" onClick={() => open('')} className="text-[var(--at-muted)] hover:text-[var(--at-text)]">{m('oMap')}</button><ChevronRight size={16} aria-hidden className="text-[var(--hy-faint)]" /><h2 className="truncate text-base font-semibold">{root ? localizeName(root, m.language) : '…'}</h2></nav> : <h2 className="text-lg font-semibold">{m('oMap')}</h2>}
        <div className="flex-1" />
        {!ready && shown && <Reading>{expert ? m('shownIs', { hash: step.hash, next: asked.hash }) : m('shownIsS', { date: formatDate(asked.date) })}</Reading>}
        {on?.partial && <Badge tone="warn">{m('partialView')}</Badge>}
        {!expert && !level && apart && outside > 3 && <Action kind="quiet" size="s" onClick={() => { cam.set(null); setApart(false); go({ sel: undefined }, { quiet: true }); }}><Combine size={15} aria-hidden />{m('together')}</Action>}
        <StageButtons onFit={() => cam.set(null)} target={panel} />
      </div>
      {ready && now.status !== 'ready' ? <NoView h={h} state={now} expert={expert} /> : !drawing || !on ? <div className="hy-dots flex flex-1 items-center justify-center" role="status"><p className="rounded-lg bg-[var(--at-panel-2)] px-4 py-2 text-sm text-[var(--at-muted)]">{m('loading')}</p></div>
        : <Stage key={level} drawing={drawing} label={`${m('oMap')}, ${expert ? step.hash : formatDate(step.date)}`} camera={cam} expert={expert} selected={card?.id} wire={link?.id} onWire={id => { const w = drawing.wires.find(x => x.id === id); if (w?.group) { setWire(undefined); go({ sel: w.target }, { quiet: true }); return; } setWire(id); if (id) go({ sel: undefined }, { quiet: true }); }}
          onSelect={id => { cam.set(null); go({ sel: id }, { quiet: true }); }} onOpen={enter} least={0.74} inset={card || link ? (narrow > 1400 ? 340 : narrow >= 1280 ? 316 : 292) : 0}
          corner={<AmountMenu drawing={drawing} amount={amount} expert={expert} onAmount={x => { setAmount(x); cam.set(null); }} />}>
          {(card || link) && <Inspector h={h} drawing={drawing} card={link ? undefined : card} wire={link} snapshotId={on.step.id} commit={on.step.fullHash ?? on.step.hash} expert={expert} container={level || undefined}
            onSelect={id => { setWire(undefined); go({ sel: id }, { quiet: true }); }} onWire={id => { setWire(id); go({ sel: undefined }, { quiet: true }); }} onOpen={enter} onClose={() => { setWire(undefined); go({ sel: undefined }, { quiet: true }); }} />}
        </Stage>}
    </section>
    <section aria-label={m('lastChange')} className="hy-panel flex min-h-[60px] shrink-0 flex-wrap items-center gap-x-4 gap-y-2 py-2.5 pl-5 pr-3" data-latest={change?.hash}>
      <h2 className="text-base font-semibold">{m('lastChange')}</h2><span aria-hidden className="h-6 w-px bg-[var(--at-overlay-edge)] max-lg:hidden" />
      <p className="flex min-w-0 flex-1 items-center gap-2.5 text-[15px]"><CircleDot size={18} aria-hidden className={`shrink-0 ${structure.some(i => i.change === 'added') || (!structure.length && count && count.added >= count.removed) ? 'text-[var(--at-success)]' : 'text-[var(--at-muted)]'}`} />
        <span className="line-clamp-2">{text}{mine && !level && verdict !== 'structure' && <span className="text-[var(--at-muted)]">. {m(verdict === 'none' ? 'lcParts' : 'lcSame')}</span>}</span>{change && <button type="button" title={change.title} onClick={() => go({ at: change.hash })} className={`shrink-0 rounded border border-[var(--at-overlay-edge)] px-1.5 text-xs leading-5 text-[var(--at-muted)] hover:border-[var(--at-line-strong)] ${expert ? 'hy-mono' : ''}`}>{expert ? change.hash : formatDate(change.date)}</button>}</p>
      {change?.baseline && <>{!h.sample && expert && <Action size="s" to={projectHref(h.id, '/compare', { base: change.baseline.id, target: change.id })}>{m('seeEvidence')}</Action>}
        <Action size="s" kind="main" to={hybridHref(h.id, 'time', { mode: place.mode, a: change.baseline.hash, b: change.hash, level })}>{m('seeChange')}<ArrowUpRight size={15} aria-hidden /></Action></>}
    </section>
  </>;
}

const localizeName = (e: ComponentView['container'], lang: 'en' | 'vi') => localizeContainerView({ system: { name: '' }, elements: [e], relationships: [], limitations: [], provenance: { source: 'analysis', analysisVersion: '', snapshot: { hash: '' }, generatedAt: '', notes: [] } }, lang).elements[0].name;
