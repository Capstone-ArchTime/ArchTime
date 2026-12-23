import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Download, ExternalLink, Footprints, List, Map as MapIcon, MousePointerClick, Search, X } from 'lucide-react';
import { useJourneyNotes } from '@/components/c4/journey-scope';
import { featureDoes, QUESTION_MSG, titleSuffixes } from '@/components/c4/journey-words';
import type { SourceLink } from '@/components/c4/C4Inspector';
import type { FeatureCatalog } from '@/components/c4/useFeatureCatalog';
import { TO_DATA } from '@/features/c4/journey';
import { noteFor, type JourneyNote } from '@/features/c4/journey-notes';
import type { ScreenAction, ScreenCall, ScreenView } from '@/features/c4/screens';
import { humanize, searchFeatures, suggestFeatures, type Feature, type FeatureVerb } from '@/features/c4/story';
import { useSimple } from '@/features/view-mode';
import { useMessages } from '@/i18n/define';
import Art from '../assets/Art';
import { HybridRegion } from '../ds/HybridTheme';
import { Action, Badge, Notice, StateNote } from '../ds/ui';
import { areasOf, askedBy, boardOf, frameOf, jobOf, labelOf, layBoard, pageMatches, ROW, topicsOf, type Board, type Job, type Page, type Part } from '../lib/screens';
import { SCREENS } from './screen-words';

type M = ReturnType<typeof useMessages<typeof SCREENS.en>>;
type Place = { mode?: 'screens'; container?: string; screen?: string; action?: string; entry?: string; journey?: string };

/** What requests do, in words: the name a team checked, else the verb and the words of the path. */
function useDoes(m: M, notes: readonly JourneyNote[]) {
  const w = useMessages(QUESTION_MSG);
  return (list: readonly { verb: FeatureVerb; what: string; method: string; path: string }[]) => {
    const said: string[] = [], by = new Map<FeatureVerb, string[]>();
    for (const x of list) {
      const note = noteFor(x.method, x.path, notes);
      if (note) said.push(note.label[m.language === 'vi' ? 'vi' : 'en']);
      // "me" in a path is whoever is signed in.
      else by.set(x.verb, [...(by.get(x.verb) ?? []), / me$/.test(x.what) ? m('mine', { what: x.what.slice(0, -3) }) : x.what]);
    }
    // One verb said once for all it is about.
    return [...said, ...[...by].map(([verb, whats]) => featureDoes(w, verb, whats.join(', ')))].join('; ');
  };
}
type Does = ReturnType<typeof useDoes>;
const nameOf = (j: Job, does: Does) => labelOf(j.action) ?? does(askedBy(j.calls));

const Field = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => <label className="flex h-10 w-full min-w-0 max-w-[420px] items-center gap-2 rounded-lg border border-[var(--at-overlay-edge)] bg-[var(--at-panel)] px-3 focus-within:border-[var(--at-accent)]">
  <Search size={16} aria-hidden className="shrink-0 text-[var(--at-muted)]" /><input value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label} className="min-w-0 flex-1 bg-transparent text-sm !outline-none placeholder:text-[var(--hy-faint)]" />
  {value && <button type="button" aria-label="×" onClick={() => onChange('')} className="text-[var(--at-muted)]"><X size={14} aria-hidden /></button>}</label>;

const Dots = () => <span aria-hidden className="flex shrink-0 gap-1">{[0, 1, 2].map(i => <i key={i} className="h-1.5 w-1.5 rounded-full bg-[var(--at-line-strong)]" />)}</span>;
/** A screen in small: a line for each thing it loads by itself, a button for each thing done on it that reaches the server. */
function Sketch({ board }: { board: Board }) {
  const lines = board.auto.slice(0, 5), keys = board.does.slice(0, 7);
  return <span aria-hidden className="block overflow-hidden rounded-lg border border-[var(--at-line)] bg-[var(--at-page)]" data-sketch={`${board.auto.length}-${board.does.length}`}>
    <span className="flex h-4 items-center border-b border-[var(--at-line)] px-1.5"><Dots /></span>
    <span className="flex h-[68px] flex-col justify-between p-2">
      <span className="flex flex-col gap-1">{lines.map((j, i) => <i key={j.id} className="h-1 rounded-full bg-[var(--at-line-strong)]" style={{ width: `${88 - (i * 17) % 46}%` }} />)}</span>
      <span className="flex gap-1">{keys.map(j => <i key={j.id} className="h-2 w-3.5 rounded-[3px] bg-[var(--at-accent)]" />)}{board.does.length > keys.length && <i className="h-2 w-2 rounded-[3px] bg-[var(--at-accent)] opacity-50" />}</span>
    </span></span>;
}

interface Props {
  view?: ScreenView; place: Place; onPlace: (next: Place) => void; onComponent: (container: string, component: string) => void;
  sourceLink?: SourceLink; onUsual: () => void;
}

/** The screens of an application, drawn by what they do; one of them, with what it asks of the server. */
export default function ScreensPilot({ view, place, onPlace, onComponent, sourceLink, onUsual }: Props) {
  const m = useMessages(SCREENS), simple = useSimple(), notes = useJourneyNotes(view?.fullHash), does = useDoes(m, notes);
  const read = useMemo(() => {
    if (!view) return;
    const frame = frameOf(view), areas = areasOf(view), boards = new Map(view.screens.map(s => [s.id, boardOf(s, frame)]));
    return { areas, boards, pages: areas.flatMap(a => a.pages) };
  }, [view]);
  const page = read?.pages.find(p => p.screens.some(s => s.id === place.screen)), screen = page?.screens.find(s => s.id === place.screen);
  const [query, setQuery] = useState(''), [topic, setTopic] = useState<string>();
  // Where the list was left is where it is come back to.
  const box = useRef<HTMLDivElement>(null), left = useRef(0), title = useRef<HTMLHeadingElement>(null), first = useRef(true), shown = screen?.id;
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = shown ? 0 : left.current;
    if (!first.current) title.current?.focus({ preventScroll: true });
    first.current = !read;
  }, [shown, read]);
  const open = (id: string) => { left.current = box.current?.scrollTop ?? 0; onPlace({ mode: 'screens', container: view!.containerId, screen: id }); };

  if (!read || !view) return <HybridRegion className="flex h-full items-center justify-center" data-screens-pilot="loading"><p role="status" className="rounded-lg bg-[var(--at-panel-2)] px-4 py-2 text-sm text-[var(--at-muted)]">{m('reading')}</p></HybridRegion>;
  const usual = !simple && <Action size="s" kind="quiet" onClick={onUsual} data-tech><List size={15} aria-hidden />{m('tech')}</Action>;
  if (page && screen) return <HybridRegion className="flex h-full min-h-0 flex-col" data-screens-pilot="one">
    <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--at-line)] px-5 py-3">
      <Action size="s" onClick={() => onPlace({ mode: 'screens', container: view.containerId })} data-back><ArrowLeft size={15} aria-hidden />{m('back')}</Action>
      <h1 ref={title} tabIndex={-1} className="min-w-0 truncate !text-xl !leading-7 outline-none">{page.name}</h1><p className="hidden text-[13px] text-[var(--at-muted)] lg:block">{m('pick')}</p>
      <span className="ml-auto flex items-center gap-2">{usual}{screen.component && <Action size="s" onClick={() => onComponent(view.containerId, screen.component!.id)} data-on-map><MapIcon size={15} aria-hidden />{m('toMap')}</Action>}</span>
    </header>
    <One key={screen.id} box={box} {...{ m, does, view, page, place, onPlace, sourceLink, simple }} board={read.boards.get(screen.id)!} path={screen.path} screenId={screen.id} />
  </HybridRegion>;

  const boardIn = (p: Page) => read.boards.get(p.main.id)!;
  const topics = [...read.pages.reduce((n, p) => { for (const t of topicsOf(boardIn(p))) n.set(t, (n.get(t) ?? 0) + 1); return n; }, new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const seen = read.areas.map(a => ({ ...a, pages: a.pages.filter(p => (!topic || topicsOf(boardIn(p)).includes(topic)) && pageMatches(p, boardIn(p), query, a.name)) })).filter(a => a.pages.length);
  return <HybridRegion className="h-full min-h-0" data-screens-pilot="all"><div ref={box} className="h-full overflow-y-auto"><div className="mx-auto max-w-[1240px] px-6 py-6">
    {place.screen && <Notice className="mb-4" data-gone>{m('gone')}</Notice>}
    <div className="flex flex-wrap items-start gap-x-6 gap-y-3"><div className="min-w-0 flex-1 basis-[420px]"><h1 ref={title} tabIndex={-1} className="!text-2xl !leading-8 outline-none">{m('title', { n: read.pages.length })}</h1><p className="mt-1 max-w-2xl text-sm text-[var(--at-muted)]">{m('lead')}</p></div>
      <div className="flex w-full items-center justify-end gap-2 sm:w-[480px]"><Field label={m('search')} value={query} onChange={setQuery} />{usual}</div></div>
    {topics.length > 1 && <div role="group" aria-label={m('byTopic')} className="mt-4 flex flex-wrap items-center gap-1.5" data-topics><span className="mr-1 text-[13px] text-[var(--at-muted)]">{m('byTopic')}</span>
      {[undefined, ...topics.slice(0, 9).map(t => t[0])].map(t => <button key={t ?? ''} type="button" aria-pressed={topic === t} onClick={() => setTopic(t)} className="hy-seg h-8 rounded-md border border-[var(--at-line)] px-2.5 text-[13px]">{t ? humanize(t) : m('allTopics')}{t && <span className="ml-1.5 text-xs text-[var(--hy-faint)]">{topics.find(x => x[0] === t)![1]}</span>}</button>)}</div>}
    {!read.pages.length ? <StateNote art="unknown" title={m('none')} /> : !seen.length && <p className="mt-8 text-sm text-[var(--at-muted)]" role="status">{m('noMatch')}</p>}
    {seen.map(a => <section key={a.id} className="mt-6" data-area={a.id || 'other'}>
      <h2 className="flex items-baseline gap-2 text-[15px] font-semibold">{a.name || m('others')}<span className="text-xs font-normal text-[var(--at-muted)]">{m('count', { n: a.pages.length })}</span></h2>
      <ul className="mt-2.5 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(176px,1fr))]">{a.pages.map(p => { const b = boardIn(p); return <li key={p.id}>
        <button type="button" onClick={() => open(p.main.id)} data-page={p.main.name} title={p.screens.map(s => s.path).join('\n')} className="hy-choice block h-full w-full rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] p-2.5 text-left">
          <Sketch board={b} /><span className="mt-2 block truncate text-sm font-semibold">{p.name}</span>
          {p.twin && <span className="hy-mono block truncate text-xs text-[var(--at-muted)]">{p.main.path}</span>}
          <span className="mt-0.5 block text-xs text-[var(--at-muted)]">{b.auto.length || b.does.length ? [b.auto.length > 0 && m('loadsN', { n: b.auto.length }), b.does.length > 0 && m('doesN', { n: b.does.length })].filter(Boolean).join(' · ') : m('silent')}</span>
        </button></li>; })}</ul></section>)}
    <p className="mt-6 text-xs text-[var(--hy-faint)]">{m('sketch', { hash: view.fullHash.slice(0, 7) })} {view.screens.length !== read.pages.length && m('addresses', { n: view.screens.length })}</p>
  </div></div></HybridRegion>;
}

const FEW = 7;
const TOP = 37;
function One({ m, does, view, page, board, path, screenId, place, onPlace, sourceLink, simple, box }: { m: M; does: Does; view: ScreenView; page: Page; board: Board; path: string; screenId: string; place: Place; onPlace: Props['onPlace']; sourceLink?: SourceLink; simple: boolean; box: React.RefObject<HTMLDivElement | null> }) {
  const chosen = jobOf(board, place.action), [near, setNear] = useState<{ job?: string; part?: string }>({}), [part, setPart] = useState<string>();
  const [all, setAll] = useState({ auto: false, does: false });
  const some = (kind: Job['kind']) => { const list = board[kind]; return all[kind] || list.length <= FEW + 1 || list.findIndex(j => j === chosen) >= FEW ? list : list.slice(0, FEW); };
  const auto = some('auto'), acts = some('does'), rows = [...auto, ...acts], reached = new Set(rows.flatMap(j => j.parts)), parts = board.parts.filter(p => reached.has(p.id));
  const lay = layBoard(auto, acts, parts);
  // What is pointed at is lit; else what was chosen.
  const lit = near.job || near.part ? near : chosen ? { job: chosen.id } : { part };
  const on = (j: Job, p?: Part) => (lit.job ? lit.job === j.id : lit.part ? j.parts.includes(lit.part) && (!p || p.id === lit.part) : false), any = !!(lit.job || lit.part);
  const onPart = (p: Part) => lit.part === p.id || rows.some(j => j.id === lit.job && j.parts.includes(p.id));
  const go = (next: Place) => onPlace({ mode: 'screens', container: view.containerId, screen: screenId, ...next });
  const choose = (j?: Job) => { setPart(undefined); go({ action: j && j !== chosen ? j.id : undefined }); };
  const hidden = { auto: board.auto.length - auto.length, does: board.does.length - acts.length };
  const at = (j: Job) => lay.rows.get(j.id)! + ROW / 2, to = (p: Part) => lay.parts.get(p.id)! + lay.tall / 2;
  return <div className="relative flex min-h-0 flex-1">
    <div ref={box} className="hy-dots min-w-0 flex-1 overflow-y-auto"><div className="mx-auto max-w-[1080px] px-5 py-5">
      {board.incomplete && <Notice tone="warn" className="mb-3">{m('partial')}</Notice>}
      <div className="grid gap-y-5 md:[grid-template-columns:minmax(0,1.35fr)_minmax(56px,.35fr)_minmax(0,.85fr)]">
        <section aria-label={page.name} className="hy-panel overflow-hidden" data-frame>
          <div className="flex h-9 items-center gap-3 border-b border-[var(--at-line)] bg-[var(--at-panel-2)] px-3"><Dots />
            {page.screens.length > 1 ? <select aria-label={m('address')} value={screenId} onChange={e => onPlace({ mode: 'screens', container: view.containerId, screen: e.target.value })} className="hy-mono h-6 min-w-0 flex-1 rounded border border-[var(--at-line)] bg-[var(--at-page)] px-1.5 text-xs text-[var(--at-muted)]">{page.screens.map(s => <option key={s.id} value={s.id}>{s.path}</option>)}</select>
              : <span className="hy-mono min-w-0 flex-1 truncate rounded bg-[var(--at-page)] px-2 text-xs leading-6 text-[var(--at-muted)]" title={path}>{path}</span>}</div>
          {rows.length ? <div className="relative m-3" style={{ height: lay.height }}>
            {lay.heads.map(h => <h2 key={h.kind} className="absolute inset-x-1 flex items-center gap-2 text-[13px] font-semibold !tracking-normal" style={{ top: h.y, height: 26 }}>{m(h.kind)}<span className="font-normal text-[var(--at-muted)]">{board[h.kind].length}</span>
              {hidden[h.kind] > 0 && <button type="button" onClick={() => setAll({ ...all, [h.kind]: true })} className="ml-auto text-[13px] font-medium text-[var(--at-link)] hover:underline" data-more={h.kind}>{m('more', { n: hidden[h.kind] })}</button>}</h2>)}
            {rows.map(j => { const Icon = j.kind === 'auto' ? Download : MousePointerClick, label = labelOf(j.action), said = does(askedBy(j.calls)), lights = on(j); return <button key={j.id} type="button" data-job={j.id} data-kind={j.kind} data-lit={lights || undefined} aria-pressed={chosen === j} onClick={() => choose(j)}
              onMouseEnter={() => setNear({ job: j.id })} onMouseLeave={() => setNear({})} onFocus={() => setNear({ job: j.id })} onBlur={() => setNear({})} title={label ? `${label}: ${said}` : said}
              className="hy-node absolute inset-x-0 flex items-center gap-2.5 rounded-lg border px-3 text-left text-sm" style={{ top: lay.rows.get(j.id), height: ROW, borderColor: lights ? 'var(--at-accent)' : 'var(--at-line)', background: j.kind === 'does' ? 'var(--hy-accent-soft)' : 'var(--at-panel-2)', opacity: any && !lights ? 0.45 : 1 }}>
              <Icon size={15} aria-hidden className="shrink-0" style={{ color: j.kind === 'does' ? 'var(--at-link)' : 'var(--at-muted)' }} />
              <span className="min-w-0 truncate font-medium" style={{ flex: label ? '0 1 auto' : '1' }}>{label ?? said}</span>{label && <span className="min-w-0 flex-1 truncate text-right text-[13px] text-[var(--at-muted)]">{said}</span>}</button>; })}
          </div> : <div className="p-6 text-center"><Art name="page-open" size={92} eager className="mx-auto" /><h2 className="mt-3 text-base font-semibold">{m('emptyT')}</h2><p className="mx-auto mt-1 max-w-sm text-sm text-[var(--at-muted)]">{m('emptyB')} {board.quiet.length + board.goes.length + board.frame.length > 0 && m('emptyAll')}</p></div>}
        </section>
        {rows.length > 0 && <>
          <svg aria-hidden className="hidden w-full md:block" style={{ height: lay.height, marginTop: TOP + 12 }} viewBox={`0 0 100 ${lay.height}`} preserveAspectRatio="none" data-lines>{rows.flatMap(j => parts.filter(p => j.parts.includes(p.id)).map(p => ({ j, p, l: on(j, p) }))).sort((a, b) => Number(a.l) - Number(b.l)).map(({ j, p, l }) => <path key={`${j.id}-${p.id}`} data-lit={l || undefined} d={`M0 ${at(j)} C55 ${at(j)} 45 ${to(p)} 100 ${to(p)}`} fill="none" vectorEffect="non-scaling-stroke" stroke={l ? 'var(--at-accent)' : 'var(--at-line-strong)'} strokeWidth={l ? 2.5 : 1.5} opacity={any && !l ? 0.25 : 1} />)}</svg>
          <section aria-label={m('server')} className="relative" style={{ minHeight: lay.height, marginTop: TOP + 12 }}>
            <h2 className="mb-2 text-[13px] font-semibold !tracking-normal md:absolute md:-top-[38px]">{m('server')}</h2>
            <div className="flex flex-col gap-2 md:contents">{parts.map(p => { const l = onPart(p), of = board.auto.concat(board.does).filter(j => j.parts.includes(p.id)).length; return <button key={p.id} type="button" data-part={p.id} data-lit={l || undefined} aria-pressed={part === p.id} title={p.path && `/${p.path}`} aria-label={`${p.name}, ${p.requests.length === 1 ? m('request1') : m('requests', { n: p.requests.length })}. ${m('reached', { name: p.name, n: of })}`}
              onClick={() => { const next = part === p.id ? undefined : p.id; if (chosen) go({}); setPart(next); }} onMouseEnter={() => setNear({ part: p.id })} onMouseLeave={() => setNear({})} onFocus={() => setNear({ part: p.id })} onBlur={() => setNear({})}
              className="hy-node flex w-full items-center gap-3 rounded-xl border bg-[var(--at-panel)] px-3 text-left md:absolute" style={{ top: lay.parts.get(p.id), height: lay.tall, borderColor: l ? 'var(--at-accent)' : 'var(--at-line)', opacity: any && !l ? 0.45 : 1 }}>
              <Art name="intake" size={36} eager /><span className="min-w-0"><span className="block truncate text-sm font-semibold">{p.name}</span><span className="block text-xs text-[var(--at-muted)]">{p.requests.length === 1 ? m('request1') : m('requests', { n: p.requests.length })}</span></span></button>; })}</div>
          </section></>}
      </div>
      <div className="mt-4 flex flex-col gap-2">{(['quiet', 'goes', 'frame'] as const).map(k => board[k].length > 0 && <Rest key={k} title={m(k, { n: board[k].length })} actions={board[k]} m={m} name={k} />)}</div>
      <p className="mt-4 text-xs text-[var(--hy-faint)]">{m('sketch', { hash: view.fullHash.slice(0, 7) })} {m('nameFrom')}</p>
    </div></div>
    {chosen && <Proof key={chosen.id} {...{ m, does, sourceLink, simple }} job={chosen} onClose={() => { choose(); requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-job="${chosen.id}"]`)?.focus()); }} onCall={(entry, journey) => go({ action: chosen.id, entry, journey })} />}
  </div>;
}

/** What is not drawn, counted and named: nothing of the screen is lost. */
function Rest({ title, actions, m, name }: { title: string; actions: ScreenAction[]; m: M; name: string }) {
  const names = [...new Set(actions.map(labelOf).filter((x): x is string => !!x))], loose = actions.filter(a => !labelOf(a)).length;
  return <details className="rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-2 text-[13px]" data-rest={name}><summary className="cursor-pointer text-[var(--at-muted)] hover:text-[var(--at-text)]">{title}</summary>
    <div className="mt-2 flex flex-wrap gap-1.5">{names.map(n => <Badge key={n}>{n}</Badge>)}{loose > 0 && <span className="py-1 text-xs text-[var(--hy-faint)]">{m('unnamed', { n: loose })}</span>}</div></details>;
}

const WHEN = { onClick: 'why_onClick', onFinish: 'why_onFinish', onSubmit: 'why_onFinish', onConfirm: 'why_onConfirm', onOk: 'why_onConfirm', onChange: 'why_onChange' } as const;
/** One job: when it runs, what it asks, and the way into the journey of each request. */
function Proof({ m, does, job, sourceLink, simple, onClose, onCall }: { m: M; does: Does; job: Job; sourceLink?: SourceLink; simple: boolean; onClose: () => void; onCall: (entry: string, journey?: string) => void }) {
  const shut = useRef(onClose), a = job.action;
  useEffect(() => { shut.current = onClose; });
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !(e.target instanceof Element && e.target.closest('select, [role=menu], [role=listbox], [role=dialog]'))) shut.current(); }; document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc); }, []);
  const why = job.kind === 'auto' ? m('why_auto') : a.kind === 'navigation' ? m('why_navigation') : a.event in WHEN ? m(WHEN[a.event as keyof typeof WHEN]) : m('why_other', { event: a.event });
  const line = (file: string, n: number, name?: string) => { const url = sourceLink?.(file, n), short = `${file.split('/').slice(-2).join('/')}:${n}`; return <span className="flex min-w-0 items-baseline gap-2 text-xs">{name && <b className="shrink-0 font-medium">{name}</b>}{url ? <a href={url} target="_blank" rel="noopener noreferrer" title={file} className="hy-mono inline-flex min-w-0 items-center gap-1 text-[var(--at-link)] hover:underline"><span className="truncate">{short}</span><ExternalLink size={11} aria-label={m('source')} className="shrink-0" /></a> : <span className="hy-mono min-w-0 truncate text-[var(--at-muted)]" title={file}>{short}</span>}</span>; };
  return <aside aria-label={nameOf(job, does)} data-proof className="absolute inset-y-3 right-3 z-20 flex w-[340px] max-w-[calc(100%-24px)] flex-col overflow-hidden rounded-[var(--at-radius-card)] border border-[var(--at-line)] lg:relative lg:inset-auto lg:m-3 lg:ml-0 lg:shrink-0" style={{ background: 'var(--at-panel-2)' }}>
    <button type="button" onClick={onClose} aria-label={m('close')} className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-md text-[var(--at-muted)] hover:text-[var(--at-text)]"><X size={17} aria-hidden /></button>
    <div className="min-h-0 flex-1 overflow-y-auto p-5"><h2 className="pr-8 text-lg font-semibold leading-6">{nameOf(job, does)}</h2><p className="mt-1.5 text-[13px] text-[var(--at-muted)]">{why} {job.ids.length > 1 && m('places', { n: job.ids.length })}</p>
      <ul className="mt-4 space-y-3">{job.calls.map(c => <li key={c.id} className="rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] p-3" data-call={c.id}>
        <p className="text-sm font-semibold">{does(askedBy([c]))}</p>
        {c.target ? <div className="mt-2.5 flex flex-wrap gap-2"><Action size="s" kind="main" onClick={() => onCall(c.id, TO_DATA)} data-walk><Footprints size={15} aria-hidden />{m('walk')}</Action>{!simple && <Action size="s" onClick={() => onCall(c.id)} data-whole>{m('whole')}</Action>}</div> : <Open m={m} c={c} onCall={onCall} />}
        <details className="mt-2.5 text-[13px]" data-lines-of-code><summary className="cursor-pointer text-[var(--at-muted)] hover:text-[var(--at-text)]">{m('evidence')}</summary><p className="hy-mono mt-2 break-all text-xs"><b>{c.method}</b> {c.endpoint}</p>
          <ol className="mt-2 space-y-1.5"><li>{line(a.file, a.line)}</li>{c.steps.map((s, i) => <li key={i}>{line(s.file, s.line, s.name)}</li>)}</ol>
          {c.target && c.agreement !== 'agrees' && <p className="mt-2 text-xs text-[var(--at-muted)]">{m('unverified')}</p>}</details></li>)}</ul></div></aside>;
}
/** A request no single route was found for: the ones it could be, to look at, never as an answer. */
const Open = ({ m, c, onCall }: { m: M; c: ScreenCall; onCall: (entry: string, journey?: string) => void }) => <div className="mt-2 text-[13px]" data-open-end><p className="text-[var(--at-warn)]">{m(c.choices?.length ? 'guess' : 'lost')}</p>
  {!!c.choices?.length && <div className="mt-2 flex flex-wrap gap-1.5">{c.choices.map(x => <Action key={x.label} size="s" onClick={() => onCall(`${c.id}~${x.container}:${x.entry}`)}>{x.label}</Action>)}</div>}
  {!c.choices?.length && !!c.candidates?.length && <p className="mt-1 break-words text-xs text-[var(--at-muted)]">{m('candidates', { list: c.candidates.join(' · ') })}</p>}</div>;

const NONE: Feature[] = [];
/** Where a journey starts from: what a person does and where, the request itself kept for whoever asks for it. */
export function PickPilot({ catalog, onPick, onBrowseScreens, onBrowseEndpoints }: { catalog: FeatureCatalog; onPick: (f: Feature) => void; onBrowseScreens?: () => void; onBrowseEndpoints?: () => void }) {
  const m = useMessages(SCREENS), simple = useSimple(), ready = catalog.status === 'ready', features = ready ? catalog.features : NONE, notes = useJourneyNotes(ready ? catalog.hash : undefined), does = useDoes(m, notes);
  const [query, setQuery_] = useState(''), [limit, setLimit] = useState(30), setQuery = (q: string) => { setQuery_(q); setLimit(30); };
  const suffix = useMemo(() => titleSuffixes(features, notes), [features, notes]), suggested = useMemo(() => suggestFeatures(features, 6), [features]);
  const words = (f: Feature, more = true) => {
    const screen = f.screen ? humanize(f.screen.name) : '', what = does([{ verb: f.verb, what: f.resource, method: f.entry.method, path: f.entry.path }]), label = f.action && labelOf({ ...f.action, kind: 'action' });
    return { what: more && suffix.get(f.id) ? `${what} (${suffix.get(f.id)})` : what, main: f.trigger === 'request' ? what : f.trigger === 'open' ? m('openPage', { screen }) : f.trigger === 'navigation' ? m('leavePage', { screen }) : label ? m('inPage', { label: `“${label}”`, screen }) : m('eventPage', { event: humanize((f.action?.name ?? '').replace(/^on/, '')).toLowerCase(), screen }) };
  };
  const { total, found } = searchFeatures(features, query, f => { const w = words(f); return `${w.main} ${w.what}`; }), asked = !!query.trim(), list = asked ? found.slice(0, limit) : suggested;
  const note = (text: ReactNode) => <p role="status" className="mt-8 text-sm text-[var(--at-muted)]">{text}</p>;
  return <HybridRegion className="h-full min-h-0 overflow-y-auto" data-pick-pilot={catalog.status}><div className="mx-auto max-w-[1080px] px-6 py-8">
    <h1 className="!text-[26px] !leading-9">{m('pickTitle')}</h1><p className="mt-1.5 max-w-2xl text-sm text-[var(--at-muted)]">{m('pickLead')}</p>
    {!ready ? note(m(catalog.status === 'loading' ? 'pickWait' : 'pickOff')) : !features.length ? note(m('pickEmpty')) : <>
      <div className="mt-5"><Field label={m('pickSearch')} value={query} onChange={setQuery} /></div>
      <h2 className="mt-6 text-[15px] font-semibold" aria-live="polite">{asked ? m('found', { n: total }) : m('start')}{asked && total > list.length && <span className="ml-2 text-xs font-normal text-[var(--at-muted)]">{m('shown', { shown: list.length, n: total })}</span>}</h2>
      {asked && !total && note(m('pickNone'))}
      <ul className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">{list.map(f => { const w = words(f, asked), request = `${f.entry.method} ${f.entry.path}`; return <li key={f.id}><button type="button" onClick={() => onPick(f)} title={request} data-feature={f.id} className="hy-choice flex h-full w-full flex-col rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)] p-4 text-left">
        <span aria-hidden className="flex w-full items-center gap-2">{f.trigger !== 'request' && <><Art name={f.trigger === 'action' ? 'click' : 'page-open'} size={52} eager /><span className="hy-pipe w-9" /></>}<Art name="backend-api" size={52} eager /><ArrowRight size={17} className="hy-go ml-auto text-[var(--at-link)]" /></span>
        <span className="mt-3 line-clamp-2 text-[15px] font-semibold leading-snug">{w.main}</span><span className="mt-1 line-clamp-2 text-[13px] text-[var(--at-muted)]">{f.trigger === 'request' ? m('onServer') : w.what}</span>
        {!simple && <span className="hy-mono mt-1.5 truncate text-[11px] text-[var(--hy-faint)]">{request}</span>}</button></li>; })}</ul>
      {asked && total > list.length && <Action className="mt-3" size="s" onClick={() => setLimit(limit + 30)}>{m('more', { n: Math.min(30, total - list.length) })}</Action>}
      <div className="mt-6 flex flex-wrap items-center gap-3">{onBrowseScreens && catalog.screens > 0 && <button type="button" onClick={onBrowseScreens} data-see-screens className="hy-choice flex items-center gap-3 rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] px-4 py-2.5 text-left"><Art name="web-app" size={40} eager /><span><span className="block text-sm font-semibold">{m('seeAll')}</span><span className="block text-xs text-[var(--at-muted)]">{m('seeAllH', { n: catalog.screens })}</span></span><ArrowRight size={16} aria-hidden className="hy-go ml-2 text-[var(--at-link)]" /></button>}
        {onBrowseEndpoints && catalog.endpoints > 0 && <Action size="s" kind="quiet" onClick={onBrowseEndpoints}>{m('endpoints', { n: catalog.endpoints })}</Action>}</div>
      <p className="mt-5 text-xs text-[var(--hy-faint)]">{catalog.hash ? m('from', { hash: catalog.hash.slice(0, 7) }) : m('from0')}</p></>}
  </div></HybridRegion>;
}
