import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Drawer, Tag, Tooltip } from 'antd';
import { Check, ChevronLeft, ChevronRight, CornerUpLeft, ExternalLink, FileSearch, Footprints, ListOrdered, Pause, Play, Presentation, Boxes, TriangleAlert, Workflow, X, Zap } from 'lucide-react';
import type { ComponentType, KeyboardEvent, ReactNode, RefObject } from 'react';
import type { DiagramTheme } from '@/features/architecture/theme';
import type { FeatureFlow, FlowBasis, FlowEdge, FlowNode } from '@/features/c4/flow';
import { flowNoteText, isAsyncBoundary } from '@/features/c4/flow';
import type { JourneyStep } from '@/features/c4/journey';
import type { C4Element } from '@/features/c4/types';
import type { Walk } from '@/features/c4/journey-walk';
import { buildScenes, sceneOf, codeTitle, SCENE_MS, conditionNote, humanize, lanesOf, outlineOf, rowsShown, sceneBranches, sceneOfStep, stepRole, type ConditionNote, type Lane, type Outline, type Scene, type SceneRole } from '@/features/c4/story';
import { conclusionFor, namedFor, type PlainConclusion } from '@/features/c4/journey-notes';
import { useJourneyRepository } from './journey-scope';
import { defineMessages, useMessages } from '@/i18n/define';
import JourneyArt from './JourneyArt';
import type { SourceLink } from './C4Inspector';
import { useStill } from './useStill';
import { useChooseViewMode, useSimple } from '@/features/view-mode';
import { plainDoubt, plainLink, plainStory, plainTile } from '@/features/c4/journey-plain';
import { PLAIN_MSG, say } from './journey-plain-words';
import ConclusionBoard, { ResultExample } from './ConclusionBoard';

const MSG = defineMessages({
  static: 'Static reconstruction', staticHelp: 'Rebuilt from the code at commit {hash}: the calls the code makes along this way, in that order. It is not a request watched while the system ran.',
  whole: 'Full flow', wholeHelp: 'See every call of this flow on the diagram, with this journey lit', exit: 'Exit', exitHelp: 'Leave the journey',
  prev: 'Previous', next: 'Next', finish: 'Done', finishHelp: 'Leave the journey and see the whole flow', other: 'Explore another feature', otherHelp: 'Back to the list of features', play: 'Play', pause: 'Pause', evidence: 'Evidence', evidenceHelp: 'The code behind this step: files, lines, how each call was found',
  of: '{i} of {n}', end: 'The journey ends here.', alsoCalls: 'Also calls', alsoHelp: 'Static analysis does not tell which of these runs first. Choose one to follow it instead.',
  more: '+{n} more', fewer: 'Fewer',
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
  eTitle: 'Evidence for this step', basis: 'Basis', declared: 'Declared in', callSite: 'Called at', restsOn: 'The lines it rests on', at_read: 'Read at', at_write: 'Written at', at_use: 'Used at', at_out: 'Outside call at', at_call: 'Called at', reachedBy: 'Reached from {from}', noFile: 'No file was recorded for this box.',
  viewSource: 'View source', component: 'Open its component (C3)', candidates: 'Candidates, none chosen', note: 'Note', doubts: 'Why this is not certain',
  fromEndpoint: 'Start from the endpoint instead', fromEndpointHelp: 'The server’s side is read from its own code; only the link from the page to it is uncertain.',
  provenance: 'Commit {hash} · analysis {analysis} · flow {flow}', limits: 'Limits of this flow',
  basisFACT: 'Resolved from the code: by the TypeScript compiler, or by the types written in Java or Kotlin code.', basisINFERENCE: 'Concluded by a rule; it can be wrong.',
  basisAMBIGUOUS: 'Several candidates fit; none is chosen.', basisUNKNOWN: 'Not resolved from the code.',
  sayFACT: 'read from the code', sayINFERENCE: 'inferred', sayAMBIGUOUS: 'several candidates', sayUNKNOWN: 'not determined',
  k_role: '{role} (read from its folder)',
  t_sync: 'called directly', t_await: 'awaited', 't_fire-and-forget': 'started, not awaited', t_deferred: 'run later', t_callback: 'inside a callback',
  l_http: '{method} request', l_reads: 'reads', l_writes: 'writes', l_uses: 'uses', l_calls: 'calls', l_awaits: 'awaits', l_callback: 'calls back', l_handles: 'handled by', l_event: 'on {event}', l_out: 'calls out', l_then: 'then',
  stage: 'Journey: {title}. Step {i} of {n}. Use the arrow keys to move.',
  back: 'Back to the branch point', backHelp: 'Return to where you chose another call, as you left it (Backspace)',
  following: 'Following {name}', line: 'line {n}',
  r_outline: 'Looking back', h_outline: 'The calls in {name}',
  s_outlineNeutral: '{name} makes {n} calls. Static analysis gives their names and lines, not what they are for: open the list to follow one.',
  checked: 'Summary checked against the code', seeCalls: 'See the calls ({n})', closeList: 'Close the list',
  listBasis: 'Static reconstruction. A call without a tag is FACT (resolved from the code); INFERENCE is a rule-based conclusion that may be wrong.',
  byLine: 'Sorted by line in the code', byLineHelp: 'the order the code is written in, not a run that was watched',
  d_cond: '{n} of them sit in a branch (see each one).', seen: 'on this way', citedRow: 'cited in the summary', pickedRow: 'chosen', followThis: 'Follow {name}',
  ruleAt: '{name} is written in', o_title: 'The calls in {name}', o_more: '+{n} more calls: open the list', proofLine: '{name} is called at', rawCond: 'Branch as written',
  c_when: 'when {test} holds', c_unless: 'when {test} does not hold', c_nullish: 'when {test} is null or undefined', c_case: 'in case {test}', c_default: 'in the default case',
  c_catch: 'when an error is caught', c_unknown: 'Conditional · see the code',
  present: 'Present', presentHelp: 'Hide the workspace’s bars to present the journey', presentOff: 'Stop presenting (Esc)', checkedName: 'name checked by the team',
}, {
  static: 'Tái dựng tĩnh', staticHelp: 'Dựng lại từ mã nguồn tại commit {hash}: các lời gọi mà mã thực hiện trên đường này, theo đúng thứ tự đó. Đây không phải một request được quan sát khi hệ thống chạy.',
  whole: 'Toàn bộ luồng', wholeHelp: 'Xem mọi lời gọi của luồng này trên sơ đồ, hành trình vẫn được tô sáng', exit: 'Thoát', exitHelp: 'Rời hành trình',
  prev: 'Trước', next: 'Tiếp', finish: 'Hoàn thành', finishHelp: 'Rời hành trình và xem toàn bộ luồng', other: 'Khám phá chức năng khác', otherHelp: 'Về danh sách chức năng', play: 'Phát', pause: 'Dừng', evidence: 'Bằng chứng', evidenceHelp: 'Phần mã đứng sau bước này: tệp, dòng, cách tìm ra từng lời gọi',
  of: '{i}/{n}', end: 'Hành trình kết thúc ở đây.', alsoCalls: 'Còn gọi', alsoHelp: 'Phân tích tĩnh không cho biết cái nào chạy trước. Chọn một cái để đi theo nó.',
  more: '+{n} nữa', fewer: 'Thu gọn',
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
  eTitle: 'Bằng chứng của bước này', basis: 'Căn cứ', declared: 'Khai báo ở', callSite: 'Được gọi ở', restsOn: 'Dòng làm căn cứ', at_read: 'Đọc ở', at_write: 'Ghi ở', at_use: 'Dùng ở', at_out: 'Gọi ra ngoài ở', at_call: 'Gọi ở', reachedBy: 'Đi tới từ {from}', noFile: 'Ô này không có tệp được ghi lại.',
  viewSource: 'Xem mã nguồn', component: 'Mở thành phần chứa nó (C3)', candidates: 'Các ứng viên, chưa chọn', note: 'Ghi chú', doubts: 'Vì sao chưa chắc chắn',
  fromEndpoint: 'Bắt đầu từ endpoint', fromEndpointHelp: 'Phía server được đọc từ chính mã của nó; chỉ mối nối từ trang tới server là chưa chắc.',
  provenance: 'Commit {hash} · phân tích {analysis} · luồng {flow}', limits: 'Giới hạn của luồng này',
  basisFACT: 'Xác định được từ mã nguồn: bằng trình biên dịch TypeScript, hoặc theo kiểu viết trong mã Java, Kotlin.', basisINFERENCE: 'Kết luận theo một quy tắc; có thể sai.',
  basisAMBIGUOUS: 'Có nhiều ứng viên phù hợp; không chọn ứng viên nào.', basisUNKNOWN: 'Không xác định được từ mã nguồn.',
  sayFACT: 'đọc từ mã', sayINFERENCE: 'suy luận', sayAMBIGUOUS: 'nhiều ứng viên', sayUNKNOWN: 'chưa xác định',
  k_role: '{role} (suy ra từ thư mục)',
  t_sync: 'gọi trực tiếp', t_await: 'có await', 't_fire-and-forget': 'khởi chạy, không await', t_deferred: 'chạy sau', t_callback: 'trong callback',
  l_http: 'request {method}', l_reads: 'đọc', l_writes: 'ghi', l_uses: 'dùng', l_calls: 'gọi', l_awaits: 'await', l_callback: 'gọi lại', l_handles: 'xử lý bởi', l_event: 'khi {event}', l_out: 'gọi ra ngoài', l_then: 'rồi',
  stage: 'Hành trình: {title}. Bước {i}/{n}. Dùng phím mũi tên để di chuyển.',
  back: 'Về điểm rẽ', backHelp: 'Quay lại đúng chỗ bạn đã chọn lời gọi khác, giữ nguyên như lúc rời (phím Backspace)',
  following: 'Đang theo {name}', line: 'dòng {n}',
  r_outline: 'Xem lại', h_outline: 'Các lời gọi trong {name}',
  s_outlineNeutral: '{name} gọi {n} việc. Phân tích tĩnh cho biết tên và dòng của chúng, không cho biết chúng nhằm mục đích gì: mở danh sách để đi theo một việc.',
  checked: 'Tóm tắt đã đối chiếu với mã', seeCalls: 'Xem các lời gọi ({n})', closeList: 'Đóng danh sách',
  listBasis: 'Tái dựng tĩnh. Lời gọi không có nhãn là FACT (xác định được từ mã nguồn); INFERENCE là kết luận theo quy tắc, có thể sai.',
  byLine: 'Sắp theo dòng mã', byLineHelp: 'thứ tự mã được viết, không phải một lần chạy được quan sát',
  d_cond: '{n} lời gọi nằm trong một nhánh điều kiện (xem từng dòng).', seen: 'đang ở đường này', citedRow: 'được dẫn trong tóm tắt', pickedRow: 'đã chọn', followThis: 'Đi theo {name}',
  ruleAt: '{name} được viết ở', o_title: 'Các lời gọi trong {name}', o_more: '+{n} lời gọi nữa: mở danh sách', proofLine: '{name} được gọi ở', rawCond: 'Nhánh như viết trong mã',
  c_when: 'khi {test} đúng', c_unless: 'khi {test} sai', c_nullish: 'khi {test} là null hoặc undefined', c_case: 'ở case {test}', c_default: 'ở nhánh default',
  c_catch: 'khi bắt được lỗi', c_unknown: 'Có điều kiện · xem mã',
  present: 'Trình chiếu', presentHelp: 'Ẩn các thanh của không gian làm việc để trình chiếu hành trình', presentOff: 'Thôi trình chiếu (Esc)', checkedName: 'tên do nhóm đối chiếu',
});
type M = ReturnType<typeof useMessages<typeof MSG.en>>;

const BASIS_TONE: Record<FlowBasis, string> = { FACT: 'success', INFERENCE: 'processing', AMBIGUOUS: 'warning', UNKNOWN: 'default' };
const TILE_W = 120, TILE_H = 92, GAP = 228;

export interface StageScreen { name: string; path: string; actionName: string; event: string; kind: 'action' | 'effect' | 'navigation'; labelSource: 'text' | 'key' | 'symbol'; file: string }
interface Props {
  flow: FeatureFlow;
  steps: JourneyStep[];
  /** The journey step shown (a scene shows the steps it gathers). */
  at: number;
  /** Show a step; `outline`: the review of a function's calls (after the last scene), `list`: with its list open. */
  onStep: (step: number, view?: { outline?: boolean; list?: boolean }) => void;
  /** The review of a function's calls is shown, and its list is open. */
  outline?: boolean;
  list?: boolean;
  onList: (open: boolean) => void;
  /** Follow another call of the box at step `from` instead of the way's own. */
  onBranch: (edge: FlowEdge, from: number, rest?: FlowEdge[]) => void;
  /** The edge followed by the reader's last choice. */
  chosen?: string;
  /** Returns to the place left for another call, as it was; absent when the reader has not left one. */
  onBack?: () => void;
  /** After going back: the call to give the focus to (a new `n` each time). */
  refocus?: { id: string; /** The call and the ones after it, when it was followed to one of several ends. */ way?: string; n: number };
  /** Every way the reader was on, as edge ids. */
  went?: string[][];
  /** Steps the reader chose (they start a scene of their own). */
  breaks?: number[];
  /** The way first taken, before any other call was chosen: its lanes stay on the stage. */
  baseSteps?: JourneyStep[];
  onExit: () => void;
  /** Back to "what would you like to understand?", offered on the last scene. */
  onOther?: () => void;
  onWhole: () => void;
  /** Starts the journey from the endpoint, when the page-to-server link is not confirmed. */
  onEndpointStart?: () => void;
  onComponent?: (containerId: string, componentId: string, from: EvidenceAt) => void;
  title: string;
  /** The page the journey starts on, under the title. */
  subtitle?: string;
  /** The title's words were checked by the team (journey-notes). */
  titleChecked?: boolean;
  /** Presentation mode (the workspace's bars hidden). */
  presenting?: boolean;
  onPresent?: (on: boolean) => void;
  lanes: Record<Lane, string>;
  hash: string;
  limitations: string[];
  screen?: StageScreen;
  sourceLink?: SourceLink;
  theme: DiagramTheme;
  /** Draws the journey instead of the stage below: the same scenes, words, evidence and ways on, in another look (on trial, see JourneyView). */
  look?: ComponentType<StageLook>;
  /** For the look: the applications of the snapshot, and the place the reader is at, to come back to (see C4FeatureFlow). */
  elements?: readonly C4Element[];
  walk?: Walk;
}

/** Where in the journey a piece of evidence was opened: its own box and call, with the scene or the branch it was given for. */
export interface EvidenceAt { node: string; edge?: string; scene?: number; branch?: { title: string; edges: FlowEdge[] } }

/** One scene, said: what the look draws. The names in the code are given on the expert pages only. */
export interface StageTile {
  scene: Scene;
  label: string;
  /** Under the name: the method, or what else the scene gathers. */
  under?: string;
  /** What kind of step it is, in the words of the code. */
  kind: string;
  headline: string;
  sentence: string;
  /** The headline in plain words, whatever the page: the answer at the end is made of these. */
  plain: string;
  /** How the scene is reached from the one before. */
  link?: { text: string; unsure: boolean; async: boolean };
}
export interface StageLook {
  elements?: readonly C4Element[];
  walk?: Walk;
  flow: FeatureFlow;
  tiles: StageTile[];
  /** The scene shown; `tiles.length` is the end, where the journey answers. */
  cur: number;
  simple: boolean;
  screen?: StageScreen;
  hash: string;
  laneNames: Record<Lane, string>;
  go: (scene: number) => void;
  playing: boolean;
  onPlay: () => void;
  doubt?: { text: string; async: boolean };
  /** Other calls of the scene, to follow instead (expert pages). */
  calls: { id: string; name: string; title: string; follow: () => void }[];
  /** The other call being followed, and the way back from it. */
  following?: string;
  onBack?: () => void;
  /** The same call as an edge; following a call (and the calls after it) from a step of the way; a note's words for a part. */
  followed?: FlowEdge;
  went: readonly (readonly string[])[];
  follow: (edge: FlowEdge, from: number, rest?: FlowEdge[]) => void;
  named: (n: FlowNode) => { what: string; purpose?: string } | undefined;
  /** What the checked note concludes, and the call each of its steps is proved by; the workspace's own result, drawn. */
  conclusion?: { plain?: PlainConclusion; text: string; proofs: (string | undefined)[]; result?: ReactNode };
  /** The calls of the function that does the work: how many, who makes them, their list when it is open. */
  outline?: { name: string; n: number; list?: ReactNode; onList: () => void };
  /** Where the words come from. */
  sources: string;
  staticHelp: string;
  /** The evidence of the scene shown, or of the scene or call asked for, when it is open. */
  proof?: ReactNode;
  onProof: (at?: { edge?: string; scene?: number; /** Calls off the way, told as one thing. */ branch?: { title: string; /** The call that is the branch. */ call: string; edges: FlowEdge[] } }) => void;
  onProofClose: () => void;
  presenting?: boolean;
  onPresent?: (on: boolean) => void;
  onWhole: () => void;
  onExit: () => void;
  onOther?: () => void;
  /** The element that takes the arrow keys and the space bar. */
  stageRef: RefObject<HTMLDivElement | null>;
  onKey: (e: KeyboardEvent) => void;
}

type ProofAsk = { scene?: number; branch?: { title: string; /** The call that is the branch. */ call: string; edges: FlowEdge[] } };
const fileOf = (path?: string) => path ? path.split('/').pop()! : '';
const shortPath = (path: string) => {
  const parts = path.split('/').filter(Boolean);
  return path.length > 30 && parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : path;
};
/** The step that names a scene: the first that is neither a React hook nor an unnamed function. */
const named = (scene: Scene) => scene.steps.find(s => !/^use[A-Z]/.test(s.node.name) && s.node.name !== '(anonymous)') ?? scene.steps[0];
/** Chips of other calls shown at once; the rest in a menu. */
const CHIPS = 4;
/** A lane the journey has not reached yet is drawn this high, so the lanes it is on fill the stage. */
const LANE_SMALL = 44;

/**
 * A Feature Journey as a story: one scene at a time on a wide stage, the web application, the server and the data as
 * lanes, the camera moving with the reader; one sentence per scene, the uncertainty that bears on it, and the evidence
 * one click away. Every scene is made of the flow's own steps (see buildScenes); nothing here adds a call. After the
 * last scene, a look back at the calls of the function that does the work (outlineOf), with their list on request.
 */
export default function JourneyStage(props: Props) {
  const { flow, steps, at, onStep, onList, onBranch, onBack, chosen, refocus, breaks, baseSteps, onExit, onOther, onWhole, onEndpointStart, onComponent, title, subtitle, titleChecked,
    presenting, onPresent, lanes: laneNames, hash, limitations, screen, sourceLink, theme, look: Look, elements, walk } = props;
  const m = useMessages(MSG);
  // The simple pages tell the same scenes in plain words (journey-plain); the expert pages keep the names in the code.
  const pm = useMessages(PLAIN_MSG);
  const simple = useSimple();
  const chooseMode = useChooseViewMode();
  const still = useStill();
  const scenes = useMemo(() => buildScenes(steps, breaks), [steps, breaks]);
  // The lanes of the way first taken stay when another call is followed, so the stage does not jump.
  const lanes = useMemo(() => {
    const base = baseSteps ? lanesOf(buildScenes(baseSteps)) : [], mine = lanesOf(scenes);
    return (['web', 'server', 'data'] as Lane[]).filter(l => base.includes(l) || mine.includes(l));
  }, [scenes, baseSteps]);
  // After the last scene: the calls of the function that does the work, looked back at (see outlineOf).
  const outline = useMemo(() => outlineOf(flow, steps), [flow, steps]);
  // Another look always ends with a scene that answers, also when no function makes two calls.
  const closes = !!outline || !!Look;
  const O = scenes.length, total = scenes.length + (closes ? 1 : 0), end = total - 1;
  const lastStep = scenes[scenes.length - 1]?.last ?? 0;
  const onOutline = closes && !!props.outline;
  const listOpen = onOutline && !!props.list;
  const cur = onOutline ? O : sceneOfStep(scenes, at);
  const scene = onOutline ? undefined : scenes[cur];
  const [play_, setPlaying] = useState(false);
  // Playing stops by itself at the end.
  const playing = play_ && cur < end;
  const [evidence, setEvidence] = useState(false);
  // The call whose line was asked for ("line 195"): the evidence opens on it.
  const [evidenceAt, setEvidenceAt] = useState<string>();
  // The scene whose evidence was asked for from another one (the answer); it holds until the reader moves on.
  const [proofOf, setProofOf] = useState<{ at: number } & ProofAsk>();
  const openEvidence = (edge?: string, of?: ProofAsk) => { setPlaying(false); setEvidenceAt(edge); setProofOf(of?.scene === undefined && !of?.branch ? undefined : { at: cur, ...of }); setEvidence(true); };
  // The scene whose other calls are all shown (the chips past the fourth); ~scene: folded by the reader.
  const [allAt, setAllAt] = useState<number>();

  const goScene = useCallback((i: number) => {
    const n = Math.max(0, Math.min(i, end));
    if (n === O && closes) { onStep(lastStep, { outline: true }); return; }
    const s = scenes[n];
    if (s) onStep(s.last);
  }, [scenes, end, O, closes, lastStep, onStep]);
  // Playing moves one scene at a time and stops at the end.
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => goScene(cur + 1), SCENE_MS);
    return () => window.clearTimeout(t);
  }, [playing, cur, goScene]);
  const play = () => { if (playing) setPlaying(false); else { if (cur >= end) goScene(0); setPlaying(true); } };

  // The stage's size, for the lanes and for keeping the current scene in the middle.
  const rootRef = useRef<HTMLDivElement>(null);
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
  // Back from another call: the focus returns to the call that had been chosen (in the list, a chip, or the menu's button).
  useEffect(() => {
    if (!refocus) return;
    const t = window.setTimeout(() => {
      const root = rootRef.current;
      const el = (refocus.way ? root?.querySelector<HTMLElement>(`[data-way="${CSS.escape(refocus.way)}"]`) : undefined) ?? root?.querySelector<HTMLElement>(`[data-edge="${CSS.escape(refocus.id)}"]`) ?? root?.querySelector<HTMLElement>('[data-more]') ?? stageRef.current;
      el?.focus({ preventScroll: true });
    }, 60);
    return () => window.clearTimeout(t);
  }, [refocus]);

  const tintOf = (role: SceneRole) => ({
    screen: theme.role.util, trigger: theme.role.util, client: theme.role.util, request: theme.focus, handler: theme.role.controller,
    'use-case': theme.role.entity, callback: theme.role.gateway, service: theme.role.service, code: theme.role.other, data: theme.role.repository,
    external: theme.role.external, async: theme.route, unresolved: theme.muted,
  })[role];

  // Lanes reached so far are full height; the others wait, small, so an empty lane never fills the stage.
  const reached = new Set<Lane>(onOutline ? lanes : scenes.slice(0, cur + 1).map(s => s.lane));
  const fullCount = lanes.filter(l => reached.has(l)).length, smallCount = lanes.length - fullCount;
  const fullH = fullCount ? Math.min(190, Math.max(128, (size.h - 16 - smallCount * LANE_SMALL) / fullCount)) : 150;
  const laneHs = lanes.map(l => reached.has(l) ? fullH : LANE_SMALL);
  const top = Math.max(0, (size.h - laneHs.reduce((a, b) => a + b, 0)) / 2);
  const laneTop = (i: number) => top + laneHs.slice(0, i).reduce((a, b) => a + b, 0);
  const yOf = (lane: Lane) => { const i = lanes.indexOf(lane); return laneTop(i) + laneHs[i] / 2 - (reached.has(lane) ? 10 : 0); };
  const xOf = (i: number) => i * GAP;
  // The review's card sits clear of the last tile; the camera centres on it there.
  const outlineX = xOf(O - 1) + TILE_W / 2 + 70 + CARD_W / 2;
  const camera = size.w / 2 - (onOutline ? outlineX : xOf(cur));

  const byId = useMemo(() => new Map(flow.nodes.map(n => [n.id, n])), [flow]);
  const storeOf = (model: FlowNode) => {
    const e = flow.edges.find(x => x.source === model.id && x.kind === 'DATABASE_ACCESS');
    return e ? byId.get(e.target)?.name : undefined;
  };
  const plainScreen = screen ? { name: screen.name, kind: screen.kind, actionName: screen.actionName, labelSource: screen.labelSource } : undefined;
  const what = title ? title.charAt(0).toLocaleLowerCase(m.language) + title.slice(1) : undefined;
  const repository = useJourneyRepository();
  // Plain words a checked note gives parts of this flow (a model's business name, a function's purpose), in its scope only.
  const noteNames = useMemo(() => {
    const find = namedFor(flow, repository), lang = m.language === 'vi' ? 'vi' : 'en';
    return (n: FlowNode) => { const e = find(n); return e && { what: e.what[lang], purpose: e.purpose?.[lang] }; };
  }, [flow, repository, m.language]);
  const plainly = (s: Scene) => {
    const p = plainStory(s, { screen: plainScreen, what, storeOf, guards: guardsOf(flow, named(s).node).length, first: s.index === 0, named: noteNames });
    return { headline: say(pm, p.headline), sentence: [say(pm, p.sentence), say(pm, p.more)].filter(Boolean).join(' ') };
  };
  const story = (s: Scene) => simple ? plainly(s) : tell(s, { m, flow, screen, storeOf, first: s.index === 0 });
  /** What a scene's tile is called, and what is written under it. */
  const tileOf = (s: Scene) => {
    const lead = named(s), { title: name, member } = s.role === 'screen' && screen ? { title: humanize(screen.name), member: undefined } : nameOf(lead.node, flow);
    // A scene of several calls names them all: their methods when they share a class, else the others after "+".
    const names = s.steps.map(x => codeTitle(x.node.name, x.node.file));
    const sameClass = names.every(n => n.title === names[0].title && n.member);
    const under = s.steps.length < 2 ? (member ? `.${clip(member, 22)}()` : undefined)
      : sameClass ? clip(names.map(n => `.${n.member}()`).join(' → '), 30)
        : clip(`+ ${s.steps.filter(x => x !== lead).map(x => nameOf(x.node, flow).title).join(' · ')}`, 30);
    // Simple: a bigger picture and what it does, no names from the code (those are in the evidence).
    return { label: simple ? say(pm, plainTile(s, { screen: plainScreen, named: noteNames })) : name, under: simple ? undefined : under };
  };
  const outlineName = outline ? (({ title: t, member: mb }) => mb ? `${t}.${mb}` : t)(nameOf(outline.node, flow)) : '';
  const conditional = outline ? outline.calls.filter(c => c.edge.condition).length : 0;
  const conclusion = useMemo(() => outline ? conclusionFor(flow, outline.node, repository) : undefined, [flow, outline, repository]);
  const cited = useMemo(() => new Set(conclusion?.cites.map(e => e.id)), [conclusion]);
  const plainDone = conclusion?.note.conclusion?.plain;
  // Each step of the board at its cited call: its "see the code" opens the evidence there, where the line it is called at
  // and the one its rule is written at are both given.
  const boardSteps = plainDone?.steps.map(st => conclusion!.cites.find(c => c.at?.line === st.line && byId.get(c.target)?.name === st.callee)?.id);
  // Who hands the work on, in plain words: the tile of the scene the reviewed function is in.
  const outlinePlain = outline ? say(pm, plainTile(scenes[sceneOfStep(scenes, outline.at)], { screen: plainScreen, named: noteNames })) : '';
  const told = scene ? story(scene) : outline && onOutline ? (simple ? {
    // The board says the conclusion; the caption does not say it again, only where each part of it comes from.
    headline: pm('c_end'),
    sentence: pm(conclusion ? 'c_sources' : 'c_sourcesNone'),
  } : {
    headline: m('h_outline', { name: outlineName }),
    sentence: conclusion ? conclusion.text[m.language === 'vi' ? 'vi' : 'en'] : m('s_outlineNeutral', { name: outlineName, n: outline.calls.length }),
  }) : undefined;
  const cond = (raw: string) => condText(conditionNote(raw, flow.flowVersion), m);

  // Calls off the way from the scene's boxes: Level 2, to follow instead. A model's own store is already in the scene's
  // sentence ("reads X from MongoDB"): not another call.
  const branches = scene ? sceneBranches(scene, steps, e => scene.role === 'data' && e.kind === 'DATABASE_ACCESS') : [];
  const follow = (e: FlowEdge, from: number, rest?: FlowEdge[]) => { setPlaying(false); onBranch(e, from, rest); };
  const chosenEdge = chosen ? flow.edges.find(e => e.id === chosen) : undefined;
  const callName = (e: FlowEdge) => { const to = byId.get(e.target); if (!to) return e.target; const t = nameOf(to, flow); return t.member ? `${t.title}.${t.member}` : t.title; };
  // A chip names a method of the caller's own class by the method alone: hotspotsFor(), not the class again.
  const chipName = (e: FlowEdge) => {
    const from = byId.get(e.source), to = byId.get(e.target);
    if (!from || !to) return callName(e);
    const a = codeTitle(from.name, from.file), b = codeTitle(to.name, to.file);
    return b.member && a.title === b.title ? `${b.member}()` : callName(e);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const on = e.target as HTMLElement;
    // On a control the space bar is the control's own, and while typing so are the arrows.
    if (on.closest('input, select, textarea, [contenteditable="true"]') || (e.key === ' ' && on.closest('button, a[href], summary, [role="button"]'))) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); setPlaying(false); goScene(cur + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); setPlaying(false); goScene(cur - 1); }
    else if (e.key === ' ') { e.preventDefault(); play(); }
  };
  // Backspace goes back wherever the focus is in the journey (on a chip, in the list), except while typing.
  const onRootKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'Backspace' || !onBack || (e.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return;
    e.preventDefault(); setPlaying(false); onBack();
  };

  if (!told && !Look) return null;
  const doubt = scene?.doubts[0];
  const doubtText = scene ? (simple ? say(pm, plainDoubt(scene)) : doubt ? m(`d_${doubt}`) : '') : '';
  const eyebrowTint = scene ? tintOf(scene.role) : theme.muted;
  // Past four, the other calls are shown on request; coming back to one of them, they are all shown.
  const hiddenChips = branches.slice(CHIPS);
  const allChips = allAt === cur || (allAt !== ~cur && !!refocus && hiddenChips.some(b => b.edge.id === refocus.id));
  const shownChips = allChips ? branches : branches.slice(0, CHIPS);
  const showAll = () => {
    setAllAt(cur);
    window.setTimeout(() => rootRef.current?.querySelector<HTMLElement>(`[data-edge="${CSS.escape(hiddenChips[0].edge.id)}"]`)?.focus(), 0);
  };

  const list = outline && listOpen && !simple && <OutlineList outline={outline} name={outlineName} m={m} chosen={chosen} cited={cited} cond={cond} focusFirst={!refocus}
    onFollow={e => follow(e, outline.at)} onClose={() => { onList(false); stageRef.current?.focus({ preventScroll: true }); }} />;
  const asked = proofOf?.at === cur ? proofOf : undefined, offWay = asked?.branch?.edges.flatMap(via => { const node = byId.get(via.target); return node ? [{ node, via, branches: [] }] : []; });
  const proved = offWay?.length ? sceneOf(offWay) : asked?.scene !== undefined ? scenes[asked.scene] : scene ?? (outline ? undefined : scenes.at(-1)), provedVia = proved?.steps[0].via;
  const proof = !proved ? outline && onOutline && <OutlineEvidence outline={outline} name={outlineName} headline={told?.headline ?? ''} m={m} sourceLink={sourceLink} cond={cond} conclusion={conclusion} hash={hash} flow={flow} focus={evidenceAt} />
    : <Evidence scene={proved} short={offWay?.length ? asked!.branch!.call : undefined} headline={offWay?.length ? asked!.branch!.title : story(proved).headline} flow={flow} m={m} sourceLink={sourceLink} hash={hash} limitations={limitations} cond={cond}
      onComponent={onComponent && ((container, component, at) => onComponent(container, component, { ...at, ...(offWay?.length ? { branch: asked!.branch } : { scene: scenes.indexOf(proved) }) }))} onEndpointStart={provedVia?.kind === 'HTTP_MATCH' && provedVia.basis !== 'FACT' ? onEndpointStart : undefined} />;

  if (Look || !told) return Look ? <div ref={rootRef} onKeyDown={onRootKey} className="h-full min-h-0">
    <Look flow={flow} elements={elements} walk={walk} cur={cur} simple={simple} screen={screen} hash={hash} laneNames={laneNames} go={i => { setPlaying(false); goScene(i); }} playing={playing} onPlay={play}
      tiles={scenes.map(s => {
        const via = s.index ? s.steps[0].via : undefined;
        return { scene: s, ...tileOf(s), ...story(s), kind: m(`r_${s.role}`), plain: plainly(s).headline,
          link: via && { text: simple ? say(pm, plainLink(via, plainScreen)) : linkWord(via, m, flow, screen), unsure: via.basis !== 'FACT', async: isAsyncBoundary(via) } };
      })}
      doubt={doubtText ? { text: doubtText, async: doubt === 'async' } : undefined}
      calls={simple ? [] : branches.map(({ edge: e, from }) => ({ id: e.id, name: chipName(e), title: `${byId.get(e.target)?.name ?? e.target}${e.at ? ` · ${fileOf(e.at.file)}:${e.at.line}` : ''}`, follow: () => follow(e, from) }))}
      following={chosenEdge && (simple ? pm('following') : m('following', { name: callName(chosenEdge) }))} onBack={onBack && (() => { setPlaying(false); onBack(); })}
      followed={chosenEdge} went={props.went ?? []} follow={follow} named={noteNames}
      conclusion={conclusion && { plain: plainDone, text: conclusion.text[m.language === 'vi' ? 'vi' : 'en'], proofs: boardSteps ?? [],
        result: plainDone?.result === 'reading-order' && <ResultExample projectId={flow.projectId} snapshotId={flow.snapshotId} commit={flow.fullHash} /> }}
      outline={outline && { name: simple ? outlinePlain : outlineName, n: outline.calls.length, list, onList: () => { setPlaying(false); onList(!listOpen); } }}
      sources={pm(conclusion ? 'c_sources' : 'c_sourcesNone')} staticHelp={m('staticHelp', { hash })}
      proof={evidence && proof} onProof={at => openEvidence(at?.edge, at)} onProofClose={() => { setEvidence(false); stageRef.current?.focus({ preventScroll: true }); }}
      presenting={presenting} onPresent={onPresent} onWhole={onWhole} onExit={onExit} onOther={onOther} stageRef={stageRef} onKey={onKey} />
  </div> : null;

  return <div ref={rootRef} onKeyDown={onRootKey} className="flex h-full min-h-0 flex-col bg-[var(--at-page)]">
    {/* Level 1 bar: what this is, how it was made, the way out. */}
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-[var(--at-line)] bg-[var(--at-panel)] px-4">
      <Footprints size={16} aria-hidden className="shrink-0 text-[var(--at-link)]" />
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold leading-tight text-[var(--at-text-strong)]" title={titleChecked ? `${title} · ${m('checkedName')}` : title}>{title}</h2>
        {subtitle && <p className="truncate text-[11px] leading-tight text-[var(--at-muted)]">{simple ? subtitle.split(' · ')[0] : subtitle}</p>}
      </div>
      <Tooltip title={m('staticHelp', { hash })}>
        <span className="shrink-0 cursor-help rounded-full border border-[var(--at-line)] px-2 py-0.5 text-[11px] text-[var(--at-muted)]">{simple ? pm('built') : <>{m('static')} · <span className="font-mono">{hash}</span></>}</span>
      </Tooltip>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {onPresent && <Tooltip title={m(presenting ? 'presentOff' : 'presentHelp')}><Button size="small" type={presenting ? 'primary' : 'text'} aria-pressed={!!presenting} icon={<Presentation size={14} aria-hidden />}
          onClick={() => onPresent(!presenting)}>{m('present')}</Button></Tooltip>}
        <Tooltip title={m('wholeHelp')}><Button size="small" type="text" icon={<Workflow size={14} aria-hidden />} onClick={onWhole}>{m('whole')}</Button></Tooltip>
        <Tooltip title={m('exitHelp')} placement="bottomRight"><Button size="small" type="text" icon={<X size={15} aria-hidden />} onClick={onExit}>{m('exit')}</Button></Tooltip>
      </span>
    </header>

    <div className="relative min-h-0 flex-1">
      {/* The stage: lanes, scenes on a track the camera follows. A picture: everything in it is also in the caption,
          the list and the evidence, which are what the keyboard and a screen reader use. */}
      <div ref={stageRef} tabIndex={0} onKeyDown={onKey} role="group" aria-roledescription="journey"
        aria-label={m('stage', { title, i: cur + 1, n: total })}
        className="h-full overflow-hidden outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--at-line-strong)]">
        {size.w > 0 && !(simple && onOutline) && <svg width={size.w} height={size.h} className="block select-none" aria-hidden>
          <defs>
            <filter id="jt-lift" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="6" stdDeviation="7" floodColor="#0f172a" floodOpacity="0.16" /></filter>
            <marker id="jt-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill={theme.focus} /></marker>
            <marker id="jt-arrow-dim" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill={theme.edge} fillOpacity={0.5} /></marker>
          </defs>
          {lanes.map((l, i) => <g key={l} className={still ? undefined : 'at-lane'} style={{ transform: `translate(0px, ${laneTop(i)}px)` }}>
            <rect className={still ? undefined : 'at-lane'} x={0} y={0} width={size.w} style={{ height: laneHs[i] }} fill={i % 2 ? 'transparent' : theme.grid} fillOpacity={i % 2 ? 0 : 0.18} />
            {i > 0 && <line x1={0} x2={size.w} y1={0} y2={0} stroke={theme.cardStroke} strokeDasharray="4 6" />}
            <text x={16} y={reached.has(l) ? 20 : 27} fill={theme.muted} fontSize={11} fontWeight={600} letterSpacing={0.6} fontFamily={theme.sans} opacity={reached.has(l) ? 1 : 0.7}>{(simple ? pm(`lane_${l}`) : laneNames[l]).toUpperCase()}</text>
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
                {active && via && <ConnectionLabel x={(x1 + x2) / 2} y={(y1 + y2) / 2} text={simple ? say(pm, plainLink(via, plainScreen)) : linkWord(via, m, flow, screen)} theme={theme} async={isAsyncBoundary(via)} />}
              </g>;
            })}
            {scenes.map(s => {
              const d = s.index - cur, x = xOf(s.index), y = yOf(s.lane), small = !reached.has(s.lane);
              const { label, under } = tileOf(s), tint = tintOf(s.role);
              const opacity = d === 0 ? 1 : d === -1 ? 0.85 : d < -1 ? 0.55 : d === 1 ? 0.7 : 0.32;
              return <g key={s.index} className={still ? undefined : 'at-scene'} style={{ opacity, transform: `translate(${x}px, ${y}px) scale(${small ? 0.42 : d === 0 ? (simple ? 1.12 : 1.06) : 0.94})` }}
                onClick={() => { setPlaying(false); goScene(s.index); }} cursor="pointer">
                <title>{`${m(`r_${s.role}`)}: ${s.steps.map(x => x.node.name).join(' → ')}`}</title>
                <rect x={-TILE_W / 2} y={-TILE_H / 2} width={TILE_W} height={TILE_H} rx={20} fill={theme.card}
                  stroke={d === 0 ? tint : theme.cardStroke} strokeWidth={d === 0 ? 2.5 : 1.2} filter={d === 0 ? 'url(#jt-lift)' : undefined} />
                {s.basis !== 'FACT' && <rect x={-TILE_W / 2 + 4} y={-TILE_H / 2 + 4} width={TILE_W - 8} height={TILE_H - 8} rx={16} fill="none" stroke={theme.route} strokeOpacity={0.55} strokeDasharray="3 4" />}
                <g transform="translate(0,-4)"><JourneyArt role={s.role} tint={tint} panel={theme.card} variant={screen?.kind === 'effect' ? 'open' : screen?.kind === 'navigation' ? 'navigation' : 'action'} /></g>
                {!simple && <text y={-TILE_H / 2 + 15} textAnchor="middle" fill={tint} fontSize={9.5} fontWeight={700} letterSpacing={0.8} fontFamily={theme.sans}>{m(`r_${s.role}`).toUpperCase()}</text>}
                {!simple && s.steps.length > 1 && <g transform={`translate(${TILE_W / 2 - 6}, ${-TILE_H / 2 + 6})`}>
                  <circle r={10} fill={tint} /><text y={3.5} textAnchor="middle" fontSize={10} fontWeight={700} fill={theme.card}>{s.steps.length}</text>
                </g>}
                {!small && <text y={TILE_H / 2 + 18} textAnchor="middle" fill={theme.text} fontSize={12.5} fontWeight={d === 0 ? 700 : 600} fontFamily={theme.sans}>{clip(label, 24)}</text>}
                {!small && !simple && under && <text y={TILE_H / 2 + 33} textAnchor="middle" fill={theme.muted} fontSize={11} fontFamily={theme.mono}>{under}</text>}
              </g>;
            })}
            {outline && !simple && size.h > 0 && !listOpen && <OutlineCard outline={outline} x={outlineX} from={{ x: xOf(sceneOfStep(scenes, outline.at)), y: yOf(scenes[sceneOfStep(scenes, outline.at)].lane) }}
              h={size.h} active={onOutline} near={cur >= O - 1} title={m('o_title', { name: outlineName })} m={m} theme={theme} still={still} chosen={chosen} cond={cond}
              cited={cited} tint={(n: FlowNode) => tintOf(stepRole({ node: n, branches: [] }))}
              onOpen={() => { setPlaying(false); if (onOutline) onList(true); else goScene(O); }} />}
          </g>
        </svg>}
      </div>
      {/* Simple: the last scene is the conclusion, drawn; the expert view keeps the calls by line. */}
      {outline && simple && onOutline && <div className="absolute inset-0 bg-[var(--at-page)]">
        <ConclusionBoard plain={plainDone} steps={boardSteps} projectId={flow.projectId} snapshotId={flow.snapshotId} commit={flow.fullHash} onProof={openEvidence}
          none={plainDone ? undefined : { name: outlinePlain, n: outline.calls.length }} />
      </div>}
      {/* The list of the function's calls, as real controls: Tab, Enter, Escape; the chosen call marked. */}
      {list}
    </div>

    {/* Level 1 caption and the controls; Level 2 (other calls) under the sentence; Level 3 in the drawer. */}
    <section aria-live="polite" className="min-h-[136px] shrink-0 border-t border-[var(--at-line)] bg-[var(--at-panel)] px-4 py-3">
      <div className="mx-auto flex max-w-6xl items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: eyebrowTint }}>
              {simple ? <span className="tabular-nums">{scene ? pm('step', { i: cur + 1, n: total }) : pm('c_eyebrow')}</span>
                : <><span className="tabular-nums text-[var(--at-muted)]">{m('of', { i: cur + 1, n: total })}</span>· {scene ? m(`r_${scene.role}`) : m('r_outline')}</>}
            </p>
            {chosenEdge && <span className="max-w-72 truncate rounded-full bg-[var(--at-panel-2)] px-2 py-0.5 text-[11px] text-[var(--at-text)]" title={simple ? undefined : byId.get(chosenEdge.target)?.name}>
              {simple ? pm('following') : <>{m('following', { name: callName(chosenEdge) })}{chosenEdge.at ? ` · ${m('line', { n: chosenEdge.at.line })}` : ''}</>}</span>}
            {onBack && <Tooltip title={m('backHelp')}><Button size="small" type="link" className="!h-5 !px-1 !text-xs" icon={<CornerUpLeft size={13} aria-hidden />}
              onClick={() => { setPlaying(false); onBack(); }}>{m('back')}</Button></Tooltip>}
          </div>
          <h3 className="mt-0.5 text-lg font-semibold leading-snug text-[var(--at-text-strong)] [overflow-wrap:anywhere]">{told.headline}</h3>
          <p className="mt-0.5 text-sm text-[var(--at-muted)] [overflow-wrap:anywhere]">{told.sentence}{!outline && cur === end && <> <span className="font-medium text-[var(--at-text)]">{m('end')}</span></>}</p>
          {onOutline && outline && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            {conclusion && !simple && <span className="text-[var(--at-muted)]">{`${m('checked')} · ${conclusion.cites.map(e => m('line', { n: e.at!.line })).join(', ')}`}</span>}
            {!simple && <Button size="small" type={listOpen ? 'primary' : 'default'} aria-expanded={listOpen} icon={<ListOrdered size={13} aria-hidden />}
              onClick={() => { setPlaying(false); onList(!listOpen); }}>{m('seeCalls', { n: outline.calls.length })}</Button>}
            {simple && chooseMode && <Tooltip title={pm('c_expertHelp')}><Button size="small" type="text" onClick={() => chooseMode('expert')}>{pm('c_expert')}</Button></Tooltip>}
            {!simple && conditional > 0 && <span className="flex items-center gap-1 text-[var(--at-warn)]"><TriangleAlert size={12} aria-hidden />{m('d_cond', { n: conditional })}</span>}
          </div>}
          {doubtText && <p className="mt-1.5 flex items-start gap-1.5 text-xs text-[var(--at-warn)]">
            {doubt === 'async' ? <Zap size={13} aria-hidden className="mt-px shrink-0" /> : <TriangleAlert size={13} aria-hidden className="mt-px shrink-0" />}
            <span>{doubtText}</span>
          </p>}
          {scene && !simple && branches.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <Tooltip title={m('alsoHelp')}><span className="cursor-help text-[var(--at-muted)] underline decoration-dotted underline-offset-2">{m('alsoCalls')}</span></Tooltip>
            {shownChips.map(({ edge: e, from }) => <button key={e.id} type="button" data-edge={e.id} onClick={() => follow(e, from)}
              className="max-w-52 truncate rounded-full border border-[var(--at-line)] px-2 py-0.5 text-[var(--at-text)] outline-none hover:border-[var(--at-accent)] hover:text-[var(--at-link)] focus:border-[var(--at-accent)] focus:ring-2 focus:ring-[var(--at-accent)]"
              title={`${byId.get(e.target)?.name ?? e.target}${e.at ? ` · ${fileOf(e.at.file)}:${e.at.line}` : ''}`}>{chipName(e)}</button>)}
            {hiddenChips.length > 0 && <button type="button" data-more aria-expanded={allChips} onClick={() => allChips ? setAllAt(~cur) : showAll()}
              className="rounded-full border border-dashed border-[var(--at-line)] px-2 py-0.5 text-[var(--at-link)] hover:border-[var(--at-accent)] focus-visible:outline-2 focus-visible:outline-[var(--at-accent)]">
              {allChips ? m('fewer') : m('more', { n: hiddenChips.length })}</button>}
          </div>}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <div className="flex items-center gap-1.5">
            <Tooltip title={m('prev')}><Button aria-label={m('prev')} icon={<ChevronLeft size={16} />} disabled={cur === 0} onClick={() => { setPlaying(false); goScene(cur - 1); }} /></Tooltip>
            <Tooltip title={playing ? m('pause') : m('play')}><Button aria-label={playing ? m('pause') : m('play')} aria-pressed={playing} icon={playing ? <Pause size={15} /> : <Play size={15} />} onClick={play} /></Tooltip>
            {/* The last scene leads on: to another feature when that list is there, else out of the journey. */}
            {cur < end ? <Button type="primary" onClick={() => { setPlaying(false); goScene(cur + 1); }}>{m('next')}<ChevronRight size={15} aria-hidden /></Button>
              : <Tooltip title={m(onOther ? 'otherHelp' : 'finishHelp')}><Button type="primary" icon={<Check size={15} aria-hidden />} onClick={() => { setPlaying(false); (onOther ?? onExit)(); }}>{m(onOther ? 'other' : 'finish')}</Button></Tooltip>}
            <Tooltip title={m('evidenceHelp')} placement="topRight"><Button icon={<FileSearch size={15} aria-hidden />} onClick={() => openEvidence()}>{m('evidence')}</Button></Tooltip>
          </div>
          {/* Progress: one mark per scene, coloured by where it is; each takes the reader there. */}
          <div className="flex items-center gap-1" role="list">
            {scenes.map(s => <button key={s.index} type="button" role="listitem" aria-label={`${s.index + 1}. ${story(s).headline}`} aria-current={s.index === cur ? 'step' : undefined}
              onClick={() => { setPlaying(false); goScene(s.index); }}
              className="h-1.5 rounded-full transition-all" style={{ width: s.index === cur ? 22 : 10, background: s.index <= cur ? tintOf(s.role) : 'var(--at-line)' }} />)}
            {outline && <button type="button" role="listitem" aria-label={`${O + 1}. ${m('r_outline')}: ${m('h_outline', { name: outlineName })}`} aria-current={onOutline ? 'step' : undefined}
              onClick={() => { setPlaying(false); goScene(O); }}
              className="h-1.5 rounded-full transition-all" style={{ width: onOutline ? 22 : 10, background: onOutline ? theme.text : 'var(--at-line)' }} />}
          </div>
        </div>
      </div>
    </section>

    <Drawer open={evidence} onClose={() => setEvidence(false)} width={440} title={<span className="text-sm">{m('eTitle')}</span>} destroyOnHidden>
      {proof}
    </Drawer>
  </div>;
}

/** A call's branch in words: when it runs, or "conditional · see the code" when the side is not known. */
function condText(c: ConditionNote, m: M): string {
  switch (c.kind) {
    case 'when': return m('c_when', { test: clip(c.test, 40) });
    case 'unless': return m('c_unless', { test: clip(c.test, 40) });
    case 'nullish': return m('c_nullish', { test: clip(c.test, 40) });
    case 'case': return m('c_case', { test: clip(c.test, 30) });
    case 'default': return m('c_default');
    case 'catch': return m('c_catch');
    default: return m('c_unknown');
  }
}

const ROW = 25, MAX_ROWS = 9, CARD_W = 360;
/** A method of the outlined function's own class is named by its method alone: snapshotFiles(), not the class again. */
const rowLabel = (outline: Outline, node: FlowNode) => {
  const own = codeTitle(outline.node.name, outline.node.file).title, called = codeTitle(node.name, node.file);
  return called.member ? (called.title === own ? `${called.member}()` : `${called.title}.${called.member}()`) : called.title;
};

/** The review of the function's calls, as a picture: up to nine rows (the chosen one kept), the rest counted. */
function OutlineCard({ outline, x, from, h, active, near, title, m, theme, still, tint, chosen, cited, cond, onOpen }: {
  outline: Outline; x: number; from: { x: number; y: number }; h: number; active: boolean; near: boolean; title: string; m: M; theme: DiagramTheme; still: boolean;
  tint: (n: FlowNode) => string; chosen?: string; cited: Set<string>; cond: (raw: string) => string; onOpen: () => void;
}) {
  const { shown: rows, hidden: more } = rowsShown(outline.calls, MAX_ROWS, c => c.edge.id === chosen || c.onWay);
  const ch = 58 + rows.length * ROW + (more > 0 ? 20 : 0);
  const top = Math.max(8, Math.min(h - ch - 8, h / 2 - ch / 2)), left = x - CARD_W / 2;
  const d = `M${from.x + TILE_W / 2 + 4} ${from.y} C${from.x + TILE_W} ${from.y} ${left - 40} ${top + 21} ${left - 6} ${top + 21}`;
  return <g className={still ? undefined : 'at-scene'} style={{ opacity: active ? 1 : near ? 0.7 : 0.3 }} onClick={onOpen} cursor="pointer">
    <path d={d} fill="none" stroke={active ? theme.focus : theme.edge} strokeOpacity={active ? 0.8 : 0.35} strokeWidth={1.6} strokeDasharray="2 5" />
    <rect x={left} y={top} width={CARD_W} height={ch} rx={16} fill={theme.card} stroke={active ? theme.text : theme.cardStroke} strokeWidth={active ? 2 : 1.2} filter={active ? 'url(#jt-lift)' : undefined} />
    <text x={left + 16} y={top + 24} fill={theme.text} fontSize={12.5} fontWeight={700} fontFamily={theme.sans}>{clip(title, 44)}</text>
    <text x={left + 16} y={top + 40} fill={theme.muted} fontSize={10.5} fontFamily={theme.sans}>{m('byLine')}</text>
    {rows.map((c, i) => {
      const y = top + 52 + i * ROW, on = c.onWay || c.edge.id === chosen;
      return <g key={c.edge.id} transform={`translate(${left}, ${y})`}>
        <rect x={8} y={2} width={CARD_W - 16} height={ROW - 4} rx={8} fill={on ? theme.focus : 'transparent'} fillOpacity={on ? 0.1 : 0} />
        <text x={18} y={ROW / 2 + 4} fill={theme.muted} fontSize={10.5} fontFamily={theme.mono}>{c.edge.at ? `:${c.edge.at.line}` : '  ?'}</text>
        <circle cx={58} cy={ROW / 2} r={4} fill={tint(c.node)} />
        <text x={68} y={ROW / 2 + 4} fill={on ? theme.focus : theme.text} fontSize={11.5} fontWeight={on || cited.has(c.edge.id) ? 700 : 500} fontFamily={theme.mono}>{clip(rowLabel(outline, c.node), c.edge.condition || on ? 24 : 38)}</text>
        {c.onWay ? <text x={CARD_W - 18} y={ROW / 2 + 4} textAnchor="end" fill={theme.focus} fontSize={10} fontFamily={theme.sans}>✓ {m('seen')}</text>
          : c.edge.condition ? <text x={CARD_W - 18} y={ROW / 2 + 4} textAnchor="end" fill={theme.route} fontSize={10} fontFamily={theme.sans}>{clip(cond(c.edge.condition), 26)}</text> : null}
      </g>;
    })}
    {more > 0 && <text x={left + 18} y={top + 52 + rows.length * ROW + 12} fill={theme.focus} fontSize={10.5} fontFamily={theme.sans}>{m('o_more', { n: more })}</text>}
  </g>;
}

/** The function's calls as a list of controls: each one can be followed (Tab, Enter); Escape closes the list. */
function OutlineList({ outline, name, m, chosen, cited, cond, focusFirst, onFollow, onClose }: {
  outline: Outline; name: string; m: M; chosen?: string; cited: Set<string>; cond: (raw: string) => string; focusFirst: boolean; onFollow: (e: FlowEdge) => void; onClose: () => void;
}) {
  const listRef = useRef<HTMLOListElement>(null);
  // Opened by the reader: the focus goes to the first call that can be followed (coming back, it goes to the chosen one).
  useEffect(() => { if (focusFirst) listRef.current?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true }); }, [focusFirst]);
  return <section aria-label={m('o_title', { name })} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}
    className="absolute inset-y-3 right-3 z-10 flex w-[min(420px,calc(100%-24px))] flex-col overflow-hidden rounded-2xl border border-[var(--at-line-strong)] bg-[var(--at-panel)] shadow-[var(--at-shadow-card)]">
    <header className="flex items-start gap-2 border-b border-[var(--at-line)] px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <h4 className="truncate text-sm font-semibold text-[var(--at-text-strong)]">{m('h_outline', { name })}</h4>
        <p className="text-xs text-[var(--at-muted)]">{m('byLine')} · {m('byLineHelp')}</p>
      </div>
      <Button size="small" type="text" aria-label={m('closeList')} icon={<X size={14} aria-hidden />} onClick={onClose} />
    </header>
    <ol ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-2">{outline.calls.map(c => {
      const here = c.onWay, picked = c.edge.id === chosen;
      const body = <>
        <span className="w-10 shrink-0 font-mono text-[11px] text-[var(--at-muted)]">{c.edge.at ? `:${c.edge.at.line}` : '?'}</span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-mono text-xs ${here || picked ? 'font-semibold text-[var(--at-link)]' : 'text-[var(--at-text)]'}`}>{rowLabel(outline, c.node)}</span>
          {(c.edge.condition || cited.has(c.edge.id)) && <span className="block truncate text-[11px] text-[var(--at-muted)]">
            {c.edge.condition ? cond(c.edge.condition) : ''}{c.edge.condition && cited.has(c.edge.id) ? ' · ' : ''}{cited.has(c.edge.id) ? m('citedRow') : ''}</span>}
        </span>
        {/* How sure the call is: a row without a tag is FACT (said under the list). */}
        {c.edge.basis !== 'FACT' && <BasisTag basis={c.edge.basis} m={m} />}
        <span className="shrink-0 text-[11px] text-[var(--at-muted)]">{here ? `✓ ${m('seen')}` : picked ? m('pickedRow') : <ChevronRight size={13} aria-hidden />}</span>
      </>;
      return <li key={c.edge.id}>
        {here ? <div aria-current="true" className="flex items-center gap-2 rounded-lg bg-[var(--at-panel-2)] px-2 py-1.5">{body}</div>
          : <button type="button" data-edge={c.edge.id} aria-current={picked ? 'true' : undefined}
            onClick={() => onFollow(c.edge)} title={m('followThis', { name: c.node.name })}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-[var(--at-hover)] focus:bg-[var(--at-hover)] focus:ring-2 focus:ring-[var(--at-accent)]">{body}</button>}
      </li>;
    })}</ol>
    <p className="border-t border-[var(--at-line)] px-4 py-2 text-[11px] text-[var(--at-muted)]">{m('listBasis')}</p>
  </section>;
}

/** Level 3 of the review: the conclusion's lines first (the proof), then each call with its line, basis and branch. */
function OutlineEvidence({ outline, name, headline, m, sourceLink, cond, conclusion, hash, flow, focus }: {
  outline: Outline; name: string; headline: string; m: M; sourceLink?: SourceLink; cond: (raw: string) => string; hash: string; flow: FeatureFlow;
  conclusion?: { text: { en: string; vi: string }; cites: FlowEdge[]; note: { checked: { en: string; vi: string } } };
  /** The call asked for: scrolled to, marked and focused. */
  focus?: string;
}) {
  const lang = m.language === 'vi' ? 'vi' : 'en';
  const byId = new Map(flow.nodes.map(n => [n.id, n]));
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    // After the drawer has slid in; reduced motion or not, the item is there by then.
    const t = window.setTimeout(() => {
      const el = rootRef.current?.querySelector<HTMLElement>(`[data-call="${CSS.escape(focus)}"]`);
      el?.scrollIntoView({ block: 'center' }); el?.focus({ preventScroll: true });
    }, 320);
    return () => window.clearTimeout(t);
  }, [focus]);
  return <div ref={rootRef} className="space-y-4 text-sm">
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)]">{m('r_outline')}</p>
      <h3 className="font-semibold text-[var(--at-text-strong)]">{headline}</h3>
    </div>
    {conclusion && <section className="space-y-2 rounded-lg border border-[var(--at-accent)] p-3">
      <p className="text-[var(--at-text)]">{conclusion.text[lang]}</p>
      <p className="text-[11px] text-[var(--at-muted)]">{conclusion.note.checked[lang]}</p>
      {/* Each cited call: where it is called, and where the rule it runs is written (as the analysis found it). */}
      {conclusion.cites.map(e => { const to = byId.get(e.target); return e.at && <div key={e.id} data-call={e.id} tabIndex={-1}
        className={`space-y-1 rounded-md border-2 p-1.5 outline-none ${focus === e.id ? 'border-[var(--at-accent)] bg-[var(--at-panel-2)]' : 'border-transparent'}`}>
        <SourceLine label={m('proofLine', { name: to?.name ?? e.target })} file={e.at.file} line={e.at.line} link={sourceLink} m={m} />
        {to?.file && <SourceLine label={m('ruleAt', { name: to.name })} file={to.file} line={to.startLine} link={sourceLink} m={m} />}
      </div>; })}
    </section>}
    <div>
      <h4 className="text-xs font-semibold text-[var(--at-text)]">{m('o_title', { name })}</h4>
      <p className="text-xs text-[var(--at-muted)]">{m('byLine')} · {m('byLineHelp')}</p>
    </div>
    <ol className="space-y-2">{outline.calls.map(c => <li key={c.edge.id} data-call={conclusion?.cites.some(e => e.id === c.edge.id) ? undefined : c.edge.id} tabIndex={-1}
      className={`space-y-1 rounded-lg p-3 outline-none ${focus === c.edge.id ? 'border-2 border-[var(--at-accent)]' : 'border border-[var(--at-line)]'}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 break-all font-mono text-xs font-semibold text-[var(--at-text-strong)]">{c.node.name}{c.onWay ? ` · ${m('seen')}` : ''}</p>
        <BasisTag basis={c.edge.basis} m={m} />
      </div>
      <p className="text-xs text-[var(--at-muted)]">{m(`t_${c.edge.timing}`)}{c.edge.condition ? ` · ${cond(c.edge.condition)}` : ''}</p>
      {c.edge.condition && <p className="font-mono text-[11px] text-[var(--at-muted)]">{m('rawCond')}: {c.edge.condition}</p>}
      {c.edge.at && <SourceLine label={m('callSite')} file={c.edge.at.file} line={c.edge.at.line} link={sourceLink} m={m} />}
    </li>)}</ol>
    <p className="border-t border-[var(--at-line)] pt-3 text-xs text-[var(--at-muted)]">{m('staticHelp', { hash })}</p>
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
  // Simple says it in words; Expert keeps the name the diagrams and the reports use.
  const simple = useSimple();
  return <Tooltip title={m(`basis${basis}`)}><Tag color={BASIS_TONE[basis]} className={`!m-0 shrink-0 ${simple ? '!text-[11px]' : 'font-mono !text-[10px] tracking-wider'}`}>{simple ? m(`say${basis}`) : basis}</Tag></Tooltip>;
}
function SourceLine({ label, file, line, link, m }: { label: string; file: string; line?: number; link?: SourceLink; m: M }) {
  const href = link?.(file, line);
  return <div className="min-w-0">
    <p className="text-[11px] text-[var(--at-muted)]">{label}</p>
    <p className="flex min-w-0 items-center gap-2">
      {/* The path may be cut, never the line: it is what the reader opens. */}
      <span className="flex min-w-0 font-mono text-xs text-[var(--at-text)]" title={`${file}${line ? `:${line}` : ''}`}><span className="min-w-0 truncate">{tail(file)}</span>{line ? <span className="shrink-0 font-semibold">:{line}</span> : null}</span>
      {href && <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-0.5 text-xs text-[var(--at-link)] hover:underline"><ExternalLink size={11} aria-hidden />{m('viewSource')}</a>}
    </p>
  </div>;
}

const REACHES: Partial<Record<FlowEdge['kind'], 'at_read' | 'at_write' | 'at_use' | 'at_out'>> = { DATABASE_READ: 'at_read', DATABASE_WRITE: 'at_write', DATABASE_ACCESS: 'at_use', EXTERNAL_API: 'at_out' };
/** Where a branch is called, and each line that does what is said of it. */
function RestsOn({ call, scene, m, sourceLink }: { call: string; scene: Scene; m: M; sourceLink?: SourceLink }) {
  const calls = scene.steps.flatMap(s => s.via?.at ? [{ id: s.via.id, kind: s.via.kind, at: s.via.at, name: s.node.name }] : []), ends = calls.filter(c => REACHES[c.kind]), first = calls.find(c => c.id === call && !REACHES[c.kind]);
  if (!calls.length) return null;
  return <section className="space-y-1.5 rounded-lg border border-[var(--at-accent)] p-3" data-rests-on><h4 className="text-xs font-semibold text-[var(--at-text)]">{m('restsOn')}</h4>
    {first && <SourceLine label={`${m('at_call')} · ${first.name}`} file={first.at.file} line={first.at.line} link={sourceLink} m={m} />}
    {ends.map(c => <SourceLine key={c.id} label={`${m(REACHES[c.kind]!)} · ${c.name}`} file={c.at.file} line={c.at.line} link={sourceLink} m={m} />)}</section>;
}

/** Level 3: every step the scene gathers, with its files, lines, basis and notes, and how the flow was read. */
function Evidence({ scene, headline, flow, m, sourceLink, hash, limitations, cond, onComponent, onEndpointStart, short }: {
  /** Several calls told as one thing: the call that is the branch and the lines that read, write or call out are given at the top. */
  short?: string;
  scene: Scene; headline: string; flow: FeatureFlow; m: M; sourceLink?: SourceLink; hash: string; limitations: string[]; cond: (raw: string) => string;
  onComponent?: (containerId: string, componentId: string, at: Pick<EvidenceAt, 'node' | 'edge'>) => void; onEndpointStart?: () => void;
}) {
  const byId = new Map(flow.nodes.map(n => [n.id, n]));
  const label = (n?: FlowNode) => !n ? '' : n.kind === 'endpoint' ? `${flow.entry.method} ${flow.entry.path}` : n.name;
  return <div className="space-y-4 text-sm">
    <div>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--at-muted)]">{m(`r_${scene.role}`)}</p>
      <h3 className="font-semibold text-[var(--at-text-strong)]">{headline}</h3>
    </div>
    {short && <RestsOn call={short} scene={scene} m={m} sourceLink={sourceLink} />}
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
        {via.condition && <p className="text-[11px] text-[var(--at-muted)]">{cond(via.condition)} · <span className="font-mono">{via.condition}</span></p>}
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
      {n.componentId && n.containerId && onComponent && <Button size="small" icon={<Boxes size={13} aria-hidden />} onClick={() => onComponent(n.containerId!, n.componentId!, { node: n.id, edge: via?.id })} data-evidence-part={n.id}>{m('component')}</Button>}
    </li>)}</ol>
    <section className="space-y-1.5 border-t border-[var(--at-line)] pt-3 text-xs text-[var(--at-muted)]">
      <p className="font-mono">{m('provenance', { hash, analysis: flow.analysisVersion, flow: flow.flowVersion })}</p>
      <p>{m('staticHelp', { hash })}</p>
      {limitations.length > 0 && <><p className="pt-1 font-medium text-[var(--at-text)]">{m('limits')}</p><ul className="list-disc space-y-0.5 pl-4">{limitations.map(l => <li key={l}>{l}</li>)}</ul></>}
    </section>
  </div>;
}
