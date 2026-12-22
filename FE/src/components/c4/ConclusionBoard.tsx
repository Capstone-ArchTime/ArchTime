// The last scene of a journey on the simple pages: what the work adds up to, drawn. With a checked note in scope, the
// question it answers, how it is done in a few steps (each at a cited line), what comes out, and an example: the
// workspace's own result when it was computed at the same commit, else a drawing of the rule marked as one. Without a
// note, it says so and points to the expert view's list. The evidence is one click away either way.
import { useEffect, useState } from 'react';
import { Button, Tooltip } from 'antd';
import { ArrowRight, FileSearch, ListOrdered, Wrench } from 'lucide-react';
import type { PlainConclusion } from '@/features/c4/journey-notes';
import { sameCommit } from '@/features/c4/journey-notes';
import { getOnboardingGuide, type GuideStep } from '@/features/onboarding-guide';
import { useMessages } from '@/i18n/define';
import { PLAIN_MSG } from './journey-plain-words';

const usePlain = () => useMessages(PLAIN_MSG);
type PM = ReturnType<typeof usePlain>;

/** The workspace's reading order at the flow's commit, or null when it is another commit or cannot be read. */
function useReadingOrder(projectId: string | undefined, commit: string, on: boolean) {
  const [state, setState] = useState<{ key: string; steps: GuideStep[] | null } | null>(null);
  const key = `${projectId}|${commit}|${on}`;
  useEffect(() => {
    if (!on || !projectId) return;
    const c = new AbortController();
    getOnboardingGuide(projectId, c.signal)
      .then(g => setState({ key, steps: sameCommit(g.snapshot.hash, commit) ? g.readingOrder : null }))
      .catch(() => { if (!c.signal.aborted) setState({ key, steps: null }); });
    return () => c.abort();
  }, [key, on, projectId, commit]);
  return state?.key === key ? state.steps : undefined;
}

// The question and the conclusion itself are the caption's, under the board.
export default function ConclusionBoard({ plain, projectId, commit, onProof, onExpert, none }: {
  plain?: PlainConclusion;
  projectId?: string;
  commit: string;
  onProof: () => void;
  onExpert?: () => void;
  /** No checked note: who hands the work on, and to how many steps. */
  none?: { name: string; n: number };
}) {
  const pm = usePlain();
  const vi = pm.language === 'vi';
  const order = useReadingOrder(projectId, commit, plain?.result === 'reading-order');

  if (!plain) return <div className="flex h-full items-center justify-center p-6">
    <div className="max-w-xl text-center">
      <span className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--at-panel-2)] text-[var(--at-link)]"><ListOrdered size={30} aria-hidden /></span>
      <p className="text-sm text-[var(--at-muted)]">{none ? pm('c_none', none) : ''}</p>
      <div className="mt-4 flex justify-center gap-2">
        <Button icon={<FileSearch size={14} aria-hidden />} onClick={onProof}>{pm('c_proof')}</Button>
        {onExpert && <Tooltip title={pm('c_expertHelp')}><Button icon={<Wrench size={14} aria-hidden />} onClick={onExpert}>{pm('c_expert')}</Button></Tooltip>}
      </div>
    </div>
  </div>;

  const w = (x: { en: string; vi: string }) => vi ? x.vi : x.en;
  return <div className="h-full overflow-y-auto px-6 py-4">
    <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-center gap-3">
      {/* How it is done, then what comes out: one row, read left to right. */}
      <ol className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-stretch gap-2" aria-label={pm('c_how')}>
        {plain.steps.map((s, i) => <li key={s.line} className="contents">
          <div className="flex gap-3 rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)] p-3">
            <StepArt art={s.art} />
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)]">{pm('c_step', { n: i + 1 })}</p>
              <p className="font-semibold leading-snug text-[var(--at-text-strong)]">{w(s.title)}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--at-muted)]">{w(s.body)}</p>
              <button type="button" onClick={onProof} className="mt-1 inline-flex items-center gap-1 rounded text-[11px] text-[var(--at-link)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--at-accent)]">
                <FileSearch size={11} aria-hidden />{pm('c_atLine', { n: s.line })}</button>
            </div>
          </div>
          <span className="flex items-center text-[var(--at-muted)]" aria-hidden><ArrowRight size={18} /></span>
        </li>)}
        <li className="flex gap-3 rounded-2xl border-2 border-[var(--at-accent)] bg-[var(--at-panel)] p-3">
          <StepArt art="result" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--at-link)]">{pm('c_outcome')}</p>
            <p className="text-sm leading-snug text-[var(--at-text-strong)]">{w(plain.outcome)}</p>
          </div>
        </li>
      </ol>
      {plain.result === 'reading-order' && <Example order={order} commit={commit} pm={pm} />}
    </div>
  </div>;
}

/** The outcome on this workspace (its own reading order), else a drawing of the rule, each said for what it is. */
function Example({ order, commit, pm }: { order: GuideStep[] | null | undefined; commit: string; pm: PM }) {
  const SHOWN = 4;
  if (order === undefined) return <div className="h-[88px] animate-pulse rounded-2xl bg-[var(--at-panel-2)]" aria-hidden />;
  if (order && order.length) {
    const names = new Map(order.flatMap(s => s.componentIds.map((id, i) => [id, s.names[i]] as const)));
    return <section className="rounded-2xl bg-[var(--at-panel-2)] p-3" aria-label={pm('c_example')}>
      <Tooltip title={pm('c_exampleHelp', { hash: commit.slice(0, 7) })}>
        <p className="w-fit cursor-help text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)] underline decoration-dotted underline-offset-2">{pm('c_example')}</p>
      </Tooltip>
      <ol className="mt-2 flex flex-wrap items-center gap-2">
        {order.slice(0, SHOWN).map((s, i) => <li key={s.order} className="flex items-center gap-2">
          {i > 0 && <ArrowRight size={14} aria-hidden className="text-[var(--at-muted)]" />}
          <span className="flex items-center gap-2 rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] px-2.5 py-1.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--at-accent)] text-xs font-bold text-white">{s.order}</span>
            <span className="min-w-0">
              <span className="block max-w-48 truncate text-sm font-medium text-[var(--at-text-strong)]" title={s.names.join(', ')}>{s.names.join(', ')}</span>
              <span className="block max-w-48 truncate text-[11px] text-[var(--at-muted)]">{s.reason === 'foundation' ? pm('c_foundation') : s.reason === 'cycle' ? pm('c_cycle')
                : pm('c_buildsOn', { names: s.buildsOn.map(id => names.get(id) ?? id).slice(0, 2).join(', ') + (s.buildsOn.length > 2 ? '…' : '') })}</span>
            </span>
          </span>
        </li>)}
        {order.length > SHOWN && <li className="text-xs text-[var(--at-muted)]">{pm('c_more', { n: order.length - SHOWN })}</li>}
      </ol>
    </section>;
  }
  // Not this workspace's data: the rule drawn on three parts, and said to be a drawing.
  const parts = [pm('c_ex_ui'), pm('c_ex_logic'), pm('c_ex_data')];
  return <section className="flex flex-wrap items-center gap-4 rounded-2xl bg-[var(--at-panel-2)] p-3" aria-label={pm('c_exampleOther')}>
    <Tooltip title={pm('c_exampleOtherHelp')}><p className="cursor-help text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)] underline decoration-dotted underline-offset-2">{pm('c_exampleOther')}</p></Tooltip>
    <span className="flex items-center gap-1.5 text-sm">{parts.map((p, i) => <span key={p} className="flex items-center gap-1.5">
      {i > 0 && <span className="text-[11px] text-[var(--at-muted)]">— {pm('c_ex_uses')} →</span>}
      <span className="rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] px-2 py-1">{p}</span></span>)}</span>
    <ArrowRight size={16} aria-hidden className="text-[var(--at-muted)]" />
    <ol className="flex items-center gap-1.5 text-sm">{[...parts].reverse().map((p, i) => <li key={p} className="flex items-center gap-1">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--at-accent)] text-[11px] font-bold text-white">{i + 1}</span>{p}</li>)}</ol>
  </section>;
}

/** A small drawing per step: parts linked by imports, parts put in order, the order ready to read. */
function StepArt({ art }: { art: 'links' | 'order' | 'result' }) {
  const box = 'shrink-0', c = 'var(--at-accent)', l = 'var(--at-line-strong)';
  if (art === 'links') return <svg className={box} width={64} height={64} viewBox="0 0 64 64" aria-hidden>
    <rect x={4} y={6} width={22} height={16} rx={4} fill="none" stroke={l} strokeWidth={2} /><rect x={38} y={6} width={22} height={16} rx={4} fill="none" stroke={l} strokeWidth={2} />
    <rect x={21} y={42} width={22} height={16} rx={4} fill="none" stroke={c} strokeWidth={2.5} />
    <path d="M15 22 L28 42 M49 22 L36 42" stroke={c} strokeWidth={2} markerEnd="" /><circle cx={28} cy={42} r={2.5} fill={c} /><circle cx={36} cy={42} r={2.5} fill={c} />
    <text x={44} y={36} fontSize={10} fontWeight={700} fill={c}>×3</text>
  </svg>;
  if (art === 'order') return <svg className={box} width={64} height={64} viewBox="0 0 64 64" aria-hidden>
    {[0, 1, 2].map(i => <g key={i} transform={`translate(4, ${6 + i * 19})`}>
      <circle cx={8} cy={7} r={7} fill={i === 0 ? c : 'none'} stroke={c} strokeWidth={2} />
      <text x={8} y={10.5} textAnchor="middle" fontSize={9} fontWeight={700} fill={i === 0 ? '#fff' : c}>{i + 1}</text>
      <rect x={20} y={1} width={36 - i * 8} height={12} rx={3} fill={l} fillOpacity={0.5} /></g>)}
  </svg>;
  return <svg className={box} width={64} height={64} viewBox="0 0 64 64" aria-hidden>
    <rect x={10} y={4} width={44} height={56} rx={6} fill="none" stroke={c} strokeWidth={2.5} />
    {[0, 1, 2].map(i => <g key={i}><path d={`M18 ${19 + i * 13} l4 4 l7 -8`} fill="none" stroke={c} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
      <rect x={33} y={15 + i * 13} width={14} height={5} rx={2} fill={l} fillOpacity={0.6} /></g>)}
  </svg>;
}
