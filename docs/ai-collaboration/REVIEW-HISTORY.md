# Lịch sử review của Codex

Mọi lần gọi model đều được ghi, kể cả lần thất bại. Log thô nằm ở `%TEMP%\archtime-ai\<TaskId>` (ngoài repo). Chỉ bản đã làm sạch mới được đưa vào `responses/`.

| # | Ngày | Task | Chế độ | Model | Cách gọi | Kết quả | Ghi chú |
|---|---|---|---|---|---|---|---|
| 1 | 13/12/2026 | COLLAB-TEST (Codex review lần 1) | DESIGN | `gpt-5.5` (mặc định của CLI) | `codex exec --sandbox read-only` trực tiếp | **Thất bại**: model không được hỗ trợ với tài khoản ChatGPT | Không có phản hồi; không tự đổi model, báo PO |
| 2 | 13/12/2026 | COLLAB-TEST (Codex review lần 1) | DESIGN | `gpt-6.3-astra` | `codex exec --sandbox read-only -m gpt-6.3-astra -o <file>` trực tiếp | Thành công: 10 phát hiện (6 Critical, 4 High), verdict **CONDITIONAL APPROVAL** | Claude kiểm chứng cả 10; phần tóm tắt nằm trong [reviews/DESIGN-FINALIZATION-REVIEW.md](reviews/DESIGN-FINALIZATION-REVIEW.md). Bản phản hồi thô không đưa vào repo (chạy trước khi có script làm sạch) |
| 3 | 13/12/2026 | DF-20261213-01 (cycle 1) | DESIGN | `gpt-6.3-astra` | `scripts/ai/invoke-codex-review.ps1 -Publish` | Thành công, 346 s, exit 0, 0 redaction: 3 RESOLVED / 7 PARTIALLY (F-01…F-10), 13 phát hiện mới N-01…N-13, **CONDITIONAL APPROVAL** | Lần gọi 1/2. [responses/DF-20261213-01-cycle1.md](responses/DF-20261213-01-cycle1.md) |
| 4 | 13/12/2026 | DF-20261213-01 (cycle 2) | DESIGN | `gpt-6.3-astra` | script `-Publish` | Thành công, 102 s, exit 0, 0 redaction: 7 FIXED / 7 PARTIALLY, 5 vấn đề mới R-01…R-05, **CONDITIONAL APPROVAL** | Lần gọi 2/2 (hết hạn mức). [responses/DF-20261213-01-cycle2.md](responses/DF-20261213-01-cycle2.md). Sửa sau cycle 2 chưa được review lại |

Các lần chạy `-DryRun` và kiểm tra guard (SELFTEST-01, các test nested/sandbox/auth/cycle) **không** gọi model nên không được tính.
