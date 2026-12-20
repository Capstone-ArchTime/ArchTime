import { useState } from 'react';
import { Button, Modal, Segmented, Tag, Tooltip } from 'antd';
import { ArrowRight, Check, ChevronDown, ChevronUp, CircleHelp, X } from 'lucide-react';
import type { ArchitectureOverview, Criterion, Layer, Level, ScopeResult, Style, StyleResult, ViewSource } from '@/features/architecture/overview';
import { coverageShare, layerFlow, shownStyles } from '@/features/architecture/overview';
import { formatDate } from '@/i18n/format';
import { useMessages } from '@/i18n/define';
import { ARCH_MSG } from './architecture-messages';
import SuitabilityBadge from './SuitabilityBadge';
import Term from '@/components/Term';
import { isExperimental } from '@/features/architecture/overview';
import { useSimple } from '@/features/view-mode';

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
        <span className={`mt-0.5 shrink-0 ${c.met ? 'text-[var(--at-success)]' : 'text-[var(--at-muted)]'}`} aria-label={c.met ? '✓' : '✗'}>{c.met ? <Check size={15} /> : <X size={15} />}</span>
        <span>
          <span className={c.met ? '' : 'text-[var(--at-muted)]'}>{criterionText(m, c)}</span>
          {!!c.evidence.examples?.length && <span className="mt-0.5 block font-mono at-caption text-[var(--at-muted)]">{m('examples')} {c.evidence.examples.join(' · ')}</span>}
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
    {edges.length > 0 && <ul className="flex flex-wrap gap-x-4 gap-y-0.5 at-caption text-[var(--at-muted)]" aria-label={m('depsTitle')}>
      {edges.map(e => <li key={`${e.from}>${e.to}`} className="flex items-center gap-1">
        {label(e.from)} <ArrowRight size={11} aria-hidden="true" /> {label(e.to)} <span>({m('deps', { count: e.count })})</span>
      </li>)}
    </ul>}
  </div>;
}

/**
 * One part of the repository in the strip: always its name (when there are several), its style, the level and "Why?",
 * and a low-coverage warning; the description, the other matching styles and the layers only with `detail`.
 */
function ScopeSummary({ scope, multiple, threshold, detail }: { scope: ScopeResult; multiple: boolean; threshold: number; detail: boolean }) {
  const m = useMessages(MSG);
  const [why, setWhy] = useState<StyleResult | null>(null);
  const { confirmed, possible } = shownStyles(scope);
  const main = confirmed[0] ?? possible[0] ?? null;
  const others = (confirmed.length ? confirmed : possible).slice(1);
  const styleName = (s: Style) => m(`s_${s}` as Parameters<M>[0]);
  const low = coverageShare(scope.coverage) < threshold;
  // No style found says nothing worth a line of its own: it waits for "Details", unless coverage is too low to trust.
  if (!main && !detail && !low) return null;
  return <div className="min-w-0 space-y-1.5">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {multiple && <span className="rounded bg-[var(--at-panel-2)] px-1.5 py-0.5 font-mono at-caption text-[var(--at-muted)]">{scope.name}</span>}
      {main ? <>
        <span className="text-sm font-semibold text-[var(--at-text-strong)]">{styleName(main.style)}</span>
        <Tag color={LEVEL_COLOR[main.level]} className="!m-0">{m(`level_${main.level}` as Parameters<M>[0])}</Tag>
        <Button size="small" type="link" icon={<CircleHelp size={13} />} className="!px-0" onClick={() => setWhy(main)}>{m('why')}</Button>
      </> : <span className="text-sm font-semibold text-[var(--at-text-strong)]">{m('notDetected')}</span>}
    </div>
    {low && <p className="text-xs text-[var(--at-warn)]">{m('coverageLow', { pct: pct(scope.coverage.ratio) })}</p>}
    {detail && <>
      <p className="max-w-3xl text-xs leading-relaxed text-[var(--at-muted)]">{main ? m(`d_${main.style}` as Parameters<M>[0]) : m('notDetectedWhy')}</p>
      {others.length > 0 && <p className="text-xs text-[var(--at-muted)]">{m.rich('also', { list: <span key="l">{others.map((s, i) => <span key={s.style}>{i ? ', ' : ''}<button type="button" className="text-[var(--at-link)] hover:underline" onClick={() => setWhy(s)}>{styleName(s.style)}</button> ({m(`level_${s.level}` as Parameters<M>[0])})</span>)}</span> })}</p>}
      <LayerFlow scope={scope} />
    </>}
    {why && <WhyModal scope={scope} result={why} onClose={() => setWhy(null)} />}
  </div>;
}

/** The view drawn and whether it is fact or inference, as plain text (full screen, where the switch is not shown). */
function ViewLabel({ source }: { source: ViewSource }) {
  const m = useMessages(MSG);
  const [name, tag] = source === 'folder' ? [m('folderView'), m('folderTag')] : source === 'components' ? [m('componentsView'), m('componentsTag')] : [m('modelView'), ''];
  return <span className="whitespace-nowrap text-xs font-medium text-[var(--at-text)]">{name}{tag && <span className="ml-1.5 font-mono at-caption text-[var(--at-muted)]">{tag}</span>}</span>;
}

/**
 * The metadata strip above every drawing (design 07 §2, council feedback CF-02/CF-03), kept short so the map has the room
 * (UX-20261216-01): always the view and whether it is FACT or INFERENCE, the snapshot, each part's style with its level
 * and "Why?", and the warnings; the explanations on request. `minimal` (full screen) keeps one line of it.
 */
export default function ArchitectureSummary({ overview, source, onSource, hasComponents, onGroup, minimal = false }: {
  overview: ArchitectureOverview;
  source: ViewSource;
  onSource: (source: ViewSource) => void;
  hasComponents: boolean;
  /** Offered to project managers while the snapshot has no components yet. */
  onGroup?: { run: () => void; busy: boolean };
  minimal?: boolean;
}) {
  const m = useMessages(MSG);
  // Simple pages keep the view switch and the snapshot: no FACT/INFERENCE tags, coverage, suitability or style lines.
  const simple = useSimple();
  const [detail, setDetail] = useState(false);
  const { identification, snapshot } = overview;
  const scopes = identification.scopes;
  const threshold = identification.thresholds.weakBelowCoverage;
  const shownDetail = detail && !minimal;
  return <section aria-label={m('whatIs')} className={`shrink-0 border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-4 ${minimal ? 'py-1.5' : 'py-2'}`}>
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {minimal ? <ViewLabel source={source} /> : <Segmented size="small" className="[&_.ant-segmented-item-label]:!px-3" value={source} onChange={value => onSource(value as ViewSource)} options={[
        { value: 'components', disabled: !hasComponents, label: <Tooltip title={hasComponents ? m('componentsHint') : m('noComponents')}><span className="whitespace-nowrap text-xs font-medium">{m('componentsView')}{!simple && <span className="ml-1.5 font-mono at-caption opacity-70">{m('componentsTag')}</span>}</span></Tooltip> },
        { value: 'folder', label: <Tooltip title={m('folderHint')}><span className="whitespace-nowrap text-xs font-medium">{m('folderView')}{!simple && <span className="ml-1.5 font-mono at-caption opacity-70">{m('folderTag')}</span>}</span></Tooltip> },
        { value: 'model', label: <Tooltip title={m('modelHint')}><span className="whitespace-nowrap text-xs font-medium">{m('modelView')}</span></Tooltip> },
      ]} />}
      <span className="text-xs text-[var(--at-muted)]">{m.rich('source', { hash: <Term key="h" id="snapshot"><code>{snapshot.hash}</code></Term>, date: formatDate(snapshot.date) })}</span>
      {!minimal && !simple && <span className="text-xs text-[var(--at-muted)]">· {m('coverage', { pct: pct(identification.coverage.ratio) })}</span>}
      {!minimal && !simple && overview.suitability && <SuitabilityBadge suitability={overview.suitability} />}
      {onGroup && !minimal && <Tooltip title={m('groupTip')}><Button size="small" loading={onGroup.busy} disabled={onGroup.busy} onClick={onGroup.run}>{m('group')}</Button></Tooltip>}
      {!minimal && !simple && <Button size="small" type="text" className="ml-auto" aria-expanded={detail} icon={detail ? <ChevronUp size={14} /> : <ChevronDown size={14} />} onClick={() => setDetail(v => !v)}>{detail ? m('explainHide') : m('explain')}</Button>}
    </div>
    {isExperimental(overview.suitability) && !minimal && !simple && <p className="mt-1.5 text-xs text-[var(--at-warn)]">{m('suitExperimental')}</p>}
    {!simple && <div className={`mt-1.5 flex flex-col empty:hidden ${shownDetail ? 'gap-4 lg:flex-row' : 'gap-x-6 gap-y-1 sm:flex-row sm:flex-wrap'}`}>
      {scopes.length
        ? scopes.map(scope => <ScopeSummary key={scope.scope || 'root'} scope={scope} multiple={scopes.length > 1} threshold={threshold} detail={shownDetail} />)
        : shownDetail && <p className="text-sm text-[var(--at-muted)]">{m('notDetectedWhy')}</p>}
    </div>}
  </section>;
}

/** In place of the strip when the overview could not be loaded: the drawing is still named and its source said. */
export function SummaryUnavailable({ source }: { source: ViewSource }) {
  const m = useMessages(MSG);
  return <section aria-label={m('whatIs')} className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-4 py-2">
    <ViewLabel source={source} />
    <span className="text-xs text-[var(--at-muted)]">{m('overviewFailed')}</span>
  </section>;
}
