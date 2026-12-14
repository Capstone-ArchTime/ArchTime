# Cộng tác AI: Claude Code ↔ Codex CLI

Thư mục này mô tả cách hai agent AI làm việc trên repository ArchTime dưới quyền quyết định của Product Owner. Mọi báo cáo dành cho người đọc đều viết bằng tiếng Việt.

## Vai trò

| Bên | Vai trò | Không được làm |
|---|---|---|
| **Claude Code** | Agent triển khai chính · technical lead · business analyst · tác giả tài liệu · tích hợp các thay đổi đã được duyệt · kiểm chứng mọi phát hiện của Codex | Tự commit/push/merge/deploy khi chưa được phép; áp dụng gợi ý của Codex mà không kiểm chứng; đánh dấu đề xuất của chính mình là CONFIRMED |
| **Codex CLI** | Kiến trúc sư độc lập · code reviewer độc lập · kiểm chứng thuật toán · kiểm tra nhất quán nghiên cứu · edge case và hồi quy | Sửa file; gọi Claude hoặc agent khác; đọc credential; audit toàn bộ repo khi không được yêu cầu |
| **Product Owner** | Quyết định nghiệp vụ cuối cùng · duyệt phạm vi · duyệt deploy production · duyệt release và merge | — |

## Luồng chung

```mermaid
flowchart LR
  PO[Product Owner] -->|yêu cầu, phạm vi| C[Claude Code]
  C -->|đề xuất / diff / tài liệu| R{Cần review?<br/>REVIEW-PROTOCOL §2}
  R -- không --> D[Claude hoàn tất]
  R -- có --> X[Codex CLI<br/>read-only]
  X -->|phát hiện| V[Claude kiểm chứng<br/>với code thật]
  V -->|VERIFIED / PARTIAL / REJECTED /<br/>NEEDS BUSINESS DECISION / NEEDS MORE EVIDENCE| D
  D -->|báo cáo + quyết định cần PO| PO
```

## Các file

| File | Nội dung | Ai cập nhật |
|---|---|---|
| [PROJECT-CONTEXT.md](PROJECT-CONTEXT.md) | Bối cảnh dự án, ràng buộc, nhánh, hạ tầng | Claude, khi có thay đổi |
| [DECISIONS.md](DECISIONS.md) | Sổ quyết định của phần cộng tác và các quyết định thiết kế được rút ra từ review | Claude; PO xác nhận |
| [REVIEW-PROTOCOL.md](REVIEW-PROTOCOL.md) | Bốn chế độ, giới hạn review, phân loại phát hiện, quy trình | Claude; PO duyệt |
| [CURRENT-TASK.md](CURRENT-TASK.md) | Task đang làm (id, phạm vi, tiêu chí chấp nhận) | Claude |
| [STATUS.md](STATUS.md) | Trạng thái hiện tại, việc chờ PO, blocker | Claude |
| [REVIEW-HISTORY.md](REVIEW-HISTORY.md) | Nhật ký mọi lần gọi Codex (kể cả lần thất bại) | Claude |
| `tasks/` | Đặc tả từng task review (`<TaskId>.md`), dùng làm `-PromptFile` | Claude |
| `reviews/` | Báo cáo cross-review đã tổng hợp (Claude viết) | Claude |
| `responses/` | Phản hồi Codex **đã làm sạch** (sanitized), không bao giờ là log thô | script `-Publish` |
| `handoffs/` | Ghi chú bàn giao giữa các phiên làm việc | Claude |

## Lệnh

```powershell
# Một lần review read-only (log tạm ở %TEMP%\archtime-ai\<TaskId>, không nằm trong repo)
.\scripts\ai\invoke-codex-review.ps1 -TaskId DF-20261213-01 -Mode design -Cycle 1 `
  -PromptFile docs\ai-collaboration\tasks\DF-20261213-01.md `
  -ContextFiles docs\design-finalization -Publish
# Thử mà không gọi model
.\scripts\ai\invoke-codex-review.ps1 -TaskId X-01 -Prompt "..." -DryRun
```

Lệnh nền đã kiểm chứng trên máy này (13/12/2026): `$null | codex exec --sandbox read-only -m gpt-6.3-astra -o <file> "<prompt>"`. Model mặc định của CLI (`gpt-5.5`) **không** dùng được với tài khoản ChatGPT; nếu model đã chọn cũng hỏng thì script báo lỗi kèm danh sách model có sẵn và **không tự đổi model**.

Không có cấu hình toàn cục nào bị thay đổi (`~/.codex/config.toml` giữ nguyên).
