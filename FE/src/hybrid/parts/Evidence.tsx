import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import { sourceUrl } from '@/features/architecture/navigation';
import type { Row } from '@/features/c4/compare';
import type { C4Relationship } from '@/features/c4/types';
import { compareHref } from '@/features/compare-link';
import { useMessages } from '@/i18n/define';
import { formatDate } from '@/i18n/format';
import type { Hybrid } from '../data/useHybrid';
import type { Frame } from '../data/usePair';
import { Action, Badge } from '../ds/ui';
import { isComponent, sameName, unplaced, type ChangeItem } from '../lib/changes';
import Art from '../assets/Art';
import { artOf } from '../assets/registry';
import { TONE } from '../ds/NodeCard';
import { HY } from '../words';
import { LinkEvidence } from './Inspector';

/** Where the panel stands: over the one drawing, or, with the two moments side by side, next to or under them so that both stay in sight. */
export type Dock = 'beside' | 'below' | undefined;
const PLACE = { over: 'absolute bottom-3 right-3 top-3 z-20 w-[352px] max-w-[calc(100%-24px)]', beside: 'absolute inset-y-3 left-0 right-3', below: 'absolute inset-x-3 bottom-3 top-0' };
function Aside({ label, dock, onClose, children, foot, close }: { label: string; dock: Dock; onClose: () => void; children: ReactNode; foot?: ReactNode; close: string }) {
  const box = useRef<HTMLElement>(null), shut = useRef(onClose);
  useEffect(() => { shut.current = onClose; });
  // Escape puts it away from wherever the reader is on the page, as on the journey. A menu or a list that is open has it first.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      const at = e.target instanceof Element ? e.target : null;
      if (e.key !== 'Escape' || e.defaultPrevented || at?.closest('select, [role=menu], [role=listbox], [role=dialog]')) return;
      if (box.current?.contains(at)) document.querySelector<HTMLElement>('[data-evidence-open], [data-list-open]')?.focus();
      shut.current();
    };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, []);
  return <aside ref={box} aria-label={label} className={`hy-panel flex flex-col overflow-hidden ${PLACE[dock ?? 'over']}`} data-dock={dock ?? 'over'} style={{ background: 'var(--at-panel-2)' }} data-proof data-keep-clear>
  <button type="button" onClick={onClose} aria-label={close} className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-md text-[var(--at-muted)] hover:text-[var(--at-text)]"><X size={17} aria-hidden /></button>
  <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>{foot && <div className="border-t border-[var(--at-line)] p-3">{foot}</div>}
</aside>;
}

/** A part on the architecture map, at the moment it is in. */
const partHref = (id: string, snapshotId: string, level: string, part: string) => `/workspace/${encodeURIComponent(id)}?${new URLSearchParams(level ? { c4: 'components', container: level, component: part } : { c4: 'containers', component: part })}#${new URLSearchParams({ project: id, snapshot: snapshotId })}`;
const NAMED = ['members', 'evidence', 'label', 'type', 'technology', 'provides', 'requires', 'calls', 'role', 'basis', 'name'] as const;
/** What compareC4 found different in a row that is on both sides: each field, before and after. */
function Fields({ row }: { row: Row }) {
  const m = useMessages(HY);
  const known = NAMED.flatMap(k => row.fields.filter(f => f.key === k && k !== 'members')), rest = row.fields.filter(f => f.key !== 'members' && !known.includes(f)).length;
  if (!known.length && !rest) return null;
  return <dl className="mt-4 space-y-2.5 text-[13px]" data-fields>{known.map(f => <div key={f.key}><dt className="text-xs text-[var(--hy-faint)]">{m(`f_${f.key as (typeof NAMED)[number]}`)}</dt>
    {f.before.length <= 1 && f.after.length <= 1 ? <dd className="hy-mono text-xs">{f.before[0] || '—'} → {f.after[0] || '—'}</dd> : <dd className="hy-mono space-y-0.5 text-xs">{f.after.slice(0, 4).map(v => <span key={`+${v}`} className="block truncate" title={v}><b className="text-[var(--at-success)]">+</b> {v}</span>)}{f.before.slice(0, 4).map(v => <span key={`-${v}`} className="block truncate" title={v}><b className="text-[var(--at-danger)]">−</b> {v}</span>)}{f.after.length + f.before.length > 8 && <span className="block text-[var(--hy-faint)]">…</span>}</dd>}</div>)}
    {rest > 0 && <p className="text-xs text-[var(--hy-faint)]">{m('f_more', { n: rest })}</p>}</dl>;
}

const Ends = ({ from, to, change }: { from: Row; to: Row; change: ChangeItem['change'] }) => <div className="mt-4" data-ends>{[from, to].map((r, i) => <div key={r.id}>{i > 0 && <span aria-hidden className="ml-[26px] block h-4 border-l-2" style={{ borderColor: TONE[change], borderStyle: change === 'added' ? 'solid' : 'dashed' }} />}
  <p className="flex items-center gap-2.5 rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-1.5 text-sm font-medium"><Art name={artOf((r.after ?? r.before) as Parameters<typeof artOf>[0])} size={30} eager /><span className="min-w-0 truncate" title={r.name}>{r.name}</span></p></div>)}</div>;

/** What one change rests on: the files of a part, the lines of code of a link. Everything here is of the frame drawn: its two commits, its rows. */
export function ChangeEvidence({ h, frame, item, dock, onClose, expert }: { h: Hybrid; frame: Frame; item: ChangeItem; dock: Dock; onClose: () => void; expert: boolean }) {
  const m = useMessages(HY);
  const { a, b, pair, level } = frame, { row } = item, side = row.after ? b : a, isPart = row.type === 'node', it = row.after ?? row.before;
  const files = row.fields.find(f => f.key === 'members'), twin = sameName(pair, row), loose = item.reading === 'far' ? unplaced(pair.b, row.before!.id) : 0;
  const byRow = new Map(pair.diff.rows.map(r => [r.id, r]));
  // A part is shown with the strongest link it came or went with.
  const tie = isPart ? pair.diff.links.filter(l => (l.source === row.id || l.target === row.id) && byRow.get(l.id)!.change !== 'same').sort((x, y) => y.evidenceCount - x.evidenceCount)[0] : undefined;
  const list = (paths: string[], mark: '+' | '−', commit: string) => paths.length > 0 && <ul className="space-y-1">{paths.slice(0, 7).map(p => { const url = h.repo && !h.sample ? sourceUrl(h.repo.url, commit, p) : null, short = p.split('/').slice(-2).join('/'); return <li key={p} className="hy-mono flex gap-2 text-xs"><span style={{ color: mark === '+' ? 'var(--at-success)' : 'var(--at-danger)' }}>{mark}</span><span className="min-w-0 truncate" title={p}>{url ? <a href={url} target="_blank" rel="noreferrer" className="text-[var(--at-text)] underline decoration-[var(--at-line-strong)] underline-offset-2">{short}</a> : short}</span></li>; })}{paths.length > 7 && <li className="text-xs text-[var(--hy-faint)]">{m('moreFiles', { n: paths.length - 7 })}</li>}</ul>;
  // A link that went is read at the earlier commit, one that came at the later, one on both sides at both.
  const lines = (r: Row) => (r.change === 'modified' ? (['before', 'after'] as const) : [r.after ? 'after' as const : 'before' as const]).map(at => { const s = at === 'after' ? b : a, l = r[at] as C4Relationship; return <div key={at} data-lines={at} className="mb-4">
    {r.change === 'modified' && <p className="mb-2 text-xs font-medium text-[var(--at-muted)]">{m(at === 'before' ? 'sideA' : 'sideB')} · {formatDate(s.date)} · {m('evidenceN', { count: l.evidenceCount })}</p>}<LinkEvidence h={h} wire={{ rel: l }} snapshotId={s.id} commit={s.fullHash ?? s.hash} limit={isPart || r.change === 'modified' ? 3 : 6} /></div>; });
  return <Aside label={m('evidence')} close={m('close')} dock={dock} onClose={onClose} foot={!h.sample && <div className="flex gap-2">{isPart && <Action className="flex-1" size="s" to={partHref(h.id, side.id, level, it!.id)} data-on-map>{m('onMap')}<ArrowUpRight size={14} aria-hidden /></Action>}
    {expert && <Action className="flex-1" size="s" to={compareHref(h.id, { view: 'c4', look: 'technical', base: a.id, target: b.id, level })}>{m('openNow')}<ArrowUpRight size={14} aria-hidden /></Action>}</div>}>
    <h2 className="pr-8 text-lg font-semibold leading-6">{m(`r_${item.reading}`, { name: row.name })}</h2>
    {(item.names || item.reading === 'new' || item.reading === 'regrouped') && <p className="mt-2 text-[13px] text-[var(--at-muted)]">{item.names ? m('fromNames', { names: item.names.join(', ') }) : m(item.reading === 'regrouped' ? 'regroupedHelp' : isComponent(it) ? 'newMaybe' : 'newApp')}</p>}
    {twin && <p className="mt-2 text-[13px] text-[var(--at-muted)]" data-same-name>{m('sameName', { name: row.name, shared: twin.shared, total: twin.total })}</p>}
    {loose > 0 && <p className="mt-2 text-[13px] text-[var(--at-muted)]" data-unplaced>{m('unplaced', { n: loose })}</p>}
    <p className="mt-3 text-xs text-[var(--hy-faint)]" data-proof-commit={side.hash}>{expert && <span className="hy-mono">{side.hash} · </span>}{formatDate(side.date)}</p>
    {isPart && files && <div className="mt-4 space-y-3">{list(files.after, '+', b.fullHash ?? b.hash)}{list(files.before, '−', a.fullHash ?? a.hash)}</div>}
    {item.change === 'modified' && <Fields row={row} />}
    {/* The two ends at full size: read here also when they stand far apart on the drawing. */}
    {!isPart && (() => { const l = pair.diff.links.find(x => x.id === row.id); return l && <Ends from={byRow.get(l.source)!} to={byRow.get(l.target)!} change={item.change} />; })()}
    {!isPart && <div className="mt-4">{lines(row)}</div>}
    {tie && <div className="mt-5"><p className="mb-2 text-[13px] font-medium">{byRow.get(tie.id)!.name}</p>{lines(byRow.get(tie.id)!)}</div>}
    <section className="mt-5 border-t border-[var(--at-line)] pt-4"><h3 className="mb-2 text-xs font-medium text-[var(--hy-faint)]" style={{ letterSpacing: 0 }}>{m('commitDetails')}</h3>{[a, b].map(s => <p key={s.id} className="mt-1.5 text-[13px]"><span className="text-xs text-[var(--at-muted)]">{expert ? <code className="hy-mono">{s.hash}</code> : formatDate(s.date)}</span> <span className="line-clamp-2">{s.title.split('\n')[0]}</span></p>)}</section>
  </Aside>;
}

/** Every change of the frame, by what happened: what the sentence over the drawing adds up. */
export function ChangeList({ frame, items, onPick, onClose, h, expert, dock, first }: { h: Hybrid; frame: Frame; items: readonly ChangeItem[]; dock: Dock; /** The kind it opens on; none, all of them. */ first?: ChangeItem['change']; onPick: (item: ChangeItem) => void; onClose: () => void; expert: boolean }) {
  const m = useMessages(HY), [only, setOnly] = useState(first), [whole, setWhole] = useState(false), most = whole ? Infinity : expert ? 60 : 24;
  const groups = [['cAdded', 'success', 'added'], ['cGone', 'danger', 'removed'], ['cInside', 'warn', 'modified']] as const;
  return <Aside label={m('allChanges')} close={m('close')} dock={dock} onClose={onClose} foot={!h.sample && <Action className="w-full" size="s" to={compareHref(h.id, { view: 'c4', look: 'technical', base: frame.a.id, target: frame.b.id, level: frame.level })}>{m('openNow')}<ArrowUpRight size={14} aria-hidden /></Action>}>
    <h2 className="pr-8 text-lg font-semibold leading-6">{m('allChanges')}</h2><p className="mt-1 text-[13px] text-[var(--at-muted)]">{m('span', { from: formatDate(frame.a.date), to: formatDate(frame.b.date) })}</p>
    {!items.length && <p className="mt-4 text-[13px]">{m('noneHelp')}</p>}
    {/* One kind at a time: what went is not at the end of a long list of what came. */}
    {items.length > 0 && <div role="group" aria-label={m('allChanges')} className="mt-3 flex flex-wrap gap-1.5">{groups.map(([word, , change]) => { const of = items.filter(i => i.change === change).length; return of > 0 && <button key={change} type="button" aria-pressed={only === change} onClick={() => setOnly(only === change ? undefined : change)} className={`h-8 rounded-lg border px-2.5 text-[13px] ${only === change ? 'border-[var(--at-accent)] bg-[var(--hy-accent-soft)] font-medium text-[var(--at-link)]' : 'border-[var(--at-overlay-edge)] text-[var(--at-muted)] hover:text-[var(--at-text)]'}`} data-only={change}>{m(word)} {of}</button>; })}</div>}
    {groups.filter(([, , change]) => !only || only === change).map(([word, tone, change]) => { const list = items.filter(i => i.change === change && (whole || only || expert || i.row.type === 'node' || change !== 'modified')), of = items.filter(i => i.change === change).length; return of > 0 && <section key={change} className="mt-4" data-kind={change}><h3 style={{ letterSpacing: 0 }}><Badge tone={tone}>{m(word)} · {of}</Badge></h3>
      <ul className="-mx-2 mt-1.5">{list.slice(0, most).map(i => <li key={i.row.id}><button type="button" onClick={() => onPick(i)} className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-[var(--at-hover)]"><span className="min-w-0 flex-1">{i.row.name}</span></button></li>)}{of > Math.min(list.length, most) && <li><button type="button" onClick={() => setWhole(true)} className="rounded-lg px-2 py-1.5 text-[13px] font-medium text-[var(--at-link)] hover:underline" data-rest>{m('restOf', { count: of - Math.min(list.length, most) })}</button></li>}</ul></section>; })}
  </Aside>;
}
