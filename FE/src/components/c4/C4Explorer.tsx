import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Select, Spin, Switch, Tag, Tooltip } from 'antd';
import { Boxes, ChevronRight, FlaskConical, PanelRightClose, PanelRightOpen, RefreshCw, Route, ScanSearch, X } from 'lucide-react';
import { OfflineExport } from './OfflineExport';
import C4Canvas from './C4Canvas';
import type { C4Selection, EdgeMeta, NodeMeta } from './C4Canvas';
import { connections, firstStep, matchedSteps } from '@/features/c4/journey';
import { Journey } from './Journey';
import C4Inspector from './C4Inspector';
import C4PathExplorer, { type PathOutcome } from './C4PathExplorer';
import C4FeatureFlow from './C4FeatureFlow';
import { entryLocator } from '@/features/c4/flow';
import type { Lit } from './C4Diagram';
import { healthBadge } from '@/features/c4/health';
import { C4Health } from './C4Health';
import type { HealthView } from '@/features/c4/health';
import type { EvidenceLoader, InspectorTarget, RelationRow, SourceLink } from './C4Inspector';
import { overviewIds, defaultFileFocus, focusFiles, layoutComponents, layoutContainers, layoutFiles, MEMBERS_ONLY } from '@/features/c4/layout';
import type { DiagramLayout, KindWords } from '@/features/c4/layout';
import type { ArchitectureC4DataSource } from '@/features/c4/source';
import type { C4Relationship, C4Result, ComponentView, ContainerView, EvidenceQuery, FileView, RelationshipEvidence } from '@/features/c4/types';
import { caption, describe, type ResponsibilityView } from '@/features/c4/responsibility';
import { localizeContainerView, localizeComponentView, localizeEvidence, limitationText } from '@/features/c4/localize';
import { useThemeDefinition } from '@/features/ui-theme';
import { readDiagramTheme, writeDiagramTheme } from '@/features/display-prefs';
import { sourceUrl } from '@/features/architecture/navigation';
import { componentGraph, containerGraph, DEFAULT_KINDS, findPaths, pathOnView, reachFrom, readPathQuery, writePathQuery, type DrawnStep, type PathEdge, type PathGraph, type PathQuery, type PathScope } from '@/features/c4/paths';
import { readerReason } from '@/features/c4/unavailable';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  project: 'Project', architecture: 'Architecture', containers: 'Containers', components: 'Components', files: 'Files & Dependencies', breadcrumb: 'Where you are', inspector: 'Details',
  k_person: 'Person', 'k_web-app': 'Container', k_api: 'Container', k_worker: 'Container', k_datastore: 'Container: Data store', k_external: 'External system', k_component: 'Component', k_file: 'File',
  c2Subtitle: '[Software system] Containers: the applications and data stores it is made of',
  c3Subtitle: '[Container] Components inside it',
  filesSubtitle: '[Component] Its files and the imports to and from other components',
  demo: 'DEMO DATA', demoHelp: 'Hand-made for the prototype from ArchTime\'s own repository at commit {hash}: files, lines, routes and imports were read from that commit; the boxes and their grouping were chosen by hand. Not a result of ArchTime\'s analysis.',
  degraded: 'Part of this view could not be read; its limitations say which parts.',
  loading: 'Loading the C4 view…', retry: 'Retry', failed: 'The C4 view could not be loaded',
  analyzingTitle: 'Reading the source of this snapshot…', analyzingHelp: 'The first opening of a snapshot reads its source code at the snapshot\'s commit; this can take from a few seconds to a few minutes. The result is kept and reused.',
  analyzingLong: 'The analysis is still running on the server. Check again in a moment.', checkAgain: 'Check again',
  unavailableTitle: 'C4 views are not available for this snapshot',
  'reason_not-built': 'No application container is available for this view.',
  'reason_container-not-found': 'This container is not in the snapshot.',
  'reason_component-not-found': 'This component is no longer part of the selected container.',
  'reason_no-dependency-graph': 'No dependency graph is available for this snapshot.',
  'reason_no-groups': 'No files in this container are grouped. Review unassigned files in Dependencies.',
  'reason_too-many-files': 'The graph is too large to group in memory. Save a mapping first.',
  paths: 'Paths', pathsHelp: 'Find a path between two elements, or what an element depends on or is used by (static dependencies, not an execution order)', pathFocus: 'Path {n} only', pathContext: 'Around the path', pathContextHelp: 'Draw also the other lines of the path\'s components and their context (the path stays highlighted)',
  largestGroups: 'Largest {shown} of {total} by file count', memberFiles: 'Its own files only ({n})', allFilesN: 'All files, with related ones ({n})',
  featureGrouping: 'Feature names and imports', graphGrouping: 'Louvain within this container',
  signalStats: '{n}/{total} files have a leading keyword used across at least three folders. The most common keyword occurs in {top} files.',
  signalUse: 'API hints used for {n} files. Kept {folders} cohesive folders together.',
  proposed: 'Automatically inferred · unsaved', saved: 'Saved grouping', confirmed: 'User confirmed', stale: 'Outdated grouping',
  coverage: '{assigned}/{files} files grouped · {shared} shared', unassigned: 'Unassigned files ({n})',
  'reason_no-demo-components': 'The demo has components only for the Backend API.',
  'reason_no-snapshot': 'No snapshot has been mined yet. Scan and mine the repository first.',
  'reason_snapshot-not-found': 'This snapshot does not belong to this workspace or no longer exists.',
  'reason_source-not-available': 'The repository\'s clone is not on the server and this snapshot was never analysed. Run a scan or mining to fetch the repository, then open this view again.',
  'reason_commit-not-in-clone': 'The snapshot\'s commit is not in the server\'s clone of the repository (it may have been rewritten or not fetched yet).',
  'reason_no-manifest': 'No package manifest (package.json) was found at this commit, so no application could be identified. Nothing is guessed.',
  'reason_no-application-container': 'No web application, API or worker was recognised at this commit. Libraries, tools and tests are not containers.',
  'reason_mining-in-progress': 'The repository is being scanned or mined; analyse again when that finishes.',
  'reader_no-snapshot': 'No snapshot has been mined yet. A project manager of this workspace mines the repository; this view appears once they have.',
  'reader_source-not-available': 'This view needs the repository\'s source on the server, which is not there for this snapshot. A project manager of this workspace can fetch it again with a scan. Meanwhile, Dependencies shows this snapshot.',
  'reader_too-many-files': 'The graph is too large to group here. A project manager of this workspace can save a grouping first. Meanwhile, Dependencies shows this snapshot.',
  'reason_reanalyze-too-soon': 'This view was just analysed; wait a few seconds before analysing again.',
  reason_other: 'This view has no data ({reason}).',
  analyze: 'Analyze again', analyzeHelp: 'Read the source of this snapshot again and replace the stored result (owners and maintainers).', analyzed: 'Analysed again.',
  staticPill: 'STATIC ANALYSIS', staticHelp: 'Inferred by static analysis of the source at commit {hash}: what the code can do, not what runs in production. Environment files and credentials are never read.',
  emptyTitle: 'Nothing to draw', useDeps: 'Open Dependencies',
  focus: 'Focus', focusAll: 'All components', snapshot: 'Snapshot', branch: 'Branch',
  ariaC2: 'Container diagram (C2) of {name}', ariaC3: 'Component diagram (C3) of {name}', ariaFiles: 'Files of the component {name}',
  countsC2: '{elements} elements · {relations} relationships', countsC3: '{components} components · {relations} relationships', countsFiles: '{files} files · {edges} imports',
  inspectorShow: 'Show details', inspectorHide: 'Hide details', context: 'Context', contextHelp: 'Show the containers, data stores and external systems around the components',
  exitPresent: 'Exit presentation (Esc)', presenting: 'Presentation mode',
  levelC2: 'Container diagram (C2)', levelC3: 'Component diagram (C3): {name}', levelFiles: 'Files and dependencies: {name}',
  factProject: 'Project {name}', factSnapshot: 'Snapshot {hash}', factVersion: 'Analysis {version}', factDemo: 'Source: demo data (hand-made)', factAnalysis: 'Source: ArchTime analysis', factDegraded: 'Source: ArchTime analysis, partial', factExported: 'Exported {date}',
  demoNote: 'Hand-made for the prototype; not a result of ArchTime\'s analysis.',
  importType: 'Static import', importDetection: 'TypeScript import statement, line {line}', typeOnlyNote: 'Imports only types: no call at run time.',
  flows: 'Feature Flow',
}, {
  project: 'Dự án', architecture: 'Kiến trúc', containers: 'Container', components: 'Thành phần', files: 'Tệp & Phụ thuộc', breadcrumb: 'Vị trí hiện tại', inspector: 'Chi tiết',
  k_person: 'Người', 'k_web-app': 'Container', k_api: 'Container', k_worker: 'Container', k_datastore: 'Container: Kho dữ liệu', k_external: 'Hệ thống ngoài', k_component: 'Thành phần', k_file: 'Tệp',
  c2Subtitle: '[Hệ thống phần mềm] Container: các ứng dụng và kho dữ liệu tạo nên hệ thống',
  c3Subtitle: '[Container] Các thành phần bên trong',
  filesSubtitle: '[Thành phần] Các tệp và import qua lại với thành phần khác',
  demo: 'DỮ LIỆU DEMO', demoHelp: 'Dựng tay cho bản prototype từ chính repository ArchTime tại commit {hash}: tệp, dòng, route và import được đọc từ commit đó; các ô và cách nhóm do người chọn. Không phải kết quả phân tích của ArchTime.',
  degraded: 'Một phần góc nhìn này không đọc được; mục giới hạn cho biết phần nào.',
  loading: 'Đang tải góc nhìn C4…', retry: 'Thử lại', failed: 'Không tải được góc nhìn C4',
  analyzingTitle: 'Đang đọc mã nguồn của snapshot…', analyzingHelp: 'Lần đầu mở một snapshot, hệ thống đọc mã nguồn tại commit của snapshot; việc này mất từ vài giây đến vài phút. Kết quả được lưu lại và dùng lại.',
  analyzingLong: 'Phân tích vẫn đang chạy trên server. Hãy kiểm tra lại sau ít phút.', checkAgain: 'Kiểm tra lại',
  unavailableTitle: 'Chưa có góc nhìn C4 cho snapshot này',
  'reason_not-built': 'Chưa có container ứng dụng để mở sơ đồ thành phần.',
  'reason_container-not-found': 'Không tìm thấy container trong snapshot này.',
  'reason_component-not-found': 'Thành phần này không còn thuộc container đã chọn.',
  'reason_no-dependency-graph': 'Snapshot này chưa có đồ thị phụ thuộc.',
  'reason_no-groups': 'Chưa nhóm được tệp nào trong container này. Xem các tệp chưa gán ở mục Phụ thuộc.',
  'reason_too-many-files': 'Đồ thị quá lớn để nhóm trong bộ nhớ. Hãy lưu cách nhóm trước.',
  paths: 'Đường đi', pathsHelp: 'Tìm đường giữa hai phần tử, hoặc phần tử dùng gì và được ai dùng (phụ thuộc tĩnh, không phải thứ tự thực thi)', pathFocus: 'Chỉ đường {n}', pathContext: 'Quanh đường đi', pathContextHelp: 'Vẽ thêm các quan hệ khác của các thành phần trên đường và ngữ cảnh của chúng (đường đi vẫn được tô sáng)',
  largestGroups: '{shown}/{total} nhóm nhiều tệp nhất', memberFiles: 'Chỉ tệp của thành phần ({n})', allFilesN: 'Tất cả tệp, kể cả tệp liên quan ({n})',
  featureGrouping: 'Tên chức năng và import', graphGrouping: 'Louvain trong container',
  signalStats: '{n}/{total} tệp có từ khóa đầu xuất hiện ở ít nhất ba thư mục. Từ khóa đầu phổ biến nhất có trong {top} tệp.',
  signalUse: 'Đã dùng gợi ý API cho {n} tệp và giữ nguyên {folders} thư mục có liên kết chặt.',
  proposed: 'Tự suy luận · chưa lưu', saved: 'Cách nhóm đã lưu', confirmed: 'Người dùng đã xác nhận', stale: 'Cách nhóm đã cũ',
  coverage: 'Đã nhóm {assigned}/{files} tệp · {shared} dùng chung', unassigned: 'Tệp chưa gán ({n})',
  'reason_no-demo-components': 'Bản demo chỉ có thành phần cho Backend API.',
  'reason_no-snapshot': 'Chưa có snapshot nào được mine. Hãy quét và mine repository trước.',
  'reason_snapshot-not-found': 'Snapshot này không thuộc không gian làm việc này hoặc không còn tồn tại.',
  'reason_source-not-available': 'Bản clone của repository không có trên server và snapshot này chưa từng được phân tích. Hãy chạy quét hoặc mine để tải repository, rồi mở lại góc nhìn này.',
  'reason_commit-not-in-clone': 'Commit của snapshot không có trong bản clone trên server (có thể đã bị viết lại lịch sử hoặc chưa được tải về).',
  'reason_no-manifest': 'Không tìm thấy manifest gói (package.json) tại commit này nên không xác định được ứng dụng nào. Hệ thống không đoán.',
  'reason_no-application-container': 'Không nhận ra ứng dụng web, API hay tiến trình nền nào tại commit này. Thư viện, công cụ và test không phải là container.',
  'reason_mining-in-progress': 'Repository đang được quét hoặc mine; hãy phân tích lại khi xong.',
  'reader_no-snapshot': 'Chưa có snapshot nào được mine. Quản lý dự án của không gian làm việc này sẽ mine repository; góc nhìn này hiện ra khi họ làm xong.',
  'reader_source-not-available': 'Góc nhìn này cần mã nguồn của repository trên server, nhưng snapshot này chưa có. Quản lý dự án của không gian làm việc này có thể tải lại bằng một lần quét. Trong lúc chờ, mục Phụ thuộc vẫn hiển thị snapshot này.',
  'reader_too-many-files': 'Đồ thị quá lớn để nhóm ở đây. Quản lý dự án của không gian làm việc này có thể lưu một cách nhóm trước. Trong lúc chờ, mục Phụ thuộc vẫn hiển thị snapshot này.',
  'reason_reanalyze-too-soon': 'Góc nhìn này vừa được phân tích; hãy chờ vài giây rồi phân tích lại.',
  reason_other: 'Góc nhìn này chưa có dữ liệu ({reason}).',
  analyze: 'Phân tích lại', analyzeHelp: 'Đọc lại mã nguồn của snapshot này và thay kết quả đã lưu (chủ dự án và người bảo trì).', analyzed: 'Đã phân tích lại.',
  staticPill: 'PHÂN TÍCH TĨNH', staticHelp: 'Suy ra bằng phân tích tĩnh mã nguồn tại commit {hash}: cho biết mã có thể làm gì, không phải điều thực sự chạy trên production. Không đọc tệp môi trường hay thông tin xác thực.',
  emptyTitle: 'Không có gì để vẽ', useDeps: 'Mở Phụ thuộc',
  focus: 'Tập trung', focusAll: 'Tất cả thành phần', snapshot: 'Snapshot', branch: 'Nhánh',
  ariaC2: 'Sơ đồ container (C2) của {name}', ariaC3: 'Sơ đồ thành phần (C3) của {name}', ariaFiles: 'Các tệp của thành phần {name}',
  countsC2: '{elements} phần tử · {relations} quan hệ', countsC3: '{components} thành phần · {relations} quan hệ', countsFiles: '{files} tệp · {edges} import',
  inspectorShow: 'Hiện chi tiết', inspectorHide: 'Ẩn chi tiết', context: 'Ngữ cảnh', contextHelp: 'Hiện các container, kho dữ liệu và hệ thống ngoài xung quanh các thành phần',
  exitPresent: 'Thoát trình chiếu (Esc)', presenting: 'Chế độ trình chiếu',
  levelC2: 'Sơ đồ container (C2)', levelC3: 'Sơ đồ thành phần (C3): {name}', levelFiles: 'Tệp và phụ thuộc: {name}',
  factProject: 'Dự án {name}', factSnapshot: 'Snapshot {hash}', factVersion: 'Phân tích {version}', factDemo: 'Nguồn: dữ liệu demo (dựng tay)', factAnalysis: 'Nguồn: phân tích của ArchTime', factDegraded: 'Nguồn: phân tích của ArchTime, thiếu một phần', factExported: 'Xuất ngày {date}',
  demoNote: 'Dựng tay cho bản prototype; không phải kết quả phân tích của ArchTime.',
  importType: 'Import tĩnh', importDetection: 'Câu lệnh import TypeScript, dòng {line}', typeOnlyNote: 'Chỉ import kiểu: không phải lời gọi khi chạy.',
  flows: 'Luồng chức năng',
});

export type C4Level = 'containers' | 'components' | 'files' | 'flows';
/** `path`: the Path Explorer's query (readPathQuery), kept in the address with the view. `entry`: the Feature Flow's
 * endpoint (its id, or a route's locator from the C3 Interface). */
export interface C4Place { via?: string; proof?: string; mode?: 'screens'; screen?: string; action?: string; level: C4Level; container?: string; component?: string; focus?: string; path?: string; entry?: string }
/** The most other containers whose components a C3 path search loads (the others are named as not searched). */
const ACROSS_LIMIT = 8;
/** The longest path the Path Explorer lists. */
const PATH_MAX_HOPS = 8;

interface Props {
  source: ArchitectureC4DataSource | null;
  projectId: string;
  projectName: string;
  place: C4Place;
  onPlace: (next: C4Place) => void;
  /** Leaves the C4 views for the Dependencies view (real workspaces). */
  onDependencies?: () => void;
  exportBase: string;
  /** Presentation mode: the page hides its own header; this view keeps only the drawing, the legend and the DEMO pill. */
  presenting: boolean;
  onPresent: (on: boolean) => void;
  /** The snapshot chosen on the page (none: the default snapshot of the Architecture Map). */
  snapshotId?: string;
  /** The person may analyse again (owners and maintainers; the server checks it too). */
  canAnalyze?: boolean;
  /** Known to only read this workspace: why a view is empty names who can fix it, not a scan they cannot run. */
  readOnly?: boolean;
  tourFocus?: C4Selection;
}

type Loaded<T> = C4Result<T> | { status: 'loading' };
const hasData = <T,>(r: Loaded<T> | undefined): r is { status: 'ready' | 'demo' | 'degraded'; data: T } => !!r && (r.status === 'ready' || r.status === 'demo' || r.status === 'degraded');

/** Loads `run` again whenever `key` changes; a newer request aborts the older one. */
function useLoad<T>(key: string | null, run: (signal: AbortSignal) => Promise<C4Result<T>>, reloads: number): Loaded<T> | undefined {
  const [state, setState] = useState<{ key: string; value: Loaded<T> } | null>(null);
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    setState({ key, value: { status: 'loading' } });
    run(controller.signal)
      .then(value => { if (!controller.signal.aborted) setState({ key, value }); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({ key, value: { status: 'error', message: error instanceof Error ? error.message : String(error) } }); });
    return () => controller.abort();
    // `run` is rebuilt every render; `key` says when the request changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloads]);
  return key && state?.key === key ? state.value : key ? { status: 'loading' } : undefined;
}

const dashedRel = (r: C4Relationship) => r.id.startsWith('service:') || r.id.includes(':ctx:') && /:(gRPC|ClientProxy\.\w+)$/.test(r.id) || r.basis === 'DEMO' || r.basis === 'UNKNOWN' || r.basis === 'AMBIGUOUS' || r.metrics.some(x => x.key === 'runtimeImports' && x.value === 0);

export default function C4Explorer({ tourFocus, source, projectId, projectName, place, onPlace:changePlace, onDependencies, exportBase, presenting, onPresent, snapshotId, canAnalyze, readOnly = false }: Props) {
  const m = useMessages(MSG);
  const palettes = useThemeDefinition().diagram;
  const onPlace=useCallback((next:C4Place)=>changePlace(place.via && place.level!=='containers' && !next.via
    ? {...next,via:place.via,proof:place.proof}:next),[changePlace,place.level,place.via,place.proof]);
  const [dark, setDarkState] = useState(() => readDiagramTheme() === 'dark');
  const setDark = (on: boolean) => { setDarkState(on); writeDiagramTheme(on ? 'dark' : 'light'); };
  const theme = palettes[dark ? 'dark' : 'light'];
  // The Inspector can fold away to give the drawing the width; the choice is kept in this browser.
  const [inspector, setInspectorState] = useState(() => { if(tourFocus)return true; try { return localStorage.getItem('archtime.c4.inspector') !== 'closed'; } catch { return true; } });
  const setInspector = (open: boolean) => { setInspectorState(open); try { localStorage.setItem('archtime.c4.inspector', open ? 'open' : 'closed'); } catch { /* this page only */ } };
  const [context, setContext] = useState(true);
  // Drawing one path: only its boxes and lines, unless asked for what is around them (a switch of its own).
  const [pathContext, setPathContext] = useState(false);

  // Presentation mode asks the browser for full screen; leaving full screen (Esc) leaves the mode too.
  const enteredFullscreen = useRef(false);
  const present = useCallback((on: boolean) => {
    onPresent(on);
    if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().then(() => { enteredFullscreen.current = true; }).catch(() => { /* not allowed here: the mode still hides the chrome */ });
    } else if (!on && enteredFullscreen.current && document.fullscreenElement) {
      enteredFullscreen.current = false;
      void document.exitFullscreen().catch(() => {});
    }
  }, [onPresent]);
  useEffect(() => {
    if (!presenting) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.fullscreenElement) present(false); };
    const onFull = () => { if (!document.fullscreenElement && enteredFullscreen.current) { enteredFullscreen.current = false; onPresent(false); } };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFull);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFull); };
  }, [presenting, present, onPresent]);
  const [reloads, setReloads] = useState(0);
  const [selected, setSelected] = useState<C4Selection>(null);
  const placeKey = `${place.level}|${place.container ?? ''}|${place.component ?? ''}|${place.focus ?? '@default'}`;
  useEffect(() => {
    setSelected(tourFocus ?? (place.level==='containers' && place.via ? {type:'edge',id:place.via}:place.level==='files' && place.focus && !place.focus.startsWith('@') ? {type:'node',id:place.focus}:place.level === 'components' && place.component ? { type:'node', id:place.component } : null));
  }, [placeKey, place.level, place.component,tourFocus,place.via,place.focus]);
  useEffect(()=>{if(place.via&&place.level==='containers')setInspectorState(true)},[place.via,place.level]);

  // Every request names the project and the snapshot, so an answer for another one is never shown (stale responses).
  const srcKey = source ? `${source.kind}:${projectId}:${snapshotId ?? 'default'}` : null;
  const loadedContainers = useLoad<ContainerView>(srcKey && `${srcKey}:c2`, s => source!.getContainers(projectId, snapshotId, s), reloads);
  // The server names things with codes; the page says them in the reader's language.
  const containers = useMemo((): Loaded<ContainerView> | undefined => hasData(loadedContainers)
    ? { ...loadedContainers, data: localizeContainerView(loadedContainers.data, m.language) } : loadedContainers, [loadedContainers, m.language]);
  const analysedSnapshot = hasData(loadedContainers) ? loadedContainers.data.analysis?.snapshotId ?? snapshotId : snapshotId;
  const pinnedKey = srcKey && hasData(containers) ? srcKey + ':' + (analysedSnapshot ?? 'sample') : null;
  const componentsKey = pinnedKey && place.level !== 'containers' && place.level !== 'flows' && place.container ? `${pinnedKey}:c3:${place.container}` : null;
  const loadedComponents = useLoad<ComponentView>(componentsKey, s => source!.getComponents(projectId, place.container!, analysedSnapshot, s), reloads);
  const components = useMemo(() => hasData(loadedComponents)
    ? { ...loadedComponents, data: localizeComponentView(loadedComponents.data, m.language) } : loadedComponents, [loadedComponents, m.language]);
  const vi = m.language === 'vi';
  const [responsibilities, setResponsibilities] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const canDescribe = place.level === 'components' && !!source?.getResponsibilities && hasData(components);
  const details = useLoad<ResponsibilityView>(canDescribe && responsibilities ? componentsKey + ':responsibilities' : null,
    signal => source!.getResponsibilities!(projectId,place.container!,analysedSnapshot,signal),reloads+attempt);
  const report = hasData(details) && details.data.containerId === place.container
    && (!analysedSnapshot || details.data.snapshotId === analysedSnapshot) ? details.data : undefined;
  const profiles = useMemo(()=>new Map(report?.profiles.map(p=>[p.id,p])),[report]);
  const lookup = useMemo(() => {
    if (!report || !hasData(components)) return [];
    return components.data.components.map(c => {
      const p = profiles.get(c.id);
      const summary = p ? caption(p,vi) : '';
      return {value:c.id, label:c.name, summary, terms: [c.name, c.responsibility, ...(p?describe(p,vi):[]),
        ...(p?.topics ?? []), ...(p?.signals.map(s=>s.name+' '+(s.detail??'')) ?? [])].join(' ').toLowerCase()};
    });
  },[components, profiles, report, vi]);
  const overview = useMemo(() => hasData(components) && place.level === 'components' ? overviewIds(components.data) : undefined, [components, place.level]);
  const filesKey = pinnedKey && hasData(components) && place.level === 'files' && place.container && place.component ? `${pinnedKey}:files:${place.container}:${place.component}` : null;
  const loadedFiles = useLoad<FileView>(filesKey, s => source!.getComponentFiles(projectId, place.container!, place.component!, analysedSnapshot, s), reloads);
  // Large drawings open on a reversible filter: the largest groups (C3), a component's own files (its files).
  const focusId = place.focus ?? (overview ? '@largest' : place.level === 'files' && hasData(loadedFiles) ? defaultFileFocus(loadedFiles.data) : '');
  const files = useMemo(() => hasData(loadedFiles)
    ? { ...loadedFiles, data: focusFiles(loadedFiles.data, focusId) } : loadedFiles, [loadedFiles, focusId]);
  const noComponents = place.level !== 'containers' && !place.container && hasData(containers) && !containers.data.elements.some(e => e.drillable);

  // Path Explorer (C2, C3): its query lives in the address; at C3 it can join the components of the other containers.
  const pathQuery = useMemo(() => place.level === 'files' ? null : readPathQuery(place.path), [place.level, place.path]);
  const [healthOn,setHealthOn] = useState(false);
  const [issue,chooseIssue] = useState<string>();
  const canCheck = place.level==='components' && !!source?.getHealth && !!analysedSnapshot && hasData(components);
  const checking = canCheck && healthOn && !pathQuery;
  const check = useLoad<HealthView>(checking?componentsKey+':health':null,
    s=>source!.getHealth!(projectId,place.container!,analysedSnapshot,s),reloads);
  useEffect(()=>chooseIssue(undefined),[componentsKey,placeKey,checking,reloads]);
  const health = useMemo(()=>{
    if (!hasData(check) || !hasData(components)) return;
    const h = check.data;
    const v = components.data;
    if (h.snapshotId!==analysedSnapshot || h.containerId!==place.container || h.components.length!==v.components.length) return;
    const groups = new Map(v.components.map(c=>[c.id,c.members]));
    if (h.components.every(c=>{
      const paths = groups.get(c.id);
      return paths?.length===c.files.length && paths.every((p,i)=>p.path===c.files[i]);
    })) return h;
  },[check,components,analysedSnapshot,place.container]);
  const marked = useMemo(()=>{
    if (!health || !issue) return;
    if (issue.startsWith('node:')) return {nodes:[issue.slice(5)],edges:[]};
    if (issue.startsWith('cycle')) return health.cycles[Number(issue.slice(5))];
    return health.findings.find(f=>f.id===issue);
  },[health,issue]);
  const healthLit = useMemo(()=>marked?{nodes:new Set(marked.nodes),edges:new Set(marked.edges)}:null,[marked]);
  const acrossAll = useMemo(() => pathQuery?.across && place.level === 'components' && hasData(loadedContainers)
    ? loadedContainers.data.elements.filter(e => e.drillable && e.id !== place.container).map(e => e.id) : [], [pathQuery?.across, place.level, place.container, loadedContainers]);
  const acrossIds = useMemo(() => acrossAll.slice(0, ACROSS_LIMIT), [acrossAll]);
  const acrossKey = componentsKey && acrossIds.length ? `${pinnedKey}:across:${acrossIds.join(',')}` : null;
  // A container whose components could not be loaded is named, never dropped without a word.
  const loadedAcross = useLoad<{ views: ComponentView[]; failed: string[] }>(acrossKey, async s => {
    const results = await Promise.all(acrossIds.map(id => source!.getComponents(projectId, id, analysedSnapshot, s)));
    const ok = (r: (typeof results)[number]) => r.status === 'ready' || r.status === 'degraded' || r.status === 'demo';
    return { status: 'ready', data: { views: results.flatMap(r => ok(r) && 'data' in r ? [r.data] : []), failed: acrossIds.filter((_, i) => !ok(results[i])) } };
  }, reloads);
  const pathGraph = useMemo((): PathGraph | null => {
    if (!pathQuery || !hasData(loadedContainers)) return null;
    if (place.level === 'containers') return containerGraph(loadedContainers.data);
    if (place.level === 'components' && hasData(loadedComponents)) return componentGraph([loadedComponents.data, ...(pathQuery.across && hasData(loadedAcross) ? loadedAcross.data.views : [])], loadedContainers.data);
    return null;
  }, [pathQuery, place.level, loadedContainers, loadedComponents, loadedAcross]);
  // What the search covered at C3: the containers whose components are in, and those left out (not loaded yet, failed, past the limit).
  const pathScope = useMemo((): PathScope | undefined => {
    if (place.level !== 'components' || !pathQuery || !hasData(loadedContainers)) return undefined;
    const name = (id: string) => loadedContainers.data.elements.find(e => e.id === id)?.name ?? id;
    const eligible = 1 + loadedContainers.data.elements.filter(e => e.drillable && e.id !== place.container).length;
    const partial = (pathGraph?.partial ?? []).map(name);
    // Other containers left out by choice: the search is said to cover this container only, not to be incomplete.
    if (!pathQuery.across) return { eligible, loaded: 1, failed: [], limited: [], partial: [], loading: false, across: false };
    const loading = !!acrossKey && (!loadedAcross || loadedAcross.status === 'loading');
    const failed = hasData(loadedAcross) ? loadedAcross.data.failed : loading ? [] : acrossIds;
    return { eligible, loaded: 1 + (hasData(loadedAcross) ? loadedAcross.data.views.length : 0), failed: failed.map(name), limited: acrossAll.slice(ACROSS_LIMIT).map(name), partial, loading, across: true };
  }, [place.level, place.container, pathQuery, loadedContainers, acrossKey, acrossIds, acrossAll, loadedAcross, pathGraph]);
  const pathOutcome = useMemo((): (PathOutcome & { edges?: PathEdge[] }) | null => {
    if (!pathGraph || !pathQuery?.from || !pathGraph.nodes.has(pathQuery.from)) return null;
    if (pathQuery.mode === 'route') return pathQuery.to && pathGraph.nodes.has(pathQuery.to) ? { mode: 'route', result: findPaths(pathGraph, pathQuery.from, pathQuery.to, pathQuery.kinds, { maxHops: PATH_MAX_HOPS }) } : null;
    const r = reachFrom(pathGraph, pathQuery.from, pathQuery.mode, pathQuery.kinds);
    return { mode: 'reach', nodes: r.nodes, edges: pathGraph.edges.filter(e => r.edges.has(e.id)) };
  }, [pathGraph, pathQuery]);
  const setPath = (q: PathQuery | null) => onPlace({ ...place, path: q ? writePathQuery(q) : undefined, ...(q || !place.focus?.startsWith('@path') ? {} : { focus: undefined }) });

  // Analyse again (owners and maintainers): the stored result is replaced, then read again.
  const [analysis, setAnalysis] = useState<{ running: boolean; note?: string }>({ running: false });
  const analyzeAgain = async () => {
    if (!source?.analyze) return;
    setAnalysis({ running: true });
    try {
      const result = await source.analyze(projectId, analysedSnapshot);
      if (result.status === 'ready' || result.status === 'degraded' || result.status === 'empty') { setAnalysis({ running: false, note: m('analyzed') }); setReloads(n => n + 1); }
      else if (result.status === 'unavailable') setAnalysis({ running: false, note: reasonText(result.reason) });
      else if (result.status === 'error') setAnalysis({ running: false, note: result.message });
      else setAnalysis({ running: false, note: m('analyzingLong') });
    } catch (error) {
      setAnalysis({ running: false, note: error instanceof Error ? error.message : String(error) });
    }
  };
  const KNOWN_REASONS = ['not-built', 'no-dependency-graph', 'too-many-files', 'no-groups', 'container-not-found', 'component-not-found', 'no-demo-components', 'no-snapshot', 'snapshot-not-found', 'source-not-available', 'commit-not-in-clone', 'no-manifest', 'no-application-container', 'mining-in-progress', 'reanalyze-too-soon'] as const;
  function reasonText(reason: string) {
    const reader = readerReason(reason, readOnly);
    if (reader) return m(`reader_${reader}`);
    return (KNOWN_REASONS as readonly string[]).includes(reason) ? m(`reason_${reason as typeof KNOWN_REASONS[number]}`) : m('reason_other', { reason });
  }

  const words: KindWords = { person: m('k_person'), 'web-app': m('k_web-app'), api: m('k_api'), worker: m('k_worker'), datastore: m('k_datastore'), external: m('k_external'), component: m('k_component'), file: m('k_file') };
  const current: Loaded<unknown> | undefined = place.level === 'containers' || place.level === 'flows' || !hasData(containers) ? containers
    : noComponents ? { status: 'unavailable', reason: 'not-built' }
    : !hasData(components) ? components
    : !components.data.components.length ? { status: 'empty', reason: 'no-groups' }
    : place.level === 'components' ? components : files;

  // The drawing of the level shown, with what the canvas needs to colour and badge it.
  const drawn = useMemo(() => {
    if (place.level === 'containers' && hasData(containers)) {
      const v = containers.data;
      return {
        layout: layoutContainers(v, words, m('c2Subtitle')),
        nodes: new Map<string, NodeMeta>(v.elements.map(e => [e.id, { basis: e.basis, drillable: e.drillable }])),
        edges: new Map<string, EdgeMeta>(v.relationships.map(r => [r.id, { basis: r.basis, dashed: dashedRel(r) }])),
        aria: m('ariaC2', { name: v.system.name }), counts: m('countsC2', { elements: v.elements.length, relations: v.relationships.length }),
        title: v.system.name, provenance: v.provenance, limitations: v.limitations,
      };
    }
    if (place.level === 'components' && hasData(components) && components.data.components.length) {
      const v = components.data;
      const focus = v.focus.find(f => f.id === focusId);
      const center = (!v.focus.length || place.component === focusId) && v.components.find(c => c.id === focusId);
      const onPath = focusId.startsWith('@path:') && pathOutcome?.mode === 'route' ? pathOutcome.result.routes[Number(focusId.slice(6))] : undefined;
      const placed = onPath && pathGraph ? pathOnView(onPath, pathGraph, v) : undefined;
      const pathIds = placed?.components;
      // One path drawn: its boxes and the lines of its steps only, unless the context around it is asked for.
      const pathOnly = !!pathIds?.length && !pathContext;
      const pathLines = new Set([...placed?.steps.values() ?? []].map(s => s.id));
      const relationships = marked ? v.relationships : pathOnly ? v.relationships.filter(r => pathLines.has(r.id))
        : center ? v.relationships.filter(r => r.source === center.id || r.target === center.id) : v.relationships;
      // Around the path: its components with the components and context they are linked to, as when one component is focused.
      const around = (keep: string[]) => [...new Set([...keep, ...relationships.filter(r => keep.includes(r.source) || keep.includes(r.target)).flatMap(r => [r.source, r.target])])];
      const ids = marked ? (issue?.startsWith('node:') ? around(marked.nodes) : marked.nodes) : pathIds?.length ? (pathOnly ? pathIds : around(pathIds)) : center ? around([center.id]) : focusId === '@largest' ? overview : focus?.componentIds;
      // Only the optional diagram caption changes. Preserve the saved description and group identities.
      const cards = v.components.map(c=>{
        const p = profiles.get(c.id);
        if (!p || p.basis === 'UNKNOWN' || v.mapping?.stale || (v.mapping?.source === 'saved' && c.responsibility.trim())) return c;
        return { ...c, responsibility:(vi?'Suy luận · ':'Inferred · ')+caption(p,vi) };
      });
      const layout = layoutComponents({ ...v, components:cards, relationships }, words, m('c3Subtitle'), ids, pathOnly || context);
      return {
        layout,
        nodes: new Map<string, NodeMeta>([...v.components.map(c => [c.id, { basis: c.basis, drillable: true, health: health && healthBadge(health,c.id) }] as const), ...v.neighbors.map(n => [n.id, { basis: n.basis }] as const)]),
        edges: new Map<string, EdgeMeta>(v.relationships.map(r => [r.id, { basis: r.basis, dashed: dashedRel(r) }])),
        // A dense drawing names the imports between its own components only on the line selected (the Inspector has them all).
        quiet: layout.edges.length > 12 ? new Set(layout.edges.filter(e => v.components.some(c => c.id === e.source) && v.components.some(c => c.id === e.target)).map(e => e.id)) : undefined,
        aria: m('ariaC3', { name: v.container.name }), counts: m('countsC3', { components: layout.nodes.filter(n => n.kind === 'component').length, relations: layout.edges.length }),
        title: v.container.name, provenance: v.provenance, limitations: v.limitations,
      };
    }
    if (place.level === 'files' && hasData(files) && hasData(components)) {
      const v = files.data;
      const nameOf = (id: string) => components.data.components.find(c => c.id === id)?.name ?? id;
      return {
        layout: layoutFiles(v, words, m('filesSubtitle'), nameOf),
        nodes: new Map<string, NodeMeta>(v.files.map(f => [f.path, { basis: 'FACT', member: f.member }])),
        edges: new Map<string, EdgeMeta>(v.edges.map((e, i) => [`f${i}`, { basis: 'FACT', dashed: e.typeOnly }])),
        aria: m('ariaFiles', { name: v.component.name }), counts: m('countsFiles', { files: v.files.length, edges: v.edges.length }),
        title: v.component.name, provenance: { ...v.provenance, notes: components.data.provenance.notes }, limitations: v.limitations.map(l => limitationText(l, m.language)),
      };
    }
    return null;
    // `words` and `m` follow the language, which `m.language` stands for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place.level, place.component, focusId, overview, containers, components, files, context, m.language, pathOutcome, pathGraph, pathContext, profiles, vi, marked, health, issue]);

  // Where a path is on the diagram shown: its boxes, and the line of each step, said to be the step itself or a broader
  // line between the same two boxes (an aggregate, whose own count is given, never the step's).
  const placePath = useCallback((path: { nodes: string[]; edges: PathEdge[] }) => {
    if (!pathGraph || !drawn) return { nodes: new Set<string>(), steps: new Map<string, DrawnStep>() };
    const shown = new Set(drawn.layout.edges.map(e => e.id)), boxes = new Set(drawn.layout.nodes.map(n => n.id));
    if (place.level === 'containers' && hasData(containers)) {
      const rels = containers.data.relationships;
      return {
        nodes: new Set(path.nodes.filter(k => boxes.has(k))),
        steps: new Map(path.edges.flatMap(e => { const r = rels.find(x => x.id === e.relId); return r && shown.has(r.id) ? [[e.id, { id: r.id, exact: true, label: r.label, count: e.count }] as const] : []; })),
      };
    }
    if (place.level !== 'components' || !hasData(components)) return { nodes: new Set<string>(), steps: new Map<string, DrawnStep>() };
    const p = pathOnView(path, pathGraph, components.data);
    return { nodes: new Set([...p.components, ...p.neighbors].filter(id => boxes.has(id))), steps: new Map([...p.steps].filter(([, s]) => shown.has(s.id))) };
  }, [pathGraph, drawn, place.level, containers, components]);
  // A step's evidence, a page at a time (stable, so a step's list is not asked for again at each drawing).
  const stepEvidence = useCallback((relId: string, signal: AbortSignal, query?: EvidenceQuery) => source
    ? source.getRelationshipEvidence(projectId, relId, analysedSnapshot, signal, query ?? { limit: 3 })
    : Promise.resolve<C4Result<RelationshipEvidence[]>>({ status: 'unavailable', reason: 'no-source' }), [source, projectId, analysedSnapshot]);
  const drawnEdge = useCallback((e: PathEdge): DrawnStep | undefined => placePath({ nodes: [e.source, e.target], edges: [e] }).steps.get(e.id), [placePath]);
  const pathLit = useMemo((): Lit | null => {
    if (!pathOutcome) return null;
    // A path drawn alone lights that path only; otherwise every path found (or everything reached).
    const focused = focusId.startsWith('@path:') && pathOutcome.mode === 'route' ? pathOutcome.result.routes[Number(focusId.slice(6))] : undefined;
    const routes = pathOutcome.mode === 'route' ? (focused ? [focused] : pathOutcome.result.routes) : [{ nodes: [pathQuery!.from!, ...pathOutcome.nodes.map(n => n.key)], edges: pathOutcome.edges ?? [] }];
    // Nothing found: the drawing is left as it is rather than all dimmed.
    if (pathOutcome.mode === 'route' && !routes.length) return null;
    const placed = routes.map(placePath);
    return { nodes: new Set(placed.flatMap(p => [...p.nodes])), edges: new Set(placed.flatMap(p => [...p.steps.values()].map(s => s.id))) };
  }, [pathOutcome, pathQuery, focusId, placePath]);
  const pathName = useCallback((key: string) => {
    const n = pathGraph?.nodes.get(key);
    if (!n) return key;
    const element = (id: string) => (hasData(containers) ? containers.data.elements.find(e => e.id === id)?.name : undefined) ?? id;
    if (n.kind !== 'component') return element(n.id);
    return n.container === place.container ? n.name : `${n.name} · ${element(n.container!)}`;
  }, [pathGraph, containers, place.container]);

  // Evidence of the selected relationship, asked for when it is selected.
  const relKey = selected?.type === 'edge' && place.level !== 'files' && pinnedKey ? `${pinnedKey}:ev:${selected.id}` : null;
  const loadedEvidence = useLoad<RelationshipEvidence[]>(relKey, s => source!.getRelationshipEvidence(projectId, selected!.id, analysedSnapshot, s,place.level==='containers'?{limit:2000}:undefined), reloads);
  const evidence = useMemo((): Loaded<RelationshipEvidence[]> | undefined => hasData(loadedEvidence)
    ? { ...loadedEvidence, data: localizeEvidence(loadedEvidence.data, m.language) } : loadedEvidence, [loadedEvidence, m.language]);


  const root=hasData(loadedContainers)?loadedContainers.data:undefined;
  const choices=useMemo(()=>root?connections(root):[],[root]);
  const journeyEnabled=!tourFocus&&!presenting&&!pathQuery&&!checking;
  const connection=journeyEnabled && inspector && place.level==='containers' && selected?.type==='edge'
    ? root?.relationships.find(r=>r.id===selected.id):undefined;
  // Keep the connection available when moving between its two component views.
  const trail = place.level==='containers' ? connection : root?.relationships.find(r=>r.id===place.via);
  const trailPage=useLoad<RelationshipEvidence[]>(trail && place.level!=='containers' && pinnedKey ? pinnedKey+':trail:'+trail.id:null,
    signal=>source!.getRelationshipEvidence(projectId,trail!.id,analysedSnapshot,signal,{limit:2000}),reloads);
  const steps=hasData(trailPage)?matchedSteps(trailPage.data):[];
  const step=place.proof?steps.find(x=>x.id===place.proof):firstStep(steps);
  const componentKeyFor=(id?:string)=>id&&root?.elements.some(x=>x.id===id&&x.drillable)?pinnedKey+':journey:'+id:null;
  const from=useLoad<ComponentView>(componentKeyFor(trail?.source),s=>source!.getComponents(projectId,trail!.source,analysedSnapshot,s),reloads);
  const to=useLoad<ComponentView>(componentKeyFor(trail?.target),s=>source!.getComponents(projectId,trail!.target,analysedSnapshot,s),reloads);
  const proof=place.via===connection?.id ? place.proof : undefined;
  const [returnFlow,setReturnFlow]=useState<{key:string|null;place:C4Place}>();
  const previousFlow=returnFlow && returnFlow.key===pinnedKey && returnFlow.place.via===place.via && returnFlow.place.proof===place.proof && (place.level==='components'||place.level==='files') ? returnFlow.place:undefined;
  const activeJourney=place.via && choices.find(x=>x.value===place.via);
  const chooseConnection=(id:string)=>{
    setReturnFlow(undefined);
    setInspector(true);
    setSelected({type:'edge',id});
    onPlace({level:'containers',via:id});
  };

  // The Components tab opened without a container: show the first container that has components.
  useEffect(() => {
    if (place.level === 'components' && !place.container && hasData(containers)) {
      const first = containers.data.elements.find(e => e.drillable);
      if (first) onPlace({ level: 'components', container: first.id });
    }
  }, [place.level, place.container, containers, onPlace]);

  const flowPlace = useCallback((next: { container?: string; entry?: string; screen?: string; action?: string }) => onPlace({ level: 'flows', container: next.container, entry: next.entry, mode: place.mode, screen: next.screen, action: next.action }), [onPlace, place.mode]);
  const open = (id: string) => {
    if (place.level === 'containers') onPlace({ level: 'components', container: id });
    else if (place.level === 'components' && hasData(components) && components.data.components.some(c => c.id === id)) onPlace({ level: 'files', container: place.container, component: id });
  };

  const target = useMemo((): InspectorTarget | null => {
    if (!drawn) return null;
    const view: InspectorTarget = { type: 'view', title: drawn.title, provenance: drawn.provenance, limitations: drawn.limitations, counts: drawn.counts };
    if (!selected) return view;
    // A page of a relationship's evidence (or of a container's unplaced calls), filtered and searched by the source.
    const pageOf = (id: string): EvidenceLoader => async q => {
      const r = await source!.getRelationshipEvidence(projectId, id, analysedSnapshot, undefined, q);
      return r.status === 'ready' || r.status === 'degraded' || r.status === 'demo' ? { ...r, data: localizeEvidence(r.data, m.language) } : r;
    };
    const rowsFor = (id: string, rels: C4Relationship[], name: (id: string) => string): RelationRow[] => rels.filter(r => r.source === id || r.target === id)
      .map(r => ({ rel: r, direction: r.source === id ? 'out' : 'in', other: r.source === id ? r.target : r.source, otherName: name(r.source === id ? r.target : r.source) }));
    if (place.level === 'containers' && hasData(containers)) {
      const v = containers.data;
      const name = (id: string) => v.elements.find(e => e.id === id)?.name ?? id;
      if (selected.type === 'node') {
        const e = v.elements.find(x => x.id === selected.id);
        const calls = v.unplacedCalls?.find(u => u.client === selected.id);
        const unplaced = calls && source ? { counts: calls.counts, load: pageOf(calls.evidenceId) } : undefined;
        return e ? { type: 'element', element: e, relations: rowsFor(e.id, v.relationships, name), ...(e.drillable ? { onOpen: () => open(e.id) } : {}), ...(unplaced ? { unplaced } : {}) } : view;
      }
      const r = v.relationships.find(x => x.id === selected.id);
      return r ? { type: 'relationship', rel: r, sourceName: name(r.source), targetName: name(r.target), evidence: evidence?.status === 'loading' || !evidence ? 'loading' : evidence, ...(source ? { loadEvidence: pageOf(r.id) } : {}) } : view;
    }
    if (place.level === 'components' && hasData(components)) {
      const v = components.data;
      const name = (id: string) => v.components.find(c => c.id === id)?.name ?? v.neighbors.find(n => n.id === id)?.name ?? id;
      if (selected.type === 'node') {
        const c = v.components.find(x => x.id === selected.id);
        // Containers a component's calls reach are named as on the container view.
        const containerName = (id: string) => (hasData(containers) ? containers.data.elements.find(e => e.id === id)?.name : undefined) ?? name(id);
        // A route the component declares opens its Feature Flow (an application container's own routes).
        const onFlow = source?.getFlow ? (r: { method: string; path: string; file: string; line: number }) => onPlace({ level: 'flows', container: place.container, entry: entryLocator(r) }) : undefined;
        if (c) return { type: 'component', component: c, profile: profiles.get(c.id), peerName: name,
          openSignal: s => onPlace({ level:'flows', container:place.container, ...(s.screen
            ? {mode:'screens',screen:s.screen,action:s.action} : {entry:s.entry}) }), relations: rowsFor(c.id, v.relationships, name), onOpen: () => open(c.id), nameOf: containerName, ...(onFlow ? { onFlow } : {}) };
        const n = v.neighbors.find(x => x.id === selected.id);
        return n ? { type: 'element', element: n, relations: rowsFor(n.id, v.relationships, name) } : view;
      }
      const r = v.relationships.find(x => x.id === selected.id);
      return r ? { type: 'relationship', rel: r, sourceName: name(r.source), targetName: name(r.target), evidence: evidence?.status === 'loading' || !evidence ? 'loading' : evidence, ...(source ? { loadEvidence: pageOf(r.id) } : {}) } : view;
    }
    if (place.level === 'files' && hasData(files)) {
      const v = files.data;
      const compName = (id: string) => (hasData(components) ? components.data.components.find(c => c.id === id)?.name : undefined) ?? id;
      if (selected.type === 'node') {
        const f = v.files.find(x => x.path === selected.id);
        return f ? { type: 'file', file: f, componentName: compName(f.componentId), imports: v.edges.filter(e => e.from === f.path), importedBy: v.edges.filter(e => e.to === f.path) } : view;
      }
      const e = v.edges[Number(selected.id.slice(1))];
      if (!e) return view;
      // An import between two files is a fact of the source: its one piece of evidence is the import line itself.
      const rel: C4Relationship = { id: selected.id, source: e.from, target: e.to, label: '', type: m('importType'), detection: m('importDetection', { line: e.line }), basis: 'FACT', confidence: 'high', metrics: [], evidenceCount: 1, ...(e.typeOnly ? { note: m('typeOnlyNote') } : {}) };
      const item: RelationshipEvidence = { id: selected.id, kind: 'import', source: { file: e.from, line: e.line }, target: { file: e.to }, status: 'observed', detection: m('importDetection', { line: e.line }), snapshot: v.provenance.snapshot.hash, analysisVersion: v.provenance.analysisVersion };
      return { type: 'relationship', rel, sourceName: e.from.split('/').pop()!, targetName: e.to.split('/').pop()!, evidence: { status: v.provenance.source === 'demo' ? 'demo' : 'ready', data: [item] } };
    }
    return view;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn, selected, evidence, containers, components, files, m.language, source, projectId, analysedSnapshot, profiles]);

  // Breadcrumb: Project › Architecture › Containers › <container> › Components › <component> › Files & Dependencies.
  const containerName = hasData(containers) ? containers.data.elements.find(e => e.id === place.container)?.name ?? place.container : place.container;
  const componentName = hasData(components) ? components.data.components.find(c => c.id === place.component)?.name ?? place.component : place.component;
  const crumbs: { label: string; go?: () => void }[] = [
    { label: projectName },
    { label: m('architecture') },
    { label: m('containers'), go: place.level !== 'containers' ? () => onPlace({ level: 'containers' }) : undefined },
    ...(place.level !== 'containers' && containerName ? [{ label: containerName, go: () => onPlace({ level: 'containers' }) }, { label: m('components'), go: place.level === 'files' ? () => onPlace({ level: 'components', container: place.container }) : undefined }] : []),
    ...(place.level === 'files' && componentName ? [{ label: componentName, go: () => onPlace({ level: 'components', container: place.container }) }, { label: m('files') }] : []),
    ...(place.level === 'flows' ? [{ label: m('flows') }] : []),
  ];
  const provenance = drawn?.provenance ?? (hasData(containers) ? containers.data.provenance : null);
  // Files link to the Git host at the commit the view was read at, never at another snapshot.
  const repo = provenance?.repository;
  const sourceLink: SourceLink | undefined = repo ? (file, line) => sourceUrl(repo.url, repo.commit, file, line) : undefined;
  const isDemo = current?.status === 'demo' || source?.kind === 'demo';
  const isAnalysis = !isDemo && provenance?.source === 'analysis';

  const focusOptions = hasData(components) && place.level === 'components'
    ? [...(focusId.startsWith('@path:') ? [{ value: focusId, label: m('pathFocus', { n: Number(focusId.slice(6)) + 1 }) }] : []), ...(overview ? [{ value: '@largest', label: m('largestGroups', { shown: overview.length, total: components.data.components.length }) }] : []), { value: '', label: m('focusAll') }, ...(components.data.focus.length ? components.data.focus : components.data.components).map(f => ({ value: f.id, label: f.name }))]
    : hasData(loadedFiles) && place.level === 'files'
      ? [...(loadedFiles.data.files.some(f => !f.member) ? [{ value: MEMBERS_ONLY, label: m('memberFiles', { n: loadedFiles.data.files.filter(f => f.member).length }) }] : []),
        { value: '', label: m('allFilesN', { n: loadedFiles.data.files.length }) }, ...loadedFiles.data.files.filter(f => f.member).map(f => ({ value: f.path, label: f.path }))] : null;

  let body;
  // The first opening of a snapshot may read its source on the server: say so while it runs.
  const firstRead = source?.kind === 'api' && place.level === 'containers';
  if (!source || !current || current.status === 'loading') body = <div role="status" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"><Spin />
    <p className="text-sm text-[var(--at-muted)]">{firstRead ? m('analyzingTitle') : m('loading')}</p>
    {firstRead && <p className="max-w-md text-xs leading-relaxed text-[var(--at-muted)]">{m('analyzingHelp')}</p>}</div>;
  else if (current.status === 'analyzing') body = <div role="status" className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"><ScanSearch size={24} aria-hidden className="text-[var(--at-link)]" />
    <p className="text-sm font-medium text-[var(--at-text)]">{m('analyzingTitle')}</p>
    <p className="max-w-md text-xs leading-relaxed text-[var(--at-muted)]">{m('analyzingLong')}</p>
    <Button size="small" onClick={() => setReloads(n => n + 1)}>{m('checkAgain')}</Button></div>;
  else if (current.status === 'error') body = <div className="mx-auto max-w-xl p-10"><Alert type="error" showIcon title={m('failed')} description={current.message} action={<Button onClick={() => setReloads(n => n + 1)}>{m('retry')}</Button>} /></div>;
  else if (current.status === 'unavailable' || current.status === 'empty') {
    const reason = current.reason;
    body = <div className="flex h-full items-center justify-center p-6">
      <section aria-labelledby="c4-unavailable" className="w-full max-w-lg rounded-2xl border border-[var(--at-line)] bg-[var(--at-solid)] p-8 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--at-panel-2)] text-[var(--at-link)]"><Boxes size={22} aria-hidden /></span>
        <h2 id="c4-unavailable" className="mt-4 text-lg font-semibold text-[var(--at-text)]">{current.status === 'empty' ? m('emptyTitle') : m('unavailableTitle')}</h2>
        <p className="mt-3 text-sm leading-relaxed text-[var(--at-muted)]">{reasonText(reason)}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {canAnalyze && source?.analyze && place.level === 'containers' && reason !== 'no-snapshot' && reason !== 'snapshot-not-found' && reason !== 'source-not-available' && reason !== 'commit-not-in-clone' &&
            <Button icon={<RefreshCw size={13} />} loading={analysis.running} onClick={() => void analyzeAgain()}>{m('analyze')}</Button>}
          {onDependencies && <Button onClick={onDependencies}>{m('useDeps')}</Button>}
        </div>
        {analysis.note && <p className="mt-3 text-xs text-[var(--at-muted)]" aria-live="polite">{analysis.note}</p>}
      </section>
    </div>;
  } else if (place.level === 'flows' && hasData(containers) && source) {
    const statics = isAnalysis && provenance ? <Tooltip title={m('staticHelp', { hash: provenance.snapshot.hash })}>
      <Tag color="blue" icon={<ScanSearch size={12} className="mr-1 inline" aria-hidden />} className="!m-0 font-mono !at-caption font-semibold tracking-wider shadow" tabIndex={0}>{m('staticPill')}</Tag></Tooltip> : null;
    body = <C4FeatureFlow source={source} projectId={projectId} projectName={projectName} snapshotId={analysedSnapshot} snapshotHash={provenance?.snapshot.hash}
      guided={!!place.via}
      serviceLinks={root?.relationships.filter(r=>r.type==='service-candidate')}
      onService={(via,proof)=>{setInspector(true);onPlace({level:'containers',via,proof})}}
      containers={containers.data.elements} place={{ container: place.container, entry: place.entry, mode: place.mode, screen: place.screen, action: place.action }} onPlace={flowPlace}
      onComponent={(container, component) => {
        setReturnFlow({key:pinnedKey,place});
        setInspector(true);
        onPlace({level:'components',container,component,focus:component});
      }}
      theme={theme} lightTheme={palettes.light} dark={dark} onDark={setDark} presenting={presenting} onPresent={present} inspector={inspector}
      exportBase={exportBase} sourceLink={sourceLink}
      badge={presenting ? <><span className="rounded-full border border-[var(--at-line)] bg-[var(--at-solid)] px-3 py-1 text-sm font-semibold text-[var(--at-text-strong)] shadow">{projectName} · {m('flows')}</span>{statics}
        <Button size="small" className="ml-auto shadow" icon={<X size={13} />} onClick={() => present(false)}>{m('exitPresent')}</Button></> : statics} />;
  } else if (drawn) {
    const layout: DiagramLayout = drawn.layout;
    const baseTitle = place.level === 'containers' ? m('levelC2') : place.level === 'components' ? m('levelC3', { name: drawn.title }) : m('levelFiles', { name: drawn.title });
    const focusName = focusId && focusOptions?.find(o => o.value === focusId)?.label;
    const levelTitle = focusName ? `${baseTitle} · ${m('focus')} · ${focusName}` : baseTitle;
    const mapping = hasData(components) ? components.data.mapping : undefined;
    const coverage = hasData(components) ? components.data.coverage : undefined;
    const mappingLabel = mapping && m(mapping.stale ? 'stale' : mapping.confirmed ? 'confirmed' : mapping.source);
    const method = mapping?.signals ? m(mapping.generator === 'feature-imports' ? 'featureGrouping' : 'graphGrouping') : mapping?.generator;
    const demoPill = isDemo && provenance ? <Tooltip title={m('demoHelp', { hash: provenance.snapshot.hash })}>
      <Tag color="purple" icon={<FlaskConical size={12} className="mr-1 inline" aria-hidden />} className="!m-0 font-mono !at-caption font-semibold tracking-wider shadow" tabIndex={0}>{m('demo')}</Tag>
    </Tooltip> : isAnalysis && provenance ? <Tooltip title={m('staticHelp', { hash: provenance.snapshot.hash })}>
      <Tag color="blue" icon={<ScanSearch size={12} className="mr-1 inline" aria-hidden />} className="!m-0 font-mono !at-caption font-semibold tracking-wider shadow" tabIndex={0}>{m('staticPill')}</Tag>
    </Tooltip> : null;
    const badge = presenting
      ? <>
        <span className="rounded-full border border-[var(--at-line)] bg-[var(--at-solid)] px-3 py-1 text-sm font-semibold text-[var(--at-text-strong)] shadow">{projectName} · {levelTitle}</span>
        {provenance && <code className="rounded-full border border-[var(--at-line)] bg-[var(--at-solid)] px-2.5 py-1 text-xs text-[var(--at-link)] shadow">{provenance.snapshot.hash}</code>}
        {demoPill}
        {mappingLabel && <Tag color={mapping?.stale ? 'orange' : 'blue'}>{mappingLabel}</Tag>}
        <Button size="small" className="ml-auto shadow" icon={<X size={13} />} onClick={() => present(false)}>{m('exitPresent')}</Button>
      </>
      : demoPill;
    const exportFrame = {
      title: `${projectName} · ${levelTitle}`,
      facts: [
        ...(provenance ? [m('factSnapshot', { hash: `${provenance.snapshot.hash}${provenance.snapshot.branch ? ` (${provenance.snapshot.branch})` : ''}` }), m('factVersion', { version: provenance.analysisVersion })] : []),
        isDemo ? m('factDemo') : current.status === 'degraded' ? m('factDegraded') : m('factAnalysis'),
        ...(mappingLabel ? [mappingLabel, [method, mapping?.algorithmVersion].filter(Boolean).join(' · ')] : []),
        ...(health ? [(vi?'Số = vi phạm mở · ↻ vòng lặp · lửa = hay thay đổi':'Number = open findings · ↻ cycle · flames = changes often')+' · '+health.check] : []),
        ...(report ? [report.version + (vi?' · Trách nhiệm suy luận':' · Inferred responsibilities')] : []),
        m('factExported', { date: new Date().toISOString().slice(0, 10) }),
      ],
      ...(isDemo ? { demo: { label: m('demo'), note: m('demoNote') } } : {}),
    };
    body = <div className="flex h-full min-h-0">
      <div className="relative min-w-0 flex-1">
        {current.status === 'degraded' && <Alert type="warning" showIcon banner title={m('degraded')} className="!absolute inset-x-0 top-0 z-10" />}
        <C4Canvas tourFocus={tourFocus} offline={{
          title:drawn.title,hash:drawn.provenance.snapshot.hash,version:drawn.provenance.analysisVersion,
          demo:isDemo,partial:current.status==='degraded'||!!focusId||!!marked||!!pathQuery||!context && place.level==='components',
          mapping:mapping?.stale?'stale':mapping?.source,
          nodeRefs:place.level==='containers' && hasData(containers)?new Map(containers.data.elements.map(n=>[n.id,n.evidence])):
            place.level==='components' && hasData(components)?new Map(components.data.components.map(c=>[c.id,c.members.map(({path})=>({file:path}))])):
            place.level==='files' && hasData(files)?new Map(files.data.files.map(f=>[f.path,[{file:f.path}]])):undefined,
          edgeRefs:place.level==='files' && hasData(files)?new Map(files.data.edges.map((e,i)=>['f'+i,[{file:e.from,line:e.line},{file:e.to}]])):
            selected?.type==='edge' && hasData(evidence)?new Map([[selected.id,evidence.data.flatMap(e=>e.target?[e.source,e.target]:[e.source])]]):undefined,
          metrics:new Map((place.level==='containers' && hasData(containers)?containers.data.relationships:
            place.level==='components' && hasData(components)?components.data.relationships:[]).map(e=>[e.id,e.metrics.map(n=>n.key+': '+n.value)])),
        }} mentor={isAnalysis && analysedSnapshot && current.status==='ready' ? {
          project:projectId, snapshotId:analysedSnapshot, container:place.container, component:place.component, sourceLink,
          refs: place.level==='files' && hasData(files) ? [
            ...files.data.files.map(f=>({local:f.path,target:f.path,type:'node' as const})),
            ...files.data.edges.map((e,i)=>({local:'f'+i,type:'edge' as const,target:JSON.stringify([e.from,e.to,e.line,e.typeOnly])})),
          ] : undefined,
        } : undefined} layout={layout} level={place.level} theme={theme} lightTheme={palettes.light} dark={dark} onDark={setDark} nodes={drawn.nodes} edges={drawn.edges} selected={selected} onSelect={s=>{if(s?.type==='edge'&&journeyEnabled&&place.level==='containers'){chooseConnection(s.id);return;}if(s&&!presenting)setInspector(true);setSelected(s)}} onOpen={open} highlight={healthLit ?? pathLit}
          quietLabels={'quiet' in drawn ? drawn.quiet : undefined} ariaLabel={drawn.aria} badge={badge} exportFrame={exportFrame} presenting={presenting} onPresent={present}
          exportName={`${exportBase}-c4-${place.level}${place.component ? `-${place.component}` : place.container ? `-${place.container}` : ''}`} />
      </div>
      {inspector && !presenting && <aside aria-label={m('inspector')} className="w-[20rem] shrink-0 overflow-y-auto border-l border-[var(--at-line)] bg-[var(--at-chrome)] p-4 2xl:w-[24rem]">
        {checking && (health && hasData(components) ? <C4Health data={health} view={components.data} vi={vi} project={projectId} light={!dark}
          manage={canAnalyze} source={sourceLink} active={issue} node={selected?.type==='node'?selected.id:undefined}
          choose={key=>{chooseIssue(key);setSelected(key?.startsWith('node:')?{type:'node',id:key.slice(5)}:null);}}/>
          : check?.status==='loading'||check?.status==='analyzing'?<Spin/>:<p>{vi?'Không đọc được dữ liệu tương ứng. Tải lại C3.':'Matching health data unavailable. Reload C3.'}</p>)}
        {pathQuery && pathGraph && source && <C4PathExplorer graph={pathGraph} outcome={pathOutcome} maxHops={PATH_MAX_HOPS}
          query={{ ...pathQuery, from: pathQuery.from && pathGraph.nodes.has(pathQuery.from) ? pathQuery.from : undefined, to: pathQuery.to && pathGraph.nodes.has(pathQuery.to) ? pathQuery.to : undefined }}
          onQuery={setPath} onClose={() => setPath(null)} canCross={place.level === 'components' && hasData(containers) && containers.data.elements.filter(e => e.drillable).length > 1}
          crossLoading={!!pathScope?.loading} scope={pathScope} acrossLimit={ACROSS_LIMIT} nameOf={pathName} drawnEdge={drawnEdge} onSelectEdge={id => setSelected({ type: 'edge', id })}
          onOpenContainer={place.level === 'components' ? key => { const n = pathGraph.nodes.get(key); if (n?.container && n.container !== place.container) onPlace({ level: 'components', container: n.container, path: place.path }); } : undefined}
          elsewhere={key => { const n = pathGraph.nodes.get(key); return !!n?.container && n.container !== place.container; }}
          onFocusPath={place.level === 'components' ? i => onPlace({ ...place, focus: `@path:${i}` }) : undefined}
          loadEvidence={stepEvidence} />}
        {coverage && mapping && <section className="mb-4 border-b border-[var(--at-line)] pb-3 text-xs text-[var(--at-muted)]">
          <Tag color={mapping.stale ? 'orange' : mapping.confirmed ? 'green' : 'blue'}>{mappingLabel}</Tag>
          <p className="mt-2">{m('coverage', { assigned: coverage.assigned, files: coverage.files, shared: coverage.shared })}</p>
          <p className="mt-1 break-all">{method} · {mapping.algorithmVersion}</p>
          {mapping.signals && <>
            <p className="mt-1">{m('signalStats', { n: mapping.signals.repeated, total: mapping.signals.files, top: mapping.signals.dominant })}</p>
            {mapping.generator === 'feature-imports' && <p className="mt-1">{m('signalUse', { n: mapping.signals.apiFiles, folders: mapping.signals.preservedFolders })}</p>}
          </>}
          {coverage.unassigned > 0 && <details className="mt-2"><summary className="cursor-pointer">{m('unassigned', { n: coverage.unassigned })}</summary>
            <ul className="max-h-40 overflow-auto break-all font-mono">{coverage.unassignedFiles.map(f => <li key={f}>{f}</li>)}</ul></details>}
        </section>}
        {canDescribe && responsibilities && <div className="mb-3 text-xs text-[var(--at-muted)]">
          {report ? <>
            <p>{report.version} · {report.profiles.filter(p=>p.basis==='INFERENCE').length}/{report.profiles.length} {vi?'nhóm có bằng chứng':'groups with evidence'}</p>
            {(report.partial || report.stale) && <p className="mt-1 text-[var(--at-warn)]">{report.stale ? (vi?'Mapping đã cũ':'Stale mapping'):(vi?'Bằng chứng một phần':'Partial evidence')}</p>}
          </> : details?.status==='loading' || details?.status==='analyzing' ? <span><Spin size="small"/> {vi?'Đang phân tích trách nhiệm…':'Analysing responsibilities…'}</span>
            : <span>{vi?'Chưa đọc được trách nhiệm':'Responsibilities unavailable'} · {details && 'reason' in details && details.reason}
              <Button size="small" className="ml-2" onClick={()=>setAttempt(a=>a+1)}>{vi?'Thử lại':'Retry'}</Button></span>}
        </div>}
        {connection && root && hasData(loadedEvidence) && <Journey key={connection.id} vi={vi} view={root} rel={connection}
          items={loadedEvidence.data} selected={proof} select={id=>{onPlace({level:'containers',via:connection.id,proof:id})}}
          from={hasData(from)?from.data:undefined} to={hasData(to)?to.data:undefined}
          loading={from?.status==='loading'||to?.status==='loading'} link={sourceLink} flow={!!source?.getFlow}
          go={next=>onPlace({...next,via:connection.id,proof})}/>}
        <details key={connection?.id??'default'} open={!connection || !hasData(loadedEvidence) || !matchedSteps(loadedEvidence.data).length}>
        <summary className={connection?'my-3 cursor-pointer border-t border-[var(--at-line)] pt-3 text-xs font-semibold':'hidden'}>{vi?'Chi tiết kỹ thuật và bằng chứng':'Technical details and evidence'}</summary>
        {target && <C4Inspector key={target.type==='component'?target.component.id+String(!!target.profile):target.type} target={target} sourceLink={sourceLink} onSelectEdge={id => place.level==='containers' && journeyEnabled ? chooseConnection(id):setSelected({ type:'edge',id })} onSelectNode={id => setSelected({ type: 'node', id })} />}
        </details>
      </aside>}
    </div>;
  }

  return <div className="flex h-full min-h-0 flex-col">
    {!presenting && <div className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-1.5">
      <nav aria-label={m('breadcrumb')} className="min-w-0 flex-1">
        <ol className="flex min-w-0 flex-wrap items-center gap-0.5 text-xs">
          {crumbs.map((c, i) => <li key={`${c.label}-${i}`} className="flex items-center gap-0.5">
            {i > 0 && <ChevronRight size={12} aria-hidden className="text-[var(--at-muted)]" />}
            {c.go ? <button type="button" onClick={c.go} className="rounded px-1 py-0.5 text-[var(--at-link)] hover:bg-[var(--at-hover)] hover:underline">{c.label}</button>
              : <span aria-current={i === crumbs.length - 1 ? 'location' : undefined} className={`px-1 py-0.5 ${i === crumbs.length - 1 ? 'font-semibold text-[var(--at-text-strong)]' : 'text-[var(--at-muted)]'}`}>{c.label}</span>}
          </li>)}
        </ol>
      </nav>
      {canCheck && <label className="flex items-center gap-1.5 text-xs text-[var(--at-muted)]">
        <Switch size="small" checked={checking} onChange={enabled=>{
          setHealthOn(enabled);
          if (enabled) { if(pathQuery) setPath(null); setInspector(true); setSelected(null); }
        }}/>{vi?'Tình trạng':'Health'}</label>}
      {canDescribe && <Tooltip title={vi?'Tóm tắt từ mã nguồn, không ghi đè mapping':'Summarize code evidence without changing the mapping'}>
        <label className="flex items-center gap-1.5 text-xs text-[var(--at-muted)]"><Switch size="small" checked={responsibilities} onChange={setResponsibilities}/>
          {vi?'Trách nhiệm':'Responsibilities'}{responsibilities && details?.status==='loading' && <Spin size="small"/>}</label>
      </Tooltip>}
      {place.level === 'components' && hasData(components) && <Tooltip title={m('contextHelp')}><label className="flex items-center gap-1.5 text-xs text-[var(--at-muted)]">
        <Switch size="small" checked={context} onChange={setContext} aria-label={m('contextHelp')} />{m('context')}</label></Tooltip>}
      {place.level === 'components' && focusId.startsWith('@path:') && <Tooltip title={m('pathContextHelp')}><label className="flex items-center gap-1.5 text-xs text-[var(--at-muted)]">
        <Switch size="small" checked={pathContext} onChange={setPathContext} aria-label={m('pathContextHelp')} />{m('pathContext')}</label></Tooltip>}
      {!!lookup.length && <Select size="small" className="w-48" value={undefined} popupMatchSelectWidth={390}
        aria-label={vi?'Tìm theo trách nhiệm':'Search by responsibility'} placeholder={vi?'Tìm nghiệp vụ, API, model':'Find a task, API or model'}
        showSearch={{filterOption:(q,o)=>q.toLowerCase().split(/\s+/).every(w=>o?.terms.includes(w))}} options={lookup}
        optionRender={o=><div><strong>{o.data.label}</strong><p className="truncate text-xs text-[var(--at-muted)]">{o.data.summary}</p></div>}
        onChange={(id:string)=>{setInspector(true);setSelected({type:'node',id});onPlace({level:'components',container:place.container,component:id,focus:id});}}/>}
      {focusOptions && <label className="flex items-center gap-1.5 text-xs text-[var(--at-muted)]">{m('focus')}
        <Select showSearch={{ optionFilterProp: 'label' }} popupMatchSelectWidth={420} size="small" className="w-56" value={focusId} options={focusOptions} onChange={(v: string) => onPlace({ ...place, ...(place.level==='components'?{component:undefined}:{}), focus: v })} aria-label={m('focus')} /></label>}
      {provenance && <span className="flex items-center gap-1.5 text-xs text-[var(--at-muted)]">
        {provenance.snapshot.branch && <span title={m('branch')} className="hidden xl:inline">{provenance.snapshot.branch}</span>}
        <Tooltip title={provenance.snapshot.title}><code className="rounded bg-[var(--at-panel-2)] px-1.5 py-0.5 text-[var(--at-link)]" aria-label={`${m('snapshot')} ${provenance.snapshot.hash}`}>{provenance.snapshot.hash}</code></Tooltip>
      </span>}
      {isDemo && provenance && <Tooltip title={m('demoHelp', { hash: provenance.snapshot.hash })}>
        <Tag color="purple" icon={<FlaskConical size={12} className="mr-1 inline" aria-hidden />} className="!m-0 font-mono !at-caption font-semibold tracking-wider" tabIndex={0}>{m('demo')}</Tag>
      </Tooltip>}
      {isAnalysis && provenance && <Tooltip title={m('staticHelp', { hash: provenance.snapshot.hash })}>
        <Tag color="blue" icon={<ScanSearch size={12} className="mr-1 inline" aria-hidden />} className="!m-0 font-mono !at-caption font-semibold tracking-wider" tabIndex={0}>{m('staticPill')}</Tag>
      </Tooltip>}
      {canAnalyze && source?.analyze && hasData(containers) && <Tooltip title={analysis.note ?? m('analyzeHelp')}>
        <Button size="small" icon={<RefreshCw size={13} />} loading={analysis.running} onClick={() => void analyzeAgain()}>{m('analyze')}</Button>
      </Tooltip>}
      {drawn && place.level !== 'files' && source && <Tooltip title={m('pathsHelp')}>
        <Button size="small" type={pathQuery ? 'primary' : 'default'} icon={<Route size={13} />} aria-pressed={!!pathQuery} onClick={() => {
          if (pathQuery) return setPath(null);
          setHealthOn(false);
          setInspector(true);
          const from = selected?.type === 'node' ? (place.level === 'components' && hasData(components) && components.data.components.some(c => c.id === selected.id) ? `${place.container}/${selected.id}` : selected.id.replace(/^ctx-/, '')) : undefined;
          setPath({ mode: 'route', from, across: place.level === 'components', kinds: DEFAULT_KINDS });
        }}>{m('paths')}</Button>
      </Tooltip>}
      {(drawn || place.level === 'flows') && <Tooltip title={inspector ? m('inspectorHide') : m('inspectorShow')}>
        <Button size="small" type="text" icon={inspector ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />} aria-label={inspector ? m('inspectorHide') : m('inspectorShow')} aria-pressed={inspector} onClick={() => setInspector(!inspector)} />
      </Tooltip>}
    </div>}
    {journeyEnabled && choices.length>0 && place.level==='containers' && <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-3 py-2 text-xs">
      <strong>{vi?'Khám phá hệ thống':'Explore the system'}</strong>
      <Select className="min-w-48 max-w-lg flex-1" showSearch={{optionFilterProp:'label'}} aria-label={vi?'Chọn kết nối':'Choose connection'}
        placeholder={vi?'Chọn đường trên sơ đồ hoặc tìm kết nối…':'Select a line on the map or find a connection…'}
        value={connection?.id} options={choices} onChange={chooseConnection}/>
      {!connection && <Button type="primary" size="small" onClick={()=>chooseConnection(choices[0].value)}>{vi?'Bắt đầu →':'Start →'}</Button>}
      <span className="text-[var(--at-muted)]">{vi?'Ứng dụng → Thành phần → Mã nguồn':'Application → Component → Source'}</span>
    </div>}
    {!presenting && (activeJourney || previousFlow) && place.level!=='containers' && <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-[var(--at-line)] px-3 py-1 text-xs">
      {previousFlow && <Button type="primary" size="small" onClick={()=>onPlace(previousFlow)}>{vi?'← Trở về luồng':'← Back to flow'}</Button>}
      <Button size="small" onClick={()=>{setReturnFlow(undefined);onPlace({level:'containers',via:place.via,proof:place.proof})}}>{vi?'← Trở về kết nối':'← Back to connection'}</Button>
      <span className="truncate">{activeJourney && activeJourney.label}</span>
      {step && trail && ([{ref:step.source,side:from,container:trail.source,caption:vi?'Nơi gọi':'Caller'},
        {ref:step.target,side:to,container:trail.target,caption:vi?'Nơi nhận':'Receiver'}]).map(({ref,side,container,caption})=>{
          if(!ref||ref.note==='shared code'||!hasData(side))return null;
          const group=side.data.components.find(c=>c.members.some(m=>m.path===ref.file));
          if(!group)return null;
          const here=container===place.container && group.id===place.component;
          const files=here&&place.level==='components';
          return <Button key={container} size="small" title={ref.file} type={files?'primary':'default'}
            onClick={()=>onPlace({level:files?'files':'components',container,component:group.id,focus:files?ref.file:group.id})}>
            {caption} · {files?(vi?'Xem tệp':'Show file'):group.name}
          </Button>;
        })}
    
    </div>}
    <div className="min-h-0 flex-1"><OfflineExport key={JSON.stringify([pinnedKey,reloads])} vi={vi}>{body}</OfflineExport></div>
  </div>;
}
