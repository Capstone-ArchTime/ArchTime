import { useEffect, useState } from 'react';
import Term from '@/components/Term';
import { Alert, Button, Skeleton, Tag, Tooltip } from 'antd';
import { busiestFiles, getOnboardingGuide, guideRows } from '@/features/onboarding-guide';
import type { HotspotLevel, OnboardingGuide } from '@/features/onboarding-guide';
import { formatDate } from '@/i18n/format';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  intro: 'Computed from the code and its Git history, not by an AI: read a component after the ones it uses, and take care where the code changes often.',
  basis: 'Snapshot {version} ({date}). Components from {source}.', fromMapping: 'the architecture map', fromFolders: 'the folders (no architecture map yet)',
  order: 'Reading order', foundation: 'Uses nothing else', buildsOnTag: 'Builds on earlier steps', cycle: 'Read together',
  cycleTip: 'These components import each other, so neither can be read first.', foundationTip: 'It uses no other component.',
  buildsOn: 'Builds on: {list}', files: '{count} files', files_one: '1 file', usedBy: 'used {count} times by others', usedBy_one: 'used once by others',
  hot: 'Changes often', active: 'Changing', stable: 'Stable',
  hotTip: 'Among the most changed parts in the last {days} days: read it carefully and ask before changing it.',
  activeTip: 'Changed now and then in the last {days} days.', stableTip: 'Hardly changed in the last {days} days: a calm place to start.',
  commits: '{count} commits in {days} days', commits_one: '1 commit in {days} days',
  busiest: 'Files changed most in the last {days} days', noHotspots: 'How often the code changes is not shown yet: this workspace\'s history was read before changed files were recorded, and the server no longer has its clone. Scanning the repository again records it.',
  gitFailed: 'How often the code changes could not be read from the Git history.', truncated: 'Only the latest commits of the window were counted.',
  showAll: 'Show all {count} steps', showLess: 'Show fewer', failed: 'Could not load where to start.', retry: 'Retry', openOnMap: 'Open {name} on the map',
}, {
  intro: 'Tính từ mã nguồn và lịch sử Git, không dùng AI: đọc một thành phần sau những thành phần nó dùng, và cẩn trọng ở chỗ mã hay thay đổi.',
  basis: 'Snapshot {version} ({date}). Thành phần lấy từ {source}.', fromMapping: 'bản đồ kiến trúc', fromFolders: 'các thư mục (chưa có bản đồ kiến trúc)',
  order: 'Thứ tự đọc', foundation: 'Không dùng gì khác', buildsOnTag: 'Dựa trên các bước trước', cycle: 'Đọc cùng nhau',
  cycleTip: 'Các thành phần này import lẫn nhau nên không thể đọc riêng cái nào trước.', foundationTip: 'Nó không dùng thành phần nào khác.',
  buildsOn: 'Dựa trên: {list}', files: '{count} tệp', usedBy: 'được nơi khác dùng {count} lần',
  hot: 'Hay thay đổi', active: 'Đang thay đổi', stable: 'Ổn định',
  hotTip: 'Thuộc nhóm thay đổi nhiều nhất trong {days} ngày gần đây: đọc kỹ và hỏi trước khi sửa.',
  activeTip: 'Có thay đổi trong {days} ngày gần đây.', stableTip: 'Hầu như không đổi trong {days} ngày gần đây: chỗ dễ bắt đầu.',
  commits: '{count} commit trong {days} ngày',
  busiest: 'Các tệp thay đổi nhiều nhất trong {days} ngày gần đây', noHotspots: 'Chưa hiển thị mức độ thay đổi: lịch sử của không gian làm việc này được đọc trước khi ArchTime lưu danh sách tệp thay đổi, và máy chủ không còn bản clone. Quét lại repository để lưu.',
  gitFailed: 'Không đọc được mức độ thay đổi từ lịch sử Git.', truncated: 'Chỉ đếm các commit mới nhất trong khoảng thời gian.',
  showAll: 'Xem cả {count} bước', showLess: 'Thu gọn', failed: 'Không tải được phần bắt đầu từ đâu.', retry: 'Thử lại', openOnMap: 'Mở {name} trên bản đồ',
});

// The themes give tags four tones (accent, green, red, gold): red, gold and green for how often the code changes.
const LEVEL_COLOR: Record<HotspotLevel, string> = { hot: 'red', active: 'gold', stable: 'green' };
const SHOWN = 8;

/**
 * Where a newcomer should start in a workspace: the reading order of its components and where the code changes often.
 * It reads the latest snapshot's; a page that shows a chosen snapshot reads and checks its own guide and gives it to
 * ReadingOrder. What was read is kept with the workspace it belongs to, so another's is never shown in its place.
 */
export default function WhereToStart({ projectId, onOpen, names }: { projectId: string } & Pick<ReadingOrderProps, 'onOpen' | 'names'>) {
  const m = useMessages(MSG);
  const [read, setRead] = useState<{ projectId: string; guide?: OnboardingGuide; error?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getOnboardingGuide(projectId, controller.signal)
      .then(guide => { if (!controller.signal.aborted) setRead({ projectId, guide }); })
      .catch(e => { if (!controller.signal.aborted) setRead({ projectId, error: e instanceof Error && e.message ? e.message : translate(MSG, 'failed') }); });
    return () => controller.abort();
  }, [projectId, attempt]);

  const own = read?.projectId === projectId ? read : null;
  if (own?.error) return <Alert type="warning" showIcon title={m('failed')} description={own.error} action={<Button size="small" onClick={() => { setRead(null); setAttempt(a => a + 1); }}>{m('retry')}</Button>} />;
  if (!own?.guide) return <Skeleton active paragraph={{ rows: 4 }} />;
  return <ReadingOrder guide={own.guide} onOpen={onOpen} names={names} />;
}

interface ReadingOrderProps {
  guide: OnboardingGuide;
  /** A component's name opens it on the map (only when the guide's components are the map's, not folders). */
  onOpen?: (componentId: string) => void;
  /** The names the map shows (a numbered cluster gets its central member), so both say the same. */
  names?: ReadonlyMap<string, string>;
  /** Leaves out file paths and the commit's hash. */
  plain?: boolean;
}

/** One guide, drawn: it asks for nothing, so what it says is what its page read and checked. */
export function ReadingOrder({ guide, onOpen, names: shownNames, plain = false }: ReadingOrderProps) {
  const m = useMessages(MSG);
  const [all, setAll] = useState(false);
  const days = guide.hotspots?.window.days ?? 90;
  const rows = guideRows(guide);
  const shown = all ? rows : rows.slice(0, SHOWN);
  const busy = busiestFiles(guide);
  const opens = !!onOpen && guide.source === 'mapping';
  const reasonTag = (reason: (typeof rows)[number]['reason']) => reason === 'cycle'
    ? <Tooltip title={m('cycleTip')}><Tag color="blue">{m('cycle')}</Tag></Tooltip>
    : reason === 'foundation' ? <Tooltip title={m('foundationTip')}><Tag>{m('foundation')}</Tag></Tooltip> : null;

  return <div className="space-y-3">
    <p className="text-sm text-[var(--at-muted)]">{m('intro')}</p>
    {!plain && <p className="text-xs text-[var(--at-muted)]">{m.rich('basis', {
      version: <Term key="v" id="snapshot">{guide.snapshot.version}</Term>, date: formatDate(guide.snapshot.date), source: guide.source === 'mapping' ? m('fromMapping') : m('fromFolders'),
    })}</p>}
    {!guide.hotspots && <Alert type="info" showIcon title={guide.hotspotsUnavailable === 'git-failed' ? m('gitFailed') : m('noHotspots')} />}
    <section aria-label={m('order')}>
      <ol className="space-y-2">
        {shown.map(row => <li key={row.order} className="flex gap-3 rounded border border-[var(--at-line)] bg-[var(--at-panel-2)] p-3">
          <span className="font-mono text-sm text-[var(--at-muted)] w-6 shrink-0 text-right">{row.order}.</span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium" title={row.names.some((n, i) => shownNames?.get(row.componentIds[i] ?? '') && shownNames.get(row.componentIds[i]) !== n) ? row.names.join(' · ') : undefined}>{opens
                ? row.names.map((n, i) => shownNames?.get(row.componentIds[i] ?? '') ?? n).map((name, i) => <span key={row.componentIds[i] ?? name}>{i > 0 && ' · '}<button type="button" className="text-left hover:text-[var(--at-link)] hover:underline" onClick={() => onOpen!(row.componentIds[i])} title={m('openOnMap', { name })}>{name}</button></span>)
                : row.names.map((n, i) => shownNames?.get(row.componentIds[i] ?? '') ?? n).join(' · ')}</span>
              {reasonTag(row.reason)}
              {row.level && <Tooltip title={m(`${row.level}Tip` as 'hotTip', { days })}><Tag color={LEVEL_COLOR[row.level]}>{m(row.level)}</Tag></Tooltip>}
            </div>
            <p className="text-xs text-[var(--at-muted)]">
              {[m('files', { count: row.files }), row.usedBy ? m('usedBy', { count: row.usedBy }) : null,
                row.commits !== null ? m('commits', { count: row.commits, days }) : null].filter(Boolean).join(' · ')}
            </p>
            {row.buildsOn.length > 0 && <p className="text-xs text-[var(--at-muted)]">{m('buildsOn', { list: row.buildsOn.join(', ') })}</p>}
          </div>
        </li>)}
      </ol>
      {rows.length > SHOWN && <Button type="link" size="small" className="px-0" onClick={() => setAll(a => !a)}>{all ? m('showLess') : m('showAll', { count: rows.length })}</Button>}
    </section>
    {!plain && busy.length > 0 && <section aria-label={m('busiest', { days })} className="space-y-1">
      <p className="text-sm font-medium">{m('busiest', { days })}</p>
      <ul className="space-y-0.5">
        {busy.map(f => <li key={f.file} className="flex justify-between gap-3 text-xs">
          <code className="truncate">{f.file}</code>
          <span className="shrink-0 text-[var(--at-muted)]">{m('commits', { count: f.commits, days })}</span>
        </li>)}
      </ul>
      {guide.hotspots?.truncated && <p className="text-xs text-[var(--at-muted)]">{m('truncated')}</p>}
    </section>}
  </div>;
}
