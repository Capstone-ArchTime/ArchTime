import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, CircleMinus, CirclePlus, List, PencilLine, X } from 'lucide-react';
import { useStill } from '@/components/c4/useStill';
import type { Step } from '@/features/c4/timeline';
import { localizeContainerView } from '@/features/c4/localize';
import { coverageRows, summarizeCoverage, unminedBetween } from '@/features/mining-coverage';
import { projectHref } from '@/features/project-routes';
import { useMessages } from '@/i18n/define';
import { formatDate, formatNumber } from '@/i18n/format';
import { readView, type Hybrid } from '../data/useHybrid';
import { canCompare, readFrame, usePair, type Frame } from '../data/usePair';
import { Action, Badge, Reading, Segmented, StateNote } from '../ds/ui';
import { changesOf, countsOf, isComponent, partsShown, tiesGone, verdictOf, type ChangeItem, type Counts } from '../lib/changes';
import { changeOf, playStops, unbroken } from '../lib/line';
import { keysOf, pairDrawing, sideOf } from '../lib/drawing';
import { stepsOf, toldAt } from '../lib/story';
import type { usePlace } from '../place';
import AmountMenu, { type Amount } from '../parts/Amount';
import DataNote from '../parts/DataNote';
import { ChangeEvidence, ChangeList } from '../parts/Evidence';
import Figures from '../parts/Figures';
import Stage, { StageButtons, useCamera } from '../parts/Stage';
import { NoLine, NoView } from '../parts/States';
import Timeline from '../parts/Timeline';
import { useSay } from '../parts/useSay';
import { HY } from '../words';

/**
 * A replay stops at no more commits than this. All of them are read before it starts, so every part it will show has its
 * place and nothing moves; a longer way is shortened to the commits that changed the most (playStops), and the page says so.
 */
const STOPS = 40;

export default function Time({ h, nav, pick, list: listed }: { h: Hybrid; nav: ReturnType<typeof usePlace>; /** The two moments as lists, on a page that has a heading of its own. `held`: another pair is being read or replayed, so what is drawn is not settled. */ pick?: (a: number, b: number, now: { level?: string; held: boolean }) => ReactNode; /** Opened on the list of the changes: every one, or those that went. */ list?: 'all' | 'removed' }) {
  const H = pick ? 'h2' : 'h1';
  const m = useMessages(HY);
  const say = useSay(), still = useStill();
  const { place, go } = nav, expert = place.mode === 'expert', [room, setRoom] = useState({ w: 1000, h: 360 }), overlay = (place.view ?? (expert && room.w >= 640 ? 'side' : 'overlay')) === 'overlay';
  const { line } = h, n = line.length;
  const at = (hash?: string) => (hash ? line.findIndex(s => s.hash === hash) : -1);
  const chosen = at(place.a) >= 0 || at(place.b) >= 0, lost = [place.a, place.b].find(x => x && at(x) < 0);
  const b0 = at(place.b) >= 0 ? at(place.b) : n - 1, a = Math.min(at(place.a) >= 0 ? at(place.a) : 0, Math.max(0, b0 - 1));

  // The levels to compare: the applications, then inside each one that can be opened.
  const [apps, setApps] = useState<{ id: string; name: string; api: boolean }[]>();
  useEffect(() => {
    if (!line[b0]) return;
    let live = true;
    void readView(h, line[b0]).then(v => { if (live) setApps(v.status === 'ready' && 'elements' in v.data ? localizeContainerView(v.data, m.language).elements.filter(e => e.drillable).map(e => ({ id: e.id, name: e.name, api: e.kind === 'api' })) : []); });
    return () => { live = false; };
  }, [h, line, b0, m.language]);

  // Where it opens when no commit was asked for: the longest stretch whose components were grouped one way.
  const main = apps?.find(x => x.api) ?? apps?.[0], mainId = main?.id;
  const [opened, setOpened] = useState<{ b: number; from?: string }>();
  useEffect(() => {
    if (chosen || !apps || opened) return;
    let live = true;
    void (async () => {
      if (!mainId) return { b: n - 1 };
      const first = await readView(h, line[0], mainId);
      if (first.status !== 'ready' || await canCompare(h, line[0], line[n - 1], mainId)) return { b: n - 1 };
      for (let i = n - 2; i > Math.max(0, n - 7); i--) if (await canCompare(h, line[0], line[i], mainId)) return { b: i, from: line[n - 1].hash };
      return { b: n - 1 };
    })().then(v => { if (live) setOpened(v); });
    return () => { live = false; };
  }, [chosen, apps, opened, mainId, h, line, n]);
  const b = chosen ? b0 : opened?.b ?? b0, settled = chosen || !!opened;
  // No level asked for, and the parts of the main application cannot be compared there: the whole answers instead.
  const pairKey = `${line[a]?.id}|${line[b]?.id}`, [whole, setWhole] = useState<string>();
  const level = place.level ?? (whole === pairKey ? '' : apps ? mainId ?? '' : undefined);
  // What is asked for. What is drawn, said and proved is the frame's own pair, below.
  const from = line[a] as Step | undefined, to = line[b] as Step | undefined;
  const { now, frame, pending } = usePair(h, settled ? from : undefined, settled ? to : undefined, level, m.language);

  if (place.level === undefined && now.status === 'mixed' && whole !== pairKey) setWhole(pairKey);

  const [playing, setPlaying] = useState(false), [ahead, setAhead] = useState<{ n: number; total: number }>();
  // What changed at each level between the two commits drawn, so the one worth opening shows.
  const [levels, setLevels] = useState<{ key: string; by: Record<string, Counts | 'mixed'> }>();
  const countKey = frame ? `${frame.a.id}|${frame.b.id}` : '';
  useEffect(() => {
    if (!frame || !apps || playing || ahead) return;
    let live = true;
    void Promise.all(['', ...apps.slice(0, 4).map(x => x.id)].map(async l => {
      const r = await readFrame(h, frame.a, frame.b, l).catch(() => undefined);
      return r?.status === 'ready' ? [[l, countsOf(r.frame.pair)] as const] : r?.status === 'mixed' ? [[l, 'mixed'] as const] : [];
    })).then(list => { if (live) setLevels({ key: countKey, by: Object.fromEntries(list.flat()) }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the two commits
  }, [countKey, apps, playing, !ahead]);

  const pair = frame?.pair;
  const items = useMemo(() => (pair ? changesOf(pair) : []), [pair]), keyOf = useMemo(() => (pair ? keysOf(pair) : undefined), [pair]);
  const counts = useMemo(() => (pair ? countsOf(pair) : undefined), [pair]);
  const steps = useMemo(() => (pair && keyOf ? stepsOf(pair, items, expert, keyOf, place.sel) : []), [pair, items, expert, keyOf, place.sel]);
  const index = keyOf ? toldAt(steps, keyOf, place.sel) : -1, item = index >= 0 ? steps[index] : undefined;
  const [amount, setAmount] = useState<Amount>('short'), [panelOpen, setPanelOpen] = useState<'proof' | 'list' | undefined>(listed ? 'list' : undefined);
  const cam = useCamera(), panel = useRef<HTMLElement>(null);
  // While a replay is prepared or runs, the size it was arranged for holds: a line of text more over it must not move the parts.
  const busy = playing || !!ahead, [under, setUnder] = useState(false);
  useEffect(() => { const el = panel.current; if (!el || busy) return; const w = new ResizeObserver(() => setRoom({ w: Math.round(el.clientWidth / 40) * 40, h: Math.round((el.clientHeight - (overlay ? 118 : 158) - (under ? 312 : 0)) / 40) * 40 })); w.observe(el); return () => w.disconnect(); }, [overlay, busy, under]);
  const tell = (i: ChangeItem | undefined) => { cam.set(null); if (!i) setPanelOpen(undefined); go({ sel: i && keyOf ? keyOf(i.row.id) : undefined }, { quiet: true }); };
  const reset = () => { cam.set(null); setPanelOpen(undefined); };

  // Beside the panel each of the two moments may be too narrow for two parts next to each other: they stand one under the other, whole.
  const tight = !overlay && room.w >= 900 && (room.w - 372) / 2 < 384 && (panelOpen === 'list' || (panelOpen === 'proof' && !!item));
  const drawPair = useCallback((f: Frame, list: ChangeItem[], told?: ChangeItem) => {
    if (tight) {
      const { ids } = partsShown(f.pair, list, Math.max(2, Math.floor(((room.h - 46) / 0.74 - 46) / 90)), false), end = f.pair.diff.links.find(l => l.id === told?.row.id);
      return pairDrawing(f.pair, end ? new Set([end.source, end.target]) : ids, say, { told: told?.row.id, aspect: 1, maxWires: 12, column: true });
    }
    const width = overlay || room.w < 640 ? room.w : room.w / 2, cols = Math.max(2, Math.floor((width + 60) / 276)), rows = Math.max(2, Math.floor((room.h - 20) / 86));
    const { ids } = partsShown(f.pair, list, Math.min(cols * rows, expert ? 40 : 12), amount === 'all' ? 'around' : amount === 'parts');
    return pairDrawing(f.pair, ids, say, { told: told?.row.id, aspect: width / Math.max(160, room.h), maxWires: amount === 'all' ? Infinity : expert || amount === 'parts' ? 40 : 12, scene: `${h.id}|${f.a.id}|${f.level}|${overlay}|${amount}|${expert}|${room.w}|${room.h}` });
  }, [room, overlay, amount, expert, say, h.id, tight]);
  const drawing = useMemo(() => (frame ? drawPair(frame, items, item) : undefined), [frame, items, item, drawPair]);

  // Playing keeps the start and moves the end, one commit at a time, each shown once it is read.
  const ready = now.status !== 'loading', turn = useRef(0);
  const [stops, setStops] = useState<number[]>([]), end = stops.at(-1) ?? n - 1;
  useEffect(() => {
    if (!playing || !ready || b >= end || !from || level === undefined) return;
    const next = stops.find(i => i > b) ?? end;
    void readView(h, line[next], level);
    const t = setTimeout(() => { go({ a: from.hash, b: line[next].hash, level, sel: undefined }, { quiet: true }); if (next >= end) setPlaying(false); }, still ? 1700 : 1200);
    return () => clearTimeout(t);
  }, [playing, ready, b, end, stops, h, line, level, from, go, still]);
  const stop = useCallback(() => { turn.current++; setAhead(undefined); setPlaying(false); }, []);
  // It plays up to the newest commit that can be set beside the start. The commits on the way are read and arranged
  // first, unseen: a part that comes and goes in the middle has its room from the start, and nothing moves for it.
  const play = async () => {
    if (!from || level === undefined) return;
    const mine = ++turn.current, live = () => mine === turn.current;
    reset(); setAhead({ n: 0, total: Math.min(STOPS, n - 1 - a) });
    let last = n - 1;
    for (let i = n - 1; i > Math.max(a + 1, n - 7); i--) { const r = await readFrame(h, from, line[i], level).catch(() => undefined); if (!live()) return; if (r?.status === 'ready') { drawPair(r.frame, changesOf(r.frame.pair)); last = i; break; } }
    const way = playStops(line, a, last, STOPS), total = way.length, good = new Set<number>(), queue = [...way]; let done = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let i = queue.shift(); i !== undefined && live(); i = queue.shift()) { const r = await readFrame(h, from, line[i], level).catch(() => undefined); if (!live()) return; if (r?.status === 'ready') { good.add(i); drawPair(r.frame, changesOf(r.frame.pair)); } setAhead({ n: ++done, total }); }
    }));
    if (!live()) return;
    // A commit that cannot be set beside the start (grouped another way, not readable) is stepped over; the page says how many are shown.
    const route = way.filter(i => good.has(i));
    setAhead(undefined);
    if (!route.length) return;
    setStops(route); setPlaying(true);
    go({ a: from.hash, b: line[b >= route.at(-1)! ? route[0] : b].hash, level, sel: undefined }, { quiet: true });
  };
  // Leaving the page, or asking for another drawing (mode, layout, level, how much, language), ends a replay and its preparation:
  // what was arranged ahead was for the drawing before. No further request is sent; the four under way are kept for later.
  const sceneKey = `${expert}|${overlay}|${level}|${amount}|${m.language}|${from?.id}`;
  useEffect(() => stop, [sceneKey, stop]);
  // A commit that cannot be set beside the start stops the play, on the message that says why.
  const stopped = playing && (now.status === 'mixed' || now.status === 'version' || now.status === 'none');
  useEffect(() => { if (stopped) setPlaying(false); }, [stopped]);

  const askKey = `${from?.id}|${to?.id}|${level}`;
  const [near, setNear] = useState<{ key: string; hash?: string; /** Two moments next to each other that can be compared. */ pair?: [Step, Step] }>();
  useEffect(() => {
    if (now.status !== 'mixed' || !level || !from) return;
    let live = true;
    void (async () => { for (let i = b - 1; i > Math.max(a, b - 6); i--) if (await canCompare(h, from, line[i], level)) return { hash: line[i].hash };
      for (let i = b - 1; i > Math.max(0, b - 9); i--) if (await canCompare(h, line[i - 1], line[i], level)) return { pair: [line[i - 1], line[i]] as [Step, Step] };
      return {}; })().then(found => { if (live) setNear({ key: askKey, ...found }); });
    return () => { live = false; };
  }, [now.status, level, h, from, a, b, line, askKey]);

  if (n < 2 || !from || !to) return <><h1>{m('tTitle')}</h1><NoLine h={h} expert={expert} /></>;
  const cover = h.mining ? summarizeCoverage(h.mining) : undefined, ties = pair ? tiesGone(pair) : { ties: 0, used: 0 };
  const rows = h.mining?.history ? coverageRows(h.mining.history.monthly, h.mining.mined.monthly) : [];
  // Everything said below is about the two commits drawn; before the first drawing, and when there is none, about those asked for.
  const fa = frame?.a ?? from, fb = frame?.b ?? to, ia = line.indexOf(fa), ib = line.indexOf(fb);
  const skipped = rows.length ? unminedBetween(rows, fa.date, fb.date) : 0, onLine = unbroken(line, ia, ib);
  // Added up over the commits between the two, when each of them has a count; a missing one is not taken for zero.
  const between = line.slice(ia + 1, ib + 1).map(changeOf), deps = between.length && between.every(Boolean) ? between.reduce((s, c) => ({ added: s!.added + c!.added, removed: s!.removed + c!.removed }), { added: 0, removed: 0 }) : undefined;
  const isNode = item?.row.type === 'node', current = item && keyOf ? keyOf(item.row.id) : undefined;
  const wireEnds = !isNode && current ? drawing?.wires.find(w => w.id === current) : undefined;
  const focusIds = item ? new Set(isNode ? [current!] : wireEnds ? [wireEnds.source, wireEnds.target] : []) : playing ? undefined : new Set(drawing?.cards.filter(c => c.change === 'added' || c.change === 'removed').map(c => c.id));
  const onCard = (id: string | undefined) => tell(id ? steps.find(s => keyOf?.(s.row.id) === id) ?? items.find(s => keyOf?.(s.row.id) === id) : undefined);
  const levelName = level ? apps?.find(x => x.id === level)?.name ?? '' : m('whole_'), verdict = counts && verdictOf(counts);
  // The whole stayed as it was, one application did not: where the change is, is one step away.
  const within = !level && verdict && verdict !== 'structure' && levels?.key === countKey ? apps?.find(x => { const c = levels.by[x.id]; return c && c !== 'mixed' && verdictOf(c) === 'structure'; }) : undefined;
  const aside = panelOpen && !pending && frame ? (panelOpen === 'proof' ? (item ? 'proof' : undefined) : 'list') : undefined, inset = aside ? 372 : 0;
  // Side by side, the panel stands next to the two moments, or under them where there is no room: neither is covered.
  const dock = aside && !overlay ? (room.w >= 900 ? 'beside' as const : 'below' as const) : undefined;
  if ((dock === 'below') !== under) setUnder(dock === 'below');
  const date = (s: Step, tone?: string) => <span className="flex items-center gap-2 whitespace-nowrap">{expert && <span className="hy-mono rounded-md border border-[var(--at-overlay-edge)] px-1.5 text-xs leading-6" title={s.title}>{s.hash}</span>}<span style={{ color: tone }}>{formatDate(s.date)}</span></span>;
  const beside = aside === 'proof' && item && frame ? <ChangeEvidence key={`${current}|${countKey}`} h={h} frame={frame} item={item} dock={dock} onClose={() => setPanelOpen(undefined)} expert={expert} />
    : aside === 'list' && frame ? <ChangeList key={countKey} h={h} frame={frame} items={items} dock={dock} first={listed === 'removed' ? 'removed' : undefined} expert={expert} onClose={() => setPanelOpen(undefined)} onPick={i => { tell(i); setPanelOpen('proof'); }} /> : null;
  const pane = (side: 'before' | 'after') => { const s = side === 'before' ? fa : fb; return <div className="flex min-w-0 flex-1 flex-col" data-pane={side}>
    <p className="flex shrink-0 items-center gap-2.5 px-5 pb-1 pt-2 text-[15px] font-semibold">{m(side)}<span className="text-[13px] font-normal text-[var(--at-muted)]" data-commit={s.hash}>{date(s)}</span></p>
    <Stage drawing={sideOf(drawing!, side)} label={`${m(side)}, ${formatDate(s.date)}`} camera={cam} tools={side === 'before'} expert={expert} selected={isNode ? current : undefined} wire={isNode ? undefined : current} onSelect={onCard} focus={focusIds} edited={expert || verdict === 'inside' ? 'edge' : 'mark'} reserve={46} least={0.74} /></div>; };
  const files = item?.row.fields.find(f => f.key === 'members'), it = item && (item.row.after ?? item.row.before);
  const signed = (x: { added: number; removed: number }) => [x.added && `+${x.added}`, x.removed && `−${x.removed}`].filter(Boolean).join(' ');
  // The first of these that moved, counted by itself: the sentence over the drawing gives each its own number too.
  const moved = (c: Counts) => (signed(c.parts) ? `${signed(c.parts)} ${m('partsWord')}` : signed(c.around) ? `${signed(c.around)} ${m('servicesWord')}` : `${signed(c.links)} ${m('linksWord')}`);
  const small = !item ? '' : item.names ? m('fromNames', { names: item.names.join(', ') }) : item.reading === 'regrouped' ? m('regroupedHelp') : files && item.change === 'modified' ? m('filesPlus', { a: files.after.length, b: files.before.length }) : isComponent(it) ? m('files', { count: it.members.length }) : '';

  return <>
    <div className="flex shrink-0 items-start gap-x-4 gap-y-2 max-md:flex-col-reverse"><div className="min-w-0 flex-1">
      <div aria-live="polite" data-headline={verdict} className="flex flex-wrap items-center gap-x-4 gap-y-1.5"><H className="!text-[clamp(21px,2.05vw,32px)] font-semibold !leading-[1.3]" data-answer>{verdict && levelName ? m(verdict === 'structure' ? 'hChanged' : verdict === 'inside' ? 'hInside' : 'hNone', { name: levelName }) : m('tTitle')}</H>
        {counts && levelName && <Figures counts={counts} used={ties.used} inside={expert || verdict === 'inside'} />}</div>
      <div className="mt-1 flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--at-muted)]">
        {pick?.(ia >= 0 && !pending ? ia : a, ib >= 0 && !pending ? ib : b, { level: frame && !pending ? frame.level : level, held: !ready || busy })}
        <span data-frame={frame ? `${frame.a.hash}..${frame.b.hash}` : ''}>{pick ? expert && m('spanN', { count: ib - ia }) : <>{m('span', { from: formatDate(fa.date), to: formatDate(fb.date) })}{expert && ` · ${m('spanN', { count: ib - ia })}`}</>}</span>
        {expert && skipped > 0 && <Badge tone="warn" title={m(onLine ? 'skippedMerged' : 'skippedHelp')} data-skipped>{m('skippedShort', { n: skipped })}</Badge>}
        {lost && <Badge tone="warn">{m('notOnLine', { hash: lost.slice(0, 10) })}</Badge>}
        <DataNote warn={!expert && (skipped > 0 || (!chosen && !!opened?.from) || cover?.kind === 'partial')} lines={[
          m('dnSpan', { count: ib - ia }),
          !chosen && opened?.from && (expert ? m('opened', { hash: line[opened.b].hash, last: opened.from }) : m('openedS')),
          skipped > 0 && `${m(expert ? 'skipped' : 'dnSkipped', { n: skipped })}. ${m(onLine ? (expert ? 'skippedMerged' : 'dnMerged') : 'skippedHelp')}`,
          cover?.kind === 'partial' && m(expert ? 'covPartial' : 'covPartialS', { mined: formatNumber(cover.mined), total: formatNumber(cover.total) }) + '.',
          !!counts?.around.removed && m('tieHelp'),
          !!(expert && deps && deps.added + deps.removed > 0) && m('depsBetween', { added: deps.added, removed: deps.removed }),
        ]}>{h.canMaintain && cover?.kind === 'partial' && <Action size="s" className="mt-1 w-full" to={projectHref(h.id)}>{m(expert ? 'covManage' : 'covManageS')}</Action>}</DataNote>
      </div></div>
      <Segmented label={m('mode')} value={overlay ? 'overlay' : 'side'} options={[{ value: 'overlay', label: m('overlay') }, { value: 'side', label: m('side') }]} onChange={view => { cam.keep(); go({ view }, { quiet: true }); }} /></div>

    {pick && (ahead || playing) && <p role="status" className="sr-only">{ahead ? m('preparing', ahead) : m('playingAt', { n: Math.max(1, stops.indexOf(b) + 1), total: stops.length })}</p>}
    <Timeline compact={!!pick} line={line} months={rows} value={{ kind: 'range', a, b }} expert={expert} onChange={v => { if (v.kind === 'range' && (v.a !== a || v.b !== b)) { stop(); setPanelOpen(undefined); go({ a: line[v.a].hash, b: line[v.b].hash, level }); } }}
      playing={playing || !!ahead} note={ahead ? m('preparing', ahead) : playing ? m('playingAt', { n: Math.max(1, stops.indexOf(b) + 1), total: stops.length }) : undefined} onPlay={on => { if (!on) stop(); else if (a < n - 2) void play(); }} busy={!ready} />
    <section ref={panel} aria-label={m('level')} className={`hy-panel relative flex flex-1 flex-col overflow-hidden ${under ? 'min-h-[720px] max-md:min-h-[900px]' : 'min-h-[360px]'}`} data-pending={pending || undefined}>
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-[var(--at-line)] pl-3 pr-2">
        <div role="group" aria-label={m('level')} className="flex min-w-0 items-center gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none]">{[{ id: '', name: m('whole_') }, ...(apps ?? [])].slice(0, 5).map(x => {
          const c = levels?.key === countKey ? levels.by[x.id] : undefined, v = c && c !== 'mixed' ? verdictOf(c) : undefined, on = level === x.id;
          const text = !c ? '' : c === 'mixed' ? m('mixedShort') : v === 'none' ? m('same_') : v === 'inside' ? m('inside_') : moved(c);
          return <button key={x.id} type="button" aria-pressed={on} title={text || undefined} data-level={x.id || 'whole'} data-verdict={c === 'mixed' ? 'mixed' : v} onClick={() => { stop(); reset(); setAmount('short'); go({ level: x.id, a: from.hash, b: to.hash, sel: undefined }); }}
            className={`flex h-8 min-w-0 max-md:shrink-0 items-center gap-2 rounded-lg px-3 text-sm ${on ? 'bg-[var(--hy-accent-soft)] font-semibold text-[var(--at-link)]' : 'text-[var(--at-muted)] hover:text-[var(--at-text)]'}`}><span className="truncate">{x.name}</span>
            {text && (expert ? <span className={`whitespace-nowrap text-xs ${v === 'structure' ? 'font-semibold text-[var(--at-text)]' : 'font-normal text-[var(--at-muted)]'}`}>{text}</span> : v !== 'none' && c !== 'mixed' && <span className="sr-only">, {text}</span>)}
            {!expert && (v === 'structure' || v === 'inside') && <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${v === 'structure' ? 'bg-[var(--at-accent)]' : 'border-[1.5px] border-[var(--at-muted)]'}`} />}</button>; })}</div>
        <div className="flex-1" />
        {pending && <Reading>{expert ? m('shownIs', { hash: fb.hash, next: to.hash }) : m('shownIsS', { date: formatDate(to.date) })}</Reading>}
        {drawing && !pending && <p className="flex items-center gap-3.5 pr-2 text-xs text-[var(--at-muted)] max-lg:hidden" data-legend><span className="flex items-center gap-1.5"><CirclePlus size={14} aria-hidden className="text-[var(--at-success)]" />{m('legendAdded')}</span><span className="flex items-center gap-1.5"><CircleMinus size={14} aria-hidden className="text-[var(--at-danger)]" />{m('legendRemoved')}</span><span className="flex items-center gap-1.5"><PencilLine size={13} aria-hidden className="text-[var(--at-warn)]" />{m('legendEdited')}</span></p>}
        <StageButtons onFit={() => tell(undefined)} target={panel} />
      </div>
      {now.status === 'mixed' ? <StateNote art="module" title={m('notComparable')} body={m('notComparableBody')}>{near?.key === askKey && near.hash && <Action kind="main" onClick={() => go({ a: from.hash, b: near.hash, level })}>{expert ? m('useComparable', { hash: near.hash }) : m('useNear')}</Action>}{near?.key === askKey && near.pair && <Action kind="main" onClick={() => go({ a: near.pair![0].hash, b: near.pair![1].hash, level })} data-near-pair>{m('usePair', { a: `${formatDate(near.pair[0].date)} (${near.pair[0].hash.slice(0, 7)})`, b: `${formatDate(near.pair[1].date)} (${near.pair[1].hash.slice(0, 7)})` })}</Action>}<Action onClick={() => go({ a: from.hash, b: to.hash, level: '' })}>{m('wholeInstead')}</Action></StateNote>
        : now.status === 'version' ? <StateNote art="module" title={m('failed')} body={m('versionMismatch')} /> : now.status === 'none' ? <NoView h={h} state={now.state} expert={expert} compare={{ base: from.id, target: to.id, level }} />
          : !frame || !drawing ? <div className="hy-dots flex flex-1 items-center justify-center" role="status"><p className="rounded-lg bg-[var(--at-panel-2)] px-4 py-2 text-sm text-[var(--at-muted)]">{m('loading')}</p></div>
            : <div className={`flex min-h-0 flex-1 ${dock === 'below' ? 'flex-col' : ''}`}><div className={`relative flex min-h-0 min-w-0 flex-1 ${overlay ? '' : 'max-md:flex-col'}`}>{overlay ? <div className="flex min-w-0 flex-1" data-commit={`${fa.hash}..${fb.hash}`}><Stage drawing={drawing} label={`${m('overlay')}, ${m('span', { from: formatDate(fa.date), to: formatDate(fb.date) })}`} camera={cam} expert={expert} selected={isNode ? current : undefined} wire={isNode ? undefined : current} onSelect={onCard} focus={focusIds} edited={expert || verdict === 'inside' ? 'edge' : 'mark'} inset={inset} reserve={46} least={0.74} calm={!expert} /></div> : <>{pane('before')}<div aria-hidden className="shrink-0 bg-[var(--at-overlay-edge)] max-md:h-px md:w-px" />{pane('after')}</>}
              <div className="absolute bottom-3 left-[148px] z-10 max-md:left-[138px]"><AmountMenu drawing={drawing} amount={amount} expert={expert} onAmount={x => { setAmount(x); cam.set(null); }} /></div>
              {!dock && beside}</div>{/* Its own length is scrolled inside: it never makes the drawings taller. */}{dock && <div className={`relative shrink-0 ${dock === 'beside' ? 'w-[368px]' : 'h-[312px]'}`}>{beside}</div>}</div>}
      {frame && <div className="flex min-h-[60px] shrink-0 items-center gap-3 border-t max-md:flex-wrap border-[var(--at-line)] py-2 pl-5 pr-3" data-change={current ?? ''} data-reading={item?.reading} data-keep-clear>
        {!item ? <>
          <p className="min-w-0 flex-1 text-[15px]"><span className="line-clamp-2">{pick && ahead ? m('preparing', ahead) : playing || pending ? <><b className="font-semibold">{m('nowPlaying', { date: formatDate(fb.date) })}</b> {playing && stops.length < end - a && <span className="text-[var(--at-muted)]" data-stops>{m('playSome', { n: stops.length, total: end - a })} </span>}<span className="text-[var(--at-muted)]">{fb.title.split('\n')[0]}</span></> : verdict === 'none' ? m('noneHelp') : verdict === 'inside' ? m('insideHelp') : m(steps.length < items.length ? (expert ? 'toldOf' : 'toldMain') : 'toldN', { count: steps.length, total: items.length })}</span></p>
          {within && !playing && <Action onClick={() => { reset(); setAmount('short'); go({ level: within.id, a: fa.hash, b: fb.hash, sel: undefined }); }} data-within={within.id}>{m('within', { name: within.name })}<ArrowRight size={16} aria-hidden /></Action>}
          <Action kind="quiet" onClick={() => setPanelOpen(panelOpen === 'list' ? undefined : 'list')} aria-expanded={aside === 'list'} disabled={pending} data-list-open title={pending ? m('wait') : undefined}><List size={17} aria-hidden />{m('allChanges')}</Action>
          {steps.length > 0 && <Action kind="main" onClick={() => { stop(); setPanelOpen(undefined); tell(steps[0]); }} data-tell>{m('tell')}<ArrowRight size={17} aria-hidden /></Action>}</>
          : <>
            {item.change === 'added' ? <CirclePlus size={24} aria-hidden className="shrink-0 text-[var(--at-success)]" /> : item.change === 'removed' ? <CircleMinus size={24} aria-hidden className="shrink-0 text-[var(--at-danger)]" /> : <PencilLine size={21} aria-hidden className="shrink-0 text-[var(--at-warn)]" />}
            <p className="min-w-0 flex-1 leading-5" aria-live="polite"><b className="block truncate text-base font-semibold" style={{ color: item.change === 'added' ? 'var(--at-success)' : item.change === 'removed' ? 'var(--at-danger)' : undefined }}>{m(`r_${item.reading}`, { name: item.row.name })}</b>{small && <span className="block truncate text-[13px] text-[var(--at-muted)]">{small}</span>}</p>
            <div className="flex shrink-0 items-center gap-1"><Action size="s" icon aria-label={m('prevChange')} disabled={index <= 0} onClick={() => tell(steps[index - 1])}><ChevronLeft size={16} aria-hidden /></Action><span className="min-w-[52px] text-center text-[13px] tabular-nums text-[var(--at-muted)]" data-told={index}>{m('pick', { n: index + 1, total: steps.length })}</span><Action size="s" icon aria-label={m('nextChange')} disabled={index >= steps.length - 1} onClick={() => tell(steps[index + 1])}><ChevronRight size={16} aria-hidden /></Action></div>
            <Action kind="main" aria-expanded={aside === 'proof'} disabled={pending} title={pending ? m('wait') : undefined} onClick={() => setPanelOpen(aside === 'proof' ? undefined : 'proof')} data-evidence-open>{m('seeEvidence')}</Action>
            <Action kind="quiet" icon size="s" aria-label={m('tellAll')} title={m('tellAll')} onClick={() => tell(undefined)}><X size={16} aria-hidden /></Action></>}
      </div>}
    </section>
  </>;
}
