import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { App, Button, Tag, Tooltip } from 'antd';
import { AlertTriangle, ArrowRight, Check, GitMerge, Undo2, X } from 'lucide-react';
import { changeKey, getChangeReviews, isLowEvidence, reviewChange, reviewCounts, LOW_EVIDENCE_FILES } from '@/features/change-review';
import type { ChangeReview, ReviewStatus } from '@/features/change-review';
import { CHANGE_KINDS, CHANGE_LABELS, changeRows, hasStructuralChange, linkStrength } from '@/features/component-matching';
import type { ChangeKind, ChangeRow, ComponentMatchResult, MatchedComponent } from '@/features/component-matching';
import { onlyAlgorithmChanged } from '@/features/architecture/grouping-state';
import { serializeHash } from '@/features/architecture/url-state';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  split: 'Split', merged: 'Merged', restructured: 'Restructured', added: 'Added', removed: 'Removed', renamed: 'Renamed', kept: 'Kept',
  files: '({count} files)', files_one: '(1 file)', showFewer: 'Show fewer', showAll: 'Show all {n} files', became: 'became',
  missing: 'Not grouped into components yet: {list}. Both revisions need components before they can be matched.', missingOpen: 'Open {name} to group its components',
  missingAsk: 'Ask a project manager of this workspace to group them. The file comparison below does not need components.',
  evidence: 'Evidence: {count} shared files', evidence_one: 'Evidence: 1 shared file', title: 'Component Matching',
  intro: 'Which component became which. Components are matched through the files they share, not by name, so a component renamed by a new grouping is still recognised.',
  matching: 'Matching components…', openBase: 'Open base revision in workspace', openTarget: 'Open target revision in workspace', label: 'Component matching',
  swapped: 'The target revision is older than the base, so it is shown as "before".', stale: 'The components of {list} were grouped from an older analysis; regenerate them in the workspace for an exact match.', and: ' and ',
  regrouped: 'ArchTime read or grouped these two revisions in different ways, so the changes below may come from ArchTime and not from the code. They cannot be confirmed or rejected.',
  regroupedGenerate: 'To compare them, regenerate the components of {list} in the workspace.',
  regroupedMine: 'To compare them, mine both revisions again. This page then names the components to regenerate, if any.',
  kept_files: '{n} files kept', moved: '{n} moved', noStructural: 'No structural change: every component continues with the same files.',
  hideKept: 'Hide unchanged components', showKept: 'Show {count} unchanged components', showKept_one: 'Show 1 unchanged component',
  moves: '{n} files treated as moved (same unique file name in a new folder)', movesGit: '{n} files moved or renamed (Git recognises them by their content)',
  // CF-07: review of detected changes (design 09 §4)
  st_detected: 'Detected', st_confirmed: 'Confirmed', st_rejected: 'Rejected', lowEvidence: 'Low evidence',
  lowEvidenceTip: 'Touches a component of fewer than {n} files: such changes were often not real in the evaluation.',
  confirm: 'Confirm', reject: 'Reject', undo: 'Undo', reviewFailed: 'Could not save the decision.', reviewedBy: 'Decided by a manager',
  olderGrouping: 'Decided on an older grouping',
  olderGroupingTip: 'One of the two snapshots was grouped again after this decision, so these components may now hold other files. Check the change and decide again.',
  counts: '{confirmed} confirmed · {rejected} rejected · {detected} not reviewed yet', countsLow: ' · {n} low evidence',
  method: 'Detected changes are suggestions: in our evaluation of an earlier version of the grouping, about 1 in 3 reported changes was confirmed by annotators. A manager confirms or rejects them here.',
}, {
  split: 'Tách', merged: 'Gộp', restructured: 'Tái cấu trúc', added: 'Thêm', removed: 'Xoá', renamed: 'Đổi tên', kept: 'Giữ nguyên',
  files: '({count} tệp)', showFewer: 'Thu gọn', showAll: 'Hiện cả {n} tệp', became: 'trở thành',
  missing: 'Chưa được nhóm thành thành phần: {list}. Cả hai phiên bản cần có thành phần thì mới đối chiếu được.', missingOpen: 'Mở {name} để nhóm thành phần',
  missingAsk: 'Hãy nhờ quản lý dự án của không gian làm việc này nhóm giúp. Phần so sánh tệp bên dưới không cần thành phần.',
  evidence: 'Bằng chứng: {count} tệp dùng chung', title: 'Đối chiếu thành phần',
  intro: 'Thành phần nào trở thành thành phần nào. Thành phần được đối chiếu qua các tệp dùng chung, không theo tên, nên thành phần bị đổi tên do cách nhóm mới vẫn được nhận ra.',
  matching: 'Đang đối chiếu thành phần…', openBase: 'Mở phiên bản gốc trong không gian làm việc', openTarget: 'Mở phiên bản đích trong không gian làm việc', label: 'Đối chiếu thành phần',
  swapped: 'Phiên bản đích cũ hơn bản gốc, nên được hiển thị là "trước".', stale: 'Các thành phần của {list} được nhóm từ một lần phân tích cũ hơn; hãy tạo lại trong không gian làm việc để đối chiếu chính xác.', and: ' và ',
  regrouped: 'ArchTime đã đọc hoặc nhóm hai phiên bản này theo cách khác nhau, nên các thay đổi dưới đây có thể đến từ ArchTime chứ không phải từ mã nguồn. Không thể xác nhận hay bác bỏ chúng.',
  regroupedGenerate: 'Để đối chiếu, hãy tạo lại các thành phần của {list} trong không gian làm việc.',
  regroupedMine: 'Để đối chiếu, hãy mine lại cả hai phiên bản. Sau đó trang này nêu các thành phần cần tạo lại, nếu có.',
  kept_files: '{n} tệp giữ nguyên', moved: '{n} chuyển chỗ', noStructural: 'Không có thay đổi cấu trúc: mọi thành phần vẫn giữ các tệp như cũ.',
  hideKept: 'Ẩn các thành phần không đổi', showKept: 'Hiện {count} thành phần không đổi',
  moves: '{n} tệp được coi là chuyển chỗ (cùng tên tệp duy nhất ở thư mục mới)', movesGit: '{n} tệp chuyển chỗ hoặc đổi tên (Git nhận ra qua nội dung)',
  st_detected: 'Phát hiện', st_confirmed: 'Đã xác nhận', st_rejected: 'Bị bác bỏ', lowEvidence: 'Ít bằng chứng',
  lowEvidenceTip: 'Chạm tới thành phần có ít hơn {n} tệp: trong đánh giá, các thay đổi như vậy thường không có thật.',
  confirm: 'Xác nhận', reject: 'Bác bỏ', undo: 'Hoàn tác', reviewFailed: 'Không lưu được quyết định.', reviewedBy: 'Do người quản lý quyết định',
  olderGrouping: 'Quyết định trên phiên bản nhóm cũ',
  olderGroupingTip: 'Một trong hai ảnh chụp đã được nhóm lại sau quyết định này, nên các thành phần có thể đã chứa tệp khác. Hãy xem lại thay đổi và quyết định lại.',
  counts: '{confirmed} đã xác nhận · {rejected} bị bác bỏ · {detected} chưa xem xét', countsLow: ' · {n} ít bằng chứng',
  method: 'Thay đổi phát hiện tự động chỉ là gợi ý: trong đánh giá của nhóm trên phiên bản gom nhóm trước đây, khoảng 1/3 thay đổi được báo cáo được người gán nhãn xác nhận. Người quản lý xác nhận hoặc bác bỏ chúng tại đây.',
});

const mono = { fontFamily: 'var(--at-font-mono)' };

const COLORS: Record<ChangeKind, string> = {
  split: 'var(--at-warn)', merged: 'var(--at-warn)', restructured: 'var(--at-warn)', added: 'var(--at-success)', removed: 'var(--at-danger)', renamed: 'var(--at-link)', kept: 'var(--at-muted)',
};

const FILES_SHOWN = 20;

function Badge({ kind }: { kind: ChangeKind }) {
  const color = COLORS[kind];
  const m = useMessages(MSG);
  return (
    <span className="px-2 py-0.5 at-label uppercase border" style={{ ...mono, color, borderColor: `color-mix(in srgb, ${color} 20%, transparent)`, background: `color-mix(in srgb, ${color} 10%, transparent)` }}>
      {m(kind) || CHANGE_LABELS[kind]}
    </span>
  );
}

function Names({ list }: { list: MatchedComponent[] }) {
  const m = useMessages(MSG);
  if (!list.length) return <span className="text-[var(--at-muted)]">—</span>;
  return (
    <span className="inline-flex flex-wrap gap-x-2 gap-y-1">
      {list.map((c, i) => (
        <span key={c.id} className="text-[var(--at-text)]">
          {c.name} <span className="at-caption text-[var(--at-muted)] font-mono" style={mono}>{m('files', { count: c.files })}</span>
          {i < list.length - 1 && <span className="text-[var(--at-muted)]">,</span>}
        </span>
      ))}
    </span>
  );
}

function Files({ files }: { files: string[] }) {
  const [all, setAll] = useState(false);
  const m = useMessages(MSG);
  const shown = all ? files : files.slice(0, FILES_SHOWN);
  return (
    <>
      <ul className="mt-1 space-y-0.5 at-caption font-mono text-[var(--at-muted)] break-all" style={mono}>
        {shown.map(f => <li key={f}>{f}</li>)}
      </ul>
      {files.length > FILES_SHOWN && (
        <button type="button" onClick={() => setAll(v => !v)} className="mt-1 at-caption text-[var(--at-link)] hover:underline">
          {all ? m('showFewer') : m('showAll', { n: files.length })}
        </button>
      )}
    </>
  );
}

const STATUS_COLOR: Record<ReviewStatus, string | undefined> = { detected: undefined, confirmed: 'green', rejected: 'red' };

/** `regrouped`: the change cannot be decided on (ComponentMatchResult.regrouped); an earlier decision can still be taken back. */
function Row({ row, review, onReview, regrouped }: { row: ChangeRow; review?: ChangeReview; onReview?: (status: ReviewStatus) => Promise<void>; regrouped?: boolean }) {
  const shared = row.links.reduce((n, l) => n + l.shared.length, 0);
  const m = useMessages(MSG);
  const [busy, setBusy] = useState(false);
  const status: ReviewStatus = review?.status ?? 'detected';
  const decide = async (next: ReviewStatus) => { setBusy(true); try { await onReview?.(next); } finally { setBusy(false); } };
  return (
    <div className="p-5 hover:bg-[var(--at-panel-2)]/50 transition-colors">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Badge kind={row.kind} />
        {row.structural && <Tooltip title={review?.note || (status !== 'detected' ? m('reviewedBy') : undefined)}><Tag className="m-0" color={STATUS_COLOR[status]}>{m(`st_${status}`)}</Tag></Tooltip>}
        {row.structural && status !== 'detected' && review?.stale && <Tooltip title={m('olderGroupingTip')}><Tag className="m-0" color="orange">{m('olderGrouping')}</Tag></Tooltip>}
        {row.structural && isLowEvidence(row) && <Tooltip title={m('lowEvidenceTip', { n: LOW_EVIDENCE_FILES })}><Tag className="m-0" color="gold">{m('lowEvidence')}</Tag></Tooltip>}
        {row.structural && onReview && !(regrouped && status === 'detected') && <span className="ml-auto flex gap-1">
          {!regrouped && (status === 'detected' || review?.stale) ? <>
            <Button size="small" icon={<Check size={13} />} loading={busy} onClick={() => decide('confirmed')}>{m('confirm')}</Button>
            <Button size="small" icon={<X size={13} />} loading={busy} onClick={() => decide('rejected')}>{m('reject')}</Button>
            {status !== 'detected' && <Button size="small" type="text" icon={<Undo2 size={13} />} loading={busy} onClick={() => decide('detected')}>{m('undo')}</Button>}
          </> : <Button size="small" type="text" icon={<Undo2 size={13} />} loading={busy} onClick={() => decide('detected')}>{m('undo')}</Button>}
        </span>}
      </div>
      <div className="text-sm font-bold flex flex-wrap items-center gap-2 mb-1">
        <Names list={row.before} />
        <ArrowRight size={14} className="text-[var(--at-link)] shrink-0" aria-label={m('became')} />
        <Names list={row.after} />
      </div>
      <p className="text-xs text-[var(--at-muted)]">{row.explanation}</p>
      {row.links.length > 0 && (
        <details className="mt-3 group">
          <summary className="cursor-pointer text-xs text-[var(--at-link)] select-none">{m('evidence', { count: shared })}</summary>
          <div className="mt-2 space-y-3 border-l border-[var(--at-line)] pl-3">
            {row.links.map(l => (
              <div key={`${l.before}>${l.after}`}>
                <div className="text-xs text-[var(--at-text)]">{l.beforeName} → {l.afterName}</div>
                <div className="at-caption text-[var(--at-muted)]">{linkStrength(l)}</div>
                <Files files={l.shared} />
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

const workspaceLink = (projectId: string, snapshotId: string) => `/workspace/${projectId}${serializeHash({ project: projectId, snapshot: snapshotId })}`;

export default function ComponentMatchPanel({ projectId, baseId, targetId, result, error, loading, missing = [], canReview = false }: {
  projectId: string;
  baseId: string;
  targetId: string;
  result: ComponentMatchResult | null;
  error: string | null;
  loading: boolean;
  /** The revisions without components, when that is the error: only these are opened from here. */
  missing?: readonly { id: string; name: string }[];
  /** Managers confirm or reject detected changes (CF-07); everyone sees the decisions. */
  canReview?: boolean;
}) {
  const [showKept, setShowKept] = useState(false);
  const m = useMessages(MSG);
  const { message } = App.useApp();
  // Decisions are kept with the pair they belong to, so a new comparison never shows the previous one's.
  const pair = result ? `${result.before.snapshot.id}>${result.after.snapshot.id}` : '';
  const [reviews, setReviews] = useState<{ pair: string; map: Map<string, ChangeReview> }>({ pair: '', map: new Map() });
  useEffect(() => {
    if (!result) return;
    const controller = new AbortController();
    getChangeReviews(projectId, result.before.snapshot.id, result.after.snapshot.id, controller.signal)
      .then(map => setReviews({ pair: `${result.before.snapshot.id}>${result.after.snapshot.id}`, map }))
      .catch(() => undefined);
    return () => controller.abort();
  }, [projectId, result]);
  const decisions = reviews.pair === pair ? reviews.map : new Map<string, ChangeReview>();

  const review = async (row: ChangeRow, status: ReviewStatus) => {
    if (!result) return;
    try {
      const saved = await reviewChange(projectId, { before: result.before.snapshot.id, after: result.after.snapshot.id, changeKey: changeKey(row), status });
      setReviews(cur => {
        const map = new Map(cur.pair === pair ? cur.map : []);
        if (status === 'detected') map.delete(saved.changeKey); else map.set(saved.changeKey, saved);
        return { pair, map };
      });
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('reviewFailed'));
    }
  };

  const header = (
    <div className="mb-4">
      <h3 className="text-sm font-bold text-[var(--at-text)] tracking-wide uppercase flex items-center gap-2">
        <GitMerge size={16} className="text-[var(--at-link)]" />
        {m('title')}
      </h3>
      <p className="text-xs text-[var(--at-muted)] mt-1 max-w-3xl">
        {m('intro')}
      </p>
    </div>
  );

  if (loading) {
    return <section className="shrink-0">{header}<div className="bg-[var(--at-panel)] border border-[var(--at-line)] p-5 text-xs text-[var(--at-muted)]">{m('matching')}</div></section>;
  }
  if (error) {
    return (
      <section className="shrink-0">
        {header}
        <div className="bg-[var(--at-panel)] border border-[var(--at-warn)]/30 p-5 text-xs text-[var(--at-text)] space-y-3" role="status">
          <div className="flex items-start gap-2"><AlertTriangle size={14} className="text-[var(--at-warn)] shrink-0 mt-0.5" /><span>{missing.length ? m('missing', { list: missing.map(s => s.name).join(m('and')) }) : error}</span></div>
          {missing.length > 0 && !canReview && <p>{m('missingAsk')}</p>}
          <div className="flex flex-wrap gap-4">
            {missing.length ? canReview && missing.map(s => <Link key={s.id} className="text-[var(--at-link)] hover:underline" to={workspaceLink(projectId, s.id)}>{m('missingOpen', { name: s.name })}</Link>)
              : baseId !== targetId && <>
                <Link className="text-[var(--at-link)] hover:underline" to={workspaceLink(projectId, baseId)}>{m('openBase')}</Link>
                <Link className="text-[var(--at-link)] hover:underline" to={workspaceLink(projectId, targetId)}>{m('openTarget')}</Link>
              </>}
          </div>
        </div>
      </section>
    );
  }
  if (!result) return null;

  const rows = changeRows(result);
  const kept = rows.filter(r => !r.structural).length;
  const visible = showKept ? rows : rows.filter(r => r.structural);
  const { summary, files } = result.matching;
  const swapped = result.before.snapshot.id !== baseId;
  // A grouping that is old only because the algorithm is newer still matches its files: `regrouped` says when it does not compare.
  const stale = [result.before, result.after].filter(s => s.stale && !onlyAlgorithmChanged(s)).map(s => s.snapshot.hash);
  // Regenerating takes away the AI names and the confirmation, so only the sides that need it are named.
  const regenerate = (result.regenerate ?? ['before', 'after'] as const).map(side => result[side].snapshot.hash);

  return (
    <section className="shrink-0" aria-label={m('label')}>
      {header}

      {(swapped || result.regrouped || stale.length > 0) && (
        <div className="mb-3 space-y-1 text-xs text-[var(--at-warn)]">
          {swapped && <p>{m('swapped')}</p>}
          {result.regrouped && <p className="max-w-3xl">{m('regrouped')} {result.extraction?.comparable === false ? m('regroupedMine') : m('regroupedGenerate', { list: regenerate.join(m('and')) })}</p>}
          {stale.length > 0 && <p>{m('stale', { list: stale.join(m('and')) })}</p>}
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        {CHANGE_KINDS.filter(k => summary[k] > 0).map(k => (
          <div key={k} className="flex items-center gap-2 bg-[var(--at-panel-2)] border border-[var(--at-line)] px-3 py-2">
            <Badge kind={k} />
            <span className="text-sm font-bold font-mono text-[var(--at-text)]" style={mono}>{summary[k]}</span>
          </div>
        ))}
        <div className="flex items-center gap-3 bg-[var(--at-panel-2)] border border-[var(--at-line)] px-3 py-2 at-caption text-[var(--at-muted)] font-mono" style={mono}>
          <span>{m('kept_files', { n: files.common })}</span>
          {files.moved > 0 && <span>{m('moved', { n: files.moved })}</span>}
          <span className="text-[var(--at-success)]">+{files.added}</span>
          <span className="text-[var(--at-danger)]">-{files.removed}</span>
        </div>
      </div>

      {!hasStructuralChange(summary) ? (
        <p className="mb-3 text-xs text-[var(--at-muted)]">{m('noStructural')}</p>
      ) : !result.regrouped && (() => {
        const c = reviewCounts(rows, decisions);
        return <div className="mb-3 space-y-1 text-xs">
          <p className="font-mono text-[var(--at-text)]" style={mono}>{m('counts', c)}{c.lowEvidence ? m('countsLow', { n: c.lowEvidence }) : ''}</p>
          <p className="max-w-3xl text-[var(--at-muted)]">{m('method')}</p>
        </div>;
      })()}

      <div className="bg-[var(--at-panel)] border border-[var(--at-line)] overflow-hidden divide-y divide-[var(--at-line)]">
        {visible.map(r => <Row key={r.key} row={r} review={decisions.get(changeKey(r))} onReview={canReview ? status => review(r, status) : undefined} regrouped={result.regrouped} />)}
        {kept > 0 && (
          <button type="button" onClick={() => setShowKept(v => !v)} className="w-full p-3 text-xs text-[var(--at-link)] hover:bg-[var(--at-panel-2)]/50 text-left">
            {showKept ? m('hideKept') : m('showKept', { count: kept })}
          </button>
        )}
      </div>

      {result.matching.moves.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-[var(--at-link)] select-none">
            {m(result.matching.moveSource === 'git' ? 'movesGit' : 'moves', { n: result.matching.moves.length })}
          </summary>
          <ul className="mt-2 space-y-0.5 at-caption font-mono text-[var(--at-muted)] break-all" style={mono}>
            {result.matching.moves.map(mv => <li key={mv.from}>{mv.from} → {mv.to}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
