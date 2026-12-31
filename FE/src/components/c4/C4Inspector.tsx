import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Alert, Button, Input, Modal, Segmented, Tabs, Tag, Tooltip } from 'antd';
import { ExternalLink, FolderOpen, ListTree, Workflow } from 'lucide-react';
import { memoryLoader, type EvidenceLoader } from '@/features/c4/evidencePage';
import C4Responsibility from './C4Responsibility';
import { describe, type Responsibility, type ResponsibilitySignal } from '@/features/c4/responsibility';
import { useSimple } from '@/features/view-mode';
import type { C4Component, C4Element, C4Label, C4Metric, C4Provenance, C4Relationship, C4Result, ConfidenceReason, EvidencePage, FileView, RelationshipEvidence, SourceRef, TargetCheck } from '@/features/c4/types';
import { defineMessages, useMessages } from '@/i18n/define';

const MSG = defineMessages({
  overview: 'Overview', technology: 'Technology', relations: 'Relations', evidence: 'Evidence', confidence: 'Confidence', files: 'Files',
  kind_person: 'Person', 'kind_web-app': 'Container: web application', kind_api: 'Container: API application', kind_worker: 'Container: worker', kind_app: 'Container: application',
  kind_datastore: 'Container: data store', kind_external: 'External system', kind_component: 'Component', kind_file: 'File',
  outside: 'Outside the system boundary', inside: 'Inside the system boundary', assumptions: 'Assumptions', noTech: 'No technology was read for this element.',
  techNote: 'Read from package manifests and imports, never from configuration or environment files.',
  outgoing: 'Uses ({n})', incoming: 'Used by ({n})', none: 'None',
  noEvidence: 'No evidence in the source code: this element is drawn for the demo or assumed.', viewSource: 'View source', viewSourceHint: 'Open this line on GitHub at the snapshot commit',
  basis: 'Basis', level: 'Confidence', levelhigh: 'High', levelmedium: 'Medium', levellow: 'Low', levelnone: 'Not given',
  basisFACT: 'Seen directly in the source code (a manifest entry, an import, a route, a call).',
  basisINFERENCE: 'Concluded from facts in the code by a rule; it can be wrong.',
  basisUSER_CONFIRMED: 'Confirmed by a person.',
  basisUNKNOWN: 'Not enough data to tell.',
  basisAMBIGUOUS: 'More than one reading fits the code.',
  basisDEMO: 'Made by hand for this prototype: not a result of ArchTime\'s analysis.',
  staticNote: 'Static analysis only: what the code can do, not what runs in production.',
  openComponents: 'Open its components', openFiles: 'Open the files', drillHint: 'Double-click the box on the diagram does the same.',
  relationship: 'Relationship', type: 'Type', protocol: 'Protocol', detection: 'Detection', counts: 'Counts',
  m_callSites: 'Call sites in the client', m_uniqueMatches: 'Matched to one route', m_resolvedByRules: 'Resolved by a rule', m_ambiguous: 'Still ambiguous',
  m_unmatched: 'Not matched', m_unresolved: 'Address not read', m_endpoints: 'Distinct endpoints', m_imports: 'Imports', m_filePairs: 'Distinct file pairs', m_typeOnlyPairs: 'Type-only pairs', m_runtimeImports: 'Value imports', m_files: 'Files', m_routes: 'Routes',
  st_unique: 'One route fits', st_specific: 'Rule: most specific route', st_order: 'Rule: route order', st_ambiguous: 'Ambiguous', st_unmatched: 'No route fits', st_unresolved: 'Address not read', st_observed: 'Seen in the code',
  all: 'All', resolved: 'By a rule', viewAll: 'View all evidence ({n})', loading: 'Loading the evidence…', evidenceFailed: 'The evidence could not be loaded ({message}).',
  evidenceNone: 'No evidence is recorded for this relationship.', candidates: 'Routes that fit', handler: 'Handler',
  routeFiles: 'Server route files reached', examples: 'Examples', example: 'Example', ambiguousTitle: 'Ambiguous calls ({n})', snapshot: 'Snapshot', version: 'Analysis version',
  search: 'Search path, endpoint or handler', shown: '{n} of {total} shown', allTitle: 'Evidence: {name}', method: 'Method', call: 'Call', route: 'Route',
  iface: 'Interface', provides: 'Routes it declares ({n})', requires: 'Routes it calls ({n})', calls: '{n} calls', ifaceNone: 'No route is declared in its files and none of its calls was matched to a route.', ifaceUnread: 'The interface is not available for this view (an older analysis, or demo data).',
  ifaceNote: 'Read from the code: routes declared in member files, and calls matched to routes of other containers. A route is listed where it is declared; the code doing the work may live in another file or component.',
  ifaceIncomplete: 'Call counts may be low: this analysis kept only part of its evidence, without call statistics. Analyse again to count every call.',
  namingTerm: 'Name inferred from the word "{term}" in {n} of {total} file paths.', namingFolder: 'Name inferred from the folder and most imported files: {basis}', namingSaved: 'Name from the saved grouping.',
  namingNote: 'An inference from paths and file names, not a confirmed business responsibility.',
  ifaceCut: 'Showing {n} of {total}.', declaredAt: 'declared in {file}, line {line}', calledFrom: 'called from {file}, line {line}', openFlow: 'Open its Feature Flow',
  responsibility: 'Responsibility', members: 'Member files ({n})', lines: '{n} lines', importsOut: 'Imports ({n})', importsIn: 'Imported by ({n})', typeOnly: 'types only', importNotCall: 'Read from import statements. An import does not prove that a function is called; "types only" is gone once the code is compiled.',
  member: 'Member of this component', otherComponent: 'File of the component {name}', line: 'line {n}',
  view: 'This view', provenance: 'Provenance', source: 'Source', demoSource: 'Demo data (hand-made)', analysisSource: 'ArchTime analysis', limitations: 'Limitations',
  generated: 'Prepared on', selectHint: 'Select a box or a line to see what it rests on.', sourceLimits: 'Source and limitations',
  m_weak: 'Weak candidates only', m_conflicts: 'Naming another server', m_external: 'To an outside host',
  st_weak: 'Weak candidate', st_conflict: 'Names another server', st_external: 'Outside host',
  why: 'Why this confidence',
  'r_matched-calls': '{n} calls matched to a route', 'r_distinct-endpoints': '{n} distinct endpoints reached',
  'r_ambiguous-calls': '{n} calls could equally reach another server or route', 'r_conflicting-target': '{n} calls fit these routes but name another server\'s port or host',
  'r_driver-call': 'The container\'s own code creates or calls the client ({n})', 'r_shared-library': 'Only shared code the container imports uses it ({n} files): medium at most',
  'r_import-only': 'Imported ({n}) but no client creation or call was seen', 'r_url-only': 'Only service addresses written in code ({n})', r_configured: 'The application\'s configuration names this store ({n}); only the kind of the connection URL is read',
  'r_gateway-route': 'The gateway\'s configuration forwards {n} routes to this server', 'r_named-target': '{n} calls name this application; their routes were not matched',
  target: 'Target', fit_explicit: 'host in the call', fit_proxy: 'development proxy', 'fit_default-url': 'default after an environment variable', fit_configured: 'base URL from the environment', fit_relative: 'relative path',
  ag_agrees: 'agrees with the server', ag_unverified: 'not verified', ag_none: '', ag_differs: 'another server',
  matchConfidence: 'Endpoint match', targetCheck: 'Target verification', loadMore: 'Load more ({n} left)', loadingMore: 'Loading…',
  tc_agrees: 'Agrees', tc_partial: 'Partly agrees', tc_unverified: 'Not verified', 'tc_not-read': 'Not read', tc_conflicting: 'Conflicting',
  tcn_agrees: '{n} agree', tcn_unverified: '{n} not tied to the server', tcn_notRead: '{n} name no host', tcn_conflicts: '{n} name another server',
  tcNote: 'A static check of the host and port written in the code, never a connection observed at run time.',
  matchNote: 'From the distinct endpoints matched, the calls that could go elsewhere and the conflicts; the thresholds are an initial heuristic, not a measured accuracy.',
  'b_listen-literal': 'port written in the listen call', 'b_listen-default': 'default port in the code (after an environment variable)',
  'b_compose-container-port': 'container port in compose', 'b_compose-published-port': 'port compose publishes on the host', 'b_compose-service-name': 'compose service name only', 'b_application-name': 'application name the server registers under',
  rewritten: 'rewritten to',
  unplaced: 'Calls on no line ({n})', unplacedHint: 'Calls of this container that no line carries: they could reach several servers, name another server or an outside host, or could not be read.',
  viewUnplaced: 'View these calls', truncated: 'Only {stored} of {total} items were kept with the analysis.',
  sDoes: 'What it does', sTalks: 'What it talks to', sCode: 'Where to start reading', sWhy: 'Why we believe this', sAll: 'All {n}', sFewer: 'Fewer',
  sUses: 'uses', sUsedBy: 'is used by', sNoDesc: 'No description was read for it.', sNoCode: 'No source line is recorded for it.', sFlow: 'Follow one of its APIs',
}, {
  overview: 'Tổng quan', technology: 'Công nghệ', relations: 'Quan hệ', evidence: 'Bằng chứng', confidence: 'Độ tin cậy', files: 'Tệp',
  kind_person: 'Người', 'kind_web-app': 'Container: ứng dụng web', kind_api: 'Container: ứng dụng API', kind_worker: 'Container: tiến trình nền', kind_app: 'Container: ứng dụng',
  kind_datastore: 'Container: kho dữ liệu', kind_external: 'Hệ thống ngoài', kind_component: 'Thành phần', kind_file: 'Tệp',
  outside: 'Nằm ngoài ranh giới hệ thống', inside: 'Nằm trong ranh giới hệ thống', assumptions: 'Giả định', noTech: 'Chưa đọc được công nghệ nào cho phần tử này.',
  techNote: 'Đọc từ manifest gói và import, không bao giờ đọc từ tệp cấu hình hay biến môi trường.',
  outgoing: 'Sử dụng ({n})', incoming: 'Được dùng bởi ({n})', none: 'Không có',
  noEvidence: 'Không có bằng chứng trong mã nguồn: phần tử này được vẽ cho bản demo hoặc là giả định.', viewSource: 'Xem mã nguồn', viewSourceHint: 'Mở dòng này trên GitHub tại commit của snapshot',
  basis: 'Cơ sở', level: 'Độ tin cậy', levelhigh: 'Cao', levelmedium: 'Trung bình', levellow: 'Thấp', levelnone: 'Chưa có',
  basisFACT: 'Thấy trực tiếp trong mã nguồn (một mục manifest, một import, một route, một lời gọi).',
  basisINFERENCE: 'Suy ra từ các sự kiện trong mã bằng một luật; có thể sai.',
  basisUSER_CONFIRMED: 'Đã được người dùng xác nhận.',
  basisUNKNOWN: 'Chưa đủ dữ liệu để kết luận.',
  basisAMBIGUOUS: 'Có hơn một cách hiểu phù hợp với mã.',
  basisDEMO: 'Dựng tay cho bản prototype này: không phải kết quả phân tích của ArchTime.',
  staticNote: 'Chỉ phân tích tĩnh: cho biết mã có thể làm gì, không phải điều thực sự chạy trên production.',
  openComponents: 'Mở các thành phần', openFiles: 'Mở các tệp', drillHint: 'Nhấp đúp vào ô trên sơ đồ cũng có tác dụng như vậy.',
  relationship: 'Quan hệ', type: 'Loại', protocol: 'Giao thức', detection: 'Cách phát hiện', counts: 'Số liệu',
  m_callSites: 'Vị trí gọi phía client', m_uniqueMatches: 'Khớp đúng một route', m_resolvedByRules: 'Giải quyết bằng luật', m_ambiguous: 'Vẫn còn mơ hồ',
  m_unmatched: 'Không khớp', m_unresolved: 'Không đọc được địa chỉ', m_endpoints: 'Endpoint khác nhau', m_imports: 'Import', m_filePairs: 'Cặp tệp phân biệt', m_typeOnlyPairs: 'Cặp chỉ import kiểu', m_runtimeImports: 'Import giá trị', m_files: 'Tệp', m_routes: 'Route',
  st_unique: 'Khớp một route', st_specific: 'Luật: route cụ thể nhất', st_order: 'Luật: thứ tự route', st_ambiguous: 'Mơ hồ', st_unmatched: 'Không route nào khớp', st_unresolved: 'Không đọc được địa chỉ', st_observed: 'Thấy trong mã',
  all: 'Tất cả', resolved: 'Theo luật', viewAll: 'Xem tất cả bằng chứng ({n})', loading: 'Đang tải bằng chứng…', evidenceFailed: 'Không tải được bằng chứng ({message}).',
  evidenceNone: 'Chưa ghi nhận bằng chứng nào cho quan hệ này.', candidates: 'Các route phù hợp', handler: 'Hàm xử lý',
  routeFiles: 'Các tệp route phía server được gọi tới', examples: 'Ví dụ', example: 'Ví dụ', ambiguousTitle: 'Lời gọi mơ hồ ({n})', snapshot: 'Snapshot', version: 'Phiên bản phân tích',
  search: 'Tìm theo đường dẫn, endpoint hoặc hàm xử lý', shown: 'Hiển thị {n} / {total}', allTitle: 'Bằng chứng: {name}', method: 'Phương thức', call: 'Lời gọi', route: 'Route',
  iface: 'Giao diện', provides: 'Route khai báo ({n})', requires: 'Route gọi tới ({n})', calls: '{n} lời gọi', ifaceNone: 'Tệp của thành phần này không khai báo route nào và không lời gọi nào của nó khớp với route.', ifaceUnread: 'Không có thông tin giao diện cho góc nhìn này (kết quả phân tích cũ hoặc dữ liệu demo).',
  ifaceNote: 'Đọc từ mã nguồn: route khai báo trong tệp thành viên, và lời gọi khớp với route của container khác. Route được ghi ở nơi khai báo; phần mã thực hiện nghiệp vụ có thể nằm ở tệp hoặc thành phần khác.',
  ifaceIncomplete: 'Số lời gọi có thể thấp hơn thực tế: kết quả phân tích này chỉ giữ một phần bằng chứng và không có thống kê lời gọi. Phân tích lại để đếm đủ.',
  namingTerm: 'Tên suy luận từ từ khóa "{term}" có trong {n}/{total} đường dẫn tệp.', namingFolder: 'Tên suy luận từ thư mục và các tệp được import nhiều nhất: {basis}', namingSaved: 'Tên lấy từ cách nhóm đã lưu.',
  namingNote: 'Đây là suy luận từ đường dẫn và tên tệp, không phải trách nhiệm nghiệp vụ đã được xác nhận.',
  ifaceCut: 'Hiển thị {n} / {total}.', declaredAt: 'khai báo ở {file}, dòng {line}', calledFrom: 'gọi từ {file}, dòng {line}', openFlow: 'Mở luồng chức năng',
  responsibility: 'Trách nhiệm', members: 'Tệp thành viên ({n})', lines: '{n} dòng', importsOut: 'Import ({n})', importsIn: 'Được import bởi ({n})', typeOnly: 'chỉ kiểu', importNotCall: 'Đọc từ các câu import. Import không chứng minh có lời gọi hàm; loại "chỉ kiểu" sẽ mất khi biên dịch.',
  member: 'Thuộc thành phần này', otherComponent: 'Tệp của thành phần {name}', line: 'dòng {n}',
  view: 'Góc nhìn này', provenance: 'Nguồn gốc', source: 'Nguồn', demoSource: 'Dữ liệu demo (dựng tay)', analysisSource: 'Phân tích của ArchTime', limitations: 'Giới hạn',
  generated: 'Chuẩn bị ngày', selectHint: 'Chọn một ô hoặc một đường để xem nó dựa trên cơ sở nào.', sourceLimits: 'Nguồn gốc và giới hạn',
  m_weak: 'Chỉ có ứng viên yếu', m_conflicts: 'Chỉ tới server khác', m_external: 'Tới host bên ngoài',
  st_weak: 'Ứng viên yếu', st_conflict: 'Chỉ tới server khác', st_external: 'Host bên ngoài',
  why: 'Vì sao có độ tin cậy này',
  'r_matched-calls': '{n} lời gọi khớp với một route', 'r_distinct-endpoints': '{n} endpoint khác nhau được gọi tới',
  'r_ambiguous-calls': '{n} lời gọi cũng có thể tới server hoặc route khác', 'r_conflicting-target': '{n} lời gọi khớp route này nhưng ghi cổng hoặc host của server khác',
  'r_driver-call': 'Chính mã của container khởi tạo hoặc gọi client ({n})', 'r_shared-library': 'Chỉ mã dùng chung mà container import có dùng ({n} tệp): tối đa mức trung bình',
  'r_import-only': 'Có import ({n}) nhưng không thấy khởi tạo hay gọi client', 'r_url-only': 'Chỉ có địa chỉ dịch vụ viết trong mã ({n})', r_configured: 'Cấu hình của ứng dụng khai báo kho dữ liệu này ({n}); chỉ đọc loại của URL kết nối',
  'r_gateway-route': 'Cấu hình gateway chuyển {n} route tới server này', 'r_named-target': '{n} lời gọi ghi tên ứng dụng này; chưa khớp được route',
  target: 'Đích', fit_explicit: 'host ghi trong lời gọi', fit_proxy: 'proxy khi phát triển', 'fit_default-url': 'giá trị mặc định sau biến môi trường', fit_configured: 'base URL từ biến môi trường', fit_relative: 'đường dẫn tương đối',
  ag_agrees: 'khớp với server', ag_unverified: 'chưa xác minh', ag_none: '', ag_differs: 'server khác',
  matchConfidence: 'Độ tin cậy khớp endpoint', targetCheck: 'Xác minh đích', loadMore: 'Tải thêm (còn {n})', loadingMore: 'Đang tải…',
  tc_agrees: 'Khớp', tc_partial: 'Khớp một phần', tc_unverified: 'Chưa xác minh', 'tc_not-read': 'Không đọc được', tc_conflicting: 'Mâu thuẫn',
  tcn_agrees: '{n} khớp', tcn_unverified: '{n} chưa gắn được với server', tcn_notRead: '{n} không ghi host', tcn_conflicts: '{n} ghi server khác',
  tcNote: 'Kiểm tra tĩnh host và cổng viết trong mã, không phải kết nối quan sát được lúc chạy.',
  matchNote: 'Tính từ số endpoint khác nhau đã khớp, số lời gọi có thể tới nơi khác và số mâu thuẫn; ngưỡng là heuristic ban đầu, không phải độ chính xác đã đo.',
  'b_listen-literal': 'cổng viết trong lệnh listen', 'b_listen-default': 'cổng mặc định trong mã (sau biến môi trường)',
  'b_compose-container-port': 'cổng container trong compose', 'b_compose-published-port': 'cổng publish của compose', 'b_compose-service-name': 'chỉ tên service trong compose', 'b_application-name': 'tên ứng dụng mà server đăng ký',
  rewritten: 'viết lại thành',
  unplaced: 'Lời gọi chưa thuộc đường nào ({n})', unplacedHint: 'Các lời gọi của container này không nằm trên đường nào: có thể tới nhiều server, ghi server khác hoặc host bên ngoài, hoặc không đọc được.',
  viewUnplaced: 'Xem các lời gọi này', truncated: 'Chỉ {stored} / {total} mục được lưu cùng kết quả phân tích.',
  sDoes: 'Nó làm gì', sTalks: 'Nó nói chuyện với ai', sCode: 'Đọc code bắt đầu từ đâu', sWhy: 'Vì sao tin điều này', sAll: 'Tất cả {n}', sFewer: 'Thu gọn',
  sUses: 'dùng', sUsedBy: 'được dùng bởi', sNoDesc: 'Chưa đọc được mô tả nào.', sNoCode: 'Chưa ghi nhận dòng mã nào.', sFlow: 'Đi theo một API của nó',
});

type M = ReturnType<typeof useMessages<typeof MSG.en>>;
export type SourceLink = (file: string, line?: number) => string | null;
/** Asks the source for one page of evidence (filtered and searched by the source). */
export type { EvidenceLoader } from '@/features/c4/evidencePage';
/** The calls of a container that no line carries, and how to load them. */
export interface Unplaced { counts: Partial<Record<RelationshipEvidence['status'], number>>; load: EvidenceLoader }
export interface RelationRow { rel: C4Relationship; other: string; otherName: string; direction: 'out' | 'in' }

export type InspectorTarget =
  | { type: 'view'; title: string; provenance: C4Provenance; limitations: string[]; counts: string }
  | { type: 'element'; element: C4Element; relations: RelationRow[]; onOpen?: () => void; unplaced?: Unplaced }
  | { type: 'relationship'; rel: C4Relationship; sourceName: string; targetName: string; evidence: C4Result<RelationshipEvidence[]> | 'loading'; loadEvidence?: EvidenceLoader }
  | { type: 'component'; component: C4Component; profile?: Responsibility; peerName?: (id:string)=>string; openSignal?: (s:ResponsibilitySignal)=>void; relations: RelationRow[]; onOpen: () => void; nameOf?: (id: string) => string; onFlow?: (route: { method: string; path: string; file: string; line: number }) => void }
  | { type: 'file'; file: FileView['files'][number]; componentName: string; imports: FileView['edges']; importedBy: FileView['edges'] };

const heading = 'mb-2 at-label uppercase text-[var(--at-muted)]';
const BASIS_TONE: Record<C4Label, string> = { FACT: 'success', INFERENCE: 'processing', USER_CONFIRMED: 'success', UNKNOWN: 'default', AMBIGUOUS: 'warning', DEMO: 'purple' };
const STATUS_TONE: Record<RelationshipEvidence['status'], string> = { unique: 'success', specific: 'processing', order: 'processing', ambiguous: 'warning', weak: 'warning', conflict: 'error', external: 'default', unmatched: 'error', unresolved: 'default', observed: 'default' };

export function BasisTag({ basis, m }: { basis: C4Label; m: M }) {
  return <Tooltip title={m(`basis${basis}`)}><Tag color={BASIS_TONE[basis]} className="!m-0 font-mono !at-caption tracking-wider">{basis.replace('_', ' ')}</Tag></Tooltip>;
}

function SourceLine({ at: r, link, m, compact }: { at: SourceRef; link?: SourceLink; m: M; compact?: boolean }) {
  const href = link?.(r.file, r.line);
  return <div className="min-w-0">
    <div className="flex items-center gap-1.5">
      <span className="min-w-0 truncate font-mono at-caption text-[var(--at-text)]" title={`${r.file}${r.line ? `:${r.line}` : ''}`}>{r.file}{r.line ? `:${r.line}` : ''}</span>
      {href && <a href={href} target="_blank" rel="noopener noreferrer" title={m('viewSourceHint')} aria-label={`${m('viewSource')}: ${r.file}${r.line ? `:${r.line}` : ''}`}
        className="inline-flex shrink-0 items-center gap-0.5 at-caption text-[var(--at-link)] hover:underline"><ExternalLink size={11} />{!compact && m('viewSource')}</a>}
    </div>
    {r.code && <code className="mt-0.5 block truncate rounded border border-[var(--at-line)] bg-[var(--at-page)] px-1.5 py-0.5 font-mono at-caption text-[var(--at-muted)]" title={r.code}>{r.code}</code>}
    {r.note && <p className="mt-0.5 at-caption text-[var(--at-muted)]">{r.note}</p>}
  </div>;
}

function Relations({ rows, m, onSelectEdge }: { rows: RelationRow[]; m: M; onSelectEdge: (id: string) => void }) {
  const out = rows.filter(r => r.direction === 'out'), inc = rows.filter(r => r.direction === 'in');
  const list = (items: RelationRow[]) => items.length ? <ul className="space-y-1">{items.map(r => <li key={r.rel.id}>
    <button type="button" onClick={() => onSelectEdge(r.rel.id)} className="flex w-full items-center gap-2 rounded-lg border border-[var(--at-line)] px-2 py-1.5 text-left text-xs hover:border-[var(--at-accent)]">
      <span className="min-w-0 flex-1 truncate font-medium text-[var(--at-text)]">{r.otherName}</span>
      <span className="shrink-0 truncate text-[var(--at-muted)]">{r.rel.label}</span>
      <BasisTag basis={r.rel.basis} m={m} />
    </button></li>)}</ul> : <p className="text-xs text-[var(--at-muted)]">{m('none')}</p>;
  return <div className="space-y-4">
    <section><h3 className={heading}>{m('outgoing', { n: out.length })}</h3>{list(out)}</section>
    <section><h3 className={heading}>{m('incoming', { n: inc.length })}</h3>{list(inc)}</section>
  </div>;
}

const Reasons = ({ list, m }: { list?: ConfidenceReason[]; m: M }) => list?.length ? <section>
  <h3 className={heading}>{m('why')}</h3>
  <ul className="list-disc space-y-1 pl-4 leading-snug text-[var(--at-text)]">{list.map(r => <li key={r.code}>{m(`r_${r.code}`, { n: r.value ?? 0 })}</li>)}</ul>
</section> : null;

const TC_TONE: Record<TargetCheck['status'], string> = { agrees: 'success', partial: 'processing', unverified: 'warning', 'not-read': 'default', conflicting: 'error' };

/** Target verification of an HTTP line: its status, the calls behind it and what the agreements rest on. */
function TargetCheckValue({ check, m }: { check: TargetCheck; m: M }) {
  const parts = ([['agrees', check.agrees], ['unverified', check.unverified], ['notRead', check.notRead], ['conflicts', check.conflicts]] as const)
    .filter(([, n]) => n > 0).map(([k, n]) => m(`tcn_${k}`, { n }));
  return <dd className="text-[var(--at-text)]">
    <Tag color={TC_TONE[check.status]} className="!m-0 !at-caption">{m(`tc_${check.status}`)}</Tag>
    {parts.length > 0 && <span className="ml-1.5 text-[var(--at-muted)]">{parts.join(' · ')}</span>}
    {check.bases?.length ? <ul className="mt-1 list-disc pl-4 at-caption leading-snug">{check.bases.map(b => <li key={b.basis}>{m(`b_${b.basis}`)} ({b.calls})</li>)}</ul> : null}
  </dd>;
}

function Confidence({ basis, confidence, reasons, check, m, extra }: { basis: C4Label; confidence?: string; reasons?: ConfidenceReason[]; check?: TargetCheck; m: M; extra?: ReactNode }) {
  return <div className="space-y-3 text-xs">
    <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-2">
      <dt className="text-[var(--at-muted)]">{m('basis')}</dt><dd><BasisTag basis={basis} m={m} /><p className="mt-1 leading-snug text-[var(--at-text)]">{m(`basis${basis}`)}</p></dd>
      <dt className="text-[var(--at-muted)]">{m(check ? 'matchConfidence' : 'level')}</dt><dd className="text-[var(--at-text)]">{m(confidence ? `level${confidence as 'high'}` : 'levelnone')}
        {check && <p className="mt-1 leading-snug text-[var(--at-muted)]">{m('matchNote')}</p>}</dd>
      {check && <><dt className="text-[var(--at-muted)]">{m('targetCheck')}</dt><TargetCheckValue check={check} m={m} /></>}
    </dl>
    <Reasons list={reasons} m={m} />
    {check && <p className="leading-snug text-[var(--at-muted)]">{m('tcNote')}</p>}
    {extra}
    <p className="leading-snug text-[var(--at-muted)]">{m('staticNote')}</p>
  </div>;
}

function EvidenceItem({ e, link, m }: { e: RelationshipEvidence; link?: SourceLink; m: M }) {
  return <li className="space-y-1 rounded-lg border border-[var(--at-line)] p-2 text-xs">
    <div className="flex flex-wrap items-center gap-1.5">
      {e.method && <span className="rounded border border-[var(--at-line-strong)] px-1 font-mono at-caption font-semibold text-[var(--at-text-strong)]">{e.method}</span>}
      {e.endpoint && <span className="min-w-0 truncate font-mono at-caption text-[var(--at-text-strong)]">{e.endpoint}</span>}
      <Tag color={STATUS_TONE[e.status]} className="!m-0 !at-caption">{m(`st_${e.status}`)}</Tag>
    </div>
    <SourceLine at={e.source} link={link} m={m} compact />
    {e.target && <div className="flex gap-1 text-[var(--at-muted)]"><span aria-hidden>→</span><div className="min-w-0 flex-1">
      <SourceLine at={e.target} link={link} m={m} compact />
      {e.target.handler && <p className="font-mono at-caption text-[var(--at-muted)]">{m('handler')}: {e.target.handler}</p>}
    </div></div>}
    {e.targetFit && (e.targetFit.host || e.targetFit.agreement === 'differs') && <p className="at-caption text-[var(--at-muted)]">
      {m('target')}: <span className="font-mono text-[var(--at-text)]">{e.targetFit.host}{e.targetFit.port !== undefined ? `:${e.targetFit.port}` : ''}</span> · {m(`fit_${e.targetFit.fit}`)}{m(`ag_${e.targetFit.agreement}`) ? ` · ${m(`ag_${e.targetFit.agreement}`)}` : ''}{e.targetFit.basis ? ` (${m(`b_${e.targetFit.basis}`)})` : ''}
      {e.targetFit.rewritten && <> · {m('rewritten')} <span className="font-mono text-[var(--at-text)]">{e.targetFit.rewritten}</span></>}</p>}
    {e.candidates && (e.candidates.length > 1 || e.status === 'weak' || e.status === 'conflict') && <div><span className="text-[var(--at-muted)]">{m('candidates')}:</span>
      <ul className="ml-3 list-disc font-mono at-caption text-[var(--at-text)]">{e.candidates.map(c => <li key={c}>{c}</li>)}</ul></div>}
    <p className="at-caption text-[var(--at-muted)]">{e.detection} · {m('snapshot')} <span className="font-mono">{e.snapshot}</span> · {e.analysisVersion}</p>
  </li>;
}

type Filter = 'all' | 'unique' | 'resolved' | 'ambiguous' | 'weak' | 'conflict' | 'external' | 'unmatched' | 'unresolved' | 'observed';
const FILTERS: Filter[] = ['all', 'unique', 'resolved', 'ambiguous', 'weak', 'conflict', 'external', 'unmatched', 'unresolved', 'observed'];
const statusesOf = (f: Filter): RelationshipEvidence['status'][] | undefined => f === 'all' ? undefined : f === 'resolved' ? ['specific', 'order'] : [f];
/** Items asked for at a time in the full list. */
const PAGE_SIZE = 100;


/**
 * Every item of a relationship's evidence, a page at a time: the status filter and the search are the source's (the
 * server's for the analysis), so they reach items past the first page; "load more" asks for the next page.
 */
function AllEvidence({ open, onClose, load, name, link, m }: { open: boolean; onClose: () => void; load: EvidenceLoader; name: string; link?: SourceLink; m: M }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [list, setList] = useState<{ items: RelationshipEvidence[]; page?: EvidencePage; busy: boolean; error?: string }>({ items: [], busy: false });
  const loader = useRef(load);
  useEffect(() => { loader.current = load; }, [load]);
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]);
  const ask = (offset: number) => loader.current({ offset, limit: PAGE_SIZE, ...(statusesOf(filter) ? { status: statusesOf(filter) } : {}), ...(q ? { q } : {}) });
  useEffect(() => {
    if (!open) return;
    let live = true;
    setList(s => ({ ...s, busy: true, error: undefined }));
    void ask(0).then(r => {
      if (!live) return;
      if (r.status === 'ready' || r.status === 'demo' || r.status === 'degraded') setList({ items: r.data, page: r.page, busy: false });
      else setList({ items: [], busy: false, error: r.status === 'error' ? r.message : 'reason' in r ? r.reason ?? r.status : r.status });
    });
    return () => { live = false; };
    // `ask` reads the filter and the search, which are the dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, filter, q]);
  const more = async () => {
    setList(s => ({ ...s, busy: true }));
    const r = await ask(list.items.length);
    setList(s => r.status === 'ready' || r.status === 'demo' || r.status === 'degraded' ? { items: [...s.items, ...r.data], page: r.page, busy: false } : { ...s, busy: false, error: r.status === 'error' ? r.message : r.status });
  };
  const counts = list.page?.counts;
  const count = (f: Filter) => f === 'all' ? list.page?.stored ?? 0 : (statusesOf(f) ?? []).reduce((s, x) => s + (counts?.[x] ?? 0), 0);
  const options = FILTERS.filter(f => f === 'all' || f === filter || count(f) > 0)
    .map(f => ({ value: f, label: `${f === 'all' ? m('all') : f === 'resolved' ? m('resolved') : m(`st_${f}`)}${counts ? ` (${count(f)})` : ''}` }));
  const matched = list.page?.matched ?? list.items.length;
  const left = matched - list.items.length;
  return <Modal open={open} onCancel={onClose} footer={null} width={860} title={m('allTitle', { name })} destroyOnHidden>
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <Segmented size="small" value={filter} onChange={v => setFilter(v as Filter)} options={options} />
      <Input.Search size="small" allowClear placeholder={m('search')} aria-label={m('search')} className="!w-64" value={text} onChange={e => setText(e.target.value)} />
      <span className="ml-auto text-xs text-[var(--at-muted)]" aria-live="polite">{m('shown', { n: list.items.length, total: matched })}</span>
    </div>
    {list.error && <p className="mb-2 text-xs text-[var(--at-danger)]">{m('evidenceFailed', { message: list.error })}</p>}
    <ul className="max-h-[60vh] space-y-1.5 overflow-auto pr-1" aria-busy={list.busy}>{list.items.map(e => <EvidenceItem key={e.id} e={e} link={link} m={m} />)}
      {left > 0 && <li><Button size="small" block loading={list.busy} onClick={() => void more()}>{list.busy ? m('loadingMore') : m('loadMore', { n: left })}</Button></li>}
    </ul>
  </Modal>;
}

function RelationshipEvidenceList({ target, link, m, compact }: { target: Extract<InspectorTarget, { type: 'relationship' }>; link?: SourceLink; m: M; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const ev = target.evidence;
  const items = ev !== 'loading' && (ev.status === 'ready' || ev.status === 'demo' || ev.status === 'degraded') ? ev.data : null;
  const page = ev !== 'loading' && (ev.status === 'ready' || ev.status === 'demo' || ev.status === 'degraded') ? ev.page : undefined;
  // The route files the calls reach, most called first (over every stored item when the source counted them); one
  // example call to each of the three most called, taken from the first page.
  const files = useMemo((): [string, number, RelationshipEvidence[]][] => {
    if (!items) return [];
    const by = new Map<string, RelationshipEvidence[]>();
    for (const e of items) if (e.target?.file) by.set(e.target.file, [...(by.get(e.target.file) ?? []), e]);
    if (page?.topTargets) return page.topTargets.map(t => [t.file, t.items, by.get(t.file) ?? []]);
    return [...by].sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1)).map(([f, list]) => [f, list.length, list]);
  }, [items, page]);
  const load = useMemo(() => target.loadEvidence ?? memoryLoader(items ?? []), [target.loadEvidence, items]);
  if (ev === 'loading') return <p role="status" className="text-xs text-[var(--at-muted)]">{m('loading')}</p>;
  if (ev.status === 'error') return <p className="text-xs text-[var(--at-danger)]">{m('evidenceFailed', { message: ev.message })}</p>;
  if (!items || !items.length) return <p className="text-xs text-[var(--at-muted)]">{m('evidenceNone')}</p>;
  const ambiguous = items.filter(e => e.status === 'ambiguous' || e.status === 'weak' || e.status === 'conflict');
  const ambiguousCount = page ? (page.counts.ambiguous ?? 0) + (page.counts.weak ?? 0) + (page.counts.conflict ?? 0) : ambiguous.length;
  const stored = page?.stored ?? items.length;
  const truncated = page && page.total > page.stored ? <p className="at-caption text-[var(--at-warn)]">{m('truncated', { stored: page.stored, total: page.total })}</p> : null;
  const examples = files.some(([, , list]) => list.length) ? files.filter(([, , list]) => list.length).slice(0, 3).map(([, , list]) => list.find(e => e.status === 'unique') ?? list[0]) : items.slice(0, 3);
  const viewAll = <>
    <Button size="small" block icon={<ListTree size={13} />} onClick={() => setAll(true)}>{m('viewAll', { n: stored })}</Button>
    <AllEvidence open={all} onClose={() => setAll(false)} load={load} name={`${target.sourceName} → ${target.targetName}`} link={link} m={m} />
  </>;
  if (compact) {
    // One write call to the most called route file stands for the rest; every item is one click away.
    const top = files.find(([, , list]) => list.length)?.[2] ?? items;
    const example = top.find(e => e.status === 'unique' && e.method && e.method !== 'GET' && e.method !== '?') ?? top.find(e => e.status === 'unique') ?? top[0];
    return <section className="space-y-2"><h3 className={heading}>{m('example')}</h3><ul><EvidenceItem e={example} link={link} m={m} /></ul>{truncated}{viewAll}</section>;
  }
  return <div className="space-y-4">
    {files.length > 1 && <section><h3 className={heading}>{m('routeFiles')}</h3>
      <ul className="space-y-0.5 text-xs">{files.slice(0, 6).map(([file, n]) => <li key={file} className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-mono at-caption text-[var(--at-text)]" title={file}>{file.split('/').pop()}</span>
        <span className="text-[var(--at-muted)]">{n}</span></li>)}</ul></section>}
    <section><h3 className={heading}>{m('examples')}</h3><ul className="space-y-1.5">{examples.map(e => <EvidenceItem key={e.id} e={e} link={link} m={m} />)}</ul></section>
    {ambiguousCount > 0 && <section><h3 className={heading}>{m('ambiguousTitle', { n: ambiguousCount })}</h3>
      <ul className="space-y-1.5">{ambiguous.slice(0, 2).map(e => <EvidenceItem key={e.id} e={e} link={link} m={m} />)}</ul></section>}
    {truncated}
    {viewAll}
  </div>;
}

/** The calls of a container that no line carries: counts by status, and the list on demand. */
function UnplacedCalls({ unplaced, name, link, m }: { unplaced: Unplaced; name: string; link?: SourceLink; m: M }) {
  const [open, setOpen] = useState(false);
  const entries = Object.entries(unplaced.counts) as [RelationshipEvidence['status'], number][];
  const total = entries.reduce((s, [, n]) => s + n, 0);
  return <section>
    <h3 className={heading}>{m('unplaced', { n: total })}</h3>
    <p className="mb-1.5 leading-snug text-[var(--at-muted)]">{m('unplacedHint')}</p>
    <div className="mb-2 flex flex-wrap gap-1">{entries.map(([k, n]) => <Tag key={k} color={STATUS_TONE[k]} className="!m-0 !at-caption">{m(`st_${k}`)} · {n}</Tag>)}</div>
    <Button size="small" block icon={<ListTree size={13} />} onClick={() => setOpen(true)}>{m('viewUnplaced')}</Button>
    <AllEvidence open={open} onClose={() => setOpen(false)} load={unplaced.load} name={name} link={link} m={m} />
  </section>;
}

/** A component's HTTP interface: the routes its files declare and the routes of other containers its calls reach. */
function Interface({ iface, link, nameOf, onFlow, m }: { iface?: C4Component['interface']; link?: SourceLink; nameOf?: (id: string) => string; onFlow?: (route: { method: string; path: string; file: string; line: number }) => void; m: M }) {
  if (!iface || (!iface.providesTotal && !iface.requiresTotal)) return <p className="text-xs leading-snug text-[var(--at-muted)]">{m(iface ? 'ifaceNone' : 'ifaceUnread')}</p>;
  const file = (f: string) => f.split('/').pop() ?? f;
  const row = (key: string, method: string, path: string, aside: string, at: { file: string; line: number }, sub: string, flow?: () => void) => {
    const href = link?.(at.file, at.line);
    return <li key={key} className="rounded-lg border border-[var(--at-line)] px-2 py-1.5">
      <div className="flex items-center gap-1.5">
        <span className="rounded border border-[var(--at-line-strong)] px-1 font-mono at-caption font-semibold text-[var(--at-text-strong)]">{method}</span>
        <span className="min-w-0 flex-1 truncate font-mono at-caption text-[var(--at-text-strong)]" title={path}>{path}</span>
        <span className="shrink-0 at-caption text-[var(--at-muted)]">{aside}</span>
        {href && <a href={href} target="_blank" rel="noopener noreferrer" title={m('viewSourceHint')} aria-label={`${m('viewSource')}: ${at.file}`} className="shrink-0 text-[var(--at-link)]"><ExternalLink size={12} /></a>}
      </div>
      <p className="truncate at-caption text-[var(--at-muted)]" title={at.file}>{sub}</p>
      {flow && <button type="button" onClick={flow} className="mt-0.5 inline-flex items-center gap-1 at-caption text-[var(--at-link)] hover:underline" aria-label={`${m('openFlow')}: ${method} ${path}`}><Workflow size={11} aria-hidden />{m('openFlow')}</button>}
    </li>;
  };
  return <div className="space-y-3 text-xs">
    {iface.complete === false && <Alert type="warning" showIcon className="text-xs" title={m('ifaceIncomplete')} />}
    {iface.providesTotal > 0 && <section><h3 className={heading}>{m('provides', { n: iface.providesTotal })}</h3>
      <ul className="space-y-1">{iface.provides.map(r => row(`${r.method} ${r.path} ${r.file}:${r.line}`, r.method, r.path, m('calls', { n: r.calls }), r,
        `${m('declaredAt', { file: file(r.file), line: r.line })}${r.handler ? ` · ${r.handler}` : ''}`, onFlow ? () => onFlow(r) : undefined))}</ul>
      {iface.provides.length < iface.providesTotal && <p className="mt-1 text-[var(--at-muted)]">{m('ifaceCut', { n: iface.provides.length, total: iface.providesTotal })}</p>}</section>}
    {iface.requiresTotal > 0 && <section><h3 className={heading}>{m('requires', { n: iface.requiresTotal })}</h3>
      <ul className="space-y-1">{iface.requires.map(r => row(`${r.target} ${r.method} ${r.path} ${r.declared ? `${r.declared.file}:${r.declared.line}` : ''}`, r.method, r.path, `→ ${nameOf?.(r.target) ?? r.target}`, r,
        `${m('calledFrom', { file: file(r.file), line: r.line })} · ${m('calls', { n: r.calls })}`))}</ul>
      {iface.requires.length < iface.requiresTotal && <p className="mt-1 text-[var(--at-muted)]">{m('ifaceCut', { n: iface.requires.length, total: iface.requiresTotal })}</p>}</section>}
    <p className="leading-snug text-[var(--at-muted)]">{m('ifaceNote')}</p>
  </div>;
}

const Metrics = ({ list, m }: { list: C4Metric[]; m: M }) => list.length ? <section>
  <h3 className={heading}>{m('counts')}</h3>
  <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">{list.map(x => <div key={x.key} className="contents">
    <dt className="text-[var(--at-muted)]">{m(`m_${x.key}`)}</dt><dd className="text-right font-semibold text-[var(--at-text-strong)]">{x.value}</dd></div>)}</dl>
</section> : null;

/** `extra`: what else the view rests on (the grouping of components), shown first in its folded source and limitations. */
interface Props { target: InspectorTarget; sourceLink?: SourceLink; onSelectEdge: (id: string) => void; onSelectNode: (id: string) => void; extra?: ReactNode }

/** How many of its lines the Simple card names before "All n". */
const TALKS_SHOWN = 4;
/** How many places to start reading the Simple card offers. */
const CODE_SHOWN = 3;

/** Simple mode: one card that answers what a newcomer asks first (what it does, what it talks to, where to read), and
 *  folds the rest (evidence, confidence, assumptions) under "Why we believe this". Expert keeps the tabs. */
function Plain({ does, rows, code, link, actions, why, m, onSelectEdge }: { does: ReactNode; rows: RelationRow[]; code: SourceRef[]; link?: SourceLink; actions?: ReactNode; why: ReactNode; m: M; onSelectEdge: (id: string) => void }) {
  const [all, setAll] = useState(false);
  // Strongest first: the lines with the most evidence (file pairs, matched calls) say most about what it leans on.
  const strongest = (list: RelationRow[]) => [...list].sort((a, b) => b.rel.evidenceCount - a.rel.evidenceCount);
  const ordered = [...strongest(rows.filter(r => r.direction === 'out')), ...strongest(rows.filter(r => r.direction === 'in'))];
  const shown = all ? ordered : ordered.slice(0, TALKS_SHOWN);
  return <div className="space-y-4 text-xs">
    <section><h3 className={heading}>{m('sDoes')}</h3>{does}</section>
    <section><h3 className={heading}>{m('sTalks')}</h3>
      {ordered.length ? <ul className="-mx-1.5 space-y-0.5">{shown.map(r => <li key={r.rel.id}>
        <button type="button" onClick={() => onSelectEdge(r.rel.id)} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-[var(--at-hover)]">
          <span aria-hidden="true" className="shrink-0 text-[var(--at-muted)]">{r.direction === 'out' ? '→' : '←'}</span>
          <span className="sr-only">{m(r.direction === 'out' ? 'sUses' : 'sUsedBy')}</span>
          <span className="min-w-0 flex-1 truncate text-[var(--at-text)]">{r.otherName}</span>
          <span className="max-w-[45%] shrink-0 truncate text-[var(--at-muted)]">{r.rel.label}</span>
        </button></li>)}</ul> : <p className="text-[var(--at-muted)]">{m('none')}</p>}
      {ordered.length > TALKS_SHOWN && <button type="button" onClick={() => setAll(!all)} className="mt-1 text-[var(--at-link)] hover:underline">{all ? m('sFewer') : m('sAll', { n: ordered.length })}</button>}
    </section>
    <section><h3 className={heading}>{m('sCode')}</h3>
      {code.length ? <ul className="space-y-1.5">{code.slice(0, CODE_SHOWN).map((r, i) => <li key={`${r.file}:${r.line ?? ''}:${i}`}><SourceLine at={{ file: r.file, line: r.line }} link={link} m={m} /></li>)}</ul>
        : <p className="text-[var(--at-muted)]">{m('sNoCode')}</p>}
    </section>
    {actions}
    <details className="border-t border-[var(--at-line)] pt-3">
      <summary className={`cursor-pointer select-none hover:text-[var(--at-text-strong)] ${heading} !mb-0`}>{m('sWhy')}</summary>
      <div className="mt-3 space-y-4">{why}</div>
    </details>
  </div>;
}

/** Where to start reading a component: the member files with the most evidence, else its largest files. */
function startFiles(c: C4Component, profile?: Responsibility): SourceRef[] {
  if (profile?.signals.length) {
    const by = new Map<string, { file: string; line?: number; n: number }>();
    for (const sig of profile.signals) { const at = by.get(sig.file) ?? { file: sig.file, line: sig.line, n: 0 }; at.n++; by.set(sig.file, at); }
    return [...by.values()].sort((a, b) => b.n - a.n || a.file.localeCompare(b.file)).slice(0, CODE_SHOWN).map(({ file, line }) => ({ file, line }));
  }
  return [...c.members].sort((a, b) => (b.lines ?? 0) - (a.lines ?? 0) || a.path.localeCompare(b.path)).slice(0, CODE_SHOWN).map(f => ({ file: f.path }));
}

export default function C4Inspector({ target, sourceLink, onSelectEdge, onSelectNode, extra }: Props) {
  const m = useMessages(MSG);
  const simple = useSimple();
  const tabs = (items: { key: string; label: string; children: ReactNode }[]) =>
    <Tabs size="small" items={items} tabBarGutter={14} className="[&_.ant-tabs-nav]:!mb-3 [&_.ant-tabs-tab]:!text-[12.5px]" />;

  if (target.type === 'view') {
    return <div className="space-y-4 text-xs">
      <div><p className={heading}>{m('view')}</p><p className="text-sm font-semibold text-[var(--at-text-strong)]">{target.title}</p>
        <p className="mt-0.5 text-[var(--at-muted)]">{target.counts}</p><p className="mt-2 text-[var(--at-muted)]">{m('selectHint')}</p></div>
      {/* Folded: what the view rests on is there for whoever asks, not in the way of a first look. */}
      <details className="group space-y-3">
        <summary className={`cursor-pointer select-none hover:text-[var(--at-text-strong)] ${heading}`}>{m('sourceLimits')}</summary>
      {extra && <div className="mt-3 space-y-3">{extra}</div>}
      <section className="mt-3"><h3 className={heading}>{m('provenance')}</h3>
        <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1">
          <dt className="text-[var(--at-muted)]">{m('source')}</dt><dd>{target.provenance.source === 'demo' ? <Tag color="purple" className="!m-0">{m('demoSource')}</Tag> : m('analysisSource')}</dd>
          <dt className="text-[var(--at-muted)]">{m('snapshot')}</dt><dd className="font-mono">{target.provenance.snapshot.hash}{target.provenance.snapshot.branch ? ` · ${target.provenance.snapshot.branch}` : ''}</dd>
          <dt className="text-[var(--at-muted)]">{m('version')}</dt><dd className="font-mono">{target.provenance.analysisVersion}</dd>
          <dt className="text-[var(--at-muted)]">{m('generated')}</dt><dd>{target.provenance.generatedAt}</dd>
        </dl>
        <ul className="mt-2 list-disc space-y-1 pl-4 leading-snug text-[var(--at-text)]">{target.provenance.notes.map(n => <li key={n}>{n}</li>)}</ul></section>
      <section><h3 className={heading}>{m('limitations')}</h3>{target.limitations.length
        ? <ul className="list-disc space-y-1 pl-4 leading-snug text-[var(--at-text)]">{target.limitations.map(l => <li key={l}>{l}</li>)}</ul>
        : <p className="text-[var(--at-muted)]">{m('none')}</p>}</section>
      </details>
    </div>;
  }

  if (target.type === 'element') {
    const e = target.element;
    const head = <div className="mb-3">
        <div className="flex items-start gap-2"><h2 className="min-w-0 flex-1 text-base font-semibold text-[var(--at-text-strong)]">{e.name}</h2><BasisTag basis={e.basis} m={m} /></div>
        <p className="text-xs text-[var(--at-muted)]">{m(`kind_${e.kind}`)} · {e.outside ? m('outside') : m('inside')}</p>
        {target.onOpen && <Button type="primary" size="small" className="mt-2" icon={<FolderOpen size={13} />} onClick={target.onOpen} title={m('drillHint')}>{m('openComponents')}</Button>}
      </div>;
    const assumptions = !!e.assumptions?.length && <section><h3 className={heading}>{m('assumptions')}</h3>
      <ul className="space-y-1">{e.assumptions.map(a => <li key={a} className="rounded-lg border border-dashed border-[var(--at-warn)]/60 px-2 py-1.5 leading-snug text-[var(--at-text)]"><span className="font-mono at-caption font-semibold text-[var(--at-warn)]">ASSUMPTION</span> {a}</li>)}</ul></section>;
    if (simple) return <div>{head}<Plain m={m} link={sourceLink} onSelectEdge={onSelectEdge} rows={target.relations} code={e.evidence}
      does={<>{e.description ? <p className="leading-snug text-[var(--at-text)]">{e.description}</p> : <p className="text-[var(--at-muted)]">{m('sNoDesc')}</p>}
        {e.technology.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{e.technology.map(t => <Tag key={t} className="!m-0">{t}</Tag>)}</div>}</>}
      why={<><Confidence basis={e.basis} confidence={e.confidence} m={m} />
        {e.evidence.length > CODE_SHOWN && <section><h3 className={heading}>{m('evidence')} ({e.evidence.length})</h3>
          <ul className="space-y-1.5">{e.evidence.map((r, i) => <li key={`${r.file}:${r.line}:${i}`} className="rounded-lg border border-[var(--at-line)] p-2"><SourceLine at={r} link={sourceLink} m={m} /></li>)}</ul></section>}
        {target.unplaced && <UnplacedCalls unplaced={target.unplaced} name={e.name} link={sourceLink} m={m} />}
        {assumptions}
        {e.technology.length > 0 && <p className="leading-snug text-[var(--at-muted)]">{m('techNote')}</p>}</>} /></div>;
    return <div>
      {head}
      {tabs([
        { key: 'overview', label: m('overview'), children: <div className="space-y-3 text-xs">
          {e.description && <p className="leading-snug text-[var(--at-text)]">{e.description}</p>}
          {e.technology.length > 0 && <div className="flex flex-wrap gap-1">{e.technology.map(t => <Tag key={t} className="!m-0">{t}</Tag>)}</div>}
          <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1">
            <dt className="text-[var(--at-muted)]">{m('relations')}</dt><dd className="text-[var(--at-text)]">{m('outgoing', { n: target.relations.filter(r => r.direction === 'out').length })} · {m('incoming', { n: target.relations.filter(r => r.direction === 'in').length })}</dd>
            <dt className="text-[var(--at-muted)]">{m('evidence')}</dt><dd className="text-[var(--at-text)]">{e.evidence.length}</dd>
            <dt className="text-[var(--at-muted)]">{m('confidence')}</dt><dd className="flex items-center gap-1.5"><BasisTag basis={e.basis} m={m} /><span className="text-[var(--at-text)]">{m(e.confidence ? `level${e.confidence}` : 'levelnone')}</span></dd>
          </dl>
          {target.unplaced && <UnplacedCalls unplaced={target.unplaced} name={e.name} link={sourceLink} m={m} />}
          {assumptions}
        </div> },
        { key: 'tech', label: m('technology'), children: <div className="space-y-2 text-xs">
          {e.technology.length ? <div className="flex flex-wrap gap-1">{e.technology.map(t => <Tag key={t} className="!m-0">{t}</Tag>)}</div> : <p className="text-[var(--at-muted)]">{m('noTech')}</p>}
          <p className="leading-snug text-[var(--at-muted)]">{m('techNote')}</p>
        </div> },
        { key: 'rel', label: m('relations'), children: <Relations rows={target.relations} m={m} onSelectEdge={onSelectEdge} /> },
        { key: 'ev', label: `${m('evidence')} (${e.evidence.length})`, children: e.evidence.length
          ? <ul className="space-y-1.5">{e.evidence.map((r, i) => <li key={`${r.file}:${r.line}:${i}`} className="rounded-lg border border-[var(--at-line)] p-2"><SourceLine at={r} link={sourceLink} m={m} /></li>)}</ul>
          : <p className="text-xs text-[var(--at-muted)]">{m('noEvidence')}</p> },
        { key: 'conf', label: m('confidence'), children: <Confidence basis={e.basis} confidence={e.confidence} m={m} /> },
      ])}
    </div>;
  }

  if (target.type === 'relationship') {
    const r = target.rel;
    const head = <div className="mb-3">
        <p className={heading}>{m('relationship')}</p>
        <div className="flex items-start gap-2"><h2 className="min-w-0 flex-1 text-base font-semibold text-[var(--at-text-strong)]">
          <button type="button" className="hover:underline" onClick={() => onSelectNode(r.source)}>{target.sourceName}</button>
          <span className="text-[var(--at-muted)]"> → </span>
          <button type="button" className="hover:underline" onClick={() => onSelectNode(r.target)}>{target.targetName}</button></h2>
          <BasisTag basis={r.basis} m={m} /></div>
      </div>;
    if (simple) return <div>{head}<div className="space-y-4 text-xs">
      <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1.5">
        <dt className="text-[var(--at-muted)]">{m('type')}</dt><dd className="text-[var(--at-text)]">{r.type}</dd>
        {r.protocol && <><dt className="text-[var(--at-muted)]">{m('protocol')}</dt><dd className="text-[var(--at-text)]">{r.protocol}</dd></>}
      </dl>
      {r.evidenceCount > 0 && <RelationshipEvidenceList target={target} link={sourceLink} m={m} compact />}
      <details className="border-t border-[var(--at-line)] pt-3">
        <summary className={`cursor-pointer select-none hover:text-[var(--at-text-strong)] ${heading} !mb-0`}>{m('sWhy')}</summary>
        <div className="mt-3 space-y-4">
          <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1.5"><dt className="text-[var(--at-muted)]">{m('detection')}</dt><dd className="leading-snug text-[var(--at-text)]">{r.detection}</dd></dl>
          <Confidence basis={r.basis} confidence={r.confidence} reasons={r.confidenceReasons} check={r.targetCheck} m={m} />
          <Metrics list={r.metrics} m={m} />
          {r.note && <p className="rounded-lg border border-dashed border-[var(--at-warn)]/60 px-2 py-1.5 leading-snug text-[var(--at-text)]">{r.note}</p>}
        </div>
      </details>
    </div></div>;
    return <div>
      {head}
      {tabs([
        { key: 'overview', label: m('overview'), children: <div className="space-y-4 text-xs">
          <dl className="grid grid-cols-[6.5rem_1fr] gap-x-2 gap-y-1.5">
            <dt className="text-[var(--at-muted)]">{m('type')}</dt><dd className="text-[var(--at-text)]">{r.type}</dd>
            {r.protocol && <><dt className="text-[var(--at-muted)]">{m('protocol')}</dt><dd className="text-[var(--at-text)]">{r.protocol}</dd></>}
            <dt className="text-[var(--at-muted)]">{m('detection')}</dt><dd className="leading-snug text-[var(--at-text)]">{r.detection}</dd>
            <dt className="text-[var(--at-muted)]">{m(r.targetCheck ? 'matchConfidence' : 'confidence')}</dt><dd className="flex items-center gap-1.5"><BasisTag basis={r.basis} m={m} /><span className="text-[var(--at-text)]">{m(r.confidence ? `level${r.confidence}` : 'levelnone')}</span></dd>
            {r.targetCheck && <><dt className="text-[var(--at-muted)]">{m('targetCheck')}</dt><TargetCheckValue check={r.targetCheck} m={m} /></>}
          </dl>
          <Reasons list={r.confidenceReasons} m={m} />
          <Metrics list={r.metrics} m={m} />
          {r.note && <p className="rounded-lg border border-dashed border-[var(--at-warn)]/60 px-2 py-1.5 leading-snug text-[var(--at-text)]">{r.note}</p>}
          {r.evidenceCount > 0 && <RelationshipEvidenceList target={target} link={sourceLink} m={m} compact />}
        </div> },
        { key: 'ev', label: `${m('evidence')} (${r.evidenceCount})`, children: <RelationshipEvidenceList target={target} link={sourceLink} m={m} /> },
        { key: 'conf', label: m('confidence'), children: <Confidence basis={r.basis} confidence={r.confidence} reasons={r.confidenceReasons} check={r.targetCheck} m={m} /> },
      ])}
    </div>;
  }

  if (target.type === 'component') {
    const c = target.component;
    const total = c.members.reduce((s, x) => s + (x.lines ?? 0), 0);
    const naming = c.naming && <p className="mt-1 at-caption leading-snug text-[var(--at-muted)]">
          {c.naming.method === 'path-term' ? m('namingTerm', { term: c.naming.term ?? '', n: c.naming.filesWithTerm ?? 0, total: c.naming.files })
            : c.naming.method === 'folder' ? m('namingFolder', { basis: c.naming.basis ?? '' }) : m('namingSaved')}
          {c.basis !== 'USER_CONFIRMED' && <> {m('namingNote')}</>}</p>;
    const open = <Button type="primary" size="small" className="mt-2" icon={<FolderOpen size={13} />} onClick={target.onOpen} title={m('drillHint')}>{m('openFiles')}</Button>;
    const busiest = [...(c.interface?.provides ?? [])].sort((a, b) => b.calls - a.calls)[0];
    if (simple) {
      const vi = m.language === 'vi';
      const said = target.profile ? describe(target.profile, vi).slice(0, 3) : [];
      return <div>
        <div className="mb-3">
          <div className="flex items-start gap-2"><h2 className="min-w-0 flex-1 text-base font-semibold text-[var(--at-text-strong)]">{c.name}</h2><BasisTag basis={c.basis} m={m} /></div>
          <p className="text-xs text-[var(--at-muted)]">{m('kind_component')} · {m('members', { n: c.members.length })}</p>
        </div>
        <Plain m={m} link={sourceLink} onSelectEdge={onSelectEdge} rows={target.relations} code={startFiles(c, target.profile)}
          does={said.length ? <ul className="space-y-1 leading-snug text-[var(--at-text)]">{said.map(row => <li key={row} className="break-words">{row}</li>)}</ul>
            : c.responsibility ? <p className="leading-snug text-[var(--at-text)]">{c.responsibility}</p> : <p className="text-[var(--at-muted)]">{m('sNoDesc')}</p>}
          actions={<div className="flex flex-wrap gap-2">{open}
            {busiest && target.onFlow && <Button size="small" className="mt-2" icon={<Workflow size={13} />} onClick={() => target.onFlow?.(busiest)} title={`${busiest.method} ${busiest.path}`}>{m('sFlow')}</Button>}</div>}
          why={<>{naming}
            {target.profile && target.peerName && target.openSignal && <section><h3 className={heading}>{m('responsibility')}</h3>
              <C4Responsibility key={c.id} vi={vi} profile={target.profile} link={sourceLink} nameOf={target.peerName} open={target.openSignal} /></section>}
            <section><h3 className={heading}>{m('iface')}</h3><Interface iface={c.interface} link={sourceLink} nameOf={target.nameOf} onFlow={target.onFlow} m={m} /></section>
            <Confidence basis={c.basis} m={m} /></>} />
      </div>;
    }
    return <div>
      <div className="mb-3">
        <div className="flex items-start gap-2"><h2 className="min-w-0 flex-1 text-base font-semibold text-[var(--at-text-strong)]">{c.name}</h2><BasisTag basis={c.basis} m={m} /></div>
        <p className="text-xs text-[var(--at-muted)]">{m('kind_component')} · {m('members', { n: c.members.length })}{total ? ` · ${m('lines', { n: total })}` : ''}</p>
        {naming}
        {open}
      </div>
      {tabs([
        ...(target.profile && target.peerName && target.openSignal ? [{ key: 'responsibility', label: m('responsibility'), children:
          <C4Responsibility key={c.id} vi={m.language==='vi'} profile={target.profile} link={sourceLink} nameOf={target.peerName} open={target.openSignal}/> }] : []),
        { key: 'files', label: m('files'), children: <div className="space-y-3 text-xs">
          <p className="leading-snug text-[var(--at-text)]"><span className="text-[var(--at-muted)]">{m.language==='vi'?'Mô tả trong mapping':'Mapping description'} · </span>{c.responsibility}</p>
          <ul className="space-y-1">{c.members.map(f => {
            const href = sourceLink?.(f.path);
            const name = f.path.split('/').pop();
            return <li key={f.path} className="flex items-center gap-2 rounded-lg border border-[var(--at-line)] px-2 py-1.5" title={f.path}>
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono at-caption font-semibold text-[var(--at-text-strong)]">{name}</p>
                <p className="truncate font-mono at-caption text-[var(--at-muted)]">{f.path.slice(0, f.path.length - (name?.length ?? 0))}</p>
              </div>
              {f.lines !== undefined && <span className="shrink-0 text-[var(--at-muted)]">{m('lines', { n: f.lines })}</span>}
              {href && <a href={href} target="_blank" rel="noopener noreferrer" title={m('viewSourceHint')} aria-label={`${m('viewSource')}: ${f.path}`} className="shrink-0 text-[var(--at-link)]"><ExternalLink size={12} /></a>}
            </li>;
          })}</ul>
        </div> },
        { key: 'iface', label: m('iface'), children: <Interface iface={c.interface} link={sourceLink} nameOf={target.nameOf} onFlow={target.onFlow} m={m} /> },
        { key: 'rel', label: m('relations'), children: <Relations rows={target.relations} m={m} onSelectEdge={onSelectEdge} /> },
        { key: 'conf', label: m('confidence'), children: <Confidence basis={c.basis} m={m} /> },
      ])}
    </div>;
  }

  const f = target.file;
  const edgeList = (edges: FileView['edges'], other: 'from' | 'to') => edges.length ? <ul className="space-y-1">{edges.map(e => <li key={`${e.from}>${e.to}:${e.line}`}>
    <button type="button" onClick={() => onSelectNode(e[other])} className="w-full rounded-lg border border-[var(--at-line)] px-2 py-1.5 text-left hover:border-[var(--at-accent)]">
      <span className="block truncate font-mono at-caption text-[var(--at-text)]" title={e[other]}>{e[other].split('/').pop()}</span>
      <span className="at-caption text-[var(--at-muted)]">{e.from.split('/').pop()}, {m('line', { n: e.line })}{e.typeOnly ? ` · ${m('typeOnly')}` : ''}</span>
    </button></li>)}</ul> : <p className="text-[var(--at-muted)]">{m('none')}</p>;
  return <div className="space-y-4 text-xs">
    <div>
      <p className={heading}>{m('kind_file')}</p>
      <h2 className="break-all font-mono text-sm font-semibold text-[var(--at-text-strong)]">{f.path.split('/').pop()}</h2>
      <SourceLine at={{ file: f.path }} link={sourceLink} m={m} />
      <p className="mt-1 text-[var(--at-muted)]">{f.member ? m('member') : m('otherComponent', { name: target.componentName })}{f.lines ? ` · ${m('lines', { n: f.lines })}` : ''}</p>
      <div className="mt-1"><BasisTag basis="FACT" m={m} /></div>
    </div>
    <section><h3 className={heading}>{m('importsOut', { n: target.imports.length })}</h3>{edgeList(target.imports, 'to')}</section>
    <section><h3 className={heading}>{m('importsIn', { n: target.importedBy.length })}</h3>{edgeList(target.importedBy, 'from')}</section>
    <p className="leading-snug text-[var(--at-muted)]">{m('importNotCall')}</p>
  </div>;
}
