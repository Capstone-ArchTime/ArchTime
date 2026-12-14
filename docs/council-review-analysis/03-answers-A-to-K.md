# 03 — Trả lời câu hỏi A–K (mục 5)

> Mỗi câu trả lời tách **[HIỆN TRẠNG]** (có bằng chứng) và **[ĐỀ XUẤT]** (ý kiến của nhóm phân tích).

---

## A. Tầm nhìn sản phẩm và mô hình kinh doanh

**A1. Tenancy.** [HIỆN TRẠNG] Multi-tenant chung một DB (MongoDB), phân tách bằng `organizationId` trên Project và kiểm soát tập trung ở `ProjectAccessPolicy`; có cả **personal space** (project không có org) và **organization space** (`SpaceRef` trong `domain/billing/billing.ts:19`). [ĐỀ XUẤT] Giữ **shared DB, logical isolation** (đủ cho đồ án và SaaS SMB). Không làm DB-per-tenant. Giữ personal space cho người dùng cá nhân/sinh viên nhưng **định vị chính là organization space**.

**A2. Platform Admin vs Org Admin.** [HIỆN TRẠNG] `system-administrator` = vận hành nền tảng, **không đọc nội dung project của org** (`ProjectAccessPolicy.ts:66-68`). Org chỉ có `owner`/`member`. [ĐỀ XUẤT] 
- **Platform Admin** (đổi nhãn từ System Administrator): người của nhà cung cấp ArchTime — model AI, gói giá, suspend org, giám sát job. Không thấy dữ liệu khách hàng.
- **Org Owner**: chủ hợp đồng/thanh toán (billing), có thể chuyển quyền sở hữu.
- **Org Admin** (mới): quản trị nhân sự, OrgUnit, project, gán PM; không nhất thiết có quyền billing.

**A3. Khác biệt với GitHub, GitLab, Jira, Confluence, SonarQube.**

| Công cụ | Làm tốt | ArchTime không làm | ArchTime bổ sung |
|---|---|---|---|
| GitHub/GitLab | Lưu mã, PR, quyền repo, Insights commit | Quản lý quyền repo, code review | Kiến trúc **theo thời gian**, bằng chứng commit → thay đổi component |
| Jira | Backlog, sprint, workflow | Lập kế hoạch sprint, CPM | Nối task ↔ commit ↔ component bị ảnh hưởng; context cho newcomer |
| Confluence | Tài liệu, wiki | Soạn thảo tài liệu tổng quát | Tài liệu *gắn với* component/ADR và **cảnh báo lỗi thời** khi kiến trúc đổi (step revision + fingerprint đã có) |
| SonarQube | Chất lượng mã, rule mức file/hàm | Static analysis bug/smell | Conformance **mức kiến trúc** (forbidden/required/undeclared dependency giữa component) |

Giá trị lõi = **"hiểu kiến trúc thực của một codebase và nó đã thay đổi ra sao, có bằng chứng, để onboard người mới"**. 

**A4. Rủi ro scope creep.** Cao nhất: (1) CPM/sprint planning (clone Jira); (2) LMS (khóa học, chấm điểm, chứng chỉ); (3) trình vẽ diagram đầy đủ (clone draw.io); (4) quản lý quyền GitHub; (5) HR/cơ cấu tổ chức nhiều cấp có phân quyền kế thừa. Quy tắc: **chỉ xây cái gì nối được với "kiến trúc + bằng chứng + onboarding"**, còn lại integrate/import.

---

## B. Mô hình tổ chức và RBAC

**B1. Phân cấp.** [ĐỀ XUẤT] `Organization → (OrgUnit, tùy chọn, cây) → Project`. Team = **thành viên của project** (không tạo thực thể Team riêng ở P0/P1; một "team" chính là tập ProjectMember). OrgUnit chỉ để **nhóm, lọc, báo cáo**, không kế thừa quyền (giảm độ phức tạp). Chi tiết `04-product-business-org-rbac.md`.

**B2. Actors.** Platform Admin · Org Owner · Org Admin · Project Manager (PM) · Project Member (Developer) · Newcomer (trạng thái onboarding của Member) · Viewer (chỉ personal public project) · AI Coding Agent (token) · hệ thống ngoài.

**B3. Business rules chính (đề xuất).**
- BR-ORG-1: Mỗi org có ≥1 Owner (đã có: `OrganizationUseCases.ts:232,257`).
- BR-ORG-2: Chỉ thành viên org mới được thêm vào project của org (đã có: `organizationGate.ts`).
- BR-ORG-3: Org Admin không đổi được Owner và không mua gói, trừ khi được cấp billing.
- BR-PRJ-1: Mỗi project org có ≥1 PM (mới).
- BR-PRJ-2: Một user có tối đa 1 project role / project (đã có: unique `projectId+email`).
- BR-ONB-1: Newcomer = Member có OnboardingAssignment chưa `approved`.
- BR-SEAT-1: Seat tính theo **OrgMember active + invited chưa hết hạn** (đã có: reserveSeat).

**B4. Vòng đời user & mời.** [HIỆN TRẠNG] User tự đăng ký → được Owner mời vào org (phải có tài khoản) → chấp nhận → được thêm vào project/được mời project (token). [ĐỀ XUẤT]
```mermaid
stateDiagram-v2
  [*] --> Invited: Admin mời email (tạo pending account nếu chưa có)
  Invited --> Active: Chấp nhận + đặt mật khẩu / GitHub
  Invited --> Expired: quá hạn (giải phóng seat)
  Active --> Suspended: Admin tạm khóa (giữ dữ liệu)
  Suspended --> Active
  Active --> Offboarded: Admin gỡ khỏi org
  Offboarded --> [*]
```

**B5. Newcomer là role hay trạng thái?** **Trạng thái onboarding**, không phải role. Lý do: (1) quyền của newcomer = quyền Member (đọc, hỏi mentor, đề xuất); (2) "newcomer" có thời hạn và kết thúc bằng sự kiện (hoàn thành + PM duyệt); (3) một người có thể là newcomer ở project B nhưng PM ở project A. Thêm role sẽ nhân đôi ma trận quyền. Hiện code không có "newcomer" (0 kết quả grep ở BE) — khớp với đề xuất. Sơ đồ use case "Member (Newcomer)" nên đổi thành "Project Member" với ghi chú trạng thái.

**B6. PM ở A, Newcomer ở B?** **Có**, và code hiện tại đã cho phép (role theo `ProjectMember` từng project). Cần UX thể hiện (CF-11).

**B7. Offboarding.** [HIỆN TRẠNG] Gỡ thành viên org xóa project membership và hủy lời mời (`OrganizationUseCases.removeMember` trả `removedProjectMemberships`, `cancelledInvitations`); project do người đó *sở hữu* trong org — chính sách: "leaving the organization ends access, project ownership included" (`ProjectAccessPolicy.ts` comment mục 2). [ĐỀ XUẤT] Thêm: chuyển ownership project cho PM khác/Org Admin trước khi gỡ; thu hồi agent token do người đó tạo; giữ lịch sử chat/AI run (ẩn danh hóa tùy chọn); ghi audit `ORGANIZATION_MEMBER_REMOVE` (đã có).

**B8. Migration từ mô hình hiện tại.** Additive, tương thích ngược:
1. `OrganizationRole` thêm `admin` (enum mở rộng, dữ liệu cũ không đổi).
2. `project-maintainer` giữ id, đổi nhãn "Project Manager".
3. `OrgUnit` collection mới + `Project.orgUnitId?` (optional).
4. `OnboardingAssignment.status` mới với default suy ra từ `progress` hiện có.
5. Không đổi `developer-analyst` trong DB; chỉ đổi nhãn system role thành "User".
Script migration chạy idempotent khi khởi động như `migrateLegacyRoles()` hiện có (`server.ts`).

---

## C. Subscription, billing, payment

**C1. Ai trả tiền?** Org Owner (hoặc người được cấp quyền billing) cho organization space; cá nhân cho personal space. [HIỆN TRẠNG] đúng như vậy (`Order.buyerId`, `space`).

**C2. Seat vs usage vs license.** [HIỆN TRẠNG] Lai: Team = **seat** (59.000 VND/seat/tháng, 1.500 credit/seat), Pro cá nhân, top-up credit = **usage** (`DEFAULT_SETTINGS`, `billing.ts:44-52`). [ĐỀ XUẤT] Giữ mô hình lai: **seat cho con người, credit cho AI** — đúng với cấu trúc chi phí (chi phí LLM biến đổi). Không làm license on-prem.

**C3. Phân bổ AI credit.** [HIỆN TRẠNG] pool chung theo space. [ĐỀ XUẤT P2] Hạn mức theo project (soft cap) do Org Admin đặt, để một project lớn không ăn hết credit; báo cáo đã có (`/organizations/:orgId/ai-cost`).

**C4. Gia hạn, chồng kỳ, đổi seat.** [HIỆN TRẠNG] Đã xử lý: trả trước, không tự gia hạn, `segments` theo giá từng kỳ, `pendingSeats/pendingFrom` cho giảm seat từ kỳ sau, `proratedCycleCredits` cho seat thêm giữa kỳ, `applyOnce` idempotent. Đây là phần **hoàn thiện nhất** — không cần thiết kế lại.

**C5. Giữ bao nhiêu tính năng thanh toán?** Giữ toàn bộ logic. **payOS đang LIVE**: demo chỉ dùng **simulator** hoặc sandbox; không bao giờ hoàn tất thanh toán thật trong demo/test. Đề xuất ẩn MoMo/VNPay nếu không có sandbox hoạt động trên staging (Needs Confirmation). Không mở rộng billing (invoice VAT, auto-renew) trong phạm vi đồ án.

---

## D. Architecture extraction

**D1. Đây là reconstruction thật hay chỉ cấu trúc thư mục/dependency?** [HIỆN TRẠNG] Là **module-level clustering trên đồ thị import tĩnh** (Louvain + folder affinity + ép 8–15 component) cộng **gán nhãn** (tên do LLM, role do regex thư mục). Theo phân loại SAR, đây là *structural/dependency-based recovery* — một dạng architecture recovery hợp lệ, nhưng chỉ tạo **module view**; không khôi phục connector, runtime, deployment hay phong cách kiến trúc. Paper tự thừa nhận folder depth 2 khớp reference tốt hơn (post hoc). Vì vậy nên gọi trung thực: **"recovered module view (inferred)"**.

**D2. Pattern nào nhận dạng được đáng tin?**

| Pattern | Khả thi với dữ liệu hiện có | Cách | Độ tin cậy kỳ vọng |
|---|---|---|---|
| Layered (N-tier) | Có | role theo thư mục + hướng phụ thuộc theo `LAYER` (`naming.ts`) + `layerViolations` (`quality.ts:99`) | Trung bình–cao khi thư mục đặt tên chuẩn |
| MVC | Một phần | có `controllers/`, `models/`, `views/`; phụ thuộc controller→model | Trung bình |
| Clean / Hexagonal | Một phần | `domain/` không import `infrastructure/`; có `ports`/`adapters`/`interfaces` | Thấp–trung bình (dễ nhầm với Layered) |
| Modular Monolith | Một phần | nhiều package/module cùng cấp, ít cạnh chéo (modularity cao) | Trung bình |
| Microservices | **Không** | cần nhiều service độc lập, Dockerfile/compose/k8s, giao tiếp qua mạng — import graph không thấy | Không làm (chỉ phát hiện monorepo nhiều service bằng manifest, P2) |
| FE component (React) | Một phần | `components/`, `pages/`, `hooks/`, `features/` | Trung bình |

Quy tắc: chỉ báo pattern khi **score ≥ ngưỡng** và **ghi bằng chứng** (vd. "92% cạnh đi từ controller→service→repository; 3 vi phạm"). Dưới ngưỡng → "Không xác định — hiển thị Folder view".

**D3. Confidence & evidence.** Dùng chỉ số đã có trong `quality.ts`: `nameGrounding`, `componentCycles`, `layerViolations`, `sizeBalance`; thêm *coverage* (tỉ lệ file có cạnh) — quan trọng vì recall extractor 0.37.

**D4. Fallback.** Folder view dùng `directoryBaseline` (`baseline.ts`) — đã có, đã đánh giá. Cổng quyết định: nếu coverage < X% hoặc ngôn ngữ ngoài TS/JS → mặc định Folder view.

**D5. Monorepo.** Phát hiện workspace (`package.json` workspaces, `pnpm-workspace.yaml`, `lerna.json`) → mỗi package là một nhóm cấp 1 (paper: repo `actual` theo workspace packages). Path alias resolution (paper: recall 0.37 → 0.84) là cải tiến lớn nhất nhưng **làm thay đổi phương pháp đã đóng băng** → chỉ bật ở sản phẩm sau khi tách bản "frozen evaluation" (xem K).

**D6. Repo lớn & đa ngôn ngữ.** Repo lớn: mine theo milestone/tag thay vì mọi commit; giới hạn file; worker riêng (K16). Đa ngôn ngữ: nhánh regex hiện có **chưa được đánh giá** → gắn nhãn "experimental"; tương lai dùng tree-sitter (Future Work).

**D7. Repo demo phù hợp.** Tiêu chí `docs/repo-selection.md` + từ tập test đã đánh giá: `react-router`, `docusaurus`, `react-admin`, `outline`, `actual` (MIT trừ outline BSL 1.1). Cho demo trực tiếp nên chọn repo **nhỏ–vừa** (dưới ~500 file) và **mine theo tag** để tránh K16; đã mine sẵn trước buổi bảo vệ. Không demo repo Java (`commons-cli`).

---

## E. Visualization và Component Diagram

**E1. Ký pháp.** Đề xuất **C4 model** cho kiến trúc *repo được phân tích* ở mức Component (C4 L3) và UML Component Diagram notation cho diagram người dùng chỉnh. Lý do: C4 có "progressive disclosure" sẵn (Context → Container → Component → Code), dễ hiểu cho newcomer. ArchTime hiện chỉ có ~L3 (component) và "class scene" (file) — `scene.ts` `componentScene`/`classScene`.

**E2. Nhiều view & progressive disclosure.** 4 view, cùng một model:
1. **Folder/Module view** (cấu trúc thật, FACT).
2. **Recovered Component view** (đề xuất gom nhóm, INFERENCE).
3. **Intended (Canonical) view** — diagram PM xác nhận.
4. **Drift view** — conformance overlay giữa (1|2) và (3).

**E3. Sơ đồ rất lớn.** Đã có layout riêng, minimap, focus mode, layers panel. Thêm: gộp nhóm (collapse) theo thư mục cha, ẩn cạnh yếu (weight < k), tìm kiếm, giới hạn 40 node hiển thị + "show more".

**E4. Layout.** Giữ engine layout tự viết (`features/architecture/layout.ts`); thêm lưu vị trí node do người dùng kéo (cho diagram chỉnh tay). Không cần thêm thư viện.

**E5. Import/Export.** [HIỆN TRẠNG] Export SVG/PNG/HTML (map) và JSON (diagram). [ĐỀ XUẤT] P1: import JSON (round-trip), export **Mermaid** (flowchart) và **C4-PlantUML** dạng text (rẻ, chỉ sinh chuỗi). P2: import Mermaid. draw.io import: không làm (định dạng phức tạp).

**E6. As-Is vs Intended vs User-edited.** Phân biệt bằng **trường `source`** trên mỗi diagram: `mined` (snapshot+mapping), `folder` (baseline), `edited` (Workspace.diagram), `template`. Canonical = `edited` đã confirm (`canonical.ts`). Không bao giờ ghi đè diagram `edited` khi mine lại.

**E7. Re-mining & drift.** Đã có: RepositoryWatcher fetch + mine + conformance check sau baseline commit (WF-08). Drift = finding conformance. Thêm chỉ số "drift score" = số finding/1000 dòng phụ thuộc trên dashboard.

**E8. Tách ngữ cảnh giữa nhiều project.** Project switcher toàn cục; mọi URL có `projectId`; cache FE khóa theo `projectId` (hiện `useMaintainsWorkspaces` cache theo user 30 s — ổn); test E2E chống "rò ngữ cảnh" (dữ liệu project A hiển thị khi đã chuyển sang B).

---

## F. Evolution và Compare

**F1. Hôm nay so sánh gì?** (a) file node/edge (`CompareSnapshotsUseCase.ts`); (b) đồ thị thư mục + import giữa thư mục (FE `compare-graph.ts`); (c) component matching với 7 loại thay đổi (`matching.ts`). 

**F2. Trùng git diff?** (a) và (b) gần với `git diff --stat` ở mức cấu trúc (thêm/xóa file, import) — **trùng một phần**. (c) **không trùng** git diff — đó là giá trị riêng.

**F3. Định nghĩa snapshot.** Hiện: mỗi commit đã mine. Đề xuất phân biệt:
- **Snapshot** = đồ thị phụ thuộc của 1 commit (kỹ thuật, giữ nguyên).
- **Architecture Version** = snapshot tại **milestone** (tag release hoặc commit PM đánh dấu), có mapping component đã tính và (tùy chọn) đã refine. Compare chỉ cho chọn Architecture Version theo mặc định.

**F4. Phát hiện add/remove/rename/split/merge.** Đã có và đã đánh giá ở RQ1-B (recall 0.79, precision 0.34 theo paper abstract) — phải nói rõ precision thấp → **thay đổi là "đề xuất cần người xem"** như sản phẩm đang trình bày (RCR §5).

**F5. AI giải thích thay đổi đến đâu?** Chỉ diễn giải *thay đổi đã phát hiện* với citation commit/evidence (cơ chế mentor đã có: FACT/INFERENCE/UNKNOWN, lọc citation). Không cho AI tự "phát hiện" thay đổi kiến trúc. Theo RQ2: grounding giảm unsupported claim từ 90.9% xuống 27.3% — vẫn ~1/4 không được hỗ trợ → luôn hiển thị nguồn.

**F6. Tái sử dụng milestone & evidence.** `npm run rq1:milestones` đã chọn milestone theo tag; `anchored.ts` giữ ổn định giữa milestone; `bridge.ts` chiếu evidence commit lên component. Compare theo phiên bản = ghép 3 phần này vào UI, không viết thuật toán mới.

---

## G. Sprint, Task, dependency, Critical Path

**G1. Phạm vi tối thiểu.** Không xây sprint planning. Giữ **import/sync từ Jira** (đã có). Thêm (P2) import issue link `blocks` để thấy chuỗi blocked; không tính CPM.

**G2. Dữ liệu CPM cần:** danh sách hoạt động, **duration** (hoặc ước lượng 3 điểm cho PERT), quan hệ phụ thuộc (FS/SS/FF/SF), lịch làm việc/ngày bắt đầu, (tùy chọn) nguồn lực. Hiện chỉ có `storyPoints` và `sprintId` (`TaskModels.ts`) → thiếu duration và dependency → **không tính được** CPM đúng nghĩa.

**G3. Phù hợp Scrum?** Scrum Guide 2020 không đề cập Critical Path; Sprint Backlog do Developers tự quản, kế hoạch "emergent". CPM phù hợp kế hoạch dự đoán. Kết luận: **không phù hợp làm tính năng cốt lõi**; có thể hiển thị "blocked chain" như thông tin hỗ trợ.

**G4. Liên kết task ↔ component/commit/learning.** Đã có task↔commit (`TaskCommitModel`, subject/trailer) và task impact lên component (`domain/tasks/impact.ts`). Đề xuất: onboarding step kind `task` tham chiếu Jira key → "first contribution" của newcomer được xác nhận khi có commit liên kết task đó.

---

## H. Learning Path, AI Mentor, onboarding theo project

**H1. Luồng end-to-end** (chi tiết + sơ đồ ở `05-workflows-and-feature-specs.md`):
Org Admin mời nhân viên → nhân viên kích hoạt tài khoản → Admin/PM thêm vào project với role Member → PM giao **Onboarding Plan** (template theo project) → newcomer đọc doc, xem Folder/Component view, đọc ADR, xem commit tiêu biểu, hỏi Mentor, làm quiz → làm onboarding task (Jira) → commit liên kết task được mine → PM review & **approve** → trạng thái newcomer kết thúc.

**H2. Quiz, review, approval.** Quiz trắc nghiệm đã có (`QuestionSchema` correctIndex, explanation; chỉ lộ đáp án sau khi hoàn thành — `path.ts:48`). Thêm: `passThreshold` (vd. 80%), số lần thử, trạng thái `submitted/approved/changes-requested`, ghi chú của PM.

**H3. Chặn Mentor lộ đáp án quiz.** [HIỆN TRẠNG] context mentor **không chứa** onboarding/quiz (grep `ProjectChatContext.ts` không có onboarding) → mentor không thấy đáp án trực tiếp, **nhưng** có thể suy ra câu trả lời từ evidence (câu hỏi kiến trúc thường trả lời được từ dữ liệu). [ĐỀ XUẤT] (1) Khi người dùng có quiz đang mở, prompt mentor thêm chỉ dẫn "hướng dẫn, không đưa đáp án chọn"; (2) so khớp câu hỏi người dùng với prompt quiz (độ tương đồng chuỗi) → trả lời dạng gợi ý + trích nguồn; (3) quiz ưu tiên câu hỏi "giải thích vì sao", PM duyệt. **Lưu ý nghiên cứu:** thay đổi prompt mentor làm điều kiện C2 của RQ2 không còn là bản đã đánh giá (xem K).

**H4. KPI.**

| KPI | Đo được ngay (log hệ thống) | Cần user study |
|---|---|---|
| Thời gian đến khi hoàn thành plan | ✅ `OnboardingAssignment` timestamps | |
| Tỉ lệ hoàn thành step / quiz đạt lần đầu | ✅ `progress` | |
| Thời gian đến commit đầu tiên liên kết task (time-to-first-contribution) | ✅ `TaskCommit.date` − `assignedAt` | |
| Số câu hỏi mentor / tỉ lệ câu trả lời có citation | ✅ `LlmRun`, chat | |
| Tỉ lệ step "lỗi thời" do kiến trúc đổi | ✅ step revision/fingerprint | |
| Hiểu biết kiến trúc thực sự (comprehension) | | ✅ (RQ3 gốc — đã dời Future Work) |
| Giảm thời gian onboarding so với không dùng ArchTime | | ✅ (cần nhóm đối chứng) |
| SUS / mức hài lòng (N-01) | | ✅ |

---

## I. Kiến trúc ArchTime, database và NFR

**I0. Ba thứ khác nhau (bắt buộc tách trong report):**
1. **Kiến trúc của chính ArchTime** (React SPA + Express API + MongoDB + workers) — R4 §1.
2. **Kiến trúc của repo được phân tích** (output của mining/clustering) — sản phẩm hiển thị.
3. **Diagram do người dùng chỉnh** (Workspace.diagram, canonical) — dữ liệu của khách hàng.

**I1. System Architecture Diagram so với code/deploy.** D-12 (R4 Fig.1) khớp code ở mức logic (một process, các lớp, adapters, timers). Deployment diagram lệch thực tế (C7). Cả hai không tách "ArchTime vs repo được phân tích". Đề xuất C4 L1/L2 + Deployment thật (`07-system-architecture-and-data.md`).

**I2. Tách mining worker/queue.** [ĐỀ XUẤT] Không thêm Redis ở bước đầu: dùng chính collection `MiningJob` làm hàng đợi (claim job bằng `findOneAndUpdate` atomic + lease/heartbeat), chạy **Render Background Worker** cùng codebase (`npm run worker`). API chỉ enqueue. Lợi: ít hạ tầng mới, tái dùng `MiningService` gần như nguyên vẹn (đã có `recoverInterruptedJobs`, batch, cancel flag).

**I3. Repo lớn (K16) và trạng thái K15/K16/K17.** K15 fixed; K16 open (giả thuyết ở `01-as-is-audit.md` §2.2; cần log); K17 open (validate role → 400). Biện pháp K16 ngắn hạn: `MINING_MAX_CONCURRENT=1`, `MINING_BATCH_SIZE` nhỏ hơn, mine theo milestone, `setImmediate`/yield giữa file; dài hạn: worker riêng + `worker_threads` cho trích xuất + giới hạn heap.

**I4. Tenant isolation & audit.** Isolation tốt ở tầng policy (một điểm quyết định). Rủi ro: các truy vấn trực tiếp không qua policy (cần quét: route nào không dùng `projectRoleMiddleware`) — **[UNKNOWN]** chưa quét hết 192 route. Audit thiếu: đổi role/mời/gỡ thành viên project, approve onboarding, confirm diagram → thêm action.

**I5. Conceptual / Logical / Physical + migration.** Conceptual mới ở `07-…`. Migration additive (B8). Backward compatibility: giữ role id cũ, field mới optional có default, script idempotent khi khởi động, test hồi quy policy cho dữ liệu cũ.

---

## J. Report keep/edit/add/remove

Xem ma trận chi tiết ở `09-reports-and-diagrams.md`. Nguồn chuẩn:
- Scrum Guide 2020 — https://scrumguides.org/scrum-guide.html
- OMG UML 2.5.1 — https://www.omg.org/spec/UML/2.5.1
- C4 model — https://c4model.com

**Giữ 1 Use Case tổng dễ đọc:** (1) actor bên trái là người, bên phải là hệ thống ngoài; (2) generalization actor ở một góc (Member ← PM; Org Admin; Org Owner); (3) system boundary chứa 7 **package** UML (Account, Explore & Learn, Mining & Tasks, Architecture Governance, Onboarding & Agent, Organization & Admin, Billing), mỗi package liệt kê UC theo tên ngắn; (4) không vẽ «include»/«extend» ở sơ đồ tổng (để trang chi tiết); (5) đường liên kết actor → package khi actor dùng hầu hết UC của package, actor → UC khi chỉ vài UC; (6) khổ A3/A4 ngang.

---

## K. Tác động nghiên cứu

**K1. Thay đổi nào ảnh hưởng validity?**

| Thay đổi | RQ1-A | RQ1-B | RQ2 (mentor) | Extractor eval |
|---|---|---|---|---|
| Đổi nhãn role, IA, số trang, sơ đồ | — | — | — | — |
| Folder view trên UI (dùng `baseline.ts` nguyên vẹn) | — | — | — | — |
| Compare theo tag (dùng `matchComponents` nguyên vẹn) | — | — | — | — |
| Đổi tham số clustering (8–15, folderAffinity), anchoring tolerance | **Ảnh hưởng** | **Ảnh hưởng** | gián tiếp | — |
| Bật path-alias resolution / đổi extractor | **Ảnh hưởng** | **Ảnh hưởng** | **Ảnh hưởng** (evidence khác) | **Phải đo lại** |
| Đổi prompt/labels mentor (chặn lộ quiz) | — | — | **Ảnh hưởng điều kiện C2** | — |
| Phát hiện pattern kiến trúc (lớp hiển thị mới) | — | — | — | — (chưa có đánh giá riêng → không được claim độ chính xác) |

**K2. Có phải chạy lại?** Không, **nếu** giữ bản đóng băng và report ghi rõ kết quả thuộc bản đó (BE commit `0c5e1f8` cho grouping, ngày chạy 21/11/2026; RQ2 28/11/2026). Phải chạy lại/đánh giá mới chỉ khi muốn claim kết quả cho phiên bản sản phẩm đã đổi extractor/clustering/mentor.

**K3. Giữ phiên bản đánh giá đóng băng cạnh sản phẩm?** **Có.** Đề xuất: tag `eval-frozen-2026-11` trỏ `0c5e1f8` (grouping) và commit của RQ2; `npm run rq1` có cờ `--frozen` dùng cấu hình cũ (`ALGORITHM_VERSION = 'cluster-louvain-1'` trong `buildView.ts:25` đã có — dùng làm khóa phiên bản). Tag `council-1.1` (6e92372) là mốc demo, không phải mốc đánh giá.

**K4. Reproducibility, leakage, bias, overclaim.**
- Reproducibility: tốt (rq1-results, Zenodo DOI cho RQ2). Rủi ro: `BE/rq2-results` **không có** trong worktree này (chỉ trong replication package) → ghi rõ.
- Leakage: Reference B viết sau khi kết quả đã commit; reconciliation có AI gợi ý mặc định (RCR Threats) — đã công khai.
- Bias: Reference A do người thiết kế phương pháp viết, cao hơn 12–14 điểm; nhãn extractor tạo với LLM; annotator dev-set là Claude.
- **Overclaim cần sửa:** RCR/R7 chưa đưa kết quả folder depth-2 của paper (C2) — report nghiêng về "ArchTime tốt hơn directory baseline". Phải cân bằng như paper.

**K5. Khoảng cách tiêu đề paper ↔ sản phẩm.** Paper: "Evidence-Grounded Reconstruction of Software Architecture Evolution from Git History" — đúng với lõi nghiên cứu. Sản phẩm hướng enterprise onboarding. Đề xuất **không đổi tiêu đề paper**; trong R1/R7 trình bày: nghiên cứu = engine (reconstruction + grounding), sản phẩm = ứng dụng engine cho onboarding doanh nghiệp; RQ3 (hiệu quả onboarding) là Future Work. Thống nhất đánh số RQ (C1).
