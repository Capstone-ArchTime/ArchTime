# Đánh giá kiến trúc tham chiếu (T6)

| | |
|---|---|
| Ngày | 2026-11-16 |
| Nguồn | BM04 RF-24; [rq1-protocol.md](rq1-protocol.md) §2.3; danh sách việc T1, T6 |
| Hướng dẫn cho người viết | [architecture-references/README.md](architecture-references/README.md) |
| Trạng thái | **IN_PROGRESS (cập nhật 30/11/2026): Reference B 5/5 đã viết (hai người, Bảo và Đức, mỗi người cả 5 repo), đã đo đồng thuận (§2), đang thống nhất (§3).** Cập nhật 24/11/2026: Reference A của cả 5 repo do **Nguyễn Duy Công** viết ngày 18/11/2026 (`<repo>.cong.json`: react-router 6, docusaurus 8, react-admin 10, actual 8, outline 15 component; mọi component có `responsibility` và `evidence`). Các bản do AI viết (`*.claude.json`, bảng §2 bên dưới) **không dùng** (quyết định 18/11/2026, ROLLOUT.md). **Reference B: 0/5.** C11 (21/11/2026) đã chấm bằng Reference A. |
| Phụ thuộc | T6 phải xong trước khi Công chạy C11 (tập kiểm tra). Hạn trong danh sách việc: 18/11/2026 |

> Mọi số MoJoFM trong tài liệu này lấy từ đầu ra của `npm run reference-agreement` (§2, ngày 29/11/2026). Không điền
> bằng ước lượng.

### Bổ sung 24/11/2026 (audit)

- **Kiểm tra độ đầy đủ trước khi so sánh:** `reference-check` nay báo thêm (lỗi → exit 1): còn chữ mẫu `<...>`, component
  thiếu `responsibility` hoặc `evidence`, một tiền tố thuộc hai component; (cảnh báo): số component ngoài 5–15, tiền tố
  không khớp file nào, component không nhận file nào (bị tiền tố cụ thể hơn che), tiền tố thư mục thiếu `/` ở cuối mà khớp
  cả thư mục anh em (`referenceProblems`, `BE/src/domain/evaluation/referenceAgreement.ts`).
- **Danh sách file lệch để thống nhất:** `reference-agreement ... --csv <file.csv>` ghi mọi file chỉ một bản phủ
  (`only-in-A`, `only-in-B`) và mọi file nằm ở hai component không phải cặp khớp nhất của nhau (`different-component`);
  đổi tên component mà giữ nguyên file thì không sinh dòng nào (`fileDisagreements`).
- **Độc lập của người viết B:** thư mục `docs/architecture-references/` chứa cả bản A (`*.cong.json`) lẫn bản AI. Người viết B
  nên làm trên một bản checkout riêng chỉ từ `b-templates/<repo>.B.json`, không mở thư mục này, và ghi lại điều đó.
- **Paper §4.3** viết hai bản được viết "before the repository is mined". Bằng chứng sớm nhất trong git của bản A là commit
  `0c5e1f8` (19/11/2026), còn ghi chép mine C11 đề ngày 18/11/2026. Cần nêu đúng điều có bằng chứng (viết trước khi xem bất
  kỳ đầu ra nào của ArchTime) hoặc bổ sung bằng chứng thời điểm.

## 1. Phương pháp so sánh

1. Hai người viết độc lập (luật ở hướng dẫn §1), mỗi người một file `<repo>.<tên>.json` trên **cùng commit**.
2. Mọi file nguồn mà ArchTime phân tích ở commit đó (git ls-files, JS/TS, bỏ test, build, `.d.ts`) được gán vào component theo **tiền tố cụ thể nhất**, đúng như ArchTime gán khi chấm điểm với tham chiếu (`quality.ts referenceGrouping`).
3. MoJoFM tính trên các file **cả hai** cùng gán, bằng `mojoFM` của `BE/src/domain/architecture/mojo.ts` (cùng hàm của báo cáo RQ1; đã kiểm chứng với brute force trong `BE/tests/mojo.test.mjs`). Hai chiều: A → B (B là chuẩn) và B → A. **Số báo cáo là chiều thấp hơn.**
4. Lệnh (trong `BE`): `npx tsx scripts/reference-agreement.ts --checkout <repo> --a <A>.json --b <B>.json --out ../docs/architecture-references/<repo>.agreement.md`. Script từ chối hai file cùng tác giả, khác commit, khác repo, hoặc checkout sai commit; liệt kê tiền tố không khớp file nào và các component bị bản kia tách ra.
5. Kiểm thử của công cụ: `BE/tests/reference-agreement.test.mjs` (6 test, có một ví dụ tính tay: lệch một file trên 4 file → MoJoFM 50 cả hai chiều).

### Đọc con số

- MoJoFM 100: hai người chia giống hệt (trên file chung). MoJoFM đo số thao tác *move/join* tối thiểu để biến cách chia này thành cách kia, chuẩn hoá theo số thao tác tối đa.
- Đồng thuận thấp là **thông tin**, không phải lỗi: nó cho biết kiến trúc của repo mơ hồ tới đâu, và là trần hợp lý cho MoJoFM của ArchTime so với tham chiếu. Báo cáo RQ1 nên đặt MoJoFM của các method cạnh con số này.
- Ghi kèm độ phủ (số file mỗi bản gán / tổng): MoJoFM trên 20 % file nói ít hơn trên 80 %.

## 2. Kết quả theo repo

### 2.1 Reference A (Công) và Reference B (30/11/2026, số trước khi thống nhất)

Reference B do **Nguyễn Phạm Thiên Bảo** và **Nguyễn Đàm Chấn Đức** viết độc lập, ngày 28–29/11/2026. Mỗi người viết cả 5 repo, theo `HUONG-DAN-REFERENCE-B.md` (cùng quy tắc với README §1: không mở bản A, bản AI hay kết quả ArchTime). Nhóm đã xác nhận hai người làm độc lập (30/11/2026).

- **Kiểm tra định dạng:** cả 10 file đạt `reference-check`.
  - Hai file của Bảo ban đầu bị báo lỗi nhầm: công cụ coi tên React trong ngoặc nhọn như `<Routes>` là chữ mẫu.
  - Nhóm đã bỏ dấu ngoặc nhọn trong câu chữ. Tên component và tiền tố không đổi.
- **Bản B chính thức của mỗi repo:** protocol cần một bản B mỗi repo, nên bản chính thức được **chọn ngẫu nhiên**.
  - Cách chọn: `random.Random(int(sha256("archtime-reference-b-2026-11-30"), 16))`, `choice(["bao", "duc"])` lần lượt theo thứ tự outline, docusaurus, actual, react-admin, react-router.
  - Bản còn lại được giữ làm phân tích độ nhạy.

| Repo | Commit | Reference A (Công): component, phủ | Reference B chính thức | Component, phủ | File chung | MoJoFM A→B | MoJoFM B→A | **Đồng thuận** | Bản B còn lại: đồng thuận với A |
|---|---|---|---|---|---:|---:|---:|---:|---|
| outline | `c0288df` | 15, 2035 / 2056 | Đức | 14, 2035 / 2056 | 2035 | 85.06 | 75.50 | **75.50** | Bảo 71.05 |
| docusaurus | `4c4ec4a` | 8, 679 / 813 | Đức | 12, 671 / 813 | 671 | 76.63 | 91.55 | **76.63** | Bảo 72.95 |
| actual | `33912a0` | 8, 1896 / 1953 | Đức | 13, 1893 / 1953 | 1893 | 83.09 | 98.30 | **83.09** | Bảo 77.60 |
| react-admin | `f466cf7` | 10, 1033 / 1391 | Bảo | 12, 964 / 1391 | 964 | 70.17 | 93.61 | **70.17** | Đức 68.20 |
| react-router | `5d7962e` | 6, 219 / 542 | Đức | 10, 219 / 542 | 219 | 61.24 | 87.79 | **61.24** | Bảo 66.34 |

Đọc kết quả:
- Đồng thuận giữa A và B là 61–83. Chiều B→A cao hơn nhiều, vì B chia mịn hơn A: phần lớn chỗ lệch là một component của A tương ứng với nhiều component của B.
- Hai bản B đồng thuận với nhau rất cao (MoJoFM 86–96).

Báo cáo đầy đủ và file CSV các file lệch: `research-backups/phieu-gui-thanh-vien/reference-b/kiem-tra-2026-11-29/` (ngoài repo).

**RQ1-A tính lại theo từng bộ Reference B (phân tích độ nhạy, 30/11/2026).**
- Cách chạy: cùng lệnh của tập kiểm tra và cùng 59 mốc của C11. Lần chạy đối chứng với Reference A trùng `recovery.csv` của C11 tới từng ô.
- Kết quả: ArchTime (anchored) trung bình **72.33** (B Bảo) và **70.91** (B Đức), so với 84.46 khi dùng Reference A; baseline theo thư mục là 51.94 và 49.90 (56.19 khi dùng Reference A).
- ArchTime cao hơn baseline theo thư mục, có ý nghĩa (Wilcoxon, Holm), ở **4/5 repo** với cả hai bộ B, như với Reference A.
- actual: với Reference B không còn khác biệt có ý nghĩa giữa ArchTime và baseline (p Holm .11 và .52). Với Reference A, baseline thắng ở repo này.
- Chi tiết: `research-backups/phieu-gui-thanh-vien/reference-b/rq1a-theo-reference-b-2026-11-30/TOM-TAT.md`.
- **Kết quả chính thức theo bản thống nhất A + B (01/12/2026, §3):**
  - Trung bình trên 59 mốc: ArchTime 74.28; w/o anchoring 69.71; clustering 69.52; directory 51.75.
  - ArchTime cao hơn directory có ý nghĩa ở 4/5 repo: outline, docusaurus, react-admin, react-router (p Holm ≤ .008, r = +1.00).
  - actual không khác biệt có ý nghĩa (directory 91.42, ArchTime 89.42, p Holm .47).
  - Anchoring ở react-router: 53.83 so với 30.09 (p Holm .015).
  - Kết quả lưu tại `research-backups/.../reference-b/thong-nhat-2026-11-30/rq1a-ban-thong-nhat-2026-12-01/`.

### 2.2 Bản do trợ lý AI viết (không dùng, giữ để tham khảo)

Reference A của hai repo đầu do trợ lý AI viết từ ADR / trang kiến trúc và mã nguồn, **không** dùng đầu ra ArchTime (hai repo này chưa được mine). Người viết thứ hai phải là thành viên nhóm, không mở file của AI trước khi nộp bản của mình. Phủ ít ở react-router (38 %) và react-admin (71 %) là có chủ đích: `integration/`, `playground/`, `examples/`, `cypress/` không thuộc kiến trúc theo tài liệu. Với actual và outline, component là **chức năng cắt ngang các tầng**: một chức năng gồm giao diện, xử lý ở background server / API và (nếu có) route của sync-server. outline gán **từng file** bằng quy tắc theo từ trong tên file (ghi trong trường `note` và tái lập bằng `outline.claude.rules.cjs`); đã soát tay các trường hợp khớp nhầm (ví dụ `Spinner`, `startup`, `shared/constants.ts`) và một mẫu ngẫu nhiên 25 file.

| Repo | Commit | Reference A (tác giả, số component, phủ) | Reference B (tác giả, số component, phủ) | File chung | MoJoFM A→B | MoJoFM B→A | Đồng thuận | Trạng thái |
|---|---|---|---|---:|---|---|---|---|
| react-router | `5d7962e` | Claude (AI), 13 component, 208 / 542 | — | — | — | — | — | Chờ Reference B |
| docusaurus | `4c4ec4a` | Claude (AI), 15 component, 671 / 813 | — | — | — | — | — | Chờ Reference B |
| react-admin | `f466cf7` | Claude (AI), 16 component, 994 / 1391 | — | — | — | — | — | Chờ Reference B |
| actual | `33912a0` | Claude (AI), 19 component, 1789 / 1953 | — | — | — | — | — | Chờ Reference B |
| outline | `c0288df` | Claude (AI), 16 component, 2035 / 2056, gán từng file theo quy tắc ghi trong `outline.claude.rules.cjs` | — | — | — | — | — | Chờ Reference B |

## 3. Thống nhất và bản cuối

Với mỗi repo, sau khi đã ghi số ở mục 2 (số **trước** khi thống nhất):

1. Đi qua danh sách "Components split by the other reference" trong báo cáo của script, bắt đầu từ component bị tách nhiều file nhất.
2. Quyết định theo **tài liệu kiến trúc của repo** (trường `evidence`), không theo người nào. Ghi mỗi quyết định vào bảng dưới.
3. Ghi bản cuối `<repo>.final.json` (`author` = "A + B, reconciled"). Chạy lại script giữa bản cuối và từng bản gốc để ghi lại mức thay đổi (không bắt buộc).
4. Chạy `npx tsx scripts/reference-export.ts --checkout <repo> --ref <repo>.final.json`; giao Công file `.final.import.json.txt` (dán vào *Quality → Reference architecture*) hoặc `.final.import.json` (body của API), **trước** C11.

Thống nhất ngày 01/12/2026 bằng hai phiếu Excel (`research-backups/phieu-gui-thanh-vien/reference-b/thong-nhat-2026-11-30/`, kèm script dựng bản cuối `dung_final.py`):
- Trường + Đức quyết định outline, docusaurus, actual, react-router; Trường + Bảo quyết định react-admin.
- Cột "Đề xuất" của phiếu do trợ lý AI tạo theo một quy tắc cố định, chỉ để tham khảo. Mọi quyết định do người chọn, có căn cứ trong tài liệu của repo. Ở react-admin #6 và docusaurus #1, người quyết định chọn khác đề xuất.

| Repo | Chỗ lệch | Quyết định | Căn cứ |
|---|---|---|---|
| outline | A: API, nghiệp vụ và dữ liệu máy chủ | Theo B (tách) | docs/ARCHITECTURE.md §Backend: cây server/ liệt kê riêng routes ("All API routes"), commands ("Complex commands that perform actions across multiple models"), models ("Sequelize… |
| outline | A: Hạ tầng dùng chung client-server | Theo B (tách) | docs/ARCHITECTURE.md §Shared (shared/ = "generally small utilities" dùng chung client-server); server/services/index.ts: collaboration là service chạy riêng. |
| outline | A: Hạ tầng và dịch vụ backend | Theo B (tách) | docs/ARCHITECTURE.md §Backend: emails ("Transactional email templates"), middlewares ("Shared Koa middlewares"), config ("Database configuration"), services ("Services start dis… |
| outline | B: Background jobs | Theo B (tách) | docs/ARCHITECTURE.md §Backend: queues ("Async queue definitions", processors, tasks) và services ("Services start distinct portions of the application eg api, worker"); server/s… |
| outline | B: Data model & persistence | Theo B (tách) | docs/ARCHITECTURE.md §Backend: models ("Sequelize models"), migrations ("Database migrations"), config ("Database configuration"); đoạn mở đầu §Backend: Sequelize làm ORM, Redis. |
| outline | B: Domain commands | Theo B (tách) | docs/ARCHITECTURE.md §Backend: commands ("Complex commands that perform actions across multiple models"); server/converters/ được gọi từ server/commands/documentImporter.ts và c… |
| outline | B: HTTP API | Theo B (tách) | docs/ARCHITECTURE.md §Backend: routes ("All API routes", api + auth), middlewares ("Shared Koa middlewares"), presenters ("JSON presenters for database models, the interface bet… |
| outline | B: Real-time collaboration | Theo B (tách) | server/services/index.ts: collaboration và websockets là service chạy riêng; docs/ARCHITECTURE.md §Backend: services ("Services start distinct portions of the application"). |
| outline | B: Rich-text editor | Theo A (gộp) | docs/ARCHITECTURE.md §Shared: "editor - The text editor, based on Prosemirror" (shared/editor); §Frontend: "editor - React components specific to the editor" (app/editor). Tài l… |
| outline | B: Web UI | Theo B (tách) | docs/ARCHITECTURE.md §Frontend: "Outline's frontend is a React application"; "state logic and styles are always co-located with React components". Cây app/ (actions, components,… |
| docusaurus | A: Compiler, bundler và tiện ích nền | Khác: Tách "Bundling & SSG" thành component riêng: packages/docusaurus-bundler/, packages/docusaurus-babel/ (cùng packages/docusaurus/src/webpack/, src/ssg/ theo mục #5). Phần còn lại GỘP thành một… | website/docs/advanced/architecture.mdx: sơ đồ và đoạn đầu chỉ nêu ba khối plugins / themes / bundler ("The bundler bundles all the components and emits a server bundle and a cli… |
| docusaurus | A: Framework lõi Docusaurus | Theo B (tách) | website/docs/advanced/architecture.mdx: "JS is actually run in different environments"; "All plugin lifecycle methods are run in Node", plugin và theme "only communicate through… |
| docusaurus | A: Hệ sinh thái plugin nội dung và tích hợp | Theo B (tách) | website/docs/advanced/architecture.mdx: "Plugins each collect their content and emit JSON data; themes provide layout components which receive the JSON data as route modules" → … |
| docusaurus | A: Theme mở rộng và preset giao diện | Theo B (tách) | packages/docusaurus-preset-classic/package.json: "Classic preset for Docusaurus" (gói sẵn theme classic); packages/docusaurus-theme-translations/package.json: "Docusaurus theme … |
| docusaurus | B: Bundling & SSG | Theo B (tách) | website/docs/advanced/architecture.mdx: "The bundler bundles all the components and emits a server bundle and a client bundle"; packages/docusaurus-bundler/package.json: "util p… |
| docusaurus | B: Classic theme | Theo B (tách) | packages/docusaurus-preset-classic/package.json: "Classic preset for Docusaurus"; architecture.mdx: "themes provide layout components which receive the JSON data as route modules". |
| docusaurus | B: Content plugins | Theo B (tách) | website/docs/advanced/architecture.mdx: "Plugins each collect their content and emit JSON data". |
| docusaurus | B: Feature plugins | Theo B (tách) | packages/lqip-loader/package.json: "Low Quality Image Placeholders (LQIP) loader for webpack"; chỉ được dùng bởi packages/docusaurus-plugin-ideal-image (package.json, src/index.… |
| docusaurus | B: Theme common | Theo B (tách) | packages/docusaurus-theme-common/package.json: "Common code for Docusaurus themes"; packages/docusaurus-theme-translations/package.json: "Docusaurus theme translations". |
| actual | A: CLI và tiến trình desktop | Theo B (tách) | packages/docs/docs/contributing/project-details/architecture.md §Runtime Architecture › Electron App: "the background server runs as a Node.js child process which communicates w… |
| actual | A: Dịch vụ đồng bộ từ xa | Khác: GỘP "Bank sync providers" vào "Sync server" thành một component = toàn bộ packages/sync-server/ (kể cả src/app-gocardless, app-simplefin, app-pluggyai, app-enablebanking, app-akahu). packages… | architecture.md §Overview: phân biệt backend cục bộ với sync-server; leadership/architecture-decision-records.md §Bank sync: credential storage: "Bank sync credentials are store… |
| actual | A: Lõi nghiệp vụ và cơ sở dữ liệu ngân sách | Khác: Tách loot-core theo B nhưng GỘP "Budget engine" (server/budget/, server/spreadsheet/, server/sheet.ts, server/formulas/) vào "Local backend". Kết quả: Local backend (gồm Budget engine), Local… | architecture.md §Runtime Architecture (background server chạy trong web worker hoặc Node child process), §Core Package Structure (loot-core chứa code của background server và co… |
| actual | A: Ứng dụng ngân sách phía người dùng | Theo A (gộp) | architecture.md §Overview: "it runs the front-end React-based web app, as well as a local in-browser database server" → frontend là một khối; tài liệu không mô tả riêng lớp Redu… |
| actual | B: Native shells | Theo B (tách) | architecture.md §Runtime Architecture › Electron App; packages/mobile-client/capacitor.config.ts (vỏ Capacitor bọc web app). |
| actual | B: Public API & CLI | Theo B (tách) | packages/cli/package.json: dependencies "@actual-app/api": "workspace:*", mô tả "CLI for Actual Budget"; packages/api/package.json: "An API for Actual"; packages/api/README.md. |
| actual | B: Sync & encryption | Theo B (tách) | packages/crdt/README.md: "core CRDT logic that enables Actual's syncing. It is shared between the client and server". |
| react-router | A: Công cụ phát triển Framework | Khác: Giữ "Công cụ phát triển Framework" = packages/react-router-dev/ (Vite plugin, config, build, dev server) GỒM CẢ cli/ và bin.cjs (6 file CLI ở lại đây, theo mục #3). Tách typegen/ (6 file) → "… | README.md §Packages: @react-router/dev = "Development tooling" (một package, chứa cả lệnh react-router dev/build/typegen); decisions/0010-splitting-up-client-and-server-code-in-… |
| react-router | A: Định tuyến lõi và điều phối điều hướng | Khác: Tách 3 khối: (1) "Router core" = lib/router/ + route-pattern.ts (router không phụ thuộc React); (2) "Server runtime" = lib/server-runtime/; (3) "React bindings & rendering" = phần còn lại của… | decisions/0005-remixing-react-router.md §"Move the bulk of logic to a framework-agnostic router" (router lõi không import React); decisions/0007-remix-on-react-router-6-4-0.md (… |
| react-router | B: CLI & scaffolding | Theo A (gộp) | README.md §Packages: create-react-router = "Project creation" (package riêng); @react-router/dev = "Development tooling" (chứa CLI react-router dev/build/typegen). |
| react-router | B: Route configuration | Theo B (tách) | decisions/0011-routes-ts.md: routes.ts là cách cấu hình route chung; "We're providing a separate @react-router/fs-routes package…" và "Remix's routes option has an adapter for e… |
| react-router | B: Route type inference | Theo B (tách) | decisions/0012-type-inference.md (§Route exports API, §Pass path params, loader data, and action data as props, §Typegen, §Watch mode); decisions/0003-infer-types-for-useloaderd… |
| react-admin | A: Giao diện quản trị Material UI | Theo A (gộp) | docs/Architecture.md §Smart Components: thư viện component "built on top of Material UI", và liệt kê "login screens" trong các component của thư viện; §Hooks: mô hình MVC — "The… |
| react-admin | A: Lõi quản trị và điều phối dữ liệu | Khác: Tách packages/ra-core/ theo đúng các component của B (CRUD controllers, Data provider layer, Authentication and authorization, Application state and preferences, Routing, Internationalization… | docs/Architecture.md §Providers: "it defines its own syntax for data fetching, authentication, internationalization, and preferences ... relies on adapters called providers" → 4… |
| react-admin | B: Authentication and authorization | Khác: Giữ "Authentication and authorization" = packages/ra-core/src/auth/ (36 file: hợp đồng authProvider, useAuthProvider, useCanAccess…). 13 file packages/ra-ui-materialui/src/auth/ (màn hình đăn… | docs/Architecture.md §Providers: authentication là một miền provider; §Hooks: MVC (controller = hook, view = component); §Smart Components: "login screens" là component của thư … |
| react-admin | B: Internationalization | Theo B (tách) | docs/Architecture.md §Providers: internationalization là một miền provider; §Context: "the <Admin> component creates an I18NProviderContext ... the useTranslate hook"; package.j… |
| react-admin | B: Routing | Theo B (tách) | docs/Architecture.md §Single-Page Application: "this router is powered by react-router, but you can also use TanStack Router through the routerProvider prop"; packages/ra-router… |
| react-admin | B: Scaffolding and no-code builder | Theo A (gộp) | docs/Architecture.md không nhắc tới hai package này. packages/create-react-admin/README.md: "A CLI to bootstrap a new react-admin application" (không phụ thuộc gói ra-* nào); pa… |

| Repo | Bản cuối | Đã giao Công | Ngày nhập |
|---|---|---|---|
| react-router | `react-router.final.json`: 8 component, 219 / 542; so với A 76.78, so với B 84.69 | Đã nhập vào workspace C11 trên DB cục bộ (thay Reference A; bản sao lưu A: `reference-A-db-backup-2026-11-30.json`) | 01/12/2026 |
| docusaurus | `docusaurus.final.json`: 11 component, 679 / 813; so với A 81.14, so với B 95.75 | Đã nhập vào workspace C11 trên DB cục bộ (thay Reference A; bản sao lưu A: `reference-A-db-backup-2026-11-30.json`) | 01/12/2026 |
| react-admin | `react-admin.final.json`: 13 component, 971 / 1391; so với A 75.99, so với B 94.33 | Đã nhập vào workspace C11 trên DB cục bộ (thay Reference A; bản sao lưu A: `reference-A-db-backup-2026-11-30.json`) | 01/12/2026 |
| actual | `actual.final.json`: 11 component, 1896 / 1953; so với A 88.65, so với B 93.51 | Đã nhập vào workspace C11 trên DB cục bộ (thay Reference A; bản sao lưu A: `reference-A-db-backup-2026-11-30.json`) | 01/12/2026 |
| outline | `outline.final.json`: 15 component, 2035 / 2056; so với A 78.81, so với B 96.68 | Đã nhập vào workspace C11 trên DB cục bộ (thay Reference A; bản sao lưu A: `reference-A-db-backup-2026-11-30.json`) | 01/12/2026 |

## 4. Rủi ro

| Rủi ro | Xử lý |
|---|---|
| Tham chiếu viết theo thư mục có lợi cho baseline thư mục (rq1-protocol §7) | Hướng dẫn yêu cầu viết theo chức năng, gán từng file khi cần, ghi `evidence` |
| `referenceGrouping` so khớp tiền tố theo chuỗi, không theo đoạn đường dẫn (`app/component` khớp `app/components/x`) | Hướng dẫn yêu cầu tiền tố thư mục có `/` ở cuối; script báo tiền tố không khớp file nào. Không sửa hàm của RQ1 vì sẽ đổi điểm của mọi tham chiếu đã nhập |
| Người viết đã xem kết quả ArchTime | Luật §1 của hướng dẫn; nếu vi phạm thì đổi người viết |
| Trễ hạn 18/11 làm C11 trễ | Làm react-router và docusaurus trước (nhỏ nhất); báo nhóm ngay nếu trễ quá 1 ngày (quy ước chung) |
