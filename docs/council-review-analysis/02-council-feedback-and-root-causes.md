# 02 — Phân tích góp ý hội đồng, nguyên nhân gốc và bảng truy vết (mục 3, 4)

> Mỗi điểm được tách: **Hội đồng nói gì** · **Mục đích thật (diễn giải)** · **Thực tế code/report** · **Đánh giá** (Hợp lý / Hợp lý một phần / Phản biện) · **Đề xuất**. Phần "mục đích thật" là diễn giải của nhóm phân tích, không phải lời hội đồng.

## 3. Phân tích từng góp ý

### CF-01. Đổi "Project Maintainer" thành "Project Manager"
- **Mục đích thật:** người dùng doanh nghiệp quen khái niệm "PM" — người chịu trách nhiệm dự án, giao việc, onboard người mới. "Maintainer" là thuật ngữ open-source (người merge PR), gây hiểu nhầm.
- **Thực tế:** role id `project-maintainer` (`ProjectMember.ts:2`), nhãn FE "Maintainer"; R3 có 101 lần "Project Maintainer", R7 có 105.
- **Đánh giá:** *Hợp lý một phần.* Đổi **nhãn hiển thị** là rẻ và hợp lý. Nhưng trong Scrum không có vai "Project Manager" (Scrum Guide 2020 chỉ có Product Owner, Scrum Master, Developers) → nếu đổi thì phải tách rõ: "Project Manager" là **vai trò trong sản phẩm ArchTime** (người quản trị project trong công cụ), không phải accountability Scrum của nhóm phát triển.
- **Đề xuất:** giữ role id trong DB (`project-maintainer`) để tương thích, đổi nhãn UI/report thành **"Project Manager (PM)"**; thêm ghi chú thuật ngữ. Không migrate dữ liệu.

### CF-02. Architecture Visualization mơ hồ — không biết đang xem kiến trúc gì
- **Mục đích thật:** người xem cần biết (1) đây là *loại view* gì (module/component/layer), (2) *kiểu kiến trúc* nào (Layered/MVC/Clean…), (3) *độ tin cậy* và bằng chứng.
- **Thực tế:** map = cụm Louvain + nhãn role suy từ tên thư mục (`naming.ts`), không có nhãn "kiểu kiến trúc", không ghi rõ "đây là view suy luận". `Provenance` (FACT/INFERENCE) có ở BE nhưng không thành tiêu đề view.
- **Đánh giá:** *Hợp lý.*
- **Đề xuất:** mỗi view có header "Loại view · Nguồn · Độ tin cậy"; thêm **phát hiện kiểu kiến trúc có điều kiện** (chỉ Layered/MVC/Clean-ish dựa trên role + hướng phụ thuộc, có confidence, có "Không xác định") — xem `06-extraction-visualization-compare.md`.

### CF-03. Visualization không khớp kiến trúc thật
- **Mục đích thật:** độ tin cậy của sản phẩm.
- **Thực tế:** đây là **phát hiện có bằng chứng** trong chính paper: folder depth 2 (post hoc) đạt MoJoFM 84.4 vs ArchTime 74.3 và "agrees … better on four of five repositories" (`archtime_lncs.tex` dòng 61-63, Table `tab:robust`); extractor recall 0.37; clustering ra 13–96 component dù mục tiêu 8–15.
- **Đánh giá:** *Hợp lý — có bằng chứng định lượng.* Không nên phản biện điểm này.
- **Đề xuất:** (1) đưa **Folder view** làm view mặc định/so sánh song song; (2) Component view chỉ là "đề xuất gom nhóm"; (3) không đổi pipeline đã đánh giá (giữ frozen).

### CF-04. Chọn repo demo/test hợp extractor; không nhận dạng được thì fallback cấu trúc thư mục/module
- **Thực tế:** tiêu chí chọn repo đã có (`docs/repo-selection.md` C1–C5: TS/ESM, có tag, 50–1.500 file). Demo staging bị K16 khi mine `apache/commons-cli` (Java — ngoài phạm vi extractor đã đánh giá).
- **Đánh giá:** *Hợp lý.* Fallback folder là đúng hướng (C2 ở trên).
- **Đề xuất:** bộ repo demo chuẩn (TS/ESM, ≤ ~500 file, có tag) + **cổng kiểm tra trước khi mine** (ngôn ngữ, số file, kiểu module) báo "độ phù hợp" và tự chọn folder view khi không đủ tín hiệu.

### CF-05. Quản lý tổ chức cho doanh nghiệp (Admin quản lý nhân sự, phòng ban/đơn vị, team, project; Admin bổ nhiệm PM, một PM quản lý nhiều project; Admin thêm nhân viên; PM mời Newcomer và cấp quyền repo)
- **Thực tế:** Org phẳng owner/member; owner = toàn quyền + billing; không có đơn vị/team; mời chỉ người đã có tài khoản; một người đã có thể là maintainer ở nhiều project (membership theo project). "Cấp quyền Git repo" — ArchTime mine bằng token project/credential org, newcomer **không cần** quyền Git để học trên ArchTime.
- **Đánh giá:** *Hợp lý một phần.*
  - Tách **Org Admin** khỏi **Org Owner/Billing**: hợp lý, chi phí vừa.
  - **PM quản lý nhiều project**: đã đạt được ở code (membership theo project) — chỉ cần UX "My projects" + Admin gán PM.
  - **Admin thêm nhân viên mới (chưa có tài khoản)**: hợp lý — mời bằng email tạo tài khoản pending.
  - **Phòng ban/đơn vị/team**: *phản biện về phạm vi* — giá trị chủ yếu cho báo cáo/phân quyền hàng loạt; đề xuất **OrgUnit tùy chọn, 1 cấp (hoặc cây đơn giản), chỉ để nhóm và lọc**, không gắn quyền ở P0/P1.
  - **PM cấp quyền Git repo thật** (GitHub/GitLab): *phản biện* — đó là việc của nền tảng Git (GitHub org/team); ArchTime chỉ nên **kiểm tra** và **hướng dẫn**, không quản lý quyền trên GitHub (rủi ro bảo mật, scope creep). Quyền "mine repo" thuộc credential của org/project.
- **Đề xuất:** xem `04-product-business-org-rbac.md`.

### CF-06. Xem lại org model, role, permission, billing, user management cho hướng enterprise
- **Đánh giá:** *Hợp lý*, nhưng phải chọn mức (Option A/B/C — `11-options-and-recommendation.md`). Billing hiện đã có seat theo org (`Team` plan) — giữ.

### CF-07. Compare phải so kiến trúc giữa các phiên bản hệ thống, không so code giữa 2 thời điểm
- **Thực tế:** **đã có** so sánh component (`matching.ts`: kept/renamed/split/merged/restructured/added/removed qua `GET /:id/architecture/match`, `ComponentMatchPanel.tsx`). Nhưng UI dẫn bằng đồ thị file/thư mục, chọn 2 snapshot = 2 **commit** bất kỳ; BE `snapshots/compare` so node/edge mức file.
- **Đánh giá:** *Hợp lý về UX; về chức năng thì hội đồng chưa thấy phần đã có.*
- **Đề xuất:** Compare mặc định = **2 release/milestone (tag)**, hiển thị **component diff** trước, file diff là drill-down. Không viết lại thuật toán.

### CF-08. Thành viên tham gia Sprint; Sprint có Task với dependency tạo Critical Path
- **Thực tế:** Sprint/Task import từ Jira, không có dependency, không có duration.
- **Đánh giá:** *Phản biện phần lớn.* (1) Scrum Guide không dùng Critical Path; CPM thuộc lập kế hoạch dự đoán (PMBOK/PERT). (2) Tính CPM cần duration + dependency + ngày — Jira/Scrum thường không có duration chuẩn. (3) Xây sprint planning = clone Jira, lệch giá trị cốt lõi (kiến trúc + onboarding). 
- **Đề xuất tối thiểu:** import link "blocks/is blocked by" của Jira, hiển thị **chuỗi phụ thuộc/blocked chain** và component bị ảnh hưởng; CPM chỉ là Future Work. Gán Task ↔ component ↔ commit đã có (`domain/tasks/impact.ts`).

### CF-09. Learning Path không rõ giá trị; thay bằng checklist/tài liệu/câu hỏi/quiz/task onboarding do PM đặt theo project
- **Thực tế:** **đã có 70%**: path do maintainer soạn, step component/commit/ADR/question (quiz có đáp án), giao người, theo dõi tiến độ, ghim revision. Thiếu: step tài liệu (link/file), checklist tick, onboarding task gắn Jira/commit đầu tiên, ngưỡng đạt, PM duyệt hoàn thành.
- **Đánh giá:** *Hợp lý — nhưng là đổi khung (reframe) + bổ sung, không phải thay thế.* Tránh biến thành LMS (không chấm điểm phức tạp, không khóa học, không chứng chỉ).
- **Đề xuất:** đổi tên "Learning Path" → **"Onboarding Plan"**; thêm 3 step kind: `doc`, `checklist`, `task`; thêm `passThreshold` cho quiz và trạng thái `submitted → approved` do PM duyệt.

### CF-10. Component Diagram: import, chỉnh sửa, kéo-thả, template kiến trúc phổ biến
- **Thực tế:** chỉnh sửa có (form), export JSON có; import/kéo-thả/template không.
- **Đánh giá:** *Hợp lý một phần.* Import JSON (round-trip) + **sinh diagram từ map đã mine/folder view** + template (Layered, Clean, Hexagonal, MVC, Modular Monolith) là giá trị cao và rẻ. Trình vẽ kéo-thả đầy đủ (như draw.io) là chi phí cao → chỉ cho phép **di chuyển node + lưu vị trí**; import Mermaid/PlantUML để P2.

### CF-11. Kiểm tra độ đúng visualization và UX khi 1 người ở 2–3 project
- **Thực tế:** mỗi trang tự chọn project (`selectedProjectId` ở 3 trang; maintainer dùng `?project=` fallback `projects[0]` — `managed-access.ts:13`); không có "current project" toàn cục; nhãn role khác nhau theo project không hiển thị trên header.
- **Đánh giá:** *Hợp lý.* Rủi ro nhầm ngữ cảnh khi một người là PM ở A, Member ở B.
- **Đề xuất:** project switcher toàn cục + badge role theo project + URL luôn mang projectId + test E2E 3 project.

### CF-12. Report cần số trang
- **Thực tế:** đúng — chỉ R3 có trường PAGE (C10). **Đánh giá:** *Hợp lý, sửa ngay.*

### CF-13. Project Process Diagram và thuật ngữ Scrum sai — kiểm theo Scrum Guide
- **Thực tế:** C8, C9 ở `01-as-is-audit.md`. **Đánh giá:** *Hợp lý.* Xem `09-reports-and-diagrams.md`.

### CF-14. Vẽ lại Use Case Diagram bằng tay thành 1 sơ đồ tổng
- **Thực tế:** sơ đồ sinh bằng script (`usecases.py`), 9 trang; trang Overview chỉ có package, không có use case.
- **Đánh giá:** *Hợp lý về mục tiêu (1 sơ đồ tổng đọc được).* "Bằng tay" là phương tiện, không phải mục tiêu — tiêu chí thật là **bố cục rõ, đúng UML**. 49 UC trên 1 trang vẫn đọc được nếu: actor gom theo vai, UC gom trong 7 package con trong system boundary, không vẽ include/extend ở sơ đồ tổng.

### CF-15. Thiết kế lại Database Diagram
- **Đánh giá:** *Hợp lý một phần* — Physical ERD đã sinh từ code (đúng), nhưng quá dày; cần tách theo bounded context và thêm thực thể mới (OrgUnit, onboarding mở rộng). Xem `07-system-architecture-and-data.md`.

### CF-16. Hoàn thiện Conceptual Model với đủ thực thể nghiệp vụ và quan hệ
- **Đánh giá:** *Hợp lý* (C12).

### CF-17. System Architecture Diagram sai, cần thiết kế lại
- **Thực tế:** D-12 (component diagram trong R4 §1.1) khá khớp code; **Deployment diagram** lệch thực tế (C7). Cả hai không theo C4 nên người đọc lẫn giữa "kiến trúc ArchTime" và "kiến trúc repo được phân tích".
- **Đánh giá:** *Hợp lý.* Đề xuất C4 Level 1 (Context) + Level 2 (Container) + Deployment thật (Vercel/Render/Atlas) + phương án worker.

### CF-18. Từ "bowl/bown" có thể chỉ một đơn vị tổ chức
- **Thực tế:** tìm toàn bộ repo, docs, report — **không có bằng chứng** (chỉ khớp nhiễu nhị phân trong PDF/zip).
- **Đánh giá:** **[UNKNOWN / Needs Confirmation]**. Không suy đoán. Mô hình đề xuất dùng thực thể trung tính `OrgUnit` có trường `type` tự do để chứa bất kỳ tên gọi nào hội đồng/PO xác nhận sau.

## 4. Nguyên nhân gốc (Root causes)

| RC | Nguyên nhân gốc | Dẫn tới góp ý |
|---|---|---|
| RC-1 | **Định vị sản phẩm** xuất phát từ nghiên cứu (architecture recovery) rồi mở rộng nhiều tính năng (17 FE) mà không có một "câu chuyện người dùng doanh nghiệp" xuyên suốt | CF-05, CF-06, CF-09 |
| RC-2 | **Pipeline extraction tối ưu cho chỉ số nghiên cứu** (MoJoFM, 8–15 component) chứ không cho khả năng diễn giải; không có view folder trên UI dù paper khuyến nghị | CF-02, CF-03, CF-04 |
| RC-3 | **Thuật ngữ vai trò quá tải**: `developer-analyst` = User và = Member; Maintainer (OSS) vs PM; "Workspace" hai nghĩa; Newcomer chỉ có trong sơ đồ | CF-01, CF-05, CF-11 |
| RC-4 | **IA hướng tính năng, không hướng ngữ cảnh**: menu Analyze/Maintain chung; mỗi trang tự chọn project | CF-07, CF-11 |
| RC-5 | **Sơ đồ sinh tự động từ code** (đúng chi tiết nhưng không truyền tải được ý tổng thể, không theo C4/Scrum Guide) và cập nhật không đồng bộ (Deployment, Process) | CF-13, CF-14, CF-15, CF-16, CF-17 |
| RC-6 | **Quy trình build report** (`_tools/build.py`) không chèn trường PAGE trừ R3 | CF-12 |
| RC-7 | **Kiến trúc vận hành tối giản** (một process, free tier) phù hợp prototype nhưng không chịu được repo lớn | K16, demo DS-06a/DS-07a chỉ pass local |

## Bảng truy vết (Traceability) — một dòng mỗi góp ý

| ID | Feedback | Current implementation | Evidence | Root cause | Proposed solution | Affected features | Affected reports | Research impact | Priority | Effort (pd) | Acceptance criteria |
|---|---|---|---|---|---|---|---|---|---|---|---|
| CF-01 | Maintainer → Project Manager | Role id `project-maintainer`, nhãn "Maintainer" | `ProjectMember.ts:2`, `role-labels.ts` | RC-3 | Đổi nhãn UI/report "Project Manager (PM)", giữ id DB | Team, Maintain menu, mời thành viên | R1, R3, R4, R6, R7, Use Case | Không | P0 | 1.5 | Không còn chữ "Maintainer" trên UI/report (trừ ghi chú id); test FE nhãn pass |
| CF-02 | Visualization mơ hồ | Map Louvain + role theo thư mục, không nhãn loại view | `cluster.ts`, `naming.ts`, `scene.ts` | RC-2 | Header view (loại · nguồn · độ tin cậy) + phát hiện kiểu kiến trúc có confidence | Architecture Map, Workspace, Report | R3 (UC-13), R4 §3.3, R6 | Không nếu chỉ thêm lớp trình bày | P0 | 4 | Mỗi view hiển thị loại view, nguồn (mined/folder/edited), confidence; kiểu kiến trúc "Unknown" khi dưới ngưỡng |
| CF-03 | Không khớp kiến trúc thật | Clustering ép 8–15; folder depth-2 tốt hơn (paper) | paper `tab:robust`, §Implications | RC-2 | Folder view mặc định + Component view là "đề xuất"; so sánh song song | Architecture Map | R3, R4, R7, RCR (bổ sung kết quả depth-2) | Có — phải ghi rõ sản phẩm ≠ cấu hình đánh giá | P0 | 3 | Toggle Folder/Component; mặc định Folder khi confidence thấp; RCR nêu kết quả depth-2 |
| CF-04 | Repo demo phù hợp + fallback | Tiêu chí có trong docs; demo dùng Java | `docs/repo-selection.md`, K16 | RC-2, RC-7 | Bộ repo demo chuẩn + "suitability check" trước khi mine | Register project, Mining | R5, R6, demo script | Không | P0 | 2 | Check báo ngôn ngữ/kiểu module/số file; demo 3 repo pass trên staging |
| CF-05 | Org enterprise (Admin, đơn vị, team, PM nhiều project, thêm nhân viên, mời Newcomer) | Org phẳng owner/member; mời người đã có tài khoản | `OrganizationModel.ts`, `OrganizationUseCases.ts:189` | RC-1, RC-3 | Org Admin role, mời tạo tài khoản pending, OrgUnit tùy chọn, PM gán bởi Admin; không quản lý quyền GitHub | Organization, Team, Invite | R1, R3, R4 (ERD), R7 | Không | P1 | 12 | Admin tạo/mời nhân viên chưa có tài khoản; gán PM cho ≥2 project; Member không thấy project ngoài phạm vi |
| CF-06 | Xem lại org/role/permission/billing/user mgmt | RBAC 3 tầng + billing space | `ProjectAccessPolicy.ts`, `billing.ts` | RC-1 | RBAC matrix mới (`04-…`), billing giữ seat-based org | Toàn bộ | R3 §2-3, R4 §1.3 | Không | P1 | (gộp CF-05) | Ma trận RBAC được test tự động theo từng ô |
| CF-07 | Compare kiến trúc giữa phiên bản | Có component matching nhưng UI dẫn bằng file diff, chọn commit | `matching.ts`, `Compare.tsx` | RC-4 | Compare theo release/tag, component diff trước | Compare | R3 UC-11, R4, R6 | Không (dùng `matchComponents` đã đánh giá ở RQ1-B) | P0 | 3 | Mặc định chọn 2 tag; hiển thị số kept/renamed/split/merged/added/removed; file diff là drill-down |
| CF-08 | Sprint/Task dependency/Critical Path | Import Jira, không dependency | `TaskModels.ts` | RC-1 | Import "blocks" link, hiển thị blocked chain; CPM = Future Work | Tasks & Sprints | R2 (không), R3 UC-37 | Không | P2 | 4 | Task có danh sách blocks/blockedBy từ Jira; hiển thị chuỗi; không có màn hình lập lịch |
| CF-09 | Learning Path → onboarding theo project do PM đặt | Path có component/commit/adr/question, giao, tiến độ | `OnboardingPathModel.ts`, `OnboardingPath.ts:3` | RC-1 | Đổi tên "Onboarding Plan"; thêm step doc/checklist/task, ngưỡng đạt, PM duyệt | Learning, Onboarding progress | R1, R3 (UC-32..34, WF-05), R4, R6 | Không (RQ3 đã là Future Work) | P1 | 8 | PM tạo plan có ≥1 step mỗi loại; newcomer nộp; PM duyệt; tiến độ hiển thị ở org |
| CF-10 | Component Diagram import/edit/drag-drop/template | Form edit + export JSON | `ComponentDiagram.tsx:123` | RC-2 | Import JSON, "Generate from mined/folder view", 5 template, kéo node lưu vị trí | Component Diagram, Conformance | R3 UC-17, R4 | Không | P1 | 6 | Round-trip JSON; tạo từ template trong <1 phút; conformance chạy được trên diagram từ template |
| CF-11 | UX 2–3 project | Chọn project theo trang | `managed-access.ts:13` | RC-4 | Project switcher toàn cục + badge role + E2E | Toàn FE | R6 | Không | P0 | 3 | Test E2E: user PM@A, Member@B, Newcomer@C thấy đúng menu/quyền khi chuyển |
| CF-12 | Số trang | Chỉ R3 có | XML footer | RC-6 | Thêm PAGE field ở footer mọi report (sửa build) | — | R1–R7, RCR | Không | P0 | 0.5 | Mọi .docx có số trang, mục lục cập nhật |
| CF-13 | Process Diagram/Scrum sai | Thiếu PO/SM, "stand-up", backlog FE-01…13 | `10_Project_Process.drawio`, R2 | RC-5 | Vẽ lại theo Scrum Guide 2020 | — | R2, R7 | Không | P0 | 1.5 | Sơ đồ có 3 accountability, 5 event, 3 artifact + commitment |
| CF-14 | Use Case tổng vẽ tay | 9 trang sinh script | `2_Use_Case_Diagram.drawio` | RC-5 | 1 sơ đồ tổng (package + UC chính) + giữ trang chi tiết | — | R3 §4.2, R7 | Không | P0 | 2 | 1 trang A4 ngang đọc được, đúng UML, đồng bộ actor mới |
| CF-15 | Database Diagram | Physical ERD sinh từ code, rất dày | `4_ERD*.drawio` | RC-5 | Tách theo context; thêm thực thể mới | — | R4 §2 | Không | P1 | 2 | Mỗi trang ≤ 12 collection; khớp model |
| CF-16 | Conceptual Model đầy đủ | Thiếu membership/assignment/notification… | `4_ERD_Conceptual.drawio` | RC-5 | Vẽ lại (`07-…`) | — | R4 §2.1, R7 | Không | P0 | 1.5 | Mọi thực thể nghiệp vụ trong model có mặt; quan hệ có bội số |
| CF-17 | System Architecture sai | D-12 gần đúng; Deployment lệch | `5_System_Architecture.drawio` | RC-5, RC-7 | C4 L1/L2 + Deployment thật (+ To-Be worker) | — | R4 §1.1-1.2, R7 | Không | P0 | 2 | Có Vercel/Render/Atlas/payOS/Jira; tách rõ 3 loại "kiến trúc" |
| CF-18 | "bowl/bown" | Không có bằng chứng | grep toàn bộ | — | `OrgUnit.type` trung tính; chờ PO xác nhận | Org | — | Không | — | 0 | PO xác nhận thuật ngữ bằng văn bản |
