# 05 — Workflow end-to-end, chiến lược onboarding & quản lý dự án, đặc tả tính năng (mục 9, 12)

> **[ĐỀ XUẤT]**. Mỗi tính năng: mục tiêu · actor · tiền điều kiện · luồng chính/thay thế · business rules · quyền · dữ liệu · phụ thuộc · tiêu chí chấp nhận · tác động kỹ thuật. Mã tính năng `NF-xx` (new feature).

## 9. Workflow end-to-end

### WF-N1. Từ nhân viên mới vào org đến đóng góp đầu tiên được chấp nhận

```mermaid
sequenceDiagram
  actor Admin as Org Admin
  actor PM as Project Manager
  actor N as Newcomer
  participant AT as ArchTime
  participant J as Jira
  participant G as Git host
  Admin->>AT: Mời email (tạo tài khoản pending, giữ seat)
  AT-->>N: Email kích hoạt
  N->>AT: Đặt mật khẩu / GitHub OAuth
  Admin->>AT: Gán PM cho Project X (nếu chưa có)
  PM->>AT: Thêm N vào Project X (Member)
  PM->>AT: Giao Onboarding Plan (từ template project)
  N->>AT: Đọc doc, Folder view, Component view, ADR, commit tiêu biểu
  N->>AT: Hỏi Mentor (trả lời có citation, không lộ đáp án quiz)
  N->>AT: Làm quiz (>= passThreshold)
  N->>J: Nhận onboarding task (vd. PROJ-123)
  N->>G: Commit "PROJ-123 ..." 
  AT->>G: Watcher fetch + mine
  AT->>AT: Liên kết commit ↔ task, tính impact component, conformance
  N->>AT: Nộp plan (submitted)
  PM->>AT: Review (xem quiz, task, commit, finding) → Approve
  AT-->>Admin: Tiến độ onboarding theo OrgUnit cập nhật
```

### WF-N2. PM thiết lập kiến trúc mục tiêu cho project mới
1. PM đăng ký repo (credential org) → **Suitability check** (NF-04) → scan → mine theo tag.
2. ArchTime hiển thị Folder view + Recovered component view (+ pattern nếu đủ confidence).
3. PM chọn "Tạo diagram từ…" Folder view / Component view / Template (NF-06) → chỉnh → Confirm (canonical, baseline commit).
4. PM bật rules → conformance tự chạy sau mỗi fetch (WF-08 đã có).

### WF-N3. So sánh kiến trúc giữa hai phiên bản
1. Chọn project → Compare → mặc định 2 tag gần nhất (Architecture Version).
2. Hiển thị tổng kết kept/renamed/split/merged/restructured/added/removed + sơ đồ component trước/sau.
3. Click 1 thay đổi → file đã di chuyển/thêm/xóa + commit evidence giữa hai mốc + giải thích AI có citation (tùy chọn).

### WF-N4. Offboarding
Org Admin gỡ thành viên → hệ thống liệt kê project họ là owner/PM duy nhất → yêu cầu chỉ định người nhận → thu hồi agent token họ tạo → gỡ membership, hủy lời mời → giải phóng seat → audit.

## 12. Chiến lược onboarding & quản lý dự án

- **Onboarding = tính năng trung tâm của hướng enterprise**, xây trên `OnboardingPath` hiện có (không viết lại). Đổi tên hiển thị "Learning Path" → **"Onboarding Plan"**; giữ collection.
- **Không thành LMS:** không có khóa học, điểm số tổng, chứng chỉ, ngân hàng câu hỏi chung nhiều org. Quiz chỉ để kiểm tra hiểu kiến trúc **của project này**.
- **Quản lý dự án tối thiểu:** dùng Jira làm nguồn sự thật cho task/sprint; ArchTime chỉ đọc và nối task ↔ commit ↔ component ↔ onboarding. Hiển thị "blocked chain" từ link Jira (P2). Không CPM.

---

## Đặc tả tính năng đề xuất

### NF-01. Đổi nhãn vai trò & thuật ngữ (Project Manager, Platform Admin, Workspace→Project)
- **Mục tiêu:** loại bỏ nhầm lẫn thuật ngữ (RC-3). **Actor:** tất cả.
- **Tiền điều kiện:** không. **Luồng chính:** cập nhật `role-labels.ts`, i18n en/vi, navigation ("Workspaces"→"Projects", nhóm "Maintain"→"Manage"), report.
- **Luồng thay thế:** giữ id trong API để không vỡ client/test.
- **BR:** id DB không đổi. **Quyền:** không đổi. **Dữ liệu:** không. **Phụ thuộc:** không.
- **AC:** không còn chữ "Maintainer"/"Workspace" (nghĩa project) trên UI en/vi; test nhãn FE pass; glossary R3 cập nhật.
- **Tác động kỹ thuật:** FE i18n, ~30–50 chuỗi; test snapshot nhãn.

### NF-02. Org Admin & mời nhân viên chưa có tài khoản
- **Mục tiêu:** Admin quản trị nhân sự độc lập với Owner/billing. **Actor:** Org Owner, Org Admin, nhân viên mới.
- **Tiền điều kiện:** org active, còn seat.
- **Luồng chính:** Owner gán role `admin` cho một member → Admin mời email → nếu email chưa có user: tạo `User{status: invited}` + token kích hoạt → người nhận đặt mật khẩu/GitHub → `OrgMember` active.
- **Luồng thay thế:** hết seat → chặn với hướng dẫn mua seat (Owner); email đã có user → luồng mời hiện tại; token hết hạn → giải phóng seat, Admin mời lại.
- **BR:** BR-ORG-4, BR-ORG-5, BR-SEAT-1. **Quyền:** ma trận 8.3.
- **Dữ liệu:** `OrganizationRole.admin`, `UserStatus.invited`, token kích hoạt (dùng lại cơ chế reset token: `resetTokenHash`).
- **Phụ thuộc:** email service (Nodemailer có sẵn), seat lock.
- **AC:** Admin mời được email mới; người nhận kích hoạt và thấy org; Admin không vào được trang billing; Admin không gỡ được Owner (403); tests policy cho 3 role org.
- **Tác động kỹ thuật:** `OrganizationUseCases` (+`requireOrgAdmin`), `RegisterUseCase`/`SetPasswordUseCase` tái dùng, FE MembersTab. Rủi ro: luồng đăng nhập với user `invited`.

### NF-03. Project switcher toàn cục & badge vai trò theo project
- **Mục tiêu:** UX đúng khi 1 người ở 2–3 project (CF-11). **Actor:** mọi user.
- **Luồng chính:** header có dropdown project (lấy từ `readableProjects`), hiển thị role của user ở project đó; mọi trang đọc `projectId` từ URL/context; menu "Manage" chỉ hiện khi role ≥ PM ở project đang chọn.
- **Luồng thay thế:** URL có projectId không thuộc quyền → 404 (N-05 hiện có) + quay về chọn project.
- **BR:** không. **Dữ liệu:** không (FE). 
- **AC:** E2E: user PM@A, Member@B, Newcomer@C; chuyển project đổi menu và dữ liệu ≤ 1 lần tải; không còn fallback `projects[0]` âm thầm.
- **Tác động:** `DashboardLayout`, `navigation.ts`, `managed-access.ts`, 3 trang có `selectedProjectId`.

### NF-04. Suitability check trước khi mine
- **Mục tiêu:** tránh repo không phù hợp extractor và K16. **Actor:** PM.
- **Luồng chính:** sau scan: thống kê ngôn ngữ theo đuôi file, số file nguồn, kiểu module (ESM/CJS — tái dùng logic `docs/repo-selection.md`), số tag → nhãn **Phù hợp / Hạn chế / Không hỗ trợ** + gợi ý "mine theo tag", "dùng Folder view".
- **Luồng thay thế:** ngôn ngữ ngoài TS/JS → cho phép mine, gắn nhãn *experimental*, mặc định Folder view.
- **BR:** repo > N file (cấu hình `maxRepoSizeMb` đã có) → bắt buộc mine theo tag.
- **AC:** hiển thị kết quả check cho 3 repo demo + `commons-cli` (Không hỗ trợ đầy đủ/experimental).
- **Tác động:** `MiningWorkflowUseCase`, `miningPlan.ts`, FE MiningPanel.

### NF-05. Folder view + header view + phát hiện pattern có confidence
- **Mục tiêu:** CF-02, CF-03. **Actor:** mọi người đọc project.
- **Luồng chính:** Architecture Map có toggle **Folder | Components**; header: "Loại view · Nguồn (mined commit X / folder depth d) · Confidence · Coverage"; panel "Kiểu kiến trúc": Layered/MVC/Clean/Modular/FE-component/**Không xác định**, kèm bằng chứng.
- **Luồng thay thế:** coverage thấp → mặc định Folder view + cảnh báo.
- **BR:** pattern chỉ hiển thị khi score ≥ ngưỡng; luôn có "Không xác định".
- **Dữ liệu:** tính tại chỗ từ snapshot (không lưu mới) hoặc cache trong `ArchitectureMapping`.
- **Phụ thuộc:** `baseline.ts`, `quality.ts`, `naming.ts`.
- **AC:** trên 3 repo demo: toggle hoạt động; pattern hoặc "Không xác định" kèm ≥2 bằng chứng; không đổi kết quả `npm run rq1` (test hồi quy).
- **Tác động:** endpoint mới `GET /:id/architecture/folders?snapshot=&depth=`; FE `scene.ts`, `ArchitectureViewer`.

### NF-06. Component Diagram: import, generate, template, kéo node
- **Mục tiêu:** CF-10. **Actor:** PM.
- **Luồng chính:** "Tạo từ…" (Folder view / Component view snapshot / Template: Layered, Clean, Hexagonal, MVC, Modular Monolith) → diagram nháp với `pathPrefixes` gợi ý (dùng `folderSuggestions` hiện có) → chỉnh (form + kéo node, lưu `position`) → Confirm. Import JSON (cùng schema export hiện tại `{project, diagram, source:'archtime'}`); export thêm Mermaid và C4-PlantUML text.
- **Luồng thay thế:** import JSON sai schema → báo lỗi theo trường (dùng `validate.ts`); diagram đã confirm → phải unconfirm trước khi sửa (đã có `LOCKED_DIAGRAM_MESSAGE`).
- **BR:** diagram `edited` không bị ghi đè khi mine lại; template chỉ là điểm bắt đầu.
- **Dữ liệu:** `ComponentSchema` thêm `position {x,y}?`, `Diagram.source?`.
- **AC:** round-trip JSON giữ nguyên nội dung (`diagramContentKey` bằng nhau); tạo từ template + confirm + chạy conformance thành công trên repo demo.
- **Tác động:** `SaveProjectDiagramUseCase`, `WorkspaceModel`, `ComponentDiagram.tsx`.

### NF-07. Compare theo Architecture Version
- **Mục tiêu:** CF-07. **Actor:** mọi người đọc project.
- **Luồng chính:** chọn 2 version (tag/milestone) → gọi `/architecture/match` → tóm tắt + sơ đồ component; drill-down file diff (`compare-graph`) và evidence giữa hai mốc (`bridge.ts`).
- **Luồng thay thế:** chưa có mapping cho snapshot → nút "Tính kiến trúc cho mốc này" (job `ArchitectureJob` hiện có); không có tag → chọn commit thủ công (chế độ nâng cao).
- **BR:** thay đổi split/merge chỉ báo khi có bằng chứng file (`EVIDENCE_RULE.minPartFiles = 3` — đã có).
- **AC:** mặc định 2 tag; hiển thị đếm 7 loại; precision thấp được nêu bằng nhãn "Đề xuất — cần xem lại".
- **Tác động:** chủ yếu FE `Compare.tsx`; BE có thể thêm `GET /:id/versions`.

### NF-08. Onboarding Plan mở rộng (doc / checklist / task, ngưỡng đạt, duyệt)
- **Mục tiêu:** CF-09. **Actor:** PM, Newcomer, Org Admin (xem tiến độ).
- **Luồng chính:** PM tạo plan từ template project → thêm step `doc` (URL hoặc markdown nội bộ), `checklist` (các mục tick), `task` (Jira key), cùng các step có sẵn → publish → giao → Newcomer làm → nộp → PM approve/request changes.
- **Luồng thay thế:** step lỗi thời (fingerprint đổi) → cảnh báo PM (cơ chế `StepRevisionService` có sẵn); task chưa có commit liên kết → nộp vẫn được nhưng PM thấy "chưa có đóng góp".
- **BR:** BR-ONB-1, BR-ONB-2.
- **Dữ liệu:** `ONBOARDING_STEP_KINDS += doc, checklist, task`; step fields `url?`, `items?[]`, `taskKey?`; path `passThreshold?`; assignment `status`, `submittedAt`, `reviewedBy`, `reviewNote`, `approvedAt`.
- **Phụ thuộc:** Jira import, TaskCommit linking.
- **AC:** plan có đủ 7 loại step chạy end-to-end trên staging; quiz dưới ngưỡng không nộp được; Org onboarding progress hiển thị trạng thái mới.
- **Tác động:** `pathInput.ts`, `OnboardingPathUseCases`, `OnboardingLearningUseCases`, FE `PathEditor`, `LearningPath`, `OnboardingProgressTab`.

### NF-09. Mentor chế độ onboarding (không lộ đáp án)
- **Mục tiêu:** H3. **Actor:** Newcomer.
- **Luồng chính:** khi user có assignment đang mở, context mentor thêm danh sách prompt quiz (không có đáp án) + chỉ dẫn "gợi ý, không chọn phương án"; nếu câu hỏi trùng quiz (similarity > ngưỡng) → trả lời dạng gợi ý + citation.
- **BR:** BR-ONB-3. **Tác động nghiên cứu:** thay đổi điều kiện C2 của RQ2 → chỉ bật bằng cờ, ghi rõ bản đánh giá là bản không có cờ.
- **AC:** bộ test 10 câu hỏi trùng quiz không trả về chuỗi phương án đúng; câu hỏi khác không bị ảnh hưởng.

### NF-10. OrgUnit (tùy chọn)
- **Mục tiêu:** nhóm project/người theo đơn vị (CF-05). **Actor:** Org Admin.
- **Luồng:** CRUD cây OrgUnit (`name`, `type`, `parentId`), gán project/member; lọc dashboard & tiến độ onboarding theo unit.
- **BR:** BR-UNIT-1. **AC:** tạo 2 cấp, gán 3 project, báo cáo onboarding lọc theo unit đúng.
- **Tác động:** collection mới, 5 endpoint, 1 tab FE.

### NF-11. Mining worker tách khỏi API (K16)
- **Mục tiêu:** API không restart khi mine repo lớn. **Actor:** hệ thống.
- **Luồng chính:** API tạo `MiningJob{status: queued}` → worker (Render Background Worker, cùng repo, `node dist/worker.js`) claim atomic + heartbeat → chạy `MiningService` → cập nhật tiến độ trong DB → API/FE đọc như hiện tại (SSE notification đã có).
- **Luồng thay thế:** worker chết → lease hết hạn → job được claim lại (tái dùng `recoverInterruptedJobs`); hủy job → cờ trong DB.
- **BR:** một job/project; `maxConcurrent` theo worker.
- **AC:** mine `commons-cli` (hoặc repo TS ≥ 1.000 commit) trên staging không làm API restart; `/api/health` p95 < 1 s trong lúc mine.
- **Tác động:** tách entrypoint, cấu hình Render, chi phí instance worker (**[UNKNOWN]** gói Render của nhóm). Cần quyết định PO (chi phí).

### NF-12. Blocked chain từ Jira (P2)
- **Mục tiêu:** đáp ứng CF-08 ở mức tối thiểu. **Luồng:** import `issuelinks` loại blocks → `Task.blocks[]`, `blockedBy[]` → hiển thị chuỗi và component bị ảnh hưởng. **AC:** chuỗi khớp Jira; không có tính năng lập lịch.

### NF-13. Sửa K17 và audit thành viên project
- Validate `role` trong `MemberController`/use case (400 `VALIDATION_ERROR`), thêm audit `PROJECT_MEMBER_ADD/ROLE_CHANGE/REMOVE`. **AC:** test API role sai → 400.
