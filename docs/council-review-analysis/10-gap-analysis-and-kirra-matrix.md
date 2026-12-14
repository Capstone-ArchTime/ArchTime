# 10 — Gap Analysis As-Is vs To-Be và ma trận Keep/Improve/Replace/Remove/Add (mục 17, 18)

## 17. As-Is vs To-Be

| Khu vực | As-Is (bằng chứng) | To-Be (Option B) | Gap | Mức gap |
|---|---|---|---|---|
| Vai trò | User/SysAdmin; Org owner/member; Project maintainer/member | Platform Admin; Org Owner/**Admin**/Member; **PM**/Member; Newcomer = trạng thái | Org Admin; nhãn | Trung bình |
| Org hierarchy | Org → Project phẳng | Org → OrgUnit (tùy chọn) → Project | OrgUnit | Trung bình |
| Thêm nhân viên | Chỉ mời người đã có tài khoản (`OrganizationUseCases.ts:189`) | Mời email tạo tài khoản pending | Luồng kích hoạt | Trung bình |
| PM nhiều project | Đã được ở mức dữ liệu | + Admin gán PM, view "My projects" | UX + endpoint gán | Nhỏ |
| UX đa project | Chọn project theo trang | Switcher toàn cục + badge role | FE | Nhỏ–TB |
| Extraction | Clustering 8–15 + nhãn | + Folder view + pattern có confidence + suitability check | Lớp trình bày | Trung bình |
| Visualization | 1 loại map | 4 view + header ngữ nghĩa | FE + 1 endpoint | Trung bình |
| Component Diagram | Form + export JSON | + import, generate, template, kéo node, export Mermaid/C4 | FE + schema nhỏ | Trung bình |
| Compare | Commit-commit, file trước | Version-version, component trước | FE chủ yếu | Nhỏ–TB |
| Onboarding | Path 4 step kind, quiz, giao, tiến độ | Plan 7 step kind, ngưỡng, nộp/duyệt, task đầu tiên | Mở rộng schema + UI | Trung bình |
| Mentor | Grounded, citation, labels | + chế độ onboarding không lộ quiz (cờ) | Prompt + test | Nhỏ |
| Tasks | Jira import, link commit | + blocked chain (P2) | Import link | Nhỏ |
| Billing | Space, seat, credit, payOS/MoMo/VNPay | Giữ; Org Admin không billing | Quyền | Nhỏ |
| Mining runtime | In-process (K16) | Worker tách + queue DB | Hạ tầng | **Lớn** |
| Audit | Org/admin | + project membership, onboarding, diagram | Enum + call | Nhỏ |
| K17 | 500 | 400 | Validate | Rất nhỏ |
| Report | Thiếu trang, Scrum sai, overclaim RQ1-A, RQ lệch paper | Sửa đủ | Tài liệu | Trung bình |
| Sơ đồ | Sinh tự động, Deployment lệch | C4 + Deployment thật + Use Case tổng + Conceptual đủ | Vẽ lại | Trung bình |
| Nghiên cứu | Kết quả đã công bố | Giữ + bản đóng băng + trình bày cân bằng | Tài liệu + tag | Nhỏ |

## 18. Ma trận Keep / Improve / Replace / Remove / Add

| Hạng mục | Quyết định | Lý do |
|---|---|---|
| `ProjectAccessPolicy` (điểm quyết định quyền duy nhất) | **Keep** | Thiết kế tốt, test được; chỉ mở rộng nhánh Org Admin |
| Role id trong DB (`project-maintainer`, `developer-analyst`) | **Keep** | Tránh migration rủi ro; đổi nhãn |
| Nhãn "Maintainer", "Workspace" (nghĩa project), "System Administrator" | **Replace** (nhãn) | RC-3 |
| Org owner/member | **Improve** (+admin) | CF-05 |
| OrgUnit | **Add** (tùy chọn, không quyền) | CF-05, giữ phạm vi |
| Team như thực thể riêng | **Không thêm** | Team = thành viên project |
| Mời tạo tài khoản pending | **Add** | CF-05 |
| Mining pipeline (extractor, clustering, anchoring, matching) | **Keep** (đóng băng cho nghiên cứu) | Đã đánh giá |
| Range 8–15 component trong sản phẩm | **Improve sau** (chỉ sau khi tách bản đóng băng; có thể bỏ ép range, để Folder view gánh khả năng đọc) | C3 |
| `baseline.ts` folder grouping | **Add vào UI** (Folder view) | Paper khuyến nghị |
| Pattern detection | **Add** (có ngưỡng, nhãn gợi ý) | CF-02 |
| Suitability check | **Add** | CF-04, K16 |
| Extractor regex đa ngôn ngữ | **Keep**, gắn nhãn experimental | Chưa đánh giá |
| Alias resolution | **Add sau** (Future/P2, cần đánh giá lại) | Tác động nghiên cứu |
| Architecture Map UI (SVG, layout, minimap, quality panel) | **Keep + Improve** (header, toggle) | Đã tốt |
| Component Diagram form | **Improve** (import/generate/template/kéo node) | CF-10 |
| Trình vẽ kéo-thả đầy đủ | **Không làm** | Scope creep |
| Compare file-level | **Keep** như drill-down | Hữu ích khi điều tra |
| Compare mặc định | **Replace** bằng version-level component diff | CF-07 |
| Learning Path (tên) | **Replace** → Onboarding Plan | CF-09 |
| OnboardingPath/Assignment (cấu trúc) | **Keep + Improve** | 70% đã có |
| LMS (khóa học, chứng chỉ) | **Không làm** | Scope creep |
| AI Mentor | **Keep** + cờ onboarding | Đã đánh giá RQ2 |
| Jira import/sync | **Keep** | Integrate, không clone |
| Sprint planning / CPM | **Không làm** (blocked chain P2, CPM Future) | Scrum không dùng; thiếu dữ liệu |
| Billing (space, seat, credit, gateways) | **Keep** | Hoàn thiện nhất |
| MoMo/VNPay trên staging | **Needs Confirmation** (ẩn nếu không có sandbox) | Rủi ro demo |
| In-process mining queue | **Replace** bằng worker + DB queue | K16 |
| Timers trong API | **Move** sang worker | Một nơi chạy nền |
| Snapshot lưu full graph mỗi commit | **Improve sau** (P2) | Lưu trữ |
| Audit | **Improve** | I4 |
| `render.yaml` (IaC) | **Add** (cần PO duyệt) | Tái lập deploy |
| `docs/extractor-evaluation-report.md` lỗi thời | **Improve** (cập nhật trỏ tới kết quả paper) | C4 |
| Sơ đồ sinh tự động | **Keep** cho chi tiết; **Add** sơ đồ tổng vẽ tay (Use Case, C4, Process, Conceptual) | CF-13..17 |
