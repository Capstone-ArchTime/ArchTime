// The last scene of a journey on the simple pages: what the work adds up to, drawn. With a checked note in scope: the
// question it answers and the short answer, how it is done in a few steps (each one opening its own call's evidence and
// the source of the rule it runs), what comes out, and an example: the workspace's own result when it was computed at
// the same snapshot and commit, else a drawing of the rule marked as one. Without a note, it says so and points to the
// expert view's list. The evidence is one click away either way.
import { useEffect, useState } from 'react';
import { Button, Tooltip } from 'antd';
import { ArrowRight, ExternalLink, FileSearch, ListOrdered, Wrench } from 'lucide-react';
import type { PlainConclusion } from '@/features/c4/journey-notes';
import { sameCommit } from '@/features/c4/journey-notes';
import { getOnboardingGuide, type GuideStep } from '@/features/onboarding-guide';
import { useMessages } from '@/i18n/define';
import { PLAIN_MSG } from './journey-plain-words';

const usePlain = () => useMessages(PLAIN_MSG);
type PM = ReturnType<typeof usePlain>;

/**
 * The workspace's reading order at the flow's own snapshot, or null when the guide answers for another snapshot or
 * commit, or cannot be read.
 */
function useReadingOrder(projectId: string | undefined, snapshotId: string | undefined, commit: string, on: boolean) {
  const [state, setState] = useState<{ key: string; steps: GuideStep[] | null } | null>(null);
  const key = `${projectId}|${snapshotId}|${commit}|${on}`;
  useEffect(() => {
    if (!on || !projectId) return;
    const c = new AbortController();
    getOnboardingGuide(projectId, c.signal, snapshotId)
      .then(g => setState({ key, steps: (!snapshotId || g.snapshot.id === snapshotId) && sameCommit(g.snapshot.hash, commit) ? g.readingOrder : null }))
      .catch(() => { if (!c.signal.aborted) setState({ key, steps: null }); });
    return () => c.abort();
  }, [key, on, projectId, snapshotId, commit]);
  return state?.key === key ? state.steps : undefined;
}

/** A step of the note, where the flow shows it: the cited call, and where the rule it runs is written. */
export interface BoardStep { edge?: string; rule?: { file: string; line?: number; href?: string | null } }

export default function ConclusionBoard({ plain, steps, projectId, snapshotId, commit, onProof, onExpert, none }: {
  plain?: PlainConclusion;
  /** Per step of `plain`, in order. */
  steps?: BoardStep[];
  projectId?: string;
  snapshotId?: string;
  commit: string;
  /** Opens the evidence, on one call when given. */
  onProof: (edge?: string) => void;
  onExpert?: () => void;
  /** No checked note: who hands the work on, and to how many steps. */
  none?: { name: string; n: number };
}) {
  const pm = usePlain();
  const vi = pm.language === 'vi';
  const order = useReadingOrder(projectId, snapshotId, commit, plain?.result === 'reading-order');

  if (!plain) return <div className="flex h-full items-center justify-center p-6">
    <div className="max-w-xl text-center">
      <span className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--at-panel-2)] text-[var(--at-link)]"><ListOrdered size={30} aria-hidden /></span>
      <p className="text-sm text-[var(--at-muted)]">{none ? pm('c_none', none) : ''}</p>
      <div className="mt-4 flex justify-center gap-2">
        <Button icon={<FileSearch size={14} aria-hidden />} onClick={() => onProof()}>{pm('c_proof')}</Button>
        {onExpert && <Tooltip title={pm('c_expertHelp')}><Button icon={<Wrench size={14} aria-hidden />} onClick={onExpert}>{pm('c_expert')}</Button></Tooltip>}
      </div>
    </div>
  </div>;

  const w = (x: { en: string; vi: string }) => vi ? x.vi : x.en;
  const link = 'inline-flex items-center gap-1 rounded text-[11px] text-[var(--at-link)] underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--at-accent)]';
  return <div className="h-full overflow-y-auto px-6 py-4">
    <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-center gap-3">
      {/* The question and its short answer first; the steps below show how. */}
      <header>
        <h3 className="text-xl font-semibold leading-snug text-[var(--at-text-strong)]">{w(plain.question)}</h3>
        <p className="mt-0.5 text-[15px] leading-snug text-[var(--at-text)]">{w(plain.answer)}</p>
        <p className="mt-0.5 text-[11px] text-[var(--at-muted)]">{pm('c_checked')}</p>
      </header>
      {/* How it is done, then what comes out: one row, read left to right. */}
      <ol className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-stretch gap-2" aria-label={pm('c_how')}>
        {plain.steps.map((s, i) => {
          const at = steps?.[i];
          return <li key={s.line} className="contents">
            <div className="flex gap-3 rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)] p-3">
              <StepArt art={s.art} />
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)]">{pm('c_step', { n: i + 1 })}</p>
                <p className="font-semibold leading-snug text-[var(--at-text-strong)]">{w(s.title)}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[var(--at-muted)]">{w(s.body)}</p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                  {/* Where it is called: the evidence, opened on this call. */}
                  <button type="button" onClick={() => onProof(at?.edge)} className={link}><FileSearch size={11} aria-hidden />{pm('c_callAt', { n: s.line })}</button>
                  {/* Where the rule is written: its source at this commit, as the analysis found it. */}
                  {at?.rule && (at.rule.href
                    ? <a href={at.rule.href} target="_blank" rel="noreferrer" className={link}><ExternalLink size={11} aria-hidden />{pm('c_ruleAt', { file: fileOf(at.rule.file), n: at.rule.line ?? '' })}</a>
                    : <button type="button" onClick={() => onProof(at?.edge)} className={link}><FileSearch size={11} aria-hidden />{pm('c_ruleAt', { file: fileOf(at.rule.file), n: at.rule.line ?? '' })}</button>)}
                </p>
              </div>
            </div>
            <span className="flex items-center text-[var(--at-muted)]" aria-hidden><ArrowRight size={18} /></span>
          </li>;
        })}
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

const fileOf = (path: string) => path.split('/').pop() ?? path;

/**
 * The outcome on this workspace (its own reading order), else a drawing of the rule, each said for what it is. The
 * numbers are the order to read in; two neighbours are not said to depend on each other. One step that builds on
 * others, and one cycle, say why they sit where they do, from the guide's own data.
 */
function Example({ order, commit, pm }: { order: GuideStep[] | null | undefined; commit: string; pm: PM }) {
  const SHOWN = 4;
  const [all, setAll] = useState(false);
  if (order === undefined) return <div className="h-[96px] animate-pulse rounded-2xl bg-[var(--at-panel-2)]" aria-hidden />;
  if (order && order.length) {
    const names = new Map(order.flatMap(s => s.componentIds.map((id, i) => [id, s.names[i]] as const)));
    // Folded: two names and how many more. Unfolded: every name, as the guide gives it.
    const list = (ids: string[]) => { const n = ids.map(id => names.get(id) ?? id); return !all && n.length > 2 ? pm('c_andMore', { names: n.slice(0, 2).join(', '), n: n.length - 2 }) : n.join(', '); };
    const long = order.length > SHOWN || order.some(s => s.names.length > 2);
    const after = order.find(s => s.reason === 'builds-on'), cycle = order.find(s => s.reason === 'cycle');
    const shown = all ? order : order.slice(0, SHOWN);
    return <section className="rounded-2xl bg-[var(--at-panel-2)] p-3" aria-label={pm('c_example')}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <Tooltip title={pm('c_exampleHelp', { hash: commit.slice(0, 7) })}>
          <p className="w-fit cursor-help text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)] underline decoration-dotted underline-offset-2">{pm('c_example')}</p>
        </Tooltip>
        <p className="text-[11px] text-[var(--at-muted)]">{pm('c_orderNote')}</p>
      </div>
      <ol id="at-reading-example" className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">
        {shown.map(s => <li key={s.order} className="flex items-start gap-2 rounded-xl border border-[var(--at-line)] bg-[var(--at-panel)] px-2.5 py-1.5">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--at-accent)] text-xs font-bold text-white" aria-label={pm('c_stepN', { n: s.order })}>{s.order}</span>
          <span className="min-w-0">
            <span className="text-sm font-medium leading-snug text-[var(--at-text-strong)] [overflow-wrap:anywhere]" title={all ? undefined : s.names.join(', ')}>{list(s.componentIds)}</span>
            <span className="block text-[11px] text-[var(--at-muted)]">{s.reason === 'foundation' ? pm('c_foundation') : s.reason === 'cycle' ? pm('c_cycle') : pm('c_buildsOn', { names: list(s.buildsOn) })}</span>
          </span>
        </li>)}
      </ol>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <ul className="min-w-0 space-y-0.5 text-xs text-[var(--at-text)]">
          {after && <li>{pm('c_whyAfter', { part: after.names.join(', '), deps: list(after.buildsOn) })}</li>}
          {cycle && <li>{pm('c_whyCycle', { parts: list(cycle.componentIds), n: cycle.componentIds.length })}</li>}
        </ul>
        {long && <button type="button" aria-expanded={all} aria-controls="at-reading-example" onClick={() => setAll(!all)}
          className="shrink-0 rounded-full border border-dashed border-[var(--at-line)] px-2.5 py-0.5 text-xs text-[var(--at-link)] hover:border-[var(--at-accent)] focus-visible:outline-2 focus-visible:outline-[var(--at-accent)]">
          {all ? pm('c_fewer') : pm('c_all', { n: order.length })}</button>}
      </div>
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
    <path d="M15 22 L28 42 M49 22 L36 42" stroke={c} strokeWidth={2} /><circle cx={28} cy={42} r={2.5} fill={c} /><circle cx={36} cy={42} r={2.5} fill={c} />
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
