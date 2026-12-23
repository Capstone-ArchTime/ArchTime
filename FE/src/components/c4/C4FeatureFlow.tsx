import { fromScreen, initialFolds, type ScreenView } from '@/features/c4/screens';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Alert, Button, Empty, Input, Select, Spin, Switch, Tag, Tooltip } from 'antd';
import { Boxes, ChevronLeft, ChevronRight, ChevronsDownUp, CornerUpLeft, ChevronsUpDown, Crosshair, ExternalLink, Footprints, Search, TriangleAlert, Workflow, X, Zap } from 'lucide-react';
import C4Canvas from './C4Canvas';
import type { C4Selection, EdgeMeta, NodeMeta } from './C4Canvas';
import type { SourceLink } from './C4Inspector';
import type { DiagramTheme } from '@/features/architecture/theme';
import type { ArchitectureC4DataSource } from '@/features/c4/source';
import type { C4Element, C4Result } from '@/features/c4/types';
import { layoutSteps, type StepItem } from '@/features/c4/layout';
import {
  flowNoteText, foldable, isAsyncBoundary, limitationParts, resolveEntry, searchEntries, visibleFlow,
  type FeatureFlow, type FlowBasis, type FlowEdge, type FlowEntries, type FlowNode,
} from '@/features/c4/flow';
import { journeyKey, journeyLit, journeyPaths, journeySteps, journeyTargets, journeyView, resolveJourney, TO_DATA } from '@/features/c4/journey';
import { useSimple } from '@/features/view-mode';
import { featureCatalog, resourceOf, verbOf, type Feature } from '@/features/c4/story';
import { backWalk, branchWalk, keptWalk, startWalk, stepWalk, type Walk } from '@/features/c4/journey-walk';
import type { StageScreen } from './JourneyStage';
import JourneyView from './JourneyView';
import { journeyWaiting } from './journey-waiting';
import JourneyPicker from './JourneyPicker';
import { PickView, screensDrawn, ScreensView } from './ScreensView';
import { useFeatureCatalog } from './useFeatureCatalog';
import { featureLink, featureTitle, QUESTION_MSG, titleSuffixes } from './journey-words';
import { useJourneyNotes } from './journey-scope';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  title: 'Feature Flow', entries: 'Endpoints ({n})', search: 'Method, URL, handler or component', container: 'Container',
  noEntries: 'This container declares no HTTP endpoint the analysis read.', noMatch: 'No endpoint matches.',
  pick: 'Choose an endpoint to see what its code calls.', pickHelp: 'The flow is read from the code at the snapshot\'s commit: the handler, the functions it calls, and the data and systems they reach. It is what the code can do, not a trace of a request in production.',
  loading: 'Tracing the endpoint\'s code…', loadingHelp: 'The first flow of a snapshot reads its code into memory (a few seconds); the next ones are quicker.',
  failed: 'The flow could not be loaded', retry: 'Retry', unavailable: 'No flow for this endpoint',
  'reason_entry-point-not-found': 'This endpoint is not in the snapshot\'s analysis.',
  'reason_flow-language-not-read': 'The code behind this endpoint is not JavaScript, TypeScript, Java or Kotlin. Its route is listed, but the flow inside it cannot be read yet.',
  'reason_source-not-available': 'The repository\'s clone is not on the server. Run a scan or mining, then open the flow again.',
  'reason_commit-not-in-clone': 'The snapshot\'s commit is not in the server\'s clone of the repository.',
  'reason_too-many-files': 'This container has too many code files to read in memory for a flow.',
  'reason_too-much-code': 'This container has too much code to read in memory for a flow.',
  'reason_feature-flow-not-available': 'Feature Flow is not available on this server.',
  'reason_container-not-found': 'This container is not in the snapshot.',
  reason_other: 'No flow ({reason}).',
  middleware: 'Middleware', middlewareHelp: 'Show the middleware named on the route (run before the handler; not followed inside)',
  helpers: 'Helpers', helpersHelp: 'Show small helper functions that call nothing further (formatters, parsers, response helpers)',
  focus: 'Only this path', focusHelp: 'Keep only what leads from the endpoint to the selected box and what it reaches', clearFocus: 'Show the whole flow',
  fold: 'Fold', unfold: 'Unfold', foldHelp: 'Hide what is reached only through the selected box (double-click a box to fold or unfold it)',
  hidden: '{n} hidden by the filters', folded: '+{n} folded',
  asyncNote: 'Runs apart from the request (not awaited, later, a queue or an event)',
  // Kinds of boxes and lines
  k_screen: 'Screen', k_action: 'UI action', e_UI_EVENT: 'offers', e_HTTP_MATCH: 'HTTP match',
  k_endpoint: 'Endpoint', k_middleware: 'Middleware', k_handler: 'Handler', k_function: 'Function', k_method: 'Method', k_model: 'Model', k_datastore: 'Data store',
  k_external: 'External system', k_boundary: 'Async boundary', k_unresolved: 'Not resolved', k_ambiguous: 'Ambiguous',
  e_ROUTE_HANDLER: 'handles', e_MIDDLEWARE: 'middleware', e_FUNCTION_CALL: 'calls', e_METHOD_CALL: 'calls', e_DATABASE_READ: 'reads', e_DATABASE_WRITE: 'writes',
  e_DATABASE_ACCESS: 'stored in', e_EXTERNAL_API: 'calls', e_QUEUE_PUBLISH: 'publishes', e_EVENT_EMIT: 'emits', e_EVENT_HANDLER: 'listener', e_UNKNOWN: 'calls (not resolved)',
  t_sync: 'called and used at once', t_await: 'awaited', 't_fire-and-forget': 'started, not awaited', t_deferred: 'run later (timer or event loop)', t_callback: 'inside a callback: when, or whether, it runs is up to the call it is handed to',
  l_await: 'await', 'l_fire-and-forget': 'not awaited', l_deferred: 'later', l_callback: 'callback',
  r_controller: 'Controller', r_service: 'Service', r_repository: 'Repository', r_entity: 'Entity', r_gateway: 'Gateway', r_config: 'Config', r_util: 'Utility', r_external: 'External', r_other: 'Other', 'r_use-case': 'Use case',
  // Inspector
  details: 'Details', summary: 'This flow', reached: 'What it reaches', c_handler: 'Handler', c_useCase: 'Use case', c_service: 'Service', c_dataAccess: 'Data access', c_external: 'External system',
  d_reached: 'Database operation found', 'd_none-found': 'No database operation found: within the supported handler analysis (middleware excluded)', 'd_not-determined': 'Database access not determined: the flow is not complete',
  openTitle: 'Not complete because', 'o_route-not-found': 'the route\'s registration was not found', 'o_handler-not-resolved': 'the handler was not resolved', 'o_handler-ambiguous': 'several registrations match the route',
  'o_handler-in-package': 'the handler is a package\'s code', o_ambiguous: 'some calls have several candidates', o_unresolved: 'some calls were not resolved', o_truncated: 'the trace was cut',
  mappingSaved: 'Components from the saved grouping', mappingProposed: 'Components from the proposed grouping (not saved)', mappingStale: 'out of date', mappingConfirmed: 'confirmed',
  'lim_callbacks-not-called': 'Stored or registered callbacks excluded ({detail}).', 'lim_route-registered-again': 'Repeated registration ({detail}).',
  'lim_route-registration-ambiguous': 'Several registrations on the route\'s line match it; none was chosen.',
  counts: '{nodes} boxes · {edges} lines', ambiguousN: '{n} ambiguous', unresolvedN: '{n} not resolved', truncatedNote: 'The trace was cut: some calls were not followed.',
  stats: 'Traced in {ms} ms', statsCached: 'Served from memory', statsProgram: 'reading {files} files took {ms} ms',
  versions: 'Analysis {analysis} · flow {flow} · commit {hash}', staticNote: 'Static analysis of the code at this commit: what the code can call, not a request observed in production. Environment files and secrets are never read; code lines that look like secrets are hidden.',
  limitations: 'Limitations', sourceLimits: 'Source and limitations',
  'lim_static-analysis': 'Read from the code at the snapshot\'s commit; never a run observed in production.',
  'lim_router-middleware-not-shown': 'Middleware mounted with use() on a router or the app runs too; only the middleware named on the route is listed.',
  'lim_handler-not-resolved': 'The handler the route names could not be resolved to a function.',
  'lim_handler-in-package': 'The handler comes from a package ({detail}); its code is not followed.',
  'lim_route-registration-not-found': 'No route call or decorated method was found on the route\'s line.',
  'lim_route-file-not-in-program': 'The file declaring the route was not among the files read.',
  'lim_server-filters-not-shown': 'Filters, interceptors and security rules set up for the whole application run too; only the guards written on the handler or its class are listed.',
  'lim_java-types-as-written': 'Java and Kotlin are read from the source text: a receiver has the type written in the code. Overriding in a subclass, proxies and reflection are not followed.',
  'lim_constructors-not-followed': 'Code run inside constructors is not followed ({detail}).',
  lim_truncated: 'The trace was cut ({detail}).',
  basis: 'Basis', basisFACT: 'Resolved from the code: by the TypeScript compiler, or by the types written in Java or Kotlin code.', basisINFERENCE: 'Concluded by a rule (one implementation of an interface, a binding in the composition root, a model\'s method); it can be wrong.',
  basisAMBIGUOUS: 'Several candidates fit; none is chosen.', basisUNKNOWN: 'Not resolved from the code.',
  kind: 'Kind', role: 'Role in the flow (inferred)', component: 'Component', openComponent: 'Open its component (C3)', declared: 'Declared in',
  candidates: 'Candidates, none chosen ({n})', note: 'Note', cut: 'Its calls were not followed (a limit was reached).',
  callsIn: 'Called from ({n})', callsOut: 'Calls ({n})', step: 'Step', from: 'From', to: 'To', how: 'How it runs', condition: 'Only when', via: 'Reached through', callSites: '{n} call sites',
  at: 'Where (first call site)', viewSource: 'View source', noAt: 'No call site (a link between a model and its store).',
  ariaFlow: 'Feature Flow of {name}', countsFlow: '{nodes} boxes · {edges} calls',
  close: 'Close',
  // Journey
  toData: 'Walk to the data', toDataHelp: 'A journey from this screen to the nearest place where data is read or written',
  journeyPick: 'Walk the way to…', journeyPickHelp: 'Choose a box: the journey goes there from the start, one call at a time',
  journeyHere: 'Walk here', journeyHereHelp: 'Go from the start to the selected box, one call at a time',
  g_data: 'Data', g_external: 'Other systems', g_code: 'Code',
  jTitle: 'Journey to {name}', jStep: 'Step {i} of {n}', jBack: 'Back', jNext: 'Next',
  jExit: 'Exit', jExitHelp: 'Leave the journey and see the whole flow', jStory: 'Back to the story', jPrevWay: 'Back to the branch point',
  jNotFound: 'The journey named in the link is not in this flow.',
}, {
  title: 'Luồng chức năng', entries: 'Endpoint ({n})', search: 'Method, URL, handler hoặc thành phần', container: 'Container',
  noEntries: 'Container này không khai báo endpoint HTTP nào mà phân tích đọc được.', noMatch: 'Không có endpoint nào khớp.',
  pick: 'Chọn một endpoint để xem mã của nó gọi tới đâu.', pickHelp: 'Luồng được đọc từ mã nguồn tại commit của snapshot: handler, các hàm nó gọi, và dữ liệu, hệ thống mà chúng chạm tới. Đây là những gì mã có thể làm, không phải vết của một request trên production.',
  loading: 'Đang lần theo mã của endpoint…', loadingHelp: 'Luồng đầu tiên của một snapshot cần đọc toàn bộ mã vào bộ nhớ (vài giây); các luồng sau nhanh hơn.',
  failed: 'Không tải được luồng', retry: 'Thử lại', unavailable: 'Chưa có luồng cho endpoint này',
  'reason_entry-point-not-found': 'Endpoint này không có trong kết quả phân tích của snapshot.',
  'reason_flow-language-not-read': 'Mã của endpoint này không phải JavaScript, TypeScript, Java hay Kotlin. Route vẫn được liệt kê, nhưng chưa đọc được luồng xử lý bên trong.',
  'reason_source-not-available': 'Bản clone của repository không có trên server. Hãy chạy quét hoặc mine rồi mở lại luồng.',
  'reason_commit-not-in-clone': 'Commit của snapshot không có trong bản clone trên server.',
  'reason_too-many-files': 'Container này có quá nhiều tệp mã để đọc trong bộ nhớ.',
  'reason_too-much-code': 'Container này có quá nhiều mã để đọc trong bộ nhớ.',
  'reason_feature-flow-not-available': 'Server này chưa bật Luồng chức năng.',
  'reason_container-not-found': 'Container này không có trong snapshot.',
  reason_other: 'Chưa có luồng ({reason}).',
  middleware: 'Middleware', middlewareHelp: 'Hiện middleware khai báo trên route (chạy trước handler; không đi vào bên trong)',
  helpers: 'Hàm phụ', helpersHelp: 'Hiện các hàm phụ nhỏ không gọi gì thêm (định dạng, phân tích dữ liệu, trả response)',
  focus: 'Chỉ đường này', focusHelp: 'Chỉ giữ những gì dẫn từ endpoint tới ô đang chọn và những gì ô đó gọi tới', clearFocus: 'Hiện toàn bộ luồng',
  fold: 'Thu gọn', unfold: 'Mở rộng', foldHelp: 'Ẩn những gì chỉ đi qua ô đang chọn (nhấp đúp vào ô để thu gọn hoặc mở rộng)',
  hidden: 'Bộ lọc đang ẩn {n} ô', folded: '+{n} đã thu gọn',
  asyncNote: 'Chạy tách khỏi request (không await, chạy sau, hàng đợi hoặc sự kiện)',
  k_screen: 'Màn hình', k_action: 'Thao tác', e_UI_EVENT: 'có thao tác', e_HTTP_MATCH: 'Khớp HTTP',
  k_endpoint: 'Endpoint', k_middleware: 'Middleware', k_handler: 'Handler', k_function: 'Hàm', k_method: 'Phương thức', k_model: 'Model', k_datastore: 'Kho dữ liệu',
  k_external: 'Hệ thống ngoài', k_boundary: 'Ranh giới bất đồng bộ', k_unresolved: 'Chưa xác định', k_ambiguous: 'Mơ hồ',
  e_ROUTE_HANDLER: 'xử lý', e_MIDDLEWARE: 'middleware', e_FUNCTION_CALL: 'gọi', e_METHOD_CALL: 'gọi', e_DATABASE_READ: 'đọc', e_DATABASE_WRITE: 'ghi',
  e_DATABASE_ACCESS: 'lưu ở', e_EXTERNAL_API: 'gọi', e_QUEUE_PUBLISH: 'gửi vào hàng đợi', e_EVENT_EMIT: 'phát sự kiện', e_EVENT_HANDLER: 'bên nghe', e_UNKNOWN: 'gọi (chưa xác định)',
  t_sync: 'gọi và dùng kết quả ngay', t_await: 'có await', 't_fire-and-forget': 'khởi chạy, không await', t_deferred: 'chạy sau (hẹn giờ hoặc vòng lặp sự kiện)', t_callback: 'nằm trong callback: chạy khi nào, hay có chạy không, do lời gọi nhận callback quyết định',
  l_await: 'await', 'l_fire-and-forget': 'không await', l_deferred: 'chạy sau', l_callback: 'callback',
  r_controller: 'Controller', r_service: 'Service', r_repository: 'Repository', r_entity: 'Entity', r_gateway: 'Gateway', r_config: 'Cấu hình', r_util: 'Tiện ích', r_external: 'Bên ngoài', r_other: 'Khác', 'r_use-case': 'Use case',
  details: 'Chi tiết', summary: 'Luồng này', reached: 'Những gì luồng chạm tới', c_handler: 'Handler', c_useCase: 'Use case', c_service: 'Service', c_dataAccess: 'Truy cập dữ liệu', c_external: 'Hệ thống ngoài',
  d_reached: 'Có thao tác cơ sở dữ liệu', 'd_none-found': 'Không thấy thao tác cơ sở dữ liệu: trong phạm vi phân tích handler được hỗ trợ (chưa xét middleware)', 'd_not-determined': 'Chưa xác định truy cập cơ sở dữ liệu: luồng chưa đầy đủ',
  openTitle: 'Chưa đầy đủ vì', 'o_route-not-found': 'không tìm thấy chỗ đăng ký route', 'o_handler-not-resolved': 'không xác định được handler', 'o_handler-ambiguous': 'nhiều lời gọi đăng ký khớp route',
  'o_handler-in-package': 'handler là mã của một gói', o_ambiguous: 'có lời gọi nhiều ứng viên', o_unresolved: 'có lời gọi chưa xác định', o_truncated: 'việc lần theo bị cắt',
  mappingSaved: 'Thành phần theo cách nhóm đã lưu', mappingProposed: 'Thành phần theo cách nhóm đề xuất (chưa lưu)', mappingStale: 'đã cũ', mappingConfirmed: 'đã xác nhận',
  'lim_callbacks-not-called': 'Đã loại callback chỉ lưu hoặc đăng ký ({detail}).', 'lim_route-registered-again': 'Đăng ký route nhiều lần ({detail}).',
  'lim_route-registration-ambiguous': 'Nhiều lời gọi đăng ký trên dòng của route khớp với nó; không chọn lời gọi nào.',
  counts: '{nodes} ô · {edges} đường', ambiguousN: '{n} mơ hồ', unresolvedN: '{n} chưa xác định', truncatedNote: 'Việc lần theo đã bị cắt: một số lời gọi chưa được đi tiếp.',
  stats: 'Lần theo trong {ms} ms', statsCached: 'Lấy từ bộ nhớ', statsProgram: 'đọc {files} tệp mất {ms} ms',
  versions: 'Phân tích {analysis} · luồng {flow} · commit {hash}', staticNote: 'Phân tích tĩnh mã nguồn tại commit này: những gì mã có thể gọi, không phải request quan sát được trên production. Không đọc tệp môi trường hay bí mật; dòng mã trông giống bí mật được che đi.',
  limitations: 'Giới hạn', sourceLimits: 'Nguồn gốc và giới hạn',
  'lim_static-analysis': 'Đọc từ mã nguồn tại commit của snapshot; không phải một lần chạy quan sát trên production.',
  'lim_router-middleware-not-shown': 'Middleware gắn bằng use() trên router hoặc app cũng chạy; chỉ liệt kê middleware khai báo trên route.',
  'lim_handler-not-resolved': 'Không xác định được hàm handler mà route trỏ tới.',
  'lim_handler-in-package': 'Handler nằm trong một gói ({detail}); mã của nó không được lần theo.',
  'lim_route-registration-not-found': 'Không tìm thấy lời gọi đăng ký route hay phương thức có decorator ở dòng của route.',
  'lim_route-file-not-in-program': 'Tệp khai báo route không nằm trong các tệp đã đọc.',
  'lim_server-filters-not-shown': 'Filter, interceptor và luật bảo mật đặt cho cả ứng dụng cũng chạy; chỉ liệt kê guard ghi trên handler hoặc lớp của nó.',
  'lim_java-types-as-written': 'Java và Kotlin được đọc từ mã nguồn dạng văn bản: đối tượng nhận lời gọi có kiểu đúng như viết trong mã. Không lần theo phương thức bị lớp con ghi đè, proxy và reflection.',
  'lim_constructors-not-followed': 'Không lần theo mã chạy trong constructor ({detail}).',
  lim_truncated: 'Việc lần theo bị cắt ({detail}).',
  basis: 'Căn cứ', basisFACT: 'Xác định được từ mã nguồn: bằng trình biên dịch TypeScript, hoặc theo kiểu viết trong mã Java, Kotlin.', basisINFERENCE: 'Kết luận theo một quy tắc (cài đặt duy nhất của interface, phép gán ở composition root, phương thức của model); có thể sai.',
  basisAMBIGUOUS: 'Có nhiều ứng viên phù hợp; không chọn ứng viên nào.', basisUNKNOWN: 'Không xác định được từ mã nguồn.',
  kind: 'Loại', role: 'Vai trò trong luồng (suy luận)', component: 'Thành phần', openComponent: 'Mở thành phần chứa nó (C3)', declared: 'Khai báo ở',
  candidates: 'Các ứng viên, chưa chọn ({n})', note: 'Ghi chú', cut: 'Các lời gọi bên trong chưa được đi tiếp (đã chạm giới hạn).',
  callsIn: 'Được gọi từ ({n})', callsOut: 'Gọi tới ({n})', step: 'Bước', from: 'Từ', to: 'Tới', how: 'Cách chạy', condition: 'Chỉ khi', via: 'Đi qua', callSites: '{n} vị trí gọi',
  at: 'Vị trí (lời gọi đầu tiên)', viewSource: 'Xem mã nguồn', noAt: 'Không có vị trí gọi (liên kết giữa model và kho dữ liệu của nó).',
  ariaFlow: 'Luồng chức năng của {name}', countsFlow: '{nodes} ô · {edges} lời gọi',
  close: 'Đóng',
  toData: 'Đi tới dữ liệu', toDataHelp: 'Hành trình từ màn hình này tới nơi gần nhất đọc hoặc ghi dữ liệu',
  journeyPick: 'Đi theo đường tới…', journeyPickHelp: 'Chọn một ô: hành trình đi từ điểm bắt đầu tới đó, từng lời gọi một',
  journeyHere: 'Đi tới đây', journeyHereHelp: 'Đi từ điểm bắt đầu tới ô đang chọn, từng lời gọi một',
  g_data: 'Dữ liệu', g_external: 'Hệ thống khác', g_code: 'Mã',
  jTitle: 'Hành trình tới {name}', jStep: 'Bước {i}/{n}', jBack: 'Lùi', jNext: 'Tiếp',
  jExit: 'Thoát', jExitHelp: 'Rời hành trình và xem toàn bộ luồng', jStory: 'Quay lại câu chuyện', jPrevWay: 'Về điểm rẽ',
  jNotFound: 'Hành trình trong đường dẫn không có trong luồng này.',
});
type M = ReturnType<typeof useMessages<typeof MSG.en>>;

const BASIS_TONE: Record<FlowBasis, string> = { FACT: 'success', INFERENCE: 'processing', AMBIGUOUS: 'warning', UNKNOWN: 'default' };
const heading = 'mb-1.5 at-label uppercase text-[var(--at-muted)]';
const ENTRY_ID = /^[a-z]{3,7}-[0-9a-f]{16}$/;

type Loaded<T> = C4Result<T> | { status: 'loading' };
const ready = <T,>(r: Loaded<T> | undefined): r is { status: 'ready' | 'demo' | 'degraded'; data: T } => !!r && (r.status === 'ready' || r.status === 'degraded' || r.status === 'demo');

/** Loads `run` again whenever `key` changes; a newer request aborts the older one. */
function useResult<T>(key: string | null, run: (signal: AbortSignal) => Promise<C4Result<T>>, reloads: number): Loaded<T> | undefined {
  const [state, setState] = useState<{ key: string; value: Loaded<T> } | null>(null);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setState({ key, value: { status: 'loading' } });
    run(controller.signal)
      .then(value => { if (!controller.signal.aborted) setState({ key, value }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({ key, value: { status: 'error', message: error instanceof Error ? error.message : String(error) } }); });
    return () => controller.abort();
    // `key` says when the request changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloads]);
  return key && state?.key === key ? state.value : key ? { status: 'loading' } : undefined;
}

export interface FlowPlace { mode?: 'screens'; screen?: string; action?: string; container?: string; entry?: string; journey?: string }

const LIMITS = ['callbacks-not-called', 'route-registered-again', 'static-analysis', 'router-middleware-not-shown', 'handler-not-resolved', 'handler-in-package', 'route-registration-not-found', 'route-registration-ambiguous', 'route-file-not-in-program', 'server-filters-not-shown', 'java-types-as-written', 'constructors-not-followed', 'truncated'] as const;
/** A flow's limitations, in the reader's language (one the page does not know is shown as written). */
const limitationTexts = (flow: FeatureFlow, m: M) => flow.limitations.map(l => {
  const { code, detail } = limitationParts(l);
  return (LIMITS as readonly string[]).includes(code) ? m(`lim_${code as typeof LIMITS[number]}`, { detail: detail ?? '' }) : l;
});

interface Props {
  source: ArchitectureC4DataSource;
  projectId: string;
  projectName: string;
  /** The snapshot the container view was read at (every request names it). */
  snapshotId?: string;
  snapshotHash?: string;
  /** The application containers of the snapshot (C2), to choose from. */
  containers: C4Element[];
  place: FlowPlace;
  onPlace: (next: FlowPlace) => void;
  /** Opens a component in the C3 view (back from the flow). */
  onComponent: (containerId: string, componentId: string) => void;
  theme: DiagramTheme;
  lightTheme: DiagramTheme;
  dark: boolean;
  onDark: (dark: boolean) => void;
  presenting: boolean;
  onPresent: (on: boolean) => void;
  /** A journey in the new look names itself: the page's trail of links steps aside while it is shown. */
  onBare?: (on: boolean) => void;
  inspector: boolean;
  exportBase: string;
  sourceLink?: SourceLink;
  badge?: ReactNode;
}

/** The C4 kind a step is drawn as: the endpoint as an application, code as a component, data as a store. */
const drawnKind = (n: FlowNode): StepItem['kind'] => n.kind === 'screen' ? 'web-app' : n.kind === 'endpoint' ? 'api'
  : n.kind === 'model' || n.kind === 'datastore' ? 'datastore'
    : n.kind === 'external' || n.kind === 'boundary' || n.kind === 'unresolved' ? 'external' : 'component';
const where = (n: Pick<FlowNode, 'file' | 'startLine'>) => n.file ? `${n.file.split('/').slice(-2).join('/')}${n.startLine ? `:${n.startLine}` : ''}` : '';

export default function C4FeatureFlow(props: Props) {
  const { source, projectId, projectName, snapshotId, snapshotHash, containers, place, onPlace, onComponent, theme, lightTheme, dark, onDark, presenting, onPresent, onBare, inspector, exportBase, sourceLink, badge } = props;
  const m = useMessages(MSG);
  const { state: entered } = useLocation();
  const [reloads, setReloads] = useState(0);
  const apps = containers.filter(c => place.mode === 'screens' ? c.kind === 'web-app' : c.kind === 'api' || c.kind === 'worker');
  const containerId = place.container && apps.some(c => c.id === place.container) ? place.container : (apps.find(c => c.kind === 'api') ?? apps[0])?.id;
  const containerName = apps.find(c => c.id === containerId)?.name ?? containerId ?? '';

  const vi = m.language === 'vi';
  const web = place.mode === 'screens' && !!source.getScreens;
  const [httpOnly, setHttpOnly] = useState(false);
  const browser = useResult<ScreenView>(web && containerId ? [projectId,snapshotId,containerId,'screens'].join(':') : null,
    s => source.getScreens!(projectId, containerId!, snapshotId, s), reloads);
  const screen = ready(browser) ? browser.data.screens.find(s => s.id === place.screen) : undefined;
  const action = screen?.actions.find(a => a.id === place.action);
  const [callId, choice] = (place.entry ?? '').split('~');
  const call = action?.calls.find(c => c.id === callId);
  const chosen = call?.choices?.find(c => c.container + ':' + c.entry === choice);
  const target = call?.target ?? chosen;
  const backend = web ? target?.container : containerId;
  const entriesKey = !web && containerId && source.getEntrypoints ? `${projectId}:${snapshotId ?? 'default'}:${containerId}:entries` : null;
  const entries = useResult<FlowEntries>(entriesKey, s => source.getEntrypoints!(projectId, containerId!, snapshotId, s), reloads);
  const entry = ready(entries) ? resolveEntry(entries.data.entries, place.entry) : undefined;
  // A route opened from the C3 Interface (its locator) becomes its id in the address once the endpoints are known.
  useEffect(() => {
    if (entry && place.entry && !ENTRY_ID.test(place.entry)) onPlace({ container: containerId, entry: entry.id });
  }, [entry, place.entry, containerId, onPlace]);

  // The endpoint shown is in view in the list (opened from a link, or after a search).
  useEffect(() => { if (entry) document.getElementById(`flow-entry-${entry.id}`)?.scrollIntoView({ block: 'nearest' }); }, [entry?.id, entry]);

  const endpointId = web ? target?.entry : entry?.id;
  const flowKey = endpointId && backend && source.getFlow ? [projectId,snapshotId,backend,endpointId,call?.id].join(':') : null;
  const flow = useResult<FeatureFlow>(flowKey, s => source.getFlow!(projectId, backend!, endpointId!, snapshotId, s), reloads);

  const [query, setQuery] = useState('');
  useEffect(() => { setQuery(''); setHttpOnly(false); }, [place.mode, containerId]);
  const [middleware, setMiddleware] = useState(true);
  const [helpers, setHelpers] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [focus, setFocus] = useState<string | undefined>();
  const [selected, setSelected] = useState<C4Selection>(null);
  // A journey: the place shown (way, step, review of a function's calls, its list), the places left for another call to
  // come back to, and whether the whole flow is drawn around it (see journey-walk).
  const [walk, setWalk] = useState<Walk>();
  // After going back: the control to give the focus to (the call that had been chosen there).
  const [refocus, setRefocus] = useState<{ id: string; way?: string; n: number }>();
  const [lostJourney, setLostJourney] = useState(false);
  // A journey is told as a story (JourneyStage) until the reader asks for the whole flow on the diagram.
  const [story, setStory] = useState(true);
  // The list of endpoints, asked for from the feature picker ("browse all"). "Explore another feature" turns it off, so
  // the way back is to the picker and not to the list it was left for.
  const [browsing, setBrowsing] = useState(false);
  // A new flow (another endpoint, screen, container or snapshot) starts unfolded, unfocused, nothing selected, no journey.
  useEffect(() => { setCollapsed(new Set()); setFocus(undefined); setSelected(null); setWalk(undefined); setLostJourney(false); setStory(true); }, [flowKey]);
  // Nothing chosen on the flows page: the question "what would you like to understand?" (JourneyPicker), full width.
  const asking = !web && !place.entry && !browsing;
  const catalog = useFeatureCatalog(projectId, { source, snapshotId, containers, enabled: asking });
  // Where the features cannot be read (a sample, an older server), the list of endpoints stays the way in.
  const landing = asking && catalog.status !== 'unavailable';
  const w = useMessages(QUESTION_MSG);
  // The feature chosen here, for its question while its journey is being read.
  const [picked, setPicked] = useState<{ feature: Feature; hash?: string }>();
  const pick = (f: Feature) => { setPicked({ feature: f, hash: catalog.status === 'ready' ? catalog.hash : undefined }); setStory(true); onPlace(featureLink(f)); };

  const listed = ready(entries) ? searchEntries(entries.data.entries, query) : [];
  const matches = (text: string) => text.toLowerCase().includes(query.toLowerCase().trim());
  const filtered = ready(browser) ? browser.data.screens.filter(s => matches(s.path + ' ' + s.name + ' ' + s.actions.map(a=>a.name+' '+a.calls.map(c=>c.endpoint).join(' ')).join(' '))) : [];
  const actions = (screen?.actions ?? []).filter(a=>(!httpOnly || a.calls.length) && (matches(screen!.path+' '+screen!.name) || matches(a.name+' '+a.event+' '+a.calls.map(c=>c.endpoint).join(' '))))
    .sort((a,b)=> Number(b.kind==='action'&&b.calls.length>0)-Number(a.kind==='action'&&a.calls.length>0));
  const data = useMemo(() => {
    if (!ready(flow)) return;
    if (!web) return flow.data;
    if (ready(browser) && screen && action && call) return fromScreen(flow.data,browser.data,screen,action,call,!!chosen);
  },[flow,web,browser,screen,action,call,chosen]);
  useEffect(() => { if (data) setCollapsed(initialFolds(data)); }, [data]);
  // The checked notes that hold for this workspace's repository at the flow's own commit (none elsewhere).
  const journeyNotes = useJourneyNotes(data?.fullHash);

  // ---- the journey ----
  const journey = useMemo(() => {
    if (!walk || !data) return undefined;
    const byId = new Map(data.edges.map(e => [e.id, e]));
    const path = walk.path.map(id => byId.get(id));
    if (path.some(e => !e)) return undefined;
    const steps = journeySteps(data, path as FlowEdge[]);
    return steps.length ? { target: steps[steps.length - 1].node.id, steps } : undefined;
  }, [walk, data]);
  // The way the reader started on, before any other call was chosen: its lanes stay on the stage.
  const baseSteps = useMemo(() => {
    const first = walk?.back?.[0]?.path;
    if (!first || !data) return undefined;
    const byId = new Map(data.edges.map(e => [e.id, e]));
    const path = first.map(id => byId.get(id));
    return path.some(e => !e) ? undefined : journeySteps(data, path as FlowEdge[]);
  }, [walk?.back, data]);
  const targets = useMemo(() => data ? journeyTargets(data) : [], [data]);
  const at = journey && walk ? Math.min(walk.at, journey.steps.length - 1) : 0;
  const jView = useMemo(() => journey && data ? journeyView(data, journey, collapsed) : undefined, [journey, data, collapsed]);
  const walkTo = useCallback((target: string) => {
    const way = data ? journeyPaths(data, target)[0] : undefined;
    if (!way || !data) return false;
    setWalk(startWalk(way.map(e => e.id)));
    setSelected({ type: 'node', id: journeySteps(data, way)[0].node.id });
    setStory(true);
    return true;
  }, [data]);
  const go = (step: number, view?: { outline?: boolean; list?: boolean }) => {
    if (!journey || !walk) return;
    const next = Math.max(0, Math.min(step, journey.steps.length - 1));
    setWalk(stepWalk(walk, next, view));
    setSelected({ type: 'node', id: journey.steps[next].node.id });
  };
  const goBack = () => {
    if (!walk?.back.length) return;
    const { walk: prev, focus, way } = backWalk(walk);
    setWalk(prev);
    setRefocus(focus ? { id: focus, way, n: (refocus?.n ?? 0) + 1 } : undefined);
  };
  const exitJourney = () => {
    // Leaving keeps what the journey unfolded and shows the whole flow.
    if (jView) setCollapsed(jView.collapsed);
    setFocus(undefined);
    setWalk(undefined);
    // Left on purpose: the page shows the flow, not the journey being opened again.
    setStory(false);
    if (place.journey) onPlace({ ...place, journey: undefined });
  };
  // The address names the journey's box: a journey named there starts once the flow is drawn, and a journey started or
  // turned here writes its box there, so a reload or a shared link opens the same one. `asked` is the last box the address
  // and the page agreed on (with the flow), so writing it does not start the journey again from its first step.
  const asked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!place.journey) {
      // Back past the journey's start (the address no longer names one) ends it.
      if (asked.current) { asked.current = undefined; setWalk(undefined); }
      return;
    }
    if (!data || asked.current === `${flowKey}:${place.journey}`) return;
    asked.current = `${flowKey}:${place.journey}`;
    const id = resolveJourney(data, place.journey), left = id ? keptWalk(entered, data) : undefined;
    // Back from another page: the place left, not the first step.
    if (left) { setLostJourney(false); setStory(true); setWalk(left); setRefocus(r => ({ id: '@map', way: '@map', n: (r?.n ?? 0) + 1 })); return; }
    setLostJourney(!id || !walkTo(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what the entry kept is read once, when its journey opens
  }, [data, place.journey, flowKey, walkTo]);
  const journeyTarget = journey?.target;
  useEffect(() => {
    if (!journeyTarget || !data) return;
    const key = journeyKey(data, journeyTarget);
    if (!key || (place.journey && resolveJourney(data, place.journey) === journeyTarget)) return;
    asked.current = `${flowKey}:${key}`;
    onPlace({ ...place, journey: key });
    // Written when the journey's box changes, not on every change of the address.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [journeyTarget, data]);
  const tourFocus = useMemo((): C4Selection | undefined => {
    if (!journey) return undefined;
    const step = journey.steps[at];
    return step.via ? { type: 'edge', id: step.via.id } : { type: 'node', id: step.node.id };
  }, [journey, at]);
  const lit = useMemo(() => journey ? journeyLit(journey, at) : undefined, [journey, at]);

  const shown = useMemo(() => !data ? undefined : journey && jView && walk
    ? visibleFlow(data, { middleware: middleware || jView.middleware, helpers: helpers || jView.helpers, collapsed: jView.collapsed, focus: walk.whole ? undefined : journey.target })
    : visibleFlow(data, { middleware, helpers, collapsed, focus }), [data, middleware, helpers, collapsed, focus, journey, jView, walk]);
  const toggleFold = useCallback((id: string) => {
    if (!data || !foldable(data, id) || data.nodes.find(n => n.id === id)?.kind === 'endpoint') return;
    setCollapsed(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }, [data]);

  const kindWord = (n: FlowNode) => n.basis === 'AMBIGUOUS' ? m('k_ambiguous') : m(`k_${n.kind}`);
  const edgeText = (e: FlowEdge) => {
    if (e.kind === 'HTTP_MATCH' && e.basis === 'AMBIGUOUS') return vi ? 'HTTP · Giả thuyết' : 'HTTP · Candidate';
    const parts = [e.kind === 'MIDDLEWARE' ? '' : m(`e_${e.kind}`)];
    if (e.timing !== 'sync' && (e.kind === 'FUNCTION_CALL' || e.kind === 'METHOD_CALL' || e.kind === 'EXTERNAL_API' || e.kind.startsWith('DATABASE_'))) parts.push(m(`l_${e.timing}`));
    if (e.count > 1) parts.push(`×${e.count}`);
    return `${e.condition ? '? ' : ''}${parts.filter(Boolean).join(' · ')}`;
  };
  const drawn = useMemo(() => {
    if (!shown || !data) return null;
    const items: StepItem[] = shown.nodes.map(n => {
      const fold = shown.folded.get(n.id);
      const meta = [kindWord(n), n.componentName].filter(Boolean).join(' · ');
      return {
        id: n.id, kind: drawnKind(n),
        title: n.kind === 'endpoint' ? `${data.entry.method} ${data.entry.path}` : n.name,
        kindLine: `[${meta}]${fold ? ` ${m('folded', { n: fold })}` : ''}`,
        body: n.kind === 'model' || n.kind === 'datastore' || n.kind === 'external' || n.kind === 'boundary' ? (n.note ? flowNoteText(n.note, m.language) : undefined) : where(n),
      };
    });
    const layout = layoutSteps(items, shown.edges.map(e => ({ id: e.id, source: e.source, target: e.target, text: edgeText(e), ...(isAsyncBoundary(e) ? { icon: 'async' as const } : {}) })));
    const nodes = new Map<string, NodeMeta>(shown.nodes.map(n => [n.id, { basis: n.basis, drillable: false }]));
    const edges = new Map<string, EdgeMeta>(shown.edges.map(e => [e.id, { basis: e.basis, dashed: e.basis !== 'FACT' }]));
    // A dense flow names only its async, data and undecided lines; the others show their label when selected.
    const quiet = shown.edges.length > 16 ? new Set(shown.edges.filter(e => !isAsyncBoundary(e) && !e.kind.startsWith('DATABASE_') && e.basis !== 'AMBIGUOUS' && e.basis !== 'UNKNOWN').map(e => e.id)) : undefined;
    return { layout, nodes, edges, quiet };
    // `m` follows the language, which `m.language` stands for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, data, m.language]);

  const reasonText = (reason: string) => {
    if (reason === 'analysis-busy') return vi ? 'Đang có nhiều yêu cầu. Vui lòng thử lại sau.' : 'Analysis queue full. Please retry shortly.';
    if (reason === 'analysis-timeout') return vi ? 'Đã hết thời gian phân tích.' : 'Analysis timed out.';
    if (reason === 'analysis-worker-failed') return vi ? 'Tiến trình phân tích đã dừng. Có thể thử lại.' : 'Analysis stopped. You can retry.';
    const known = ['entry-point-not-found', 'flow-language-not-read', 'source-not-available', 'commit-not-in-clone', 'too-many-files', 'too-much-code', 'feature-flow-not-available', 'container-not-found'] as const;
    return (known as readonly string[]).includes(reason) ? m(`reason_${reason as typeof known[number]}`) : m('reason_other', { reason });
  };
  const state = (r: Loaded<unknown> | undefined, loadingText: string, help?: string) => {
    if (!r || r.status === 'loading' || r.status === 'analyzing') return <div role="status" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"><Spin /><p className="text-sm text-[var(--at-muted)]">{loadingText}</p>{help && <p className="max-w-md text-xs text-[var(--at-muted)]">{help}</p>}</div>;
    if (r.status === 'error') return <div className="mx-auto max-w-xl p-8"><Alert type="error" showIcon title={m('failed')} description={r.message} action={<Button onClick={() => setReloads(n => n + 1)}>{m('retry')}</Button>} /></div>;
    if (r.status === 'unavailable' || r.status === 'empty') return <div className="flex h-full items-center justify-center p-6"><Empty description={<span><b>{m('unavailable')}</b><br />{reasonText(r.reason)}{r.reason.startsWith('analysis-') && <Button className="ml-2" onClick={()=>setReloads(x=>x+1)}>{m('retry')}</Button>}</span>} /></div>;
    return null;
  };

  // ---- the list of endpoints ----
  const list = !presenting && <aside aria-label={m('entries', { n: ready(entries) ? entries.data.entries.length : 0 })} className="flex w-[17rem] shrink-0 flex-col border-r border-[var(--at-line)] bg-[var(--at-chrome)] 2xl:w-[20rem]">
    <div className="space-y-2 border-b border-[var(--at-line)] p-2.5">
      {apps.length > 1 && <label className="flex items-center gap-1.5 text-xs text-[var(--at-muted)]">{m('container')}
        <Select size="small" className="min-w-0 flex-1" value={containerId} options={apps.map(c => ({ value: c.id, label: c.name }))} onChange={(v: string) => onPlace({ container: v })} aria-label={m('container')} /></label>}
      <Input size="small" allowClear prefix={<Search size={13} aria-hidden />} placeholder={web ? (vi ? 'Màn hình, hành động, API' : 'Screen, action, API') : m('search')} aria-label={m('search')} value={query} onChange={e => setQuery(e.target.value)} />
      {ready(entries) && <p className="at-caption text-[var(--at-muted)]">{m('entries', { n: listed.length === entries.data.entries.length ? listed.length : `${listed.length}/${entries.data.entries.length}` })}</p>}
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto">
      {web ? <div className="p-2">
        <button type="button" onClick={()=>onPlace({container:containerId})} className="mb-2 px-2 text-sm font-semibold">{vi?'Màn hình':'Screens'} · {filtered.length}</button>
        {filtered.map(s=><button key={s.id} type="button" onClick={()=>onPlace({container:containerId,screen:s.id})} aria-current={screen===s} className={'block w-full rounded-lg p-2 text-left hover:bg-[var(--at-hover)] '+(screen===s?'ring-1 ring-[var(--at-accent)]':'')}>
          <p className="truncate text-xs font-semibold">{s.name}</p><p className="truncate font-mono at-caption text-[var(--at-muted)]">{s.path}</p>
        </button>)}</div> : !ready(entries) ? state(entries, m('loading'))
        : !entries.data.entries.length ? <p className="p-3 text-xs text-[var(--at-muted)]">{m('noEntries')}</p>
          : !listed.length ? <p className="p-3 text-xs text-[var(--at-muted)]">{m('noMatch')}</p>
            : <ul className="p-1.5">{listed.map(e => {
              const on = e.id === entry?.id;
              return <li key={e.id}><button type="button" id={`flow-entry-${e.id}`} aria-current={on ? 'true' : undefined} onClick={() => onPlace({ container: containerId, entry: e.id })}
                className={`w-full rounded-lg px-2 py-1.5 text-left ${on ? 'bg-[var(--at-hover)] ring-1 ring-[var(--at-accent)]' : 'hover:bg-[var(--at-hover)]'}`}>
                <div className="flex items-center gap-1.5">
                  <span className="shrink-0 rounded border border-[var(--at-line-strong)] px-1 font-mono at-caption font-semibold text-[var(--at-text-strong)]">{e.method}</span>
                  <span className="min-w-0 truncate font-mono at-caption text-[var(--at-text-strong)]" title={e.path}>{e.path}</span>
                </div>
                <p className="truncate at-caption text-[var(--at-muted)]" title={`${e.file}:${e.line}`}>{[e.handler, e.componentName].filter(Boolean).join(' · ') || `${e.file.split('/').pop()}:${e.line}`}</p>
              </button></li>;
            })}</ul>}
    </div>
  </aside>;

  // ---- the drawing ----
  const selNode = selected?.type === 'node' && data ? data.nodes.find(n => n.id === selected.id) : undefined;
  const toolbar = data && shown && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-1.5 text-xs text-[var(--at-muted)]">
    <span className="flex min-w-0 items-center gap-1.5 font-semibold text-[var(--at-text-strong)]"><Workflow size={14} aria-hidden /><span className="font-mono">{data.entry.method}</span><span className="truncate font-mono" title={data.entry.path}>{data.entry.path}</span></span>
    <Tooltip title={m('middlewareHelp')}><label className="flex items-center gap-1.5"><Switch size="small" checked={middleware} onChange={setMiddleware} aria-label={m('middlewareHelp')} />{m('middleware')}</label></Tooltip>
    <Tooltip title={m('helpersHelp')}><label className="flex items-center gap-1.5"><Switch size="small" checked={helpers} onChange={setHelpers} aria-label={m('helpersHelp')} />{m('helpers')}</label></Tooltip>
    {focus ? <Button size="small" icon={<X size={13} />} onClick={() => setFocus(undefined)}>{m('clearFocus')}</Button>
      : <Tooltip title={m('focusHelp')}><Button size="small" icon={<Crosshair size={13} />} disabled={!selNode || selNode.kind === 'endpoint'} onClick={() => selNode && setFocus(selNode.id)}>{m('focus')}</Button></Tooltip>}
    <Tooltip title={m('foldHelp')}><Button size="small" icon={selNode && collapsed.has(selNode.id) ? <ChevronsUpDown size={13} /> : <ChevronsDownUp size={13} />} disabled={!selNode || !foldable(data, selNode.id) || selNode.kind === 'endpoint'}
      onClick={() => selNode && toggleFold(selNode.id)}>{selNode && collapsed.has(selNode.id) ? m('unfold') : m('fold')}</Button></Tooltip>
    {collapsed.size > 0 && <Button size="small" onClick={() => setCollapsed(new Set())}>{vi ? 'Mở tất cả' : 'Expand all'}</Button>}
    {targets.length > 0 && <>
      <Tooltip title={m('journeyHereHelp')}><Button size="small" icon={<Footprints size={13} />} disabled={!selNode || !targets.some(t => t.node.id === selNode.id)}
        onClick={() => selNode && walkTo(selNode.id)}>{m('journeyHere')}</Button></Tooltip>
      <Tooltip title={m('journeyPickHelp')} placement="bottom"><Select size="small" showSearch className="w-52" placeholder={m('journeyPick')} aria-label={m('journeyPick')} value={null}
        popupMatchSelectWidth={340} onChange={(id: string) => walkTo(id)}
        filterOption={(q, item) => !!(item as { search?: string } | undefined)?.search?.includes(q.trim().toLowerCase())}
        options={(['data', 'external', 'code'] as const).map(g => ({ label: m(`g_${g}`), options: targets.filter(t => t.group === g).map(t => ({
          value: t.node.id, label: t.node.name, search: [t.node.name, t.node.componentName, t.node.file].filter(Boolean).join(' ').toLowerCase(),
        })) })).filter(g => g.options.length)} /></Tooltip>
    </>}
    {shown.hidden > 0 && <span>{m('hidden', { n: shown.hidden })}</span>}
    <span className="ml-auto flex items-center gap-1"><Zap size={12} aria-hidden className="text-[var(--at-warn)]" />{m('asyncNote')}</span>
  </div>;

  const nameOf = (n: FlowNode) => data && n.kind === 'endpoint' ? `${data.entry.method} ${data.entry.path}` : n.name;
  // The journey's name, said as on the card it was opened from (Start here, the picker): the page's own requests decide
  // the words that set it apart, as there.
  const journeyName = (() => {
    if (!data) return undefined;
    const notes = journeyNotes;
    const entry = { container: backend ?? data.entry.containerId, id: data.entry.id, method: data.entry.method, path: data.entry.path, component: data.entry.componentName };
    if (screen && action && ready(browser)) {
      const own = featureCatalog([{ ...browser.data, screens: [screen] }], [{ container: entry.container, entries: [data.entry] }]);
      const mine = own.find(f => f.action?.id === action.id && f.call?.id === call?.id);
      if (mine) return featureTitle(w, mine, titleSuffixes(own, notes).get(mine.id), notes);
    }
    const f: Feature = {
      id: 'here', from: screen && action ? 'screen' : 'endpoint',
      trigger: screen && action ? (action.kind === 'effect' ? 'open' : action.kind === 'navigation' ? 'navigation' : 'action') : 'request',
      screen: screen ? { id: screen.id, name: screen.name, path: screen.path, container: containerId ?? '' } : undefined,
      action: action ? { id: action.id, name: action.name, event: action.event, labelSource: action.labelSource, file: action.file, line: action.line } : undefined,
      entry, resource: resourceOf(data.entry.path), verb: verbOf(data.entry.method), shared: 0,
    };
    return featureTitle(w, f, undefined, notes);
  })();
  const journeyTitle = journeyName?.main ?? '';
  // The whole flow around a journey (asked from the story): a slim bar to step, to go back to the story, or to leave.
  const journeyBar = journey && walk && data && (() => {
    const target = journey.steps[journey.steps.length - 1].node;
    return <section aria-label={m('jTitle', { name: nameOf(target) })} className="flex items-center gap-2 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-1.5 text-xs">
      <Footprints size={14} aria-hidden className="shrink-0 text-[var(--at-link)]" />
      <strong className="min-w-0 flex-1 truncate text-[var(--at-text-strong)]" title={journeyTitle}>{journeyTitle}</strong>
      <span className="shrink-0 tabular-nums text-[var(--at-muted)]" aria-live="polite">{m('jStep', { i: at + 1, n: journey.steps.length })}</span>
      <Button size="small" icon={<ChevronLeft size={13} />} aria-label={m('jBack')} disabled={at === 0} onClick={() => go(at - 1)} />
      <Button size="small" icon={<ChevronRight size={13} />} aria-label={m('jNext')} disabled={at === journey.steps.length - 1} onClick={() => go(at + 1)} />
      {walk.back.length > 0 && <Button size="small" className="shrink-0" icon={<CornerUpLeft size={13} />} onClick={goBack}>{m('jPrevWay')}</Button>}
      <Button size="small" type="primary" className="shrink-0" icon={<Footprints size={13} />} onClick={() => { setStory(true); setWalk({ ...walk, whole: false }); }}>{m('jStory')}</Button>
      <Tooltip title={m('jExitHelp')}><Button size="small" aria-label={m('jExit')} icon={<X size={13} />} onClick={exitJourney} /></Tooltip>
    </section>;
  })();

  let center: ReactNode;
  if (web && !containerId) center = <Empty className="mt-12" description={vi ? 'Snapshot chưa có ứng dụng web.' : 'No web application detected for this snapshot.'} />;
  else if (web && !ready(browser)) center = state(browser, vi ? 'Đang đọc các màn hình…' : 'Reading screens…');
  else if (web && ready(browser) && !target) {
    const list = browser.data.screens;
    const partial = browser.data.limitations.some(l => !['static-only', 'conditional-ui'].includes(l));
    center = <div className="h-full overflow-auto bg-[var(--at-panel)] px-6 py-5">
      <div className="mx-auto max-w-4xl">
        <div className="flex items-center justify-between gap-3 text-xs text-[var(--at-muted)]">
          <span className="font-mono">{containerName} / {browser.data.version} · {browser.data.fullHash.slice(0,7)}</span>{badge}
        </div>
        <h2 className="mt-3 text-2xl font-semibold text-[var(--at-text-strong)]">{screen?.name ?? (vi ? 'Màn hình & hành động' : 'Screens & actions')}</h2>
        <p className="mt-1 text-sm text-[var(--at-muted)]">{vi ? 'Phân tích tĩnh. Các hành động có thể phụ thuộc quyền và trạng thái giao diện.' : 'Static analysis. Availability may depend on permissions and UI state.'}</p>
        {(partial || screen?.incomplete) && <p className="mt-2 text-xs text-[var(--at-warn)]">{vi ? 'Kết quả một phần' : 'Partial results'} · {browser.data.limitations.slice(2).join(', ')}</p>}
        {!screen ? <>
          <p className="my-4 text-sm">{list.length} {vi ? 'màn hình · chọn để khám phá các hành động' : 'screens · select to explore actions'}</p>
          {!filtered.length && <Empty description={list.length ? m('noMatch') : vi ? 'Chưa nhận diện được route màn hình trong ứng dụng này.' : 'No screen routes detected in this application.'}/>}
          <div className="grid gap-3 lg:grid-cols-2">{filtered.map(s => <button key={s.id} type="button" onClick={() => onPlace({container:containerId,screen:s.id})} className="rounded-xl border border-[var(--at-line)] p-4 text-left hover:bg-[var(--at-hover)]">
            <p className="truncate font-medium">{s.name}</p><p className="truncate font-mono text-xs text-[var(--at-link)]">{s.path}</p>
            <p className="mt-2 flex items-center gap-1 text-xs text-[var(--at-muted)]">{s.incomplete && <TriangleAlert size={12} className="shrink-0 text-[var(--at-warn)]" aria-label={vi ? 'Kết quả một phần' : 'Partial results'} />}{s.actions.length} {vi ? 'hành động' : 'actions'} · {s.actions.filter(a=>a.calls.length).length} HTTP</p>
          </button>)}</div></> : <>
          <div className="my-3 flex flex-wrap items-center gap-2 text-xs"><Tag color="blue">{screen.path}</Tag>
            {screen.wrappers.map((w,i) => <span key={i}>{w} /</span>)}
            {screen.component && <Button size="small" onClick={()=>onComponent(containerId!,screen.component!.id)}>C3 · {screen.component.name}</Button>}
            {screen.confidence === 'unresolved' && <Tag color="orange">UNKNOWN</Tag>}
          </div>
          <Source file={screen.declaration.file} line={screen.declaration.line} link={sourceLink} m={m} />
          <Source file={screen.file} line={screen.line} link={sourceLink} m={m} />
          <div className="mb-3 mt-6 flex items-center justify-between"><strong>{vi ? 'Hành động' : 'Actions'} · {actions.length}</strong>
            <label className="flex items-center gap-2 text-xs"><Switch size="small" checked={httpOnly} onChange={setHttpOnly}/>HTTP</label></div>
          {!actions.length && <Empty description={vi?'Không thấy thao tác phù hợp':'No matching actions'} />}
          <div className="space-y-2">{actions.map(a => <section key={a.id} className="overflow-hidden rounded-xl border border-[var(--at-line)] bg-[var(--at-chrome)]">
            <button type="button" aria-expanded={action?.id===a.id} onClick={()=>onPlace({container:containerId,screen:screen.id,action:action?.id===a.id?undefined:a.id})}
              className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--at-hover)]">
              <Tag color={a.kind==='effect'?'orange':a.kind==='navigation'?'purple':'blue'}>{a.event}</Tag>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{a.name}</span>
              <span className="text-xs text-[var(--at-muted)]">{a.incomplete?'? · ':''}{a.calls.length} HTTP</span>
            </button>
            {action?.id===a.id && <div className="space-y-3 border-t border-[var(--at-line)] px-4 py-3 text-xs">
              <Source file={a.file} line={a.line} link={sourceLink} m={m}/>
              <p>{vi ? ({action:'Thao tác',effect:'Tự động',navigation:'Điều hướng'})[a.kind] : a.kind} · {vi ? ({symbol:'Nhãn suy luận từ mã',key:'Khóa dịch',text:'Văn bản giao diện'})[a.labelSource] : a.labelSource}{a.incomplete && (vi ? ' · Chưa lần theo hết' : ' · Partial trace')}</p>
              {!a.calls.length && <p>{vi ? 'Chưa tìm thấy bằng chứng HTTP.' : 'No HTTP evidence found.'}</p>}
              {a.calls.map(c=><div key={c.id} className="rounded-lg bg-[var(--at-panel)] p-3">
                <div className="flex flex-wrap items-center gap-2"><Tag color={c.target?'green':'orange'}>{c.status}</Tag><strong className="break-all font-mono">{c.method} {c.endpoint}</strong>
                  {c.target && <span className="ml-auto flex gap-1.5">
                    <Tooltip title={m('toDataHelp')}><Button size="small" icon={<Footprints size={13} />} onClick={()=>onPlace({...place,entry:c.id,journey:TO_DATA})}>{m('toData')}</Button></Tooltip>
                    <Button size="small" type="primary" onClick={()=>onPlace({...place,entry:c.id,journey:undefined})}>{vi ? 'Xem luồng' : 'Trace flow'} →</Button></span>}</div>
                <p className="my-2 text-[var(--at-muted)]">{c.agreement==='agrees' ? (vi?'Đích khớp cấu hình':'Target agrees') : (vi?'Chưa xác minh đích':'Target unverified')}</p>
                {c.steps.map((s,i)=><div className="flex flex-wrap items-center gap-2 py-1" key={i}><span>{i+1}. {s.name}</span><Source file={s.file} line={s.line} link={sourceLink} m={m}/></div>)}
                {!!c.choices?.length && <div className="mt-2 flex flex-wrap gap-2">
                  <p className="w-full text-[var(--at-warn)]">{vi ? 'Chọn một giả thuyết để xem. Hệ thống chưa xác nhận đích.' : 'Explore a candidate. This link is unverified.'}</p>
                  {c.choices.map(x => <Button key={x.label} size="small" onClick={()=>onPlace({...place,entry:c.id+'~'+x.container+':'+x.entry})}>{x.label}</Button>)}
                </div>}
                {!c.choices?.length && c.candidates?.length ? <p className="mt-1 break-words">{vi?'Ứng viên':'Candidates'} · {c.candidates.join(' · ')}</p>:null}
              </div>)}
            </div>}
          </section>)}</div>
        </>}
      </div>
    </div>;
  }
  else if (!containerId) center = <div className="flex h-full items-center justify-center p-6"><Empty description={m('noEntries')} /></div>;
  else if (web && ready(flow) && !data) center = <Empty description={m('unavailable')} />;
  else if (!place.entry || (ready(entries) && !entry)) center = <div className="flex h-full items-center justify-center p-6">
    <section className="max-w-md text-center"><span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--at-panel-2)] text-[var(--at-link)]"><Workflow size={22} aria-hidden /></span>
      <h2 className="mt-4 text-lg font-semibold text-[var(--at-text)]">{place.entry && ready(entries) ? reasonText('entry-point-not-found') : m('pick')}</h2>
      <p className="mt-2 text-sm leading-relaxed text-[var(--at-muted)]">{m('pickHelp')}</p></section></div>;
  else if (!ready(flow)) center = state(flow ?? { status: 'loading' }, m('loading'), m('loadingHelp'));
  else if (drawn && data) center = <div className="flex h-full min-h-0 flex-col">
    {!presenting && screen && <div className="flex flex-wrap items-center gap-2 border-b border-[var(--at-line)] px-3 py-2 text-xs">
      <Button size="small" onClick={()=>onPlace({...place,entry:undefined})}>← {screen.path} · {action?.name}</Button>
      <Tag color={chosen?'orange':'blue'}>HTTP · {call?.status} {chosen && (vi?'· Giả thuyết do người dùng chọn':'· User-selected candidate')}</Tag>
      {call?.agreement !== 'agrees' && <span>{vi?'Chưa xác minh đích':'Unverified target'}</span>}
      {action && action.calls.length > 1 && <Select size="small" className="min-w-48 max-w-xs" value={call?.id}
        aria-label={vi?'Lời gọi của thao tác':'Action HTTP calls'} options={action.calls.map(c=>({value:c.id,label:c.method+' '+c.endpoint+' · '+c.status,disabled:!c.target}))}
        onChange={id=>onPlace({...place,entry:id})}/>}

    </div>}
    {journeyBar || (!presenting && toolbar)}
    {lostJourney && !journey && <Alert type="warning" showIcon banner closable title={m('jNotFound')} onClose={() => setLostJourney(false)} />}
    <div className="relative min-h-0 flex-1">
      <C4Canvas tourFocus={tourFocus} highlight={lit} offline={{
        hash:snapshotHash??data.fullHash,title:data.entry.handler||data.entry.method,version:data.analysisVersion+' · '+data.flowVersion,
        demo:source.kind==='demo',partial:!!shown?.hidden||!data.coverage.complete||!!screen?.incomplete,hypothesis:!!chosen,
        mapping:data.mapping?.stale?'stale':data.mapping?.source,
        nodeRefs:new Map(data.nodes.map(n=>[n.id,n.file?[{file:n.file,line:n.startLine}]:[]])),
        edgeRefs:new Map(data.edges.map(e=>[e.id,e.at?[{file:e.at.file,line:e.at.line}]:[]])),
      }} mentor={backend && endpointId && source.kind!=='demo' ? {
        project:projectId,snapshotId:data.snapshotId,container:backend,entry:endpointId,sourceLink,
      } : undefined} layout={drawn.layout} level="flows" theme={theme} lightTheme={lightTheme} dark={dark} onDark={onDark} nodes={drawn.nodes} edges={drawn.edges}
        selected={selected} onSelect={setSelected} onOpen={toggleFold} quietLabels={drawn.quiet} ariaLabel={m('ariaFlow', { name: `${data.entry.method} ${data.entry.path}` })}
        badge={badge} presenting={presenting} onPresent={onPresent}
        exportName={`${exportBase}-flow-${data.entry.method.toLowerCase()}-${data.entry.path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 60)}`}
        exportFrame={{ title: `${projectName} · ${m('title')} · ${data.entry.method} ${data.entry.path}`, facts: [
          m('versions', { analysis: data.analysisVersion, flow: data.flowVersion, hash: data.fullHash.slice(0, 7) }), containerName, ...(screen ? [screen.path, action?.name ?? "", chosen ? (vi?'Giả thuyết do người dùng chọn':'User-selected candidate') : call?.status ?? "", call?.agreement ?? ""] : []),
          ...(focus || collapsed.size || shown!.hidden ? [m('hidden', { n: shown!.hidden })] : []), `${new Date().toISOString().slice(0, 10)}`,
        ] }} />
    </div>
  </div>;

  if (landing && containerId) {
    const ask = { catalog, onPick: pick, onBrowseScreens: source.getScreens ? () => onPlace({ mode: 'screens' }) : undefined, onBrowseEndpoints: () => setBrowsing(true) };
    const usual = <JourneyPicker {...ask} />;
    return screensDrawn() && !presenting ? <PickView {...ask} usual={usual} onBare={onBare} /> : usual;
  }

  if (journey && walk && data && story) {
    const named = (id?: string) => containers.find(c => c.id === id)?.name ?? id ?? '';
    const stageScreen: StageScreen | undefined = screen && action ? { name: screen.name, path: screen.path, actionName: action.name, event: action.event, kind: action.kind, labelSource: action.labelSource, file: action.file } : undefined;
    return <JourneyView onBare={onBare} flow={data} steps={journey.steps} at={at} onStep={go}
      outline={walk.outline} list={walk.list} chosen={walk.chosen} refocus={refocus} went={walk.went} walk={walk} elements={containers}
      onList={open => setWalk({ ...walk, list: open })}
      onBranch={(e, from, rest) => { setWalk(branchWalk(walk, e, from, rest)); setSelected({ type: 'node', id: e.target }); setRefocus(undefined); }}
      breaks={walk.breaks} baseSteps={baseSteps}
      onBack={walk.back.length ? goBack : undefined}
      presenting={presenting} onPresent={onPresent} subtitle={journeyName?.page} titleChecked={journeyName?.checked}
      onExit={exitJourney} onOther={() => { setFocus(undefined); setWalk(undefined); setStory(false); setBrowsing(false); onPlace({ mode: undefined }); }} onWhole={() => { setStory(false); setWalk({ ...walk, whole: true }); }}
      onEndpointStart={web && backend && endpointId ? () => onPlace({ mode: undefined, container: backend, entry: endpointId, journey: TO_DATA }) : undefined}
      onComponent={onComponent} title={journeyTitle} hash={(snapshotHash ?? data.fullHash).slice(0, 7)} limitations={limitationTexts(data, m)}
      lanes={{ web: named(web ? containerId : undefined) || (vi ? 'Ứng dụng web' : 'Web application'), server: named(backend) || (vi ? 'Server' : 'Server'), data: vi ? 'Dữ liệu & hệ thống ngoài' : 'Data & outside systems' }}
      screen={stageScreen} sourceLink={sourceLink} theme={theme} />;
  }

  // The page with the list and the diagram, asked for ("the whole flow", "browse") or where a journey cannot be shown.
  const usual = <div className="flex h-full min-h-0">
    {list}
    <div className="relative min-w-0 flex-1">{center}</div>
    {inspector && !presenting && data && <aside aria-label={m('details')} className="w-[20rem] shrink-0 overflow-y-auto border-l border-[var(--at-line)] bg-[var(--at-chrome)] p-4 2xl:w-[24rem]">
      <FlowInspector flow={data} selected={selected} onSelect={setSelected} m={m} sourceLink={sourceLink} kindWord={kindWord} snapshotHash={snapshotHash}
        onComponent={id => backend && onComponent(selNode?.containerId ?? backend, id)} />
    </aside>}
  </div>;

  // The screens, and what one of them does: as pictures in the look on trial. A list that cannot be read is said by the usual page.
  if (web && containerId && !presenting && !(place.journey && place.entry && story) && screensDrawn() && (ready(browser) ? !target : !place.entry && (!browser || browser.status === 'loading')))
    return <ScreensView view={ready(browser) ? browser.data : undefined} place={place} onPlace={onPlace} onComponent={onComponent} sourceLink={sourceLink} usual={usual} onBare={onBare} />;
  // A journey was asked for and is not drawn yet: it is being read, or it cannot be, which is said there too.
  if (place.journey && place.entry && story && !journey) {
    const failed = (r: Loaded<unknown> | undefined) => r?.status === 'error' ? r.message : r?.status === 'unavailable' || r?.status === 'empty' ? reasonText(r.reason) : undefined;
    const gone = (web && ready(browser) && !target) || (!web && ready(entries) && !entry) ? reasonText('entry-point-not-found') : !containerId ? m('noEntries') : undefined;
    const trouble = (web ? failed(browser) : failed(entries)) ?? gone ?? failed(flow) ?? (lostJourney ? m('jNotFound') : ready(flow) && !data ? m('unavailable') : undefined);
    const waiting = journeyWaiting({ onBare, instead: usual, web, picked, trouble, onRetry: () => setReloads(n => n + 1), onList: () => { setStory(false); onPlace({ ...place, journey: undefined }); } });
    if (waiting) return waiting;
  }
  return usual;
}

function Basis({ basis, m }: { basis: FlowBasis; m: M }) {
  return <Tooltip title={m(`basis${basis}`)}><Tag color={BASIS_TONE[basis]} className="!m-0 font-mono !at-caption tracking-wider">{basis}</Tag></Tooltip>;
}
function Source({ file, line, code, link, m }: { file: string; line?: number; code?: string; link?: SourceLink; m: M }) {
  const href = link?.(file, line);
  return <div className="min-w-0">
    <div className="flex items-center gap-1.5">
      <span className="min-w-0 truncate font-mono at-caption text-[var(--at-text)]" title={`${file}${line ? `:${line}` : ''}`}>{file}{line ? `:${line}` : ''}</span>
      {href && <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`${m('viewSource')}: ${file}`} className="inline-flex shrink-0 items-center gap-0.5 at-caption text-[var(--at-link)] hover:underline"><ExternalLink size={11} />{m('viewSource')}</a>}
    </div>
    {code && <code className="mt-0.5 block overflow-x-auto whitespace-pre rounded border border-[var(--at-line)] bg-[var(--at-page)] px-1.5 py-0.5 font-mono at-caption text-[var(--at-muted)]" title={code}>{code}</code>}
  </div>;
}

function FlowInspector({ flow, selected, onSelect, m, sourceLink, kindWord, onComponent, snapshotHash }: {
  flow: FeatureFlow; selected: C4Selection; onSelect: (s: C4Selection) => void; m: M; sourceLink?: SourceLink; kindWord: (n: FlowNode) => string;
  onComponent: (componentId: string) => void; snapshotHash?: string;
}) {
  const simple = useSimple();
  const byId = new Map(flow.nodes.map(n => [n.id, n]));
  const label = (id: string) => { const n = byId.get(id); return n ? (n.kind === 'endpoint' ? `${flow.entry.method} ${flow.entry.path}` : n.name) : id; };
  const stepRow = (e: FlowEdge, other: string) => <li key={e.id}><button type="button" onClick={() => onSelect({ type: 'edge', id: e.id })}
    className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs hover:bg-[var(--at-hover)]">
    {isAsyncBoundary(e) && <Zap size={11} aria-hidden className="shrink-0 text-[var(--at-warn)]" />}
    <span className="shrink-0 text-[var(--at-muted)]">{m(`e_${e.kind}`)}</span><span className="min-w-0 truncate font-medium text-[var(--at-text-strong)]">{label(other)}</span>
    <span className="ml-auto shrink-0"><Basis basis={e.basis} m={m} /></span></button></li>;

  if (selected?.type === 'edge') {
    const e = flow.edges.find(x => x.id === selected.id);
    if (e) return <div className="space-y-3 text-xs">
      <div className="flex items-start justify-between gap-2"><h2 className="text-sm font-semibold text-[var(--at-text-strong)]">{m('step')}: {m(`e_${e.kind}`)}</h2><Basis basis={e.basis} m={m} /></div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-1">
        <dt className="text-[var(--at-muted)]">{m('from')}</dt><dd><button type="button" className="text-left text-[var(--at-link)] hover:underline" onClick={() => onSelect({ type: 'node', id: e.source })}>{label(e.source)}</button></dd>
        <dt className="text-[var(--at-muted)]">{m('to')}</dt><dd><button type="button" className="text-left text-[var(--at-link)] hover:underline" onClick={() => onSelect({ type: 'node', id: e.target })}>{label(e.target)}</button></dd>
        <dt className="text-[var(--at-muted)]">{m('how')}</dt><dd className="flex items-center gap-1">{isAsyncBoundary(e) && <Zap size={12} aria-hidden className="shrink-0 text-[var(--at-warn)]" />}{m(`t_${e.timing}`)}</dd>
        {e.condition && <><dt className="text-[var(--at-muted)]">{m('condition')}</dt><dd className="font-mono">{e.condition}</dd></>}
        {e.via && <><dt className="text-[var(--at-muted)]">{m('via')}</dt><dd className="break-all font-mono">{e.via}</dd></>}
        {e.count > 1 && <><dt /><dd>{m('callSites', { n: e.count })}</dd></>}
      </dl>
      <p className="text-[var(--at-muted)]">{m(`basis${e.basis}`)}</p>
      <section><h3 className={heading}>{m('at')}</h3>{e.at ? <Source {...e.at} link={sourceLink} m={m} /> : <p className="text-[var(--at-muted)]">{m('noAt')}</p>}</section>
    </div>;
  }
  if (selected?.type === 'node') {
    const n = byId.get(selected.id);
    if (n) {
      const ins = flow.edges.filter(e => e.target === n.id), outs = flow.edges.filter(e => e.source === n.id);
      return <div className="space-y-3 text-xs">
        <div className="flex items-start justify-between gap-2"><h2 className="break-all text-sm font-semibold text-[var(--at-text-strong)]">{label(n.id)}</h2><Basis basis={n.basis} m={m} /></div>
        <p className="text-[var(--at-muted)]">{kindWord(n)}{n.role ? ` · ${m(`r_${n.role}`)}` : ''}</p>
        {n.file && <section><h3 className={heading}>{m('declared')}</h3><Source file={n.file} line={n.startLine} link={sourceLink} m={m} /></section>}
        {n.componentId && n.componentName && <section><h3 className={heading}>{m('component')}</h3>
          <Button size="small" icon={<Boxes size={13} />} onClick={() => onComponent(n.componentId!)}>{n.componentName}</Button>
          <p className="mt-1 text-[var(--at-muted)]">{m('openComponent')}</p></section>}
        {n.folderRole && n.folderRole !== n.role && <p className="text-[var(--at-muted)]">{m.language==='vi'?'Theo thư mục':'Folder convention'} · {m(`r_${n.folderRole}`)}</p>}
        {n.role && <p className="text-[var(--at-muted)]">{m('role')}: {m(`r_${n.role}`)}</p>}
        {n.note && <section><h3 className={heading}>{m('note')}</h3><p>{flowNoteText(n.note, m.language)}</p></section>}
        {n.truncated && <Alert type="warning" showIcon className="text-xs" title={m('cut')} />}
        {n.candidates?.length ? <section><h3 className={heading}>{m('candidates', { n: n.candidates.length })}</h3>
          <ul className="space-y-1.5">{n.candidates.map(c => <li key={`${c.file}:${c.line}`}><p className="font-medium text-[var(--at-text-strong)]">{c.name}</p><Source file={c.file} line={c.line} link={sourceLink} m={m} /></li>)}</ul></section> : null}
        {ins.length > 0 && <section><h3 className={heading}>{m('callsIn', { n: ins.length })}</h3><ul>{ins.map(e => stepRow(e, e.source))}</ul></section>}
        {outs.length > 0 && <section><h3 className={heading}>{m('callsOut', { n: outs.length })}</h3><ul>{outs.map(e => stepRow(e, e.target))}</ul></section>}
        <p className="text-[var(--at-muted)]">{m(`basis${n.basis}`)}</p>
      </div>;
    }
  }
  const c = flow.coverage;
  const chip = (on: boolean, text: string) => <Tag color={on ? 'success' : 'default'} className="!m-0">{on ? '✓' : '–'} {text}</Tag>;
  const source = <>
    <section><h3 className={heading}>{m('limitations')}</h3><ul className="list-disc space-y-1 pl-4">{limitationTexts(flow, m).map(l => <li key={l}>{l}</li>)}</ul></section>
    <p className="text-[var(--at-muted)]">{flow.stats.programCached ? m('statsCached') : `${m('stats', { ms: flow.stats.durationMs })} · ${m('statsProgram', { files: flow.stats.files, ms: flow.stats.programMs })}`}</p>
    {flow.mapping && <p className="text-[var(--at-muted)]">{m(flow.mapping.source === 'saved' ? 'mappingSaved' : 'mappingProposed')} · {flow.mapping.algorithmVersion}{flow.mapping.updatedAt ? ` · ${flow.mapping.updatedAt.slice(0, 16).replace('T', ' ')}` : ''}{flow.mapping.stale ? ` · ${m('mappingStale')}` : ''}{flow.mapping.confirmed ? ` · ${m('mappingConfirmed')}` : ''}</p>}
    <p className="break-all text-[var(--at-muted)]">{m('versions', { analysis: flow.analysisVersion, flow: flow.flowVersion, hash: snapshotHash ?? flow.fullHash.slice(0, 7) })}</p>
    <p className="leading-snug text-[var(--at-muted)]">{m('staticNote')}</p>
  </>;
  return <div className="space-y-3 text-xs">
    <h2 className="text-sm font-semibold text-[var(--at-text-strong)]">{m('summary')}</h2>
    {flow.nodes[0]?.kind === 'screen' && <div className="rounded-lg border border-[var(--at-line)] p-3">
      <p className="mb-1 font-semibold">{flow.nodes[0].name} · {flow.nodes[1]?.name}</p>
      <span>{m.language === 'vi' ? 'Thống kê dưới đây chỉ tính phần backend của endpoint.' : 'Coverage below refers to the server handler only.'}</span>
    </div>}
    <div><p className="font-mono text-[var(--at-text-strong)]">{flow.entry.method} {flow.entry.path}</p>
      <Source file={flow.entry.file} line={flow.entry.line} link={sourceLink} m={m} /></div>
    <section><h3 className={heading}>{m('reached')}</h3>
      <div className="flex flex-wrap gap-1">{chip(c.handler, m('c_handler'))}{chip(c.useCase, m('c_useCase'))}{chip(c.service, m('c_service'))}{chip(c.dataAccess, m('c_dataAccess'))}{chip(c.external, m('c_external'))}</div>
      <p className="mt-1.5">{m(`d_${c.data}`)}</p>
      {c.open?.length ? <p className="mt-1 text-[var(--at-muted)]">{m('openTitle')}: {c.open.map(o => m(`o_${o}`)).join('; ')}</p> : null}
      <p className="mt-1 text-[var(--at-muted)]">{m('counts', { nodes: c.nodes, edges: c.edges })}{c.ambiguous ? ` · ${m('ambiguousN', { n: c.ambiguous })}` : ''}{c.unresolved ? ` · ${m('unresolvedN', { n: c.unresolved })}` : ''}</p>
      {c.truncated && <Alert type="warning" showIcon className="mt-1.5 text-xs" title={m('truncatedNote')} />}</section>
    {/* How the flow was read (limits, timings, versions): in view for Expert, folded for Simple. */}
    {simple ? <details><summary className={`cursor-pointer select-none hover:text-[var(--at-text-strong)] ${heading} !mb-0`}>{m('sourceLimits')}</summary>
      <div className="mt-3 space-y-3">{source}</div></details> : source}
  </div>;
}
