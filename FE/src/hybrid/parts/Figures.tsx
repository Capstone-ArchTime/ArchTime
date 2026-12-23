import type { ReactNode } from 'react';
import { Link2, Link2Off, PencilLine } from 'lucide-react';
import { useMessages } from '@/i18n/define';
import type { Counts } from '../lib/changes';
import { HY } from '../words';

const Pill = ({ tone, title, children, name }: { tone: 'success' | 'danger' | 'warn' | 'plain'; title?: string; children: ReactNode; name: string }) => <span title={title} data-figure={name} className="inline-flex items-center gap-1.5 md:whitespace-nowrap rounded-lg px-2.5 py-1 text-[13px] font-medium"
  style={tone === 'plain' ? { border: '1px dashed var(--at-line-strong)', color: 'var(--at-text)' } : { background: `var(--hy-${tone}-soft)`, color: `var(--at-${tone})` }}>{children}</span>;

/**
 * What a comparison counts, one figure each: what came, what went, and (when asked for, or when nothing else did) what
 * changed inside. A tie to a service that is no longer drawn is not among the things removed: it has its own words, and
 * says when the code still uses the service.
 */
export default function Figures({ counts, used, inside }: { counts: Counts; used: number; inside: boolean }) {
  const m = useMessages(HY), { parts, around, links } = counts;
  // Links are told when no part came or went; otherwise most of them only came along with one.
  const byLinks = !parts.added && !parts.removed, big = (n: string) => <b className="text-[15px] font-bold tabular-nums">{n}</b>;
  return <span className="flex flex-wrap items-center gap-2">
    {parts.added > 0 && <Pill tone="success" name="added">{big(`+${parts.added}`)} {m('uParts', { count: parts.added })}</Pill>}
    {parts.removed > 0 && <Pill tone="danger" name="removed">{big(`−${parts.removed}`)} {m('uParts', { count: parts.removed })}</Pill>}
    {byLinks && links.added > 0 && <Pill tone="success" name="links-added">{big(`+${links.added}`)} {m('uLinks', { count: links.added })}</Pill>}
    {byLinks && links.removed > 0 && <Pill tone="danger" name="links-removed">{big(`−${links.removed}`)} {m('uLinks', { count: links.removed })}</Pill>}
    {inside && parts.modified + (parts.modified ? 0 : links.modified) > 0 && <Pill tone="warn" name="modified"><PencilLine size={13} aria-hidden />{m(parts.modified ? 'uPartsInside' : 'uLinksInside', { count: parts.modified || links.modified })}</Pill>}
    {around.added > 0 && <Pill tone="plain" name="tie-new"><Link2 size={14} aria-hidden />{m('tieNew', { count: around.added })}</Pill>}
    {around.removed > 0 && <Pill tone="plain" name="tie-gone" title={m('tieHelp')}><Link2Off size={14} aria-hidden />{m('tieGone', { count: around.removed })}{used > 0 && <span className="font-normal text-[var(--at-muted)]">· {m('tieUsed', { count: used })}</span>}</Pill>}
  </span>;
}
