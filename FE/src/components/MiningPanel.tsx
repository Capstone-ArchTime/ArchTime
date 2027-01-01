import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { projectHref } from '@/features/project-routes';
import { Alert, App, Button, Checkbox, DatePicker, Modal, Select, Spin, Tag, Tooltip } from 'antd';
import {
  ACTIVE_STATUSES, cancelMiningJob, getMiningEstimate, getReleaseEstimate, getMiningOverview, startMining, startScan,
  type MiningEstimate, type MiningOverview,
} from '@/features/mining-api';
import { getAIModelsConfig } from '@/features/admin-api';
import type { AIModelConfig } from '@/features/admin-api';
import { LARGE_JOB, planMining, roughly, secondsLeft, type MiningPlan } from '@/features/mining-plan';
import { coverageRows, describeBatchProgress, monthBounds } from '@/features/mining-coverage';
import { ApiError } from '@/api/client';
import { trackJobs } from '@/features/background-jobs';
import { notifyFindings, notifyMessage } from '@/features/conformance';
import { Link } from 'react-router-dom';
import { Loader2, Mail } from 'lucide-react';
import { Details } from './PageHeader';
import RepositoryTokenModal from './RepositoryTokenModal';
import { getWorkspace } from '@/features/workspace-summary';
import { localizeStage, translateOr } from '@/i18n';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';

const HELP = ['network', 'timeout', 'auth', 'not_found', 'disk', 'memory', 'stalled', 'interrupted'] as const;

const MSG = defineMessages({
  loadFailed: 'Could not load mining status.', estimateFailed: 'Could not estimate this range.', requestFailed: 'The request failed.', mailFailed: 'The findings could not be e-mailed.',
  title: 'Mining · {name}', retry: 'Retry', coverage: 'Mining coverage', minedOf: '{mined} / {total} commits mined', remaining: ' · {n} remaining', fullyMined: 'Fully mined',
  notScanned: 'The repository has not been scanned yet.', inProgress: 'Job in progress', scanning: 'Scanning the repository', mining: 'Mining in progress', unreadable: ' · {n} unreadable',
  serverHint: 'It runs on the server: you can close this window and keep working.', stopping: 'Stopping — finished batches are kept.', stop: 'Stop after current commit',
  lastFailed: 'The last job failed', lastStopped: 'The last job was stopped', keptCount: '{processed} of {total} commits were analyzed and kept.',
  scanStarted: 'Scan started.', scan: 'Scan repository', scanHint: 'Reads the commit history so you can choose what to mine. No source analysis happens yet.',
  byMonth: 'Commit history by month', perMonth: 'Commits per month', clickMonth: ' · click a month to select it', minedLegend: 'mined', notMinedLegend: 'not mined',
  monthLabel: '{month}: {mined} of {total} commits mined', monthTitle: '{month} · {mined}/{total} mined',
  later: 'You can choose more to mine when this job ends.', choose: 'Choose what to mine', range: 'Time range', from: 'From', to: 'To', model: 'AI model', default: '(default)', selectModel: 'Select AI model',
  estimate: '{inRange} commits, {already} already mined, {toMine} to mine in {count} batches', estimate_one: '{inRange} commits, {already} already mined, {toMine} to mine in 1 batch', counting: 'Counting…',
  again: 'Also mine again the commits that are already mined', againHint: 'Needed when a page says that revisions were read by different versions of ArchTime.',
  started: 'Mining started.', mineRange: 'Mine this range', continueAll: 'Continue: mine all remaining', continueAllN: 'Continue: mine all remaining ({n})', mineAll: 'Mine entire history',
  releasesHint: 'Mines the tagged commits (releases) first, so the architecture at each release is ready early; then every other commit not mined yet.',
  releasesStarted: 'Mining releases first.', releases: 'Releases first, then the rest', releasesOnly: 'Releases only', releasesOnlyHint: 'Mines only the tagged commits (releases) that are not mined yet. You can mine the rest later.', releasesOnlyStarted: 'Mining the releases.', noReleases: 'No release is left to mine: every tagged commit is mined, or the repository has no tags.', fetching: 'Fetching new commits.', checkNew: 'Check for new commits',
  batchesHint: 'Commits are analyzed in batches and saved after each one, so you can stop at any time and continue later. Each snapshot is compared with the previous mined snapshot, so mining non-adjacent ranges shows larger changes at the gaps.',
  findings: 'Conformance findings', findingsSub: 'Where mined commits break the confirmed component diagram.',
  autoCheck: 'Once the diagram is confirmed, new commits are fetched, mined and checked automatically every {n} minutes.',
  findingsHint: 'Once the component diagram is confirmed, every mined commit is checked against it, and new findings are e-mailed to its project managers (in a personal workspace, to its owner). Send them now, or open them to decide.',
  mailNew: 'E-mail new findings', openFindings: 'Open findings',
  seconds: '{n} seconds', minutes: '{n} minutes', minutes_one: '1 minute', hours: '{n} hours',
  eta: 'about {low} to {high} (estimate)', etaOne: 'about {high} (estimate)', etaUnknown: 'The time is not known yet: this workspace has no finished job to measure.', etaLeft: 'About {time} left (estimate).',
  askTitle: 'Mine {n} commits?', askStart: 'Start mining', askBack: 'Not now',
  warn_large: 'This is a large job. It uses this server’s processor and memory until it ends, and other pages can be slower meanwhile.',
  warn_memory: 'The server has only {mb} MB of memory free. The job may stop before the end.', warn_disk: 'The server has only {mb} MB of disk space free. The job may stop before the end.',
  warn_busy: 'Another job is running: this one may wait for its turn.', askKept: 'Every finished batch is saved. You can stop at any time and continue later.', askSmaller: 'To start small, choose a time range or mine the releases only.',
  lost: 'The connection to the server is interrupted', lostBody: 'What you see may be out of date. A job that was started keeps running on the server; this page asks again every few seconds.',
  startedAnyway: 'The answer was lost on the way, but the job did start.', notStarted: 'The job was not started. You can try again.',
  help_network: 'The server could not reach the repository. Check the connection, then start again: what was finished is kept.', help_timeout: 'It took too long. Start again: what was finished is kept.',
  help_auth: 'The repository refused access. The owner of a personal workspace can replace its Git token; in an organization, an owner replaces the credential.', replaceToken: 'Replace Git token', help_not_found: 'The repository was not found. Check its address and that the token may read it.',
  help_disk: 'The server has too little disk space. Ask an administrator to free some, then start again.', help_memory: 'The server ran out of memory. Mine a smaller range, or wait until other jobs end.',
  help_stalled: 'It stopped making progress. Start again: what was finished is kept.', help_interrupted: 'The server restarted while it ran. Start again: what was finished is kept.',
}, {
  loadFailed: 'Không tải được trạng thái mining.', estimateFailed: 'Không ước tính được khoảng này.', requestFailed: 'Yêu cầu thất bại.', mailFailed: 'Không gửi email kết quả kiểm tra được.',
  title: 'Mining · {name}', retry: 'Thử lại', coverage: 'Mức độ đã mining', minedOf: '{mined} / {total} commit đã mining', remaining: ' · còn {n}', fullyMined: 'Đã mining toàn bộ',
  notScanned: 'Repository chưa được quét.', inProgress: 'Tác vụ đang chạy', scanning: 'Đang quét repository', mining: 'Đang chạy mining', unreadable: ' · {n} không đọc được',
  serverHint: 'Tác vụ chạy trên máy chủ: bạn có thể đóng cửa sổ này và làm việc tiếp.', stopping: 'Đang dừng — các lô đã xong vẫn được giữ.', stop: 'Dừng sau commit hiện tại',
  lastFailed: 'Tác vụ gần nhất thất bại', lastStopped: 'Tác vụ gần nhất đã bị dừng', keptCount: 'Đã phân tích và giữ lại {processed}/{total} commit.',
  scanStarted: 'Đã bắt đầu quét.', scan: 'Quét repository', scanHint: 'Đọc lịch sử commit để bạn chọn phần cần mining. Chưa phân tích mã nguồn ở bước này.',
  byMonth: 'Lịch sử commit theo tháng', perMonth: 'Commit mỗi tháng', clickMonth: ' · bấm vào một tháng để chọn', minedLegend: 'đã mining', notMinedLegend: 'chưa mining',
  monthLabel: '{month}: đã mining {mined}/{total} commit', monthTitle: '{month} · đã mining {mined}/{total}',
  later: 'Bạn có thể chọn thêm phần cần mining khi tác vụ này xong.', choose: 'Chọn phần cần mining', range: 'Khoảng thời gian', from: 'Từ', to: 'Đến', model: 'Mô hình AI', default: '(mặc định)', selectModel: 'Chọn mô hình AI',
  estimate: '{inRange} commit, {already} đã mining, {toMine} cần mining trong {count} lô', counting: 'Đang đếm…',
  again: 'Mining lại cả các commit đã mining', againHint: 'Cần khi một trang báo rằng các phiên bản được đọc bằng những phiên bản ArchTime khác nhau.',
  started: 'Đã bắt đầu mining.', mineRange: 'Mining khoảng này', continueAll: 'Tiếp tục: mining toàn bộ phần còn lại', continueAllN: 'Tiếp tục: mining toàn bộ phần còn lại ({n})', mineAll: 'Mining toàn bộ lịch sử',
  releasesHint: 'Mining các commit có gắn tag (bản phát hành) trước, để kiến trúc tại mỗi bản phát hành có sớm; sau đó tới mọi commit chưa mining.',
  releasesStarted: 'Đang mining các bản phát hành trước.', releases: 'Bản phát hành trước, phần còn lại sau', releasesOnly: 'Chỉ các bản phát hành', releasesOnlyHint: 'Chỉ mining các commit có gắn tag (bản phát hành) chưa mining. Phần còn lại có thể mining sau.', releasesOnlyStarted: 'Đang mining các bản phát hành.', noReleases: 'Không còn bản phát hành nào để mining: mọi commit có tag đã mining, hoặc repository không có tag.', fetching: 'Đang lấy commit mới.', checkNew: 'Kiểm tra commit mới',
  batchesHint: 'Commit được phân tích theo lô và lưu sau mỗi lô, nên bạn có thể dừng bất cứ lúc nào và tiếp tục sau. Mỗi ảnh chụp được so với ảnh chụp đã mining trước đó, nên mining các khoảng không liền nhau sẽ thấy thay đổi lớn hơn ở chỗ đứt quãng.',
  findings: 'Kết quả kiểm tra tuân thủ', findingsSub: 'Những chỗ commit đã mining vi phạm sơ đồ thành phần đã xác nhận.',
  autoCheck: 'Khi sơ đồ đã được xác nhận, commit mới được tự lấy về, mining và kiểm tra mỗi {n} phút.',
  findingsHint: 'Khi sơ đồ thành phần đã được xác nhận, mọi commit đã mining đều được kiểm tra theo nó, và kết quả mới được gửi email cho quản lý dự án (với không gian làm việc cá nhân là chủ sở hữu). Gửi ngay, hoặc mở ra để quyết định.',
  mailNew: 'Gửi email kết quả mới', openFindings: 'Mở kết quả kiểm tra',
  seconds: '{n} giây', minutes: '{n} phút', hours: '{n} giờ',
  eta: 'khoảng {low} đến {high} (ước tính)', etaOne: 'khoảng {high} (ước tính)', etaUnknown: 'Chưa biết thời gian: workspace này chưa có tác vụ nào chạy xong để đo.', etaLeft: 'Còn khoảng {time} (ước tính).',
  askTitle: 'Mining {n} commit?', askStart: 'Bắt đầu mining', askBack: 'Để sau',
  warn_large: 'Đây là tác vụ lớn. Nó dùng bộ xử lý và bộ nhớ của máy chủ tới khi xong, trong lúc đó các trang khác có thể chậm hơn.',
  warn_memory: 'Máy chủ chỉ còn trống {mb} MB bộ nhớ. Tác vụ có thể dừng giữa chừng.', warn_disk: 'Máy chủ chỉ còn trống {mb} MB ổ đĩa. Tác vụ có thể dừng giữa chừng.',
  warn_busy: 'Đang có tác vụ khác chạy: tác vụ này có thể phải đợi đến lượt.', askKept: 'Mỗi lô xong đều được lưu. Bạn có thể dừng bất cứ lúc nào và tiếp tục sau.', askSmaller: 'Muốn bắt đầu nhỏ, hãy chọn một khoảng thời gian hoặc chỉ mining các bản phát hành.',
  lost: 'Kết nối tới máy chủ đang bị gián đoạn', lostBody: 'Thông tin đang hiện có thể đã cũ. Tác vụ đã bắt đầu vẫn chạy trên máy chủ; trang này tự hỏi lại sau mỗi vài giây.',
  startedAnyway: 'Phản hồi bị mất trên đường, nhưng tác vụ đã bắt đầu.', notStarted: 'Tác vụ chưa bắt đầu. Bạn có thể thử lại.',
  help_network: 'Máy chủ không kết nối được tới repository. Hãy kiểm tra mạng rồi chạy lại: phần đã xong vẫn được giữ.', help_timeout: 'Tác vụ chạy quá lâu. Hãy chạy lại: phần đã xong vẫn được giữ.',
  help_auth: 'Repository từ chối truy cập. Chủ không gian cá nhân có thể thay token Git; trong tổ chức, chủ tổ chức thay thông tin truy cập.', replaceToken: 'Thay token Git', help_not_found: 'Không tìm thấy repository. Hãy kiểm tra địa chỉ và quyền đọc của token.',
  help_disk: 'Máy chủ còn quá ít ổ đĩa. Hãy nhờ quản trị viên giải phóng rồi chạy lại.', help_memory: 'Máy chủ hết bộ nhớ. Hãy mining khoảng nhỏ hơn, hoặc đợi tác vụ khác xong.',
  help_stalled: 'Tác vụ không còn tiến triển. Hãy chạy lại: phần đã xong vẫn được giữ.', help_interrupted: 'Máy chủ khởi động lại khi tác vụ đang chạy. Hãy chạy lại: phần đã xong vẫn được giữ.',
});

type Range = { since: string; until: string };

export default function MiningPanel({ project, open, onClose, onChanged }: { project: { id: string; name: string }; open: boolean; onClose: () => void; onChanged?: () => void }) {
  const { message, modal } = App.useApp();
  const m = useMessages(MSG);
  const [overview, setOverview] = useState<MiningOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<Range | null>(null);
  const [again, setAgain] = useState(false);
  const [result, setResult] = useState<{ key: string; estimate?: MiningEstimate; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [mailing, setMailing] = useState(false);
  const [canReplace, setCanReplace] = useState(false);
  const [tokenOpen, setTokenOpen] = useState(false);
  const wasActive = useRef(false);
  const [aiModels, setAiModels] = useState<AIModelConfig[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>('');

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const next = await getMiningOverview(project.id, signal);
      if (signal?.aborted) return next;
      setOverview(next); setError(null);
      return next;
    } catch (cause) { if (!signal?.aborted) setError(cause instanceof Error ? cause.message : m('loadFailed')); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `m` changes on every render; the text is read when needed
  }, [project.id]);

  const hasHistory = !!overview?.history;
  const minedCount = overview?.mined.count ?? 0;
  const active = overview?.activeJob && ACTIVE_STATUSES.includes(overview.activeJob.status) ? overview.activeJob : null;

  // Load AI models on open
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    getAIModelsConfig(controller.signal)
      .then(res => {
        setAiModels(res.data.models.filter(m => m.enabled));
        const defaultModel = res.data.models.find(m => m.isDefault);
        if (defaultModel) setSelectedModel(defaultModel.model);
      })
      .catch(() => { if (!controller.signal.aborted) setAiModels([]); });
    return () => controller.abort();
  }, [open]);

  // Load on open, then poll while a job is queued or running.
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(() => { void refresh(controller.signal); }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [open, refresh]);
  // Also while the server does not answer: the page comes back by itself, more slowly than while a job is followed.
  const lost = error !== null;
  const following = !!active;
  useEffect(() => {
    if (!open || !following && !lost) return;
    const timer = setInterval(() => { void refresh(); }, lost ? 5000 : 2000);
    return () => clearInterval(timer);
  }, [open, following, lost, refresh]);
  // Where the running job stood when this page first saw it, to tell how long the rest takes.
  const [seen, setSeen] = useState<{ id: string; at: number; processed: number } | null>(null);
  const [now, setNow] = useState(0);
  const activeId = active?.kind === 'mine' && active.status === 'running' && active.total > 0 ? active.id : null, processed = active?.processed ?? 0;
  useEffect(() => {
    if (!activeId) return;
    const at = Date.now();
    setNow(at);
    setSeen(s => (s?.id === activeId ? s : { id: activeId, at, processed }));
  }, [activeId, processed]);
  useEffect(() => {
    if (wasActive.current && !active) onChanged?.();
    wasActive.current = !!active;
  }, [active, onChanged]);

  // Exact counts for the selected range (debounced so dragging the picker does not spam the server).
  useEffect(() => {
    if (!open || !range || !hasHistory) return;
    const controller = new AbortController();
    const key = `${range.since}|${range.until}|${again}|${minedCount}`;
    const timer = setTimeout(() => {
      getMiningEstimate(project.id, range.since, range.until, again, controller.signal)
        .then(next => { if (!controller.signal.aborted) setResult({ key, estimate: next }); })
        .catch(cause => { if (!controller.signal.aborted) setResult({ key, error: cause instanceof Error ? cause.message : translate(MSG, 'estimateFailed') }); });
    }, 300);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [open, range, again, hasHistory, project.id, minedCount]);
  const current = range && result?.key === `${range.since}|${range.until}|${again}|${minedCount}` ? result : null;
  const estimate = current?.estimate ?? null;
  const estimateError = current?.error ?? null;

  const rows = useMemo(() => coverageRows(overview?.history?.monthly ?? [], overview?.mined.monthly ?? []), [overview]);
  const peak = Math.max(1, ...rows.map(r => r.total));

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try { const result = await action(); message.success(success); trackJobs((result as { data?: { jobId?: unknown } } | undefined)?.data?.jobId); await refresh(); }
    catch (cause) {
      // Refused by the server, or no answer: then the job may have started all the same, and is not to be started twice.
      if (cause instanceof ApiError) { message.error(cause.message); return; }
      const before = overview?.activeJob?.id, next = await refresh();
      if (next?.activeJob && next.activeJob.id !== before) { message.info(m('startedAnyway')); trackJobs(next.activeJob.id); }
      else message.error([cause instanceof Error ? cause.message : m('requestFailed'), ...(next && !before ? [m('notStarted')] : [])].join(' '));
    }
    finally { setBusy(false); }
  }

  async function mail() {
    setMailing(true);
    try { const { kind, text } = notifyMessage(await notifyFindings(project.id)); message[kind](text, 8); }
    catch (cause) { message.error(cause instanceof Error ? cause.message : m('mailFailed'), 8); }
    finally { setMailing(false); }
  }

  const duration = (seconds: number) => { const { unit, n } = roughly(seconds); return m(unit, { n, count: n }); };
  const timeOf = (plan: MiningPlan) => {
    if (!plan.seconds) return null;
    const low = duration(plan.seconds.low), high = duration(plan.seconds.high);
    return low === high ? m('etaOne', { high }) : m('eta', { low, high });
  };
  const planFor = (commits: number) => planMining(commits, overview?.pace ?? null, overview?.resources ?? null);
  /** Starts at once, or first says what a large job means for the server. */
  function start(commits: number | null, action: () => Promise<unknown>, success: string) {
    const plan = planFor(commits ?? 0);
    if (!plan.ask) { void run(action, success); return; }
    const mb = { memory: overview?.resources?.freeMemoryMb, disk: overview?.resources?.freeDiskMb };
    modal.confirm({
      title: m('askTitle', { n: plan.commits.toLocaleString(m.language === 'vi' ? 'vi-VN' : 'en-US') }), width: 520, okText: m('askStart'), cancelText: m('askBack'),
      content: <div className="space-y-2">
        <p>{timeOf(plan) ?? m('etaUnknown')}</p>
        <ul className="list-disc space-y-1 pl-5">{plan.warnings.map(w => <li key={w}>{m(`warn_${w}`, { mb: Math.round((w === 'memory' ? mb.memory : w === 'disk' ? mb.disk : 0) ?? 0) })}</li>)}</ul>
        <p>{m('askKept')}</p>
        {plan.commits >= LARGE_JOB && <p>{m('askSmaller')}</p>}
      </div>,
      onOk: () => run(action, success),
    });
  }
  /** Only the releases: counted first, so that nothing is started (or asked about) when there is none. */
  async function startReleases() {
    setBusy(true);
    let commits: number;
    try { commits = (await getReleaseEstimate(project.id)).toMine; }
    catch (cause) { message.error(cause instanceof Error ? cause.message : m('estimateFailed')); return; }
    finally { setBusy(false); }
    if (!commits) { message.info(m('noReleases')); return; }
    start(commits, () => startMining(project.id, { mode: 'milestones', milestonesOnly: true, model: selectedModel }), m('releasesOnlyStarted'));
  }
  const failureHelp = (code: string | undefined) => { const known = HELP.find(c => c === code); return known ? m(`help_${known}`) : null; };
  // Only who may replace the token is told that there is one.
  const refused = !active && overview?.lastJob?.status === 'failed' && overview.lastJob.errorCode === 'auth';
  useEffect(() => {
    if (!refused) { setCanReplace(false); return; }
    const controller = new AbortController();
    getWorkspace(project.id, controller.signal).then(w => { if (!controller.signal.aborted) setCanReplace(!!w.repositoryToken?.canReplace); }).catch(() => { /* No button then. */ });
    return () => controller.abort();
  }, [refused, project.id]);
  const left = active && seen?.id === active.id ? secondsLeft(active, seen, now) : null;

  const fullyMined = overview?.remaining === 0;
  const total = overview?.history?.totalCommits ?? 0;
  const minedPercent = total ? Math.round((minedCount / total) * 100) : 0;
  const needsModel = aiModels.length > 0 && !selectedModel;
  // The stage often repeats the batch line ("Batch 1/1 - 56a9111"); only a different stage (cloning, saving…) is shown.
  const stageNote = active && !(active.kind === 'mine' && /^batch\b/i.test(active.stage)) ? localizeStage(active.stage) : '';
  return <Modal open={open} onCancel={onClose} footer={null} width={760} title={m('title', { name: project.name })} destroyOnHidden>
    {tokenOpen && <RepositoryTokenModal project={project} onClose={() => setTokenOpen(false)} />}
    {!overview && !error && <div role="status" className="p-10 text-center"><Spin /></div>}
    {error && <Alert type={overview ? 'warning' : 'error'} showIcon title={overview ? m('lost') : error} description={overview ? <>{error} {m('lostBody')}</> : undefined} action={<Button onClick={() => refresh()}>{m('retry')}</Button>} className="mb-4" />}
    {overview && <div className="space-y-6">

      {/* Where the history stands: the figure first, then a bar of it. */}
      {hasHistory ? <section aria-label={m('coverage')} className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-sm text-[var(--at-muted)]">
            {m.rich('minedOf', { mined: <span key="m" className="text-2xl font-bold text-[var(--at-text)]">{minedCount}</span>, total: <span key="t" className="text-[var(--at-text)]">{total}</span> })}
            {overview.remaining ? <span>{m('remaining', { n: overview.remaining })}</span> : null}
          </p>
          <Tag color={fullyMined ? 'green' : minedCount ? 'gold' : 'default'} className="!m-0">{fullyMined ? m('fullyMined') : translateOr(`tag.${overview.project.status}`, overview.project.status.toLowerCase())}</Tag>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--at-hover)]" aria-hidden="true">
          <div className="h-full rounded-full bg-[var(--at-link)] transition-[width] duration-500" style={{ width: `${minedPercent}%` }} />
        </div>
      </section> : <p className="text-sm text-[var(--at-muted)]">{m('notScanned')}</p>}

      {active && <section role="status" aria-label={m('inProgress')} className="rounded-xl border border-[var(--at-link)]/30 bg-[var(--at-panel-2)] p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="flex items-center gap-2 font-semibold text-[var(--at-text)]"><Loader2 size={16} className="animate-spin text-[var(--at-link)]" aria-hidden="true" />{active.kind === 'scan' ? m('scanning') : m('mining')}</span>
          <span className="text-sm font-semibold text-[var(--at-text)]">{active.progress}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-[var(--at-hover)]" aria-hidden="true">
          <div className="h-full rounded-full bg-[var(--at-link)] transition-[width] duration-500" style={{ width: `${active.progress}%` }} />
        </div>
        <p className="text-sm text-[var(--at-muted)]">
          {active.kind === 'mine' ? describeBatchProgress(active) : localizeStage(active.stage)}
          {stageNote && active.kind === 'mine' ? ` · ${stageNote}` : ''}
          {active.failedCommits ? m('unreadable', { n: active.failedCommits }) : ''}
          {left !== null && <span className="block">{m('etaLeft', { time: duration(left) })}</span>}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--at-muted)]">{m('serverHint')}</p>
          <Button danger size="small" loading={busy} onClick={() => run(() => cancelMiningJob(active.id), m('stopping'))}>{m('stop')}</Button>
        </div>
      </section>}

      {!active && overview.lastJob && ['failed', 'cancelled'].includes(overview.lastJob.status) &&
        <Alert type={overview.lastJob.status === 'failed' ? 'error' : 'warning'} showIcon
          title={overview.lastJob.status === 'failed' ? m('lastFailed') : m('lastStopped')}
          description={<>{overview.lastJob.error ?? m('keptCount', { processed: overview.lastJob.processed, total: overview.lastJob.total })}{failureHelp(overview.lastJob.errorCode) && <span className="mt-1 block">{failureHelp(overview.lastJob.errorCode)}</span>}{canReplace && <Button size="small" className="mt-2" onClick={() => setTokenOpen(true)}>{m('replaceToken')}</Button>}</>} />}

      {!hasHistory && !active && <div><Button type="primary" loading={busy} onClick={() => run(() => startScan(project.id), m('scanStarted'))}>{m('scan')}</Button>
        <p className="text-xs text-[var(--at-muted)] mt-2">{m('scanHint')}</p></div>}

      {hasHistory && <>
        <section aria-label={m('byMonth')}>
          <div className="mb-2 flex flex-wrap justify-between gap-2 text-xs text-[var(--at-muted)]">
            <span>{m('perMonth')}{active ? '' : m('clickMonth')}</span>
            <span className="flex items-center gap-3">
              <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm bg-[var(--at-link)]" />{m('minedLegend')}</span>
              <span className="flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-sm border border-[var(--at-line-strong)] bg-[var(--at-hover)]" />{m('notMinedLegend')}</span>
            </span>
          </div>
          <div className="flex items-end gap-1 h-24 overflow-x-auto pb-1 pt-1">
            {rows.map(r => {
              const selected = range && r.month === range.since.slice(0, 7) && r.month === range.until.slice(0, 7);
              return <button key={r.month} type="button" disabled={!!active} aria-pressed={!!selected} aria-label={m('monthLabel', { month: r.month, mined: r.mined, total: r.total })}
                title={m('monthTitle', { month: r.month, mined: r.mined, total: r.total })} onClick={() => setRange(monthBounds(r.month))}
                className={`relative flex-1 min-w-[10px] overflow-hidden rounded-t-md border border-[var(--at-line)] bg-[var(--at-hover)] transition-colors enabled:hover:border-[var(--at-line-strong)] disabled:cursor-default ${selected ? 'ring-2 ring-[var(--at-warn)] ring-offset-2 ring-offset-[var(--at-solid)]' : ''}`}
                style={{ height: `${Math.max(6, (r.total / peak) * 100)}%`, opacity: 1 }}>
                <span className="absolute bottom-0 left-0 right-0 bg-[var(--at-link)]" style={{ height: `${r.total ? (r.mined / r.total) * 100 : 0}%` }} />
              </button>;
            })}
          </div>
          <div className="flex justify-between at-caption text-[var(--at-muted)] mt-1"><span>{rows[0]?.month}</span><span>{rows.at(-1)?.month}</span></div>
        </section>

        {/* Choosing what to mine: hidden while a job runs (every control would be disabled anyway). */}
        {active ? <p className="text-sm text-[var(--at-muted)]">{m('later')}</p> : <section className="space-y-4" aria-label={m('choose')}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-sm mb-2" htmlFor="mining-range">{m('range')}</label>
              <DatePicker.RangePicker id="mining-range" className="w-full"
                value={undefined} placeholder={range ? [range.since, range.until] : [m('from'), m('to')]}
                onChange={(_, strings) => setRange(Array.isArray(strings) && strings[0] && strings[1] ? { since: strings[0], until: strings[1] } : null)} />
            </div>
            <div>
              <label className="block text-sm mb-2" htmlFor="mining-model">{m('model')}</label>
              <Select
                id="mining-model"
                className="w-full"
                value={selectedModel || undefined}
                onChange={setSelectedModel}
                options={aiModels.map(model => ({
                  value: model.model,
                  label: (
                    <span className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${model.provider === 'anthropic' ? 'bg-[var(--at-link)]' : model.provider === 'gemini' ? 'bg-[var(--at-accent)]' : 'bg-[var(--at-muted)]'}`} />
                      {model.model}
                      {model.isDefault && <span className="text-xs text-[var(--at-muted)]">{m('default')}</span>}
                    </span>
                  ),
                }))}
                placeholder={m('selectModel')}
              />
            </div>
          </div>
          {range && <p className="text-sm text-[var(--at-muted)]" role="status">
            <span className="text-[var(--at-text)]">{range.since} → {range.until}</span>: {estimateError ?? (estimate ? m('estimate', { inRange: estimate.inRange, already: estimate.alreadyMined, toMine: estimate.toMine, count: estimate.batchCount }) : m('counting'))}
            {estimate && estimate.toMine > 0 && timeOf(planFor(estimate.toMine)) && <span className="block">{timeOf(planFor(estimate.toMine))}</span>}
          </p>}
          {range && minedCount > 0 && <Tooltip title={m('againHint')}><Checkbox checked={again} onChange={e => setAgain(e.target.checked)}>{m('again')}</Checkbox></Tooltip>}
          <div className="flex flex-wrap gap-2">
            <Button type="primary" disabled={!range || !estimate && !estimateError || estimate?.toMine === 0 || needsModel} loading={busy}
              onClick={() => range && start(estimate?.toMine ?? null, () => startMining(project.id, { mode: 'range', ...range, ...(again ? { force: true } : {}), model: selectedModel } as any), m('started'))}>{m('mineRange')}</Button>
            <Button disabled={fullyMined || needsModel} loading={busy} onClick={() => start(overview.remaining, () => startMining(project.id, { mode: 'remaining', model: selectedModel } as any), m('started'))}>
              {overview.mined.count ? (overview.remaining ? m('continueAllN', { n: overview.remaining }) : m('continueAll')) : m('mineAll')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <Tooltip title={m('releasesOnlyHint')}>
              <Button type="link" className="!px-0" disabled={fullyMined || needsModel} loading={busy} onClick={() => void startReleases()}>{m('releasesOnly')}</Button>
            </Tooltip>
            <Tooltip title={m('releasesHint')}>
              <Button type="link" className="!px-0" disabled={fullyMined || needsModel} loading={busy}
                onClick={() => start(overview.remaining, () => startMining(project.id, { mode: 'milestones', model: selectedModel }), m('releasesStarted'))}>{m('releases')}</Button>
            </Tooltip>
            <Button type="link" className="!px-0" loading={busy} onClick={() => run(() => startScan(project.id), m('fetching'))}>{m('checkNew')}</Button>
          </div>
          <Details bodyClassName="text-xs">
            <p>{m('batchesHint')}</p>
          </Details>
        </section>}

        {overview.mined.count > 0 && <section aria-label={m('findings')} className="border-t border-[var(--at-line)] pt-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold">{m('findings')}</h3>
            <p className="text-xs text-[var(--at-muted)] mt-1">{m('findingsSub')}</p>
            {(overview.autoCheckMinutes ?? 0) > 0 && <p className="text-xs text-[var(--at-muted)] mt-1">{m('autoCheck', { n: overview.autoCheckMinutes! })}</p>}
            <Details className="mt-1" bodyClassName="text-xs"><p>{m('findingsHint')}</p></Details>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button icon={<Mail size={14} />} loading={mailing} disabled={!!active} onClick={mail}>{m('mailNew')}</Button>
            <Link to={projectHref(project.id, '/project-maintainer/conformance')} onClick={onClose}><Button>{m('openFindings')}</Button></Link>
          </div>
        </section>}
      </>}
    </div>}
  </Modal>;
}
