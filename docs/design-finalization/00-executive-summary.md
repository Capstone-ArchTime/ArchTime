# 00 — Executive Summary

> ArchTime · SEP490 · nhóm FA26SE279 · 13/12/2026. Bộ tài liệu này chốt thiết kế nghiệp vụ và kỹ thuật sau phản hồi hội đồng ([../council-review-analysis/](../council-review-analysis/README.md), không bị sửa). **Chưa triển khai code sản phẩm.** Tên đề tài, tên paper và kết quả nghiên cứu giữ nguyên.

## 1. Định vị
ArchTime khôi phục quá trình tiến hóa kiến trúc từ lịch sử Git và dùng nó để **onboard người mới theo project và theo task thật**. Trục tích hợp: **task → component (đã ghim) → onboarding plan (đã ghim) → first contribution → review**. Câu chuyện demo dogfooding: onboard người mới vào chính repo ArchTime với task "Implement VNPay Refund" ([25](25-demo-and-defense-plan.md)).

## 2. Những gì đã chốt trong thiết kế (PO đã xác nhận các Q liên quan ngày 13/12/2026, xem 27)

| Vùng | Quyết định | Tài liệu |
|---|---|---|
| Tổ chức | Owner / Admin / Member; mời nhân viên chưa có tài khoản; Dept/Team chỉ để nhóm người (P2, không cấp quyền) | 03 |
| Phân quyền | Tách quyền quản trị org khỏi quyền nội dung; Admin không tự cấp quyền, không tự làm PM; Platform Admin chỉ thấy metadata | 04 |
| Kiến trúc | Folder lens làm điểm vào; header ghi lens/commit/version/method; mapping append-only + pin, nên task/plan/quiz/compare cũ không bị đổi khi generate lại hay mine lại | 06, 07, 14 §3 |
| Evolution | So sánh theo Architecture Version (snapshot + mapping cố định) | 09 |
| Onboarding | Plan có version; mọi thao tác ghim version; migrate có preview; metric TTFS/TWR/TTFAC/AOD/review cycles (không tuyên bố cải thiện) | 10 |
| Task | Native + Jira import một chiều, **tách theo nguồn** (`source`, `sourceConnectionId`); Jira sở hữu trường của nó | 12 |
| CPM | FS dependency, tính khi đọc; task cancelled rời đồ thị hoạt động, không tự nối lại (Q-12); đồ thị lưu luôn là DAG; `graphRevision` CAS trong một transaction; schedule cũ không ghi đè schedule mới | 13 |
| Worker | Lease + `leaseToken` + `fencingToken`, mọi lệnh ghi được fence; concurrency 1; K16 = MITIGATED, chưa xác minh trên hạ tầng | 15 |
| Nghiên cứu | Freeze `0c5e1f8` (tag cần PO), tách số liệu định trước và post hoc, công bố Folder depth 2 cao hơn, sổ mâu thuẫn RI-01…04 | 19 |

## 3. Bằng chứng đã chạy
- Test backend hiện có: **1021/1021 pass** (bản export `origin/Develop` a5cbe9c, local cô lập).
- Prototype CPM revision 2.1: **37/37 test pass** (Node v24.18.0); 10.000 task / 29.970 cạnh mất 73–112 ms, chuỗi sâu 10.000 task ~50 ms ([prototypes/critical-path](prototypes/critical-path/README.md)).
- Review độc lập bằng Codex: [../ai-collaboration/reviews/DESIGN-FINALIZATION-REVIEW.md](../ai-collaboration/reviews/DESIGN-FINALIZATION-REVIEW.md).

## 4. Phạm vi

| Gói | Nội dung | Không có |
|---|---|---|
| **4 tuần** (đến RC 08/01/2027) | Freeze nghiên cứu, org essentials + chống leo thang, cô lập multi-project, Explorer + Folder lens, bất biến kiến trúc, compare theo version, onboarding có version, task native + First Contribution, mining reliability; CPM chỉ là **stretch** (checkpoint 25/12) | Realtime, editor canvas, Dept/Team, quiz scoring, metric dashboard, access-request workflow, Mentor theo task (cắt mặc định) |
| **5 tuần** (đến RC 15/01/2027) | Tất cả của 4 tuần + CPM-core + SSE theo project + My Tasks + quiz scoring (phương án A) | Editor canvas (muốn có thì phải bỏ A), Dept/Team, impact notifications |

Năng lực: MD 5 pd/tuần, ba thành viên còn lại mỗi người 2,5 pd/tuần (**ASSUMPTION**, Q-15); cả hai gói dùng ~99 % năng lực, nên thứ tự cắt đã định sẵn ([26](26-risks-and-fallbacks.md)).

## 5. Trạng thái
- **Thiết kế: CONDITIONALLY READY.** 6 câu PO bắt buộc đã được trả lời (13/12/2026, [27](27-product-owner-decisions.md)); điều kiện còn lại là các cổng theo epic ([28 §3.1](28-implementation-readiness-review.md)) và phép triển khai.
- **Production: NOT READY.** Chưa có code, migration hay test transaction thật; local `Develop` chậm 7 merge so với origin.
- **Giai đoạn đầu khuyến nghị:** E0 → E1 → E2 → E5 ([28 §4](28-implementation-readiness-review.md)).
