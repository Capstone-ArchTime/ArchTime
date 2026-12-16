import { useState } from 'react';
import { Tooltip } from 'antd';
import { ChevronDown, ChevronRight, CircleCheck, TriangleAlert } from 'lucide-react';
import type { Issue, IssueAction, IssueSeverity, IssueSummary } from '@/features/architecture/issues';
import { issueEvidence } from '@/features/architecture/issues';
import type { ArchitectureView } from '@/features/architecture/types';
import SourcePath from './SourcePath';
import { message, useMessages } from '@/i18n/define';
import { ARCH } from './messages';

// Danger for high, warn for medium, muted for low: theme tokens, so every look keeps them readable.
const TONE: Record<IssueSeverity | 'hint', { bar: string; text: string; label: string; chip: string }> = {
  high: { bar: 'var(--at-danger)', text: 'text-[var(--at-danger-text)]', label: 'High', chip: 'border-[var(--at-danger)]/60 bg-[var(--at-danger)]/15 text-[var(--at-danger-text)]' },
  medium: { bar: 'var(--at-warn)', text: 'text-[var(--at-warn)]', label: 'Medium', chip: 'border-[var(--at-warn)]/60 bg-[var(--at-warn)]/15 text-[var(--at-warn)]' },
  low: { bar: 'var(--at-line-strong)', text: 'text-[var(--at-muted)]', label: 'Low', chip: 'border-[var(--at-line-strong)] bg-[var(--at-panel-2)] text-[var(--at-muted)]' },
  hint: { bar: 'var(--at-accent)', text: 'text-[var(--at-link)]', label: 'Tip', chip: '' },
};

/** Problem cards shown before "Show more". */
const SHOWN = 3;

const breakdown = (s: IssueSummary) => (['high', 'medium', 'low'] as const).filter(k => s.bySeverity[k]).map(k => `${s.bySeverity[k]} ${message(ARCH, k).toLowerCase()}`).join(', ');

/** Always on the canvas, also in full screen: how many problems there are, coloured by the worst, and a way to the list. */
export function IssuesChip({ summary, verified, onClick, className = '' }: { summary: IssueSummary; verified: string; onClick: () => void; className?: string }) {
  const m = useMessages(ARCH);
  const tone = summary.worst ? TONE[summary.worst].chip : 'border-[var(--at-success)]/50 bg-[var(--at-success)]/15 text-[var(--at-success)]';
  return <Tooltip placement="bottom" title={<span>{summary.count ? m('issuesTip', { label: summary.label, breakdown: breakdown(summary) }) : m('issuesNone')}<br />{m('consistent', { verified })}</span>}>
    <button type="button" data-overlay onClick={onClick} aria-label={m('openList', { label: summary.label })}
      className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-[0_8px_30px_rgba(0,0,0,0.45)] backdrop-blur hover:brightness-125 ${tone} ${className}`}>
      {summary.count ? <TriangleAlert size={13} aria-hidden /> : <CircleCheck size={13} aria-hidden />}
      {summary.label}
    </button>
  </Tooltip>;
}

const ACTION_LABEL: Record<IssueAction, (issue: Issue) => string> = {
  'set-reference': issue => message(ARCH, issue.kind === 'hint' ? 'setReference' : 'reviewReference'),
  regenerate: () => message(ARCH, 'regenerate'),
};

type SourceLink = (path: string, line?: number) => string | null;
/** A class id as people read it: files keep their path, classes their last name part. */
const shortName = (view: Pick<ArchitectureView, 'unit'>, id: string) => (view.unit === 'file' ? id : id.split('.').pop() ?? id);

function Card({ issue, active, onShow, onAction, view, sourceLink }: { issue: Issue; active: boolean; onShow: (issue: Issue) => void; onAction?: (action: IssueAction) => void; view?: Pick<ArchitectureView, 'components' | 'edges' | 'unit'>; sourceLink?: SourceLink }) {
  const tone = TONE[issue.kind === 'hint' ? 'hint' : issue.severity];
  const evidence = view ? issueEvidence(issue, view) : [];
  const refs = evidence.reduce((n, e) => n + e.total, 0);
  // Short until asked: the title and two lines of what it means. The card picked with "Show in diagram" opens itself.
  const [open, setOpen] = useState(active);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) { setWasActive(active); if (active) setOpen(true); }
  const showable = issue.components.length > 0 || issue.edges.length > 0;
  return <li data-issue={issue.id} data-severity={issue.kind === 'hint' ? 'hint' : issue.severity} className={`flex overflow-hidden rounded border bg-[var(--at-panel)] ${active ? 'border-[var(--at-accent)]' : 'border-[var(--at-line)]'}`}>
    <span aria-hidden className="w-1 shrink-0" style={{ background: tone.bar }} />
    <div className="min-w-0 flex-1 space-y-1.5 p-2.5 text-xs">
      <p className="flex items-start gap-2">
        <span className={`mt-px shrink-0 font-mono text-[11px] font-bold uppercase tracking-wider ${tone.text}`}>{message(ARCH, issue.kind === 'hint' ? 'tip' : issue.severity)}</span>
        <span className="text-[13px] font-semibold leading-snug text-[var(--at-text)]">{issue.title}</span>
      </p>
      {!open && <p className="line-clamp-2 leading-relaxed text-[var(--at-muted)]">{issue.explanation}</p>}
      {open && <>
        <p className="leading-relaxed text-[var(--at-muted)]"><span className="font-semibold text-[var(--at-text)]">{message(ARCH, 'meaning')}</span>{issue.explanation}</p>
        <p className="leading-relaxed text-[var(--at-muted)]"><span className="font-semibold text-[var(--at-link)]">{message(ARCH, 'whatToDo')}</span>{issue.suggestion}</p>
      </>}
      {open && evidence.length > 0 && view && <div className="space-y-2">
        <p className="font-semibold text-[var(--at-text)]">{message(ARCH, 'codeEvidence', { n: refs })}</p>
        {evidence.map(e => <div key={e.id} className="space-y-1">
          <p className="font-medium text-[var(--at-text)]">{e.from} → {e.to}</p>
          <ul className="space-y-1">{e.samples.map((ev, i) => <li key={i} className="border-l-2 border-[var(--at-line)] pl-2">
            <span className="block break-all font-mono text-[var(--at-text)]">{shortName(view, ev.fromClass)} → {shortName(view, ev.toClass)}</span>
            <span className="block break-all font-mono text-[var(--at-muted)]"><SourcePath path={ev.path} line={ev.line} link={sourceLink} title={ev.path} /></span>
          </li>)}</ul>
          {e.total > e.samples.length && <p className="text-[var(--at-muted)]">{message(ARCH, 'moreRefs', { n: e.total - e.samples.length })}</p>}
        </div>)}
      </div>}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} className="inline-flex h-7 items-center gap-1 text-[11px] font-bold text-[var(--at-link)] hover:text-[var(--at-link-hover)]">
          {open ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}{open ? message(ARCH, 'lessDetail') : message(ARCH, 'howToFix')}
        </button>
        {showable && <button type="button" onClick={() => onShow(issue)} className="h-7 border border-[var(--at-accent)]/50 px-2.5 text-[11px] font-bold text-[var(--at-link)] hover:bg-[var(--at-accent)]/10 hover:text-[var(--at-link-hover)]">{message(ARCH, 'showInDiagram')}</button>}
        {issue.action && onAction && <button type="button" onClick={() => onAction(issue.action!)} className="h-7 bg-[var(--at-fill)] px-2.5 text-[11px] font-bold text-[var(--at-on-fill)] hover:bg-[var(--at-fill-hover)]">{ACTION_LABEL[issue.action](issue)}</button>}
      </div>
    </div>
  </li>;
}

/**
 * Every problem as a card, worst first, with what to do. In the right panel it comes after the overview, folded to its
 * title and count (UX-20261216-01): the chip on the canvas opens it (`open`, `onToggle`).
 */
export default function IssuesPanel({ issues, summary, verified, activeId, inner = false, onShow, onAction, view, sourceLink, open = true, onToggle }: {
  issues: Issue[]; summary: IssueSummary; verified: string; activeId?: string;
  /** Unfolded; folded shows only the title and the count. */
  open?: boolean;
  onToggle?: (open: boolean) => void;
  /** The inner (class) view is open: the list is still that of the whole component map. */
  inner?: boolean;
  /** The map the issues are about, for the code behind each arrow; `sourceLink` opens a file on the Git host. */
  view?: Pick<ArchitectureView, 'components' | 'edges' | 'unit'>;
  sourceLink?: SourceLink;
  onShow: (issue: Issue) => void; onAction?: (action: IssueAction) => void;
}) {
  const problems = issues.filter(i => i.kind === 'problem');
  const hints = issues.filter(i => i.kind === 'hint');
  // The worst few first; the rest (and the tips) wait behind one button, unless the one picked on the map is among them.
  const [all, setAll] = useState(false);
  const activeHidden = !!activeId && !problems.slice(0, SHOWN).some(i => i.id === activeId) && issues.some(i => i.id === activeId);
  const expanded = all || activeHidden;
  const shown = expanded ? problems : problems.slice(0, SHOWN);
  // With no problems the tips are all there is, so they show at once.
  const hintsShown = expanded || !problems.length;
  const hidden = Math.max(0, problems.length - SHOWN) + (hintsShown ? 0 : hints.length);
  const card = (i: Issue) => <Card key={i.id} issue={i} active={i.id === activeId} onShow={onShow} onAction={onAction} view={view} sourceLink={sourceLink} />;
  return <details id="architecture-issues" aria-label={message(ARCH, 'issues')} className="group space-y-2" open={open} onToggle={event => onToggle?.(event.currentTarget.open)}>
    <summary className="flex cursor-pointer select-none list-none items-baseline justify-between gap-2 [&::-webkit-details-marker]:hidden">
      <h3 className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-mono uppercase tracking-wider text-[var(--at-muted)] group-hover:text-[var(--at-text-strong)]">
        <ChevronRight size={12} aria-hidden className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />{inner ? message(ARCH, 'issuesWhole') : message(ARCH, 'issues')}</h3>
      <span className={`min-w-0 text-right text-xs font-medium ${summary.worst ? TONE[summary.worst].text : 'text-[var(--at-success)]'}`}>{summary.label}{summary.count ? ` · ${breakdown(summary)}` : ''}</span>
    </summary>
    {!problems.length && <p className="flex items-start gap-2 rounded border border-[var(--at-success)]/40 bg-[var(--at-success)]/10 p-2.5 text-xs leading-relaxed text-[var(--at-success)]">
      <CircleCheck size={14} className="mt-px shrink-0" aria-hidden /><span>{message(ARCH, 'nothingWrong', { verified })}</span></p>}
    {shown.length > 0 && <ul className="space-y-2" aria-label={message(ARCH, 'problems')}>{shown.map(card)}</ul>}
    {hintsShown && hints.length > 0 && <>
      <h4 className="pt-1 text-[11px] font-mono uppercase tracking-wider text-[var(--at-muted)]">{message(ARCH, 'suggestions')}</h4>
      <ul className="space-y-2" aria-label={message(ARCH, 'suggestions')}>{hints.map(card)}</ul>
    </>}
    {(hidden > 0 || all) && !activeHidden && <button type="button" aria-expanded={all} onClick={() => setAll(v => !v)} className="text-xs font-medium text-[var(--at-link)] hover:text-[var(--at-link-hover)]">
      {all ? message(ARCH, 'fewerIssues') : message(ARCH, 'moreIssues', { n: hidden })}
    </button>}
  </details>;
}
