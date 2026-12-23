// The server's C4 analysis names things with stable codes (an element's key, a relationship's type, an assumption, a
// limitation) so the page can say them in the reader's language. Anything without a translation is shown as sent.
import type { C4Element, C4Relationship, ComponentView, ContainerView, RelationshipEvidence } from './types.ts';

type Lang = 'en' | 'vi';
type Words = Record<string, { en: string; vi: string }>;

const NAMES: Words = {
  'web-app': { en: 'Web Application', vi: 'Ứng dụng Web' },
  api: { en: 'Backend API', vi: 'Backend API' },
  worker: { en: 'Worker', vi: 'Tiến trình nền' },
  'server-app': { en: 'Server Application', vi: 'Ứng dụng máy chủ' },
  'desktop-app': { en: 'Desktop Application', vi: 'Ứng dụng desktop' },
  'cli-app': { en: 'Command-line Application', vi: 'Ứng dụng dòng lệnh' },
  'mobile-app': { en: 'Mobile Application', vi: 'Ứng dụng di động' },
  'store:mongodb': { en: 'MongoDB', vi: 'MongoDB' },
  'store:postgresql': { en: 'PostgreSQL', vi: 'PostgreSQL' },
  'store:mysql': { en: 'MySQL', vi: 'MySQL' },
  'store:redis': { en: 'Redis', vi: 'Redis' },
  'store:sqlite': { en: 'SQLite', vi: 'SQLite' },
  'store:datastore': { en: 'Google Cloud Datastore', vi: 'Google Cloud Datastore' },
  'store:sql': { en: 'SQL database', vi: 'Cơ sở dữ liệu SQL' },
  'ext:git': { en: 'Git Repository', vi: 'Kho Git' },
  'ext:jira': { en: 'Jira Cloud', vi: 'Jira Cloud' },
  'ext:llm': { en: 'LLM Provider', vi: 'Nhà cung cấp LLM' },
  'ext:github-oauth': { en: 'GitHub OAuth', vi: 'GitHub OAuth' },
  'ext:google-oauth': { en: 'Google OAuth', vi: 'Google OAuth' },
  'ext:email': { en: 'Email Service', vi: 'Dịch vụ Email' },
  'ext:payment': { en: 'Payment Gateway', vi: 'Cổng thanh toán' },
  'ext:storage': { en: 'File Storage', vi: 'Lưu trữ tệp' },
};

const DESCRIPTIONS: Words = {
  'web-app': { en: 'Browser application built from this package.', vi: 'Ứng dụng chạy trên trình duyệt, build từ gói này.' },
  api: { en: 'Server application that declares HTTP routes.', vi: 'Ứng dụng phía server khai báo các route HTTP.' },
  worker: { en: 'Background process that consumes a queue.', vi: 'Tiến trình nền xử lý hàng đợi.' },
  'server-app': { en: 'Server application that answers HTTP requests.', vi: 'Ứng dụng phía server trả lời các yêu cầu HTTP.' },
  'desktop-app': { en: 'Program with windows that runs on the user\'s computer.', vi: 'Chương trình có cửa sổ, chạy trên máy người dùng.' },
  'cli-app': { en: 'Program started from a main class; no server and no window was found in it.', vi: 'Chương trình chạy từ một main class; không thấy server hay cửa sổ nào trong mã.' },
  'mobile-app': { en: 'Android application.', vi: 'Ứng dụng Android.' },
};

const PHRASES: Words = {
  // Assumptions: what static analysis cannot read.
  'deployed-separately': { en: 'Deployed as its own process; how it is hosted cannot be read from the code.', vi: 'Được triển khai như một tiến trình riêng; cách triển khai thực tế không đọc được từ mã.' },
  'store-deployment-unknown': { en: 'Where this data store runs and who owns it cannot be read from the code.', vi: 'Kho dữ liệu chạy ở đâu và do ai quản lý không đọc được từ mã.' },
  'integration-enabled-unknown': { en: 'Whether this integration is enabled in a deployment depends on configuration the analysis never reads.', vi: 'Tích hợp này có được bật khi triển khai hay không phụ thuộc vào cấu hình mà phân tích không đọc.' },
  // Relationship types and how they were found.
  'http-request': { en: 'HTTP request', vi: 'Yêu cầu HTTP' },
  'Database driver': { en: 'Database driver', vi: 'Driver cơ sở dữ liệu' },
  'Cache / key-value client': { en: 'Cache / key-value client', vi: 'Client cache / key-value' },
  ORM: { en: 'ORM', vi: 'ORM' },
  'Git client': { en: 'Git client', vi: 'Git client' },
  'HTTP API': { en: 'HTTP API', vi: 'API HTTP' },
  'AI model API': { en: 'AI model API', vi: 'API mô hình AI' },
  'Identity provider': { en: 'Identity provider', vi: 'Nhà cung cấp định danh' },
  'Email delivery': { en: 'Email delivery', vi: 'Gửi email' },
  'Payment API': { en: 'Payment API', vi: 'API thanh toán' },
  'Object storage': { en: 'Object storage', vi: 'Lưu trữ đối tượng' },
  'static-http-matching': { en: 'Static analysis: HTTP calls of the client matched to the routes the server declares', vi: 'Phân tích tĩnh: lời gọi HTTP phía client được khớp với các route server khai báo' },
  'gateway-route': { en: 'Static analysis: a gateway route forwards requests to this server', vi: 'Phân tích tĩnh: một route của gateway chuyển request tới server này' },
  'static-driver-usage': { en: 'Static analysis: code that imports and opens the driver', vi: 'Phân tích tĩnh: mã import và khởi tạo driver' },
  'static-integration-usage': { en: 'Static analysis: SDK imports, client calls and service addresses in the code', vi: 'Phân tích tĩnh: import SDK, lời gọi client và địa chỉ dịch vụ trong mã' },
  // Provenance notes.
  'static-analysis': { en: 'Inferred by static analysis of the source at this snapshot\'s commit.', vi: 'Suy ra bằng phân tích tĩnh mã nguồn tại commit của snapshot.' },
  'not-runtime': { en: 'Shows what the code can do, not what runs in production.', vi: 'Cho biết mã có thể làm gì, không phải điều thực sự chạy trên production.' },
  'mapping-proposed': { en: 'This grouping is computed in memory and is not saved.', vi: 'Hệ thống suy luận cách nhóm trong bộ nhớ và không ghi vào dự án.' },
  'mapping-stale': { en: 'Saved grouping is out of date.', vi: 'Cách nhóm đã lưu không còn khớp đồ thị hoặc phiên bản thuật toán.' },
  'unassigned-files': { en: 'Files without a component', vi: 'Tệp chưa được gán thành phần' },
  'shared-code-not-drawn': { en: 'Shared files are outside this container', vi: 'Tệp dùng chung nằm ngoài sơ đồ này' },
  'outside-snapshot-graph': { en: 'Imports omitted because they are absent from the snapshot graph', vi: 'Import không có trong đồ thị snapshot nên được bỏ qua' },
  'imports-leaving-container': { en: 'Imports outside this container', vi: 'Import ra ngoài container' },
  'incoming-http-by-route-file': { en: 'Incoming calls point to the route declaration. The handler may be in another file.', vi: 'Lời gọi đến trỏ vào tệp khai báo route. Hàm xử lý có thể nằm ở tệp khác.' },
  'context-not-traced': { en: 'Evidence without a component', vi: 'Bằng chứng chưa gắn được với thành phần' },
  'context-from-shortened-evidence': { en: 'Only stored evidence is shown.', vi: 'Chỉ hiển thị bằng chứng đã lưu sau khi rút gọn.' },
  'files-capped': { en: 'Some neighboring files were omitted', vi: 'Đã ẩn một số tệp liên quan' },
  'no-env-read': { en: 'Environment files, keys and credentials are never read.', vi: 'Không đọc tệp môi trường, khóa hay thông tin xác thực.' },
};

const LIMITATIONS: Words = {
  'no-manifest': { en: 'No package manifest (package.json) and no Java code was found, so no application could be identified.', vi: 'Không tìm thấy manifest gói (package.json) hay mã Java nên không xác định được ứng dụng nào.' },
  'no-application-container': { en: 'No application (web, API, worker, desktop or command line) was recognised in this repository.', vi: 'Không nhận ra ứng dụng nào (web, API, tiến trình nền, desktop hay dòng lệnh) trong repository.' },
  'package-not-container': { en: 'A package that is not an application', vi: 'Gói không phải là ứng dụng' },
  'entry-reachability-low': { en: 'Few files are reachable from the entry point; the rest were assigned by folder', vi: 'Ít tệp đi tới được từ điểm vào; phần còn lại được gán theo thư mục' },
  'routes-without-known-prefix': { en: 'Some routes are declared under a mount the analysis could not follow', vi: 'Một số route khai báo dưới điểm mount mà phân tích không lần theo được' },
  'http-calls-without-server': { en: 'HTTP calls with no recognised server in the repository', vi: 'Có lời gọi HTTP nhưng không nhận ra server nào trong repository' },
  'files-too-large': { en: 'Files too large to read', vi: 'Tệp quá lớn, không đọc' },
  'source-limit': { en: 'Source files beyond the analysis limit were not read', vi: 'Các tệp nguồn vượt giới hạn phân tích không được đọc' },
  'manifest-limit': { en: 'Manifests beyond the limit were not read', vi: 'Các manifest vượt giới hạn không được đọc' },
  'evidence-truncated': { en: 'Evidence lists were shortened to keep the stored result small', vi: 'Danh sách bằng chứng được rút gọn để kết quả lưu trữ không quá lớn' },
  'ports-from-code-defaults': { en: 'Server ports are the values written in the code (or their defaults); an environment variable may change them', vi: 'Cổng của server là giá trị viết trong mã (hoặc giá trị mặc định); biến môi trường có thể đổi chúng' },
  'http-calls-in-unreached-code': { en: 'HTTP calls in shared code that no container\'s imports reach (for example code run in a web worker or over IPC) are not attributed to any line', vi: 'Lời gọi HTTP trong mã dùng chung mà không container nào import tới (ví dụ mã chạy trong web worker hoặc qua IPC) không được gán cho đường nào' },
  'java-http-clients-known': { en: 'HTTP calls of Java and Kotlin code are read for the usual clients only; a call through another client is not seen', vi: 'Lời gọi HTTP trong mã Java và Kotlin chỉ được đọc với các client phổ biến; lời gọi qua client khác không thấy được' },
  'gateway-target-unknown': { en: 'Gateway routes to a host no container of the repository is known by', vi: 'Route của gateway trỏ tới host không ứng với container nào trong repository' },
  'browser-scripts-not-assigned': { en: 'JavaScript files a Java server serves belong to no container', vi: 'Các tệp JavaScript do server Java phục vụ không thuộc container nào' },
  'manifest-unreadable': { en: 'A manifest could not be read', vi: 'Không đọc được một manifest' },
  'proxy-rewrite-not-read': { en: 'The development proxy rewrites paths in a way the analysis does not read; its calls are left unresolved', vi: 'Proxy phát triển viết lại đường dẫn theo cách phân tích không đọc được; các lời gọi qua nó để ở trạng thái chưa đọc được địa chỉ' },
};

const say = (words: Words, code: string, lang: Lang) => words[code]?.[lang];

/** "web-app-fe: entry-reachability-low (12/40 files ...)" → the translated sentence, with the subject and details kept. */
export function limitationText(text: string, lang: Lang): string {
  const m = /^(?:([^\s:]+): )?([a-z][a-z-]+)(?::? ?(.*))?$/.exec(text);
  if (!m) return text;
  const [, subject, code, detail] = m;
  const phrase = say(LIMITATIONS, code, lang) ?? say(PHRASES, code, lang);
  if (!phrase) return text;
  if (['mapping-proposed', 'mapping-stale', 'incoming-http-by-route-file', 'context-from-shortened-evidence'].includes(code)) return subject ? subject + ' · ' + phrase : phrase;
  if (lang === 'vi' && code === 'routes-without-known-prefix' && detail) return (subject ? subject + ': ' : '') + phrase + ' (' + (detail.match(/\d+/)?.[0] ?? '—') + ' khai báo)';
  if (['unassigned-files', 'shared-code-not-drawn', 'imports-leaving-container', 'files-capped', 'context-not-traced'].includes(code)) return phrase + ' · ' + (detail?.match(/\d+/)?.[0] ?? '—');
  const rest = detail?.trim().replace(/^\((.*)\)$/, '$1');
  return `${subject ? `${subject}: ` : ''}${phrase}${rest ? ` (${rest})` : ''}`;
}

function element(e: C4Element, lang: Lang): C4Element {
  const name = e.key ? say(NAMES, e.key, lang) : undefined;
  const kindText = e.key ? say(DESCRIPTIONS, e.key, lang) : undefined;
  // Several applications of one kind are told apart by their own name ("auth-service"); the kind goes to the description.
  const description = e.description ? undefined : e.qualifier && name && kindText ? `${name}. ${kindText}` : kindText;
  return {
    ...e,
    ...(name ? { name: e.qualifier ?? name } : {}),
    ...(description ? { description } : {}),
    ...(e.assumptions ? { assumptions: e.assumptions.map(a => say(PHRASES, a, lang) ?? a) } : {}),
  };
}

const relationship = (r: C4Relationship, lang: Lang): C4Relationship => ({ ...r, type: say(PHRASES, r.type, lang) ?? r.type, detection: say(PHRASES, r.detection, lang) ?? r.detection });

/** The view in the reader's language. A demo view is hand-written and returned as it is. */
export function localizeContainerView(view: ContainerView, lang: Lang): ContainerView {
  if (view.provenance.source === 'demo') return view;
  return {
    ...view,
    elements: view.elements.map(e => element(e, lang)),
    relationships: view.relationships.map(r => relationship(r, lang)),
    limitations: view.limitations.map(l => limitationText(l, lang)),
    provenance: { ...view.provenance, notes: view.provenance.notes.map(n => say(PHRASES, n, lang) ?? n) },
  };
}

/** The clustering's description of a group ("12 files in src/x. Most depended on: a.ts, b.ts."), in the language shown. */
export function folderBasisText(basis: string, lang: Lang): string {
  const hit = /^(\d+) files in (.+?)\. Most depended on: (.*?)\.( No folder naming convention identifies a role\.)?$/.exec(basis);
  if (!hit || lang !== 'vi') return basis;
  const place = hit[2] === 'several folders' ? 'nhiều thư mục' : hit[2];
  return `${hit[1]} tệp trong ${place}. Được phụ thuộc nhiều nhất: ${hit[3]}.${hit[4] ? ' Không có quy ước tên thư mục nào cho biết vai trò.' : ''}`;
}

export function localizeComponentView(view: ComponentView, lang: Lang): ComponentView {
  if (view.provenance.source === 'demo') return view;
  return {
    ...view,
    components: view.components.map(c => {
      const named = c.naming?.basis ? { ...c, naming: { ...c.naming, basis: folderBasisText(c.naming.basis, lang) } } : c;
      return view.mapping?.source === 'proposed'
        ? { ...named, responsibility: lang === 'vi' ? `${c.members.length} tệp trong container` : `${c.members.length} files in this container` }
        : named;
    }),
    container: element(view.container, lang), neighbors: view.neighbors.map(e => element(e, lang)),
    relationships: view.relationships.map(r => {
      if (r.detection !== 'static-import') return relationship(r, lang);
      const n = r.metrics.find(x => x.key === 'filePairs')?.value ?? r.evidenceCount;
      const types = r.type === 'type-import';
      return { ...r, label: n + (lang === 'vi' ? ' cặp tệp' : n === 1 ? ' file pair' : ' file pairs'),
        type: types ? (lang === 'vi' ? 'Chỉ import kiểu' : 'Type-only import') : 'Import',
        detection: lang === 'vi' ? 'Import giữa các tệp trong đồ thị snapshot' : 'Imports in the snapshot graph' };
    }),
    limitations: view.limitations.map(l => limitationText(l, lang)),
    provenance: { ...view.provenance, notes: view.provenance.notes.map(n => say(PHRASES, n, lang) ?? n) },
  };
}

const EVIDENCE: [RegExp, { en: string; vi: string }][] = [
  [/^Static analysis \(Java or Kotlin source text\): client call compared with the routes servers declare/, { en: 'Static analysis (Java or Kotlin source text): client call compared with the routes servers declare', vi: 'Phân tích tĩnh (mã nguồn Java hoặc Kotlin): lời gọi client được so với các route mà server khai báo' }],
  [/^A gateway route forwards requests to this server$/, { en: 'A gateway route forwards requests to this server', vi: 'Một route của gateway chuyển request tới server này' }],
  [/^Static analysis \(TypeScript compiler API\): client call matched to a declared server route/, { en: 'Static analysis (TypeScript compiler API): client call matched to a declared server route', vi: 'Phân tích tĩnh (TypeScript compiler API): lời gọi client được khớp với route server khai báo' }],
  [/^Static analysis \(TypeScript compiler API\): client call compared with the routes servers declare/, { en: 'Static analysis (TypeScript compiler API): client call compared with the routes servers declare', vi: 'Phân tích tĩnh (TypeScript compiler API): lời gọi client được so với các route mà server khai báo' }],
];

/** Evidence in the reader's language: the fixed part of its detection is translated, rule names are kept. */
export function localizeEvidence(items: RelationshipEvidence[], lang: Lang): RelationshipEvidence[] {
  if (lang === 'en') return items;
  return items.map(item => {
    let e = item;
    if (e.detection.startsWith('Static import between member files')) return { ...e, detection: 'Import tĩnh giữa hai tệp thành viên. Phân tích mã nguồn chưa xác nhận lời gọi lúc chạy.' };
    if (e.detection.startsWith('Type-only import between member files')) return { ...e, source: { ...e.source, note: 'chỉ import kiểu' }, detection: 'Import kiểu giữa hai tệp thành viên, được loại bỏ khi biên dịch.' };
    if (e.source.note?.startsWith('via ')) e = { ...e, source: { ...e.source, note: `qua ${e.source.note.slice(4)}` } };
    if (e.source.note === 'shared code') e = { ...e, source: { ...e.source, note: 'mã dùng chung' } };
    if (e.detection.startsWith('Imports the shared module that uses it')) return { ...e, detection: 'Import module dùng chung có sử dụng nó (chỉ lần theo các tên được import)' };
    for (const [re, words] of EVIDENCE) if (re.test(e.detection)) return { ...e, detection: e.detection.replace(re, words[lang]).replace('(rule:', '(luật:').replace('; a static route registered later is shadowed', '; một route tĩnh khai báo sau bị che khuất') };
    const imports = /^Imports (.+)$/.exec(e.detection);
    if (imports) return { ...e, detection: `Import ${imports[1]}` };
    const creates = /^Creates or calls a (.+) client$/.exec(e.detection);
    if (creates) return { ...e, detection: `Khởi tạo hoặc gọi client ${creates[1]}` };
    const url = /^URL of (.+) written in code$/.exec(e.detection);
    if (url) return { ...e, detection: `Địa chỉ ${url[1]} viết trong mã` };
    return e;
  });
}
