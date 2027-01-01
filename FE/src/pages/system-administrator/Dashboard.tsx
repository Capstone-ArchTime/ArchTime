import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Spin, Tag } from 'antd';
import FeaturePage, { featurePanel } from '@/components/FeaturePage';
import { nestedPanel, pillLink, sectionTitle, statCard, statLabel } from './admin-ui';
import { apiRequest } from '@/api/client';
import { getAdminUsers, getAdminAuditLogs, getAIModelsHealth } from '@/features/admin-api';
import { costTotal, formatCostTotal } from '@/features/llm-api';
import type { AdminUser, AdminAuditLog, AIModelUsage } from '@/features/admin-api';
import { attention, getServices, getSystemMetrics, type ServiceStatus, type SystemMetrics, type Usage } from '@/features/admin-system';
import { formatDateTime, formatNumber } from '@/i18n/format';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  unexpected: 'Unexpected health response.', healthFailed: 'Health check failed.', aiFailed: 'Could not load AI model data.', memory: 'Server memory', disk: 'Disk', uptime: 'Running for', jobsNow: 'Jobs',
  title: 'System & infrastructure health', intro: 'Check API availability and open administration tools.', refresh: 'Refresh', apiHealth: 'API health', checking: 'Checking', responding: 'Responding', unavailable: 'Unavailable',
  checkedAt: 'Server checked at {date}.', services: 'Services status', healthy: 'healthy', degraded: 'degraded', down: 'down', unknown: 'unknown', manageUsers: 'Manage users', settings: 'System settings', jobs: 'Live mining jobs', audit: 'Audit history',
  aiHealth: 'AI model health', usageMetrics: 'Usage & metrics →', noModel: 'No AI model is configured. {link}.', addOne: 'Add one under AI Models', totalCost: 'Total Cost (This Month)', totalTokens: 'Total Tokens Used', defaultModel: 'Default Model',
  requests: '{n} requests today · {ms}ms avg', tokens: 'Tokens', cost: 'Cost', users: 'User overview', totalAccounts: 'Total accounts', active: 'Active', pending: 'Pending invitations', suspended: 'Suspended',
  notMeasured: 'Not measured', usedOf: '{used} of {total} GB used', process: 'ArchTime uses {mb} MB', jobLine: '{running} running · {queued} queued', jobFailed: '{n} failed so far', days: '{d} d {h} h', hours: '{h} h {min} min',
  version: 'Version {v}', commit: 'commit {c}', built: 'built {date}', versionUnknown: 'This server does not say which version it runs.', noAnswer: 'Could not load this part: {reason}',
  database: 'Database', git: 'Git', email: 'Email', aiProviders: 'AI providers', secrets: 'Saved keys and tokens', documentPreview: 'Word and PowerPoint preview', notSetUp: 'not set up', quota: 'Usage and quotas', q_credits: 'AI credits this month, whole server', q_storage: 'Database size (MB)', quotaScope: 'Only what this server measures. Limits of the hosting provider are not known here.', quotaLine: '{used} of {limit}', quotaNoLimit: '{used} (no limit)', quotaResets: 'starts again {date}',
  attention: 'Needs attention', a_database: 'The database answers badly or not at all. Check that it is running and that this server may connect to it.', a_git: 'Git does not work on this server, so no repository can be read. Check that it is installed.',
  a_email: 'Email cannot be sent. New accounts and password resets wait for a code that will not arrive: check the mail settings of the server.', k_aiModels: 'AI models', k_gitTokens: 'repositories', k_organizationCredentials: 'organizations', k_jiraTokens: 'Jira', a_oldKeys: 'Some saved keys or tokens use an older encryption secret. They still work; keep that secret on the server until they are entered again.', a_secrets: 'Some saved keys or tokens (AI, Jira or repositories) can no longer be read. This happens when the encryption secret of the server changed: have it checked before anyone enters the keys again.', a_noDefault: 'No default AI model is chosen, so the mentor and other AI features cannot answer. Choose one under AI models.', a_ai: 'An AI provider does not answer. Grouping by dependencies still works. Check its key and state under AI models.',
  a_memory: 'Little memory is left. Let running jobs finish before starting a large one.', a_disk: 'Little disk space is left. New repositories may fail to copy: free some space first.', a_stalled: 'A job has stopped making progress. Open the jobs, stop it and start it again: finished batches are kept.',
  a_failed: 'Some jobs failed. Open the jobs to see why and which can be tried again.', a_quota: 'A quota is almost used up.', openJobs: 'Open jobs', openModels: 'Open AI models',
  recent: 'Recent activity', noRecent: 'No recent activity.', viewAll: 'View all activity →',
}, {
  unexpected: 'Phản hồi kiểm tra tình trạng không như mong đợi.', healthFailed: 'Kiểm tra tình trạng thất bại.', aiFailed: 'Không tải được dữ liệu mô hình AI.', memory: 'Bộ nhớ máy chủ', disk: 'Ổ đĩa', uptime: 'Đã chạy', jobsNow: 'Tác vụ',
  title: 'Tình trạng hệ thống & hạ tầng', intro: 'Kiểm tra API có hoạt động không và mở các công cụ quản trị.', refresh: 'Làm mới', apiHealth: 'Tình trạng API', checking: 'Đang kiểm tra', responding: 'Đang phản hồi', unavailable: 'Không hoạt động',
  checkedAt: 'Máy chủ được kiểm tra lúc {date}.', services: 'Trạng thái dịch vụ', healthy: 'ổn định', degraded: 'suy giảm', down: 'ngừng', unknown: 'không rõ', manageUsers: 'Quản lý người dùng', settings: 'Cài đặt hệ thống', jobs: 'Việc mining đang chạy', audit: 'Lịch sử kiểm toán',
  aiHealth: 'Tình trạng mô hình AI', usageMetrics: 'Mức dùng & số liệu →', noModel: 'Chưa cấu hình mô hình AI nào. {link}.', addOne: 'Thêm ở Mô hình AI', totalCost: 'Tổng chi phí (tháng này)', totalTokens: 'Tổng token đã dùng', defaultModel: 'Mô hình mặc định',
  requests: '{n} yêu cầu hôm nay · TB {ms}ms', tokens: 'Token', cost: 'Chi phí', users: 'Tổng quan người dùng', totalAccounts: 'Tổng tài khoản', active: 'Hoạt động', pending: 'Lời mời đang chờ', suspended: 'Tạm ngưng',
  notMeasured: 'Không đo được', usedOf: 'đã dùng {used} trên {total} GB', process: 'ArchTime dùng {mb} MB', jobLine: '{running} đang chạy · {queued} đang chờ', jobFailed: '{n} thất bại từ trước tới nay', days: '{d} ngày {h} giờ', hours: '{h} giờ {min} phút',
  version: 'Phiên bản {v}', commit: 'commit {c}', built: 'build {date}', versionUnknown: 'Máy chủ này không cho biết đang chạy phiên bản nào.', noAnswer: 'Không tải được phần này: {reason}',
  database: 'Cơ sở dữ liệu', git: 'Git', email: 'Email', aiProviders: 'Nhà cung cấp AI', secrets: 'Khoá và token đã lưu', documentPreview: 'Xem trước Word và PowerPoint', notSetUp: 'chưa cấu hình', quota: 'Mức dùng và hạn mức', q_credits: 'Credit AI tháng này, toàn máy chủ', q_storage: 'Dung lượng cơ sở dữ liệu (MB)', quotaScope: 'Chỉ gồm số máy chủ này đo được. Hạn mức của nhà cung cấp hạ tầng không biết được ở đây.', quotaLine: '{used} trên {limit}', quotaNoLimit: '{used} (không giới hạn)', quotaResets: 'tính lại từ {date}',
  attention: 'Cần xử lý', a_database: 'Cơ sở dữ liệu trả lời kém hoặc không trả lời. Hãy kiểm tra nó đang chạy và máy chủ này được phép kết nối.', a_git: 'Git không chạy được trên máy chủ này nên không đọc được repository nào. Hãy kiểm tra Git đã được cài.',
  a_email: 'Không gửi được email. Tài khoản mới và việc đặt lại mật khẩu sẽ đợi một mã không tới: hãy kiểm tra cấu hình gửi thư của máy chủ.', k_aiModels: 'mô hình AI', k_gitTokens: 'repository', k_organizationCredentials: 'tổ chức', k_jiraTokens: 'Jira', a_oldKeys: 'Có khoá hoặc token đã lưu bằng khoá mã hoá cũ. Hiện vẫn dùng được; hãy giữ khoá cũ trên máy chủ cho tới khi nhập lại hết.', a_secrets: 'Có khoá hoặc token đã lưu (AI, Jira hoặc repository) không còn đọc được. Điều này xảy ra khi khoá mã hoá của máy chủ bị đổi: hãy kiểm tra khoá đó trước khi nhập lại từng khoá.', a_noDefault: 'Chưa chọn mô hình AI mặc định nên mentor và các tính năng AI khác chưa trả lời được. Hãy chọn một mô hình ở Mô hình AI.', a_ai: 'Có nhà cung cấp AI không trả lời. Nhóm theo phụ thuộc vẫn dùng được. Hãy kiểm tra khoá và tình trạng ở Mô hình AI.',
  a_memory: 'Bộ nhớ sắp hết. Hãy để các tác vụ đang chạy xong rồi mới bắt đầu tác vụ lớn.', a_disk: 'Ổ đĩa sắp đầy. Có thể không chép được repository mới: hãy giải phóng dung lượng trước.', a_stalled: 'Có tác vụ không còn tiến triển. Hãy mở danh sách tác vụ, dừng nó rồi chạy lại: các lô đã xong vẫn được giữ.',
  a_failed: 'Có tác vụ thất bại. Mở danh sách tác vụ để xem lý do và tác vụ nào chạy lại được.', a_quota: 'Có hạn mức sắp dùng hết.', openJobs: 'Mở tác vụ', openModels: 'Mở Mô hình AI',
  recent: 'Hoạt động gần đây', noRecent: 'Không có hoạt động gần đây.', viewAll: 'Xem mọi hoạt động →',
});
type HealthWord = 'healthy' | 'degraded' | 'down' | 'unknown';
const healthWord = (s: string) => (['healthy', 'degraded', 'down', 'unknown'].includes(s) ? translate(MSG, s as HealthWord) : s);

const KINDS = ['aiModels', 'gitTokens', 'organizationCredentials', 'jiraTokens'] as const;
const SERVICES = ['database', 'git', 'email', 'aiProviders', 'secrets', 'documentPreview'] as const;
const gb = (bytes: number) => formatNumber(bytes / 1024 ** 3, { maximumFractionDigits: 1 });
const reasonOf = (cause: unknown) => (cause instanceof Error ? cause.message : '');

export default function Dashboard() {
  const [health, setHealth] = useState<{ status: string; timestamp: string; version?: string | null; commit?: string | null } | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);

  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [servicesError, setServicesError] = useState<string | null>(null);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [logsError, setLogsError] = useState<string | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(true);

  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [servicesLoading, setServicesLoading] = useState(true);

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);

  const [recentLogs, setRecentLogs] = useState<AdminAuditLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);

  const [aiModels, setAiModels] = useState<AIModelUsage[]>([]);
  const [aiTotalCost, setAiTotalCost] = useState<{ cost: number; unpricedRuns?: number; runs?: number }>({ cost: 0 });
  const [aiTotalTokens, setAiTotalTokens] = useState(0);
  const [aiDefaultModel, setAiDefaultModel] = useState('');
  const [aiLoading, setAiLoading] = useState(true);
  const [aiError, setAiError] = useState<string | null>(null);

  const [revision, setRevision] = useState(0);
  const m = useMessages(MSG);

  useEffect(() => {
    const controller = new AbortController();

    apiRequest<{ status: string; timestamp: string }>('/health', { signal: controller.signal })
      .then(result => {
        if (result.status !== 'ok' || !Number.isFinite(Date.parse(result.timestamp))) throw new Error(translate(MSG, 'unexpected'));
        setHealth(result);
        setHealthError(null);
      })
      .catch(cause => {
        if (!controller.signal.aborted) {
          setHealth(null);
          setHealthError(cause instanceof Error ? cause.message : translate(MSG, 'healthFailed'));
        }
      })
      .finally(() => { if (!controller.signal.aborted) setHealthLoading(false); });

    // What was loaded before stays on the page when a refresh fails, with the reason next to it.
    const failed = (set: (reason: string) => void) => (cause: unknown) => { if (!controller.signal.aborted) set(reasonOf(cause)); };
    getSystemMetrics(controller.signal)
      .then(next => { setMetrics(next); setMetricsError(null); })
      .catch(failed(setMetricsError))
      .finally(() => { if (!controller.signal.aborted) setMetricsLoading(false); });

    getServices(controller.signal)
      .then(next => { setServices(next); setServicesError(null); })
      .catch(failed(setServicesError))
      .finally(() => { if (!controller.signal.aborted) setServicesLoading(false); });

    getAdminUsers({ limit: 100 }, controller.signal)
      .then(res => { setUsers(res.data.users); setUsersError(null); })
      .catch(failed(setUsersError))
      .finally(() => { if (!controller.signal.aborted) setUsersLoading(false); });

    getAdminAuditLogs({ limit: 5 }, controller.signal)
      .then(res => { setRecentLogs(res.data.logs); setLogsError(null); })
      .catch(failed(setLogsError))
      .finally(() => { if (!controller.signal.aborted) setLogsLoading(false); });

    setAiError(null);
    getAIModelsHealth(controller.signal)
      .then(res => {
        setAiModels(res.data.models);
        setAiTotalCost({ cost: res.data.totalCostUsd, unpricedRuns: res.data.unpricedRuns, runs: res.data.runs });
        setAiTotalTokens(res.data.totalTokensUsed);
        setAiDefaultModel(res.data.defaultModel);
      })
      .catch(cause => { if (!controller.signal.aborted) setAiError(cause instanceof Error ? cause.message : translate(MSG, 'aiFailed')); })
      .finally(() => { if (!controller.signal.aborted) setAiLoading(false); });

    return () => controller.abort();
  }, [revision]);

  const isLoading = healthLoading || metricsLoading || servicesLoading;
  const share = (u: Usage | undefined) => (u ? { value: `${Math.round((u.used / u.total) * 100)}%`, note: m('usedOf', { used: gb(u.used), total: gb(u.total) }) } : { value: null, note: '' });
  const up = metrics?.uptimeSeconds;
  const tiles = [
    { label: m('memory'), ...share(metrics?.memory), more: metrics?.processMemoryBytes ? m('process', { mb: formatNumber(Math.round(metrics.processMemoryBytes / 1024 ** 2)) }) : '' },
    { label: m('disk'), ...share(metrics?.disk), more: '' },
    { label: m('uptime'), value: up === undefined ? null : up >= 86400 ? m('days', { d: Math.floor(up / 86400), h: Math.floor((up % 86400) / 3600) }) : m('hours', { h: Math.floor(up / 3600), min: Math.floor((up % 3600) / 60) }), note: '', more: '' },
    { label: m('jobsNow'), value: metrics?.jobs ? m('jobLine', metrics.jobs) : null, note: metrics?.jobs?.failed ? m('jobFailed', { n: metrics.jobs.failed }) : '', more: '' },
  ];
  const version = metrics?.version ?? health?.version, commit = metrics?.commit ?? health?.commit;
  const build = [version && m('version', { v: version }), commit && m('commit', { c: commit.slice(0, 8) }), metrics?.builtAt && m('built', { date: formatDateTime(metrics.builtAt) })].filter(Boolean).join(' · ');
  const urgent = attention(services, metrics);
  const lostKeys = services.flatMap(s => s.unreadable ?? []).map(({ kind, count }) => { const own = KINDS.find(k => k === kind); return `${own ? m(`k_${own}`) : kind}: ${count}`; }).join(', ');
  const serviceName = (name: string) => { const own = SERVICES.find(s => s === name); return own ? m(own) : name; };
  const loadError = (reason: string | null) => reason !== null && <p role="alert" className="mb-3 text-sm text-[var(--at-danger)]">{m('noAnswer', { reason })}</p>;

  return (
    <FeaturePage
      title={m('title')}
      description={m('intro')}
      demo={false}
      actions={
        <Button loading={isLoading} onClick={() => { setHealthLoading(true); setMetricsLoading(true); setServicesLoading(true); setRevision(v => v + 1); }}>
          {m('refresh')}
        </Button>
      }
    >
      <section className={featurePanel}>
        <h3 className={`${sectionTitle} mb-3 flex flex-wrap items-center gap-2`}>
          {m('apiHealth')}
          <Tag color={health ? 'green' : healthError ? 'red' : 'default'}>
            {healthLoading ? m('checking') : health ? m('responding') : m('unavailable')}
          </Tag>
        </h3>
        {health && (
          <p className="text-sm text-[var(--at-muted)]">
            {m('checkedAt', { date: formatDateTime(health.timestamp) })}
          </p>
        )}
        {!healthLoading && !metricsLoading && health && <p className="mt-1 text-sm text-[var(--at-muted)]">{build || m('versionUnknown')}</p>}
        {healthError && <Alert type="error" title={healthError} />}
      </section>

      {urgent.length > 0 && <section className={featurePanel} aria-labelledby="needs-attention">
        <h3 id="needs-attention" className={`${sectionTitle} mb-3`}>{m('attention')}</h3>
        <ul className="space-y-2 text-sm">{urgent.map(a => <li key={a} className="flex flex-wrap items-baseline gap-x-2">
          <span>{m(`a_${a}`)}{a === 'secrets' && lostKeys && ` (${lostKeys})`}</span>
          {(a === 'stalled' || a === 'failed') && <Link to="/system-administrator/mining-jobs" className="text-[var(--at-link)]">{m('openJobs')}</Link>}
          {(a === 'ai' || a === 'noDefault') && <Link to="/system-administrator/ai-models" className="text-[var(--at-link)]">{m('openModels')}</Link>}
        </li>)}</ul>
      </section>}

      {(servicesLoading || servicesError !== null || services.length > 0) && <section className={featurePanel}>
        <h3 className={`${sectionTitle} mb-3`}>{m('services')}</h3>
        {loadError(servicesError)}
        {servicesLoading ? (
          <Spin size="small" />
        ) : (
          <div className="flex flex-wrap gap-3">
            {services.map(s => (
              <Tag key={s.name} color={s.configured === false ? 'default' : s.status === 'healthy' ? 'green' : s.status === 'degraded' ? 'gold' : s.status === 'down' ? 'red' : 'default'}>
                {serviceName(s.name)}: {s.configured === false ? m('notSetUp') : healthWord(s.status)}{s.latencyMs !== undefined && ` (${Math.round(s.latencyMs)} ms)`}
              </Tag>
            ))}
          </div>
        )}
      </section>}

      {loadError(metricsError)}
      {(metricsLoading || metrics) && <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map(({ label, value, note, more }) => (
          <div key={label} className={statCard}>
            <p className={statLabel}>{label}</p>
            {!metrics ? <Spin size="small" className="mt-3" /> : value === null ? <p className="mt-3 text-sm text-[var(--at-muted)]">{m('notMeasured')}</p> : <p className="mt-3 text-xl font-bold">{value}</p>}
            {metrics && note && <p className="mt-1 text-xs text-[var(--at-muted)]">{note}</p>}
            {metrics && more && <p className="mt-1 text-xs text-[var(--at-muted)]">{more}</p>}
          </div>
        ))}
      </section>}

      {!!metrics?.quota.length && <section className={featurePanel}>
        <h3 className={`${sectionTitle} mb-3`}>{m('quota')}</h3>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{metrics.quota.map(q => <div key={q.kind}>
          <dt className={statLabel}>{q.kind === 'ai-credits' ? m('q_credits') : q.kind === 'database-storage' ? m('q_storage') : q.kind.replace(/[-_]/g, ' ')}</dt>
          <dd className="text-sm">{q.limit === null ? m('quotaNoLimit', { used: formatNumber(q.used) }) : m('quotaLine', { used: formatNumber(q.used), limit: formatNumber(q.limit) })}{q.resetsAt && ` · ${m('quotaResets', { date: formatDateTime(q.resetsAt) })}`}</dd>
        </div>)}</dl>
        <p className="mt-3 text-xs text-[var(--at-muted)]">{m('quotaScope')}</p>
      </section>}

      <div className="flex flex-wrap gap-3">
        {[
          ['users', m('manageUsers')],
          ['settings', m('settings')],
          ['mining-jobs', m('jobs')],
          ['audit-log', m('audit')],
        ].map(([path, label]) => (
          <Link
            key={path}
            to={`/system-administrator/${path}`}
            className={pillLink}
          >
            {label} →
          </Link>
        ))}
      </div>

      <section className={featurePanel}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-4">
          <h3 className={sectionTitle}>{m('aiHealth')}</h3>
          <Link to="/system-administrator/ai-metrics" className="text-sm text-[var(--at-link)] hover:text-[var(--at-link-hover)]">{m('usageMetrics')}</Link>
        </div>
        {aiLoading ? (
          <Spin size="small" />
        ) : aiError ? (
          <p role="alert" className="text-sm text-[var(--at-danger)]">{aiError}</p>
        ) : !aiModels.length ? (
          <p className="text-sm text-[var(--at-muted)]">{m.rich('noModel', { link: <Link key="l" to="/system-administrator/ai-models" className="text-[var(--at-link)]">{m('addOne')}</Link> })}</p>
        ) : (
          <>
            <div className="grid gap-4 mb-6 sm:grid-cols-3">
              <div className={nestedPanel}>
                <p className={statLabel}>{m('totalCost')}</p>
                <p className="text-2xl font-bold text-[var(--at-link)] mt-2">{costTotal(aiTotalCost).value}</p>{costTotal(aiTotalCost).note && <p className="text-xs text-[var(--at-muted)]">{costTotal(aiTotalCost).note}</p>}
              </div>
              <div className={nestedPanel}>
                <p className={statLabel}>{m('totalTokens')}</p>
                <p className="text-2xl font-bold mt-2">{(aiTotalTokens / 1000000).toFixed(2)}M</p>
              </div>
              <div className={nestedPanel}>
                <p className={statLabel}>{m('defaultModel')}</p>
                <p className="text-lg font-semibold mt-2 text-[var(--at-link)] break-words">{aiDefaultModel || '–'}</p>
              </div>
            </div>
            <div className="space-y-3">
              {aiModels.map(model => (
                <div key={model.id ?? model.model} className={`${nestedPanel} flex flex-wrap items-center justify-between gap-3`}>
                  <div className="flex items-center gap-3">
                    <Tag>{model.provider}</Tag>
                    <div>
                      <p className="font-medium">{model.model}</p>
                      <p className="text-xs text-[var(--at-muted)]">
                        {m('requests', { n: model.requestsToday, ms: model.avgLatencyMs })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-6 text-sm">
                    <div className="text-right">
                      <p className="text-[var(--at-muted)]">{m('tokens')}</p>
                      <p>{(model.tokensUsed / 1000).toFixed(1)}K{model.tokensLimit > 0 ? ` / ${(model.tokensLimit / 1000000).toFixed(0)}M` : ''}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-[var(--at-muted)]">{m('cost')}</p>
                      <p>{formatCostTotal({ cost: model.costUsd, unpricedRuns: model.unpricedRuns, runs: model.runs })}</p>
                    </div>
                    <Tag color={model.status === 'healthy' ? 'green' : model.status === 'degraded' ? 'gold' : model.status === 'down' ? 'red' : 'default'}>
                      {healthWord(model.status)}
                    </Tag>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <section className={featurePanel}>
        <h3 className={`${sectionTitle} mb-4`}>{m('users')}</h3>
        {loadError(usersError)}
        {usersLoading ? (
          <Spin size="small" />
        ) : usersError !== null && !users.length ? null : (
          <dl className="grid gap-4 grid-cols-2 lg:grid-cols-4">
            {[
              [m('totalAccounts'), users.length],
              [m('active'), users.filter(u => u.status === 'active').length],
              [m('pending'), users.filter(u => u.status === 'invited').length],
              [m('suspended'), users.filter(u => u.status === 'suspended').length],
            ].map(([label, count]) => (
              <div key={label} className={nestedPanel}>
                <dt className={statLabel}>{label}</dt>
                <dd className="text-2xl font-bold mt-2">{count}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <section className={featurePanel}>
        <h3 className={`${sectionTitle} mb-4`}>{m('recent')}</h3>
        {loadError(logsError)}
        {logsLoading ? (
          <Spin size="small" />
        ) : recentLogs.length ? (
          <ul className="space-y-3">
            {recentLogs.map(e => (
              <li key={e.id} className="border-t border-[var(--at-line)] pt-3 text-sm">
                <p>{e.description}</p>
                <p className="text-xs text-[var(--at-muted)] mt-1">
                  {e.actor} · {formatDateTime(e.timestamp)}
                </p>
              </li>
            ))}
          </ul>
        ) : logsError !== null ? null : (
          <p className="text-sm text-[var(--at-muted)]">{m('noRecent')}</p>
        )}
        <Link to="/system-administrator/audit-log" className="text-sm text-[var(--at-link)] hover:text-[var(--at-link-hover)] mt-4 inline-block">
          {m('viewAll')}
        </Link>
      </section>
    </FeaturePage>
  );
}
