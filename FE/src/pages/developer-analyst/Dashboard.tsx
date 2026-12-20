import { Link } from 'react-router-dom';
import { projectHref } from '@/features/project-routes';
import React, { useCallback, useEffect, useState } from 'react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { FolderGit2, ArrowRight, Loader2, Plus, ScanSearch, Pickaxe, Boxes, Eye, Building2, Mail, GraduationCap, MessagesSquare } from 'lucide-react';
import { useAuth } from '@/auth/auth-context';
import { byRecent, getRecentJobs, getWorkspaces, nextStep, STATUS_LABELS, workspaceStats, type Workspace, type WorkspaceStats } from '@/features/workspace-summary';
import type { MiningJob } from '@/features/mining-jobs';
import { kindLabel } from '@/features/background-jobs';
import { getMyPaths } from '@/features/onboarding-api';
import { pathToContinue } from '@/features/onboarding-context';
import ContinueLearning from './learning/ContinueLearning';
import { dashboardView, firstToOpen, type DashboardView } from '@/features/dashboard-view';
import { listMyInvitations, listOrganizations } from '@/features/organizations-api';
import { projectRoleLabel } from '@/features/role-labels';
import { startHref } from '@/features/workspace-start';
import { defineMessages, useMessages } from '@/i18n/define';
import { localizeStage, translate, translateOr, useT, type MessageKey } from '@/i18n';
import { formatDate, formatDateTime, formatNumber } from '@/i18n/format';

const MSG = defineMessages({
  joinedTitle: "You're in {names}", joinedTitleInvited: 'You have an invitation waiting',
  joinedBody: 'Nothing to set up on your side: an owner or project manager of the organization gives you a role in a workspace, and it appears here.',
  invitations: 'You have {count} organization invitations waiting for an answer.', invitations_one: 'You have 1 organization invitation waiting for an answer.', answer: 'Answer it',
  joinStep1: 'Get a workspace', joinStep1Text: 'You receive an e-mail when you are added to one.',
  joinStep2: 'Open its architecture', joinStep2Text: 'Start from the big picture, then the components.',
  joinStep3: 'Follow your learning path', joinStep3Text: 'A mentor can give you one; it shows in Learning.',
  openOrg: 'Open {name}', orgs: 'Your organizations', ownWorkspace: 'Or set up a personal workspace of your own',
  memberSubtitle: 'The workspaces you belong to, and how to catch up on them.',
  catchUp: 'Catching up', catchUp1: 'Open {name} on its Start here page: the big picture, what to read first, the decisions to know and who to ask.',
  catchUp2: 'Follow the learning path a mentor gives you.', catchUp3: 'Ask the AI about anything you see; every answer cites its evidence.',
  openArchitecture: 'Start here', learning: 'Learning', askAi: 'Ask the AI', yourRole: 'Your role: {role}',
}, {
  joinedTitle: 'Bạn đã ở trong {names}', joinedTitleInvited: 'Bạn có một lời mời đang chờ',
  joinedBody: 'Bạn không cần thiết lập gì: chủ sở hữu hoặc quản lý dự án của tổ chức sẽ giao cho bạn vai trò trong một không gian làm việc, và nó sẽ hiện ở đây.',
  invitations: 'Bạn có {count} lời mời vào tổ chức đang chờ trả lời.', answer: 'Trả lời',
  joinStep1: 'Nhận một không gian làm việc', joinStep1Text: 'Bạn sẽ nhận email khi được thêm vào.',
  joinStep2: 'Mở kiến trúc của nó', joinStep2Text: 'Bắt đầu từ bức tranh tổng thể, rồi tới các thành phần.',
  joinStep3: 'Theo lộ trình học', joinStep3Text: 'Mentor có thể giao cho bạn; nó hiện ở mục Học tập.',
  openOrg: 'Mở {name}', orgs: 'Tổ chức của bạn', ownWorkspace: 'Hoặc tự tạo một không gian làm việc cá nhân',
  memberSubtitle: 'Các không gian làm việc bạn tham gia, và cách bắt kịp chúng.',
  catchUp: 'Bắt kịp dự án', catchUp1: 'Mở {name} ở trang Bắt đầu: bức tranh tổng thể, nên đọc gì trước, các quyết định cần biết và hỏi ai.',
  catchUp2: 'Theo lộ trình học mentor giao cho bạn.', catchUp3: 'Hỏi AI về bất cứ thứ gì bạn thấy; mọi câu trả lời đều trích dẫn bằng chứng.',
  openArchitecture: 'Bắt đầu', learning: 'Học tập', askAi: 'Hỏi AI', yourRole: 'Vai trò của bạn: {role}',
});

const JOIN_STEPS = [
  { icon: Mail, title: 'joinStep1', text: 'joinStep1Text' },
  { icon: Boxes, title: 'joinStep2', text: 'joinStep2Text' },
  { icon: GraduationCap, title: 'joinStep3', text: 'joinStep3Text' },
] as const;

type Loaded = { workspaces: Workspace[]; jobs: MiningJob[]; stats: WorkspaceStats };

const GET_STARTED: { icon: typeof Plus; title: MessageKey; text: MessageKey }[] = [
  { icon: Plus, title: 'dash.step1.title', text: 'dash.step1.text' },
  { icon: ScanSearch, title: 'dash.step2.title', text: 'dash.step2.text' },
  { icon: Pickaxe, title: 'dash.step3.title', text: 'dash.step3.text' },
  { icon: Boxes, title: 'dash.step4.title', text: 'dash.step4.text' },
];

const panel = 'rounded-2xl border border-[var(--at-line)] bg-[var(--at-panel)]';
const sectionTitle = 'text-base font-semibold text-[var(--at-text)]';

/** Colour of a job's status dot: green done, red failed, honey still going, grey stopped. */
const JOB_DOT: Record<string, string> = { completed: 'bg-[var(--at-success)]', failed: 'bg-[var(--at-danger)]', running: 'bg-[var(--at-warn)] animate-pulse', queued: 'bg-[var(--at-warn)]' };

/** "just now", "5 min ago", "3 h ago", "2 days ago", then the date (in the page language). */
function ago(iso: string): string {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return translate('dash.ago.now');
  if (minutes < 60) return translate('dash.ago.minutes', { n: minutes });
  if (minutes < 60 * 24) return translate('dash.ago.hours', { n: Math.round(minutes / 60) });
  if (minutes < 60 * 24 * 7) return translate('dash.ago.days', { n: Math.round(minutes / 1440) });
  return formatDate(iso);
}

function Metric({ label, value }: { label: string; value: number | null }) {
  return <div className="px-5 py-4">
    <p className="text-xs text-[var(--at-muted)]">{label}</p>
    <p className="mt-1 text-2xl font-bold text-[var(--at-text)]">{value === null ? <Loader2 size={20} className="animate-spin" aria-label={translate('common.loading')} /> : formatNumber(value)}</p>
  </div>;
}

const Dashboard: React.FC = () => {
  const t = useT();
  const { user } = useAuth();
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((signal?: AbortSignal) => {
    Promise.all([getWorkspaces(signal), getRecentJobs(5, signal)])
      .then(([list, jobs]) => setData({ workspaces: [...list.workspaces].sort(byRecent), jobs: jobs.jobs, stats: workspaceStats(list, jobs) }))
      .catch(err => { if (!signal?.aborted) setError(err instanceof Error ? err.message : translate('dash.loadError')); });
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  // The learning path to pick up, if any. A failure only leaves the card out: the dashboard is not about learning.
  const [learning, setLearning] = useState<ReturnType<typeof pathToContinue>>(null);
  useEffect(() => {
    const controller = new AbortController();
    getMyPaths(controller.signal).then(paths => setLearning(pathToContinue(paths))).catch(() => { /* no card */ });
    return () => controller.abort();
  }, []);

  // With no workspace yet, whether the account is in an organization decides which start it gets. A failure counts as none.
  const m = useMessages(MSG);
  const [orgs, setOrgs] = useState<{ organizations: { id: string; name: string }[]; invitations: number } | null>(null);
  const noWorkspace = data !== null && data.workspaces.length === 0;
  useEffect(() => {
    if (!noWorkspace) return;
    const controller = new AbortController();
    Promise.all([
      listOrganizations(controller.signal).catch(() => []),
      listMyInvitations(controller.signal).catch(() => []),
    ]).then(([organizations, invitations]) => { if (!controller.signal.aborted) setOrgs({ organizations, invitations: invitations.length }); });
    return () => controller.abort();
  }, [noWorkspace]);
  const view: DashboardView | null = data === null ? null
    : data.workspaces.length ? dashboardView(data.workspaces, [], 0)
    : orgs ? dashboardView([], orgs.organizations, orgs.invitations) : null;
  const member = view?.kind === 'member';
  const start = member && data ? firstToOpen(data.workspaces) : null;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t('dash.greeting.morning') : hour < 18 ? t('dash.greeting.afternoon') : t('dash.greeting.evening');
  const displayName = user?.name?.split(' ')[0] || t('dash.greeting.fallbackName');
  const stats = data?.stats;
  const isEmpty = data !== null && data.workspaces.length === 0;
  const metric = (value: number | undefined) => value ?? (error ? 0 : null);

  return (
    <DashboardLayout>
      <div className="max-w-[1400px] mx-auto space-y-8">
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold tracking-tight text-[var(--at-text)]">{greeting}, <span className="at-script">{displayName}</span></h2>
            <p className="mt-2 text-sm text-[var(--at-muted)]">{member ? m('memberSubtitle') : t('dash.subtitle')}</p>
          </div>
          {!isEmpty && <Link to="/projects" className="shrink-0 h-10 px-5 rounded-full bg-[var(--at-panel-2)] hover:bg-[var(--at-line)] border border-[var(--at-line)] text-[var(--at-text)] text-sm font-medium transition-colors flex items-center gap-2">
            <FolderGit2 size={16} className="text-[var(--at-link)]" aria-hidden="true" /> {t('dash.openWorkspaces')}
          </Link>}
        </header>

        {error && (
          <div role="alert" className="rounded-xl border border-[var(--at-danger)]/40 bg-[var(--at-danger)]/5 p-4 text-sm text-[var(--at-danger-text)] flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <button type="button" onClick={() => { setError(null); load(); }} className="h-8 px-3 rounded-full border border-[var(--at-danger)]/40 text-xs font-semibold">{t('common.tryAgain')}</button>
          </div>
        )}

        {learning && <ContinueLearning path={learning.path} others={learning.others} />}

        {isEmpty && !view ? (
          !error && <div className="flex items-center justify-center p-8"><Loader2 size={24} className="animate-spin text-[var(--at-link)]" aria-label={t('common.loading')} /></div>
        ) : view?.kind === 'joined' ? (
          <section aria-labelledby="joined-title" className={`${panel} p-8`}>
            <h3 id="joined-title" className="text-xl font-bold text-[var(--at-text)] tracking-tight break-words">
              {view.organizations.length ? m('joinedTitle', { names: view.organizations.map(o => o.name).join(', ') }) : m('joinedTitleInvited')}
            </h3>
            <p className="text-sm text-[var(--at-muted)] mt-1 mb-6 max-w-2xl">{m('joinedBody')}</p>
            {view.invitations > 0 && <p role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--at-accent)]/40 bg-[var(--at-accent)]/10 px-4 py-3 text-sm text-[var(--at-text)]">
              <Mail size={16} className="text-[var(--at-link)]" aria-hidden="true" />{m('invitations', { count: view.invitations })}
              <Link to="/organizations" className="font-semibold text-[var(--at-link)] hover:underline">{m('answer')}</Link>
            </p>}
            <ol className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-8">
              {JOIN_STEPS.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="flex items-start gap-3 rounded-xl border border-[var(--at-line)] p-4">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--at-panel-2)] text-[var(--at-link)]"><Icon size={15} aria-hidden="true" /></span>
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--at-text)]">{i + 1}. {m(title)}</h4>
                    <p className="text-xs text-[var(--at-muted)] mt-0.5">{m(text)}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-3">
              {view.organizations.slice(0, 1).map(o => <Link key={o.id} to={`/organizations/${encodeURIComponent(o.id)}`} className="h-10 px-5 bg-[var(--at-fill)] hover:bg-[var(--at-fill-hover)] text-[var(--at-on-fill)] font-semibold text-sm flex items-center gap-2">
                <Building2 size={16} aria-hidden="true" /> {m('openOrg', { name: o.name })}
              </Link>)}
              <Link to="/workspace/sample/shophub" className="h-10 px-5 rounded-full bg-[var(--at-panel-2)] hover:bg-[var(--at-line)] border border-[var(--at-line)] text-[var(--at-text)] text-sm flex items-center gap-2">
                <Eye size={16} className="text-[var(--at-link)]" aria-hidden="true" /> {t('dash.exploreSample')}
              </Link>
              <Link to="/projects" className="text-sm text-[var(--at-muted)] hover:text-[var(--at-text-strong)] hover:underline">{m('ownWorkspace')}</Link>
            </div>
          </section>
        ) : isEmpty ? (
          <section aria-labelledby="get-started-title" className={`${panel} p-8`}>
            <h3 id="get-started-title" className="text-xl font-bold text-[var(--at-text)] tracking-tight">{t('dash.getStarted')}</h3>
            <p className="text-sm text-[var(--at-muted)] mt-1 mb-6">{t('dash.getStartedBody')}</p>
            <ol className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-8">
              {GET_STARTED.map(({ icon: Icon, title, text }, i) => (
                <li key={title} className="flex items-start gap-3 rounded-xl border border-[var(--at-line)] p-4">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--at-panel-2)] text-[var(--at-link)]"><Icon size={15} aria-hidden="true" /></span>
                  <div>
                    <h4 className="text-sm font-semibold text-[var(--at-text)]">{i + 1}. {t(title)}</h4>
                    <p className="text-xs text-[var(--at-muted)] mt-0.5">{t(text)}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap gap-3">
              <Link to="/projects" className="h-10 px-5 bg-[var(--at-fill)] hover:bg-[var(--at-fill-hover)] text-[var(--at-on-fill)] font-semibold text-sm flex items-center gap-2">
                <Plus size={16} aria-hidden="true" /> {t('dash.createFirst')}
              </Link>
              <Link to="/workspace/sample/shophub" className="h-10 px-5 rounded-full bg-[var(--at-panel-2)] hover:bg-[var(--at-line)] border border-[var(--at-line)] text-[var(--at-text)] text-sm flex items-center gap-2">
                <Eye size={16} className="text-[var(--at-link)]" aria-hidden="true" /> {t('dash.exploreSample')}
              </Link>
            </div>
          </section>
        ) : (
          <>
            {/* The four figures in one strip: what you have, how much is mined, and whether anything is running. They are about
                setting workspaces up, so someone who only reads them does not get them. */}
            {!member && <section aria-label={t('dash.summary')} className={`${panel} grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-[var(--at-line)] overflow-hidden`}>
              <Metric label={t('dash.metric.workspaces')} value={metric(stats?.workspaces)} />
              <Metric label={t('dash.metric.mined')} value={metric(stats?.mined)} />
              <Metric label={t('dash.metric.commits')} value={metric(stats?.commitsFound)} />
              <Metric label={t('dash.metric.jobs')} value={metric(stats?.activeJobs)} />
            </section>}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <section aria-labelledby="workspaces-title" className="lg:col-span-2">
                <div className="mb-3 flex items-baseline justify-between">
                  <h3 id="workspaces-title" className={sectionTitle}>{t('dash.yourWorkspaces')}</h3>
                  <Link to="/projects" className="text-sm text-[var(--at-link)] hover:underline">{t('dash.viewAll')}</Link>
                </div>
                {data === null ? (
                  !error && <div className="flex items-center justify-center p-8"><Loader2 size={24} className="animate-spin text-[var(--at-link)]" aria-label={t('common.loading')} /></div>
                ) : (
                  <ul className={`${panel} divide-y divide-[var(--at-line)]`}>
                    {data.workspaces.slice(0, 5).map(w => {
                      const step = nextStep(w);
                      return (
                        <li key={w.id} className="flex flex-col sm:flex-row sm:items-center gap-x-4 gap-y-3 px-5 py-4">
                          <div className="w-full sm:w-auto sm:flex-1 min-w-0">
                            <Link to={projectHref(w.id)} className="block truncate text-sm font-semibold text-[var(--at-text)] hover:text-[var(--at-link)]">{w.name}</Link>
                            <p className="mt-0.5 text-xs text-[var(--at-muted)]">
                              <span title={m('yourRole', { role: projectRoleLabel(w.role) })}>{projectRoleLabel(w.role)}</span> · {translateOr(`status.${w.status}`, STATUS_LABELS[w.status])}{w.totalCommits !== null && ` · ${t('dash.commits', { count: w.totalCommits })}`}
                            </p>
                          </div>
                          <Link to={step.to} title={translateOr(`step.${step.id}.hint`, step.hint, { count: w.totalCommits ?? 0 })} className="shrink-0 self-start sm:self-auto h-9 px-4 rounded-full border border-[var(--at-line)] hover:bg-[var(--at-panel-2)] text-[var(--at-link)] text-sm flex items-center gap-2">
                            {translateOr(`step.${step.id}.label`, step.label)} <ArrowRight size={14} aria-hidden="true" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {member ? <section aria-labelledby="catch-up-title">
                <h3 id="catch-up-title" className={`${sectionTitle} mb-3`}>{m('catchUp')}</h3>
                <ol className={`${panel} divide-y divide-[var(--at-line)] text-sm`}>
                  <li className="flex items-start gap-3 px-5 py-4"><Boxes size={16} className="mt-0.5 shrink-0 text-[var(--at-link)]" aria-hidden="true" />
                    <div className="min-w-0"><p className="text-[var(--at-text)] break-words">{m('catchUp1', { name: start?.name ?? '' })}</p>
                      {start && <Link to={startHref(start.id)} className="mt-1 inline-block text-[var(--at-link)] hover:underline">{m('openArchitecture')}</Link>}</div></li>
                  <li className="flex items-start gap-3 px-5 py-4"><GraduationCap size={16} className="mt-0.5 shrink-0 text-[var(--at-link)]" aria-hidden="true" />
                    <div><p className="text-[var(--at-text)]">{m('catchUp2')}</p><Link to="/learning" className="mt-1 inline-block text-[var(--at-link)] hover:underline">{m('learning')}</Link></div></li>
                  <li className="flex items-start gap-3 px-5 py-4"><MessagesSquare size={16} className="mt-0.5 shrink-0 text-[var(--at-link)]" aria-hidden="true" />
                    <div><p className="text-[var(--at-text)]">{m('catchUp3')}</p>
                      <Link to={start ? projectHref(start.id, '/insights') : '/insights'} className="mt-1 inline-block text-[var(--at-link)] hover:underline">{m('askAi')}</Link></div></li>
                </ol>
              </section> : <section aria-labelledby="activity-title">
                <h3 id="activity-title" className={`${sectionTitle} mb-3`}>{t('dash.activity')}</h3>
                {data && data.jobs.length === 0 ? (
                  <p className={`${panel} p-5 text-sm text-[var(--at-muted)]`}>{t('dash.activityEmpty')}</p>
                ) : (
                  <ul className={`${panel} divide-y divide-[var(--at-line)]`}>
                    {data?.jobs.map(job => (
                      <li key={job.id} className="flex items-start gap-3 px-5 py-3">
                        <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${JOB_DOT[job.status] ?? 'bg-[var(--at-muted)]'}`} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-[var(--at-text)]">{job.project}</p>
                          <p className="truncate text-xs text-[var(--at-muted)]" title={job.error}>
                            <span className="sr-only">{job.status}: </span>{job.kind === 'scan' ? t('dash.job.scan') : job.kind === 'watch' ? kindLabel('watch') : t('dash.job.mining')} · {localizeStage(job.stage)}
                          </p>
                        </div>
                        {job.createdAt && <time dateTime={job.createdAt} title={formatDateTime(job.createdAt)} className="shrink-0 text-xs text-[var(--at-muted)]">{ago(job.createdAt)}</time>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>}
            </div>
          </>
        )}
      </div>
    </DashboardLayout>
  );
};

export default Dashboard;
