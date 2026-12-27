import type { ReactNode } from 'react';
import { Tooltip } from 'antd';
import { Users, Tag as TagIcon, Scale, GitBranch, FileCode2, CalendarDays } from 'lucide-react';
import { languageShares, recentMonths, TECHNOLOGY_KINDS, type LanguageShare, type RepositoryOverview as Overview } from '@/features/repository-overview';
import type { Workspace } from '@/features/workspace-summary';
import type { MonthCount } from '@/features/mining-coverage';
import { defineMessages, useMessages } from '@/i18n/define';
import { formatDate, formatNumber } from '@/i18n/format';

const MSG = defineMessages({
  title: 'About the repository', pending: 'Known after the first scan: languages, technologies, contributors, tags and activity.',
  rescan: 'Scan the repository again to add its technologies, contributors, licence and tags.',
  languages: 'Languages', bySize: 'By the size of the source files; documents and data are not counted.', byFiles: 'By the number of source files.', other: 'Other',
  files: '{count} files', files_one: '1 file', from: 'From {file}',
  framework: 'Built with', data: 'Data', testing: 'Tests', tooling: 'Tools',
  contributors: 'Contributors', contributorsNote: 'Counted by author name in Git: {names}', releases: 'Tags', noReleases: 'None', latest: 'latest {name}, {date}', latestNoDate: 'latest {name}',
  license: 'Licence', noLicense: 'None found', otherLicense: 'Own wording', branch: 'Default branch', size: 'Files', age: 'History',
  activity: 'Commits per month', commits: '{count} commits', commits_one: '1 commit', since: 'since {date}',
}, {
  title: 'Thông tin repository', pending: 'Sẽ có sau lần quét đầu: ngôn ngữ, công nghệ, người đóng góp, tag và nhịp làm việc.',
  rescan: 'Quét lại repository để có thêm công nghệ, người đóng góp, giấy phép và tag.',
  languages: 'Ngôn ngữ', bySize: 'Theo dung lượng file mã nguồn; không tính tài liệu và dữ liệu.', byFiles: 'Theo số file mã nguồn.', other: 'Khác',
  files: '{count} file', from: 'Theo {file}',
  framework: 'Xây dựng bằng', data: 'Dữ liệu', testing: 'Kiểm thử', tooling: 'Công cụ',
  contributors: 'Người đóng góp', contributorsNote: 'Đếm theo tên tác giả trong Git: {names}', releases: 'Tag', noReleases: 'Chưa có', latest: 'mới nhất {name}, {date}', latestNoDate: 'mới nhất {name}',
  license: 'Giấy phép', noLicense: 'Không tìm thấy', otherLicense: 'Nội dung riêng', branch: 'Nhánh mặc định', size: 'Số file', age: 'Lịch sử',
  activity: 'Số commit mỗi tháng', commits: '{count} commit', since: 'từ {date}',
});

const mono = { fontFamily: 'var(--at-font-mono)' };
function size(bytes: number): string {
  const [unit, by] = bytes >= 1e9 ? ['gigabyte', 1e9] as const : bytes >= 1e6 ? ['megabyte', 1e6] as const : ['kilobyte', 1e3] as const;
  return formatNumber(bytes / by, { style: 'unit', unit, maximumFractionDigits: 1 });
}
const percent = (share: number) => (share > 0 && share < 0.001 ? `< ${formatNumber(0.001, { style: 'percent', maximumFractionDigits: 1 })}` : formatNumber(share, { style: 'percent', maximumFractionDigits: 1 }));

/** One bar split by language, with every name and share written under it (colour is never the only sign). */
export function LanguageBar({ rows, by }: { rows: LanguageShare[]; by: 'size' | 'files' }) {
  const m = useMessages(MSG);
  const name = (r: LanguageShare) => r.language ?? m('other');
  return <div>
    <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
      {rows.map(r => <Tooltip key={name(r)} title={`${name(r)} · ${percent(r.share)} · ${by === 'size' ? `${size(r.bytes)} · ` : ''}${m('files', { count: r.files })}`}>
        <span className="block h-full min-w-1" style={{ flex: `${r.share} 1 0`, background: r.color }} />
      </Tooltip>)}
    </div>
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm" aria-label={m('languages')}>
      {rows.map(r => <li key={name(r)} className="flex items-center gap-2">
        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full border border-[var(--at-text)]/20" style={{ background: r.color }} />
        <span className="font-semibold text-[var(--at-text)]">{name(r)}</span><span className="text-[var(--at-muted)] tabular-nums">{percent(r.share)}</span>
      </li>)}
    </ul>
    <p className="mt-2 text-xs text-[var(--at-muted)]">{m(by === 'size' ? 'bySize' : 'byFiles')}</p>
  </div>;
}

function Activity({ months }: { months: MonthCount[] }) {
  const m = useMessages(MSG);
  const top = Math.max(...months.map(x => x.commits), 1);
  const month = (key: string) => formatDate(`${key}-15`, { month: 'short', year: 'numeric', day: undefined });
  return <div style={{ width: `min(100%, ${Math.max(months.length, 5) * 2.25}rem)` }}>
    <h4 className="at-label uppercase text-[var(--at-muted)]" style={mono}>{m('activity')}</h4>
    <ul className="mt-2 flex h-16 items-end gap-1 border-b border-[var(--at-line-strong)]">
      {months.map(x => <Tooltip key={x.month} title={`${month(x.month)}: ${m('commits', { count: x.commits })}`}>
        <li className="flex h-full flex-1 items-end" aria-label={`${month(x.month)}: ${m('commits', { count: x.commits })}`}>
          <span className="block w-full rounded-t-[4px] bg-[var(--at-accent)]" style={{ height: x.commits ? `${Math.max(4, (x.commits / top) * 100)}%` : 0 }} />
        </li>
      </Tooltip>)}
    </ul>
    <p className="mt-1 flex justify-between text-xs text-[var(--at-muted)]"><span>{month(months[0].month)}</span>{months.length > 1 && <span>{month(months[months.length - 1].month)}</span>}</p>
  </div>;
}

function Fact({ icon: Icon, label, value, note }: { icon: typeof Users; label: string; value: ReactNode; note?: ReactNode }) {
  return <div className="min-w-0">
    <dt className="at-label flex items-center gap-1.5 uppercase text-[var(--at-muted)]" style={mono}><Icon size={13} aria-hidden="true" />{label}</dt>
    <dd className="mt-1 text-sm font-semibold text-[var(--at-text)] break-words">{value}{note && <span className="block text-xs font-normal text-[var(--at-muted)]">{note}</span>}</dd>
  </div>;
}

function Facts({ o, since }: { o: Overview; since: string | null }) {
  const m = useMessages(MSG);
  const people = o.contributors.top.map(p => p.name).join(', ') + (o.contributors.count > o.contributors.top.length ? '…' : '');
  return <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
    {o.contributors.count > 0 && <Fact icon={Users} label={m('contributors')} value={<Tooltip title={m('contributorsNote', { names: people })}><span tabIndex={0} className="cursor-help underline decoration-dotted underline-offset-4">{formatNumber(o.contributors.count)}</span></Tooltip>} />}
    <Fact icon={TagIcon} label={m('releases')} value={o.tags ? formatNumber(o.tags) : m('noReleases')}
      note={o.latestTag && (o.latestTag.date ? m('latest', { name: o.latestTag.name, date: formatDate(o.latestTag.date) }) : m('latestNoDate', { name: o.latestTag.name }))} />
    <Fact icon={Scale} label={m('license')} value={o.license === 'other' ? m('otherLicense') : o.license ?? m('noLicense')} />
    <Fact icon={FileCode2} label={m('size')} value={formatNumber(o.files)} note={size(o.bytes)} />
    {o.branch && <Fact icon={GitBranch} label={m('branch')} value={o.branch} />}
    {since && <Fact icon={CalendarDays} label={m('age')} value={m('since', { date: formatDate(since) })} />}
  </dl>;
}

/** What the repository is written in, built with, and how it is worked on; read by the last scan. */
export default function RepositoryOverview({ workspace: w, monthly }: { workspace: Workspace; monthly: readonly MonthCount[] }) {
  const m = useMessages(MSG);
  const o = w.overview, languages = languageShares(o, w.suitability), months = recentMonths(monthly);
  return <section aria-labelledby="repository-title" className="bg-[var(--at-panel)] border border-[var(--at-line)] p-5 space-y-5">
    <h3 id="repository-title" className="text-sm font-bold text-[var(--at-text)] tracking-wide uppercase">{m('title')}</h3>
    {!languages.rows.length && !o ? <p className="text-xs text-[var(--at-muted)]">{m('pending')}</p> : <>
      {o?.about && <p className="max-w-prose text-sm leading-relaxed text-[var(--at-text)]">{o.about.text} <span className="text-xs text-[var(--at-muted)]">({m('from', { file: o.about.from })})</span></p>}
      {languages.rows.length > 0 && <LanguageBar {...languages} />}
      {!!o?.technologies.length && <dl className="space-y-2 text-sm">
        {TECHNOLOGY_KINDS.map(kind => ({ kind, names: o.technologies.filter(t => t.kind === kind).map(t => t.name) })).filter(g => g.names.length).map(g =>
          <div key={g.kind} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <dt className="w-28 shrink-0 text-xs text-[var(--at-muted)]">{m(g.kind)}</dt>
            <dd className="flex flex-wrap gap-1.5">{g.names.map(n => <span key={n} className="border border-[var(--at-line)] bg-[var(--at-page)] px-2 py-0.5 text-xs text-[var(--at-text)]">{n}</span>)}</dd>
          </div>)}
      </dl>}
      {o ? <Facts o={o} since={w.firstCommitDate} /> : w.canMaintain && <p className="text-xs text-[var(--at-muted)]">{m('rescan')}</p>}
      {months.length > 0 && <Activity months={months} />}
    </>}
  </section>;
}
