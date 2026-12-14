# 26 — Risks & Fallbacks

Thang điểm: Khả năng (K) và Tác động (T) từ 1 đến 3; Điểm = K × T. Mọi rủi ro ≥ 6 có người theo dõi và điểm kích hoạt.

| ID | Rủi ro | K | T | Điểm | Giảm thiểu | Fallback / điểm kích hoạt | Theo dõi |
|---|---|---|---|---|---|---|---|
| RISK-01 | Năng lực thật thấp hơn giả định (Q-15) | 3 | 3 | 9 | Ước lượng theo người; checkpoint W2 | Cắt theo thứ tự ở [22 §2.1](22-implementation-backlog.md): E16 → E9 → E6 change review → quiz | MD |
| RISK-02 | Local `Develop` lệch origin và dev làm trên base cũ (đã đồng bộ 13/12; còn rủi ro với máy các thành viên khác) | 1 | 2 | 2 | Điều kiện tiên quyết §1 của [23](23-roadmap-4-weeks.md); CI trên origin | Rebase/merge do người thực hiện, không phải agent | MD |
| RISK-03 | Merge thay đổi extractor/cluster làm sai lệch tái lập nghiên cứu | 2 | 3 | 6 | Tag `eval-frozen-v1` + manifest + RES-01 | Chặn merge v2 tới khi có F1–F3 | C |
| RISK-04 | K16 tái diễn trên hạ tầng 512 MB | 2 | 3 | 6 | Fix #102/#106 trên origin; concurrency 1; benchmark BM-K | Demo dùng project mine sẵn; giới hạn kích thước repo | MD |
| RISK-05 | Migration tách nguồn task làm mất/nhân đôi task | 2 | 3 | 6 | Chạy trên bản sao; đếm trước/sau; TS-ISO-04 | Backup trước bước không quay lại được ([12 §4.1](12-sprint-and-task-management.md)) | MD + D |
| RISK-06 | Leo thang quyền qua đường gián tiếp chưa thấy | 2 | 3 | 6 | BR-ACC-01…11, RB-N01…N30, review Codex chế độ DEVELOPMENT | Tắt tính năng chưa có test (team grant, access request) | MD + D |
| RISK-07 | Mapping append-only/pin làm tăng dung lượng DB (Atlas free) | 2 | 2 | 4 | GC snapshot không có pin; đo dung lượng ở W2 | Giảm số tag mine cho demo | MD |
| RISK-08 | FE Explorer chậm với repo lớn | 2 | 2 | 4 | FE-PERF-01; aggregation > 300 node | Folder lens làm mặc định | B |
| RISK-09 | Transaction MongoDB không chạy trong CI (không có replica set) | 2 | 2 | 4 | Cấu hình replSet trong CI (E17) | Test transaction chạy local và có biên bản | MD |
| RISK-10 | Report/diagram mới không kịp | 2 | 2 | 4 | C dành 4,5 pd; nguồn Mermaid đã có | Ưu tiên CF-13, CF-14, CF-17 | C |
| RISK-11 | Ngày bảo vệ sớm hơn 4 tuần | 1 | 3 | 3 | Mốc M1 và checkpoint W2 đã là bản demo được | Demo đến bước 6 của [25](25-demo-and-defense-plan.md) | PO |
| **RISK-12** | Tách worker khỏi API làm hỏng chức năng khác đang đọc clone (`mining-cache`) | 1 | 3 | 3 | Kiểm tra sơ bộ không thấy tham chiếu ngoài mining ([15](15-system-architecture-and-mining-worker.md)); worker riêng là P1 | Giữ worker trong tiến trình API, concurrency 1 | MD |
| RISK-13 | CPM tính khi đọc chậm với đồ thị lớn | 1 | 2 | 2 | 10k task ~100 ms (prototype); cache theo `graphRevision` | Giới hạn 2.000 task/project | MD |
| RISK-14 | Đề xuất của AI reviewer bị áp dụng mà không kiểm chứng | 2 | 2 | 4 | Phân loại bắt buộc VERIFIED/…/REJECTED kèm bằng chứng ([REVIEW-PROTOCOL](../ai-collaboration/REVIEW-PROTOCOL.md)) | PO duyệt mọi thay đổi | MD |
| RISK-15 | Tuyên bố quá mức về hiệu quả onboarding | 2 | 3 | 6 | Danh sách claim được phép ([19 §5](19-research-protection.md)) | Rà slide trước RC | C |

## Kế hoạch cắt phạm vi (theo thứ tự)
1. E16 Mentor theo task (đã cắt mặc định trong gói 4 tuần).
2. E9 CPM (stretch, chỉ khi đạt checkpoint W2).
3. E6 change review UI (giữ compare cơ bản).
4. Lexical suggestion của E8 (giữ gắn component thủ công).
5. Migrate plan version: giữ ghim, bỏ UI migrate (chỉ có "giao lại").

Không cắt: freeze nghiên cứu, chống leo thang quyền, cô lập dữ liệu, ghim kiến trúc/plan, fencing worker.
