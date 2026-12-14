# Bối cảnh dự án (cho cả hai agent)

| Hạng mục | Giá trị (xác minh 13/12/2026) |
|---|---|
| Dự án | ArchTime, SEP490 capstone, nhóm FA26SE279 |
| Hướng sản phẩm | B2B-first SaaS: khôi phục kiến trúc từ lịch sử Git → trực quan hóa → onboarding theo task thật → đóng góp đầu tiên được duyệt; quản lý tổ chức; task dependency + Critical Path |
| Nhóm | 4 thành viên; 1 lập trình viên chính (MD, giả định 5 pd/tuần) + 3 thành viên hỗ trợ (giả định 2,5 pd/tuần mỗi người; **chưa xác nhận**) |
| Thời hạn | 4–5 tuần: W1 14–20/12/2026 … W5 11–17/01/2027 (ngày bảo vệ chưa xác nhận, Q-09) |
| Backend | Node/Express TypeScript, 4 lớp (`domain`, `application`, `infrastructure`, `presentation`), `container.ts` |
| Database | MongoDB Atlas (Mongoose). Replica set nên dùng được transaction |
| Frontend | React 19 SPA, Vite, antd 6, Tailwind 4, react-router 7, layout SVG tự viết (không dùng thư viện graph) |
| Hạ tầng | Vercel (web), Render (API). Gói sau nâng cấp: **UNKNOWN**, cần PO xác minh ([../design-finalization/15-system-architecture-and-mining-worker.md](../design-finalization/15-system-architecture-and-mining-worker.md) §0) |
| Nhánh | `Develop` (nhánh chính). Local `Develop` = `origin/Develop` = `a5cbe9c` (PO pull 13/12/2026). Tag: `council-1.1`, `eval-frozen-v1` → `0c5e1f8` (tạo local 13/12/2026, chưa push) |
| Thay đổi chưa commit (không thuộc agent) | 3 file staged `BE/rq1-results.failed-run-2026-11-24/*` |
| Nghiên cứu | Phương pháp đóng băng `ARCHTIME_METHOD=v1`, commit `0c5e1f8`; paper `Document/Paper/lncs/archtime_lncs.tex` (3 `\todo` còn lại). Tag duy nhất: `council-1.1` |
| Tài liệu thiết kế | [../design-finalization/](../design-finalization/README.md) (00–28); phân tích hội đồng [../council-review-analysis/](../council-review-analysis/) (chỉ đọc) |
| Ràng buộc giai đoạn hiện tại | **Chưa triển khai production code**, chưa migration, chưa đổi hạ tầng, chưa commit/push, không gọi API trả phí, không đổi dữ liệu người dùng |
