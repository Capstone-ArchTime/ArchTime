import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowRight, ArrowUpRight, X } from 'lucide-react';
import { sourceUrl } from '@/features/architecture/navigation';
import { folderBasisText, localizeEvidence } from '@/features/c4/localize';
import type { C4Component, C4Element, RelationshipEvidence, SourceRef } from '@/features/c4/types';
import { useMessages } from '@/i18n/define';
import Art from '../assets/Art';
import type { Hybrid } from '../data/useHybrid';
import { Action } from '../ds/ui';
import type { Card, Drawing, Wire } from '../lib/drawing';
import { HY } from '../words';

/** The page in use today that shows the same drawing at the same snapshot. */
export const currentMap = (id: string, snapshotId: string, container?: string) =>
  `/workspace/${encodeURIComponent(id)}?${new URLSearchParams(container ? { c4: 'components', container } : { c4: 'containers' })}#${new URLSearchParams({ project: id, snapshot: snapshotId })}`;

export function Basis({ of, expert }: { of: C4Element['basis']; expert: boolean }) {
  const m = useMessages(HY);
  const color = of === 'FACT' || of === 'USER_CONFIRMED' ? 'var(--at-success)' : of === 'INFERENCE' ? 'var(--hy-front)' : of === 'DEMO' ? 'var(--at-muted)' : 'var(--at-warn)';
  return <span className="inline-flex items-center gap-1.5 text-xs text-[var(--at-muted)]"><span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />{expert && <b className="hy-mono font-medium" style={{ color }}>{of}</b>}{m(`basis${of}`)}</span>;
}

export function Source({ at, commit, repo }: { at: SourceRef; commit: string; repo?: string }) {
  const m = useMessages(HY);
  const url = repo ? sourceUrl(repo, commit, at.file, at.line) : null, short = `${at.file.split('/').slice(-2).join('/')}${at.line ? `:${at.line}` : ''}`;
  return <span className="block min-w-0"><span className="hy-mono block truncate text-xs" title={`${at.file}${at.line ? `:${at.line}` : ''}`}>{url ? <a href={url} target="_blank" rel="noreferrer" aria-label={`${m('viewSource')}: ${short}`} className="text-[var(--at-text)] underline decoration-[var(--at-line-strong)] underline-offset-2 hover:decoration-[var(--at-accent)]">{short}</a> : short}</span>
    {at.code && <code className="hy-mono mt-1 block truncate rounded bg-[var(--hy-well)] px-2 py-1 text-xs text-[var(--at-muted)]" title={at.code}>{at.code}</code>}</span>;
}

/** The server names the commit each piece of evidence was read at. One read at another commit than the drawing's is not shown beside it. */
const sameCommit = (items: readonly RelationshipEvidence[], commit: string) => items.every(e => !e.snapshot || e.snapshot.slice(0, 7) === commit.slice(0, 7));

/** The stored evidence of one link, read for the snapshot shown. */
export function LinkEvidence({ h, wire, snapshotId, commit, limit = 4, more }: { /** Shows the rest here, when the page can. */ more?: (n: number) => ReactNode; h: Pick<Hybrid, 'id' | 'sample' | 'source' | 'repo'>; wire: Pick<Wire, 'rel'>; snapshotId: string; commit: string; limit?: number }) {
  const m = useMessages(HY);
  const key = `${snapshotId}|${wire.rel.id}`;
  const [state, setState] = useState<{ key: string; items?: RelationshipEvidence[]; total?: number }>();
  useEffect(() => {
    const c = new AbortController();
    h.source.getRelationshipEvidence(h.id, wire.rel.id, snapshotId, c.signal).then(r => { if (!c.signal.aborted) setState({ key, items: 'data' in r && (h.sample || sameCommit(r.data, commit)) ? r.data : undefined }); }).catch(() => { if (!c.signal.aborted) setState({ key }); });
    return () => c.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the link and the snapshot
  }, [key]);
  if (state?.key !== key) return <div className="hy-skeleton h-16" role="status" aria-label={m('loading')} />;
  if (!state.items) return <p className="text-[13px] text-[var(--at-muted)]">{m('evFail')}</p>;
  if (!state.items.length) return <p className="text-[13px] text-[var(--at-muted)]">{m('evNone')}</p>;
  const items = localizeEvidence(state.items, m.language), rest = Math.max(wire.rel.evidenceCount, items.length) - Math.min(limit, items.length);
  return <><ol className="space-y-2.5" data-evidence>{items.slice(0, limit).map(e => <li key={e.id} className="border-l-2 border-[var(--at-line-strong)] pl-3">
    <Source at={e.source} commit={commit} repo={h.repo?.url} />{e.endpoint && <span className="hy-mono mt-1 block truncate text-xs text-[var(--at-muted)]">{e.method} {e.endpoint}</span>}</li>)}</ol>
    {rest > 0 && (more?.(rest + Math.min(limit, items.length)) ?? <p className="mt-2 text-xs text-[var(--hy-faint)]">{m('evMore', { n: rest })}</p>)}
    {!h.sample && <p className="mt-3 text-xs text-[var(--hy-faint)]">{m('static')}</p>}</>;
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => <section className="mt-5"><h3 className="mb-2 text-xs font-medium text-[var(--hy-faint)]" style={{ letterSpacing: 0 }}>{title}</h3>{children}</section>;

/** What a part is and what it is tied to; or what a link is and where in the code it was seen. Over the drawing, never in place of it. */
export default function Inspector({ h, drawing, card, wire, snapshotId, commit, expert, container, onSelect, onWire, onOpen, onClose }: {
  h: Hybrid; drawing: Drawing; card?: Card; wire?: Wire; snapshotId: string; commit: string; expert: boolean; container?: string;
  onSelect: (id: string) => void; onWire: (id: string) => void; onOpen?: (card: Card) => void; onClose: () => void;
}) {
  const m = useMessages(HY);
  const byId = new Map(drawing.cards.map(c => [c.id, c]));
  const n = card?.node, members = card?.group, component = n && 'members' in n ? n as C4Component : undefined, element = n && !component ? n as C4Element : undefined;
  // A line to the group stands for the lines to its members.
  const all = drawing.wires.flatMap(w => w.group ?? [w]), named = new Map([...byId, ...drawing.cards.flatMap(c => c.group ?? []).map(c => [c.id, c] as const)]);
  const ties = (dir: 'source' | 'target') => all.filter(w => w[dir] === card?.id).sort((a, b) => b.weight - a.weight);
  const list = (dir: 'source' | 'target', title: string) => {
    const list = ties(dir);
    return list.length > 0 && <Part title={`${title} (${list.length})`}><ul className="-mx-2">{list.slice(0, expert ? 12 : 8).map(w => { const other = named.get(w[dir === 'source' ? 'target' : 'source'])!; return <li key={w.id}>
      <button type="button" onClick={() => onWire(w.id)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--at-panel-2)]"><Art name={other.art} size={26} /><span className="min-w-0 flex-1 truncate text-[13px]">{other.name}</span><span className="hy-mono truncate text-xs text-[var(--hy-faint)]">{expert ? w.weight : w.label.split(/[,/]/)[0].trim()}</span></button></li>; })}</ul></Part>;
  };
  const a = wire && named.get(wire.source), b = wire && named.get(wire.target);
  if (!card && !wire) return null;
  return <aside aria-label={card?.name ?? `${a?.name} → ${b?.name}`} className="hy-panel absolute bottom-3 right-3 top-3 z-20 flex w-[320px] max-[1400px]:w-[296px] max-xl:w-[272px] max-w-[calc(100%-24px)] cursor-auto select-text flex-col overflow-hidden" style={{ background: 'var(--at-panel-2)' }} onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()} data-inspector>
    <button type="button" onClick={onClose} aria-label={m('close')} className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-md text-[var(--at-muted)] hover:text-[var(--at-text)]"><X size={17} aria-hidden /></button>
    <div className="min-h-0 flex-1 overflow-y-auto p-5">
      {members && <><h2 className="pr-8 text-xl font-semibold leading-7">{card!.name}</h2><p className="mt-2 text-[13px] text-[var(--at-muted)]">{m('groupHelp')}</p>
        <ul className="-mx-2 mt-3">{members.map(c => { const links = all.filter(w => w.target === c.id); return <li key={c.id}><button type="button" onClick={() => onSelect(c.id)} className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-[var(--at-hover)]"><Art name={c.art} size={34} eager /><span className="min-w-0 flex-1"><b className="block text-sm font-semibold">{c.name}</b><span className="block text-xs text-[var(--at-muted)]">{c.sub}</span></span>{expert && <span className="hy-mono text-xs text-[var(--hy-faint)]">{links.reduce((n, w) => n + w.weight, 0)}</span>}</button></li>; })}</ul></>}
      {card && n && <>
        <Art name={card.art} size={84} eager />
        <h2 className="mt-2 text-xl font-semibold leading-7">{card.name}</h2>
        <p className={`text-[13px] text-[var(--at-muted)] ${card.mono ? 'hy-mono' : ''}`}>{card.sub}</p>
        {(element?.description || (expert && component?.responsibility)) && <p className="mt-3 text-sm text-[var(--at-muted)]" style={{ display: '-webkit-box', WebkitLineClamp: expert ? 8 : 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{element?.description ?? folderBasisText(component!.responsibility, m.language)}</p>}
        <div className="mt-3"><Basis of={n.basis} expert={expert} /></div>
        {list('source', m('uses'))}{list('target', m('usedBy'))}
        {element && element.evidence.length > 0 && expert && <Part title={m('found')}><div className="space-y-2">{element.evidence.slice(0, 4).map((e, i) => <Source key={i} at={e} commit={commit} repo={h.repo?.url} />)}</div></Part>}
        {component && expert && <Part title={m('files', { count: component.members.length })}><div className="space-y-1">{component.members.slice(0, 8).map(f => <Source key={f.path} at={{ file: f.path }} commit={commit} repo={h.repo?.url} />)}</div></Part>}
      </>}
      {wire && a && b && <>
        <div className="flex items-center gap-2 pr-8"><button type="button" onClick={() => onSelect(a.id)} title={a.name}><Art name={a.art} size={58} eager /></button><ArrowRight size={20} aria-hidden className="text-[var(--at-accent)]" /><button type="button" onClick={() => onSelect(b.id)} title={b.name}><Art name={b.art} size={58} eager /></button></div>
        <h2 className="mt-3 text-lg font-semibold leading-6">{a.name} <span className="text-[var(--at-accent)]">→</span> {b.name}</h2>
        <p className="hy-mono mt-1 text-[13px] text-[var(--at-muted)]">{wire.label}</p>
        <div className="mt-3"><Basis of={wire.rel.basis} expert={expert} /></div>
        {expert && <p className="mt-2 text-xs text-[var(--hy-faint)]">{wire.rel.detection}</p>}
        <Part title={m('evidenceN', { count: wire.rel.evidenceCount })}><LinkEvidence h={h} wire={wire} snapshotId={snapshotId} commit={commit} limit={expert ? 10 : 4} /></Part>
      </>}
    </div>
    {((card?.drill || members) && onOpen || (!h.sample && expert)) && <div className="flex flex-wrap gap-2 border-t border-[var(--at-line)] p-3">
      {card && (card.drill || members) && onOpen && <Action className="flex-1" kind="main" onClick={() => onOpen(card)}>{m(members ? 'apart' : 'goInside')}<ArrowRight size={16} aria-hidden /></Action>}
      {!h.sample && expert && <Action className="flex-1" to={currentMap(h.id, snapshotId, card?.drill ?? container)}>{m('map')}<ArrowUpRight size={15} aria-hidden /></Action>}</div>}
  </aside>;
}
