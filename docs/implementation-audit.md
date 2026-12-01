# Audit hiện trạng và theo dõi T1–T13 (Trường)

| | |
|---|---|
| Ngày | 2026-11-16 |
| Nguồn | `SEP490_FA26SE279_Tasks_Truong.pdf` (danh sách việc lập 12/11/2026); repo tại `Develop` `718415e` |
| BM04 | Đã đối chiếu với `SEP490_FA26SE279_R2_Commitment.pdf` (BM04 Review 2) ngày 2026-11-16: Report 5 §7 |
| Tài liệu không có | SRS, SDD, BM03 (BR, MSG, UC chi tiết). Chỗ dựa vào chúng ghi rõ là **diễn giải** |
| Cập nhật 2026-11-27 | Bảng §1 và §2 mô tả repo **lúc bắt đầu audit** (16/11). Trạng thái hiện tại ghi ở các dòng "Hiện tại" và mục 7 |

## 1. Kiến trúc hiện có

| Phần | Hiện trạng |
|---|---|
| Frontend | React 19 + Vite 8 + TypeScript, Ant Design 6, Tailwind 4, react-router-dom 7. `FE/src/pages` (theo vai trò), `FE/src/features` (gọi API + logic thuần, có test), `FE/src/auth/permissions.ts` (route theo vai trò), `navigation.ts` (sidebar) |
| Backend | Express 4 + TypeScript (tsx), Clean Architecture: `domain/` (thuần, có test) → `application/use-cases` → `infrastructure/` (Mongo, git, LLM) → `presentation/` (routes + Swagger, controllers, middleware). Wiring ở `src/container.ts`, `src/app.ts` |
| Database | MongoDB qua Mongoose. Snapshot (đồ thị file mỗi commit), Evidence, Workspace (sơ đồ, rule, ADR), Conformance (finding, check), Organization… |
| Xác thực, phân quyền | JWT (access + refresh, `tokenVersion`), `authorize(role)` cho admin, `ProjectAccessPolicy` (metadata / read / write / admin / owner) cho mọi route project; System Administrator chỉ thấy metadata của project tổ chức |
| Mining | `MiningService`: scan / mine theo batch, mốc release; `DependencyExtractor` (AST, chỉ `import`); hook `onHistoryChanged` → conformance check + e-mail (D6) |
| So sánh, evidence (F-04) | `CompareSnapshotsUseCase` (diff file và cạnh), `GetEvidencesUseCase`, `bridge.ts` (chiếu thay đổi lên component, INFERENCE), component matching; FE `Compare.tsx`, `Evidence.tsx` |
| Conformance (D5, Đức) | `conformance.ts` (thuần) + `CheckConformanceUseCase`; kiểu finding chung `IConformanceFinding` (`forbidden-dependency`, `missing-required-dependency`, `undeclared-dependency`), khoá `(project, snapshot, key)` |
| Quy ước commit | Lúc audit: chỉ có `COMMIT_CONVENTION` (mô tả cho agent, `domain/agent/context.ts`), chưa có kiểm tra. **Hiện tại:** đã có kiểm tra (T5, `commitConvention.ts`, finding `convention`) |
| Jira, task, sprint (F-13) | Lúc audit (16/11): chưa có gì (không model, API, màn hình). **Hiện tại:** đã có đủ. Có nhập file JSON export, kết nối Jira Cloud qua REST API v3 (lưu site, e-mail, API token mã hoá, JQL) và nút đồng bộ. Tất cả dùng chung parser và quy tắc nhập. Xem [jira-integration.md](jira-integration.md) |
| Admin tổ chức | Lúc audit: danh sách + chi tiết chỉ metadata (T44), chưa có tạm khoá / mở lại. **Hiện tại:** đã có tạm khoá / mở lại (T7, `organization-suspension.test.mjs`) |
| Đánh giá | `domain/evaluation/{extractor,rq1,rq2,stats}.ts`, `mojo.ts` (MoJoFM, kiểm chứng brute force); scripts `rq1`, `rq1:milestones`, `extractor-eval`. Phiếu extractor cũ (axios / nest) **chưa từng được tạo trong repo** |
| Test | `node:test`; BE 685 test (có test MongoDB thật, CI cấp MongoDB 7 và fail khi có test bị bỏ qua), FE 404 test |
| CI | `.github/workflows/ci.yml`: BE (tsc, test trên MongoDB), FE (test, oxlint, build) ở mỗi push |

## 2. Đối chiếu yêu cầu với hiện trạng (trước đợt này)

| Yêu cầu | Có sẵn | Thiếu | Một phần |
|---|---|---|---|
| F-04 / WF-02 | Compare, evidence, bridge, matching, test đơn vị | Test luồng WF-02 qua HTTP; N-02 chưa đo | Compare tải mọi đồ thị (tìm ra khi đo) |
| F-13 / WF-07 / RF-07 | — | Toàn bộ: parser, model, use case, API, màn hình, liên kết commit | — |
| RF-30 | Mô tả quy ước | Parser, so khớp với thay đổi thật, finding | — |
| RF-14 / UC-25 | Xem metadata | Tạm khoá, mở lại, thực thi khi khoá | — |
| RF-24 | Protocol, MoJoFM, panel nhập tham chiếu | Tham chiếu của 5 repo; công cụ so 2 người viết | — |
| T8 | Công cụ đo, test | Phiếu cho 5 repo của tập kiểm tra; nhãn | — |

## 3. Rủi ro tích hợp

| Rủi ro | Xử lý trong đợt này |
|---|---|
| Đổi `GIT_LOG_FORMAT` (thêm trailers) làm hỏng phân tích log | Trailers đặt trước subject, cùng một dòng; test với `git log` thật |
| Thêm loại finding làm vỡ e-mail, FE, unread count | Thêm `convention` vào enum Mongo, FE, nhãn e-mail; khoá chứa hash commit để quyết định không lan sang commit khác |
| Kiểm lại toàn bộ snapshot sau khi đổi `CONFORMANCE_VERSION` | Có chủ đích, một lần (Report 5 K4) |
| Policy đọc thêm tổ chức ở mỗi request project tổ chức | Một `findById` theo `_id`; store cũ không có hàm này thì coi như không khoá |
| Nhánh song song cùng sửa `container.ts`, `app.ts` | Đã merge thử cả 5 nhánh trên nhánh tạm: không xung đột, 753 / 414 test pass |

## 4. Bảng theo dõi T1–T13

| Task | Status | Existing implementation | Missing work | Verification |
|---|---|---|---|---|
| T1 Tham chiếu 5 repo (bản 1) | IN_PROGRESS | Protocol, MoJoFM | Reference B (thành viên nhóm) cho react-router và docusaurus; nhóm chấp nhận người viết A là AI | Reference A (AI, ghi rõ) cho react-router (13 component, 208/542 file) và docusaurus (15 component, 671/813); `reference-check` báo không có tiền tố hỏng. (Đã có A cho cả 5 repo, xem T6) |
| T2 JiraExportParser | DONE (chờ review) | — | Câu chữ MSG22 theo SRS | 13 test viết trước code; thông báo nêu dòng của task hỏng (DS-07b); CI xanh trên Develop |
| T3 Chuẩn bị review | IN_PROGRESS (quá hạn 14/11) | — | MoJoFM giữa 2 người viết (chờ Reference B); ý kiến thầy | [review-preparation.md](review-preparation.md); `npm run jira-preview` với file mẫu |
| T4 Task, sprint, liên kết commit | DONE (chờ review) | — | UAT U-T7 | WF07-01…10, WF07-E2E, SM-09/SM-10, tác động kiến trúc của task (DS-07a); UAT U-T1…U-T6 pass |
| T5 Quy ước commit | DONE (chờ review) | Kiểu finding D5 | Đức xác nhận kiểu finding và chính sách e-mail; UAT U-V2 | `commit-convention` (10), conformance (+3), N-07; UAT U-V1 pass |
| T6 Hoàn tất 5 tham chiếu | IN_PROGRESS | — | Reference B cho cả 5 repo; MoJoFM; thống nhất; giao Công trước C11 | Reference A (AI) cho **5/5 repo**: actual 19 component (1789/1953), react-admin 16 (994/1391), outline 16 (2035/2056, gán từng file); [architecture-reference-evaluation.md](architecture-reference-evaluation.md) |
| T7 Màn hình tổ chức cho admin | DONE (chờ review) | Xem metadata (T44) | — | S13, S14, `organization-suspension`, chặn chuyển workspace vào tổ chức bị khoá, thông báo cho thành viên; UAT U-O1…U-O3 pass |
| T8 Độ chính xác extractor | IN_PROGRESS | Công cụ, test | Nhãn của 2 người; quyết định về file test `*-test.ts` | 5 phiếu seed 2026, tái lập đã kiểm; [extractor-evaluation-report.md](extractor-evaluation-report.md) |
| T9 Gán nhãn tập kiểm tra | BLOCKED | Công cụ RQ1-B | Chờ C11 (Công), C11 chờ T6 | [test-set-annotation-report.md](test-set-annotation-report.md) (quy trình) |
| T10 Test WF-02, WF-07 | DONE (chờ review) | — | — | Đúng cơ cấu BM04: WF-02 8 test, WF-07 10 test, **18 / 18 trong CI** (BM04 yêu cầu ≥ 9); N-02 p95 ≤ 89,1 ms; CI xanh |
| T11 Thesis: chương đánh giá | IN_PROGRESS | — | Số liệu RQ1 / EX (chờ nhãn); Công ghép | [thesis-evaluation-content.md](thesis-evaluation-content.md) |
| T12 Report 5 | IN_PROGRESS | report5-test-plan.md (T07) | Bảng kết quả cho cả 101 test của nhóm cần phần của các thành viên khác | [report-5-test-plan-and-results.md](report-5-test-plan-and-results.md) §7 đối chiếu BM04 cho 18 test của Trường; UAT §5 |
| T13 Kiểm tra cuối | BLOCKED | — | Quyền staging; PR / CI | [final-verification-report.md](final-verification-report.md) (phần cục bộ) |

"DONE (chờ review / CI)": đã code, có test, test pass cục bộ, tài liệu đã cập nhật. Theo quy ước nhóm, việc chỉ xong khi đã merge qua PR có review và CI xanh: **chưa đạt**, vì các nhánh chưa được push.

## 5. Nhánh và thứ tự PR đề xuất

| Thứ tự | Nhánh | Nền | Task |
|---|---|---|---|
| 1 | `Feature/TaskTracking-DeveloperAnalyst` | `Develop` | T2, T4 |
| 2 | `Feature/OrganizationSuspension-SystemAdministrator` | `Develop` (độc lập) | T7 |
| 3 | `Feature/CommitConvention-DeveloperAnalyst` | nhánh 1 | T5 |
| 4 | `Feature/WorkflowTests-DeveloperAnalyst` | nhánh 3 | T10 (và sửa Compare cho N-02) |
| 5 | `docs/evaluation-truong` | nhánh 4 | T1, T3, T6, T8, T9, T11, T12, T13 (tài liệu và công cụ đánh giá) |

Nhánh 3–5 xếp chồng: mở PR theo thứ tự, PR sau chỉ còn diff riêng của nó khi PR trước đã merge.

**Cập nhật 2026-11-27:** cả 5 nhánh trên đã được push và merge vào `Develop`. CI của `Develop` tại `875cb09` (25/11/2026) thành công. Câu "các nhánh chưa được push" ở cuối mục 4 không còn đúng. Trạng thái review của từng PR: **cần nhóm xác nhận**.

## 6. Diễn giải đã chọn (cần đối chiếu SRS / BM04)

| Chỗ | Diễn giải | Vì sao |
|---|---|---|
| Định dạng Jira | JSON của Jira issue search (`{ issues: [{ key, fields }] }`, có thể kèm `names`), hoặc mảng issue | Là định dạng JSON Jira xuất ra; story points / sprint là custom field nên tìm theo tên qua `names`, nếu không thì theo id mặc định của Jira Cloud / Server |
| MSG22 | "task N in the file has no key … Nothing was imported", trả `fields.messageId = "MSG22"` | Câu chữ thật của MSG22 nằm trong SRS |
| Trường tuỳ chọn | Thiếu status / assignee / points / sprint → `null` (sprint null = backlog); **sai kiểu** thì từ chối cả file | Không bỏ qua dữ liệu sai một cách lặng lẽ |
| Export rỗng | Từ chối | Nếu chấp nhận, mọi task sẽ bị đánh dấu removed |
| Task có nhiều sprint | Sprint đang active, nếu không thì sprint cuối trong danh sách | Jira giữ sprint cũ của task bị chuyển sprint |
| Tiến độ sprint | Done / tổng, **không tính task removed**; sprint rỗng là `n/a`, không phải 0 % | 0 % sẽ ngụ ý còn việc |
| Quy ước commit | Scope bắt buộc; `Task:` bắt buộc khi commit đổi phụ thuộc giữa component; merge / revert của git được miễn; mọi finding là `warning` | Theo đúng chữ `type(scope): summary` và "kèm Task:, Arch-Change: khi đổi kiến trúc" |
| Tạm khoá tổ chức | Đóng mọi workspace của tổ chức với mọi người (kể cả owner), owner không sửa được tổ chức, token agent bị chặn; không xoá dữ liệu; cần lý do | UC-25 không có trong repo |
| SM-09, SM-10 | **Đã đối chiếu BM04 §6.7:** SM-09 là máy trạng thái của Task (4 chuyển trạng thái), SM-10 của Sprint (2). Cách gán theo luồng ở bản trước là sai và đã bỏ | Report 5 §7.2 |

## 7. Thay đổi sau audit (cập nhật 2026-11-27)

| Phần | Trạng thái | Code | Tài liệu |
|---|---|---|---|
| F-13: kết nối Jira Cloud qua API, đồng bộ theo JQL | Đã code, có test (`jira-connection.test.mjs` 10, `FE/tests/jira.test.mjs` 4), đã ở `Develop` (`ddf3bd8`) | `infrastructure/jira/JiraCloudClient.ts`, `domain/tasks/jiraConnection.ts`, `application/use-cases/tasks/JiraUseCases.ts`, `FE/.../JiraSync.tsx` | [jira-integration.md](jira-integration.md) |
| F-13: parser đọc thêm export của board (`rawFields`) | Đã code, có test (`jira-export-parser.test.mjs` nay có 14 test) | `domain/tasks/jiraExport.ts` | [jira-integration.md](jira-integration.md) §3.1 |
| FE-17: gói (Free / Pro / Team), AI credit, thanh toán MoMo / VNPay | Đã code (`4340900`, `0541f18`), merge vào `Develop` qua PR #86 ngày 27/11/2026 (Iteration 2 kết thúc 22/11 theo R2, tức trễ 5 ngày). CI của `Develop` tại `9cee2f0` xanh | `domain/billing/`, `application/use-cases/billing/`, `infrastructure/billing/`, `infrastructure/services/AiCreditService.ts`, `presentation/routes/billing.routes.ts`, test `billing-plans-payments.test.mjs` (22 test) | [billing/pricing-policy.md](billing/pricing-policy.md), [billing/payment-setup.md](billing/payment-setup.md). Còn 2 quyết định của PO (pricing-policy §4, §5) |
| UC-34: tab tiến độ onboarding của tổ chức (cho owner) | Đã code cùng `4340900`, đã ở `Develop` (PR #86) | `OnboardingPathUseCases.ts`, `OrganizationController.ts`, `FE/src/features/billing-api.ts` | Route đã ghi vào [onboarding-paths-design.md](onboarding-paths-design.md) §4. Có 1 test use case (`billing-plans-payments.test.mjs`, "UC-34: …"); chưa có test qua HTTP cho quyền chỉ-owner |

## 8. Kiểm tra Iteration 2 (2026-11-28, `Develop` `9cee2f0`)

CI của `Develop` tại `9cee2f0` (run `46020831397`, 27/11/2026) xanh: BE 945 / 945, FE 477 / 477, không test nào bị bỏ qua.

| Feature (Iteration 2) | Use case (Report 3) | Trạng thái |
|---|---|---|
| FE-11 Organizations | UC-28 – UC-31; admin tạm khoá / mở lại tổ chức | Xong: `organizations`, `project-transfer`, `organization-ai-cost`, `organization-suspension`, `admin-organizations` |
| FE-12 Onboarding Paths | UC-32 – UC-34 | Xong; UC-34 (tiến độ toàn tổ chức) vào cùng PR #86 |
| FE-13 User Profile | UC-35 | Xong, kể cả liên kết GitHub (`github-link`, `profile-and-sessions`) |
| FE-14 Project Tasks & Progress | UC-36 – UC-39 | Xong, kể cả kết nối Jira Cloud ([jira-integration.md](jira-integration.md)) |
| FE-15 Conformance Check | UC-40, UC-41 | Xong (`conformance-*`, `nfr-n07-n08`) |
| FE-16 Architecture Context for AI Coding Agents | UC-42, UC-44 | Xong (`agent-context`, `nfr-n07-n08`) |
| FE-16 | **UC-43 Generate Task Context Pack** | **Chưa có code**: agent API chỉ có `/api/agent/context?file=…` và `/agents-md`. **Cần nhóm quyết định**: làm, hoặc ghi là ngoài phạm vi |
| FE-17 Plans, AI Credit & Payments | — | Xong; merge 27/11 (PR #86) |
| Viewer access (UC-16, phần Iteration 2) | UC-16 | Xong, có giới hạn câu hỏi mỗi ngày (`viewer-access`) |

Ghi chú:
- Code đánh số UC agent khác Report 3. Trong code: UC-42 tạo token, UC-43 thu hồi, UC-44 đọc ngữ cảnh. Trong Report 3: UC-42 Get Architecture Context, UC-43 Generate Task Context Pack, UC-44 Manage Agent Access Tokens. **Cần thống nhất** một cách đánh số.
- Test cam kết: `node scripts/committed-tests.mjs` tìm được **51** test mang mã BM04 (BM04 cần ít nhất 52 trong CI). Iteration 2 còn thiếu tên mã cho WF-03 (FE-11-TC, DS-03a/b, E2E), WF-05 (toàn bộ), WF-08 (FE-15-TC, SM-11, DS-08a/b), WF-09 (FE-16-TC, SM-12, DS-09a/b). Phần lớn test đã có, chỉ cần đặt tên theo mã ([ci-test-tracking.md](ci-test-tracking.md)).

