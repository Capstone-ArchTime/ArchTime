# Task hiện tại

| Trường | Giá trị |
|---|---|
| Task ID | DF-20261213-01 |
| Tên | Business & Technical Design Finalization: hoàn tất tài liệu + review độc lập cuối |
| Chế độ | DESIGN MODE |
| Người giao | Product Owner (13/12/2026) |
| Phạm vi | `docs/design-finalization/` (00–28, README, PROGRESS, prototype CPM), `docs/ai-collaboration/` |
| Ngoài phạm vi | Code sản phẩm, migration, deploy, report/paper/diagram gốc, commit/push/tag |
| Giới hạn review | Tối đa **2** lần gọi Codex cho yêu cầu này |
| Đặc tả review | [tasks/DF-20261213-01.md](tasks/DF-20261213-01.md) |

## Tiêu chí chấp nhận
1. Đủ tài liệu 00–28 + README + PROGRESS; nhãn quyết định đúng quy ước, không có đề xuất nào tự gán CONFIRMED.
2. Prototype CPM áp dụng Q-12, validate đủ các trường hợp, mô phỏng concurrency; kết quả test là số chạy thật.
3. Mười quyết định của PO (Q-12, validation CPM, `graphRevision`, cô lập Jira/native, RBAC org, versioning bất biến, fencing worker, ghim onboarding, metric, toàn vẹn nghiên cứu) đã được phản ánh.
4. Có một review độc lập của Codex trên file đã cập nhật; mọi phát hiện được Claude kiểm chứng và phân loại; báo cáo tại `reviews/DESIGN-FINALIZATION-REVIEW.md`.
5. Không có thay đổi nào ngoài `docs/`, `scripts/ai/`, `CLAUDE.md`, `AGENTS.md`.
