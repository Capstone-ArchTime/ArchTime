import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Drawer, Tag, Tooltip } from 'antd';
import { ChevronLeft, ChevronRight, CornerUpLeft, ExternalLink, FileSearch, Footprints, Pause, Play, Boxes, TriangleAlert, Workflow, X, Zap } from 'lucide-react';
import type { DiagramTheme } from '@/features/architecture/theme';
import type { FeatureFlow, FlowBasis, FlowEdge, FlowNode } from '@/features/c4/flow';
import { flowNoteText, isAsyncBoundary } from '@/features/c4/flow';
import type { JourneyStep } from '@/features/c4/journey';
import { buildScenes, codeTitle, humanize, lanesOf, outlineOf, sceneOfStep, stepRole, type Lane, type Outline, type Scene, type SceneRole } from '@/features/c4/story';
import { defineMessages, useMessages } from '@/i18n/define';
import JourneyArt from './JourneyArt';
import type { SourceLink } from './C4Inspector';
import { useStill } from './useStill';

const MSG = defineMessages({
  static: 'Static reconstruction', staticHelp: 'Rebuilt from the code at commit {hash}: the calls the code makes along this way, in that order. It is not a request watched while the system ran.',
  whole: 'Full flow', wholeHelp: 'See every call of this flow on the diagram, with this journey lit', exit: 'Exit', exitHelp: 'Leave the journey',
  prev: 'Previous', next: 'Next', play: 'Play', pause: 'Pause', evidence: 'Evidence', evidenceHelp: 'The code behind this step: files, lines, how each call was found',
  of: '{i} of {n}', end: 'The journey ends here.', alsoCalls: 'Also calls', alsoHelp: 'Static analysis does not tell which of these runs first. Choose one to follow it instead.',
  more: '+{n} more',
  // What each kind of step is called
  r_screen: 'Screen', r_trigger: 'Trigger', r_client: 'Web app code', r_request: 'Request', r_handler: 'Handler', 'r_use-case': 'Use case', r_callback: 'Callback',
  r_service: 'Service', r_code: 'Function', r_data: 'Data', r_external: 'Outside system', r_async: 'Later', r_unresolved: 'Unknown',
  // The story of each scene
  h_screen: 'It starts on the {name} page', s_screen: 'The page at {path}.',
  h_open: 'As the page opens, it sends a request', s_open: '{file} runs {event} when the page is shown.',
  h_action: 'You press “{label}”', s_action: 'Its {event} handler starts what follows.',
  h_symbol: 'You trigger {label}', s_symbol: 'The action is named after its code ({event}); no visible label was read.',
  h_navigation: 'The page navigates', s_navigation: '{event} in {file}.',
  h_client: 'The web app prepares the request', s_client: 'Through {names}.',
  h_request: '{method} {path} reaches the server', s_guards: 'The route also declares middleware: {names}.', guards: 'Middleware the route declares', h_requestFirst: 'It starts with a request: {method} {path}', s_request: 'The server declares this route in {file}.',
  h_handler: '{name} receives it', h_useCase: '{name} coordinates the work', h_callback: 'It calls a function it was handed', s_callback: 'The function is written in {file}.',
  h_service: '{name} does the work', h_code: 'It goes through {name}',
  s_code: 'In {component}.', s_codeNone: 'In {file}.', s_grouped: '{n} calls here: {names}.',
  h_read: 'It reads {model} from {store}', h_write: 'It writes {model} to {store}', h_use: 'It uses {model} in {store}', h_readBare: 'It reads {model}', h_writeBare: 'It writes {model}', h_useBare: 'It uses {model}',
  s_data: 'Called from {file}.', h_external: 'It calls {name}, outside this system', h_async: 'Something runs apart from the request', h_unresolved: 'The analysis could not tell what is called here',
  // Doubts, said at the scene they affect
  'd_http-unverified': 'Matched to the server’s route by its address; the match is not confirmed.',
  'd_http-candidate': 'You chose this target among several candidates; the analysis did not choose it.',
  'd_call-inferred': 'This call is concluded by a rule (such as the only implementation of an interface); it can be wrong.',
  'd_call-ambiguous': 'Several functions fit this call; none is chosen.', 'd_call-unknown': 'This call could not be resolved from the code.',
  'd_node-inferred': 'Part of this step is concluded by a rule, not read directly from the code.',
  'd_node-ambiguous': 'What runs here could not be decided from the code.',
  d_callback: 'It runs inside a callback: when, or whether, it runs is up to the function it is handed to.',
  d_async: 'It runs apart from the request (not awaited, later, a queue or an event).', d_cut: 'Its calls were not followed further (a limit was reached).',
  // Evidence
  eTitle: 'Evidence for this step', basis: 'Basis', declared: 'Declared in', callSite: 'Called at', reachedBy: 'Reached from {from}', noFile: 'No file was recorded for this box.',
  viewSource: 'View source', component: 'Open its component (C3)', candidates: 'Candidates, none chosen', note: 'Note', doubts: 'Why this is not certain',
  fromEndpoint: 'Start from the endpoint instead', fromEndpointHelp: 'The server’s side is read from its own code; only the link from the page to it is uncertain.',
  provenance: 'Commit {hash} · analysis {analysis} · flow {flow}', limits: 'Limits of this flow',
  basisFACT: 'Resolved by the TypeScript compiler from the code.', basisINFERENCE: 'Concluded by a rule; it can be wrong.',
  basisAMBIGUOUS: 'Several candidates fit; none is chosen.', basisUNKNOWN: 'Not resolved from the code.',
  k_role: '{role} (read from its folder)',
  t_sync: 'called directly', t_await: 'awaited', 't_fire-and-forget': 'started, not awaited', t_deferred: 'run later', t_callback: 'inside a callback',
  l_http: '{method} request', l_reads: 'reads', l_writes: 'writes', l_uses: 'uses', l_calls: 'calls', l_awaits: 'awaits', l_callback: 'calls back', l_handles: 'handled by', l_event: 'on {event}', l_out: 'calls out', l_then: 'then',
  stage: 'Journey: {title}. Step {i} of {n}. Use the arrow keys to move.',
  back: 'Back to the way before', backHelp: 'Return to the call you left, at the step you left it',
  r_outline: 'Next in the code', h_outline: 'Then {name} makes {n} calls, in this order in the code',
  s_outline: 'The order of their lines in {file}: how the code is written, not a run that was watched. Choose one to follow it.',
  d_cond: '{n} of them only run when a condition holds (shown beside them).', seen: 'on this way', cond: 'if {cond}',
  o_title: '{name} · by line', o_more: '+{n} more calls',
}, {
  static: 'Tái dựng tĩnh', staticHelp: 'Dựng lại từ mã nguồn tại commit {hash}: các lời gọi mà mã thực hiện trên đường này, theo đúng thứ tự đó. Đây không phải một request được quan sát khi hệ thống chạy.',
  whole: 'Toàn bộ luồng', wholeHelp: 'Xem mọi lời gọi của luồng này trên sơ đồ, hành trình vẫn được tô sáng', exit: 'Thoát', exitHelp: 'Rời hành trình',
  prev: 'Trước', next: 'Tiếp', play: 'Phát', pause: 'Dừng', evidence: 'Bằng chứng', evidenceHelp: 'Phần mã đứng sau bước này: tệp, dòng, cách tìm ra từng lời gọi',
  of: '{i}/{n}', end: 'Hành trình kết thúc ở đây.', alsoCalls: 'Còn gọi', alsoHelp: 'Phân tích tĩnh không cho biết cái nào chạy trước. Chọn một cái để đi theo nó.',
  more: '+{n} nữa',
  r_screen: 'Màn hình', r_trigger: 'Khởi động', r_client: 'Mã ứng dụng web', r_request: 'Request', r_handler: 'Handler', 'r_use-case': 'Use case', r_callback: 'Callback',
  r_service: 'Service', r_code: 'Hàm', r_data: 'Dữ liệu', r_external: 'Hệ thống ngoài', r_async: 'Chạy sau', r_unresolved: 'Chưa rõ',
  h_screen: 'Bắt đầu ở trang {name}', s_screen: 'Trang có đường dẫn {path}.',
  h_open: 'Khi trang mở ra, nó gửi một request', s_open: '{file} chạy {event} khi trang được hiển thị.',
  h_action: 'Bạn bấm “{label}”', s_action: 'Hàm xử lý {event} của nó khởi động phần tiếp theo.',
  h_symbol: 'Bạn kích hoạt {label}', s_symbol: 'Thao tác được đặt tên theo mã ({event}); không đọc được nhãn hiển thị.',
  h_navigation: 'Trang chuyển hướng', s_navigation: '{event} trong {file}.',
  h_client: 'Ứng dụng web chuẩn bị request', s_client: 'Qua {names}.',
  h_request: '{method} {path} tới server', s_guards: 'Route còn khai báo middleware: {names}.', guards: 'Middleware route khai báo', h_requestFirst: 'Bắt đầu bằng request {method} {path}', s_request: 'Server khai báo route này trong {file}.',
  h_handler: '{name} nhận request', h_useCase: '{name} điều phối công việc', h_callback: 'Nó gọi một hàm được truyền vào', s_callback: 'Hàm đó được viết trong {file}.',
  h_service: '{name} xử lý nghiệp vụ', h_code: 'Đi qua {name}',
  s_code: 'Thuộc {component}.', s_codeNone: 'Trong {file}.', s_grouped: '{n} lời gọi ở đây: {names}.',
  h_read: 'Đọc {model} từ {store}', h_write: 'Ghi {model} vào {store}', h_use: 'Dùng {model} trong {store}', h_readBare: 'Đọc {model}', h_writeBare: 'Ghi {model}', h_useBare: 'Dùng {model}',
  s_data: 'Được gọi từ {file}.', h_external: 'Gọi {name}, bên ngoài hệ thống', h_async: 'Một việc chạy tách khỏi request', h_unresolved: 'Phân tích không xác định được lời gọi ở đây',
  'd_http-unverified': 'Được nối với route của server theo địa chỉ; chưa xác nhận được.',
  'd_http-candidate': 'Bạn đã chọn đích này trong nhiều ứng viên; phân tích không tự chọn.',
  'd_call-inferred': 'Lời gọi này được kết luận theo một quy tắc (ví dụ cài đặt duy nhất của interface); có thể sai.',
  'd_call-ambiguous': 'Nhiều hàm phù hợp với lời gọi này; không chọn hàm nào.', 'd_call-unknown': 'Không xác định được lời gọi này từ mã nguồn.',
  'd_node-inferred': 'Một phần của bước này được kết luận theo quy tắc, không đọc trực tiếp từ mã.',
  'd_node-ambiguous': 'Không quyết định được thứ chạy ở đây từ mã nguồn.',
  d_callback: 'Nó chạy trong một callback: chạy khi nào, hay có chạy không, do hàm nhận callback quyết định.',
  d_async: 'Nó chạy tách khỏi request (không await, chạy sau, hàng đợi hoặc sự kiện).', d_cut: 'Các lời gọi bên trong chưa được đi tiếp (đã chạm giới hạn).',
  eTitle: 'Bằng chứng của bước này', basis: 'Căn cứ', declared: 'Khai báo ở', callSite: 'Được gọi ở', reachedBy: 'Đi tới từ {from}', noFile: 'Ô này không có tệp được ghi lại.',
  viewSource: 'Xem mã nguồn', component: 'Mở thành phần chứa nó (C3)', candidates: 'Các ứng viên, chưa chọn', note: 'Ghi chú', doubts: 'Vì sao chưa chắc chắn',
  fromEndpoint: 'Bắt đầu từ endpoint', fromEndpointHelp: 'Phía server được đọc từ chính mã của nó; chỉ mối nối từ trang tới server là chưa chắc.',
  provenance: 'Commit {hash} · phân tích {analysis} · luồng {flow}', limits: 'Giới hạn của luồng này',
  basisFACT: 'Trình biên dịch TypeScript xác định được từ mã nguồn.', basisINFERENCE: 'Kết luận theo một quy tắc; có thể sai.',
  basisAMBIGUOUS: 'Có nhiều ứng viên phù hợp; không chọn ứng viên nào.', basisUNKNOWN: 'Không xác định được từ mã nguồn.',
  k_role: '{role} (suy ra từ thư mục)',
  t_sync: 'gọi trực tiếp', t_await: 'có await', 't_fire-and-forget': 'khởi chạy, không await', t_deferred: 'chạy sau', t_callback: 'trong callback',
  l_http: 'request {method}', l_reads: 'đọc', l_writes: 'ghi', l_uses: 'dùng', l_calls: 'gọi', l_awaits: 'await', l_callback: 'gọi lại', l_handles: 'xử lý bởi', l_event: 'khi {event}', l_out: 'gọi ra ngoài', l_then: 'rồi',
  stage: 'Hành trình: {title}. Bước {i}/{n}. Dùng phím mũi tên để di chuyển.',
  back: 'Về đường trước', backHelp: 'Quay lại lời gọi bạn vừa rời, đúng ở bước bạn rời nó',
  r_outline: 'Tiếp theo trong mã', h_outline: 'Sau đó, {name} gọi {n} việc, theo thứ tự này trong mã',
  s_outline: 'Thứ tự dòng trong {file}: đây là cách mã được viết, không phải một lần chạy được quan sát. Chọn một lời gọi để đi theo nó.',
  d_cond: '{n} lời gọi chỉ chạy khi điều kiện đúng (ghi bên cạnh).', seen: 'đang ở đường này', cond: 'nếu {cond}',
  o_title: '{name} · theo dòng', o_more: '+{n} lời gọi nữa',
});
type M = ReturnType<typeof useMessages<typeof MSG.en>>;

const BASIS_TONE: Record<FlowBasis, string> = { FACT: 'success', INFERENCE: 'processing', AMBIGUOUS: 'warning', UNKNOWN: 'default' };
const TILE_W = 120, TILE_H = 92, GAP = 228, PLAY_MS = 3400;

export interface StageScreen { name: string; path: string; actionName: string; event: string; kind: 'action' | 'effect' | 'navigation'; labelSource: 'text' | 'key' | 'symbol'; file: string }
interface Props {
  flow: FeatureFlow;
  steps: JourneyStep[];
  /** The journey step shown (a scene shows the steps it gathers). */
  at: number;
  onStep: (step: number) => void;
  /** Follow another call of the box at step `from` instead of the way's own. */
  onBranch: (edge: FlowEdge, from: number) => void;
  /** Returns to the way left for another call; absent when the reader has not left one. */
  onBack?: () => void;
  /** Steps the reader chose (they start a scene of their own). */
  breaks?: number[];
  /** The way first taken, before any other call was chosen: its lanes stay on the stage. */
  baseSteps?: JourneyStep[];
  onExit: () => void;
  onWhole: () => void;
  /** Starts the journey from the endpoint, when the page-to-server link is not confirmed. */
  onEndpointStart?: () => void;
  onComponent?: (containerId: string, componentId: string) => void;
  title: string;
  lanes: Record<Lane, string>;
  hash: string;
  limitations: string[];
  screen?: StageScreen;
  sourceLink?: SourceLink;
  theme: DiagramTheme;
}

const fileOf = (path?: string) => path ? path.split('/').pop()! : '';
const shortPath = (path: string) => {
  const parts = path.split('/').filter(Boolean);
  return path.length > 30 && parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : path;
};
/** The step that names a scene: the first that is neither a React hook nor an unnamed function. */
const named = (scene: Scene) => scene.steps.find(s => !/^use[A-Z]/.test(s.node.name) && s.node.name !== '(anonymous)') ?? scene.steps[0];

/**
 * A Feature Journey as a story: one scene at a time on a wide stage, the web application, the server and the data as
 * lanes, the camera moving with the reader; one sentence per scene, the uncertainty that bears on it, and the evidence
 * one click away. Every scene is made of the flow's own steps (see buildScenes); nothing here adds a call.
 */
export default function JourneyStage(props: Props) {
  const { flow, steps, at, onStep, onBranch, onBack, breaks, baseSteps, onExit, onWhole, onEndpointStart, onComponent, title, lanes: laneNames, hash, limitations, screen, sourceLink, theme } = props;
  const m = useMessages(MSG);
  const still = useStill();
  const scenes = useMemo(() => buildScenes(steps, breaks), [steps, breaks]);
  // The lanes of the way first taken stay when another call is followed, so the stage does not jump.
  const lanes = useMemo(() => {
    const base = baseSteps ? lanesOf(buildScenes(baseSteps)) : [], mine = lanesOf(scenes);
    return (['web', 'server', 'data'] as Lane[]).filter(l => base.includes(l) || mine.includes(l));
  }, [scenes, baseSteps]);
  // After the last scene: what the box that does the work calls, by line (see outlineOf).
  const outline = useMemo(() => outlineOf(flow, steps), [flow, steps]);
  const O = scenes.length, total = scenes.length + (outline ? 1 : 0), end = total - 1;
  const lastStep = scenes[scenes.length - 1]?.last ?? 0;
  const way = steps.map(x => x.node.id).join('>');
  const [outlineAt, setOutlineAt] = useState<string | null>(null);
  const onOutline = !!outline && outlineAt === `${way}@${at}`;
  const cur = onOutline ? O : sceneOfStep(scenes, at);
  const scene = onOutline ? undefined : scenes[cur];
  const [play_, setPlaying] = useState(false);
  // Playing stops by itself at the end.
  const playing = play_ && cur < end;
  const [evidence, setEvidence] = useState(false);

  const goScene = useCallback((i: number) => {
    const n = Math.max(0, Math.min(i, end));
    if (n === O && outline) { setOutlineAt(`${way}@${lastStep}`); onStep(lastStep); return; }
    setOutlineAt(null);
    const s = scenes[n];
    if (s) onStep(s.last);
  }, [scenes, end, O, outline, way, lastStep, onStep]);
  // Playing moves one scene at a time and stops at the end.
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => goScene(cur + 1), PLAY_MS);
    return () => window.clearTimeout(t);
  }, [playing, cur, goScene]);
  const play = () => { if (playing) setPlaying(false); else { if (cur >= end) goScene(0); setPlaying(true); } };

  // The stage's size, for the lanes and for keeping the current scene in the middle.
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { stageRef.current?.focus({ preventScroll: true }); }, []);

  const tintOf = (role: SceneRole) => ({
    screen: theme.role.util, trigger: theme.role.util, client: theme.role.util, request: theme.focus, handler: theme.role.controller,
    'use-case': theme.role.entity, callback: theme.role.gateway, service: theme.role.service, code: theme.role.other, data: theme.role.repository,
    external: theme.role.external, async: theme.route, unresolved: theme.muted,
  })[role];

  const laneH = lanes.length ? Math.min(176, Math.max(128, (size.h - 16) / lanes.length)) : 150;
  const top = Math.max(0, (size.h - laneH * lanes.length) / 2);
  const yOf = (lane: Lane) => top + laneH * (lanes.indexOf(lane) + 0.5) - 10;
  const xOf = (i: number) => i * GAP;
  // The outline's card sits clear of the last tile; the camera centres on it there.
  const outlineX = xOf(O - 1) + TILE_W / 2 + 70 + CARD_W / 2;
  const camera = size.w / 2 - (onOutline ? outlineX : xOf(cur));

  const byId = useMemo(() => new Map(flow.nodes.map(n => [n.id, n])), [flow]);
  const storeOf = (model: FlowNode) => {
    const e = flow.edges.find(x => x.source === model.id && x.kind === 'DATABASE_ACCESS');
    return e ? byId.get(e.target)?.name : undefined;
  };
  const story = (s: Scene) => tell(s, { m, flow, screen, storeOf, first: s.index === 0 });
  const outlineName = outline ? (({ title: t, member: mb }) => mb ? `${t}.${mb}` : t)(nameOf(outline.node, flow)) : '';
  const conditional = outline ? outline.calls.filter(c => c.edge.condition).length : 0;
  const told = scene ? story(scene) : outline && onOutline ? {
    headline: m('h_outline', { name: outlineName, n: outline.calls.length }),
    sentence: m('s_outline', { file: fileOf(outline.calls.find(c => c.edge.at)?.edge.at?.file ?? outline.node.file) }),
  } : undefined;

  // Calls off the way from the scene's last box: Level 2, to follow instead. The box the outline lists shows them there.
  const onWay = new Set(steps.slice(0, (scene?.last ?? 0) + 1).map(s => s.node.id));
  // A model's own store is already in the scene's sentence ("reads X from MongoDB"): not another call.
  const branches = scene && !(outline && outline.at === scene.last)
    ? steps[scene.last].branches.filter(e => !onWay.has(e.target) && !(scene.role === 'data' && e.kind === 'DATABASE_ACCESS')) : [];
  const follow = (e: FlowEdge, from: number) => { setPlaying(false); setOutlineAt(null); onBranch(e, from); };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); setPlaying(false); goScene(cur + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setPlaying(false); goScene(cur - 1); }
    else if (e.key === ' ') { e.preventDefault(); play(); }
    else if (e.key === 'Backspace' && onBack) { e.preventDefault(); setPlaying(false); setOutlineAt(null); onBack(); }
  };

  if (!told) return null;
  const doubt = scene?.doubts[0];
  const entering = scene?.steps[0].via;
  const eyebrowTint = scene ? tintOf(scene.role) : theme.muted;

  return <div className="flex h-full min-h-0 flex-col bg-[var(--at-page)]">
    {/* Level 1 bar: what this is, how it was made, the way out. */}
    <header className="flex h-11 shrink-0 items-center gap-3 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-4">
      <Footprints size={16} aria-hidden className="shrink-0 text-[var(--at-link)]" />
      <h2 className="min-w-0 truncate text-sm font-semibold text-[var(--at-text-strong)]" title={title}>{title}</h2>
      <Tooltip title={m('staticHelp', { hash })}>
        <span className="shrink-0 cursor-help rounded-full border border-[var(--at-line)] px-2 py-0.5 text-[11px] text-[var(--at-muted)]">{m('static')} · <span className="font-mono">{hash}</span></span>
      </Tooltip>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        <Tooltip title={m('wholeHelp')}><Button size="small" type="text" icon={<Workflow size={14} aria-hidden />} onClick={onWhole}>{m('whole')}</Button></Tooltip>
        <Tooltip title={m('exitHelp')} placement="bottomRight"><Button size="small" type="text" icon={<X size={15} aria-hidden />} onClick={onExit}>{m('exit')}</Button></Tooltip>
      </span>
    </header>

    {/* The stage: lanes fixed, scenes on a track the camera follows. */}
    <div ref={stageRef} tabIndex={0} onKeyDown={onKey} role="group" aria-roledescription="journey"
      aria-label={m('stage', { title, i: cur + 1, n: total })}
      className="relative min-h-0 flex-1 overflow-hidden outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--at-line-strong)]">
      {size.w > 0 && <svg width={size.w} height={size.h} className="block select-none" aria-hidden>
        <defs>
          <filter id="jt-lift" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#0f172a" floodOpacity="0.16" /></filter>
          <marker id="jt-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill={theme.focus} /></marker>
          <marker id="jt-arrow-dim" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill={theme.edge} fillOpacity={0.5} /></marker>
        </defs>
        {lanes.map((l, i) => <g key={l}>
          <rect x={0} y={top + laneH * i} width={size.w} height={laneH} fill={i % 2 ? 'transparent' : theme.grid} fillOpacity={i % 2 ? 0 : 0.18} />
          {i > 0 && <line x1={0} x2={size.w} y1={top + laneH * i} y2={top + laneH * i} stroke={theme.cardStroke} strokeDasharray="4 6" />}
          <text x={16} y={top + laneH * i + 20} fill={theme.muted} fontSize={11} fontWeight={600} letterSpacing={0.6} fontFamily={theme.sans}>{laneNames[l].toUpperCase()}</text>
        </g>)}
        <g className={still ? undefined : 'at-camera'} style={{ transform: `translate(${camera}px, 0px)` }}>
          {scenes.slice(1).map(s => {
            const i = s.index, p = scenes[i - 1];
            const x1 = xOf(i - 1) + TILE_W / 2 + 4, y1 = yOf(p.lane) + 4, x2 = xOf(i) - TILE_W / 2 - 8, y2 = yOf(s.lane) + 4;
            const d = y1 === y2 ? `M${x1} ${y1} H${x2}` : `M${x1} ${y1} C${x1 + GAP * 0.45} ${y1} ${x2 - GAP * 0.45} ${y2} ${x2} ${y2}`;
            const via = s.steps[0].via;
            const walked = i <= cur, active = i === cur;
            const unsure = !!via && via.basis !== 'FACT';
            return <g key={`c${i}`}>
              <path d={d} fill="none" stroke={walked ? theme.focus : theme.edge} strokeOpacity={walked ? (active ? 1 : 0.55) : 0.3}
                strokeWidth={active ? 2.6 : 1.8} strokeDasharray={unsure ? '7 6' : undefined} markerEnd={walked ? 'url(#jt-arrow)' : 'url(#jt-arrow-dim)'} />
              {/* The active call, from where it starts to where it arrives: dots along the line (a reading aid, not a measured run). */}
              {active && !still && <path d={d} fill="none" stroke={theme.focus} strokeWidth={5} strokeLinecap="round" strokeDasharray="0.1 18" className="at-flow-dots" />}
              {active && via && <ConnectionLabel x={(x1 + x2) / 2} y={(y1 + y2) / 2} text={linkWord(via, m, flow, screen)} theme={theme} async={isAsyncBoundary(via)} />}
            </g>;
          })}
          {scenes.map(s => {
            const d = s.index - cur, x = xOf(s.index), y = yOf(s.lane);
            const lead = named(s), { title: name, member } = s.role === 'screen' && screen ? { title: humanize(screen.name), member: undefined } : nameOf(lead.node, flow);
            // A scene of several calls names them all: their methods when they share a class, else the others after "+".
            const names = s.steps.map(x => codeTitle(x.node.name, x.node.file));
            const sameClass = names.every(n => n.title === names[0].title && n.member);
            const under = s.steps.length < 2 ? (member ? `.${clip(member, 22)}()` : undefined)
              : sameClass ? clip(names.map(n => `.${n.member}()`).join(' → '), 30)
                : clip(`+ ${s.steps.filter(x => x !== lead).map(x => nameOf(x.node, flow).title).join(' · ')}`, 30);
            const tint = tintOf(s.role);
            const opacity = d === 0 ? 1 : d === -1 ? 0.85 : d < -1 ? 0.55 : d === 1 ? 0.7 : 0.32;
            return <g key={s.index} className={still ? undefined : 'at-scene'} style={{ opacity, transform: `translate(${x}px, ${y}px) scale(${d === 0 ? 1.06 : 0.94})` }}
              onClick={() => { setPlaying(false); goScene(s.index); }} cursor="pointer">
              <title>{`${m(`r_${s.role}`)}: ${s.steps.map(x => x.node.name).join(' → ')}`}</title>
              <rect x={-TILE_W / 2} y={-TILE_H / 2} width={TILE_W} height={TILE_H} rx={20} fill={theme.card}
                stroke={d === 0 ? tint : theme.cardStroke} strokeWidth={d === 0 ? 2.5 : 1.2} filter={d === 0 ? 'url(#jt-lift)' : undefined} />
              {s.basis !== 'FACT' && <rect x={-TILE_W / 2 + 4} y={-TILE_H / 2 + 4} width={TILE_W - 8} height={TILE_H - 8} rx={16} fill="none" stroke={theme.route} strokeOpacity={0.55} strokeDasharray="3 4" />}
              <g transform="translate(0,-4)"><JourneyArt role={s.role} tint={tint} panel={theme.card} variant={screen?.kind === 'effect' ? 'open' : screen?.kind === 'navigation' ? 'navigation' : 'action'} /></g>
              <text y={-TILE_H / 2 + 15} textAnchor="middle" fill={tint} fontSize={9.5} fontWeight={700} letterSpacing={0.8} fontFamily={theme.sans}>{m(`r_${s.role}`).toUpperCase()}</text>
              {s.steps.length > 1 && <g transform={`translate(${TILE_W / 2 - 6}, ${-TILE_H / 2 + 6})`}>
                <circle r={10} fill={tint} /><text y={3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill={theme.card}>{s.steps.length}</text>
              </g>}
              <text y={TILE_H / 2 + 18} textAnchor="middle" fill={theme.text} fontSize={12.5} fontWeight={d === 0 ? 700 : 600} fontFamily={theme.sans}>{clip(name, 24)}</text>
              {under && <text y={TILE_H / 2 + 33} textAnchor="middle" fill={theme.muted} fontSize={11} fontFamily={theme.mono}>{under}</text>}
            </g>;
          })}
          {outline && size.h > 0 && <OutlineCard outline={outline} x={outlineX} from={{ x: xOf(sceneOfStep(scenes, outline.at)), y: yOf(scenes[sceneOfStep(scenes, outline.at)].lane) }}
            h={size.h} active={onOutline} near={cur >= O - 1} title={m('o_title', { name: outlineName })} m={m} theme={theme} still={still}
            tint={(n: FlowNode) => tintOf(stepRole({ node: n, branches: [] }))}
            onOpen={() => { setPlaying(false); goScene(O); }} onFollow={e => follow(e, outline.at)} />}
        </g>
      </svg>}
    </div>

    {/* Level 1 caption and the controls; Level 2 (other calls) under the sentence; Level 3 in the drawer. */}
    <section aria-live="polite" className="min-h-[136px] shrink-0 border-t border-[var(--at-line)] bg-[var(--at-panel)] px-4 py-3">
      <div className="mx-auto flex max-w-6xl items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: eyebrowTint }}>
              <span className="tabular-nums text-[var(--at-muted)]">{m('of', { i: cur + 1, n: total })}</span>· {scene ? m(`r_${scene.role}`) : m('r_outline')}
            </p>
            {onBack && <Tooltip title={m('backHelp')}><Button size="small" type="link" className="!h-5 !px-1 !text-xs" icon={<CornerUpLeft size={13} aria-hidden />}
              onClick={() => { setPlaying(false); setOutlineAt(null); onBack(); }}>{m('back')}</Button></Tooltip>}
          </div>
          <h3 className="mt-0.5 text-lg font-semibold leading-snug text-[var(--at-text-strong)] [overflow-wrap:anywhere]">{told.headline}</h3>
          <p className="mt-0.5 text-sm text-[var(--at-muted)] [overflow-wrap:anywhere]">{told.sentence}{cur === end && <> <span className="font-medium text-[var(--at-text)]">{m('end')}</span></>}</p>
          {onOutline && conditional > 0 && <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[var(--at-warn)]">
            <TriangleAlert size={13} aria-hidden className="mt-px shrink-0" /><span>{m('d_cond', { n: conditional })}</span>
          </p>}
          {doubt && <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[var(--at-warn)]">
            {doubt === 'async' ? <Zap size={13} aria-hidden className="mt-px shrink-0" /> : <TriangleAlert size={13} aria-hidden className="mt-px shrink-0" />}
            <span>{m(`d_${doubt}`)}</span>
          </p>}
          {scene && branches.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <Tooltip title={m('alsoHelp')}><span className="cursor-help text-[var(--at-muted)] underline decoration-dotted underline-offset-2">{m('alsoCalls')}</span></Tooltip>
            {branches.slice(0, 4).map(e => {
              const to = byId.get(e.target);
              return <button key={e.id} type="button" onClick={() => follow(e, scene.last)}
                className="max-w-52 truncate rounded-full border border-[var(--at-line)] px-2 py-0.5 text-[var(--at-text)] hover:border-[var(--at-accent)] hover:text-[var(--at-link)]"
                title={to?.name}>{to ? nameOf(to, flow).title + (nameOf(to, flow).member ? `.${nameOf(to, flow).member}` : '') : e.target}</button>;
            })}
            {branches.length > 4 && <span className="text-[var(--at-muted)]">{m('more', { n: branches.length - 4 })}</span>}
          </div>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex items-center gap-1.5">
            <Tooltip title={m('prev')}><Button aria-label={m('prev')} icon={<ChevronLeft size={16} />} disabled={cur === 0} onClick={() => { setPlaying(false); goScene(cur - 1); }} /></Tooltip>
            <Tooltip title={playing ? m('pause') : m('play')}><Button aria-label={playing ? m('pause') : m('play')} aria-pressed={playing} icon={playing ? <Pause size={15} /> : <Play size={15} />} onClick={play} /></Tooltip>
            <Button type="primary" disabled={cur === end} onClick={() => { setPlaying(false); goScene(cur + 1); }}>{m('next')}<ChevronRight size={15} aria-hidden /></Button>
            <Tooltip title={m('evidenceHelp')} placement="topRight"><Button icon={<FileSearch size={15} aria-hidden />} onClick={() => { setPlaying(false); setEvidence(true); }}>{m('evidence')}</Button></Tooltip>
          </div>
          {/* Progress: one mark per scene, coloured by where it is; each takes the reader there. */}
          <div className="flex items-center gap-1" role="list">
            {scenes.map(s => <button key={s.index} type="button" role="listitem" aria-label={`${s.index + 1}. ${story(s).headline}`} aria-current={s.index === cur ? 'step' : undefined}
              onClick={() => { setPlaying(false); goScene(s.index); }}
              className="h-1.5 rounded-full transition-all" style={{ width: s.index === cur ? 22 : 10, background: s.index <= cur ? tintOf(s.role) : 'var(--at-line)' }} />)}
            {outline && <button type="button" role="listitem" aria-label={`${O + 1}. ${m('r_outline')}`} aria-current={onOutline ? 'step' : undefined}
              onClick={() => { setPlaying(false); goScene(O); }}
              className="h-1.5 rounded-full transition-all" style={{ width: onOutline ? 22 : 10, background: onOutline ? theme.text : 'var(--at-line)' }} />}
          </div>
        </div>
      </div>
    </section>

    <Drawer open={evidence} onClose={() => setEvidence(false)} width={440} title={<span className="text-sm">{m('eTitle')}</span>} destroyOnHidden>
      {outline && onOutline ? <OutlineEvidence outline={outline} headline={told.headline} m={m} sourceLink={sourceLink} flow={flow} />
        : scene && <Evidence scene={scene} headline={told.headline} flow={flow} m={m} sourceLink={sourceLink} hash={hash} limitations={limitations}
        onComponent={onComponent} onEndpointStart={entering?.kind === 'HTTP_MATCH' && entering.basis !== 'FACT' ? onEndpointStart : undefined} />}
    </Drawer>
  </div>;
}

const ROW = 25, MAX_ROWS = 9, CARD_W = 360;

/** The calls of the box that does the work, by line: one row each, the one on this way marked, the others to follow. */
function OutlineCard({ outline, x, from, h, active, near, title, m, theme, still, tint, onOpen, onFollow }: {
  outline: Outline; x: number; from: { x: number; y: number }; h: number; active: boolean; near: boolean; title: string; m: M; theme: DiagramTheme; still: boolean;
  tint: (n: FlowNode) => string; onOpen: () => void; onFollow: (e: FlowEdge) => void;
}) {
  const rows = outline.calls.slice(0, MAX_ROWS), more = outline.calls.length - rows.length;
  const ch = 42 + rows.length * ROW + (more > 0 ? 20 : 0);
  const top = Math.max(8, Math.min(h - ch - 8, h / 2 - ch / 2)), left = x - CARD_W / 2;
  const d = `M${from.x + TILE_W / 2 + 4} ${from.y} C${from.x + TILE_W} ${from.y} ${left - 40} ${top + 21} ${left - 6} ${top + 21}`;
  return <g className={still ? undefined : 'at-scene'} style={{ opacity: active ? 1 : near ? 0.7 : 0.3 }}>
    <path d={d} fill="none" stroke={active ? theme.focus : theme.edge} strokeOpacity={active ? 0.8 : 0.35} strokeWidth={1.6} strokeDasharray="2 5" />
    <g onClick={active ? undefined : onOpen} cursor={active ? undefined : 'pointer'}>
      <rect x={left} y={top} width={CARD_W} height={ch} rx={16} fill={theme.card} stroke={active ? theme.text : theme.cardStroke} strokeWidth={active ? 2 : 1.2} filter={active ? 'url(#jt-lift)' : undefined} />
      <text x={left + 16} y={top + 26} fill={theme.text} fontSize={12.5} fontWeight={700} fontFamily={theme.sans}>{clip(title, 40)}</text>
    </g>
    {rows.map((c, i) => {
      // A method of the same class is named by its method alone: snapshotFiles(), not OnboardingGuideService.snapshotFiles.
      const own = codeTitle(outline.node.name, outline.node.file).title, called = codeTitle(c.node.name, c.node.file);
      const y = top + 42 + i * ROW, label = called.member ? (called.title === own ? `${called.member}()` : `${called.title}.${called.member}()`) : called.title;
      return <g key={c.edge.id} transform={`translate(${left}, ${y})`} onClick={active && !c.onWay ? () => onFollow(c.edge) : undefined}
        cursor={active && !c.onWay ? 'pointer' : undefined} className={active && !c.onWay ? 'at-outline-row' : undefined}>
        <title>{`${c.node.name}${c.edge.at ? ` · ${fileOf(c.edge.at.file)}:${c.edge.at.line}` : ''}${c.edge.condition ? ` · ${m('cond', { cond: c.edge.condition })}` : ''}`}</title>
        <rect x={8} y={2} width={CARD_W - 16} height={ROW - 4} rx={8} fill={c.onWay ? theme.focus : 'transparent'} fillOpacity={c.onWay ? 0.1 : 0} />
        <text x={18} y={ROW / 2 + 4} fill={theme.muted} fontSize={10.5} fontFamily={theme.mono}>{c.edge.at ? `:${c.edge.at.line}` : '  ?'}</text>
        <circle cx={58} cy={ROW / 2} r={4} fill={tint(c.node)} />
        <text x={68} y={ROW / 2 + 4} fill={c.onWay ? theme.focus : theme.text} fontSize={11.5} fontWeight={c.onWay ? 700 : 500} fontFamily={theme.mono}>{clip(label, c.onWay || c.edge.condition ? 26 : 38)}</text>
        {c.onWay ? <text x={CARD_W - 18} y={ROW / 2 + 4} textAnchor="end" fill={theme.focus} fontSize={10} fontFamily={theme.sans}>✓ {m('seen')}</text>
          : c.edge.condition ? <text x={CARD_W - 18} y={ROW / 2 + 4} textAnchor="end" fill={theme.route} fontSize={10} fontFamily={theme.mono}>{clip(m('cond', { cond: c.edge.condition }), 18)}</text> : null}
      </g>;
    })}
    {more > 0 && <text x={left + 18} y={top + 42 + rows.length * ROW + 12} fill={theme.muted} fontSize={10.5} fontFamily={theme.sans}>{m('o_more', { n: more })}</text>}
  </g>;
}

/** Level 3 of the outline: each call with its line, basis, condition and source. */
function OutlineEvidence({ outline, headline, m, sourceLink, flow }: { outline: Outline; headline: string; m: M; sourceLink?: SourceLink; flow: FeatureFlow }) {
  return <div className="space-y-4 text-sm">
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)]">{m('r_outline')}</p>
      <h3 className="font-semibold text-[var(--at-text-strong)]">{headline}</h3>
    </div>
    <ol className="space-y-2">{outline.calls.map(c => <li key={c.edge.id} className="space-y-1 rounded-lg border border-[var(--at-line)] p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-all font-mono text-xs font-semibold text-[var(--at-text-strong)]">{c.node.name}{c.onWay ? ` · ${m('seen')}` : ''}</p>
        <BasisTag basis={c.edge.basis} m={m} />
      </div>
      <p className="text-xs text-[var(--at-muted)]">{m(`t_${c.edge.timing}`)}{c.edge.condition ? ` · ${m('cond', { cond: c.edge.condition })}` : ''}</p>
      {c.edge.at && <SourceLine label={m('callSite')} file={c.edge.at.file} line={c.edge.at.line} link={sourceLink} m={m} />}
    </li>)}</ol>
    <p className="text-xs text-[var(--at-muted)]">{m('s_outline', { file: fileOf(outline.node.file ?? flow.entry.file) })}</p>
  </div>;
}

function ConnectionLabel({ x, y, text, theme, async }: { x: number; y: number; text: string; theme: DiagramTheme; async: boolean }) {
  const w = text.length * 6.6 + (async ? 30 : 18);
  return <g transform={`translate(${x}, ${y - 16})`} className="at-fade-up">
    <rect x={-w / 2} y={-11} width={w} height={22} rx={11} fill={theme.background} stroke={theme.focus} strokeWidth={1.2} />
    <text x={async ? 6 : 0} y={4} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={theme.focus} fontFamily={theme.sans}>{async ? '⚡ ' : ''}{text}</text>
  </g>;
}

/** The end of a path, where the file's name is: …/services/OnboardingGuideService.ts. */
const tail = (file: string) => { const p = file.split('/'); return p.length > 3 ? `…/${p.slice(-2).join('/')}` : file; };
const clip = (s: string, n: number) => s.length > n ? `${s.slice(0, n - 1)}…` : s;

/** How a box is named on the stage. */
function nameOf(n: FlowNode, flow: FeatureFlow): { title: string; member?: string } {
  if (n.kind === 'endpoint') return { title: `${flow.entry.method} ${shortPath(flow.entry.path)}` };
  if (n.kind === 'screen') return { title: n.componentName ?? n.name };
  if (n.kind === 'action') return { title: n.name.split(' · ').pop() ?? n.name };
  return codeTitle(n.name, n.file);
}

/** The word on the line the reader is following: what the call does. */
function linkWord(e: FlowEdge, m: M, flow: FeatureFlow, screen?: StageScreen): string {
  switch (e.kind) {
    case 'HTTP_MATCH': return m('l_http', { method: flow.entry.method });
    case 'UI_EVENT': return m('l_event', { event: screen?.event ?? '' });
    case 'DATABASE_READ': return m('l_reads');
    case 'DATABASE_WRITE': return m('l_writes');
    case 'DATABASE_ACCESS': return m('l_uses');
    case 'ROUTE_HANDLER': return m('l_handles');
    case 'EXTERNAL_API': return m('l_out');
    case 'FUNCTION_CALL': case 'METHOD_CALL': return e.timing === 'await' ? m('l_awaits') : e.timing === 'callback' ? m('l_callback') : m('l_calls');
    default: return m('l_then');
  }
}

/** The middleware a route declares, from the flow's MIDDLEWARE edges (not those registered with use(), see the limits). */
const guardsOf = (flow: FeatureFlow, node: FlowNode) => flow.edges.filter(e => e.source === node.id && e.kind === 'MIDDLEWARE')
  .map(e => ({ edge: e, node: flow.nodes.find(n => n.id === e.target) })).filter((g): g is { edge: FlowEdge; node: FlowNode } => !!g.node);

/** The headline and sentence of a scene, from its steps and nothing else. */
function tell(s: Scene, ctx: { m: M; flow: FeatureFlow; screen?: StageScreen; storeOf: (n: FlowNode) => string | undefined; first: boolean }): { headline: string; sentence: string } {
  const { m, flow, screen } = ctx;
  const lead = named(s), n = lead.node;
  const name = nameOf(n, flow).title;
  const where = n.componentName ? m('s_code', { component: n.componentName }) : m('s_codeNone', { file: fileOf(n.file) });
  const grouped = s.steps.length > 1 ? ` ${m('s_grouped', { n: s.steps.length, names: s.steps.map(x => codeTitle(x.node.name, x.node.file).title + (codeTitle(x.node.name, x.node.file).member ? `.${codeTitle(x.node.name, x.node.file).member}` : '')).join(' → ') })}` : '';
  switch (s.role) {
    case 'screen': return { headline: m('h_screen', { name: humanize(screen?.name ?? n.componentName ?? n.name) }), sentence: m('s_screen', { path: screen?.path ?? n.name }) };
    case 'trigger': {
      const event = screen?.event ?? '', file = fileOf(screen?.file ?? n.file);
      if (screen?.kind === 'effect') return { headline: m('h_open'), sentence: m('s_open', { file, event }) };
      if (screen?.kind === 'navigation') return { headline: m('h_navigation'), sentence: m('s_navigation', { event, file }) };
      return screen?.labelSource === 'text'
        ? { headline: m('h_action', { label: screen.actionName }), sentence: m('s_action', { event }) }
        : { headline: m('h_symbol', { label: screen?.actionName ?? n.name }), sentence: m('s_symbol', { event }) };
    }
    case 'client': return { headline: m('h_client'), sentence: m('s_client', { names: s.steps.map(x => x.node.name).join(' → ') }) };
    case 'request': return {
      headline: m(ctx.first ? 'h_requestFirst' : 'h_request', { method: flow.entry.method, path: flow.entry.path }),
      sentence: [m('s_request', { file: `${fileOf(flow.entry.file)}:${flow.entry.line}` }),
        ...(guardsOf(flow, n).length ? [m('s_guards', { names: guardsOf(flow, n).map(g => g.node.name).join(', ') })] : [])].join(' '),
    };
    case 'handler': return { headline: m('h_handler', { name }), sentence: where + grouped };
    case 'use-case': return { headline: m('h_useCase', { name }), sentence: where + grouped };
    case 'service': return { headline: m('h_service', { name }), sentence: where + grouped };
    case 'code': return { headline: m('h_code', { name }), sentence: where + grouped };
    case 'callback': return { headline: m('h_callback'), sentence: m('s_callback', { file: `${fileOf(n.file)}${n.startLine ? `:${n.startLine}` : ''}` }) };
    case 'data': {
      const store = n.kind === 'model' ? ctx.storeOf(n) : undefined;
      const kind = lead.via?.kind === 'DATABASE_WRITE' ? 'write' : lead.via?.kind === 'DATABASE_READ' ? 'read' : 'use';
      const from = lead.via?.at ? fileOf(lead.via.at.file) : '';
      return {
        headline: store ? m(`h_${kind}`, { model: n.name, store }) : m(`h_${kind}Bare`, { model: n.name }),
        sentence: from ? m('s_data', { file: `${from}:${lead.via!.at!.line}` }) : (n.note ? flowNoteText(n.note, m.language) : ''),
      };
    }
    case 'external': return { headline: m('h_external', { name: n.name }), sentence: n.note ? flowNoteText(n.note, m.language) : '' };
    case 'async': return { headline: m('h_async'), sentence: n.note ? flowNoteText(n.note, m.language) : n.name };
    case 'unresolved': return { headline: m('h_unresolved'), sentence: n.note ? flowNoteText(n.note, m.language) : n.name };
  }
}

function BasisTag({ basis, m }: { basis: FlowBasis; m: M }) {
  return <Tooltip title={m(`basis${basis}`)}><Tag color={BASIS_TONE[basis]} className="!m-0 font-mono !text-[10px] tracking-wider">{basis}</Tag></Tooltip>;
}
function SourceLine({ label, file, line, link, m }: { label: string; file: string; line?: number; link?: SourceLink; m: M }) {
  const href = link?.(file, line);
  return <div className="min-w-0">
    <p className="text-[11px] text-[var(--at-muted)]">{label}</p>
    <p className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 truncate font-mono text-xs text-[var(--at-text)]" title={`${file}${line ? `:${line}` : ''}`}>{tail(file)}{line ? `:${line}` : ''}</span>
      {href && <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-0.5 text-xs text-[var(--at-link)] hover:underline"><ExternalLink size={11} aria-hidden />{m('viewSource')}</a>}
    </p>
  </div>;
}

/** Level 3: every step the scene gathers, with its files, lines, basis and notes, and how the flow was read. */
function Evidence({ scene, headline, flow, m, sourceLink, hash, limitations, onComponent, onEndpointStart }: {
  scene: Scene; headline: string; flow: FeatureFlow; m: M; sourceLink?: SourceLink; hash: string; limitations: string[];
  onComponent?: (containerId: string, componentId: string) => void; onEndpointStart?: () => void;
}) {
  const byId = new Map(flow.nodes.map(n => [n.id, n]));
  const label = (n?: FlowNode) => !n ? '' : n.kind === 'endpoint' ? `${flow.entry.method} ${flow.entry.path}` : n.name;
  return <div className="space-y-4 text-sm">
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)]">{m(`r_${scene.role}`)}</p>
      <h3 className="font-semibold text-[var(--at-text-strong)]">{headline}</h3>
    </div>
    {scene.doubts.length > 0 && <section className="rounded-lg border border-[var(--at-line)] bg-[var(--at-panel-2)] p-3">
      <h4 className="mb-1 text-xs font-semibold text-[var(--at-warn)]">{m('doubts')}</h4>
      <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--at-text)]">{scene.doubts.map(d => <li key={d}>{m(`d_${d}`)}</li>)}</ul>
      {onEndpointStart && <Tooltip title={m('fromEndpointHelp')}><Button size="small" className="mt-2" onClick={onEndpointStart}>{m('fromEndpoint')}</Button></Tooltip>}
    </section>}
    <ol className="space-y-3">{scene.steps.map(({ node: n, via }) => <li key={n.id} className="space-y-2 rounded-lg border border-[var(--at-line)] p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-all font-mono text-xs font-semibold text-[var(--at-text-strong)]">{label(n)}</p>
        <BasisTag basis={n.basis} m={m} />
      </div>
      {n.role && <p className="text-xs text-[var(--at-muted)]">{m('k_role', { role: humanize(n.role) })}</p>}
      {n.file ? <SourceLine label={m('declared')} file={n.file} line={n.startLine} link={sourceLink} m={m} /> : <p className="text-xs text-[var(--at-muted)]">{m('noFile')}</p>}
      {via && <div className="space-y-1 border-t border-[var(--at-line)] pt-2">
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--at-muted)]">
          {isAsyncBoundary(via) && <Zap size={12} aria-hidden className="text-[var(--at-warn)]" />}
          <span>{m('reachedBy', { from: label(byId.get(via.source)) })} · {m(`t_${via.timing}`)}{via.count > 1 ? ` · ×${via.count}` : ''}</span><BasisTag basis={via.basis} m={m} />
        </p>
        {via.at && <SourceLine label={m('callSite')} file={via.at.file} line={via.at.line} link={sourceLink} m={m} />}
        {via.via && <p className="break-all font-mono text-[11px] text-[var(--at-muted)]">{via.via}</p>}
        {via.condition && <p className="font-mono text-[11px] text-[var(--at-muted)]">? {via.condition}</p>}
      </div>}
      {n.kind === 'endpoint' && guardsOf(flow, n).length > 0 && <div className="space-y-1 border-t border-[var(--at-line)] pt-2">
        <p className="text-[11px] text-[var(--at-muted)]">{m('guards')}</p>
        {guardsOf(flow, n).map(g => <div key={g.edge.id} className="flex items-start justify-between gap-2">
          {g.node.file ? <SourceLine label={g.node.name} file={g.node.file} line={g.node.startLine} link={sourceLink} m={m} /> : <span className="font-mono text-xs">{g.node.name}</span>}
          <BasisTag basis={g.edge.basis} m={m} />
        </div>)}
      </div>}
      {n.note && <p className="text-xs text-[var(--at-muted)]"><span className="font-medium text-[var(--at-text)]">{m('note')}: </span>{flowNoteText(n.note, m.language)}</p>}
      {n.candidates?.length ? <div className="text-xs"><p className="text-[var(--at-muted)]">{m('candidates')} ({n.candidates.length})</p>
        {n.candidates.map(c => <SourceLine key={`${c.file}:${c.line}`} label={c.name} file={c.file} line={c.line} link={sourceLink} m={m} />)}</div> : null}
      {n.componentId && n.containerId && onComponent && <Button size="small" icon={<Boxes size={13} aria-hidden />} onClick={() => onComponent(n.containerId!, n.componentId!)}>{m('component')}</Button>}
    </li>)}</ol>
    <section className="space-y-1.5 border-t border-[var(--at-line)] pt-3 text-xs text-[var(--at-muted)]">
      <p className="font-mono">{m('provenance', { hash, analysis: flow.analysisVersion, flow: flow.flowVersion })}</p>
      <p>{m('staticHelp', { hash })}</p>
      {limitations.length > 0 && <><p className="pt-1 font-medium text-[var(--at-text)]">{m('limits')}</p><ul className="list-disc space-y-0.5 pl-4">{limitations.map(l => <li key={l}>{l}</li>)}</ul></>}
    </section>
  </div>;
}
