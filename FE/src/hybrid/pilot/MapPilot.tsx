import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ChevronRight, CornerUpLeft, History, Orbit, RotateCcw, Route, TriangleAlert, Wrench } from 'lucide-react';
import type { C4Place } from '@/components/c4/C4Explorer';
import { useJourneyRepository } from '@/components/c4/journey-scope';
import { mainContainer } from '@/features/c4/autotour';
import { localizeComponentView, localizeContainerView } from '@/features/c4/localize';
import type { ArchitectureC4DataSource } from '@/features/c4/source';
import type { Responsibility } from '@/features/c4/responsibility';
import type { ComponentView, ContainerView } from '@/features/c4/types';
import { compareHref } from '@/features/compare-link';
import { useSimple } from '@/features/view-mode';
import { useMessages } from '@/i18n/define';
import { formatDate } from '@/i18n/format';
import Art from '../assets/Art';
import { asksOf, forget, useAnswer } from '../data/useAnswer';
import { HybridRegion } from '../ds/HybridTheme';
import { Action, Badge, StateNote } from '../ds/ui';
import { drawingOf, type Card } from '../lib/drawing';
import { wordedPair } from '../lib/changes';
import { groupingOf, marked, withMarks } from '../lib/moment';
import { fitOf, readingOf, type Fit } from '../lib/match';
import { findIn, homeOf, isAsked, numbersOf, pinned, routeOn, tripIn, wayBack, type Found, type RouteOn, type Stop, type Trip } from '../lib/trip';
import { ROLE_ART, roleOf, wordsApart, type PartRole } from '../lib/role';
import AmountMenu, { type Amount } from '../parts/Amount';
import Stage, { StageButtons, useCamera, type Trail } from '../parts/Stage';
import { useSay } from '../parts/useSay';
import MapInspector, { Line } from './MapInspector';
import { MAP } from './map-words';
import TimeStrip from './TimeStrip';
import { useTime, type Shown } from './useTime';

export type MapWords = ReturnType<typeof useMessages<typeof MAP.en>>;
interface Props {
  source: ArchitectureC4DataSource; projectId: string; projectName: string; place: C4Place; onPlace: (next: C4Place) => void; snapshotId?: string;
  /** The usual diagram instead: asked for, or because there is nothing this page can draw (the usual one says why). */
  onUsual: (asked: boolean) => void;
  /** A replay goes through moments the page around the map need not read. */
  onHold?: (on: boolean) => void;
}

/**
 * The architecture as a map to walk through (on trial): the applications, what is inside each, and the steps of the
 * journey the reader came from, at the parts they run in. The address says what is shown; the journey and its way back
 * travel in the history entry, so a reload keeps them and a shared link opens the same drawing without them.
 */
export default function MapPilot({ source, projectId, projectName, place, onPlace, snapshotId, onUsual, onHold }: Props) {
  const m = useMessages(MAP), say = useSay(), simple = useSimple(), lang = m.language;
  const navigate = useNavigate(), { state } = useLocation(), repoUrl = useJourneyRepository();
  const box = useRef<HTMLDivElement>(null), cam = useCamera();
  useState(forget);
  const [aspect, setAspect] = useState(2), [width, setWidth] = useState(1366);
  const [amount, setAmount] = useState<Amount>('short'), [apart, setApart] = useState(false), [around, setAround] = useState(false);
  const [wire, setWire] = useState<string>(), [peek, setPeek] = useState<string>(), [shut, setShut] = useState<string>();
  useEffect(() => { const el = box.current; if (!el) return; const w = new ResizeObserver(() => { setAspect(Math.round(el.clientWidth / Math.max(1, el.clientHeight) * 4) / 4); setWidth(el.clientWidth); }); w.observe(el); return () => w.disconnect(); }, []);

  // ---- what is drawn ----
  const [round, setRound] = useState(0), asks = useMemo(() => asksOf(source, projectId, snapshotId, round), [source, projectId, snapshotId, round]);
  /** Everything is asked again: an answer that did not fit may not be the only one. */
  const again = () => { forget(); setRound(round + 1); };
  const system = useAnswer(asks.system);
  const top = system.status === 'ready' ? system.data : undefined, [last, setLast] = useState<Shown & { scope: string }>();
  // The Components tab opened without an application: the busiest one.
  const level = place.level === 'containers' ? '' : place.container ?? (top ?? last?.root ? mainContainer((top ?? last?.root)!)?.id : undefined) ?? '', inside = place.level === 'components';
  const parts = useAnswer(asks.parts(inside && top?.elements.some(e => e.id === level) ? top : undefined, level)), clash = system.status === 'clash' ? system.clash : inside && parts.status === 'clash' ? parts.clash : undefined;
  // What is drawn is one answer, whole. While another moment is read the last one stays, under its own date, and is said to.
  const scope = `${projectId}|${place.level}|${level}`, fresh = inside ? parts.status === 'ready' ? parts.data : undefined : top, /** The application is not in the architecture of this moment. */ absent = inside && !!top && !!level && !top.elements.some(e => e.id === level);
  if (top && fresh && last?.raw !== fresh) setLast({ scope, snapshotId: top.analysis?.snapshotId ?? snapshotId, root: top, raw: fresh });
  const waiting = !fresh && !clash && !absent && (system.status === 'loading' || (inside && parts.status === 'loading' && !!level)), stays = waiting && last?.scope === scope ? last : undefined;
  const root = stays?.root ?? top, raw = stays?.raw ?? fresh, snap = stays ? stays.snapshotId : root?.analysis?.snapshotId ?? snapshotId, answer = inside ? parts : system, partial = answer.status === 'ready' && answer.partial;
  const view = useMemo(() => raw && ('elements' in raw ? localizeContainerView(raw, lang) : localizeComponentView(raw, lang)), [raw, lang]);
  const moved = !!(state as { time?: boolean } | null)?.time;
  const [replays, setReplays] = useState(false), work = useAnswer(asks.work(inside && raw && !stays && !replays ? root : undefined, level));
  const profiles = useMemo(() => new Map(work.status === 'ready' ? work.data.profiles.map(p => [p.id, p]) : []), [work]);
  // Going from one moment to the next, a part keeps the picture it had until what it does there is read. Only the picture: the panel waits.
  const [knew, setKnew] = useState<Map<string, Responsibility>>(new Map());
  if (work.status === 'ready' && work.data.profiles.some(p => knew.get(p.id) !== p)) setKnew(new Map([...knew, ...profiles]));
  const nothing = system.status === 'none' || absent || (!!top && inside && (!level || parts.status === 'none'));

  // ---- the journey the reader came from ----
  const trip = useMemo(() => tripIn(state), [state]), fit = trip && root ? fitOf(trip, root, stays ? stays.snapshotId : snapshotId) : undefined, on = trip && fit === 'same' ? trip : undefined;
  // Nothing to draw: the usual page says why. With a journey, this one says it, with the step and the way back.
  useEffect(() => { if (nothing && !trip && !moved) onUsual(false); }, [nothing, trip, moved, onUsual]);
  // Another snapshot chosen above writes its own entry, without a state: the journey is put there too, for a reload.
  useEffect(() => { if (trip && !window.history.state) window.history.replaceState({ usr: { ...(state as object), trip: { ...trip, idx: undefined } } }, ''); });
  // A branch the way does not take is drawn alone, without the numbers of the way.
  const side = on?.side, stop = side ?? (on && on.at >= 0 ? on.stops[on.at] : undefined);
  const route = useMemo(() => (on && view ? routeOn(view, on.side ? [on.side] : on.stops) : undefined), [on, view]);
  const picked = useMemo(() => { const p = on?.pick && stop?.points.find(p => isAsked(p, on.pick!)); return p && view ? findIn(view, p) : undefined; }, [on, stop, view]);
  const found = on && route && stop ? picked ?? route.at[side ? 0 : on.at] : undefined;

  // ---- what is chosen: named by the address, else where the step is ----
  const here = `${level}|${side ? 'side' : on?.at}|${place.component ?? place.focus ?? ''}`, asked = place.component ?? (place.focus?.startsWith('@') ? undefined : place.focus) ?? found?.id;
  const sel = shut === here ? undefined : asked;
  // What the next entry holds. From an entry the router did not number, the journey's own can no longer be counted back to.
  const along = (at?: number, side?: Stop) => ({ ...(state as object | null), ...(trip && { trip: { ...trip, ...(at !== undefined && { at, side, pick: undefined, lost: undefined }), idx: typeof (window.history.state as { idx?: number } | null)?.idx === 'number' ? trip.idx : undefined } }) });
  /** Another place on the map. The journey goes along; a new level is a new entry to go back from. */
  const go = (to: { level?: string; sel?: string; at?: number; side?: Stop }) => {
    const next = to.level ?? (inside ? level : ''), q = new URLSearchParams(next ? { c4: 'components', container: next } : { c4: 'containers' });
    if (to.sel) q.set('component', to.sel);
    if (to.level !== undefined && next !== (inside ? level : '')) { cam.set(null); setAmount('short'); }
    setWire(undefined); setPeek(undefined); setShut(undefined);
    // From another level the moments gone through are left behind as one entry; the next ones start their own.
    navigate({ search: `?${q}`, hash: window.location.hash }, { replace: next === (inside ? level : ''), state: { ...along(to.at, to.side), ...(next !== (inside ? level : '') && { line: undefined }) } });
  };
  const select = (id: string | undefined) => { if (id) go({ sel: id }); else { setWire(undefined); setShut(here); } };
  const enter = (c: Pick<Card, 'drill' | 'group'>) => { if (c.group) { cam.set(null); setApart(true); setShut(here); } else if (c.drill) go({ level: c.drill }); };
  /** To a step: inside the application its code is in, when the insides are what is being looked at. */
  const toStop = (at: number) => { cam.set(null); go({ at, sel: undefined, level: at < 0 ? '' : inside ? homeOf(on!.stops[at]) ?? level : '' }); };
  /** To a branch the way does not take: inside the application its code is in. */
  const toSide = (s: Stop) => { cam.set(null); go({ at: on!.at, side: s, sel: undefined, level: homeOf(s) ?? level }); };
  const back = () => { const way = wayBack(trip!, (window.history.state as { idx?: number } | null)?.idx); if (typeof way === 'number') navigate(way); else navigate(way.to, { state: way.state }); };

  // ---- through time ----
  const lay = useRef<(v: ContainerView | ComponentView) => void>(() => undefined);
  /** To another moment. One entry holds the whole way through time, so Back leaves it for where it began. */
  const onMove = useCallback((id: string, { quiet }: { quiet: boolean }) => {
    const q = new URLSearchParams(window.location.search), now = (window.history.state as { usr?: { time?: boolean; line?: boolean } } | null)?.usr;
    if (!moved && raw) lay.current(raw);
    if (!quiet) cam.hold();
    if (inside && level) q.set('container', level);
    setWire(undefined); setPeek(undefined);
    navigate({ search: `?${q}`, hash: pinned(window.location.hash, id, projectId) }, { replace: quiet || !!now?.line, state: { ...now, time: true, line: true } });
  }, [navigate, inside, level, moved, raw, cam, projectId]);
  const time = useTime({ projectId, source, round, level: inside ? level : '', snap: snapshotId ?? snap, asked: snapshotId, moved, shown: raw && root && !clash ? { snapshotId: snap, root, raw } : undefined, waiting, onMove, onLay: useCallback((v: ContainerView | ComponentView) => lay.current(v), []), onStart: cam.free, onHold });
  const busy = !!time.playing || !!time.ahead;
  if (replays !== busy) setReplays(busy);
  // Its size is held while it is prepared or runs: a line of text more over it must not move the parts.
  const [still, setStill] = useState(aspect);
  if (!busy && still !== aspect) setStill(aspect);
  // The drawing of a moment reached through time also holds what went since the one before, and says what came.
  const marks = useMemo(() => (time.pair && !on ? marked(wordedPair(time.pair, v => ('elements' in v ? localizeContainerView(v, lang) : localizeComponentView(v, lang)))) : undefined), [time.pair, on, lang]);
  const [names, setNames] = useState<Map<string, string>>(new Map());

  const { roles, words: apartWords } = useMemo(() => {
    const does = profiles.size ? profiles : knew, list = view && !('elements' in view) ? view.components.map(c => ({ id: c.id, name: c.name, profile: does.get(c.id), role: roleOf(does.get(c.id)) })) : [], same = (role: PartRole) => list.filter(p => p.role === role);
    return { roles: new Map(list.map(p => [p.id, { role: p.role, alone: same(p.role).length < 2 }])), words: new Map([...new Set(list.map(p => p.role))].flatMap(role => [...wordsApart(same(role))])) };
  }, [view, profiles, knew]);
  // Every moment of one level is drawn in one arrangement: a part stands where it stood. Parts gathered by another method are other parts.
  const sceneOf = (v: ContainerView | ComponentView | undefined) => `map|${projectId}|${level}|${v && groupingOf(v)}|${still}|${amount}|${simple}|${apart}|${around}|${lang}`, scene = sceneOf(view);
  const drawing = useMemo(() => {
    if (!view) return undefined;
    const c3 = !('elements' in view), eye = view.relationships.find(r => r.id === wire), way = route && [...new Set([...route.cards.keys(), ...route.calls.keys()])], near = c3 ? new Set(view.neighbors.filter(n => around || n.id === eye?.source || n.id === eye?.target || way?.includes(n.id) || n.id === asked).map(n => n.id)) : undefined;
    const size = c3 && amount === 'short' && Math.min(view.components.length, 12) + (near?.size ?? 0) <= 14 ? 'tall' as const : undefined;
    const plain = drawingOf(marks?.view ?? view, say, { aspect: still, maxParts: simple ? 12 : 24, maxWires: simple && amount === 'short' ? 14 : 40, all: amount !== 'short', allLinks: amount === 'all', gather: simple && !apart, wire, around: near, size, scene: on || !moved ? undefined : scene, wires: new Set([...(route?.hops.flatMap(h => h.wire ?? []) ?? []), ...[...(marks?.change ?? [])].flatMap(([id, c]) => (c === 'modified' ? [] : [id]))]), way,
      keep: [...(way ?? []), ...(asked ? [asked] : []), ...[...(marks?.change ?? [])].flatMap(([id, c]) => (c === 'modified' ? [] : [id]))] }), d = marks ? withMarks(plain, marks.change) : plain;
    // A part is pictured by what it mostly does; its size is said, not drawn. When others here do the same, the words that
    // set it apart are said instead, or nothing: the same line under five parts tells none of them from the others.
    return { ...d, cards: d.cards.map(c => { const n = c.node; if (!n || !('members' in n)) return c; const role = roles.get(c.id)?.role ?? 'unknown', words = apartWords.get(c.id) ?? [];
      const does = (roles.get(c.id)?.alone ? m(`role_${role}`) : words.length ? m('about', { list: words.join(', ') }) : '');
      return { ...c, art: ROLE_ART[role], sub: simple ? does : [does, say.files(n.members.length)].filter(Boolean).join(' · ') }; }) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the words change with the language only
  }, [view, marks, say, still, scene, moved, on, simple, amount, apart, wire, around, route, asked, roles, apartWords, lang]);
  // The replay's moments are given their places with the choices the drawing has now.
  const seat = (v: ContainerView | ComponentView) => void drawingOf(v, say, { aspect: still, maxParts: simple ? 12 : 24, maxWires: simple && amount === 'short' ? 14 : 40, all: amount !== 'short', allLinks: amount === 'all', gather: simple && !apart, around: around && !('elements' in v) ? new Set(v.neighbors.map(n => n.id)) : undefined, size: !('elements' in v) && amount === 'short' && Math.min(v.components.length, 12) <= 14 ? 'tall' : undefined, scene: sceneOf(v) });
  useEffect(() => { lay.current = seat; });
  if (drawing && drawing.cards.some(c => names.get(c.id) !== c.name)) setNames(new Map([...names, ...drawing.cards.map(c => [c.id, c.name] as const)]));
  const trail = useMemo<Trail | undefined>(() => {
    if (!on || !route) return undefined;
    const ids = [...new Set([...route.cards.keys(), ...route.calls.keys()])], one = { wires: new Set(route.hops.flatMap(h => h.wire ?? [])), now: route.hops.find(h => side || h.stop === on.at)?.wire };
    if (side) return { ...one, cards: new Map(ids.map(id => [id, { text: m('sideMark'), now: found?.id === id, label: m('sideCard') }])) };
    return { ...one, cards: new Map(ids.map(id => {
      // Where a call is made and what it goes to is not known: the part is marked as the caller, not as the step.
      const own = numbersOf(route.cards.get(id) ?? []), only = numbersOf((route.calls.get(id) ?? []).filter(i => !route.cards.get(id)?.includes(i)));
      return [id, { text: [own, only && m('callerMark', { list: only })].filter(Boolean).join(' · '), now: found?.id === id, label: [own && m('atCard', { list: own }), only && m('atCaller', { list: only })].filter(Boolean).join('. ') }];
    })) };
  }, [on, side, route, found, m]);

  // The step's own line of code, when no part shows it: with the step placed at none, or with nothing drawn at all.
  const lines = trip && !found?.id && (on || !drawing) ? (trip.side ?? trip.stops[trip.at])?.points.flatMap(p => p.lines).slice(0, 1) ?? [] : [];
  // What went is drawn faded and holds nothing to open: its code is in the moment before.
  const card = drawing?.cards.find(c => c.id === sel && c.change !== 'removed'), link = drawing?.wires.flatMap(w => w.group ?? [w]).find(w => w.id === wire && w.change !== 'removed'), gone = moved && !busy && !stays && sel && drawing && !card && !drawing.cards.some(c => c.group?.some(g => g.id === sel)) ? sel : undefined;
  const container = inside ? (view && !('elements' in view) ? view.container.name : root?.elements.find(e => e.id === level)?.name ?? names.get(level)) : undefined;
  const count = view && ('elements' in view ? m('appsIn', { count: view.elements.length }) : m('partsIn', { count: view.components.length }));
  const h = useMemo(() => ({ id: projectId, sample: false, source, repo: repoUrl ? { path: repoUrl, url: repoUrl } : undefined }), [projectId, source, repoUrl]);
  const commit = (root && readingOf(root).commit) ?? '';
  // Going in and coming out look different, so the reader knows which way they went.
  const [was, setWas] = useState({ inside, into: false });
  if (was.inside !== inside) setWas({ inside, into: inside });

  // The pair the strip speaks of, at the level that is drawn: from the whole system the comparison opens on the whole system.
  const besideAt = { view: 'c4' as const, base: (time.settled && time.prev ? time.prev : time.line[time.aim - 1])?.id, target: time.line[time.aim]?.id, level: inside ? level || undefined : '' }, compare = time.aim > 0 ? compareHref(projectId, besideAt) : undefined;
  return <HybridRegion className="flex h-full min-h-0 flex-col overflow-hidden" data-map-pilot={inside ? 'c3' : 'c2'} data-container={level || undefined} aria-busy={!drawing && !nothing && !clash} data-snapshot={drawing ? snap : undefined} data-pending={!!stays || undefined}>
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-[var(--at-line)] pl-5 pr-3 max-md:gap-1 max-md:pl-3">
      <nav aria-label={m('where')} className="flex min-w-0 items-center gap-1.5 text-[15px]">
        {inside ? <><button type="button" onClick={() => go({ level: '', sel: on ? undefined : level })} aria-label={m('system')} title={m('system')} className="shrink-0 rounded text-[var(--at-muted)] hover:text-[var(--at-text)]" data-up><span className="max-md:hidden">{m('system')}</span><span className="flex h-9 w-9 items-center justify-center md:hidden"><ArrowLeft size={17} aria-hidden /></span></button><ChevronRight size={15} aria-hidden className="shrink-0 text-[var(--at-muted)] max-md:hidden" /></> : null}
        <h1 className="truncate !text-nowrap !text-[16px] font-semibold !leading-6">{inside ? container ?? '…' : m('system')}</h1></nav>
      <span className="truncate text-[13px] text-[var(--at-muted)] max-md:hidden">{inside ? count : `${projectName}${count ? ` · ${count}` : ''}`}</span>
      {partial && <Badge tone="warn">{m('partial')}</Badge>}
      <div className="flex-1" />
      {inside && <Action size="s" kind="quiet" aria-pressed={around} onClick={() => { cam.set(null); setAround(!around); }} title={m('aroundHelp')} aria-label={m('around')} data-around><Orbit size={15} aria-hidden style={{ color: around ? 'var(--at-link)' : undefined }} /><span className="max-md:hidden">{m('around')}</span></Action>}
      <Action size="s" kind="quiet" onClick={() => onUsual(true)} title={m('toolsHelp')} aria-label={m('tools')} data-tools><Wrench size={15} aria-hidden /><span className="max-md:hidden">{m('tools')}</span></Action>
      <StageButtons onFit={() => cam.set(null)} target={box} />
    </header>
    <TimeStrip m={m} t={time} projectId={projectId} inside={inside} simple={simple} wide={width >= 700} trip={trip} pending={waiting ? stays ? time.line.find(s => s.id === stays.snapshotId) ?? null : null : undefined} compare={compare} left={marks?.left.length && !busy && time.settled ? { count: marks.left.length, to: compareHref(projectId, { ...besideAt, show: 'gone' }) } : undefined} onEnter={id => go({ level: id })} />
    <div ref={box} className="relative flex min-h-0 flex-1 flex-col bg-[var(--at-floor-color)]">
      {clash ? <StateNote art={inside && root ? 'component' : 'server'} title={root ? m('clashTitle', { name: container ?? level }) : m('clashMap')} body={`${m(`clash_${clash}`)} ${m(trip ? 'clashWay' : 'clashPlain')}`}><Action kind="main" onClick={again} data-retry><RotateCcw size={15} aria-hidden />{m('again')}</Action>{root && inside && <Action onClick={() => go({ level: '', sel: on ? undefined : level })}>{m('system')}</Action>}</StateNote>
        : absent && (trip || moved) ? <StateNote art="component" title={m('goneApp', { name: names.get(level) ?? m('goneAppOne') })} body={m('goneAppBody')}><Action kind="main" onClick={() => go({ level: '' })} data-gone-app>{m('system')}</Action>{moved && <Action onClick={() => navigate(-1)}><History size={15} aria-hidden />{m('goneBack')}</Action>}</StateNote>
        : nothing && (trip || moved) ? <StateNote art={inside ? 'component' : 'server'} title={root && inside ? m('noParts', { name: container ?? level }) : m('noMap')} body={m(root && inside ? 'noPartsBody' : moved ? 'timeNone' : 'noMapBody')}>{root && inside && <Action onClick={() => go({ level: '', sel: on ? undefined : level })}>{m('system')}</Action>}<Action onClick={() => onUsual(true)}><Wrench size={15} aria-hidden />{m('tools')}</Action></StateNote>
        : !drawing || !view ? <div className="hy-dots flex flex-1 items-center justify-center" role="status"><p className="flex flex-col items-center gap-3 text-sm text-[var(--at-muted)]"><Art name={inside ? 'component' : 'server'} size={120} eager className="hy-breathe" />{m('loading')}</p></div>
        : <div key={level || 'system'} className={`flex min-h-0 flex-1 flex-col ${was.into ? 'hy-in' : 'hy-out'}`}>
          <Stage drawing={drawing} label={inside ? container ?? '' : m('system')} camera={cam} expert={!simple} calm whole quiet={inside} edited="mark" peek={peek} trail={trail} selected={card?.id} wire={link?.id} least={0.74} inset={(card || link) && width >= 700 ? (width > 1400 ? 372 : 332) : 0}
            onSelect={select} onOpen={enter} onWire={id => { const w = drawing.wires.find(x => x.id === id); if (w?.group) { select(w.target); return; } if (w?.change !== 'removed') setWire(id); }}
            corner={<AmountMenu drawing={drawing} amount={amount} expert={!simple} onAmount={a => { setAmount(a); cam.set(null); }} />}>
            {(card || link) && <MapInspector m={m} h={h} drawing={drawing} view={view} card={link ? undefined : card} wire={link} profile={card && profiles.get(card.id)} reading={!!stays || replays || work.status === 'loading'} snapshotId={snap!} commit={commit} simple={simple}
              trip={on} words={card && apartWords.get(card.id)} partsOf={id => asks.parts(id ? root : undefined, id)} onSelect={select} onWire={setWire} onPeek={setPeek} onOpen={enter} onStop={toStop}
              onFiles={inside && !link && card?.node && 'members' in card.node ? () => onPlace({ level: 'files', container: level, component: card.id }) : undefined} onClose={() => select(undefined)} />}
            {gone && <div role="status" className="hy-panel absolute right-3 top-3 z-20 w-80 max-w-[calc(100%-24px)] p-4 text-sm" onPointerDown={e => e.stopPropagation()} data-gone={gone}><p className="font-semibold">{m('goneTitle', { name: names.get(gone) ?? m('goneOne') })}</p><p className="mt-1 text-[13px] text-[var(--at-muted)]">{m('goneBody')}</p>
              <div className="mt-3 flex gap-2">{time.prev && drawing.cards.some(c => c.id === gone) && <Action size="s" kind="main" onClick={() => time.move(time.at - 1)}>{m('goneSee', { date: formatDate(time.prev.date) })}</Action>}<Action size="s" onClick={() => select(undefined)}>{m('goneShut')}</Action></div></div>}
          </Stage></div>}
    </div>
    {trip && (root || system.status !== 'loading') ? <TripBar m={m} trip={trip} fit={clash ? 'clash' : fit} got={clash ? undefined : commit} route={route} found={found} simple={simple} name={id => drawing?.cards.find(c => c.id === id)?.name ?? ''} onStop={toStop} onSide={toSide} onBack={back} onAgain={again}
      line={lines.map(l => <Line key={l.file} m={m} at={l} commit={trip.commit ?? trip.hash} repo={repoUrl} />)} onSystem={inside && found?.why === 'not-grouped' ? () => go({ level: '' }) : undefined}
      onOpen={() => navigate({ search: window.location.search, hash: pinned(window.location.hash, trip.snapshotId, projectId) }, { state: along() })} />
      : <footer className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--at-line)] px-5 py-1.5 text-[13px] text-[var(--at-muted)]"><span className="min-w-0 flex-1 max-md:hidden">{m('hint')}</span>
        <Action size="s" onClick={() => onPlace({ level: 'flows' })} title={m('runsHelp')} data-runs><Route size={15} aria-hidden />{m('runs')}</Action></footer>}
  </HybridRegion>;
}

const short = (hash: string) => hash.slice(0, 7);
/** The journey over the map: which step is looked at, why it is not where one would expect it, the other steps, and the way back. */
function TripBar({ m, trip, fit, got, route, found, simple, name, line, onSystem, onStop, onSide, onBack, onAgain, onOpen }: { m: MapWords; trip: Trip; /** Whether the map was read from the journey's code. */ fit?: Fit; /** The commit the map says. */ got?: string; route?: RouteOn; /** Where the step (or the branch) looked at is. */ found?: Found; simple: boolean; name: (id: string) => string; /** The step's line of code, when no part beside the map shows it. */ line?: ReactNode; /** To the application, when that is all that is known. */ onSystem?: () => void; onStop: (at: number) => void; onSide: (branch: Stop) => void; onBack: () => void; onAgain: () => void; onOpen: () => void }) {
  const { stops, at, side } = trip, stop = side ?? stops[at], n = stops.length, placed = fit === 'same', why = placed ? found?.why : undefined, point = stop?.points.find(p => p.file), gaps = route?.gaps[side ? 0 : at] ?? [];
  const hop = side ? undefined : route?.hops.find(x => x.stop === at && !x.wire), last = route?.at.at(-1), end = last?.id && !last.why ? name(last.id) : '';
  let note: ReactNode;
  if (fit === 'other') note = m('other');
  else if (fit === 'clash') note = got && m('clash', { got: short(got), want: short(trip.hash) });
  else if (fit === 'unknown') note = m('unknown');
  else if (stop && why) note = why === 'outside' && stop.place === 'data' ? m('why_store') : m(`why_${why}`, { file: point?.file?.split('/').at(-1) ?? '' });
  else if (stop && gaps.length) note = m('partly', { names: gaps.map(g => g.name).join(', ') });
  else if (trip.lost) note = m('lost');
  else if (hop && name(hop.from) && name(hop.to)) note = m(hop.against ? 'against' : 'noTie', { a: name(hop.from), b: name(hop.to) });
  return <footer aria-label={m('onWay')} data-keep-clear data-trip={at} data-side={side ? '' : undefined} data-why={fit && !placed ? fit : why ?? (gaps.length && stop ? 'partly' : hop ? 'no-relation' : undefined)} onKeyDown={e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d && placed && !side && at + d >= -1 && at + d < n) { e.preventDefault(); onStop(at + d); } }}
    className="shrink-0 border-t border-[var(--at-line)] bg-[var(--at-panel)] px-5 py-2.5 max-md:px-3">
    <div className="flex items-center gap-4 max-md:flex-wrap max-md:gap-y-2">
      <Art name={stop?.art ?? 'learning-path'} size={52} eager />
      <div className="min-w-0 flex-1 max-md:basis-[calc(100%-68px)]" aria-live="polite">
        <p className="truncate text-[13px] leading-5 text-[var(--at-muted)]" title={placed ? m('sameS') : undefined} data-trip-question>{trip.question}{placed && !simple && <span className="hy-mono"> · {m('same', { hash: trip.hash })}</span>}</p>
        <h2 className="line-clamp-2 !text-[17px] font-semibold !leading-6 [overflow-wrap:anywhere]">{stop ? <><span className={`mr-2 whitespace-nowrap tabular-nums ${side ? 'text-[var(--at-warn)]' : 'text-[var(--at-link)]'}`}>{side ? m('sideMark') : m('stepAt', { i: at + 1 })}</span>{stop.title}</> : m('whole')}</h2>
        {note ? <p className="mt-0.5 flex items-start gap-1.5 text-[13px] leading-5 text-[var(--at-warn)]" data-note><TriangleAlert size={14} aria-hidden className="mt-[3px] shrink-0" /><span>{note}{onSystem && <> <button type="button" onClick={onSystem} className="font-medium text-[var(--at-link)] hover:underline" data-to-app>{m('why_not-grouped-app')}</button></>}</span></p>
          : side && placed ? <p className="mt-0.5 text-[13px] leading-5 text-[var(--at-muted)]" data-side-note>{m('side')}{side.says && ` ${side.says.charAt(0).toLocaleUpperCase()}${side.says.slice(1)}.`}</p>
          : !stop && placed && (trip.way && trip.others?.length ? <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5 text-[var(--at-muted)]" data-way-of><span>{end ? `${m('wayOf', { way: trip.way, end })} ` : ''}{m('wayOthers')}</span>{trip.others.map(o => <button key={o.title} type="button" onClick={() => onSide(o)} title={o.says} className="rounded-md border border-[var(--at-line-strong)] px-2 text-[var(--at-text)] hover:border-[var(--at-accent)] hover:text-[var(--at-link)]" data-other-branch>{o.title}</button>)}</p>
          : <p className="mt-0.5 text-[13px] leading-5 text-[var(--at-muted)]">{m('wholeHelp')}</p>)}
        {line}
      </div>
      <div className="flex shrink-0 items-center gap-2 max-md:w-full max-md:justify-end">
        {fit === 'other' ? <Action onClick={onOpen}>{m('otherOpen')}</Action> : fit && !placed ? got !== undefined && <Action onClick={onAgain} data-retry><RotateCcw size={15} aria-hidden />{m('again')}</Action> : !placed ? null : side ? <Action onClick={() => onStop(at)} data-side-back>{m('sideBack')}</Action> : <>
          <Action icon aria-label={m('prev')} title={m('prev')} disabled={at < 0} onClick={() => onStop(at - 1)} data-trip-prev><ArrowLeft size={17} aria-hidden /></Action>
          <Action icon aria-label={m('next')} title={m('next')} disabled={at >= n - 1} onClick={() => onStop(at + 1)} data-trip-next><ArrowRight size={17} aria-hidden /></Action></>}
        <Action kind="main" onClick={onBack} title={m('backHelp')} data-trip-back><CornerUpLeft size={16} aria-hidden />{m('back')}</Action></div>
    </div>
    {placed && <nav aria-label={m('steps')} className="mt-2 flex gap-1">
      {stops.map((s, i) => <button key={i} type="button" onClick={() => onStop(i)} title={`${i + 1}. ${s.title}`} aria-label={`${m('stepAt', { i: i + 1 })}: ${s.title}`} aria-current={!side && i === at ? 'step' : undefined} data-mark={i} className="group flex h-4 min-w-3 flex-1 items-center">
        <span className={`block w-full rounded-full transition-all group-hover:h-2 ${!side && i === at ? 'h-2' : 'h-1'}`} style={{ background: !side && (at < 0 || i <= at) ? { web: 'var(--hy-front)', server: 'var(--at-accent)', data: 'var(--at-success)', outside: 'var(--at-warn)' }[s.place] : 'var(--at-line-strong)' }} /></button>)}</nav>}
  </footer>;
}
