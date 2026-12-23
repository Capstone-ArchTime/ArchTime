import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Boxes, Check, ChevronDown, Cloud, CornerUpLeft, Database, FileSearch, Globe, ListOrdered, Pause, Play, Presentation, RotateCcw, Search, Server, TriangleAlert, Undo2, Workflow, X, Zap } from 'lucide-react';
import type { EvidenceAt, StageLook, StageTile } from '@/components/c4/JourneyStage';
import type { FlowEdge } from '@/features/c4/flow';
import { useSimple } from '@/features/view-mode';
import { useJourneyNotes } from '@/components/c4/journey-scope';
import { QUESTION_MSG } from '@/components/c4/journey-words';
import { noteFor } from '@/features/c4/journey-notes';
import type { KeptWalk } from '@/features/c4/journey-walk';
import { useMessages } from '@/i18n/define';
import Art from '../assets/Art';
import { artUrl } from '../assets/files';
import { artOf, type ArtName } from '../assets/registry';
import { HybridRegion } from '../ds/HybridTheme';
import { Action } from '../ds/ui';
import { type Feature } from '@/features/c4/story';
import { ask, askedOfFeature, askedOfStage } from '../lib/ask';
import { carried, carriedBy } from '../lib/carried';
import { conclude, guessed, known, proofOf, reachName, told, wentTo } from '../lib/conclude';
import { explore, walkedBranch, type Branch, type Doing, type Explored, type Reach } from '../lib/explore';
import { answerParts, placeOf, sceneArt, stretches, within, type Place } from '../lib/journey';
import { homeOf, pinned, pointsOf, stopOf, type Stop, type Trip } from '../lib/trip';
import { HY } from '../words';
import { JOURNEY } from './words';

const PLACE = { web: Globe, server: Server, data: Database, outside: Cloud } as const;
const TINT: Record<Place, string> = { web: 'var(--hy-front)', server: 'var(--at-accent)', data: 'var(--at-success)', outside: 'var(--at-warn)' };
/** What is drawn, without the element that takes the keys. */
type View = Omit<StageLook, 'stageRef'>;
type Box = RefObject<HTMLDivElement | null>;
const STEP_ART: Record<string, ArtName> = { links: 'hub', order: 'learning-path' };
const DOING_ART: Record<Doing, ArtName> = { read: 'database', write: 'database', use: 'database', call: 'external-api', make: 'documentation', check: 'authentication', get: 'request', save: 'file-storage', remove: 'module', send: 'email', shape: 'gears', count: 'gears', name: 'module' };
/** The scenes beside the one shown are drawn at this share of its size; the ones past them wait out of sight. */
const BESIDE = 0.58;
/** The picture shown, from the room it has: the names and places written with it take theirs first. */
const artSize = (w: number, h: number) => Math.max(110, Math.min(h - 78, w * 0.32, 460));
const Light = ({ place, art }: { place: Place; art: number }) => <div aria-hidden className="hy-light absolute left-1/2 top-1/2" style={{ background: `radial-gradient(closest-side, color-mix(in srgb, ${TINT[place]} 24%, transparent), transparent)`, width: art * 2.1, height: art * 1.25 }} />;

/** The size of a box, followed while it is on the page. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight }), watch = new ResizeObserver(measure);
    measure(); watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, size] as const;
}

/**
 * Feature Journey in the Hybrid look (on trial, see hybrid/load.ts): the question stays above every step, the step shown
 * is a large picture with the ones just before and after it, and the last scene answers. JourneyStage keeps the journey
 * itself (its scenes, words, playing, evidence, other calls); this only draws what it is handed.
 */
export default function JourneyPilot({ onOld, stageRef, asks, ...v }: StageLook & { onOld: () => void; /** Set here: opens the part a piece of evidence names, with the journey. */ asks?: RefObject<((container: string, component: string, from: EvidenceAt) => void) | undefined> }) {
  const j = useMessages(JOURNEY), h = useMessages(HY), w = useMessages(QUESTION_MSG);
  const navigate = useNavigate(), { projectId } = useParams(), { hash, search } = useLocation();
  const { tiles, cur, simple, screen, flow } = v, end = tiles.length, done = cur >= end, tile = tiles[cur] as StageTile | undefined;
  // The pictures of the journey are there before their scene is: playing never shows a gap.
  const opens = screen?.kind === 'effect', arts = tiles.map(t => sceneArt(t.scene, opens));
  useEffect(() => { for (const name of new Set<ArtName>([...arts, 'answer'])) { const url = artUrl(name); if (url) new Image().src = url; } /* eslint-disable-next-line react-hooks/exhaustive-deps -- once per way */ }, [arts.join()]);

  const note = noteFor(flow.entry.method, flow.entry.path, useJourneyNotes(flow.fullHash));
  const question = ask(h, w, askedOfStage(screen, flow.entry), note?.conclusion?.plain, !simple);
  const proofButton = useRef<HTMLSpanElement>(null), opener = useRef<HTMLElement>(null);
  const onProof: StageLook['onProof'] = at => { opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null; v.onProof(at); };
  // The last scene is another page: whoever was on a control that left with the step is taken to the answer (and back).
  useEffect(() => { if (document.activeElement === document.body) stageRef.current?.focus({ preventScroll: true }); }, [done, stageRef]);
  const toStart = () => navigate({ search: '?tab=start', hash });

  // The step a chosen call arrives at is said in the words it was chosen by.
  const chosen = simple && v.followed && tile?.scene.steps[0].via?.id === v.followed.id ? followedOf(v) : undefined;
  // To the same step on the architecture. The place left stays in this entry of the history, so Back is enough to return
  // to it; the map gets the steps with their places, and the snapshot they were read at.
  const toMap = (part?: EvidenceAt & { container: string; component: string }) => {
    const { walk, elements } = v;
    if (!walk || !elements) return;
    const stops = tiles.map((t, i): Stop => ({ title: i === cur && chosen ? told(j, chosen, v.named) : t.headline, art: arts[i], place: placeOf(t.scene), points: pointsOf(t.scene.steps, flow, elements, tiles[i + 1]?.scene.steps[0]) }));
    // A branch the way does not take, by the calls that prove it.
    const branchOf = (title: string, edges: readonly FlowEdge[], art: ArtName = 'module', says?: string): Stop => ({ title, says, art, place: 'server', points: pointsOf(edges.flatMap(via => { const node = flow.nodes.find(n => n.id === via.target); return node ? [{ node, via, branches: [] }] : []; }), flow, elements) });
    // The evidence opens the very step it was given for; one of a branch stays with its branch.
    const at = part && stopOf(stops, part), side = part && at === undefined && part.branch ? branchOf(part.branch.title, part.branch.edges) : undefined;
    const home = part?.container ?? (done ? undefined : homeOf(stops[cur]));
    const { branches } = explore(flow, tiles.flatMap(t => t.scene.steps)), walked = branches.find(b => b.walked), others = walked ? branches.filter(b => !b.walked).map(b => branchOf(told(j, b, v.named), proofOf(b), DOING_ART[b.doing], known(j, b, v.named))) : [];
    const entry = window.history.state as { idx?: number; usr?: object } | null, kept: KeptWalk = { walk, snapshotId: flow.snapshotId, entry: flow.entry.id };
    // The entry left is named after the snapshot it was read at: "the latest" may be another one by the time of coming back.
    const left = { ...entry?.usr, ...carried(question, j.language), walk: kept }, back = `${window.location.pathname}${search}${pinned(hash, flow.snapshotId, projectId)}`;
    window.history.replaceState({ ...entry, usr: left }, '', back);
    const trip: Trip = { v: 1, question, snapshotId: flow.snapshotId, hash: v.hash, commit: flow.fullHash, stops, at: at ?? (done ? -1 : cur), idx: entry?.idx, back, left,
      ...(part && { pick: { node: part.node, edge: part.edge } }), ...(side ? { side } : part && at === undefined && { lost: true }), ...(walked && others.length > 0 && { way: told(j, walked, v.named), others }) };
    navigate({ search: `?${new URLSearchParams({ ...(home ? { c4: 'components', container: home } : { c4: 'containers' }), ...(part && { component: part.component }) })}`, hash: pinned(hash, flow.snapshotId, projectId) }, { state: { trip } });
  };
  useEffect(() => { if (!asks) return; asks.current = (container, component, from) => toMap({ container, component, ...from }); return () => { asks.current = undefined; }; });
  const evidence = <span ref={proofButton}><Action aria-expanded={!!v.proof} onClick={() => v.proof ? v.onProofClose() : onProof()} data-proof-open><FileSearch size={16} aria-hidden />{j('proof')}</Action></span>;
  const progress = <Progress v={v} j={j} />;
  // The other call being followed, and the way back: as long as it is followed, the answer included.
  const trail = v.onBack && <Trail v={v} j={j} />;
  return <HybridRegion className="relative flex h-full min-h-0 flex-col overflow-hidden" data-journey-pilot data-at={cur}>
    <Head question={question} note={<>{j('asked')}<span aria-hidden>·</span><span title={v.staticHelp} className="cursor-help underline decoration-dotted underline-offset-2">{simple ? j('built') : j('builtAt', { hash: v.hash })}</span></>}>
        <Action size="s" kind="quiet" onClick={v.onWhole} title={j('wholeHelp')}><Workflow size={15} aria-hidden />{j('whole')}</Action>
        {v.onPresent && <Action size="s" kind="quiet" aria-pressed={!!v.presenting} onClick={() => v.onPresent!(!v.presenting)}><Presentation size={15} aria-hidden />{j(v.presenting ? 'presentOff' : 'present')}</Action>}
        <Action size="s" kind="quiet" icon aria-label={j('old')} title={j('oldHelp')} onClick={onOld}><Undo2 size={15} aria-hidden /></Action>
        <Action size="s" kind="quiet" icon aria-label={j('exit')} title={j('exit')} onClick={v.onExit}><X size={17} aria-hidden /></Action>
    </Head>

    <div className="relative flex min-h-0 flex-1">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {done ? <Answer v={{ ...v, onProof }} box={stageRef} j={j} question={question} art={arts} trail={trail} />
          : <>
            <Stage v={v} box={stageRef} j={j} arts={arts} />
            <section aria-live="polite" className={`mx-auto flex w-full max-w-4xl shrink-0 flex-col items-center px-6 text-center max-md:px-4 ${simple ? 'min-h-[140px]' : 'min-h-[162px]'}`} data-caption>
              <p className="flex flex-wrap items-center justify-center gap-x-2.5 text-[13px] text-[var(--at-muted)]"><b className="font-semibold tabular-nums text-[var(--at-link)]">{j('step', { i: cur + 1, n: end + 1 })}</b>
                {!simple && <span>{tile!.kind}</span>}{trail}</p>
              <h2 key={cur} className="hy-rise mt-1 !text-[clamp(22px,2vw,32px)] font-bold !leading-[1.25] [overflow-wrap:anywhere]">{chosen ? told(j, chosen, v.named) : tile!.headline}</h2>
              <p className="mt-1.5 max-w-2xl text-[15px] leading-6 text-[var(--at-muted)] [overflow-wrap:anywhere]">{chosen && guessed(chosen, v.named) && `${j('byName')} `}{tile!.sentence}</p>
              {v.doubt && <p className="mt-1.5 flex items-start gap-1.5 text-[13px] leading-5 text-[var(--at-warn)]" data-doubt>{v.doubt.async ? <Zap size={14} aria-hidden className="mt-[3px] shrink-0" /> : <TriangleAlert size={14} aria-hidden className="mt-[3px] shrink-0" />}<span>{v.doubt.text}</span></p>}
              {v.calls.length > 0 && <Calls key={`calls-${cur}`} v={v} j={j} />}
            </section></>}
        <footer className="shrink-0 px-6 pb-4 pt-3 max-md:px-4">
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <Action aria-label={j('prev')} title={j('prev')} icon disabled={cur === 0} onClick={() => v.go(cur - 1)}><ArrowLeft size={18} aria-hidden /></Action>
            {done ? <Fragment key="end">
              <Action kind="main" onClick={toStart} data-next>{j('again')}<ArrowRight size={17} aria-hidden /></Action>
              <Action kind="quiet" onClick={() => v.go(0)}><RotateCcw size={16} aria-hidden />{j('replay')}</Action>
              {v.onOther && <Action kind="quiet" onClick={v.onOther}><Search size={16} aria-hidden />{j('find')}</Action>}
            </Fragment> : <Fragment key="way">
              <Action kind="main" className="min-w-[150px]" onClick={() => v.go(cur + 1)} data-next>{j(cur === end - 1 ? 'toAnswer' : 'next')}<ArrowRight size={17} aria-hidden /></Action>
              <Action aria-pressed={v.playing} onClick={v.onPlay} data-play>{v.playing ? <><Pause size={16} aria-hidden />{j('pause')}</> : <><Play size={16} aria-hidden />{j('play')}</>}</Action>
            </Fragment>}
            {evidence}
            {v.walk && v.elements && <Action onClick={() => toMap()} title={j('inMapHelp')} data-map data-way="@map"><Boxes size={16} aria-hidden />{j(done ? 'wayInMap' : 'inMap')}</Action>}
          </div>
          {progress}
        </footer>
      </div>
      {v.proof && <Proof j={j} onClose={() => { v.onProofClose(); (opener.current?.isConnected ? opener.current : proofButton.current?.querySelector('button'))?.focus({ preventScroll: true }); }}>{v.proof}</Proof>}
    </div>
  </HybridRegion>;
}

type Words = ReturnType<typeof useMessages<typeof JOURNEY.en>>;

/** The question, above everything the journey shows, and while it is being read. */
function Head({ question, note, children }: { question: string; note: ReactNode; children?: ReactNode }) {
  return <header className="flex min-h-[68px] shrink-0 items-center gap-4 border-b border-[var(--at-line)] px-6 py-2 max-md:flex-wrap max-md:px-4">
    <div className="min-w-0 flex-1 max-md:basis-full"><p className="flex items-center gap-2 text-xs text-[var(--at-muted)]">{note}</p>
      <h1 className="!text-[20px] font-semibold !leading-7 [overflow-wrap:anywhere]" data-question>{question}</h1></div>
    <div className="flex shrink-0 items-center gap-0.5">{children}</div>
  </header>;
}

/**
 * The journey before its flow is read: the question already asked and the picture it starts with, where they will be
 * when it is there. If it cannot be opened, that is said here too, with the ways on.
 */
export function JourneyWait({ web, picked, trouble, onRetry, onList }: { /** It starts on a page of the web application. */ web: boolean; /** The feature it was opened from, when it was chosen on this page. */ picked?: { feature: Feature; hash?: string }; /** Why it cannot be shown. */ trouble?: string; onRetry?: () => void; /** The page with every screen and endpoint. */ onList: () => void }) {
  const j = useMessages(JOURNEY), h = useMessages(HY), w = useMessages(QUESTION_MSG), expert = !useSimple();
  const navigate = useNavigate(), { hash, state } = useLocation(), [box, size] = useSize(), art = artSize(size.w, size.h);
  const f = picked?.feature, notes = useJourneyNotes(picked?.hash);
  const question = carriedBy(state, j.language) ?? (f ? ask(h, w, askedOfFeature(f), noteFor(f.entry.method, f.entry.path, notes)?.conclusion?.plain, expert) : j('waiting'));
  const list = <Action size="s" kind="quiet" onClick={onList} title={j('technicalHelp')} data-technical><ListOrdered size={15} aria-hidden />{j('technical')}</Action>;
  return <HybridRegion className="relative flex h-full min-h-0 flex-col overflow-hidden" data-journey-wait={trouble ? 'failed' : 'reading'} aria-busy={!trouble}>
    <Head question={question} note={j('asked')}>{list}</Head>
    <div ref={box} className="hy-dots relative min-h-[150px] flex-1 overflow-x-clip"><Light place={web ? 'web' : 'server'} art={art} />
      {size.h > 0 && <span className={`absolute left-1/2 top-1/2 flex flex-col items-center ${trouble ? '' : 'hy-breathe'}`} style={{ transform: 'translate(-50%, -50%)', paddingBottom: 40 }}><Art name={trouble ? 'unknown' : web ? 'web-app' : 'request'} size={art} eager /></span>}</div>
    <section role={trouble ? 'alert' : 'status'} className={`mx-auto flex w-full max-w-4xl shrink-0 flex-col items-center px-6 text-center ${expert ? 'min-h-[162px]' : 'min-h-[140px]'}`}>
      <p className="text-[13px] text-[var(--at-muted)]">{trouble ? '\u00a0' : j('waiting')}</p>
      <h2 className="mt-1 !text-[clamp(22px,2vw,32px)] font-bold !leading-[1.25]">{j(trouble ? 'failedH' : 'waitH')}</h2>
      <p className={`mt-1.5 max-w-2xl text-[15px] leading-6 text-[var(--at-muted)] ${trouble ? '' : 'hy-late'}`}>{trouble ?? j('waitS')}</p></section>
    {/* As high as the controls that will be here, so nothing moves when they come. */}
    <footer className="flex min-h-[111px] shrink-0 flex-col items-center px-6 pb-4 pt-3">
      {trouble ? <div className="flex flex-wrap justify-center gap-2.5">{onRetry && <Action kind="main" onClick={onRetry}><RotateCcw size={16} aria-hidden />{j('retry')}</Action>}<Action onClick={() => navigate({ search: '?tab=start', hash })}>{j('again')}</Action></div>
        : <div aria-hidden className="mt-auto flex w-full max-w-4xl gap-1 pb-6">{Array.from({ length: 9 }, (_, i) => <span key={i} className="hy-skeleton h-1 flex-1" style={{ animationDelay: `${i * 90}ms` }} />)}</div>}
    </footer>
  </HybridRegion>;
}

/** The branch being followed, told by where this way ends. */
function followedOf(v: Pick<View, 'flow' | 'tiles' | 'followed'>): Branch | undefined {
  const steps = v.tiles.flatMap(t => t.scene.steps), at = v.followed ? steps.findIndex(s => s.via?.id === v.followed!.id) : -1;
  return at > 0 ? walkedBranch(v.flow, steps, at) : undefined;
}

/** Which other call is being followed, and the way back to where it was chosen. */
function Trail({ v, j }: { v: View; j: Words }) {
  const b = v.simple ? followedOf(v) : undefined, name = b ? j('onBranch', { name: told(j, b, v.named) }) : v.following;
  return <span className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px]" data-trail>{name && <span className="rounded-md bg-[var(--hy-accent-soft)] px-2 py-0.5 text-[var(--at-link)]">{name}</span>}
    <button type="button" onClick={v.onBack} data-back className="inline-flex items-center gap-1 text-[var(--at-link)] hover:underline"><CornerUpLeft size={13} aria-hidden />{j('back')}</button></span>;
}

/** The step shown, large, between the one before and the one after; the line between them moves the way the work goes. */
function Stage({ v, box: stage, j, arts }: { v: View; box: Box; j: Words; arts: ArtName[] }) {
  const [box, { w, h }] = useSize(), { tiles, cur, simple } = v;
  // A name and a place are written with each picture: what is left of the height is the picture's.
  const art = artSize(w, h), apart = Math.min(w * 0.36, art * 1.75 + 60);
  const gap = Math.max(0, apart - art / 2 - art * BESIDE / 2 - 16), mid = art / 2 + 8 + gap / 2;
  // On a phone only the step shown is named: the names of three would lie over one another.
  const narrow = w < 620;
  const place = placeOf(tiles[cur].scene);
  return <div ref={box} className="hy-dots relative min-h-[150px] flex-1 overflow-x-clip">
    <div ref={stage} tabIndex={0} onKeyDown={v.onKey} role="group" aria-roledescription="journey" aria-label={j('stage', { i: cur + 1, n: tiles.length + 1 })} className="absolute inset-0 !outline-offset-[-4px]">
      {/* Where this step runs, as a light on the floor under it. */}
      <Light place={place} art={art} />
      {h > 0 && tiles.map((t, i) => {
        const d = i - cur, near = Math.abs(d) <= 1, where = placeOf(t.scene), Icon = PLACE[where];
        const crosses = i > 0 && placeOf(tiles[i - 1].scene) !== where, at = (d - 0.5) * 2 * mid;
        return <div key={i} className="contents">
          {/* From the step before to this one. */}
          {i > 0 && gap > 24 && <div aria-hidden className="hy-slide absolute left-1/2 top-1/2" data-link={near && d >= 0 ? (d === 0 ? 'walked' : 'ahead') : undefined}
            style={{ width: gap, transform: `translate(calc(-50% + ${at}px), -34px)`, opacity: d === 0 ? 1 : d === 1 ? 0.75 : 0 }}>
            {crosses && <span className="absolute left-1/2 top-1/2 border-l-2 border-dashed border-[var(--at-line-strong)] opacity-50" style={{ height: art * 0.9, transform: 'translate(-50%, -50%)' }} />}
            <span className="hy-pipe" data-on={d === 0 || undefined} data-unsure={t.link?.unsure || undefined}>{d === 0 && [0, 1, 2].map(k => <i key={k} style={{ animationDelay: `${k * -0.7}s` }} />)}</span>
            {t.link && d === 0 && !narrow && <span className="hy-mono absolute left-1/2 top-4 max-w-[150%] -translate-x-1/2 whitespace-nowrap rounded-full border border-[var(--at-line-strong)] bg-[var(--at-panel)] px-2.5 py-0.5 text-[12px]" style={{ fontFamily: simple ? 'inherit' : undefined }}>{t.link.async && <Zap size={11} aria-hidden className="mr-1 inline text-[var(--at-warn)]" />}{t.link.text}</span>}
          </div>}
          <button type="button" tabIndex={near && d ? 0 : -1} aria-hidden={!near || undefined} aria-current={d ? undefined : 'step'} onClick={() => { if (d) v.go(i); stage.current?.focus({ preventScroll: true }); }} data-scene={i} data-place={where}
            className={`hy-slide group absolute left-1/2 top-1/2 flex flex-col items-center ${d ? 'cursor-pointer' : 'cursor-default'} ${near ? '' : 'pointer-events-none'}`}
            style={{ width: Math.max(art, 180), transform: `translate(calc(-50% + ${d * apart}px), -50%)`, opacity: near ? 1 : 0 }}>
            <span className="hy-slide flex items-center justify-center" style={{ height: art, transform: `scale(${d ? BESIDE : 1})`, opacity: d ? 0.62 : 1 }}><Art name={arts[i]} size={art} eager /></span>
            <span hidden={narrow && d !== 0} className={`hy-slide flex max-w-full flex-col items-center gap-0.5 ${d ? 'text-[var(--at-muted)]' : ''}`} style={{ transform: `translateY(${d ? -art * (1 - BESIDE) / 2 : 0}px)` }}>
              <span className={`max-w-[230px] truncate ${d ? 'text-[13px] font-medium' : 'text-[15px] font-semibold'}`} title={t.label}>{t.label}{!simple && t.scene.steps.length > 1 && <span className="ml-1.5 rounded bg-[var(--hy-accent-soft)] px-1.5 text-xs text-[var(--at-link)]">×{t.scene.steps.length}</span>}</span>
              {!simple && t.under && <span className="hy-mono max-w-[260px] truncate text-xs text-[var(--at-muted)]">{t.under}</span>}
              <span className="flex items-center gap-1.5 text-xs" style={{ color: d ? 'var(--at-muted)' : TINT[where] }}><Icon size={13} aria-hidden />{j(`in_${where}`)}</span>
            </span>
          </button>
        </div>;
      })}
    </div>
  </div>;
}

/** The calls the code makes from here besides the one followed. */
function Calls({ v, j }: { v: View; j: Words }) {
  const [all, setAll] = useState(false), shown = all ? v.calls : v.calls.slice(0, 4);
  return <div className="mt-2 flex max-w-3xl flex-wrap items-center justify-center gap-1.5 text-xs"><span className="text-[var(--at-muted)]" title={j('callsHelp')}>{j('calls')}</span>
    {shown.map(c => <button key={c.id} type="button" data-edge={c.id} title={c.title} onClick={c.follow} className="hy-mono max-w-56 truncate rounded-md border border-[var(--at-line-strong)] px-2 py-0.5 hover:border-[var(--at-accent)] hover:text-[var(--at-link)]">{c.name}</button>)}
    {v.calls.length > 4 && <button type="button" data-more aria-expanded={all} onClick={() => setAll(!all)} className="rounded-md px-1.5 py-0.5 text-[var(--at-link)] hover:underline">{all ? j('fewer') : j('more', { n: v.calls.length - 4 })}</button>}</div>;
}

/** Every step as a mark, gathered by where it runs, and the answer at the end. */
function Progress({ v, j }: { v: View; j: Words }) {
  const { tiles, cur } = v, end = tiles.length;
  const mark = (i: number, title: string, tint: string) => <button key={i} type="button" onClick={() => v.go(i)} title={title} aria-label={title} aria-current={i === cur ? 'step' : undefined} data-mark={i} className="group flex h-4 min-w-3 flex-1 items-center">
    <span className={`block w-full rounded-full transition-all group-hover:h-2 ${i === cur ? 'h-2' : 'h-1'}`} style={{ background: i <= cur ? tint : 'var(--at-line)' }} /></button>;
  return <nav aria-label={j('steps')} className="mx-auto mt-3 flex max-w-4xl items-start gap-3">
    {stretches(tiles.map(t => t.scene)).map((s, k) => <div key={k} className="min-w-0" style={{ flex: s.scenes.length }}><div className="flex gap-1">{s.scenes.map(i => mark(i, `${i + 1}. ${tiles[i].headline}`, TINT[s.place]))}</div><span className="block truncate text-xs text-[var(--at-muted)]">{j(`in_${s.place}`)}</span></div>)}
    <div className="min-w-0" style={{ flex: 1.3 }}><div className="flex">{mark(end, j('answer'), 'var(--at-text)')}</div><span className={`block truncate text-xs ${cur === end ? 'font-semibold text-[var(--at-text)]' : 'text-[var(--at-muted)]'}`}>{j('answer')}</span></div>
  </nav>;
}

/**
 * The end: the question answered in one sentence, what it rests on, and one way on. Simple keeps to that; how a branch
 * is known, the calls left out and every part of a checked note are laid out in Expert, and one press away in Simple.
 */
function Answer({ v, box, j, question, art, trail }: { v: View; box: Box; j: Words; question: string; art: ArtName[]; trail: ReactNode }) {
  const { tiles, conclusion, outline, simple } = v, plain = conclusion?.plain, vi = j.language === 'vi', say = (x: { en: string; vi: string }) => vi ? x.vi : x.en;
  const a = answerParts(tiles.map(t => t.scene)), said = (i?: number) => i === undefined ? undefined : within(tiles[i].plain);
  const steps = tiles.flatMap(t => t.scene.steps), x = explore(v.flow, steps), done = x.branches.filter(b => b.walked || b.targets.every(t => wentTo(v.went, b, t)));
  const { says, suggests } = conclude(j, { steps, branches: x.branches, named: v.named, way: { request: said(a.request), server: a.server, end: said(a.end),
    start: a.start !== undefined && (v.screen?.kind === 'effect' && a.request !== undefined || tiles[a.start].plain === tiles[a.request ?? -1]?.plain) ? undefined : said(a.start) } });
  const [open, setOpen] = useState(!simple), how = useId();
  // The scene whose code makes these calls is among what the answer rests on, and named as the place to look.
  const main = x.at === undefined ? -1 : tiles.findIndex(t => x.at! >= t.scene.first && x.at! <= t.scene.last), stops = [...new Set([...a.stops, ...(main >= 0 ? [main] : [])])].sort((p, q) => p - q);
  const code = (at: { edge?: string; scene?: number }) => <button type="button" onClick={() => v.onProof(at)} className="mt-1.5 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--at-link)] hover:underline" data-see><FileSearch size={14} aria-hidden />{j('see')}</button>;
  const card = 'flex min-w-0 items-center gap-3 rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] p-3 [overflow-wrap:anywhere]', row = 'grid gap-3 md:auto-cols-fr md:grid-flow-col';
  return <div className="hy-dots relative min-h-0 flex-1 overflow-y-auto" data-answer={plain ? 'note' : 'way'}><div ref={box} tabIndex={-1} onKeyDown={v.onKey} className="mx-auto flex min-h-full max-w-6xl flex-col justify-center gap-3 px-6 py-3 !outline-none max-md:px-4">
    <section aria-live="polite" aria-label={`${j('answer')}: ${question}`} className="hy-rise flex items-center gap-6"><span className="w-[clamp(96px,16vh,190px)] shrink-0 max-md:hidden"><Art name={plain ? 'answer' : 'source-code'} size={190} eager className="!h-auto !w-full" /></span><div className="min-w-0"><p className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold ${plain ? 'text-[var(--at-success)]' : 'text-[var(--at-link)]'}`}>{j('answer')}<span className="font-normal">{trail}</span></p>
      <h2 className="mt-1 !max-w-none !text-[clamp(21px,min(1.9vw,2.85vh),30px)] font-bold !leading-[1.35]" style={{ textWrap: 'balance' }} data-says>{plain ? say(plain.answer) : says}</h2>
      {!plain && suggests && <p className="mt-1.5 text-[15px] leading-6 text-[var(--at-muted)]" data-suggests>{suggests}</p>}
      {conclusion && !plain && <p className="mt-2 text-[var(--at-muted)]">{conclusion.text}</p>}
      {done.length > 0 && <Seen v={v} j={j} done={done} />}
      {!plain && a.unsure > 0 && <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-[var(--at-warn)]"><TriangleAlert size={14} aria-hidden />{j('unsure', { count: a.unsure })}</p>}</div></section>
    {conclusion?.result}
    {plain ? <section>
      <button type="button" aria-expanded={open} aria-controls={how} onClick={() => setOpen(!open)} data-how className="inline-flex items-center gap-1.5 rounded-md py-1 text-sm font-semibold text-[var(--at-link)] hover:underline"><ChevronDown size={16} aria-hidden className={`transition-transform ${open ? '' : '-rotate-90'}`} />{j('howOrder')}</button>
      <ol id={how} hidden={!open} className={`${row} mt-2 ${open ? '' : '!hidden'}`} aria-label={j('how')}>{plain.steps.map((s, i) => <li key={s.line} className={card}><Art name={STEP_ART[s.art] ?? 'gears'} size={60} eager /><div className="min-w-0"><p className="font-semibold leading-5">{i + 1}. {say(s.title)}</p><p className="mt-0.5 text-[13px] leading-5 text-[var(--at-muted)]">{say(s.body)}</p>{code({ edge: conclusion!.proofs[i] })}</div></li>)}
        <li className={card} style={{ borderColor: 'var(--at-success)' }}><Art name="documentation" size={60} eager /><div className="min-w-0"><p className="font-semibold leading-5 text-[var(--at-success)]">{j('outcome')}</p><p className="mt-0.5 text-[13px] leading-5">{say(plain.outcome)}</p></div></li></ol></section>
      : <section aria-label={j('how')} data-rests><h3 className="mb-1.5 text-sm font-semibold">{j('how')}</h3><ol className={row}>
        {stops.map((i, k) => <li key={i} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] py-1.5 pl-2.5 pr-1.5 [overflow-wrap:anywhere]"><Art name={art[i]} size={36} eager /><div className="min-w-0 flex-1"><button type="button" onClick={() => v.go(i)} className="block max-w-full text-left text-[13px] font-medium leading-5 hover:text-[var(--at-link)]" title={`${tiles[i].headline} · ${j('goTo', { n: i + 1 })}`}><span className="line-clamp-2">{k + 1}. {tiles[i].headline}</span></button>
          {i === main && <button type="button" onClick={() => v.onProof({ scene: i })} title={j('mainHint')} data-see data-main className="inline-flex items-center gap-1 text-left text-[13px] font-medium leading-5 text-[var(--at-link)] hover:underline"><FileSearch size={14} aria-hidden className="shrink-0" />{j('main')}</button>}</div>
          {i !== main && <Action size="s" kind="quiet" icon aria-label={`${j('see')}: ${tiles[i].headline}`} title={j('see')} onClick={() => v.onProof({ scene: i })} data-see><FileSearch size={15} aria-hidden /></Action>}</li>)}</ol></section>}
    <Explore v={v} j={j} x={x} done={done} noted={!!plain} />
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] leading-5 text-[var(--at-muted)]">
      {!plain && !simple && outline && <span>{j('alsoCalls', { name: outline.name, count: outline.n })}</span>}
      {!simple && outline && <Action size="s" aria-expanded={!!outline.list} onClick={outline.onList}><ListOrdered size={14} aria-hidden />{j('list', { count: outline.n })}</Action>}
      <span className="min-w-0 basis-full">{v.sources}</span></div>
  </div>{outline?.list}</div>;
}

/** Following one end of a branch, marked with the whole way so coming back gives the focus to the same control. */
const goes = (v: View, b: Branch, t: Reach) => ({ 'data-edge': b.edge.id, 'data-way': t.path.map(e => e.id).join('>'), onClick: () => v.follow(b.edge, b.from, t.path.slice(1)) });
const proves = (v: View, j: Words, b: Branch) => v.onProof({ branch: { title: told(j, b, v.named), call: b.edge.id, edges: proofOf(b) } });

/** The ways already seen, the one just walked among them: part of the answer, not something to go to next. */
function Seen({ v, j, done }: { v: View; j: Words; done: Branch[] }) {
  return <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] leading-5 text-[var(--at-muted)]" data-seen={done.length}><span>{j('seen')}:</span>
    {done.map(b => <span key={b.id} data-branch={b.walked ? 'walked' : 'seen'} className="inline-flex items-center gap-1"><Check size={14} aria-hidden className="shrink-0 text-[var(--at-success)]" />
      <button type="button" onClick={() => proves(v, j, b)} title={`${j('see')} · ${known(j, b, v.named, !v.simple)}`} data-see className="text-left hover:text-[var(--at-link)] hover:underline">{within(told(j, b, v.named))}</button>
      {!b.walked && b.targets.map(t => <button key={t.node.id} type="button" {...goes(v, b, t)} aria-label={`${j('branchGo')}: ${within(told(j, b, v.named))}${b.targets.length > 1 ? ` · ${reachName(t.node, v.named)}` : ''}`} title={j('branchGo')} className="rounded p-0.5 text-[var(--at-link)]"><ArrowRight size={14} aria-hidden /></button>)}</span>)}</p>;
}

/** Where to go from the answer: what else the same code does and was not seen yet, each with how it is known, and what the analysis could not tell. */
function Explore({ v, j, x, done, noted }: { v: View; j: Words; x: Explored; done: Branch[]; /** A checked note already explains the parts. */ noted: boolean }) {
  const { simple } = v, ahead = x.branches.filter(b => !done.includes(b));
  const unknown = [v.screen && j('nk_return'), x.unknown > 0 && j('nk_calls', { count: x.unknown })].filter(Boolean), left = [x.more > 0 && j('lf_more', { count: x.more }), x.small > 0 && j('lf_small', { count: x.small })].filter(Boolean);
  const art = (b: Branch) => b.doing === 'call' && b.reaches[0] ? artOf({ kind: 'external', key: `ext:${b.reaches[0].name}` }) : DOING_ART[b.doing];
  const link = 'inline-flex max-w-full items-center gap-1 text-left font-medium text-[var(--at-link)] hover:underline';
  const see = (b: Branch, name: string) => <button type="button" onClick={() => proves(v, j, b)} className={`${link} shrink-0`} aria-label={`${j('see')}: ${name}`} data-see><FileSearch size={14} aria-hidden />{j('see')}</button>;
  if (noted && !ahead.length) return null;
  return <section aria-label={j('explore')} data-explore={ahead.length}>
    <h3 className="mb-1.5 flex flex-wrap items-baseline gap-x-3 text-sm font-semibold">{j('explore')}{!ahead.length && <span className="font-normal text-[var(--at-muted)]">{j(x.branches.length ? 'noMore' : 'exploreNone')}</span>}</h3>
    {ahead.length > 0 && <ul className="grid gap-3 md:auto-cols-fr md:grid-flow-col">
      {ahead.map(b => { const name = told(j, b, v.named), one = b.targets.length === 1; return <li key={b.id} className={`flex min-w-0 items-center gap-3 rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] px-3 [overflow-wrap:anywhere] ${simple ? 'py-1.5' : 'py-2.5'}`} data-branch="open"><Art name={art(b)} size={simple ? 40 : 52} eager />
        <div className="min-w-0 flex-1 text-[13px] leading-5">
          {/* Simple: the name is the way on. Expert: the function, what kind of work it is and the condition as written. */}
          {simple && one ? <button type="button" {...goes(v, b, b.targets[0])} title={j('branchGo')} className={`${link} text-sm`}>{name}<ArrowRight size={14} aria-hidden className="shrink-0" /></button> : <p className="text-sm font-semibold">{name}</p>}
          {!simple && <p className="hy-mono text-xs leading-5 text-[var(--at-muted)]">{b.node.name}</p>}
          <p className="text-[var(--at-muted)]" data-known>{!simple && `${j(`k_${b.doing}`)} · `}{known(j, b, v.named, !simple)}{!simple && b.conditions.length > 0 && <span className="hy-mono ml-1 text-xs" title={b.conditions.map(e => e.condition).join('\n')}>{clip(b.conditions.map(e => e.condition).join(' · '))}</span>}{simple && one && <span className="ml-3 inline-flex align-bottom">{see(b, name)}</span>}</p>
          <p className="flex flex-wrap items-center gap-x-3 empty:hidden">{!(simple && one) && b.targets.map(t => <button key={t.node.id} type="button" {...goes(v, b, t)} className={link}>{one ? j('branchGo') : j('toTarget', { what: reachName(t.node, v.named) })}<ArrowRight size={14} aria-hidden className="shrink-0" /></button>)}
            {!(simple && one) && see(b, name)}</p></div></li>; })}
    </ul>}
    {!noted && (unknown.length > 0 || (!simple && left.length > 0)) && <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] leading-5 text-[var(--at-muted)]">{unknown.length > 0 && <span data-unknown><b className="font-semibold text-[var(--at-text)]">{j('notKnown')}:</b> {unknown.join('; ')}.</span>}
      {!simple && left.length > 0 && <span data-left>{j('left')}: {left.join(', ')}. <button type="button" onClick={v.onWhole} className="text-[var(--at-link)] hover:underline">{j('whole')}</button></span>}</p>}
  </section>;
}
const clip = (text: string) => text.length > 48 ? `${text.slice(0, 47)}…` : text;

/** The evidence, beside the step it proves: the picture stays in sight, moved over. */
function Proof({ j, onClose, children }: { j: Words; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('button')?.focus({ preventScroll: true }); }, []);
  return <aside ref={box} aria-label={j('proofTitle')} data-proof onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
    className="flex w-[min(400px,38vw)] shrink-0 flex-col border-l border-[var(--at-line)] bg-[var(--at-panel)] max-lg:absolute max-lg:inset-0 max-lg:z-10 max-lg:w-full">
    <header className="flex items-center justify-between gap-3 py-2 pl-5 pr-2.5"><h2 className="text-base font-semibold">{j('proofTitle')}</h2><Action size="s" kind="quiet" icon aria-label={j('close')} onClick={onClose}><X size={17} aria-hidden /></Action></header>
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div></aside>;
}
