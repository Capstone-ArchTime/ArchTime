import { useMentorPage } from '@/features/ask-ai-context';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { displayNames } from '@/features/architecture/display-names';
import { projectHref } from '@/features/project-routes';
import type { ReactNode } from 'react';
import { Alert, App, Button, Dropdown, Popover, Progress, Select, Spin, Tag, Tooltip } from 'antd';
import { MAP_KIND, computedMapKind } from '@/features/canonical-map';
import { ArrowLeft, ChevronDown, ChevronRight, Pickaxe, RefreshCw, Settings2, Combine, Workflow, ArrowUpRight } from 'lucide-react';
import { useAuth } from '@/auth/auth-context';
import { roleHome } from '@/auth/permissions';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { readBack } from '@/components/layout/back-link';
import ArchitectureSummary, { SummaryUnavailable } from '@/components/architecture/ArchitectureSummary';
import ArchitectureViewer from '@/components/architecture/ArchitectureViewer';
import SnapshotList from '@/components/architecture/SnapshotList';
import ModelBar, { PICKER_IN_HEADER } from '@/components/architecture/ModelBar';
import ModelPicker, { RunUsage } from '@/components/architecture/ModelPicker';
import QualityPanel from '@/components/architecture/QualityPanel';
import AccountMenu from '@/components/AccountMenu';
import ViewModeSwitch from '@/components/ViewModeSwitch';
import { ViewModeChooseContext, ViewModeContext, resolveViewMode } from '@/features/view-mode';
import type { ViewMode } from '@/features/view-mode';
import { saveViewMode } from '@/features/profile-api';
import MiningPanel from '@/components/MiningPanel';
import ProposalReview from '@/components/architecture/ProposalReview';
import RefineOutlook from '@/components/architecture/RefineOutlook';
import { outlookText } from '@/features/architecture/refine-words';
import MapView from '@/components/c4/MapView';
import type { C4Level, C4Place } from '@/components/c4/C4Explorer';
import { C4_DEMO_ID, c4DemoEnabled, c4SourceFor } from '@/features/c4/source';
import type { ArchitectureC4DataSource } from '@/features/c4/source';
import { FIXTURES, getFixture } from '@/features/architecture/fixtures';
import { getArchitectureOverview, getLineage } from '@/features/architecture/api';
import { coverageShare, defaultSource, describeTimeline, isExperimental, shownOverview } from '@/features/architecture/overview';
import ModelView from '@/components/architecture/ModelView';
import type { AiReadingContext } from '@/components/architecture/ModelView';
import { aiReadingModelFor } from '@/features/architecture/ai-reading';
import type { ArchitectureOverview, ViewSource } from '@/features/architecture/overview';
import type { RefineReceipt } from '@/features/architecture/api';
import { EVOLUTION_MARK, evolutionAt, historyOf, lineageNote } from '@/features/architecture/evolution';
import type { Evolution, LineagePayload } from '@/features/architecture/evolution';
import { exportFileBase } from '@/features/architecture/export-file';
import type { ExportMeta } from '@/features/architecture/export-file';
import type { IssueAction } from '@/features/architecture/issues';
import { onlyAlgorithmChanged } from '@/features/architecture/grouping-state';
import { parseHash } from '@/features/architecture/url-state';
import type { ViewerState } from '@/features/architecture/url-state';
import { useFocusMode } from '@/features/architecture/useFocusMode';
import { useHash, useProjectArchitecture } from '@/features/architecture/useProjectArchitecture';
import { getProjects } from '@/features/project-data';
import type { ProjectSummary } from '@/features/project-data';
import { getWorkspace } from '@/features/workspace-summary';
import { ApiError } from '@/api/client';
import { workspaceTab } from '@/features/workspace-start';
import type { WorkspaceAccess } from '@/features/workspace-start';
import { readStartLook, resolveStartLook } from '@/features/start-look';
import { loadMapPilot, START_PILOT_DEFAULT } from '@/hybrid/load';
import StartTab from '@/components/onboarding/StartTab';
import { sourceUrl } from '@/features/architecture/navigation';
import { JourneyRepository } from '@/components/c4/journey-scope';
import { formatDate, formatDateTime } from '@/i18n/format';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  aiRefinement: 'AI refinement', accepted: 'Accepted after {count} attempts', accepted_one: 'Accepted after 1 attempt', namesOnly: ' (names only)', namesOnlyNarrowed: ' (names only: {narrowed})', moved: '; {pct}% of files moved',
  noAnswer: 'No answer passed the checks. What was wrong, per attempt:', lastRun: 'Last AI refinement (not used)', proposalWaits: 'An AI proposal waits for your decision. The map has not changed.', review: 'Review', loadProposalFailed: 'The proposal could not be loaded.', repeated: '(the same answer as before)', stopRefine: 'Stop',
  evolution: 'Changes since the previous snapshot', moreChanges: 'Show {n} more', fewerChanges: 'Show fewer', firstSnapshot: 'The first snapshot with components: nothing earlier to compare with.', oldestInWindow: 'The oldest of the {n} most recent snapshots with components: older ones are not compared here.', since: 'Since {hash}', noChange: ': no component was added, split, merged, renamed or removed.', gone: 'GONE',
  tlTip: 'Branch {branch}', tlTipHelp: 'The newest commit on the first-parent line of {branch}, the default branch. Other snapshots open from the list.',
  tlBehind: '{branch}: {head} not mined', tlBehindHelp: 'The tip {head} of {branch} is not mined yet, so its newest mined commit is shown. Mine new commits to see the tip.',
  tlDate: 'Newest by date', tlDateHelp: 'The default branch has not been read yet, so the newest snapshot by date is shown, whatever its branch. The next scan or mining run reads it.',
  tlUnmined: '{branch}: line not mined', tlUnminedHelp: 'None of the commits on the first-parent line of {branch}, the default branch, is mined yet, so the newest snapshot by date is shown: it may not be on that line, and the evolution of {branch} is not inferred from it. Mine the commits of {branch} to follow it.',
  noLineMapped: 'No snapshot on the first-parent line of {branch}, the default branch, has components yet, so no evolution is followed. Groupings off that line are not chained here: open them from the list or use Compare.',
  offTimeline: 'This commit is not on the first-parent line of {branch}, the default branch. You can still open it and compare it; evolution is followed along that line only.',
  regrouped: 'ArchTime read or grouped this snapshot and the one before it in different ways, so their components cannot be compared. To follow the evolution, mine the project again if needed, then regenerate the components that were made the older way: Compare revisions names them.',
  offTimelineCount: 'Following the first-parent line of {branch}: {n} snapshots with components off that line are not followed here.',
  matchedFiles: 'Matched through the files each component holds. A split or merge needs files added, deleted or moved, as in Compare.',
  workspace: 'Workspace', pageTitle: '{title} · Architecture · ArchTime', sample: 'Sample · {label}',
  refine: 'Refine with AI', group: 'Group with AI', aiChoose: 'The default AI model cannot be used now. Choose another one from the list to go on. The map grouped by dependencies needs no AI.', aiUnavailable: 'AI refinement is not available: no AI model is ready on this server. Ask a system administrator. The map grouped by dependencies needs no AI.', sendsPaths: 'Sends file paths to {host} ({model}); asks first', usesLocal: 'Uses {model} on {host}; nothing leaves your network',
  architecture: 'Architecture', computed: 'Computed, not the canonical map. The canonical map is the component diagram a project manager confirms.',
  howMade: 'How these components were made', madeAi: 'Grouped by dependency clustering, then named and refined by an AI model. The answer passed checks of its structure, not of whether the grouping is right. Every arrow still comes from file dependencies.', madeManual: 'A person set these components.',
  madeCluster: 'Grouped by dependency clustering and named from folder names.', quality: 'Quality', sourceQuality: 'Source and quality', groupedOn: 'Grouped {date}', aboutSample: 'About this sample',
  sampleBody: 'A hand-built example that follows the same rules as real output. Open one of your workspaces to see its own architecture.',
  backLabel: 'Back to the previous page', backTo: 'Back to {label}', back: 'Back', homeLabel: 'ArchTime: dashboard', switchLabel: 'Switch workspace (now {title})', snapshotLabel: 'Code snapshot', latest: 'Latest code snapshot',
  viewModeFailed: 'Could not save how much to show. Try again.',
  readOnlyTip: 'Only project managers of this workspace can collect its repository data or define its architecture with AI.', readOnly: 'Read only', mineTip: "Scan the repository's history and collect its data", mine: 'Collect data',
  regenerateTip: 'Group the files again by their dependencies (no AI)', regenerate: 'Regenerate', manage: 'Manage', manageTip: 'Collect the repository data, group the files again or refine with AI', manageData: 'Repository data', manageGrouping: 'Components', details: 'Workspace details', compare: 'Compare revisions', usage: 'AI usage',
  dashboard: 'Dashboard', workspaces: 'Workspaces', allArch: 'All architectures', more: 'More', snapshots: 'Snapshots', loading: 'Loading architecture…',
  loadFailed: 'Could not load the architecture', retry: 'Retry', noComponents: 'No components for this snapshot yet', groupHint: 'Group its files into components to draw the architecture.',
  notGrouped: 'A project manager of this workspace has not grouped its files yet.', groupFiles: 'Group files into components', unknownSample: 'Unknown sample',
  askAi: 'Ask AI', askAiTip: 'Ask the AI about this workspace or the element you select (Ctrl+J)',
  levels: 'Architecture views', lvStart: 'Start here', lvStartHelp: 'What to read first, the decisions to know and who to ask', lvContainers: 'Containers', lvComponents: 'Components', lvDependencies: 'Dependencies', lvCompare: 'Compare',
  lvScreens: 'Screens', lvScreensHelp: 'Explore UI actions and follow their HTTP calls to the server.',
  lvFlows: 'Feature Flow', lvFlowsHelp: 'What an HTTP endpoint\'s code calls: handler, use cases, services, data and external systems (static analysis).',
  lvContainersHelp: 'C4 level 2: the applications, data stores and external systems of the software system.', lvComponentsHelp: 'C4 level 3: the components inside one container.',
  lvDependenciesHelp: 'The file and component dependency map of the snapshot, with its evolution.', lvCompareHelp: 'Compare two snapshots.', lvDemoOff: 'Not part of the C4 demo.',
  c4Demo: 'ArchTime · C4 demo', c4DemoSwitch: 'Demo · ArchTime C2/C3 (demo data)',
}, {
  aiRefinement: 'Tinh chỉnh bằng AI', accepted: 'Được chấp nhận sau {count} lần thử', namesOnly: ' (chỉ đặt tên)', namesOnlyNarrowed: ' (chỉ đặt tên: {narrowed})', moved: '; {pct}% tệp được chuyển chỗ',
  noAnswer: 'Không có câu trả lời nào qua bước kiểm tra. Lỗi của từng lần thử:', lastRun: 'Lần tinh chỉnh AI gần nhất (không dùng)', proposalWaits: 'Có đề xuất của AI đang chờ bạn quyết định. Sơ đồ chưa thay đổi.', review: 'Xem đề xuất', loadProposalFailed: 'Không tải được đề xuất.', repeated: '(trùng câu trả lời trước)', stopRefine: 'Dừng',
  evolution: 'Thay đổi từ phiên bản trước', moreChanges: 'Xem thêm {n} thay đổi', fewerChanges: 'Thu gọn', firstSnapshot: 'Phiên bản đầu tiên có thành phần: chưa có gì trước đó để so sánh.', oldestInWindow: 'Phiên bản cũ nhất trong {n} phiên bản gần nhất có thành phần: các phiên bản cũ hơn không được so ở đây.', since: 'Từ {hash}', noChange: ': không có thành phần nào được thêm, tách, gộp, đổi tên hay xoá.', gone: 'ĐÃ XOÁ',
  tlTip: 'Nhánh {branch}', tlTipHelp: 'Commit mới nhất trên dòng first-parent của {branch}, nhánh mặc định. Các phiên bản khác mở từ danh sách.',
  tlBehind: '{branch}: {head} chưa mine', tlBehindHelp: 'Commit đầu nhánh {head} của {branch} chưa được mine nên đang hiển thị commit mới nhất đã mine của nhánh này. Mine commit mới để xem commit đầu nhánh.',
  tlDate: 'Mới nhất theo ngày', tlDateHelp: 'Chưa đọc được nhánh mặc định nên đang hiển thị phiên bản mới nhất theo ngày, bất kể nhánh nào. Lần quét hoặc mine tiếp theo sẽ đọc nhánh này.',
  tlUnmined: '{branch}: chưa mine dòng first-parent', tlUnminedHelp: 'Chưa có commit nào trên dòng first-parent của {branch}, nhánh mặc định, được mine nên đang hiển thị phiên bản mới nhất theo ngày: phiên bản này có thể không nằm trên dòng đó và không được dùng để suy ra tiến hóa của {branch}. Mine các commit của {branch} để theo dõi nhánh này.',
  noLineMapped: 'Chưa có phiên bản nào trên dòng first-parent của {branch}, nhánh mặc định, được nhóm thành phần nên chưa theo dõi tiến hóa. Nhóm thành phần ngoài dòng này không được nối vào đây: mở chúng từ danh sách hoặc dùng So sánh.',
  offTimeline: 'Commit này không nằm trên dòng first-parent của nhánh mặc định {branch}. Bạn vẫn có thể mở và so sánh commit này; tiến hóa chỉ được theo dõi dọc dòng đó.',
  regrouped: 'ArchTime đã đọc hoặc nhóm phiên bản này và phiên bản trước theo cách khác nhau nên không so sánh được các thành phần. Để theo dõi tiến hóa, hãy mine lại dự án nếu cần, rồi tạo lại các thành phần được tạo theo cách cũ: trang So sánh phiên bản nêu rõ chúng.',
  offTimelineCount: 'Đang theo dòng first-parent của {branch}: {n} phiên bản có thành phần nằm ngoài dòng này không được theo dõi ở đây.',
  matchedFiles: 'Đối chiếu theo các tệp mỗi thành phần chứa. Tách hay gộp cần có tệp được thêm, xoá hoặc chuyển chỗ, như trong So sánh.',
  workspace: 'Không gian làm việc', pageTitle: '{title} · Kiến trúc · ArchTime', sample: 'Bản mẫu · {label}',
  refine: 'Tinh chỉnh bằng AI', group: 'Nhóm bằng AI', aiChoose: 'Mô hình AI mặc định hiện không dùng được. Hãy chọn mô hình khác trong danh sách để tiếp tục. Bản đồ nhóm theo phụ thuộc không cần AI.', aiUnavailable: 'Chưa dùng được tính năng tinh chỉnh bằng AI: máy chủ chưa có mô hình AI sẵn sàng. Hãy báo quản trị viên hệ thống. Bản đồ nhóm theo phụ thuộc không cần AI.', sendsPaths: 'Gửi đường dẫn tệp tới {host} ({model}); sẽ hỏi trước', usesLocal: 'Dùng {model} trên {host}; không có gì rời khỏi mạng của bạn',
  architecture: 'Kiến trúc', computed: 'Được tính tự động, chưa phải bản đồ chính thức. Bản đồ chính thức là sơ đồ thành phần do quản lý dự án xác nhận.',
  howMade: 'Các thành phần này được tạo thế nào', madeAi: 'Được nhóm bằng phân cụm phụ thuộc, sau đó mô hình AI đặt tên và tinh chỉnh. Câu trả lời đã qua bước kiểm tra cấu trúc, không phải kiểm tra cách nhóm có đúng hay không. Mọi mũi tên vẫn lấy từ phụ thuộc giữa các tệp.', madeManual: 'Một người đã đặt các thành phần này.',
  madeCluster: 'Được nhóm bằng phân cụm phụ thuộc và đặt tên theo tên thư mục.', quality: 'Chất lượng', sourceQuality: 'Nguồn và chất lượng', groupedOn: 'Nhóm lúc {date}', aboutSample: 'Về bản mẫu này',
  sampleBody: 'Một ví dụ dựng tay theo đúng quy tắc của kết quả thật. Hãy mở một không gian làm việc của bạn để xem kiến trúc của nó.',
  backLabel: 'Quay lại trang trước', backTo: 'Quay lại {label}', back: 'Quay lại', homeLabel: 'ArchTime: tổng quan', switchLabel: 'Đổi không gian làm việc (hiện tại: {title})', snapshotLabel: 'Phiên bản mã nguồn', latest: 'Phiên bản mới nhất',
  viewModeFailed: 'Không lưu được mức chi tiết. Hãy thử lại.',
  readOnlyTip: 'Chỉ quản lý dự án mới thu thập dữ liệu hoặc định nghĩa kiến trúc bằng AI được.', readOnly: 'Chỉ xem', mineTip: 'Quét lịch sử repository và thu thập dữ liệu mã nguồn', mine: 'Thu thập dữ liệu',
  regenerateTip: 'Nhóm lại các tệp theo phụ thuộc (không dùng AI)', regenerate: 'Tạo lại', manage: 'Quản lý', manageTip: 'Thu thập dữ liệu, nhóm lại các tệp hoặc tinh chỉnh bằng AI', manageData: 'Dữ liệu repository', manageGrouping: 'Thành phần', details: 'Chi tiết không gian làm việc', compare: 'So sánh phiên bản', usage: 'Mức dùng AI',
  dashboard: 'Tổng quan', workspaces: 'Không gian làm việc', allArch: 'Mọi kiến trúc', more: 'Thêm', snapshots: 'Phiên bản', loading: 'Đang tải kiến trúc…',
  loadFailed: 'Không tải được kiến trúc', retry: 'Thử lại', noComponents: 'Phiên bản này chưa có thành phần nào', groupHint: 'Hãy nhóm các tệp thành thành phần để vẽ kiến trúc.',
  notGrouped: 'Quản lý dự án chưa nhóm các tệp của không gian làm việc này.', groupFiles: 'Nhóm tệp thành các thành phần', unknownSample: 'Không có bản mẫu này',
  askAi: 'Hỏi AI', askAiTip: 'Hỏi AI về không gian làm việc này hoặc phần tử bạn chọn (Ctrl+J)',
  levels: 'Các góc nhìn kiến trúc', lvStart: 'Bắt đầu', lvStartHelp: 'Nên đọc gì trước, các quyết định cần biết và hỏi ai', lvContainers: 'Container', lvComponents: 'Thành phần', lvDependencies: 'Phụ thuộc', lvCompare: 'So sánh',
  lvScreens: 'Màn hình', lvScreensHelp: 'Khám phá từng thao tác và lần theo lời gọi HTTP tới backend.',
  lvFlows: 'Luồng chức năng', lvFlowsHelp: 'Mã của một endpoint HTTP gọi tới đâu: handler, use case, service, dữ liệu và hệ thống ngoài (phân tích tĩnh).',
  lvContainersHelp: 'C4 mức 2: các ứng dụng, kho dữ liệu và hệ thống ngoài của hệ thống phần mềm.', lvComponentsHelp: 'C4 mức 3: các thành phần bên trong một container.',
  lvDependenciesHelp: 'Bản đồ phụ thuộc giữa tệp và thành phần của snapshot, cùng tiến hóa của nó.', lvCompareHelp: 'So sánh hai snapshot.', lvDemoOff: 'Không thuộc bản demo C4.',
  c4Demo: 'ArchTime · Demo C4', c4DemoSwitch: 'Demo · ArchTime C2/C3 (dữ liệu demo)',
});

const SAMPLE_IDS = new Set(FIXTURES.map(f => f.id));
const AccessDenied = lazy(() => import('@/components/AccessDenied'));
const sectionTitle = 'at-label uppercase text-[var(--at-muted)]';

/** A section that starts folded to its title: detail for whoever wants it, out of the way of the issues and the evolution. */
function Folded({ title, children }: { title: string; children: ReactNode }) {
  return <details className="group text-xs">
    <summary className={`flex cursor-pointer select-none list-none items-center gap-1 hover:text-[var(--at-text-strong)] [&::-webkit-details-marker]:hidden ${sectionTitle}`}>
      <ChevronRight size={12} aria-hidden className="transition-transform group-open:rotate-90 motion-reduce:transition-none" />{title}
    </summary>
    <div className="mt-2 space-y-2">{children}</div>
  </details>;
}

function ReceiptSummary({ receipt, title }: { receipt: RefineReceipt; title?: string }) {
  const failed = receipt.attempts.filter(a => !a.ok).length;
  const m = useMessages(MSG);
  return <Folded title={title ?? m('aiRefinement')}>
    <RunUsage key={receipt.runId ?? receipt.model} receipt={receipt} />
    {receipt.accepted
      ? <p className="text-[var(--at-muted)]">{m('accepted', { count: failed + 1 })}{receipt.mode === 'name-only' ? (receipt.narrowed ? m('namesOnlyNarrowed', { narrowed: receipt.narrowed }) : m('namesOnly')) : receipt.movedRatio !== undefined ? m('moved', { pct: Math.round(receipt.movedRatio * 100) }) : ''}.</p>
      // The Issues list explains the fallback; the attempts' verifier codes stay here for whoever digs deeper.
      : <div className="text-[var(--at-muted)]">
        <p>{m('noAnswer')}</p>
        <ol className="mt-1 list-decimal pl-4">{receipt.attempts.map(a => <li key={a.n} className="break-words">{a.issues.slice(0, 3).map(i => `${i.code}: ${i.message}${i.count && i.count > 1 ? ` (×${i.count})` : ''}`).join(' ') || 'ok'}{a.repeated ? ` ${m('repeated')}` : ''}</li>)}</ol>
      </div>}
  </Folded>;
}

/** What changed in the components since the previous snapshot that has them; the names focus the component on the map. */
function EvolutionSummary({ evolution, followed, onFocus }: { evolution: Evolution; followed?: LineagePayload['timeline']; onFocus: (componentId: string) => void }) {
  const { previous, items, window } = evolution;
  const m = useMessages(MSG);
  const [all, setAll] = useState(false);
  const listed = all ? items : items.slice(0, 4);
  return <Folded title={items.length ? `${m('evolution')} · ${items.length}` : m('evolution')}><section className="space-y-2 text-xs" aria-label={m('evolution')}>
    {!previous && <p className="text-[var(--at-muted)]">{window ? m('oldestInWindow', { n: window }) : m('firstSnapshot')}</p>}
    {previous && <p className="text-[var(--at-muted)]">{m.rich('since', { hash: <code key="h">{previous.hash.slice(0, 7)}</code> })}{previous.date ? ` (${formatDate(previous.date)})` : ''}{items.length ? '' : m('noChange')}</p>}
    {items.length > 0 && <ul className="space-y-1">{listed.map((item, i) => {
      const mark = item.kind === 'kept' || item.kind === 'removed' ? null : EVOLUTION_MARK[item.kind];
      return <li key={i} className="flex items-start gap-2">
        <span className="mt-0.5 shrink-0 rounded-full border px-1 font-mono at-caption font-bold" style={mark ? { borderColor: mark.color, color: mark.color } : undefined}>{mark?.label ?? m('gone')}</span>
        {item.componentIds.length
          ? <button type="button" className="text-left text-[var(--at-text)] hover:text-[var(--at-text-strong)] hover:underline" onClick={() => onFocus(item.componentIds[0])}>{item.text}</button>
          : <span className="text-[var(--at-muted)]">{item.text}</span>}
      </li>;
    })}</ul>}
    {items.length > 4 && <button type="button" aria-expanded={all} onClick={() => setAll(v => !v)} className="text-xs font-medium text-[var(--at-link)] hover:text-[var(--at-link-hover)]">
      {all ? m('fewerChanges') : m('moreChanges', { n: items.length - 4 })}</button>}
    {followed?.basis === 'default-branch' && followed.offTimeline > 0 && <p className="text-[var(--at-muted)]">{m('offTimelineCount', { branch: followed.branch ?? '', n: followed.offTimeline })}</p>}
  </section></Folded>;
}

/** The header's word on the snapshot shown by default (decision Q-30): which branch, and whether its tip is mined. */
function TimelineChip({ timeline }: { timeline: ArchitectureOverview['timeline'] }) {
  const m = useMessages(MSG);
  const said = describeTimeline(timeline);
  if (!said) return null;
  const params = { branch: said.branch, head: said.head };
  const [label, help] = said.kind === 'tip' ? [m('tlTip', params), m('tlTipHelp', params)]
    : said.kind === 'behind' ? [m('tlBehind', params), m('tlBehindHelp', params)]
    : said.kind === 'unmined' ? [m('tlUnmined', params), m('tlUnminedHelp', params)]
    : [m('tlDate'), m('tlDateHelp')];
  return <Tooltip title={help}>
    <span className={`hidden shrink-0 rounded border px-1.5 py-0.5 at-caption ${said.kind === 'tip' ? 'xl:inline' : 'md:inline'} ${said.kind === 'tip' ? 'border-[var(--at-line)] text-[var(--at-muted)]' : 'border-[var(--at-warn)]/60 text-[var(--at-warn)]'}`}>{label}</span>
  </Tooltip>;
}

/**
 * A project's architecture as a full-screen workspace, like a design tool's editor: a top bar for the file (project,
 * snapshot, AI), layers on the left, the artboard, and properties on the right. Samples open here too.
 */
export default function ArchitectureWorkspace() {
  const { projectId: routeProject, sampleId } = useParams();
  const navigate = useNavigate();
  const w = useMessages(MSG);
  // Where this workspace was opened from (a learning step, say). Moving between its views adds to the history and drops
  // the location state, so it is kept here for as long as the same workspace is open.
  const arrived = readBack(useLocation().state);
  const [origin, setOrigin] = useState({ projectId: routeProject, back: arrived });
  if (origin.projectId !== routeProject || (arrived && arrived.to !== origin.back?.to)) setOrigin({ projectId: routeProject, back: arrived });
  const [hash, commit] = useHash();
  const parsed = parseHash(hash, { views: SAMPLE_IDS });
  // The C4 demo (ArchTime's own repository, demo data) exists only where it is enabled; elsewhere its id is an unknown sample.
  const c4Demo = sampleId === C4_DEMO_ID && c4DemoEnabled();
  const sample = sampleId && sampleId !== C4_DEMO_ID ? getFixture(sampleId) : undefined;
  const projectId = sample || sampleId ? undefined : routeProject;
  const snapshotParam = parsed.snapshot;
  // While the map replays one snapshot after another, the rest of the page keeps to the one it began with.
  const [held, setHeld] = useState<{ snapshot?: string } | null>(null), latestParam = useRef(snapshotParam);
  useEffect(() => { latestParam.current = snapshotParam; });
  const onHold = useCallback((on: boolean) => setHeld(h => (on ? h ?? { snapshot: latestParam.current } : null)), []);
  const pageSnapshot = held ? held.snapshot : snapshotParam;
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [mining, setMining] = useState(false);
  // Mining, grouping files and the AI are project manager work; the server refuses them to members who only read. Hidden until known.
  const [maintains, setMaintains] = useState<{ projectId: string; yes: boolean; repoUrl: string; role: string; failed?: boolean; /** The server does not show it to this account. */ closed?: boolean } | null>(null);
  const canMaintain = !!projectId && maintains?.projectId === projectId && maintains.yes;
  const arch = useProjectArchitecture(projectId, pageSnapshot, canMaintain);
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    getWorkspace(projectId, controller.signal).then(w => setMaintains({ projectId, yes: w.canMaintain, repoUrl: w.repoUrl, role: w.role }))
      .catch(e => { if (!controller.signal.aborted) setMaintains({ projectId, yes: false, repoUrl: '', role: '', failed: true, closed: e instanceof ApiError && (e.status === 403 || e.status === 404) }); /* stays read-only; the page reports its own load errors */ });
    return () => controller.abort();
  }, [projectId]);
  const known = maintains && maintains.projectId === projectId ? maintains : null;
  const access: WorkspaceAccess = !known ? 'unknown' : known.failed ? 'failed' : known.yes ? 'maintainer' : 'reader';

  useEffect(() => {
    const controller = new AbortController();
    getProjects(controller.signal).then(setProjects).catch(() => { /* the switcher is optional */ });
    return () => controller.abort();
  }, []);

  // The lineage covers every snapshot with components; it changes when a grouping is made or redone.
  const [lineage, setLineage] = useState<{ projectId: string; data: LineagePayload } | null>(null);
  const mappingVersion = arch.payload?.mapping?.createdAt;
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    getLineage(projectId, controller.signal).then(data => setLineage({ projectId, data })).catch(() => { /* the marks are optional; the map stays usable */ });
    return () => controller.abort();
  }, [projectId, mappingVersion]);
  const lineageData = lineage && lineage.projectId === projectId ? lineage.data : null;

  // What architecture this is, and the Folder view (FACT), for the snapshot shown (council feedback CF-02/CF-03).
  const [overviewLoad, setOverviewLoad] = useState<{ key: string; data: ArchitectureOverview | null } | null>(null);
  const overviewKey = projectId ? `${projectId}:${pageSnapshot ?? 'latest'}` : '';
  // The Folder view's depth, chosen for one snapshot; none is Auto, the server's own choice (UX-20261216-02, DENSE-08).
  const [depthChoice, setDepthChoice] = useState<{ key: string; depth: number } | null>(null);
  const folderDepth = depthChoice && depthChoice.key === overviewKey ? depthChoice.depth : undefined;
  // Asked again when the grouping changes and whenever the page reloads its data: after mining, "latest" may be a new
  // snapshot. The one shown stays until the new one arrives, so a refinement does not blank the drawing.
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    const key = `${projectId}:${pageSnapshot ?? 'latest'}`;
    getArchitectureOverview(projectId, pageSnapshot, controller.signal, folderDepth)
      .then(data => setOverviewLoad({ key, data }))
      .catch(() => {
        if (controller.signal.aborted) return;
        // A depth that could not be drawn goes back to Auto, keeping the Folder view shown; otherwise the components view still works without it.
        if (folderDepth !== undefined) setDepthChoice(null); else setOverviewLoad({ key, data: null });
      });
    return () => controller.abort();
  }, [projectId, pageSnapshot, mappingVersion, arch.reloads, folderDepth]);
  const archOverview = shownOverview(overviewLoad, overviewKey, arch.payload?.snapshot?.id);
  const overviewFailed = !!projectId && overviewLoad?.key === overviewKey && overviewLoad.data === null;

  const project = projects.find(p => p.id === projectId);
  const title = c4Demo ? w('c4Demo') : sample ? sample.label.split(':')[0] : project?.name ?? w('workspace');
  const pageTitle = w('pageTitle', { title });
  useEffect(() => { document.title = pageTitle; }, [pageTitle]);

  const payload = arch.payload;
  const hasComponents = payload?.status === 'ready' && !!payload.view;
  // The names the map shows (a numbered cluster gets its central member), for the Start tab's reading order too.
  const shownNames = useMemo(() => payload?.status === 'ready' && payload.view ? displayNames(payload.view) : undefined, [payload]);
  // The Folder view opens first when there are no components or too few dependencies to trust them (design 07 §4).
  const source: ViewSource = defaultSource({
    chosen: parsed.source, hasComponents,
    coverage: archOverview ? coverageShare(archOverview.identification.coverage) : null, threshold: archOverview?.identification.thresholds.weakBelowCoverage ?? 0.4,
    experimental: isExperimental(archOverview?.suitability),
  });
  const showModel = !!projectId && source === 'model' && !!archOverview;
  // The AI reading prefers a model on the server's own network; an external one only gets folder paths and import counts.
  const aiContext: AiReadingContext | undefined = projectId && archOverview ? {
    projectId, snapshotId: archOverview.snapshot.id, canRun: canMaintain,
    model: aiReadingModelFor(arch.models, arch.models?.allowUserModelChoice ? arch.modelChoice : undefined,
      payload?.llm ? { enabled: payload.llm.enabled, external: payload.llm.external, name: payload.llm.displayName ?? payload.llm.model, host: payload.llm.host } : null),
  } : undefined;
  const folderView = archOverview?.folder.view ?? null;
  const showFolder = !!projectId && source === 'folder' && !!folderView;
  const chosenSource = parsed.source;
  const base: ViewerState = useMemo(() => (projectId
    ? { project: projectId, ...(snapshotParam ? { snapshot: snapshotParam } : {}), ...(chosenSource ? { source: chosenSource } : {}) }
    : { view: sample?.id }), [projectId, snapshotParam, chosenSource, sample?.id]);
  const view = sample?.view ?? (showModel ? null : showFolder ? folderView : hasComponents ? payload!.view : null);
  const chooseSource = (next: ViewSource) => { if (projectId) commit({ project: projectId, ...(snapshotParam ? { snapshot: snapshotParam } : {}), source: next }, true); };
  const openSnapshot = (id?: string) => { if (projectId) commit({ project: projectId, ...(id ? { snapshot: id } : {}), ...(chosenSource ? { source: chosenSource } : {}) }, true); };
  const busy = !!arch.refining || arch.generating;
  const viewedSnapshot = snapshotParam ?? payload?.snapshot?.id;
  const evolution = useMemo(() => (payload?.status === 'ready' ? evolutionAt(lineageData, viewedSnapshot) : null), [payload?.status, lineageData, viewedSnapshot]);
  // Full screen hides this header too, so it only counts while there is a drawing to leave it from.
  const fullScreen = useFocusMode();
  const focusMode = fullScreen.focus && !!view;


  // What the Issues list is built from, besides the view itself.
  // The issues are about the suggested components; the Folder view is the repository as it is.
  const run = payload?.refinement ?? null, waiting = canMaintain && run?.status === 'pending';
  // A run that gave nothing to decide on: the map shown is not its work.
  const unused = useMemo(() => (run && (run.status === 'rejected' || run.status === 'failed') ? { accepted: false, fallback: run.fallback, fallbackReason: run.fallbackReason ?? undefined } : null), [run]);
  const issueContext = useMemo(() => (showFolder
    ? { quality: null, stale: false, receipt: null, canEdit: canMaintain }
    : { quality: payload?.quality ?? null, stale: payload?.mapping?.stale ?? false, staleReasons: payload?.mapping?.staleReasons, receipt: unused ?? payload?.mapping?.receipt ?? null, kept: !!unused, canEdit: canMaintain, inferred: true }), [showFolder, payload, canMaintain, unused]);
  const openReference = useRef<(() => void) | null>(null);
  const onIssueAction = (action: IssueAction) => {
    if (action === 'regenerate') { if (!busy) arch.generate(); } else openReference.current?.();
  };
  // Exports are named after the workspace and snapshot, not after the view's title (which is the commit title).
  const snapshot = payload?.snapshot;
  // Files link to the Git host at the shown commit (design 07 §3), for GitHub, GitLab and Bitbucket repositories.
  const repoUrl = maintains && maintains.projectId === projectId ? maintains.repoUrl : '';
  const shownHash = snapshot?.hash ?? '';
  const sourceLink = useCallback((path: string, line?: number) => (repoUrl && shownHash ? sourceUrl(repoUrl, shownHash, path, line) : null), [repoUrl, shownHash]);
  const exportInfo = useMemo<ExportMeta>(() => (sample ? { workspace: title, sample: true } : { workspace: title, hash: snapshot?.hash, date: snapshot?.date, commitTitle: snapshot?.title }), [sample, title, snapshot]);

  // Back to where the person came from; a link opened directly goes to the workspace's details (or all architectures).
  const { user, updateUser } = useAuth();
  const { message } = App.useApp();
  const home = user ? roleHome[user.role] : '/dashboard';
  // Simple or expert pages: the account's choice, else by the role here (features/view-mode.ts).
  // The choice made on this page holds here at once: a session check that answers while the save is still on its way
  // (AuthProvider re-reads /auth/me on focus) would otherwise put the old mode back.
  const [chosenMode, setChosenMode] = useState<ViewMode | null>(null);
  const viewMode = chosenMode ?? resolveViewMode(user?.viewMode, access);
  const simple = viewMode === 'simple';
  const chooseViewMode = (mode: ViewMode) => {
    setChosenMode(mode);
    saveViewMode(mode).then(() => updateUser({ viewMode: mode }), () => { setChosenMode(null); message.error(w('viewModeFailed')); });
  };
  const goBack = () => {
    if (origin.back) navigate(origin.back.to);
    else if (((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0) navigate(-1);
    else navigate(projectId ? projectHref(projectId) : '/architecture');
  };

  // The C4 views (C2 containers, C3 components, a component's files) are chosen in the address (?c4=...), so a view can be
  // linked and Back returns to the previous one. Real workspaces open on Dependencies; the C4 demo has only C4 views.
  const [search] = useSearchParams();
  const levelParam = search.get('c4');
  const c4Level: C4Level | null = levelParam === 'containers' || levelParam === 'components' || levelParam === 'files' || (levelParam === 'flows' && !c4Demo) ? levelParam : c4Demo ? 'containers' : null;
  const c4Place: C4Place | null = c4Level && (c4Demo || projectId) ? {
    mode: c4Level === 'flows' && search.get('mode') === 'screens' ? 'screens' : undefined,
    screen: search.get('screen') ?? undefined, action: search.get('action') ?? undefined,
    level: c4Level, container: search.get('container') ?? undefined, component: search.get('component') ?? undefined, focus: search.get('focus') ?? undefined,
    path: search.get('path') ?? undefined, entry: search.get('entry') ?? undefined, journey: search.get('journey') ?? undefined,
    challenge: c4Level === 'components' && search.get('challenge') === '1' ? true : undefined,
  } : null;
  // "Start here" or the map (design: docs newcomer review N1/N4): everyone opens on "Start here"; a link that
  // names a view opens it. Leaving a C4 view for Dependencies says so in the address, so nobody is sent back to "Start here".
  const tab = workspaceTab({ c4: !!c4Place, tab: search.get('tab'), linked: !!(parsed.focus || parsed.snapshot || parsed.source || parsed.route || parsed.detail), sample: !projectId });
  const setC4Place = useCallback((next: C4Place | null) => {
    const params = new URLSearchParams();
    if (!next && projectId) params.set('tab', 'map');
    if (next) {
      params.set('c4', next.level);
      if (next.mode) params.set('mode', next.mode);
      if (next.screen) params.set('screen', next.screen);
      if (next.action) params.set('action', next.action);
      if (next.container) params.set('container', next.container);
      if (next.component) params.set('component', next.component);
      // Empty means all groups. An absent filter opens the default overview.
      if (next.focus !== undefined) params.set('focus', next.focus);
      if (next.path) params.set('path', next.path);
      if (next.entry) params.set('entry', next.entry);
      if (next.journey) params.set('journey', next.journey);
      if (next.challenge && next.level === 'components') params.set('challenge', '1');
    }
    // Snapshot selection lives in the fragment, independently of the C4 filters.
    navigate({ search: params.toString(), hash });
  }, [navigate, hash, projectId]);
  const openStart = () => navigate({ search: 'tab=start', hash });
  const openMap = () => navigate({ search: 'tab=map', hash });
  // A component named on "Start here" opens focused on the map. The fragment is written first (the viewer reads it from
  // there, and the router does not report fragment changes), then the address moves to the map in the same history entry.
  const openComponent = (id: string) => {
    commit({ ...base, focus: id }, true);
    navigate({ search: 'tab=map', hash: window.location.hash }, { replace: true });
  };
  const [c4Source, setC4Source] = useState<{ key: string; source: ArchitectureC4DataSource } | null>(null);
  // Presentation mode of the C4 views: the page header and the tabs step aside for the drawing.
  const [c4PresentState, setC4Present] = useState(false);
  const c4Present = c4PresentState && !!c4Place;
  const c4Key = c4Place ? (c4Demo ? `demo:${C4_DEMO_ID}` : `api:${projectId}`) : null;
  useEffect(() => {
    if (!c4Key) return;
    let live = true;
    void c4SourceFor({ sampleId: c4Demo ? C4_DEMO_ID : undefined }).then(source => { if (live) setC4Source({ key: c4Key, source }); });
    return () => { live = false; };
  }, [c4Key, c4Demo]);
  const levelTab = tab === 'start' ? 'start' : c4Place?.mode === 'screens' && !c4Place.journey ? (simple && resolveStartLook({ built: !!loadMapPilot, byDefault: START_PILOT_DEFAULT, saved: readStartLook() }) === 'new' ? 'flows' : 'screens') : c4Place ? (c4Place.level === 'files' ? 'components' : c4Place.level) : 'dependencies';
  const levelTabs = (c4Demo || projectId) ? <nav aria-label={w('levels')} className="flex h-9 shrink-0 items-end gap-1 overflow-x-auto overflow-y-hidden whitespace-nowrap border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-3 [scrollbar-width:none]">
    {([
      ...(projectId ? [['start', w('lvStart'), '', w('lvStartHelp'), openStart]] as const : []),
      ['containers', w('lvContainers'), 'C2', w('lvContainersHelp'), () => setC4Place({ level: 'containers' })],
      ['components', w('lvComponents'), 'C3', w('lvComponentsHelp'), () => setC4Place({ level: 'components', container: c4Place?.container })],
      // Feature Flow reads the code on the server: real workspaces only (the demo has no code to trace).
      ...(simple ? [] : [['screens', w('lvScreens'), '', w('lvScreensHelp'), c4Demo ? null : () => setC4Place({ level: 'flows', mode: 'screens' })]] as const),
      ['flows', w('lvFlows'), '', w('lvFlowsHelp'), c4Demo ? null : () => setC4Place({ level: 'flows', container: c4Place?.mode ? undefined : c4Place?.container })],
      // The import graph is for whoever reads code by its files: Expert, or Simple while it is open (from Start here).
      ...(simple && levelTab !== 'dependencies' ? [] : [['dependencies', w('lvDependencies'), '', w('lvDependenciesHelp'), c4Demo ? null : c4Place ? () => setC4Place(null) : openMap]] as const),
    ] as const).map(([key, label, level, help, go]) => {
      const on = levelTab === key;
      return <Tooltip key={key} title={go ? help : w('lvDemoOff')} placement="bottom" styles={{ root: { pointerEvents: 'none' } }}>
        <button type="button" aria-current={on ? 'page' : undefined} disabled={!go} onClick={go ?? undefined}
          className={`-mb-px flex h-8 shrink-0 items-center gap-1.5 border-b-2 px-2.5 text-sm ${on ? 'border-[var(--at-accent)] font-semibold text-[var(--at-text-strong)]' : 'border-transparent text-[var(--at-muted)] hover:text-[var(--at-text)]'} disabled:cursor-not-allowed disabled:opacity-50`}>
          {label}{level && <span className="rounded bg-[var(--at-panel-2)] px-1 font-mono at-caption text-[var(--at-muted)]">{level}</span>}
        </button>
      </Tooltip>;
    })}
    {/* In the new look the timeline is on the map itself, and Compare opens the same page: one way there, not two. */}
    {projectId && c4Place && !simple && resolveStartLook({ built: !!loadMapPilot, byDefault: START_PILOT_DEFAULT, saved: readStartLook() }) === 'old' && <Link className="-mb-px flex h-8 items-center whitespace-nowrap px-2 text-sm text-[var(--at-link)]"
      to={projectHref(projectId, '/compare', new URLSearchParams({ view: 'timeline', target: viewedSnapshot ?? '', container: c4Place.level === 'containers' ? '' : c4Place.container ?? '' }))}>
      {w.language === 'vi' ? 'Tiến hóa C4' : 'C4 Timeline'}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></Link>}
    {/* Simple: Compare waits in the ⋯ menu of the header. */}
    {!simple && <Tooltip title={projectId ? w('lvCompareHelp') : w('lvDemoOff')} placement="bottom">
      {projectId ? <Link to={projectHref(projectId, '/compare', new URLSearchParams(c4Place ? { view: 'c4', target: viewedSnapshot ?? '', container: c4Place.level === 'containers' ? '' : c4Place.container ?? '' } : {}))} className="-mb-px flex h-8 items-center border-b-2 border-transparent px-2.5 text-sm text-[var(--at-muted)] hover:text-[var(--at-text)]">{w('lvCompare')}<ArrowUpRight size={11} aria-hidden="true" className="ml-0.5 inline align-[-1px]" /></Link>
        : <span aria-disabled="true" className="-mb-px flex h-8 cursor-not-allowed items-center border-b-2 border-transparent px-2.5 text-sm text-[var(--at-muted)] opacity-50">{w('lvCompare')}</span>}
    </Tooltip>}
  </nav> : null;

  const switcher = {
    items: [
      ...projects.map(p => ({ key: `p:${p.id}`, label: p.name })),
      ...(projects.length ? [{ type: 'divider' as const }] : []),
      ...FIXTURES.map(f => ({ key: `s:${f.id}`, label: <span className="text-[var(--at-muted)]">{w('sample', { label: f.label })}</span> })),
      ...(c4DemoEnabled() ? [{ key: `s:${C4_DEMO_ID}`, label: <span className="text-[var(--at-muted)]">{w('c4DemoSwitch')}</span> }] : []),
    ],
    onClick: ({ key }: { key: string }) => navigate(key.startsWith('p:') ? `/workspace/${key.slice(2)}` : `/workspace/sample/${key.slice(2)}`),
  };

  /** `inMenu`: inside the Manage menu, where there is room for the model and the label at every width. */
  const aiControls = (inMenu = false) => {
    const { ready, mustChoose } = arch.access;
    const button = <Button size="small" type="primary" icon={<Combine size={13} />} aria-label={payload?.status === 'ready' ? w('refine') : w('group')} disabled={!ready || busy || arch.outlook.blocked} loading={!!arch.refining} onClick={arch.refine}>
      <span className={inMenu ? '' : 'hidden xl:inline'}>{payload?.status === 'ready' ? w('refine') : w('group')}</span>
    </Button>;
    if (!ready && !mustChoose) return <Tooltip title={w('aiUnavailable')}><span>{button}</span></Tooltip>;
    const t = arch.target();
    return <>
      <span className={inMenu ? 'inline-flex max-w-full' : PICKER_IN_HEADER}><ModelPicker models={arch.models} value={arch.modelChoice} onChange={arch.setModelChoice} disabled={busy} mustChoose={mustChoose} /></span>
      <Tooltip title={mustChoose ? w('aiChoose') : arch.outlook.blocked ? <RefineOutlook outlook={arch.outlook} /> : [t.external ? w('sendsPaths', { host: t.host ?? '', model: t.model ?? '' }) : w('usesLocal', { host: t.host ?? '', model: t.model ?? '' }), outlookText(arch.outlook)].filter(Boolean).join(' ')}><span>{button}</span></Tooltip>
    </>;
  };

  /** The project manager's tools for a drawing that is ready: mining, then the grouping (AI refinement or a plain regroup). */
  const manageMenu = () => <div className="w-72 space-y-3 text-xs">
    <section className="space-y-1.5">
      <h3 className={sectionTitle}>{w('manageData')}</h3>
      <Button size="small" block icon={<Pickaxe size={13} />} onClick={() => setMining(true)}>{w('mine')}</Button>
      <p className="text-[var(--at-muted)]">{w('mineTip')}</p>
    </section>
    <section className="space-y-1.5">
      <h3 className={sectionTitle}>{w('manageGrouping')}</h3>
      <div className="flex flex-wrap items-center gap-2">{aiControls(true)}</div>
      {arch.access.ready && (() => { const t = arch.target(); return <p className="text-[var(--at-muted)]">{t.external ? w('sendsPaths', { host: t.host ?? '', model: t.model ?? '' }) : w('usesLocal', { host: t.host ?? '', model: t.model ?? '' })}</p>; })()}
      {arch.access.mustChoose ? <p role="status" className="text-[var(--at-text)]">{w('aiChoose')}</p> : arch.access.ready && <RefineOutlook outlook={arch.outlook} />}
      <Button size="small" block icon={<RefreshCw size={13} />} loading={arch.generating} disabled={busy} onClick={() => arch.generate()}>{w('regenerate')}</Button>
      <p className="text-[var(--at-muted)]">{w('regenerateTip')}</p>
    </section>
  </div>;

  // The long explanations sit in collapsed disclosures; an out-of-date snapshot is an issue card (with its Regenerate button), not a box here.
  const mapKind = computedMapKind(payload?.mapping?.generator);
  // What changed since the previous snapshot comes right after the issues; the provenance and the folded detail follow.
  const note = lineageNote(lineageData, payload?.snapshot, !!evolution);
  const lead = !showFolder && payload?.status === 'ready' && payload.view && projectId && (evolution || note)
    ? evolution
      ? <EvolutionSummary evolution={evolution} followed={lineageData?.timeline} onFocus={id => commit({ ...base, focus: id })} />
      : <Folded title={w('evolution')}><p className="text-xs text-[var(--at-muted)]">{w(note === 'no-line' ? 'noLineMapped' : note === 'regrouped' ? 'regrouped' : 'offTimeline', { branch: lineageData?.timeline?.branch ?? '' })}</p></Folded>
    : null;
  // One folded section: the snapshot itself is named in the strip above the map, so it is not repeated here (UX-08).
  const overview = !showFolder && payload?.status === 'ready' && payload.view && projectId ? <Folded title={w('sourceQuality')}>
    <section className="space-y-1.5 text-xs" aria-label={w('architecture')}>
      {mapKind && <p><Tooltip title={MAP_KIND[mapKind].description}><Tag color={MAP_KIND[mapKind].color}>{MAP_KIND[mapKind].label}</Tag></Tooltip>
        <span className="text-[var(--at-muted)]">{w('computed')}</span></p>}
      {payload.mapping && <p className="text-[var(--at-muted)]">{w('groupedOn', { date: formatDateTime(payload.mapping.createdAt) })}</p>}
      <details className="text-[var(--at-muted)]">
        <summary className="cursor-pointer select-none text-[var(--at-muted)] hover:text-[var(--at-text-strong)]">{w('howMade')}</summary>
        <p className="mt-1.5 leading-relaxed">{payload.mapping?.generator === 'cluster+llm'
          ? w('madeAi')
          : w(payload.mapping?.generator === 'manual' ? 'madeManual' : 'madeCluster')}</p>
      </details>
    </section>
    {payload.quality && <Folded title={w('quality')}>
      <QualityPanel projectId={projectId} quality={payload.quality} view={payload.view} onSaved={arch.reload} canEdit={canMaintain} openEditorRef={openReference} /></Folded>}
    {payload.mapping?.receipt && <ReceiptSummary receipt={payload.mapping.receipt} />}
    {unused && arch.refinement?.receipt && <ReceiptSummary receipt={arch.refinement.receipt} title={w('lastRun')} />}
  </Folded> : sample ? <details className="text-xs text-[var(--at-muted)]">
    <summary className="cursor-pointer select-none at-label uppercase text-[var(--at-muted)] hover:text-[var(--at-text-strong)]">{w('aboutSample')}</summary>
    <p className="mt-1.5 leading-relaxed">{w('sampleBody')}</p></details> : null;

  // Nothing here can be read: said once, for the whole page, instead of each part saying it found nothing in the code.
  useMentorPage({ projectId, name:title, view:levelTab, snapshotId:viewedSnapshot, snapshotLabel:payload?.snapshot?.id === viewedSnapshot ? payload?.snapshot?.hash?.slice(0,8) : undefined });
  if (known?.closed) return <main className="min-h-dvh bg-[var(--at-page)] p-8"><Suspense fallback={null}><AccessDenied workspace home="/projects" /></Suspense></main>;

  return (
    <ViewModeContext.Provider value={viewMode}>
    <ViewModeChooseContext.Provider value={chooseViewMode}>
    <>
    {/* The repository this workspace reads: Feature Journey's checked notes hold only for it. */}
    <JourneyRepository value={repoUrl || undefined}>
    <div className="flex h-dvh flex-col overflow-clip bg-[var(--at-page)] text-[var(--at-text)]">
      {!focusMode && !c4Present && <header className="flex min-h-12 shrink-0 items-center gap-2 max-md:flex-wrap max-md:py-1.5 md:h-12 border-b border-[var(--at-line)] bg-[var(--at-chrome)] px-3">
        <button type="button" onClick={goBack} aria-label={origin.back ? w('backTo', { label: origin.back.label }) : w('backLabel')} title={origin.back ? w('backTo', { label: origin.back.label }) : w('back')}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[var(--at-line)] px-2.5 text-sm text-[var(--at-text)] hover:bg-[var(--at-hover)]">
          <ArrowLeft size={15} aria-hidden="true" /><span className="hidden max-w-48 truncate lg:inline">{origin.back?.label ?? w('back')}</span>
        </button>
        <Link to={home} className="ml-1 shrink-0 font-bold tracking-tight text-[var(--at-link)] hover:text-[var(--at-text-strong)]" aria-label={w('homeLabel')}>Arch<span className="text-[var(--at-text-strong)]">Time</span></Link>
        <span className="text-[var(--at-muted)]" aria-hidden="true">/</span>
        <Dropdown trigger={['click']} menu={switcher}>
          <button type="button" className="flex min-w-24 max-w-56 items-center gap-1 whitespace-nowrap rounded px-1.5 py-1 text-sm font-medium hover:bg-[var(--at-hover)]" aria-label={w('switchLabel', { title })}>
            <span className="truncate">{title}</span> <ChevronDown size={14} className="shrink-0 text-[var(--at-muted)]" />
          </button>
        </Dropdown>
        {projectId && <Select size="small" variant="borderless" aria-label={w('snapshotLabel')} className="w-28 shrink-0 xl:w-44" placeholder={w('latest')} allowClear value={snapshotParam}
          options={arch.snapshots.map(s => ({ value: s.id, label: `${s.hash} · ${s.title.split('\n')[0].slice(0, 40)}` }))}
          onChange={(id?: string) => openSnapshot(id)} />}
        {projectId && !snapshotParam && <TimelineChip timeline={archOverview?.timeline} />}

        {/* The "Consistent with the import graph: N components, M dependencies" check lives in the Issues chip and the overview, not here. */}
        {arch.refining && <div className="mx-auto hidden min-w-0 items-center gap-3 whitespace-nowrap text-xs text-[var(--at-muted)] xl:flex" role="status">
          <span className="flex items-center gap-2"><Combine size={13} className="text-[var(--at-link)]" /> {arch.refining.stage}<Progress percent={arch.refining.progress} size="small" showInfo={false} className="!m-0 w-24" status="active" /></span>
          {canMaintain && arch.refining.jobId && <Button size="small" onClick={() => void arch.stopRefine()}>{w('stopRefine')}</Button>}
        </div>}

        <div className={`ml-auto flex shrink-0 items-center gap-2 ${arch.refining ? 'xl:ml-0' : ''}`}>
          <ViewModeSwitch value={viewMode} onChange={chooseViewMode} />
          {projectId && !canMaintain && maintains?.projectId === projectId && <Tooltip title={w('readOnlyTip')}><span className="rounded border border-[var(--at-line)] px-2 py-0.5 text-xs text-[var(--at-muted)] max-md:hidden">{w('readOnly')}</span></Tooltip>}
          {/* With a drawing ready, the project manager's tools wait in one menu so reading comes first (UX-05, Q-22); while
              there is nothing to read yet, or the grouping is out of date, the step to take stays in the bar. */}
          {canMaintain && payload?.status === 'ready' && <Popover trigger="click" placement="bottomRight" content={manageMenu()}>
            <Button size="small" icon={<Settings2 size={13} />} loading={busy} aria-label={w('manage')} title={w('manageTip')}><span className="hidden sm:inline">{w('manage')}</span> <ChevronDown size={12} aria-hidden /></Button>
          </Popover>}
          {canMaintain && payload?.status === 'ready' && payload.mapping?.stale && !onlyAlgorithmChanged(payload.mapping) && <Tooltip title={w('regenerateTip')}><Button size="small" icon={<RefreshCw size={13} />} loading={arch.generating} disabled={busy} onClick={() => arch.generate()}>{w('regenerate')}</Button></Tooltip>}
          {canMaintain && payload?.status !== 'ready' && <Tooltip title={w('mineTip')}><Button size="small" icon={<Pickaxe size={13} />} aria-label={w('mine')} onClick={() => setMining(true)}><span className="hidden lg:inline">{w('mine')}</span></Button></Tooltip>}
          {canMaintain && payload && payload.status !== 'ready' && aiControls()}
          <Dropdown trigger={['click']} menu={{ items: [
            ...(projectId ? [
              { key: 'detail', label: <Link to={projectHref(projectId)}>{w('details')}</Link> },
              { key: 'compare', label: <Link to={projectHref(projectId, '/compare')}>{w('compare')}</Link> },
              { key: 'usage', label: <Link to="/ai-usage">{w('usage')}</Link> },
              { type: 'divider' as const },
            ] : []),
            { key: 'dashboard', label: <Link to={home}>{w('dashboard')}</Link> },
            { key: 'workspaces', label: <Link to="/projects">{w('workspaces')}</Link> },
            { key: 'maps', label: <Link to="/architecture">{w('allArch')}</Link> },
          ] }}><Button size="small" aria-label={w('more')}>⋯</Button></Dropdown>
          <div className="flex h-8 w-8 items-center justify-center"><div className="scale-[0.8]"><AccountMenu onNavigate={() => {}} /></div></div>
        </div>
      </header>}

      {!focusMode && !c4Present && canMaintain && payload && payload.status !== 'ready' && (arch.access.ready || arch.access.mustChoose) &&
        <ModelBar models={arch.models} value={arch.modelChoice} onChange={arch.setModelChoice} disabled={busy} mustChoose={arch.access.mustChoose} hint={w('aiChoose')} />}

      {!focusMode && !c4Present && levelTabs}

      {/* What is drawn stays named in full screen too, on one line (design 07 §2, UX-03). */}
      {tab === 'map' && <h1 className="sr-only">{w('lvDependencies')}</h1>}
      {tab === 'map' && projectId && archOverview && <ArchitectureSummary overview={archOverview} source={showModel ? 'model' : showFolder ? 'folder' : 'components'} onSource={chooseSource} hasComponents={hasComponents} minimal={focusMode}
        onGroup={canMaintain && payload?.status === 'missing' ? { run: () => arch.generate(), busy: arch.generating || busy } : undefined} />}
      {tab === 'map' && overviewFailed && view && <SummaryUnavailable source={showFolder ? 'folder' : 'components'} />}

      {waiting && !focusMode && !c4Present && <div role="status" className="flex flex-wrap items-center gap-3 border-b border-[var(--at-line)] bg-[var(--at-panel-2)] px-3 py-2 text-sm">
        <span className="min-w-0">{w('proposalWaits')} {arch.refinementFailed && w('loadProposalFailed')}</span>
        {arch.refinementFailed ? <Button size="small" onClick={arch.reload}>{w('retry')}</Button> : <Button size="small" type="primary" loading={!arch.refinement} onClick={() => arch.setReviewing(true)}>{w('review')}</Button>}
      </div>}

      <div className="flex min-h-0 flex-1">
      <main className="relative min-h-0 min-w-0 flex-1">
        {c4Place && <MapView source={c4Source && c4Source.key === c4Key ? c4Source.source : null} projectId={projectId ?? C4_DEMO_ID} projectName={title}
          place={c4Place} onPlace={setC4Place} onDependencies={projectId ? () => setC4Place(null) : undefined} exportBase={exportFileBase(exportInfo)}
          presenting={c4Present} onPresent={setC4Present} snapshotId={projectId ? snapshotParam : undefined} onHold={onHold} canAnalyze={canMaintain}
          readOnly={!!projectId && maintains?.projectId === projectId && !maintains.yes} />}
        {tab === 'start' && projectId && <StartTab projectId={projectId} snapshotId={viewedSnapshot} hash={hash} projectName={title} role={known && !known.failed ? known.role : null}
          mined={arch.mined} onMine={canMaintain ? () => setMining(true) : undefined} names={shownNames}
          overview={archOverview} evolution={evolution} onContainers={() => setC4Place({ level: 'containers' })} onMap={openMap} onComponent={openComponent}
          onChallenge={() => setC4Place({ level: 'components', challenge: true })}
          onFlow={link => setC4Place({ level: 'flows', ...link })} />}
        {tab === 'map' && <>
        {showModel && archOverview && <ModelView overview={archOverview} ai={aiContext} onOpenFolders={folderView ? () => chooseSource('folder') : undefined} />}
        {view && <ArchitectureViewer key={showFolder ? 'folder' : 'components'} view={view} base={base} hash={hash} commit={commit} overview={overview} lead={lead}
          focusMode={focusMode} onFocusMode={fullScreen.set} issueContext={issueContext} onIssueAction={onIssueAction} exportInfo={exportInfo}
          projectId={showFolder ? undefined : projectId} mappingVersion={payload?.mapping?.createdAt} sourceLink={sample ? undefined : sourceLink}
          folderDepth={showFolder && archOverview ? { depth: archOverview.folder.depth, auto: folderDepth === undefined, loading: folderDepth !== undefined && archOverview.folder.depth !== folderDepth,
            onChange: depth => setDepthChoice(depth === undefined ? null : { key: overviewKey, depth }) } : undefined}
          marks={showFolder ? undefined : evolution?.marks} historyFor={id => (showFolder ? [] : historyOf(lineageData, viewedSnapshot, id))}
          {...(projectId ? { snapshotId: snapshotParam ?? payload?.snapshot?.id, onSnapshot: (id: string) => openSnapshot(id) } : {})} />}

        {/* No drawing for this snapshot (yet): keep the snapshot list, like a design file's pages, so another can be opened. */}
        {projectId && !view && !showModel && arch.snapshots.length > 0 && <aside aria-label={w('snapshots')} className="absolute inset-y-0 left-0 z-10 hidden w-72 border-r border-[var(--at-line)] bg-[var(--at-chrome)] lg:block">
          <SnapshotList snapshots={arch.snapshots} snapshotId={snapshotParam ?? payload?.snapshot?.id} onSnapshot={id => openSnapshot(id)} />
        </aside>}
        {projectId && !view && !showModel && arch.current?.status === 'loading' && <div role="status" className="flex h-full flex-col items-center justify-center gap-3"><Spin /><p className="text-sm text-[var(--at-muted)]">{w('loading')}</p></div>}
        {projectId && !view && !showModel && arch.current?.status === 'error' && <div className="mx-auto max-w-xl p-10">
          <Alert type="error" showIcon title={w('loadFailed')} description={arch.current.message}
            action={<div className="flex gap-2"><Button onClick={arch.reload}>{w('retry')}</Button>{canMaintain && <Button onClick={() => setMining(true)}>{w('mine')}</Button>}</div>} />
        </div>}
        {/* Centred in the space left of the snapshot list, which sits over the left of the canvas on wide screens. */}
        {projectId && payload?.status === 'missing' && !view && !showModel && <div className={`flex h-full items-center justify-center p-6 ${arch.snapshots.length ? 'lg:pl-72' : ''}`}>
          <section aria-labelledby="no-components-title" className="w-full max-w-md rounded-2xl border border-[var(--at-line)] bg-[var(--at-solid)] p-8 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--at-panel-2)] text-[var(--at-link)]"><Workflow size={22} aria-hidden="true" /></span>
            <h2 id="no-components-title" className="mt-4 text-lg font-semibold text-[var(--at-text)]">{w('noComponents')}</h2>
            {payload.snapshot && <p className="mt-2 truncate text-sm text-[var(--at-muted)]" title={payload.snapshot.title}>
              <code className="text-[var(--at-link)]">{payload.snapshot.hash}</code> · {payload.snapshot.title.split('\n')[0]}
            </p>}
            <p className="mt-3 text-sm text-[var(--at-muted)]">{canMaintain ? w('groupHint') : w('notGrouped')}</p>
            {canMaintain && <Button type="primary" className="mt-6" loading={arch.generating} disabled={busy} onClick={() => arch.generate()}>{w('groupFiles')}</Button>}
            {canMaintain && (arch.access.ready || arch.access.mustChoose) && <div className="mt-4 text-xs">{arch.access.mustChoose ? <p role="status" className="max-xl:hidden">{w('aiChoose')}</p> : <RefineOutlook outlook={arch.outlook} />}</div>}
          </section>
        </div>}
        </>}
        {sampleId && !sample && !c4Demo && <div className="p-10"><Alert type="error" showIcon title={w('unknownSample')} action={<Link to="/architecture"><Button>{w('allArch')}</Button></Link>} /></div>}
      </main>
      </div>

      {waiting && arch.refinement?.status === 'pending' && <ProposalReview key={`${arch.refinement.id}:${arch.refinement.requires.join()}`} detail={arch.refinement}
        current={(payload?.view?.components ?? []).map(c => ({ name: c.name, files: c.memberIds.length }))} open={arch.reviewing} busy={arch.deciding}
        onApply={agreed => void arch.decide(true, agreed)} onDiscard={() => void arch.decide(false)} onClose={() => arch.setReviewing(false)} />}
      {mining && canMaintain && projectId && <MiningPanel project={{ id: projectId, name: title }} open onClose={() => setMining(false)} onChanged={arch.reload} />}
    </div>
    </JourneyRepository>
    </>
    </ViewModeChooseContext.Provider>
    </ViewModeContext.Provider>
  );
}
