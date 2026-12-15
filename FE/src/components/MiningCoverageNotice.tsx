import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, Progress } from 'antd';
import { ACTIVE_STATUSES, getMiningOverview, type MiningOverview } from '@/features/mining-api';
import { coverageRows, describeBatchProgress, formatMissing, summarizeCoverage, unminedBetween } from '@/features/mining-coverage';
import { localizeStage } from '@/i18n';
import { defineMessages, useMessages } from '@/i18n/define';

const MiningPanel = lazy(() => import('./MiningPanel'));

const MSG = defineMessages({
  scope_compare: 'Comparisons', scope_evidence: 'Evidence', scope_report: 'Reports',
  choose: 'Choose what to mine', manage: 'Manage mining',
  activeTitle: 'Mining in progress', activeBody: '{scope} show what has been mined so far and update when the job finishes.',
  emptyTitle: 'Nothing has been mined for this workspace yet', emptyBody: 'Choose a time range, or the whole history, to build its architecture snapshots.',
  emptyViewer: 'A project manager of this workspace can choose a time range, or the whole history, to mine.',
  unknownTitle: 'Mining coverage is unknown', unknownBody: '{mined} commits are mined, but the repository history has not been scanned, so it is unclear how much is missing.',
  partialTitle: 'Partial data: {mined} of {total} commits mined{span}', span: ' ({from} to {to})',
  partialBody: '{scope} only reflect mined commits.', notYet: ' Not yet mined: {list}.',
  skipped: ' Up to {n} commits between the selected revisions were not mined, so the differences can include their changes.',
  noneSkipped: ' No unmined commits fall between the selected revisions.',
}, {
  scope_compare: 'Các phép so sánh', scope_evidence: 'Bằng chứng', scope_report: 'Báo cáo',
  choose: 'Chọn phần cần mining', manage: 'Quản lý mining',
  activeTitle: 'Đang chạy mining', activeBody: '{scope} hiển thị phần đã mining tới lúc này và cập nhật khi tác vụ xong.',
  emptyTitle: 'Workspace này chưa được mining', emptyBody: 'Chọn một khoảng thời gian, hoặc toàn bộ lịch sử, để dựng các ảnh chụp kiến trúc.',
  emptyViewer: 'Quản lý dự án của workspace có thể chọn một khoảng thời gian, hoặc toàn bộ lịch sử, để mining.',
  unknownTitle: 'Chưa rõ mức độ đã mining', unknownBody: 'Đã mining {mined} commit, nhưng lịch sử repository chưa được quét nên chưa rõ còn thiếu bao nhiêu.',
  partialTitle: 'Dữ liệu chưa đủ: đã mining {mined}/{total} commit{span}', span: ' (từ {from} đến {to})',
  partialBody: '{scope} chỉ phản ánh các commit đã mining.', notYet: ' Chưa mining: {list}.',
  skipped: ' Có tới {n} commit giữa hai phiên bản đã chọn chưa được mining, nên phần khác biệt có thể gồm cả thay đổi của chúng.',
  noneSkipped: ' Không có commit chưa mining nào nằm giữa hai phiên bản đã chọn.',
});

type Context = 'compare' | 'evidence' | 'report';
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

/**
 * Tells the user when a page reflects only part of the repository's history: how many commits are mined, which months
 * are missing, live progress while a job runs, and (on Compare) how many unmined commits fall between the two revisions.
 * Renders nothing when the history is fully mined. Only project managers get the button that opens the mining panel.
 */
export default function MiningCoverageNotice({ project, context, canMine, between, onMiningFinished, className }: {
  project: { id: string; name: string } | null;
  context: Context;
  canMine: boolean;
  /** Dates of the two revisions being compared. */
  between?: [string, string];
  onMiningFinished?: () => void;
  className?: string;
}) {
  const m = useMessages(MSG);
  const [overview, setOverview] = useState<{ projectId: string; data: MiningOverview } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const projectId = project?.id ?? '';
  const wasActive = useRef(false);
  const finished = useRef(onMiningFinished);
  useEffect(() => { finished.current = onMiningFinished; }, [onMiningFinished]);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!projectId) return;
    try {
      const data = await getMiningOverview(projectId, signal);
      if (!signal?.aborted) setOverview({ projectId, data });
    } catch { /* the page works without this notice, so a failed lookup stays silent */ }
  }, [projectId]);

  useEffect(() => {
    const controller = new AbortController();
    wasActive.current = false;
    const timer = setTimeout(() => { void refresh(controller.signal); }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [refresh]);

  const data = overview?.projectId === projectId ? overview.data : null;
  const active = data?.activeJob && ACTIVE_STATUSES.includes(data.activeJob.status) ? data.activeJob : null;
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => { void refresh(); }, 3000);
    return () => clearInterval(timer);
  }, [active, refresh]);
  useEffect(() => {
    if (wasActive.current && !active) finished.current?.();
    wasActive.current = !!active;
  }, [active]);

  if (!project || !data) return null;
  const summary = summarizeCoverage(data);
  if (summary.kind === 'complete' && !active) return null;

  const scope = m(`scope_${context}` as const);
  const action = canMine ? <Button size="small" onClick={() => setPanelOpen(true)}>{m(summary.kind === 'empty' ? 'choose' : 'manage')}</Button> : undefined;
  let alert;
  if (active) {
    alert = <Alert type="info" showIcon className={className} action={action} title={m('activeTitle')}
      description={<div className="space-y-1"><span>{m('activeBody', { scope })}</span>
        <Progress percent={active.progress} size="small" status="active" />
        <span className="text-xs">{active.kind === 'mine' ? `${describeBatchProgress(active)} · ` : ''}{localizeStage(active.stage, m.language)}</span></div>} />;
  } else if (summary.kind === 'empty') {
    alert = <Alert type="info" showIcon className={className} action={action} title={m('emptyTitle')} description={m(canMine ? 'emptyBody' : 'emptyViewer')} />;
  } else if (summary.kind === 'unknown') {
    alert = <Alert type="warning" showIcon className={className} action={action} title={m('unknownTitle')} description={m('unknownBody', { mined: summary.mined })} />;
  } else if (summary.kind === 'partial') {
    const skipped = between && data.history ? unminedBetween(coverageRows(data.history.monthly, data.mined.monthly), between[0], between[1]) : 0;
    const span = summary.firstDate && summary.lastDate ? m('span', { from: day(summary.firstDate), to: day(summary.lastDate) }) : '';
    const compareNote = context === 'compare' && between ? m(skipped > 0 ? 'skipped' : 'noneSkipped', { n: skipped }) : '';
    alert = <Alert type="warning" showIcon className={className} action={action}
      title={m('partialTitle', { mined: summary.mined, total: summary.total, span })}
      description={`${m('partialBody', { scope })}${summary.missing.length ? m('notYet', { list: formatMissing(summary.missing) }) : ''}${compareNote}`} />;
  } else {
    return null;
  }

  return <>
    {alert}
    {panelOpen && canMine && <Suspense fallback={null}><MiningPanel project={project} open onClose={() => setPanelOpen(false)} onChanged={() => { void refresh(); finished.current?.(); }} /></Suspense>}
  </>;
}
