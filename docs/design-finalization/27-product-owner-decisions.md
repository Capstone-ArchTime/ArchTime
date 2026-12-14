# 27 — Product Owner Decisions

> **Cập nhật 13/12/2026:** PO đồng ý đề xuất Q-02, Q-03, Q-12; xác nhận đã pull code (Q-16); các câu còn lại làm theo đề xuất. Q-09 (ngày bảo vệ) chưa có thông tin nên vẫn mở. Nhãn CONFIRMED dưới đây ghi lại quyết định của PO, không phải Claude tự gán.
>
> Ban đầu mọi khuyến nghị là **RECOMMENDED** do Claude đề xuất. Cột "Mặc định nếu chưa trả lời" là hành vi an toàn được dùng để lập kế hoạch.
>
> **Phải trả lời trước W1:** Q-02, Q-03, Q-12, Q-15, Q-16, Q-17: **đã xong** (13/12/2026).

## 1. Bảng tóm tắt

| Q | Chủ đề | Khuyến nghị | Mặc định nếu chưa trả lời | Hạn | Trạng thái |
|---|---|---|---|---|---|
| Q-01 | Tagline sản phẩm | "Understand the architecture. Ship the first contribution." | Giữ tagline cũ | trước report | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-02 | Org Admin tự cấp quyền nội dung | **Không**; access request + người duyệt độc lập | Không cho tự cấp | **trước W1** | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, đồng ý đề xuất) |
| Q-03 | Platform Admin trên project personal | Hạ MAINTAINER → `metadata` | Hạ (an toàn hơn) | **trước W1** | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, đồng ý đề xuất) |
| Q-04 | CPM trong gói 4 tuần | **Stretch** theo checkpoint W2; bắt buộc trong gói 5 tuần | Stretch | 25/12 | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-05 | Extractor cho demo | **4T: V1 + Folder lens**; 5T: cân nhắc v2 sau freeze | V1 | W2 | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-06 | Repo demo | Chính repo ArchTime + task VNPay Refund | như khuyến nghị | W1 | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-07 | Benchmark/đổi hạ tầng trên Render/Atlas | Chỉ local trong 4T; hạ tầng đích khi PO cho phép | Chỉ local | W3 | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-08 | Tên PO/Scrum Master trong report | Nhóm cung cấp; agent không điền | Để trống, dùng vai trò | trước report | **CONFIRMED BY PRODUCT OWNER** (quy trình); tên người vẫn chờ nhóm cung cấp |
| Q-09 | Ngày bảo vệ | — | Lập kế hoạch theo cả 4T và 5T | sớm nhất có thể | NEEDS CONFIRMATION |
| Q-10 | Định giá seat giữa kỳ | `per-segment` | `latest-period` (hành vi hiện tại) | P1 | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-11 | Credit khi nâng cấp giữa tháng | Pro-rata | Giữ hành vi hiện tại | P1-thấp | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-12 | Task cancelled trong CPM | Loại khỏi đồ thị hoạt động, không tự nối lại | như khuyến nghị (prototype đã theo) | **trước W1** | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, đồng ý đề xuất) |
| Q-13 | Team mang quyền project | Hoãn sang P2; chỉ direct grant | Chỉ direct grant | W1 | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-14 | Access request trong 4 tuần | **Không làm trong 4T**: chỉ Owner/PM (≠ người được thêm) thêm member; workflow đầy đủ ở §2.1 của 22 | như khuyến nghị | W1 | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |
| Q-15 | Năng lực và vai trò nhóm | Xác nhận MD 5 pd/tuần, B/C/D 2,5 pd/tuần | ASSUMPTION như trên | **trước W1** | **CONFIRMED BY PRODUCT OWNER** (làm theo đề xuất: dùng giả định này làm cơ sở kế hoạch) |
| Q-16 | Đồng bộ local `Develop` | Nhóm tự pull origin (a5cbe9c) | Agent không pull | **trước W1** | **CONFIRMED BY PRODUCT OWNER** (13/12/2026: PO đã pull; local = origin a5cbe9c) |
| Q-17 | Tag đóng băng nghiên cứu | Tạo `eval-frozen-v1` tại `0c5e1f8` | Chặn merge v2 | **trước W1** | **CONFIRMED BY PRODUCT OWNER** (13/12/2026: tag `eval-frozen-v1` đã tạo **local**, chưa push) |
| Q-18 | Gói 5 tuần chọn phương án nào | Phương án A (CPM + SSE + Personal view) | A | **checkpoint W2 (25/12)** | **CONFIRMED BY PRODUCT OWNER** (13/12/2026, làm theo đề xuất) |

## 2. Chi tiết

### Q-02 — Org Admin có được tự cấp quyền nội dung?
- **Vì sao:** Admin quản lý thành viên; nếu tự thêm mình vào project thì ranh giới "quản trị ≠ nội dung" mất ([04 §3.1](04-rbac-and-access-control.md)).
- **Phương án:** (A) Cho tự cấp, có audit. (B) **Không tự cấp; access request do người duyệt độc lập (Owner hoặc PM hiện tại ≠ người yêu cầu) duyệt.** (C) Chỉ Owner cấp.
- **Ưu/nhược:** A nhanh nhưng là leo thang đặc quyền chỉ cần một người. B an toàn; trong 4T phần "access request" được thực hiện bằng việc Owner/PM thêm thủ công (Q-14), không thêm pd. C đơn giản nhưng Owner là điểm nghẽn.
- **Khuyến nghị:** B. **Tác động:** BR-ACC-01/02/03, RB-N21…N27, E1.

### Q-03 — Platform Admin trên project personal
- **Vì sao:** `ProjectAccessPolicy.ts:68` trả MAINTAINER cho project không thuộc org; không thể tuyên bố cô lập dữ liệu khách hàng.
- **Phương án:** (A) Giữ. (B) **Hạ xuống `metadata`**; hỗ trợ kỹ thuật qua access request có hạn.
- **Khuyến nghị:** B. **Tác động:** sửa 1 nhánh policy + test cũ phụ thuộc (cần kiểm tra số test bị ảnh hưởng khi triển khai); RB-N12.

### Q-04 — CPM trong gói 4 tuần
- **Vì sao:** CF-08 yêu cầu phân tích nghiêm túc; năng lực MD đã 100% ([22 §3](22-implementation-backlog.md)).
- **Phương án:** (A) Bắt buộc, cắt E7 migrate + E6 change review. (B) **Stretch theo checkpoint W2.** (C) Chỉ thiết kế + prototype.
- **Ưu/nhược:** A tăng điểm demo nhưng lấy mất phần onboarding (trục chính). B giữ trục chính, có cơ hội demo. C an toàn nhất nhưng hội đồng đã hỏi.
- **Khuyến nghị:** B (DD-11 ở [DECISIONS](../ai-collaboration/DECISIONS.md) ghi lý do không lấy A). Gói 5 tuần: CPM là P0.

### Q-05 — Extractor cho demo
- **Vì sao:** [06 §4](06-architecture-extraction-design.md) từng khuyến nghị extractor v2 cho demo, nhưng nhánh v2 chưa merge, cần freeze trước và **không** có trong backlog 4T.
- **Phương án:** (A) **V1 + Folder lens (4T).** (B) Merge v2 sau F1–F3, mine lại project demo (~1,5 pd MD + RES-01).
- **Khuyến nghị:** A cho 4T; B chỉ xét ở 5T sau checkpoint W4. Đây là thay đổi so với khuyến nghị cũ của 06, do năng lực.

### Q-12 — Task cancelled trong CPM
- **Vì sao:** chính sách quyết định độ dài dự án. Ví dụ A(5)→B(cancelled)→C(2): theo khuyến nghị dự án dài **5** ngày, không phải 7.
- **Phương án:** (A) **Loại task và các cạnh nối khỏi đồ thị hoạt động, không tự nối, giữ lịch sử.** (B) Tự nối predecessor → successor (có kiểm tra chu trình). (C) PM nối thủ công khi hủy.
- **Ưu/nhược:** A dễ hiểu, không tạo phụ thuộc ngầm; C có thể bị mất ràng buộc. B có thể tạo phụ thuộc không có thật.
- **Khuyến nghị:** A, cảnh báo successor mất predecessor; B và C là FUTURE WORK; impact preview là FUTURE WORK nếu thiếu thời gian. **Tác động:** [13 §1.1](13-critical-path-and-realtime.md), test Q12-1…6.

### Q-13 — Team mang quyền project
- **Phương án:** (A) **Hoãn: Dept/Team chỉ để nhóm người (P2).** (B) Team grant kế thừa trong 4T.
- **Khuyến nghị:** A. Kế thừa quyền mở thêm đường leo thang (tự thêm mình vào team) và không vừa năng lực.

### Q-14 — Access request trong 4 tuần
- **Phương án:** (A) Đầy đủ (UI + thông báo + hết hạn + break-glass), MD 1,5 + B 1 ([22 §2.1](22-implementation-backlog.md)). (B) Tối thiểu: API tạo/duyệt/từ chối + audit, ~1 pd MD. (C) **Không có workflow; chỉ Org Owner hoặc PM hiện tại (khác người được thêm) thêm member qua trang member có sẵn, có audit.**
- **Khuyến nghị:** C cho 4T vì MD đã 100%. Q-02 = B vẫn được bảo đảm: Admin không tự thêm được (BR-ACC-01), muốn có quyền thì nhờ Owner/PM thêm, và việc đó vẫn có người duyệt độc lập (chính người thêm). A là P1 cho gói 5 tuần nếu đổi được với hạng mục khác.

### Q-15 — Năng lực
- Giả định: MD 5 pd/tuần; B, C, D mỗi người 2,5 pd/tuần; C làm nghiên cứu/tài liệu, D làm QA/FE phụ. **Agent không bịa nhân sự**; PO xác nhận vai trò thật. Năng lực thấp hơn → áp dụng cắt phạm vi ở [26](26-risks-and-fallbacks.md).

### Q-16 — Đồng bộ local `Develop`
- Local `5ca793e` chậm 7 merge so với `origin/Develop` `a5cbe9c` (#100–#106: batch insert mining, extractor parse từng file, i18n…). Thiết kế dựa trên origin. Có 3 file `BE/rq1-results.failed-run-2026-11-24/*` đang staged, **không do agent tạo**; nhóm quyết định giữ hay bỏ trước khi pull.

### Q-17 — Tag đóng băng nghiên cứu
- Tạo tag annotated `eval-frozen-v1` tại `0c5e1f8` + manifest SHA-256 ([19 §2](19-research-protection.md)). Agent không tự tạo tag.

### Q-18 — Phương án gói 5 tuần
- Xem so sánh A–F ở [24](24-roadmap-5-weeks.md). Khuyến nghị A; quyết định tại **checkpoint W2 (25/12)**, vì E9/E10a đã tiêu tốn công từ W4 ([24](24-roadmap-5-weeks.md)). Checkpoint W4 chỉ quyết định có bật realtime hay không.

### Q-01, Q-06…Q-11
Giữ nguyên nội dung và khuyến nghị tại tài liệu nguồn: Q-01 [02](02-product-vision-and-scope.md), Q-06 [14](14-task-driven-architecture-onboarding.md), Q-07 [15 §1.3](15-system-architecture-and-mining-worker.md), Q-08 [01 D8](01-decision-review.md), Q-09 [01 D2](01-decision-review.md), Q-10/Q-11 [05](05-subscription-and-billing.md).
