import { useEffect, useState } from 'react';
import { Alert, Empty, Input, Spin, Tag } from 'antd';
import { Boxes, FolderGit2, Search } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { FIXTURES } from '@/features/architecture/fixtures';
import { parseHash } from '@/features/architecture/url-state';
import { getWorkspaces, mayHaveSnapshots, nextStep } from '@/features/workspace-summary';
import type { Workspace } from '@/features/workspace-summary';
import { statusView } from '@/features/my-work';
import { translateOr } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { defineMessages, message, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  sample: 'Sample', loadFailed: 'Could not load your workspaces.', title: 'Architecture Map',
  intro: 'Open a repository to explore its architecture in a full-screen workspace: layers on the left, the diagram in the middle, details on the right.',
  search: 'Search workspaces', yours: 'Your workspaces', open: 'Open architecture', noMatch: 'No workspace matches "{q}".',
  none: 'No workspaces yet. {link} to see its architecture.', addRepo: 'Add a repository', samples: 'Samples',
  lastCommit: 'Open architecture · last commit {date}', ready: '{count} with an architecture to open', ready_one: '1 with an architecture to open',
}, {
  sample: 'Bản mẫu', loadFailed: 'Không tải được các không gian làm việc của bạn.', title: 'Bản đồ kiến trúc',
  intro: 'Mở một repository để khám phá kiến trúc trong không gian làm việc toàn màn hình: các lớp ở bên trái, sơ đồ ở giữa, chi tiết ở bên phải.',
  search: 'Tìm không gian làm việc', yours: 'Không gian làm việc của bạn', open: 'Mở kiến trúc', noMatch: 'Không có không gian làm việc nào khớp "{q}".',
  none: 'Chưa có không gian làm việc nào. {link} để xem kiến trúc của nó.', addRepo: 'Thêm repository', samples: 'Bản mẫu',
  lastCommit: 'Mở kiến trúc · commit cuối {date}', ready: '{count} không gian đã có kiến trúc để mở',
});

const SAMPLE_IDS = new Set(FIXTURES.map(f => f.id));

function Card({ to, title, subtitle, icon, sample, badge, dim }: {
  to: string; title: string; subtitle: string; icon: React.ReactNode; sample?: boolean;
  /** The workspace's mining status, so one with nothing to show yet reads as such before it is opened. */
  badge?: { label: string; color: string };
  /** No architecture yet: the card leads to the step that makes one. */
  dim?: boolean;
}) {
  const m = useMessages(MSG);
  return <Link to={to} title={dim ? subtitle : undefined} className="group flex flex-col overflow-hidden rounded-lg border border-[var(--at-line)] bg-[var(--at-panel)] transition-colors hover:border-[var(--at-accent)]/60 focus-visible:outline-2 focus-visible:outline-[var(--at-accent)]">
    <div className="relative flex h-36 items-center justify-center border-b border-[var(--at-line)] bg-[var(--at-page)]"
      style={{ backgroundImage: 'radial-gradient(circle, var(--at-grid) 1px, transparent 1px)', backgroundSize: '16px 16px' }}>
      <div className={`text-[var(--at-link)] transition-opacity group-hover:opacity-100 ${dim ? 'opacity-35' : 'opacity-70'}`}>{icon}</div>
      {badge && <Tag color={badge.color} className="!absolute left-2 top-2 !m-0">{badge.label}</Tag>}
      {sample && <span className="absolute left-2 top-2 rounded border border-[var(--at-accent)]/30 bg-[var(--at-accent)]/10 px-1.5 py-0.5 at-caption text-[var(--at-link)]">{m('sample')}</span>}
    </div>
    <div className="px-3 py-2.5">
      <p className="truncate text-sm font-medium group-hover:text-[var(--at-text-strong)]">{title}</p>
      <p className="truncate text-xs text-[var(--at-muted)]">{subtitle}</p>
    </div>
  </Link>;
}

/** Where a workspace's card leads: its architecture once mining stored history, otherwise the step that builds it. */
function cardTarget(w: Workspace): { to: string; subtitle: string; ready: boolean } {
  if (mayHaveSnapshots(w)) {
    return {
      to: `/workspace/${encodeURIComponent(w.id)}`, ready: true,
      subtitle: w.lastCommitDate ? message(MSG, 'lastCommit', { date: formatDate(w.lastCommitDate) }) : message(MSG, 'open'),
    };
  }
  const step = nextStep(w);
  return { to: step.to, ready: false, subtitle: translateOr(`step.${step.id}.label`, step.label) };
}

/**
 * Where architectures are opened, like a design tool's file browser: every project and the samples, each opening in the
 * full-screen workspace. A workspace not mined yet says so and leads to the step that builds its history, rather than
 * to an empty architecture. Older links (#project=... or #view=...) go straight to the workspace with their view state.
 */
export default function ArchitectureMap() {
  const hash = window.location.hash, { state } = useLocation();
  const parsed = parseHash(hash, { views: SAMPLE_IDS });
  const [projects, setProjects] = useState<Workspace[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const m = useMessages(MSG);

  useEffect(() => {
    const controller = new AbortController();
    getWorkspaces(controller.signal).then(list => setProjects(list.workspaces)).catch(cause => { if (!controller.signal.aborted) { setProjects([]); setError(cause instanceof Error ? cause.message : message(MSG, 'loadFailed')); } });
    return () => controller.abort();
  }, []);

  if (parsed.project) return <Navigate replace state={state} to={`/workspace/${encodeURIComponent(parsed.project)}${hash}`} />;
  if (parsed.view && SAMPLE_IDS.has(parsed.view)) return <Navigate replace to={`/workspace/sample/${encodeURIComponent(parsed.view)}`} />;

  const q = query.trim().toLowerCase();
  // Those with an architecture to open come first; the order is otherwise the server's.
  const shown = (projects ?? []).filter(p => !q || p.name.toLowerCase().includes(q))
    .map((p, i) => ({ p, i, target: cardTarget(p) }))
    .sort((a, b) => Number(b.target.ready) - Number(a.target.ready) || a.i - b.i);
  const readyCount = (projects ?? []).filter(mayHaveSnapshots).length;
  return (
    <DashboardLayout>
      <div className="mx-auto max-w-[1400px] space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--at-line)] pb-5">
          <div>
            <h2 className="mb-1 text-3xl font-bold tracking-tight">{m('title')}</h2>
            <p className="max-w-2xl text-sm text-[var(--at-muted)]">{m('intro')}</p>
          </div>
          <Input allowClear prefix={<Search size={14} className="text-[var(--at-muted)]" />} placeholder={m('search')} aria-label={m('search')} className="!w-64" value={query} onChange={e => setQuery(e.target.value)} />
        </header>
        {error && <Alert type="error" showIcon title={error} />}

        <section aria-label={m('yours')} className="space-y-3">
          <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--at-muted)]">{m('yours')}
            {projects && projects.length > 0 && <span className="ml-2 normal-case tracking-normal">· {m('ready', { count: readyCount })}</span>}</h3>
          {projects === null ? <div className="p-10 text-center"><Spin /></div>
            : shown.length ? <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {shown.map(({ p, target }) => <Card key={p.id} to={target.to} title={p.name} subtitle={target.subtitle} icon={<FolderGit2 size={40} />}
                badge={statusView(p.status)} dim={!target.ready} />)}
            </div>
            : <Empty description={q ? m('noMatch', { q }) : <span>{m.rich('none', { link: <Link key="l" to="/projects">{m('addRepo')}</Link> })}</span>} />}
        </section>

        <section aria-label={m('samples')} className="space-y-3">
          <h3 className="text-xs font-medium uppercase tracking-wider text-[var(--at-muted)]">{m('samples')}</h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {FIXTURES.map(f => <Card key={f.id} sample to={`/workspace/sample/${f.id}`} title={f.label.split(':')[0]} subtitle={f.label.split(':').slice(1).join(':').trim()} icon={<Boxes size={40} />} />)}
          </div>
        </section>
      </div>
    </DashboardLayout>
  );
}
