# Bàn giao phần việc còn lại cho các thành viên (14/12/2026)

Tài liệu dành cho các thành viên nhóm FA26SE279 (SEP490).

Hai mảng **quản lý tổ chức** và **visualize kiến trúc hệ thống** do Product Owner (PO) phụ trách và đã hoàn thiện. Mục 1
tóm tắt các mảng này để mọi người dùng lại cho đúng. Mục 2 liệt kê các việc **giao cho thành viên**.

Người nhận từng việc do PO phân công, nên cột "Người nhận" đang để trống. Mã epic (E2, E3, …) lấy theo
`docs/design-finalization/22-implementation-backlog.md`.

Trạng thái mã nguồn:
- Toàn bộ mã nằm trên nhánh `feat/org-admin-research-freeze`.
- Nhánh **chưa được push** và **chưa merge vào `Develop`**.
- Chờ PO push, rồi tạo nhánh mới từ nhánh này, hoặc từ `Develop` sau khi nhánh đã được merge.
- Trước khi bắt đầu, xem trạng thái mới nhất trong `docs/ai-collaboration/STATUS.md`.

---

## 1. Đã hoàn thiện (PO phụ trách, không cần làm lại)

### 1.1 Quản lý tổ chức

| Chức năng | Quy tắc | Mã chính |
|---|---|---|
| Role Owner / Admin / Member. Quyền theo hành động `org:*`. FE ẩn/hiện nút theo `myActions` do server trả về | BR-ACC-01/02/05/10/11 | `BE/src/application/services/OrganizationAccessPolicy.ts`, `FE/src/features/organizations-api.ts` (`can`) |
| Mời người chưa có tài khoản: tạo tài khoản `invited` và gửi link kích hoạt 7 ngày | CF-05 | `AccountActivationUseCase.ts`, `FE/src/pages/ActivateAccount.tsx` |
| Nhiều tổ chức mời cùng một email cùng lúc: khoá theo email, chỉ tạo một tài khoản | A5 | khoá `invitee` trong `BE/src/container.ts` |
| **Tạm ngưng / kích hoạt lại** thành viên (`suspended`): mất quyền ngay, không giữ seat; kích hoạt lại cần seat trống | BR-ORG-06, BR-ORG-01/03 | `OrganizationUseCases.setMemberSuspended`, `POST …/members/:id/suspend` và `…/reactivate` |
| Tab **Chủ & quản lý**: xem dự án kèm chủ và PM, gán PM, chuyển chủ (chỉ Owner) | BR-ACC-09/10/11 | `FE/src/pages/organizations/ProjectsTab.tsx`, `GET /api/organizations/:orgId/projects` |
| Tạo dự án trong tổ chức: chọn chủ dự án (Owner) và PM | A2 | `FE/src/pages/developer-analyst/Projects.tsx` |
| Tab **Phòng ban & nhóm** (OrgUnit). Chỉ dùng để gom người, **không cấp quyền** (Q-13) | BR-OU-01..05, BR-ORG-07 | `OrgUnitUseCases.ts`, `MongoOrgUnitRepository.ts`, `FE/src/pages/organizations/UnitsTab.tsx`, `/api/organizations/:orgId/units`, `…/unit-memberships` |

Các quy tắc của tab Phòng ban & nhóm:
- Tên đơn vị là duy nhất trong cùng đơn vị cha (không phân biệt hoa thường).
- Team chỉ được đặt trong một phòng ban.
- Giải thể phòng ban: các đơn vị con được chuyển lên một cấp.
- Chuyển nhân viên sang đơn vị khác là một thao tác duy nhất.
- Phòng ban đầu tiên của một người là phòng ban chính.
- Gỡ một người khỏi tổ chức thì họ cũng rời mọi đơn vị.

Test: `BE/tests/e1-org-admin-rbac.test.mjs`, `e1-invited-accounts.test.mjs`, `organizations.test.mjs`, `org-units.test.mjs`;
`FE/tests/organizations-api.test.mjs`, `org-units.test.mjs`.

### 1.2 Visualize kiến trúc

| Chức năng | Góp ý hội đồng | Mã chính |
|---|---|---|
| Khung **"Đây là kiến trúc gì?"**: kiểu kiến trúc, mức độ, bằng chứng, luồng các lớp | CF-02 | `FE/src/components/architecture/ArchitectureSummary.tsx`, `BE/src/domain/architecture/identify.ts` |
| View theo thư mục (FACT), mở trước khi độ phủ thấp | CF-03 | `identify.ts`, `ArchitectureWorkspace.tsx` |
| **Đánh giá repo trước/sau khi mine**: ngôn ngữ, số tệp, monorepo, tag. Repo không phải TS/JS được gắn nhãn "experimental" và mặc định mở view thư mục | CF-04 | `BE/src/domain/mining/suitability.ts`, `SuitabilityBadge.tsx`, mục "ArchTime hiển thị được gì" ở `ProjectDetail.tsx` |
| So sánh theo release. Thứ tự hiển thị: kiến trúc → thành phần → chi tiết tệp | CF-07 | `Compare.tsx`, `compare-revisions.ts` |
| **Architecture Version**: dòng thời gian release/milestone. PM đánh dấu commit làm milestone và xác nhận phiên bản | CF-07 | `ArchitectureReviewService.ts`, `GET/PUT /api/projects/:id/architecture/versions` |
| **Xác nhận / bác bỏ thay đổi** phát hiện được, nhãn **Low evidence** (< 5 tệp), câu ghi chú "khoảng 1/3 thay đổi được xác nhận" | CF-07 | `ComponentMatchPanel.tsx`, `FE/src/features/change-review.ts`, `…/architecture/change-reviews` |
| Component Diagram: **import JSON**, **5 template** (Layered, Clean, Hexagonal, MVC, Modular monolith), **tạo từ thành phần ArchTime tìm thấy**, **kéo thả và lưu vị trí** | CF-10 | `ComponentDiagram.tsx`, `FE/src/features/component-diagram.ts` |
| **Bộ chọn dự án** trên header, kèm nhãn vai trò. Khi đổi dự án thì bỏ query cũ | CF-11 | `ProjectSwitcher.tsx`, `FE/src/features/project-switcher.ts` |
| Tìm theo tên **hoặc đường dẫn**. Gộp theo thư mục khi một thành phần có hơn 300 tệp (nhấp đúp để mở). Link tệp sang GitHub / GitLab / Bitbucket tại đúng commit | design 07 §3 | `FE/src/features/architecture/navigation.ts`, `ArchitectureViewer.tsx`, `Inspector.tsx` |

Test: `BE/tests/architecture-versions.test.mjs`, `repository-suitability.test.mjs`, `workspace-diagram-layout.test.mjs`;
`FE/tests/change-review.test.mjs`, `component-diagram.test.mjs`, `architecture-navigation.test.mjs`, `project-switcher.test.mjs`,
`architecture-overview.test.mjs`, `compare-releases.test.mjs`.

Lưu ý khi dùng lại phần đã có:
- Vị trí node trên Component Diagram (`x`, `y`) chỉ là bố cục. Vị trí **không** thuộc nội dung đã xác nhận, nên kéo node không làm mất trạng thái xác nhận.
- Các ngưỡng 300 node, 5 tệp (Low evidence), 5.000 tệp, TS/JS ≥ 70%, độ phủ 40% / 60% đều là **ASSUMPTION** của sản phẩm, không phải kết quả nghiên cứu.

---

## 2. Việc giao cho thành viên

Thứ tự đề xuất: làm **P0** trước. Mỗi việc ghi mục tiêu, phần cần làm, tiêu chí hoàn thành và tài liệu thiết kế.

### C. Phân quyền và nhiều dự án (E2)

#### C1. `GET /api/me/context` và negative test phân quyền (P0, BE + test)
- **Người nhận:** _
- **Cần làm:**
  - Thêm API trả ngữ cảnh của người dùng: các tổ chức và role của họ, các dự án và quyền trong từng dự án.
  - Viết negative test RB-N01 … RB-N30 dạng bảng (table-driven), gọi qua API.
- **Hoàn thành khi:** mọi case trong bảng pass trên CI, kể cả case người bị tạm ngưng (`suspended`) và người đã bị gỡ khỏi tổ chức.
- **Thiết kế:** `04-rbac-and-access-control.md`, `07-architecture-visualization-design.md` §5.

#### C2. Route đầy đủ `/p/:projectId/...` (P1, FE)
- **Người nhận:** _
- **Hiện trạng:** bộ chọn dự án đã chuyển trang đúng. Một số trang vẫn nhận `projectId` qua query (`?projectId=`).
- **Cần làm:** đưa projectId vào path cho mọi trang thuộc dự án, và giữ redirect từ URL cũ.
- **Hoàn thành khi:** chạy qua kịch bản MP-1 … MP-8 mà không có dữ liệu của dự án cũ hiện sang dự án mới.

#### C3. Nhãn "Newcomer" trên bộ chọn dự án (P1, FE, phụ thuộc E7)
- **Người nhận:** _
- **Hiện trạng:** bộ chọn mới phân biệt được PM / Member / Viewer. Nhãn Newcomer cần dữ liệu onboarding (người đang có assignment mở).
- **Cần làm:** khi E7 có API trạng thái assignment, thêm nhãn này trong `roleBadge` (`FE/src/features/project-switcher.ts`).

### D. Mining (E3, E3b)

#### D1. Độ tin cậy của mining (P0, BE)
- **Người nhận:** _
- **Cần làm:**
  - Thêm `leaseToken` + `fencingToken`, kèm fence transaction.
  - Đặt concurrency = 1.
  - Chạy benchmark BM-K1/K2/K5 ở máy local.
- **Thiết kế:** `15-system-architecture-and-mining-worker.md`.
- **Liên quan:** test N-03 (khởi động lại giữa lúc mining) thỉnh thoảng fail khi chạy cả bộ test. Phần này nên xử lý luôn lỗi đó.

#### D2. Benchmark trên hạ tầng đích (P1)
- **Người nhận:** _
- **Cần PO cho phép trước** (Q-07). Không chạy benchmark trên production / staging khi chưa có phép.

### E. Kiến trúc bất biến (E5)

#### E1. Mapping append-only và ghim artifact (P0, BE)
- **Người nhận:** _
- **Cần làm:**
  - Mapping thành phần chỉ được thêm, không được sửa đè.
  - Thêm `artifact_pins`.
  - Giữ lại snapshot đang được ghim khi mine lại.
  - Viết script đếm tham chiếu mồ côi.
- **Lưu ý:** Architecture Version (mục 1.2) hiện tham chiếu `snapshotId`. Khi làm E5, hãy ghim cả các snapshot có trong `architecture_versions`.
- **Thiết kế:** `14-task-driven-architecture-onboarding.md` §3.

### F. Onboarding (E7, E7b, E16)

#### F1. Onboarding v2 (P0, BE + FE)
- **Người nhận:** _
- **Cần làm:**
  - Thêm `plan_versions`.
  - Ghim version cho mọi thao tác.
  - Thêm state machine cho assignment.
  - Làm migrate có bước xem trước (preview).
- **Thiết kế:** `10-project-based-onboarding.md` §5.

#### F2. Chấm điểm quiz (P1, gần P0)
- **Người nhận:** _
- **Cần làm:** thêm `passingScore`, `maxAttempts`, `revealAnswers` và `assessment_attempts`, để người học không đoán dần được đáp án.

#### F3. AI Mentor theo task (P0-thin; việc **cắt đầu tiên** nếu thiếu thời gian)
- **Người nhận:** _
- **Cần làm:** tái dùng `TaskContextPack`. Mọi câu trả lời phải có trích dẫn.
- **Lưu ý:** không gọi API trả phí khi phát triển và kiểm thử; dùng mock.
- **Thiết kế:** `11-ai-mentor-design.md`.

### G. Task, CPM và realtime (E8, E9, E10a, E10b)

#### G1. Task native và First Contribution (P0, BE + FE)
- **Người nhận:** _
- **Cần làm:**
  - Task native tối thiểu, tách riêng nguồn Jira và nguồn native.
  - Contribution kèm `reviews[]`.
  - `componentRefs` gán tay, có gợi ý theo từ khoá.
  - Trang Task Detail.
- **Thiết kế:** `12-sprint-and-task-management.md` §4.1, `14-task-driven-architecture-onboarding.md`.

#### G2. CPM-core (P1 ở gói 4 tuần, P0 ở gói 5 tuần)
- **Người nhận:** _
- **Cần làm:**
  - Thêm `task_dependencies` và `graphRevision`, ghi trong transaction.
  - Port engine từ prototype: `docs/design-finalization/prototypes/critical-path/`.
  - API `GET /schedule`.
  - Bảng ES/EF/float.
- **Thiết kế:** `13-critical-path-and-realtime.md` §6.

#### G3. Realtime SSE theo dự án, kèm `ACCESS_REVOKED` (P1)
- **Người nhận:** _
- **Cần làm:** thêm `project_events`, `projectSeq` và cơ chế resync.
- **Hoàn thành khi:** người bị **gỡ, tạm ngưng hoặc mất quyền** dự án nhận sự kiện `ACCESS_REVOKED`, và giao diện rời trang dự án ngay.
- **Gợi ý điểm phát sự kiện:**
  - `OrganizationUseCases.removeMember`
  - `OrganizationUseCases.setMemberSuspended`
  - `OrganizationUseCases.updateMemberRole`
  - nơi xoá ProjectMember

#### G4. Personal Blocking View (P1, FE)
- **Người nhận:** _
- **Cần làm:** trong My Tasks, hiện các mục: đang bị chặn, đang chờ mình, việc nên làm tiếp.

### H. Tích hợp, chất lượng và triển khai (E17)

#### H1. CI, E2E và dữ liệu demo (P0)
- **Người nhận:** _
- **Cần làm:**
  - Giữ CI xanh. CI fail nếu có test bị bỏ qua.
  - Viết E2E AT-01 … AT-12.
  - Chuẩn bị seed dữ liệu demo.
  - Viết runbook migration. Việc chạy migration thật cần PO cho phép.
- **Nên có E2E cho các chức năng mới ở mục 1:**
  - tạm ngưng thành viên;
  - tab Phòng ban & nhóm;
  - kéo thả trên Component Diagram;
  - xác nhận thay đổi ở trang So sánh.

#### H2. Lỗi tồn đọng
- **Người nhận:** _
- **Lỗi cần xử lý:**
  - **Ngân sách bundle FE:** `npm run check:bundle` báo 720.384 byte, vượt mức 700.000. Lỗi đã có từ trước trên Develop; các thay đổi ở mục 1 không làm số này tăng thêm. Hướng xử lý: tách thêm chunk lazy.
  - **ESLint của BE:** `npm run lint` hỏng vì ESLint 9 không tìm thấy `eslint.config`. Cần chuyển sang flat config.
  - **Cảnh báo oxlint có sẵn:** `react(set-state-in-effect)` ở các trang system-administrator, project-maintainer, `JiraSync.tsx`, `Projects.tsx` (dòng tải danh sách) và `ArchitectureDiagram.tsx`.

### I. Báo cáo và bảo vệ (E18, E18b)

#### I1. Báo cáo, diagram, slide, kịch bản demo (P0)
- **Người nhận:** _
- **Quy tắc:**
  - **Không** đổi tên đề tài hay tên paper đã được duyệt.
  - **Không** sửa kết quả nghiên cứu, report gốc hoặc diagram gốc khi chưa có phép của PO.
  - **Không** tự tạo thông tin nhân sự.
  - Mã môn học là **SEP490**.
- **Gợi ý:** phần sản phẩm có thể mô tả các chức năng ở mục 1 như tính năng của sản phẩm. Kết quả nhận dạng kiểu kiến trúc là gợi ý của sản phẩm, **không** phải kết quả nghiên cứu.
- **Thiết kế:** `20-report-and-diagram-plan.md`, `25-demo-and-defense-plan.md`.

---

## 3. Quy tắc khi làm tiếp

- **Không sửa phương pháp nghiên cứu đã đóng băng** (`ARCHTIME_METHOD=v1`, tag `eval-frozen-v1`). Các file `cluster.ts`, `buildView.ts`, `matching.ts`, `anchored.ts`, `evaluation.ts`, `baseline.ts`, `naming.ts` chỉ được đọc.
- **Mọi thay đổi về quyền** phải đi qua `OrganizationAccessPolicy` / `ProjectAccessPolicy`.
- Thao tác chạm tới Owner chạy trong `lockOwners`. Thao tác chiếm seat chạy trong `reserveSeat`. Thứ tự khoá luôn là seat → owners, hoặc seat → invitee, không bao giờ ngược lại.
- Mọi chữ hiển thị đều cần **hai ngôn ngữ** qua `defineMessages(en, vi)`.
- **Tên nhánh:** `feat/...`, `fix/...`, `docs/...`, `test/...`, `chore/...`. Tạo PR vào `Develop`.
- **Lệnh kiểm tra:**
  - Back end: `cd BE && npm test` (cần MongoDB, xem `.github/workflows/ci.yml`), `npx tsc --noEmit`.
  - Front end: `cd FE && npm test`, `npx tsc -b`, `npm run build`, `npx oxlint src`.
- Kết quả trên nhánh hiện tại (14/12/2026): BE 1110/1110 test pass, FE 537/537 test pass, không có test bị bỏ qua.

## 4. Tham khảo

- Phân tích góp ý hội đồng: `docs/council-review-analysis/02-council-feedback-and-root-causes.md` (CF-01 … CF-18).
- Bộ thiết kế: `docs/design-finalization/README.md`.
- Quyết định của PO: `27-product-owner-decisions.md`.
- Backlog: `22-implementation-backlog.md`.
- Trạng thái và lịch sử review: `docs/ai-collaboration/STATUS.md`.
