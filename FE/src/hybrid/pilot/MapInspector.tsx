import { useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, ChevronRight, ExternalLink, X } from 'lucide-react';
import { describe, type Responsibility } from '@/features/c4/responsibility';
import { sourceUrl } from '@/features/architecture/navigation';
import type { C4Component, C4Element, ComponentView, ContainerView } from '@/features/c4/types';
import Art from '../assets/Art';
import { artOf } from '../assets/registry';
import { useAnswer, type Ask } from '../data/useAnswer';
import type { Hybrid } from '../data/useHybrid';
import { Action } from '../ds/ui';
import type { Card, Drawing, Wire } from '../lib/drawing';
import { roleOf } from '../lib/role';
import { findIn, isAsked, type CodeLine, type Point, type Trip } from '../lib/trip';
import { Basis, LinkEvidence, Source } from '../parts/Inspector';
import type { MapWords } from './MapPilot';

const Part = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => <section className="mt-5"><h3 className="mb-1.5 !text-[13px] font-semibold !leading-5" style={{ letterSpacing: 0 }} title={hint}>{title}</h3>{children}</section>;

/** A line of code of the snapshot, opened where the repository is kept. */
export function Line({ m, at, commit, repo }: { m: MapWords; at: CodeLine; commit: string; repo?: string }) {
  const short = `${at.file.split('/').slice(-1)[0]}:${at.line}`, url = repo ? sourceUrl(repo, commit, at.file, at.line) : null;
  return <div className="mt-1.5 text-[13px] leading-5" data-line={at.what}><span className="text-[var(--at-muted)]">{m(`ln_${at.what}`)} </span>
    {url ? <a href={url} target="_blank" rel="noreferrer" title={at.file} aria-label={m('viewSource', { file: short })} className="hy-mono text-xs text-[var(--at-link)] [overflow-wrap:anywhere] hover:underline">{short}<ExternalLink size={11} aria-hidden className="ml-1 inline" /></a> : <span className="hy-mono text-xs [overflow-wrap:anywhere]" title={at.file}>{short}</span>}
    {at.code && <code className="hy-mono mt-1 block truncate rounded bg-[var(--hy-well)] px-2 py-1 text-xs text-[var(--at-muted)]" title={at.code}>{at.code.trim()}</code>}</div>;
}

const SAY: Partial<Record<CodeLine['what'], string>> = { read: 'say_read', write: 'say_write', use: 'say_use', out: 'say_out', unresolved: 'say_unresolved' };
/** What a step does, in one sentence: the call or the access the analysis recorded, by the names in the code. */
const sayOf = (m: MapWords, p: Point, simple: boolean) => {
  // Simple leaves the class to the file named under it: `execute` calls `findInProject`.
  const name = (n: string) => (simple && /^[\w$]+\.[\w$]+$/.test(n) ? n.split('.')[1] : n);
  return p.calls ? m('say_calls', { name: name(p.name), next: name(p.calls.name), line: p.calls.line }) : m((SAY[p.lines[0]?.what] ?? 'say_written') as 'say_written', { name: name(p.name) });
};

/** The steps of one stop in this part. The one whose evidence was opened comes first. */
function Points({ m, points, pick, commit, repo, simple }: { m: MapWords; points: Point[]; pick?: Trip['pick']; commit: string; repo?: string; simple: boolean }) {
  const mine = pick && points.find(p => isAsked(p, pick)), order = mine ? [mine, ...points.filter(p => p !== mine)] : points;
  const said = (list: Point[], l?: CodeLine) => !!l && list.some(q => q.lines[0]?.file === l.file && q.lines[0].line === l.line);
  return <>{order.map((p, k) => { const lines = simple ? p.lines.slice(0, 1).filter(l => !said(order.slice(0, k), l)) : p.lines; if (simple && k > 0 && !lines.length) return null;
    return <div key={k} className={k ? 'mt-2 border-t border-[var(--at-line)] pt-2' : ''} data-point={p.node} data-picked={p === mine || undefined}>
      {p === mine && order.length > 1 && <p className="mt-1 text-xs font-medium text-[var(--at-link)]">{m('picked')}</p>}
      <p className="mt-1 text-[13px] leading-5 [overflow-wrap:anywhere]" title={p.name} data-says-step>{sayOf(m, p, simple)}</p>
      {lines.map((l, x) => <Line key={x} m={m} at={l} commit={commit} repo={repo} />)}{!p.lines.length && <p className="mt-1 text-[13px] text-[var(--at-muted)]">{m('noLine')}</p>}</div>; })}</>;
}

/**
 * A part of the map, beside it: first the journey's own lines of code in it, then what it does, what is inside and what
 * it is tied to; or one relation with the code it was seen in. Simple keeps to words, Expert adds files and bases.
 */
export default function MapInspector({ m, h, drawing, view, card, wire, profile, reading, snapshotId, commit, simple, trip, words, partsOf, onSelect, onWire, onPeek, onOpen, onStop, onFiles, onClose }: {
  m: MapWords; h: Pick<Hybrid, 'id' | 'sample' | 'source' | 'repo'>; drawing: Drawing; view: ContainerView | ComponentView; card?: Card; wire?: Wire; profile?: Responsibility; /** What the parts do is still being read: "not clear" would say too much. */ reading?: boolean; snapshotId: string; commit: string; simple: boolean;
  trip?: Trip; /** What sets the part apart from others of its kind. */ words?: string[]; partsOf: (container: string) => Ask<ComponentView>; /** A relation of the list is under the pointer, or in focus. */ onPeek: (id: string | undefined) => void;
  onSelect: (id: string) => void; onWire: (id: string) => void; onOpen: (card: Pick<Card, 'drill' | 'group'>) => void; onStop: (at: number) => void; onFiles?: () => void; onClose: () => void;
}) {
  const vi = m.language === 'vi', n = card?.node, part = n && 'members' in n ? n as C4Component : undefined, element = n && !part ? n as C4Element : undefined, members = card?.group;
  const [all, setAll] = useState<string>();
  // What is inside an application, said before going in: read when it is chosen, so going in is at once.
  const drill = element?.drillable && !('container' in view && view.container.id === element.id) ? element.id : undefined;
  const inside = useAnswer(partsOf(drill ?? ''));
  // Every relation of the view, also those the drawing leaves out: a list that says "used by" must not be shorter than it is.
  const named = new Map([...drawing.cards, ...drawing.cards.flatMap(c => c.group ?? [])].map(c => [c.id, c])), nodes = [...('elements' in view ? view.elements : [...view.components, ...view.neighbors])];
  const lines = view.relationships.map(r => ({ id: r.id, source: r.source, target: r.target, label: r.label, weight: r.evidenceCount })), pictureOf = (id: string) => { const x = nodes.find(x => x.id === id); return x && 'kind' in x ? artOf(x) : 'component'; }, nameOf = (id: string) => nodes.find(x => x.id === id)?.name ?? id;
  const ties = (dir: 'source' | 'target') => {
    const list = lines.filter(w => w[dir] === card?.id).sort((a, b) => b.weight - a.weight), top = list.slice(0, simple ? 6 : 14);
    return list.length > 0 && <Part title={m(dir === 'source' ? 'ties' : 'tiedBy')}><ul className="-mx-2">{top.map(w => { const o = w[dir === 'source' ? 'target' : 'source']; return <li key={w.id}><button type="button" onClick={() => { onPeek(undefined); onWire(w.id); }} onPointerEnter={() => onPeek(w.id)} onPointerLeave={() => onPeek(undefined)} onFocus={() => onPeek(w.id)} onBlur={() => onPeek(undefined)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left hover:bg-[var(--at-hover)]" data-tie><Art name={named.get(o)?.art ?? pictureOf(o)} size={26} eager /><span className="min-w-0 flex-1 truncate text-[13px]">{nameOf(o)}</span>{!simple && <span className="hy-mono shrink-0 text-xs text-[var(--at-muted)]">{w.label}</span>}</button></li>; })}</ul>
      {list.length > top.length && <p className="text-xs text-[var(--at-muted)]">{m('more', { n: list.length - top.length })}</p>}</Part>;
  };
  // What is looked at, when it is here; and the other steps at this part.
  const at = card && trip ? (points: Point[]) => points.filter(p => findIn(view, p).id === card.id) : () => [], looked = trip && (trip.side ?? trip.stops[trip.at]), now = looked ? at(looked.points) : [];
  const mine = trip ? trip.stops.flatMap((s, i) => { const points = at(s.points); return points.length && (trip.side || i !== trip.at) ? [{ s, i, points }] : []; }) : [], onWay = now.length + mine.length > 0;
  const role = part && roleOf(profile), about = profile && profile.basis !== 'UNKNOWN' && <ul className="space-y-1 text-[13px] leading-5 text-[var(--at-muted)]">{describe(profile, vi).slice(0, simple ? 3 : 8).map(t => <li key={t} className="[overflow-wrap:anywhere]">{t}</li>)}</ul>;
  const a = wire && named.get(wire.source), b = wire && named.get(wire.target);
  if (!card && !(wire && a && b)) return null;
  return <aside aria-label={card?.name ?? `${a!.name} → ${b!.name}`} className="hy-panel absolute bottom-3 right-3 top-3 z-20 flex w-[min(352px,calc(100%-24px))] cursor-auto select-text flex-col overflow-hidden max-[1400px]:w-[min(312px,calc(100%-24px))] max-md:left-3 max-md:top-auto max-md:max-h-[58%] max-md:w-auto" style={{ background: 'var(--at-panel-2)' }} onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()} data-inspector={card?.id ?? wire?.id} data-keep-clear>
    <button type="button" onClick={onClose} aria-label={m('close')} title={m('close')} className="absolute right-2.5 top-2.5 z-10 flex h-8 w-8 items-center justify-center rounded-md bg-[var(--at-panel-2)] text-[var(--at-muted)] hover:bg-[var(--at-hover)] hover:text-[var(--at-text)]"><X size={17} aria-hidden /></button>
    <div className="min-h-0 flex-1 overflow-y-auto p-5">
      {card && <>
        <div className="flex items-center gap-3 pr-8"><Art name={card.art} size={64} eager /><div className="min-w-0"><h2 className="!text-[18px] font-semibold !leading-6 [overflow-wrap:anywhere]">{card.name}</h2><p className="mt-0.5 text-[13px] text-[var(--at-muted)]" title={part ? `${m('roleHelp')}${words?.length ? ` ${m('aboutHelp', { list: words.join(', ') })}` : ''}` : undefined} data-role>{part && !profile && reading ? m('roleReading') : role ? [m(`role_${role}`), words?.length ? m('about', { list: words.join(', ') }) : ''].filter(Boolean).join(' · ') : card.sub}</p></div></div>
        {onWay && <section className="mt-4 rounded-xl border border-[var(--at-accent)] bg-[var(--at-panel)] p-3" data-mine={now.length + mine.length}>
          <h3 className="!text-[13px] font-semibold !leading-5 text-[var(--at-link)]" style={{ letterSpacing: 0 }}>{m(!now.length ? 'onWay' : trip!.side ? 'inBranch' : 'inStep')}</h3>
          {now.length > 0 && <div data-step={trip!.side ? 'side' : trip!.at}><p className="text-sm font-medium leading-5">{!trip!.side && <span className="text-[var(--at-muted)]">{m('stepAt', { i: trip!.at + 1 })}. </span>}{looked!.title}</p>
            <Points m={m} points={now} pick={trip!.pick} commit={commit} repo={h.repo?.url} simple={simple} /></div>}
          {now.length > 0 && mine.length > 0 && <h4 className="mt-3 !text-xs font-medium !leading-5 text-[var(--at-muted)]" style={{ letterSpacing: 0 }}>{m('alsoHere')}</h4>}
          {mine.length > 0 && <ol className={now.length ? 'space-y-1' : 'mt-1 space-y-2.5'}>{mine.slice(0, all === 'steps' ? undefined : 3).map(({ s, i, points }) => <li key={i} data-step={i}>
            <button type="button" onClick={() => onStop(i)} className={`text-left leading-5 text-[var(--at-text)] hover:text-[var(--at-link)] ${now.length ? 'text-[13px]' : 'text-sm font-medium'}`}><span className="text-[var(--at-muted)]">{m('stepAt', { i: i + 1 })}.</span> {s.title}</button>
            {/* Of the whole way, each step here with its line. */}
            {!now.length && !trip!.side && trip!.at < 0 && <Points m={m} points={points} commit={commit} repo={h.repo?.url} simple={simple} />}</li>)}</ol>}
          {mine.length > 3 && all !== 'steps' && <button type="button" onClick={() => setAll('steps')} className="mt-2 text-[13px] text-[var(--at-link)] hover:underline">{m('more', { n: mine.length - 3 })}</button>}</section>}
        {element?.description && <p className="mt-4 text-sm leading-6 text-[var(--at-muted)]">{element.description}</p>}
        {/* On a journey, what the part does for others is kept apart from what it does here. */}
        {about && (onWay ? <details className="group mt-4" data-general><summary className="flex cursor-pointer list-none items-center gap-1.5 rounded text-[13px] font-semibold leading-5" title={m('generalHelp')}><ChevronRight size={14} aria-hidden className="text-[var(--at-muted)] transition-transform group-open:rotate-90" />{m('general')}</summary><p className="mb-1.5 mt-1 text-xs leading-5 text-[var(--at-muted)]">{m('generalHelp')}</p>{about}</details>
          : <Part title={m('does')} hint={m('roleHelp')}>{about}</Part>)}
        {drill && <Part title={m('inside')}>{inside.status === 'ready' ? <ul className="space-y-0.5" data-inside={inside.data.components.length}>{inside.data.components.slice(0, simple ? 6 : 12).map(c => <li key={c.id} className="flex items-baseline gap-2 text-[13px] leading-6"><span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-sm bg-[var(--at-accent)]" /><span className="min-w-0 truncate">{c.name}</span></li>)}
          {inside.data.components.length > (simple ? 6 : 12) && <li className="text-xs text-[var(--at-muted)]">{m('more', { n: inside.data.components.length - (simple ? 6 : 12) })}</li>}</ul> : inside.status === 'loading' ? <p className="text-[13px] text-[var(--at-muted)]" role="status">{m('reading')}</p> : null}</Part>}
        {members && <ul className="-mx-2 mt-3">{members.map(c => <li key={c.id}><button type="button" onClick={() => onSelect(c.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--at-hover)]"><Art name={c.art} size={34} eager /><span className="min-w-0 flex-1 text-sm">{c.name}</span></button></li>)}</ul>}
        {!members && ties('source')}{!members && ties('target')}
        {!members && part && lines.some(w => w.source === part.id || w.target === part.id) && <p className="mt-2 text-xs leading-5 text-[var(--at-muted)]">{m('tiesHelp')}</p>}
        {element && element.evidence.length > 0 && !simple && <Part title={m('foundAt')}><div className="space-y-2">{element.evidence.slice(0, 4).map((e, i) => <Source key={i} at={e} commit={commit} repo={h.repo?.url} />)}</div></Part>}
        {part && !simple && <Part title={m('files', { n: part.members.length })}><div className="space-y-1">{part.members.slice(0, 8).map(f => <Source key={f.path} at={{ file: f.path }} commit={commit} repo={h.repo?.url} />)}</div></Part>}
        {n && !simple && <div className="mt-4"><Basis of={n.basis} expert /></div>}
      </>}
      {wire && a && b && <>
        <div className="flex items-center gap-2 pr-8">{[a, b].map((c, i) => <span key={c.id} className="contents">{i > 0 && <ArrowRight size={20} aria-hidden className="shrink-0 text-[var(--at-accent)]" />}<button type="button" onClick={() => onSelect(c.id)} title={c.name}><Art name={c.art} size={56} eager /></button></span>)}</div>
        <h2 className="mt-3 !text-[17px] font-semibold !leading-6">{a.name} <span className="text-[var(--at-accent)]">→</span> {b.name}</h2>
        <p className="mt-1 text-[13px] text-[var(--at-muted)]">{wire.rel.label}</p>
        <div className="mt-2"><Basis of={wire.rel.basis} expert={!simple} /></div>
        {!simple && <p className="mt-2 text-xs text-[var(--at-muted)]">{wire.rel.detection}</p>}
        <Part title={m('foundAt')}><LinkEvidence h={h} wire={wire} snapshotId={snapshotId} commit={commit} limit={all === wire.id ? 200 : simple ? 4 : 10} more={count => all === wire.id ? null : <button type="button" onClick={() => setAll(wire.id)} className="mt-2 text-[13px] text-[var(--at-link)] hover:underline" data-all-evidence>{m('moreEvidence', { n: count })}</button>} /></Part>
      </>}
    </div>
    {(drill || members || onFiles) && <div className="border-t border-[var(--at-line)] p-3">{drill || members ? <Action className="w-full" kind="main" onClick={() => onOpen({ drill, group: members })} data-enter>{m('enter')}<ArrowRight size={16} aria-hidden /></Action> : <Action className="w-full" onClick={onFiles} data-files>{m('allFiles')}<ArrowRight size={16} aria-hidden /></Action>}</div>}
  </aside>;
}
