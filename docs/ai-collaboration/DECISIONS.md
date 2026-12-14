# Sổ quyết định

Nhãn: CONFIRMED BY PRODUCT OWNER · RECOMMENDED · ASSUMPTION · NEEDS CONFIRMATION · REJECTED · FUTURE WORK. Quyết định nghiệp vụ đầy đủ nằm ở [../design-finalization/27-product-owner-decisions.md](../design-finalization/27-product-owner-decisions.md).

## A. Cách cộng tác

| ID | Quyết định | Nhãn | Ngày | Nguồn |
|---|---|---|---|---|
| AC-01 | Mô hình vai trò Claude (triển khai, tech lead, BA, tài liệu) / Codex (review độc lập, read-only) / PO (quyết định cuối) | CONFIRMED BY PRODUCT OWNER | 13/12/2026 | Yêu cầu của PO |
| AC-02 | Lệnh Codex: `$null \| codex exec --sandbox read-only -m gpt-6.3-astra -o <file> "<prompt>"`, gói trong `scripts/ai/invoke-codex-review.ps1` | CONFIRMED BY PRODUCT OWNER (lệnh); RECOMMENDED (script) | 13/12/2026 | Test cộng tác: gpt-5.5 lỗi, gpt-6.3-astra chạy được |
| AC-03 | Giới hạn: 0 review cho sửa nhỏ; 1 cho task thường; 2 cho task phức tạp; tối đa tuyệt đối 3 | CONFIRMED BY PRODUCT OWNER | 13/12/2026 | Yêu cầu của PO |
| AC-04 | Log thô ở `%TEMP%\archtime-ai`; chỉ bản sanitized vào repo; không đổi `.gitignore` (không cần) | RECOMMENDED | 13/12/2026 | Đã xem `.gitignore`: `.claude/`, `.codex/` đã được ignore |
| AC-05 | Không đổi `~/.codex/config.toml`; chọn model qua tham số mỗi lần chạy | CONFIRMED BY PRODUCT OWNER | 13/12/2026 | — |

## B. Quyết định thiết kế rút ra từ review Codex lần 1 (13/12/2026)

| ID | Quyết định | Nhãn | Tài liệu |
|---|---|---|---|
| DD-01 | Q-12: task cancelled/done rời đồ thị CPM hoạt động, không tự nối lại, giữ cạnh để audit/khôi phục | CONFIRMED BY PRODUCT OWNER (Q-12, 13/12/2026) | 13 §1.1 |
| DD-02 | Đồ thị đã lưu luôn là DAG; dùng `graphRevision` + transaction làm ranh giới nhất quán; schedule mang `inputGraphRevision` | RECOMMENDED | 13 §4.3, 16 §4 |
| DD-03 | Tách task theo `source` + `sourceConnectionId`; unique `{projectId, source, sourceConnectionId, key}`; `clearImported` chỉ xóa Jira | RECOMMENDED | 12 §4.1 |
| DD-04 | Org Admin không tự cấp quyền nội dung; access request do người duyệt độc lập phê duyệt; team không sinh grant trong capstone | CONFIRMED BY PRODUCT OWNER (Q-02, Q-13, 13/12/2026) | 04 §3.1, 03 §4 |
| DD-05 | Tham chiếu kiến trúc bất biến: mapping append-only, `artifact_pins`, giữ snapshot có pin khi re-mine | RECOMMENDED | 14 §3, 16 §3.19–3.20 |
| DD-06 | Lease + `leaseToken` + `fencingToken` + transaction cho mọi lệnh ghi của worker; concurrency 1 | RECOMMENDED | 15 §2.2 |
| DD-07 | Mọi thao tác assignment đọc `plan_versions` đã ghim; migrate có preview và OCC | RECOMMENDED | 10 §5.1 |
| DD-08 | Tách metric TTFS / TWR / TTFAC / AOD / review cycles; không tuyên bố hiệu quả khi chưa có đối chứng | RECOMMENDED | 10 §6 |
| DD-09 | K16 = "MITIGATED, CHƯA XÁC MINH" cho tới khi có benchmark trên hạ tầng đích | RECOMMENDED | 15 §1 |
| DD-10 | CPM-core (tính khi đọc) là **stretch** của gói 4 tuần, có cut-off W2; SSE thuộc gói 5 tuần | CONFIRMED BY PRODUCT OWNER (Q-04, 13/12/2026) | 13 §6, 23, 24 |
| DD-11 | Đề xuất "CPM tối thiểu bắt buộc trong 4 tuần" của Codex: **không chấp nhận làm mặc định**, vì MD đã dùng ~98 % năng lực (19,5/20 pd) cho các epic P0 của gói 4 tuần ([22](../design-finalization/22-implementation-backlog.md)) | REJECTED (một phần) | 23 |
| DD-12 | Access-request workflow **không** có trong gói 4 tuần; trong 4T chỉ Org Owner hoặc PM (khác người được thêm) mới thêm member | CONFIRMED BY PRODUCT OWNER (Q-14, 13/12/2026) | 04 BR-ACC-03, 22 §2.1 |
| DD-13 | Gói 4 tuần dùng extractor V1 + Folder lens; extractor v2 chỉ xét ở 5 tuần sau freeze (thay khuyến nghị cũ của 06) | CONFIRMED BY PRODUCT OWNER (Q-05, 13/12/2026) | 06 §4, 27 |
| DD-14 | Platform Admin chỉ có `metadata` trên project cá nhân | CONFIRMED BY PRODUCT OWNER (Q-03, 13/12/2026) | 04 §2.1 |
| DD-15 | Tag đóng băng nghiên cứu `eval-frozen-v1` tại `0c5e1f8` (annotated, **local**, chưa push) | CONFIRMED BY PRODUCT OWNER (Q-17, 13/12/2026) | 19 §2 |
