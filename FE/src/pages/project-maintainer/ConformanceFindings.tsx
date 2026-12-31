import AskMentorButton from '@/components/ask/AskMentorButton';
import { useEffect, useState } from 'react';
import { useProjectParam } from '@/features/useProjectParam';
import { projectHref } from '@/features/project-routes';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, App, Button, Empty, Input, Modal, Progress, Segmented, Select, Spin, Tag, Tooltip } from 'antd';
import { Copy, ExternalLink, Mail, MessageCircleQuestionMark, ScanSearch } from 'lucide-react';
import { WorkspacePage } from './workspace';
import { panel } from './workspace-store';
import { importNote, recurrenceText,
  DECISIONS, FINDINGS_LIMIT, FINDING_TYPES, RESOLUTIONS, locateFinding, actionsFor, fixBrief, githubUrl, inView, isWorkspaceWide, latestPerProblem, pullRequestsUrl, resolutionOf, decideFinding, explainFinding, fetchAssignees, fetchFindings, fetchOverview, findingTitle, isRunning, mailBlocked, missingAtHead, notifyFindings, notifyMessage, problemsOf, runCheck, startCommit, startProblem, underEarlierRules,
} from '@/features/conformance';
import type { DecisionKind, Finding, FindingView, Overview } from '@/features/conformance';
import { useAuth } from '@/auth/auth-context';
import { markFindingsSeen } from '@/features/unread-findings';
import { trackJobs } from '@/features/background-jobs';
import { formatDate, formatDateTime } from '@/i18n/format';
import { localizeStage } from '@/i18n';
import { defineMessages, message as translate, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  mine: 'Assigned to me', resolvedView: 'Resolved', acrossCommits: 'Across every checked commit, one line for each problem.', noMine: 'No fix is assigned to you in this workspace.', noResolved: 'Nothing resolved yet. A finding moves here when a later commit no longer has it.',
  assignedTo: 'Assigned to {name}.', assignedYou: 'Assigned to you.', noAssignee: 'Nobody is assigned.', someone: 'someone who left', resolvedLine: 'Resolved by commit {hash} on {date}.', resolvedPlain: 'Resolved.', mergedLine: 'Gone at the merge in commit {hash} on {date}.', goneLine: 'The commit this was found in is no longer in the repository. The default branch does not have the problem at commit {hash} ({date}).',
  earlier: 'Earlier rules', earlierTip: 'Recorded under an earlier diagram or earlier rules. This commit is not checked again.', recheckEarlier: ' · earlier rules',
  earlierNote: "These findings were recorded under an earlier diagram or earlier rules. They are this commit's history, not a result under the current rules.",
  notAtHead: 'Not in the newest commit', notAtHeadTip: 'The newest checked commit of the default branch ({hash}) does not have this problem: it is gone, or it is only on another branch.', newest: ' · newest',
  editFix: 'Change request', withdraw: 'Withdraw', requested: 'Fix requested.', requestedFrom: 'Fix requested from {name}. They get a notification.', fixTitle: 'Request a fix', editFixTitle: 'Change the fix request',
  assignee: 'Who fixes it? (optional)', assigneeNone: 'Nobody yet', assigneeHint: 'This person gets a notification with a link to the finding.', membersFailed: 'Could not load the members. You can still request the fix without an assignee.', fixNote: 'Note (optional)', you: '{name} (you)',
  next: 'Next: change the code on a branch, then open, review and merge the pull request on GitHub. ArchTime does not block merges. The finding resolves by itself once the merged change is mined and the problem is gone.',
  nextConvention: 'Next: follow the convention in the coming commits. The message of this commit does not change, so the finding does not resolve by itself: a project manager accepts or dismisses it.',
  recurred: 'Back again', resolvedMeans: 'The check no longer finds this dependency in the code. It does not test whether the feature still works.', notFixed: 'Reopen it if this commit did not really fix it.',
  onGithub: 'Commit on GitHub', fixCommit: 'Fixing commit on GitHub', pulls: 'Pull requests on GitHub', copyBrief: 'Copy for the pull request', copied: 'Copied.', copyFailed: 'Could not copy.',
  linkedTitle: 'The finding you opened', linkedGone: 'The finding in this link was not found among the commits checked most recently. The diagram, the rules or the history may have changed since.', linkedLoading: 'Looking for the finding in this link…', capped: 'Only the newest {n} were read, so older ones may be missing.', closeLinked: 'Close', readOnly: 'Only project managers decide on findings. You can read them, and see the fixes assigned to you.',
  reopened: 'Finding reopened.', marked: 'Marked as {label}.', decideFailed: 'Could not save the decision.', explainFailed: 'Could not explain this finding.', error: 'error', warning: 'warning',
  outdatedTip: 'The last check no longer finds this: the diagram or the rules changed since.', outdated: 'Outdated', imports: '{count} imports in {files}', imports_one: '1 import in {files}', files: '{count} files', files_one: '1 file',
  noFile: 'No file makes this dependency', commit: ' · commit', reopen: 'Reopen', hideExplanation: 'Hide explanation', explanation: 'Explanation', explain: 'Explain', decidedOn: '{label} on {date}',
  carried: ' (carried over from commit {hash})', filesToLook: 'Files to look at', importsWord: 'imports', more: 'and {n} more.',
  aiBy: 'AI explanation by {model}, {date}. Check it against the files before acting.', askAgain: 'Ask again', decideTitle: '{verb} this finding', save: 'Save', why: 'Why? Everyone who meets this finding later reads it.',
  checkFailed: 'Could not load the conformance check.', findingsFailed: 'Could not load the findings.', mailFailed: 'Could not send the e-mail.',
  running: 'The check is running in the background. You can leave this page and keep working: you will be told when it finishes.', retry: 'Retry',
  notConfirmed: 'The component diagram is not confirmed yet.', notConfirmedBody: 'The check compares the code with the confirmed diagram. {link} and confirm it first.', openDiagram: 'Open the Component Diagram',
  noPaths: 'No paths mapped for: {list}.', noPathsBody: 'Files of these components are not checked. Add path prefixes in the {link}.', diagram: 'Component Diagram',
  stale: 'The diagram or the rules changed since some commits were checked. Run the check to update their findings.', waiting: 'The check is waiting to start.', checkingStage: 'Checking in the background: {stage}',
  leave: 'You can leave this page and keep working; you will be told when it finishes. The findings below update when it does.', lastFailed: 'The last check failed.',
  afterBaseline: 'Commits after the baseline {hash} are checked.', everyCommit: 'The diagram was confirmed before anything was mined: every commit is checked.',
  mailTip: 'E-mail open findings of the newest commit. In an organization workspace they go to its assigned project managers; in a personal one, to the owner and the project managers. Each person gets a finding once; this also happens by itself after every fetch or mine.',
  mailChecking: 'Wait for the check to finish: the findings may change.', mailStale: 'The diagram or the rules changed since the newest commit was checked. Run the check first, then e-mail its findings.', mailNewest: 'Run the check first: the newest commit is not checked yet.', waitingNewest: 'The newest commit of the default branch is not checked yet. Findings about the code are announced after it is.',
  mail: 'E-mail new findings', checking: 'Checking…', run: 'Run check',
  runTip: 'Checks the commits after the baseline that were not checked against the current diagram and rules yet. A commit checked before is checked again by itself when the diagram, the rules or the baseline change.', noneChecked: 'No commit has been checked yet. Run the check, or mine new commits.', nothing: 'Nothing checked yet.',
  commitLabel: 'Commit', findingsCount: '{count} findings', findingsCount_one: '1 finding', recheck: ' · needs re-check', which: 'Which findings', open: 'Open', decided: 'Decided', all: 'All',
  summary: '{files} files checked, {unmapped} outside every component · {errors} · {warnings} · checked {date}', errors: '{count} errors', errors_one: '1 error', warnings: '{count} warnings', warnings_one: '1 warning',
  unresolved: ' · {count} rules name a component the diagram no longer has', unresolved_one: ' · 1 rule names a component the diagram no longer has', noOpen: 'No open findings for this commit.', noFindings: 'No findings to show.',
  title: 'Conformance Findings', intro: 'Where new commits break the confirmed component diagram.',
  details: 'Each new commit is checked for forbidden, missing and undeclared dependencies, and for messages that break the commit convention ({format}, {task}, {arch}). For every dependency between components that gained or lost an import, on merge commits too, Arch-Change should name both components; the check reports it when neither is named. Write "none" only when there is no such import. Every finding lists the files behind it.',
  limits: 'The check reads the code without running it: imports, re-exports, require and dynamic imports whose path is written in the code, also those that only take types. An import is a dependency, not proof that a function is called. A path computed while running is not read, so no finding does not mean no dependency. A forbidden dependency is not marked resolved while the code still reaches the other component through files outside every component, or loads a path that could not be read.',
}, {
  mine: 'Giao cho tôi', resolvedView: 'Đã khắc phục', acrossCommits: 'Trên mọi commit đã kiểm tra, mỗi vấn đề một dòng.', noMine: 'Không có yêu cầu sửa nào giao cho bạn trong không gian làm việc này.', noResolved: 'Chưa có gì được khắc phục. Phát hiện chuyển sang đây khi một commit sau không còn vấn đề đó.',
  assignedTo: 'Giao cho {name}.', assignedYou: 'Giao cho bạn.', noAssignee: 'Chưa giao cho ai.', someone: 'người đã rời đi', resolvedLine: 'Khắc phục bởi commit {hash} lúc {date}.', resolvedPlain: 'Đã khắc phục.', mergedLine: 'Đã hết khi merge ở commit {hash} lúc {date}.', goneLine: 'Commit có vấn đề này không còn trong kho. Nhánh mặc định không có vấn đề ở commit {hash} ({date}).',
  earlier: 'Theo quy tắc cũ', earlierTip: 'Được ghi theo sơ đồ hoặc quy tắc trước đây. Commit này không được kiểm tra lại.', recheckEarlier: ' · theo quy tắc cũ',
  earlierNote: 'Các phát hiện này được ghi theo sơ đồ và quy tắc trước đây. Đây là lịch sử của commit, không phải kết quả theo quy tắc hiện tại.',
  notAtHead: 'Không có ở commit mới nhất', notAtHeadTip: 'Commit mới nhất đã kiểm tra của nhánh mặc định ({hash}) không có vấn đề này: nó đã hết, hoặc chỉ nằm trên một nhánh khác.', newest: ' · mới nhất',
  editFix: 'Đổi yêu cầu', withdraw: 'Rút yêu cầu', requested: 'Đã yêu cầu sửa.', requestedFrom: 'Đã yêu cầu {name} sửa. Người này sẽ nhận được thông báo.', fixTitle: 'Yêu cầu sửa', editFixTitle: 'Đổi yêu cầu sửa',
  assignee: 'Ai sẽ sửa? (không bắt buộc)', assigneeNone: 'Chưa giao', assigneeHint: 'Người này nhận thông báo kèm liên kết tới phát hiện.', membersFailed: 'Không tải được thành viên. Bạn vẫn có thể yêu cầu sửa mà chưa giao cho ai.', fixNote: 'Ghi chú (không bắt buộc)', you: '{name} (bạn)',
  next: 'Tiếp theo: sửa mã trên một nhánh, rồi mở, review và merge pull request trên GitHub. ArchTime không chặn merge. Phát hiện tự chuyển sang đã khắc phục khi thay đổi đã merge được mining và vấn đề không còn.',
  nextConvention: 'Tiếp theo: theo đúng quy ước ở các commit sau. Thông điệp của commit này không đổi nên phát hiện không tự khắc phục: quản lý dự án chấp nhận hoặc bỏ qua nó.',
  recurred: 'Tái diễn', resolvedMeans: 'Lần kiểm tra không còn thấy phụ thuộc này trong mã. Nó không kiểm thử chức năng còn chạy đúng hay không.', notFixed: 'Mở lại nếu commit này chưa thật sự khắc phục vấn đề.',
  onGithub: 'Commit trên GitHub', fixCommit: 'Commit khắc phục trên GitHub', pulls: 'Pull request trên GitHub', copyBrief: 'Sao chép cho pull request', copied: 'Đã sao chép.', copyFailed: 'Không sao chép được.',
  linkedTitle: 'Phát hiện bạn vừa mở', linkedGone: 'Không tìm thấy phát hiện của liên kết này trong các commit được kiểm tra gần đây. Sơ đồ, quy tắc hoặc lịch sử có thể đã thay đổi từ đó.', linkedLoading: 'Đang tìm phát hiện của liên kết này…', capped: 'Chỉ đọc {n} phát hiện mới nhất nên có thể thiếu phát hiện cũ hơn.', closeLinked: 'Đóng', readOnly: 'Chỉ quản lý dự án quyết định về phát hiện. Bạn có thể xem, và thấy các yêu cầu sửa giao cho mình.',
  reopened: 'Đã mở lại phát hiện.', marked: 'Đã đánh dấu là {label}.', decideFailed: 'Không lưu được quyết định.', explainFailed: 'Không giải thích được phát hiện này.', error: 'lỗi', warning: 'cảnh báo',
  outdatedTip: 'Lần kiểm tra gần nhất không còn thấy điều này: sơ đồ hoặc quy tắc đã thay đổi từ đó.', outdated: 'Đã cũ', imports: '{count} import trong {files}', files: '{count} tệp',
  noFile: 'Không tệp nào tạo ra phụ thuộc này', commit: ' · commit', reopen: 'Mở lại', hideExplanation: 'Ẩn giải thích', explanation: 'Giải thích', explain: 'Giải thích', decidedOn: '{label} lúc {date}',
  carried: ' (kế thừa từ commit {hash})', filesToLook: 'Các tệp cần xem', importsWord: 'import', more: 'và {n} mục nữa.',
  aiBy: 'Giải thích AI bởi {model}, {date}. Hãy đối chiếu với các tệp trước khi hành động.', askAgain: 'Hỏi lại', decideTitle: '{verb} phát hiện này', save: 'Lưu', why: 'Vì sao? Mọi người gặp phát hiện này sau đều sẽ đọc.',
  checkFailed: 'Không tải được kết quả kiểm tra tuân thủ.', findingsFailed: 'Không tải được các phát hiện.', mailFailed: 'Không gửi được e-mail.',
  running: 'Việc kiểm tra đang chạy nền. Bạn có thể rời trang và tiếp tục làm việc: bạn sẽ được báo khi xong.', retry: 'Thử lại',
  notConfirmed: 'Sơ đồ thành phần chưa được xác nhận.', notConfirmedBody: 'Việc kiểm tra so sánh mã với sơ đồ đã xác nhận. {link} và xác nhận trước.', openDiagram: 'Mở Sơ đồ thành phần',
  noPaths: 'Chưa ánh xạ đường dẫn cho: {list}.', noPathsBody: 'Tệp của các thành phần này không được kiểm tra. Hãy thêm tiền tố đường dẫn trong {link}.', diagram: 'Sơ đồ thành phần',
  stale: 'Sơ đồ hoặc quy tắc đã thay đổi kể từ khi một số commit được kiểm tra. Hãy chạy kiểm tra để cập nhật phát hiện.', waiting: 'Việc kiểm tra đang chờ bắt đầu.', checkingStage: 'Đang kiểm tra nền: {stage}',
  leave: 'Bạn có thể rời trang và tiếp tục làm việc; bạn sẽ được báo khi xong. Các phát hiện bên dưới sẽ cập nhật khi đó.', lastFailed: 'Lần kiểm tra gần nhất thất bại.',
  afterBaseline: 'Các commit sau mốc chuẩn {hash} được kiểm tra.', everyCommit: 'Sơ đồ được xác nhận trước khi có gì được mining: mọi commit đều được kiểm tra.',
  mailTip: 'Gửi email về các phát hiện mở của commit mới nhất. Dự án của tổ chức: gửi quản lý dự án được chỉ định. Dự án cá nhân: gửi chủ sở hữu và quản lý dự án. Mỗi người nhận một phát hiện một lần; việc này cũng tự chạy sau mỗi lần lấy hoặc mining.',
  mailChecking: 'Hãy đợi kiểm tra xong: các phát hiện có thể thay đổi.', mailStale: 'Sơ đồ hoặc quy tắc đã thay đổi từ khi commit mới nhất được kiểm tra. Hãy chạy kiểm tra trước, rồi gửi e-mail.', mailNewest: 'Hãy chạy kiểm tra trước: commit mới nhất chưa được kiểm tra.', waitingNewest: 'Commit mới nhất của nhánh mặc định chưa được kiểm tra. Phát hiện trong mã được báo sau khi kiểm tra xong.',
  mail: 'Gửi e-mail phát hiện mới', checking: 'Đang kiểm tra…', run: 'Chạy kiểm tra',
  runTip: 'Kiểm tra các commit sau mốc chuẩn chưa được kiểm tra với sơ đồ và quy tắc hiện tại. Commit đã kiểm tra sẽ tự được kiểm tra lại khi sơ đồ, quy tắc hoặc mốc chuẩn thay đổi.', noneChecked: 'Chưa commit nào được kiểm tra. Hãy chạy kiểm tra, hoặc mining commit mới.', nothing: 'Chưa kiểm tra gì.',
  commitLabel: 'Commit', findingsCount: '{count} phát hiện', recheck: ' · cần kiểm tra lại', which: 'Phát hiện nào', open: 'Mở', decided: 'Đã quyết', all: 'Tất cả',
  summary: '{files} tệp được kiểm tra, {unmapped} nằm ngoài mọi thành phần · {errors} · {warnings} · kiểm tra lúc {date}', errors: '{count} lỗi', warnings: '{count} cảnh báo',
  unresolved: ' · {count} quy tắc nhắc tới thành phần không còn trong sơ đồ', noOpen: 'Commit này không có phát hiện mở nào.', noFindings: 'Không có phát hiện để hiển thị.',
  title: 'Kết quả kiểm tra tuân thủ', intro: 'Những chỗ commit mới vi phạm sơ đồ thành phần đã xác nhận.',
  details: 'Mỗi commit mới được kiểm tra các phụ thuộc bị cấm, thiếu hoặc chưa khai báo, và các thông điệp vi phạm quy ước commit ({format}, {task}, {arch}). Với mỗi phụ thuộc giữa hai thành phần được thêm hoặc bỏ import, kể cả ở commit merge, Arch-Change nên ghi cả hai thành phần; phần kiểm báo khi không ghi thành phần nào. Chỉ ghi "none" khi không có import nào như vậy. Mỗi phát hiện liệt kê các tệp đứng sau nó.',
  limits: 'Việc kiểm tra đọc mã mà không chạy nó: import, re-export, require và import động có đường dẫn viết sẵn trong mã, kể cả loại chỉ lấy kiểu. Import là một phụ thuộc, không chứng minh có lời gọi hàm. Đường dẫn chỉ tính ra lúc chạy thì không đọc được, nên không có phát hiện không có nghĩa là không có phụ thuộc. Phụ thuộc bị cấm không được ghi là đã khắc phục khi mã vẫn tới thành phần kia qua tệp nằm ngoài mọi thành phần, hoặc còn nạp một đường dẫn chưa đọc được.',
});

type Person = { userId: string; name: string };
const VIEWS: readonly FindingView[] = ['open', 'mine', 'resolved', 'decided', 'all'];
const shown = 20;
const when = (iso: string) => formatDateTime(iso);

function GithubLink({ href, children }: { href: string | null; children: string }) {
  if (!href) return null;
  return <a href={href} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[var(--at-link)] hover:underline">{children}<ExternalLink size={12} aria-hidden="true" /></a>;
}

function FindingCard({ finding, project, manages, past, earlier = false, onChange }: { /** Its commit was checked under earlier rules and is not checked again. */ earlier?: boolean; finding: Finding; project: string; manages: boolean; /** The newest commit, when it does not have this problem. */ past?: string | null; onChange: (next: Finding) => void }) {
  const userId = useAuth().user?.id;
  const { message } = App.useApp();
  const [deciding, setDeciding] = useState<DecisionKind | null>(null);
  const [note, setNote] = useState('');
  const [assignee, setAssignee] = useState('');
  const [members, setMembers] = useState<Person[] | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [open, setOpen] = useState(false);
  const m = useMessages(MSG);
  const type = FINDING_TYPES[finding.type];
  const status = resolutionOf(finding), view = RESOLUTIONS[status];
  const history = earlier && (status === 'open' || status === 'fix_requested');
  const commitUrl = githubUrl(finding.commitUrl);
  const active = Array.isArray(members) ? members : [];

  function start(kind: DecisionKind) {
    const editing = kind === 'fix' && status === 'fix_requested';
    setNote(editing ? finding.decision?.note ?? '' : '');
    setAssignee(editing ? finding.assigneeId ?? '' : '');
    setDeciding(kind);
    if (kind === 'fix' && !Array.isArray(members)) {
      fetchAssignees(project).then(setMembers).catch(() => setMembers('failed'));
    }
  }
  async function copyBrief() {
    try { await navigator.clipboard.writeText(fixBrief(finding)); message.success(m('copied')); }
    catch { message.error(m('copyFailed')); }
  }

  async function decide(kind: DecisionKind | 'reopen', text = '') {
    setBusy(true);
    try {
      const assigneeId = kind === 'fix' ? assignee || null : null;
      onChange(await decideFinding(project, finding.id, kind, text.trim(), assigneeId));
      setDeciding(null); setNote('');
      const person = active.find(p => p.userId === assigneeId);
      message.success(kind === 'reopen' ? m('reopened') : kind === 'fix' ? (person && person.userId !== userId ? m('requestedFrom', { name: person.name }) : m('requested')) : m('marked', { label: DECISIONS[kind].label.toLowerCase() }));
    } catch (error) {
      message.error(error instanceof Error ? error.message : m('decideFailed'));
    } finally { setBusy(false); }
  }
  async function explain(refresh = false) {
    setExplaining(true);
    try { onChange(await explainFinding(project, finding.id, refresh)); setOpen(true); }
    catch (error) { message.error(error instanceof Error ? error.message : m('explainFailed')); }
    finally { setExplaining(false); }
  }

  return <article className={`${panel} space-y-3`} aria-label={findingTitle(finding)}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <Tag color={history ? undefined : finding.severity === 'error' ? 'red' : 'gold'}>{finding.severity === 'error' ? m('error') : m('warning')}</Tag>
          <Tooltip title={type.help}><Tag>{type.label}</Tag></Tooltip>
          <Tooltip title={view.help}><Tag color={history ? undefined : view.color}>{view.label}</Tag></Tooltip>
          {history && <Tooltip title={m('earlierTip')}><Tag tabIndex={0}>{m('earlier')}</Tag></Tooltip>}
          {finding.recurredAfter && <Tooltip title={recurrenceText(finding)}><Tag color="volcano">{m('recurred')}</Tag></Tooltip>}
          {finding.outdated && <Tooltip title={m('outdatedTip')}><Tag>{m('outdated')}</Tag></Tooltip>}
          {past && <Tooltip title={m('notAtHeadTip', { hash: past })}><Tag tabIndex={0}>{m('notAtHead')}</Tag></Tooltip>}
        </div>
        <h4 className="font-semibold break-words">{findingTitle(finding)}</h4>
        <p className="text-xs text-[var(--at-muted)]">
          {finding.files.length ? m('imports', { count: finding.importCount, files: m('files', { count: finding.files.length }) }) : m('noFile')}{m('commit')} <code>{finding.snapshotHash}</code>
        </p>
      </div>
      <div className="flex flex-wrap gap-1 sm:shrink-0">
        <AskMentorButton label="AI Mentor" focus={{kind:'finding',id:finding.id,name:[finding.sourceName,finding.targetName].filter(Boolean).join(' → ') || finding.snapshotHash}} />
        {manages && actionsFor(status).map(kind => kind === 'reopen'
          ? <Tooltip key={kind} title={status === 'resolved' ? m('notFixed') : undefined}><Button size="small" loading={busy && !deciding} onClick={() => decide('reopen')}>{m(status === 'fix_requested' ? 'withdraw' : 'reopen')}</Button></Tooltip>
          : <Tooltip key={kind} title={DECISIONS[kind].help}><Button size="small" type={kind === 'fix' && status === 'open' ? 'primary' : 'default'} disabled={busy} onClick={() => start(kind)}>{kind === 'fix' && status === 'fix_requested' ? m('editFix') : DECISIONS[kind].verb}</Button></Tooltip>)}
        <Button size="small" icon={<MessageCircleQuestionMark size={13} />} loading={explaining} onClick={() => (finding.explanation ? setOpen(v => !v) : explain())}>{finding.explanation ? (open ? m('hideExplanation') : m('explanation')) : m('explain')}</Button>
      </div>
    </div>

    {finding.recurredAfter && <p className="text-xs text-[var(--at-muted)]">{recurrenceText(finding)}</p>}

    {finding.decision && <p className="text-xs text-[var(--at-muted)]">
      {m('decidedOn', { label: DECISIONS[finding.decision.kind].label, date: when(finding.decision.at) })}{finding.decision.inheritedFrom ? m('carried', { hash: finding.decision.inheritedFrom }) : ''}{finding.decision.note ? `: ${finding.decision.note}` : '.'}
    </p>}

    {status === 'fix_requested' && <div className={`space-y-2 border-l-2 ${history ? 'border-[var(--at-line)]' : 'border-[var(--at-warn)]'} pl-3 text-sm`}>
      <p className="font-medium">{finding.assigneeId ? (finding.assigneeId === userId ? m('assignedYou') : m('assignedTo', { name: finding.assigneeName || m('someone') })) : m('noAssignee')}</p>
      <p className="text-xs text-[var(--at-muted)]">{m(finding.type === 'convention' ? 'nextConvention' : 'next')}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <Button size="small" icon={<Copy size={12} />} onClick={() => void copyBrief()}>{m('copyBrief')}</Button>
        <GithubLink href={commitUrl}>{m('onGithub')}</GithubLink>
        <GithubLink href={pullRequestsUrl(commitUrl)}>{m('pulls')}</GithubLink>
      </div>
    </div>}

    {status === 'resolved' && <div className="space-y-1"><p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span>{finding.resolvedByHash && finding.resolvedAt ? m(finding.resolvedBranchGone ? 'goneLine' : finding.resolvedAtMerge ? 'mergedLine' : 'resolvedLine', { hash: finding.resolvedByHash, date: when(finding.resolvedAt) }) : m('resolvedPlain')}</span>
      <GithubLink href={githubUrl(finding.resolvedByUrl)}>{m(finding.resolvedBranchGone ? 'onGithub' : 'fixCommit')}</GithubLink>
    </p>
    {finding.type !== 'convention' && <p className="text-xs text-[var(--at-muted)]">{m('resolvedMeans')}</p>}</div>}

    {finding.files.length > 0 && <details>
      <summary className="cursor-pointer text-sm">{m('filesToLook')}</summary>
      <ul className="mt-2 space-y-1 text-xs font-mono break-all">
        {finding.imports.slice(0, shown).map(i => <li key={`${i.from}>${i.to}`}>{i.from} <span className="text-[var(--at-muted)]">{m('importsWord')}</span> {i.to}{importNote(i) && <span className="text-[var(--at-muted)]"> · {importNote(i)}</span>}</li>)}
      </ul>
      {finding.importCount > shown && <p className="text-xs text-[var(--at-muted)] mt-1">{m('more', { n: finding.importCount - shown })}</p>}
    </details>}

    {open && finding.explanation && <div className="border-l-2 border-[var(--at-link)] pl-3 space-y-2">
      <p className="text-sm whitespace-pre-wrap">{finding.explanation.text}</p>
      <p className="text-xs text-[var(--at-muted)]">{m('aiBy', { model: finding.explanation.model, date: when(finding.explanation.at) })} {manages && <Button type="link" size="small" className="!p-0" loading={explaining} onClick={() => explain(true)}>{m('askAgain')}</Button>}</p>
    </div>}

    <Modal title={deciding === 'fix' ? m(status === 'fix_requested' ? 'editFixTitle' : 'fixTitle') : deciding ? m('decideTitle', { verb: DECISIONS[deciding].verb }) : ''} open={deciding !== null} okText={deciding && !(deciding === 'fix' && status === 'fix_requested') ? DECISIONS[deciding].verb : m('save')} confirmLoading={busy}
      okButtonProps={{ disabled: !!deciding && DECISIONS[deciding].needsNote && !note.trim() }} onOk={() => deciding && decide(deciding, note)} onCancel={() => { setDeciding(null); setNote(''); }}>
      <p className="text-sm mb-3">{deciding && DECISIONS[deciding].help}</p>
      {deciding === 'fix' && <div className="mb-4">
        <label htmlFor={`assignee-${finding.id}`} className="block text-xs text-[var(--at-muted)] mb-1">{m('assignee')}</label>
        <Select id={`assignee-${finding.id}`} className="w-full" showSearch={{ optionFilterProp: 'label' }} loading={members === null} value={assignee} onChange={setAssignee}
          options={[{ value: '', label: m('assigneeNone') },
            // Until the members load, the person already assigned still reads as a name and not an id.
            ...(assignee && !active.some(p => p.userId === assignee) ? [{ value: assignee, label: finding.assigneeName || m('someone') }] : []),
            ...active.map(p => ({ value: p.userId, label: p.userId === userId ? m('you', { name: p.name }) : p.name }))]} />
        <p className="mt-1 text-xs text-[var(--at-muted)]">{members === 'failed' ? m('membersFailed') : m('assigneeHint')}</p>
      </div>}
      <label htmlFor={`note-${finding.id}`} className="block text-xs text-[var(--at-muted)] mb-1">{m(deciding === 'fix' ? 'fixNote' : 'why')}</label>
      <Input.TextArea id={`note-${finding.id}`} rows={3} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} />
    </Modal>
  </article>;
}

function Findings({ project, manages }: { project: string; manages: boolean }) {
  const userId = useAuth().user?.id;
  const { message } = App.useApp();
  const [overview, setOverview] = useState<Overview | null>(null);
  const [query, setQuery] = useSearchParams();
  const linked = useProjectParam();
  // The commit lives in the URL too: a link opened while this page is already showing changes it. Without one, or with one
  // that is not checked any more, it is the newest commit of the default branch.
  const wanted = linked === project ? query.get('snapshotId') : null;
  const snapshotId = overview ? (overview.checks.some(c => c.snapshotId === wanted) ? wanted! : startCommit(overview)) : undefined;
  const setSnapshotId = (id: string) => setQuery(q => { const next = new URLSearchParams(q); next.set('snapshotId', id); return next; }, { replace: true });
  // The list lives in the URL, so a notification can open one and a reload keeps it.
  const status = VIEWS.find(v => v === query.get('view')) ?? 'open';
  const setStatus = (view: FindingView) => setQuery(q => { const next = new URLSearchParams(q); if (view === 'open') next.delete('view'); else next.set('view', view); return next; }, { replace: true });
  // A link from a notification names one finding: it is shown first, whichever commit it belongs to.
  const linkedId = linked === project ? query.get('finding') : null;
  const [linkedFinding, setLinkedFinding] = useState<Finding | 'gone' | null>(null);
  /** What was read, and for which list: a list of another commit or view is never shown as this one. */
  const [loaded, setLoaded] = useState<{ scope: string; list: Finding[] } | null>(null);
  /** The problems of the newest commit; null when that is not known. */
  const [atHead, setAtHead] = useState<ReadonlySet<string> | null>(null);
  /** The list reached the server's limit, so older findings may be missing from it. */
  const [capped, setCapped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [revision, setRevision] = useState(0);
  const m = useMessages(MSG);

  useEffect(() => {
    const controller = new AbortController();
    fetchOverview(project, controller.signal)
      .then(next => {
        setOverview(next);
        setError(null);
        // Opening the findings is reading them (MSG26): the badge and the overview notice stop counting them.
        void markFindingsSeen(project);
      })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(MSG, 'checkFailed')); });
    return () => controller.abort();
  }, [project, revision]);

  useEffect(() => {
    if (!linkedId) return;
    const controller = new AbortController();
    setLinkedFinding(current => (current && current !== 'gone' && current.id === linkedId ? current : null));
    locateFinding(linkedId, query => fetchFindings(project, query, controller.signal), () => fetchOverview(project, controller.signal).then(o => o.checks))
      .then(found => { if (!controller.signal.aborted) setLinkedFinding(found ?? 'gone'); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(MSG, 'findingsFailed')); });
    return () => controller.abort();
  }, [project, linkedId, revision]);
  const closeLinked = () => setQuery(q => { const next = new URLSearchParams(q); next.delete('finding'); return next; }, { replace: true });

  const headId = overview?.head?.snapshotId;
  useEffect(() => {
    if (!headId) return;
    const controller = new AbortController();
    fetchFindings(project, { snapshotId: headId, limit: FINDINGS_LIMIT }, controller.signal)
      .then(list => { if (!controller.signal.aborted) setAtHead(problemsOf(list)); })
      .catch(() => { if (!controller.signal.aborted) setAtHead(null); }); // only a label depends on it
    return () => controller.abort();
  }, [project, headId, revision]);
  // Findings of a newest commit checked under earlier rules do not say what it has now.
  const headStale = !!overview?.checks.find(c => c.snapshotId === headId)?.stale;
  const pastOf = (f: Finding) => (!headStale && missingAtHead(f, overview?.head, atHead) ? overview!.head!.snapshotHash : null);

  const wide = isWorkspaceWide(status);
  const scope = wide ? status : `${status}|${snapshotId ?? ''}`;
  const findings = loaded?.scope === scope ? loaded.list : null;
  useEffect(() => {
    if (!wide && !snapshotId) return;
    const controller = new AbortController();
    const request = wide ? { status: status === 'mine' ? 'open' as const : 'resolved' as const, limit: FINDINGS_LIMIT } : { snapshotId, status: status === 'open' || status === 'decided' ? status : undefined };
    fetchFindings(project, request, controller.signal)
      .then(list => { setCapped(wide && list.length >= FINDINGS_LIMIT); const shownNow = list.filter(f => inView(f, status, userId)); setLoaded({ scope, list: wide ? latestPerProblem(shownNow) : shownNow }); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate(MSG, 'findingsFailed')); });
    return () => controller.abort();
  }, [project, snapshotId, status, wide, scope, userId, revision]);
  const changed = (next: Finding) => {
    setLoaded(now => now && { ...now, list: now.list.map(x => (x.id === next.id ? next : x)).filter(x => inView(x, status, userId)) });
    setLinkedFinding(current => (current && current !== 'gone' && current.id === next.id ? next : current));
  };

  const [mailing, setMailing] = useState(false);
  async function emailNow() {
    setMailing(true);
    try {
      const { kind, text } = notifyMessage(await notifyFindings(project));
      message[kind](text, kind === 'success' || kind === 'info' ? 4 : 8);
    } catch (cause) {
      message.error(cause instanceof Error ? cause.message : m('mailFailed'));
      // Refused because of what this page does not show yet (a check somebody else started): show it.
      if ((cause as { status?: number })?.status === 409) setRevision(v => v + 1);
    } finally { setMailing(false); }
  }

  // The check runs as a background job on the server: follow it here while it runs, then load what it found.
  const checking = isRunning(overview?.job);
  useEffect(() => {
    if (!checking) return;
    const timer = setInterval(() => {
      fetchOverview(project)
        .then(next => { setOverview(next); if (!isRunning(next.job)) setRevision(v => v + 1); })
        .catch(() => undefined);
    }, 2000);
    return () => clearInterval(timer);
  }, [checking, project]);

  async function check() {
    setRunning(true);
    try {
      const { jobId } = await runCheck(project);
      trackJobs(jobId);
      message.info(m('running'), 6);
      setRevision(v => v + 1);
    } catch (cause) {
      message.error(startProblem(cause), 8);
    } finally { setRunning(false); }
  }

  if (error && !overview) return <Alert type="error" showIcon title={error} action={<Button size="small" onClick={() => setRevision(v => v + 1)}>{m('retry')}</Button>} />;
  if (!overview) return <div className="py-20 flex justify-center"><Spin /></div>;

  const selected = overview.checks.find(c => c.snapshotId === snapshotId) ?? null;
  // The finding a link opened is already on top: the list below does not repeat it.
  const shownAbove = linkedId && linkedFinding && linkedFinding !== 'gone' ? linkedFinding.id : null;
  const noneToCome = overview.waiting === null && !checking;
  const anyStale = overview.checks.some(c => c.stale) && !noneToCome;
  const earlierOf = (f: Finding) => underEarlierRules(overview, f.snapshotId);
  const noMail = mailBlocked(overview);
  return <div className="space-y-5">
    {!overview.confirmed && <Alert type="warning" showIcon title={m('notConfirmed')}
      description={<>{m.rich('notConfirmedBody', { link: <Link key="l" to={projectHref(project, '/project-maintainer/component-diagram')}>{m('openDiagram')}</Link> })}</>} />}
    {overview.confirmed && overview.componentsWithoutPaths.length > 0 && <Alert type="info" showIcon title={m('noPaths', { list: overview.componentsWithoutPaths.join(', ') })}
      description={<>{m.rich('noPathsBody', { link: <Link key="l" to={projectHref(project, '/project-maintainer/component-diagram')}>{m('diagram')}</Link> })}</>} />}
    {(anyStale || overview.waiting === 'diagram') && <Alert type="info" showIcon title={m('stale')} />}
    {overview.waiting === 'newest-commit' && !checking && <Alert type="info" showIcon title={m('waitingNewest')} />}
    {error && <Alert type="error" showIcon closable title={error} onClose={() => setError(null)} />}
    {checking && overview.job && <Alert type="info" showIcon title={overview.job.status === 'queued' ? m('waiting') : m('checkingStage', { stage: localizeStage(overview.job.stage) })}
      description={<div className="space-y-1"><Progress percent={Math.round(overview.job.progress)} size="small" status="active" /><p>{m('leave')}</p></div>} />}
    {overview.job?.status === 'failed' && <Alert type="error" showIcon closable title={m('lastFailed')} description={localizeStage(overview.job.stage.replace(/^Failed:\s*/, ''))} />}

    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="text-sm text-[var(--at-muted)]">
        {overview.confirmed && (overview.baselineCommit
          ? <>{m.rich('afterBaseline', { hash: <code key="h">{overview.baselineCommit.slice(0, 7)}</code> })}</>
          : <>{m('everyCommit')}</>)}
      </div>
      {manages && <div className="flex flex-wrap gap-2">
        <Tooltip title={m(noMail === 'checking' ? 'mailChecking' : noMail === 'diagram' ? 'mailStale' : noMail === 'newest-commit' ? 'mailNewest' : 'mailTip')}>
          <Button icon={<Mail size={14} />} loading={mailing} disabled={!overview.confirmed || running || noMail !== null} onClick={() => void emailNow()}>{m('mail')}</Button>
        </Tooltip>
        {/* One check: commits whose diagram, rules or baseline changed are checked again by it, so there is no "re-check all". */}
        <Tooltip title={m('runTip')}>
          <Button type="primary" icon={<ScanSearch size={14} />} loading={running || checking} disabled={!overview.confirmed} onClick={() => void check()}>{checking ? m('checking') : m('run')}</Button>
        </Tooltip>
      </div>}
    </div>
    {!manages && <p className="text-sm text-[var(--at-muted)]">{m('readOnly')}</p>}

    {linkedId && !linkedFinding && !error && <p role="status" className="flex items-center gap-2 text-sm text-[var(--at-muted)]"><Spin size="small" />{m('linkedLoading')}</p>}
    {linkedId && linkedFinding && <section aria-label={m('linkedTitle')} className="space-y-3">
      <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{m('linkedTitle')}</h3><Button size="small" onClick={closeLinked}>{m('closeLinked')}</Button></div>
      {linkedFinding === 'gone' ? <Alert type="info" showIcon title={m('linkedGone')} /> : <FindingCard finding={linkedFinding} past={pastOf(linkedFinding)} earlier={earlierOf(linkedFinding)} project={project} manages={manages} onChange={changed} />}
    </section>}

    {!overview.checks.length
      ? <div className={panel}><Empty description={overview.confirmed ? m('noneChecked') : m('nothing')} /></div>
      : <>
        <div className="flex flex-wrap items-end gap-3">
          {!wide && <div className="w-full sm:w-96">
            <label htmlFor="conformance-commit" className="block text-xs text-[var(--at-muted)] mb-1">{m('commitLabel')}</label>
            <Select id="conformance-commit" className="w-full" value={snapshotId} onChange={setSnapshotId}
              options={[...(overview.head && !overview.checks.some(c => c.snapshotId === headId) ? [{ value: overview.head.snapshotId, label: `${overview.head.snapshotHash}${m('newest')} · ${formatDate(overview.head.commitDate)}` }] : []), ...overview.checks.map(c => ({ value: c.snapshotId, label: `${c.snapshotHash}${c.snapshotId === headId ? m('newest') : ''} · ${formatDate(c.commitDate)} · ${m('findingsCount', { count: c.counts.findings })}${c.stale ? m(noneToCome ? 'recheckEarlier' : 'recheck') : ''}` }))]} />
          </div>}
          <div className="max-w-full overflow-x-auto"><Segmented<FindingView> aria-label={m('which')} value={status} onChange={setStatus}
            options={[{ value: 'open', label: m('open') }, { value: 'mine', label: m('mine') }, { value: 'resolved', label: m('resolvedView') }, { value: 'decided', label: m('decided') }, { value: 'all', label: m('all') }]} /></div>
        </div>
        {wide && <p className="text-xs text-[var(--at-muted)]">{m('acrossCommits')}{capped && ` ${m('capped', { n: FINDINGS_LIMIT })}`}</p>}
        {!wide && underEarlierRules(overview, snapshotId) && <Alert type="info" showIcon title={m('earlierNote')} />}
        {!wide && selected && <p className="text-xs text-[var(--at-muted)]">
          {m('summary', { files: selected.counts.files, unmapped: selected.counts.unmappedFiles, errors: m('errors', { count: selected.counts.errors }), warnings: m('warnings', { count: selected.counts.warnings }), date: when(selected.checkedAt) })}
          {selected.unresolvedRules.length > 0 && m('unresolved', { count: selected.unresolvedRules.length })}
        </p>}
        {findings === null
          ? <div className="py-10 flex justify-center"><Spin /></div>
          : !findings.length
            ? <div className={panel}><Empty description={status === 'open' ? m('noOpen') : status === 'mine' ? m('noMine') : status === 'resolved' ? m('noResolved') : m('noFindings')} /></div>
            : <div className="space-y-3">{findings.filter(f => !shownAbove || f.id !== shownAbove).map(f => <FindingCard key={f.id} finding={f} past={pastOf(f)} earlier={earlierOf(f)} project={project} manages={manages} onChange={changed} />)}</div>}
      </>}
  </div>;
}

export default function ConformanceFindings() {
  const m = useMessages(MSG);
  return <WorkspacePage scope="readable" title={m('title')} description={m('intro')}
    details={<><p>{m.rich('details', { format: <code key="f">type(scope): summary</code>, task: <code key="t">Task:</code>, arch: <code key="a">Arch-Change:</code> })}</p><p>{m('limits')}</p></>}>
    {(project, _dirty, manages) => <Findings key={project} project={project} manages={manages} />}
  </WorkspacePage>;
}
