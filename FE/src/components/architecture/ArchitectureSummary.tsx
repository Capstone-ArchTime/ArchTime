import { useState } from 'react';
import { Button, Modal, Segmented, Tag, Tooltip } from 'antd';
import { ArrowRight, Check, ChevronDown, ChevronUp, CircleHelp, X } from 'lucide-react';
import type { ArchitectureOverview, Criterion, Layer, Level, ScopeResult, Style, StyleResult, ViewSource } from '@/features/architecture/overview';
import { coverageShare, layerFlow, shownStyles } from '@/features/architecture/overview';
import { formatDate } from '@/i18n/format';
import { useMessages } from '@/i18n/define';
import { ARCH_MSG } from './architecture-messages';
import SuitabilityBadge from './SuitabilityBadge';
import { isExperimental } from '@/features/architecture/overview';

// The strip above the diagram that answers, before anything else, "what am I looking at, and what architecture is
// this?" (council feedback CF-02/CF-03; design 07 §2 metadata header). Everything it says comes from the server's
// overview: checklists with evidence, never a made-up confidence number.

const MSG = ARCH_MSG;

type M = ReturnType<typeof useMessages<typeof MSG['en']>>;
const LEVEL_COLOR: Record<Level, string | undefined> = { strong: 'green', moderate: 'blue', weak: 'gold', none: undefined };
const pct = (ratio: number) => Math.round(ratio * 100);

function criterionText(m: M, c: Criterion): string {
  const key = `c_${c.id}` as Parameters<M>[0];
  try { return m(key, { count: c.evidence.count ?? 0, total: c.evidence.total ?? 0 }); } catch { return c.id; }
}

function WhyModal({ scope, result, onClose }: { scope: ScopeResult; result: StyleResult; onClose: () => void }) {
  const m = useMessages(MSG);
  const groups: [string, Criterion[]][] = [[m('required'), result.criteria.filter(c => c.required)], [m('supporting'), result.criteria.filter(c => !c.required)]];
  return <Modal open onCancel={onClose} footer={<Button onClick={onClose}>{m('close')}</Button>} width={640}
    title={m('whyTitle', { scope: scope.name ? `${scope.name} · ` : '', style: m(`s_${result.style}` as Parameters<M>[0]) })}>
    <p className="mb-3 text-sm text-[var(--at-muted)]">{m(`d_${result.style}` as Parameters<M>[0])}</p>
    <p className="mb-3 text-xs text-[var(--at-muted)]">{m('whyIntro')}</p>
    {groups.map(([title, list]) => list.length > 0 && <section key={title} className="mb-3">
      <h4 className="mb-1 text-xs font-medium uppercase tracking-wider text-[var(--at-muted)]">{title}</h4>
      <ul className="space-y-1.5">{list.map(c => <li key={c.id} className="flex gap-2 text-sm">
        <span className={`mt-0.5 shrink-0 ${c.met ? 'text-green-600' : 'text-[var(--at-muted)]'}`} aria-label={c.met ? '✓' : '✗'}>{c.met ? <Check size={15} /> : <X size={15} />}</span>
        <span>
          <span className={c.met ? '' : 'text-[var(--at-muted)]'}>{criterionText(m, c)}</span>
          {!!c.evidence.examples?.length && <span className="mt-0.5 block font-mono text-[11px] text-[var(--at-muted)]">{m('examples')} {c.evidence.examples.join(' · ')}</span>}
        </span>
      </li>)}</ul>
    </section>)}
    <p className="mt-4 border-t border-[var(--at-line)] pt-3 text-xs text-[var(--at-muted)]">{m('disclaimer')}</p>
  </Modal>;
}

/** The layers of one part of the repository, outside first, with the heaviest dependencies between them. */
function LayerFlow({ scope }: { scope: ScopeResult }) {
  const m = useMessages(MSG);
  const { layers, edges } = layerFlow(scope);
  if (!layers.length) return null;
  const label = (l: Layer) => m(`l_${l}` as Parameters<M>[0]);
  return <div className="space-y-1.5">
    <div className="flex flex-wrap items-center gap-1.5" aria-label={m('layers')}>
      {layers.map(l => <Tooltip key={l.layer} title={l.folders.join(', ')}>
        <span className="rounded-md border border-[var(--at-line)] bg-[var(--at-panel)] px-2 py-0.5 text-xs">
          {label(l.layer)} <span className="text-[var(--at-muted)]">· {m('files', { count: l.files })}</span>
        </span>
      </Tooltip>)}
    </div>
    {edges.length > 0 && <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-[var(--at-muted)]" aria-label={m('depsTitle')}>
      {edges.map(e => <li key={`${e.from}>${e.to}`} className="flex items-center gap-1">
        {label(e.from)} <ArrowRight size={11} aria-hidden="true" /> {label(e.to)} <span>({m('deps', { count: e.count })})</span>
      </li>)}
    </ul>}
  </div>;
}

function ScopeSummary({ scope, multiple, threshold }: { scope: ScopeResult; multiple: boolean; threshold: number }) {
  const m = useMessages(MSG);
  const [why, setWhy] = useState<StyleResult | null>(null);
  // Short by default (name, verdict, one or two lines of explanation) so the map keeps the room; the rest on request.
  const [detail, setDetail] = useState(false);
  const { confirmed, possible } = shownStyles(scope);
  const main = confirmed[0] ?? possible[0] ?? null;
  const others = (confirmed.length ? confirmed : possible).slice(1);
  const styleName = (s: Style) => m(`s_${s}` as Parameters<M>[0]);
  return <div className="min-w-0 flex-1 space-y-2">
    <div className="flex flex-wrap items-center gap-2">
      {multiple && <span className="rounded bg-[var(--at-panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--at-muted)]">{scope.name}</span>}
      {main ? <>
        <span className="text-base font-semibold text-[var(--at-text-strong)]">{styleName(main.style)}</span>
        <Tag color={LEVEL_COLOR[main.level]}>{m(`level_${main.level}` as Parameters<M>[0])}</Tag>
        <Button size="small" type="link" icon={<CircleHelp size={13} />} className="!px-0" onClick={() => setWhy(main)}>{m('why')}</Button>
      </> : <span className="text-base font-semibold text-[var(--at-text-strong)]">{m('notDetected')}</span>}
    </div>
    <p className={`max-w-3xl text-xs leading-relaxed text-[var(--at-muted)] ${detail ? '' : 'line-clamp-2'}`}>{main ? m(`d_${main.style}` as Parameters<M>[0]) : m('notDetectedWhy')}</p>
    {detail && others.length > 0 && <p className="text-xs text-[var(--at-muted)]">{m.rich('also', { list: <span key="l">{others.map((s, i) => <span key={s.style}>{i ? ', ' : ''}<button type="button" className="text-[var(--at-link)] hover:underline" onClick={() => setWhy(s)}>{styleName(s.style)}</button> ({m(`level_${s.level}` as Parameters<M>[0])})</span>)}</span> })}</p>}
    {coverageShare(scope.coverage) < threshold && <p className="text-xs text-amber-600">{m('coverageLow', { pct: pct(scope.coverage.ratio) })}</p>}
    {detail && <LayerFlow scope={scope} />}
    <button type="button" className="flex items-center gap-1 text-xs text-[var(--at-link)] hover:underline" aria-expanded={detail} onClick={() => setDetail(v => !v)}>
      {detail ? <ChevronUp size={12} /> : <ChevronDown size={12} />}{detail ? m('lessDetail') : m('moreDetail')}
    </button>
    {why && <WhyModal scope={scope} result={why} onClose={() => setWhy(null)} />}
  </div>;
}

/**
 * The summary strip: which view is drawn (and whether it is fact or inference), where it comes from, and what
 * architecture the code shows, per part of the repository (a back end and a front end are told apart).
 */
export default function ArchitectureSummary({ overview, source, onSource, hasComponents, onGroup }: {
  overview: ArchitectureOverview;
  source: ViewSource;
  onSource: (source: ViewSource) => void;
  hasComponents: boolean;
  /** Offered to project managers while the snapshot has no components yet. */
  onGroup?: { run: () => void; busy: boolean };
}) {
  const m = useMessages(MSG);
  const [open, setOpen] = useState(true);
  const { identification, snapshot } = overview;
  const scopes = identification.scopes;
  const threshold = identification.thresholds.weakBelowCoverage;
  return <section aria-label={m('whatIs')} className="shrink-0 border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-4 py-2.5">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--at-muted)]">{m('whatIs')}</h2>
      <Segmented size="small" className="[&_.ant-segmented-item-label]:!px-3" value={source} onChange={value => onSource(value as ViewSource)} options={[
        { value: 'model', label: <Tooltip title={m('modelHint')}><span className="whitespace-nowrap text-xs font-medium">{m('modelView')}</span></Tooltip> },
        { value: 'folder', label: <Tooltip title={m('folderHint')}><span className="whitespace-nowrap text-xs font-medium">{m('folderView')}<span className="ml-1.5 font-mono text-[11px] text-[var(--at-muted)]">{m('folderTag')}</span></span></Tooltip> },
        { value: 'components', disabled: !hasComponents, label: <Tooltip title={hasComponents ? m('componentsHint') : m('noComponents')}><span className="whitespace-nowrap text-xs font-medium">{m('componentsView')}<span className="ml-1.5 font-mono text-[11px] text-[var(--at-muted)]">{m('componentsTag')}</span></span></Tooltip> },
      ]} />
      <span className="text-xs text-[var(--at-muted)]">{m.rich('source', { hash: <code key="h">{snapshot.hash}</code>, date: formatDate(snapshot.date) })}</span>
      <span className="text-xs text-[var(--at-muted)]">· {m('coverage', { pct: pct(identification.coverage.ratio) })}</span>
      {overview.suitability && <SuitabilityBadge suitability={overview.suitability} />}
      {onGroup && <Tooltip title={m('groupTip')}><Button size="small" loading={onGroup.busy} disabled={onGroup.busy} onClick={onGroup.run}>{m('group')}</Button></Tooltip>}
      <Button size="small" type="text" className="ml-auto" aria-expanded={open} aria-label={open ? m('hide') : m('show')} icon={open ? <ChevronUp size={14} /> : <ChevronDown size={14} />} onClick={() => setOpen(v => !v)} />
    </div>
    {open && isExperimental(overview.suitability) && <p className="mt-1.5 text-xs text-amber-600">{m('suitExperimental')}</p>}
    {open && <div className="mt-2 flex flex-col gap-4 lg:flex-row">
      {scopes.length
        ? scopes.map(scope => <ScopeSummary key={scope.scope || 'root'} scope={scope} multiple={scopes.length > 1} threshold={threshold} />)
        : <p className="text-sm text-[var(--at-muted)]">{m('notDetectedWhy')}</p>}
    </div>}
  </section>;
}
