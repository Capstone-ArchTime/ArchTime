# 12 — Backlog ưu tiên, Roadmap, Rủi ro (mục 21, 22, 23)

## 21. Backlog ưu tiên

Mã tham chiếu: CF = góp ý hội đồng (`02-…`), NF = tính năng (`05-…`). Effort = person-day (pd).

### P0 — Trước buổi bảo vệ tiếp theo (≈ Option A, ~32 pd)

| ID | Hạng mục | Nguồn | Effort | Stream | AC tóm tắt |
|---|---|---|---|---|---|
| P0-01 | Số trang mọi report + cập nhật TOC | CF-12 | 0.5 | Docs | Mọi .docx có PAGE field |
| P0-02 | Vẽ lại Project Process + sửa R2 theo Scrum Guide 2020 | CF-13 | 1.5 | Docs | 3 accountability, 5 event, 3 artifact + commitment |
| P0-03 | Use Case tổng 1 trang (vẽ tay) + cập nhật actor | CF-14 | 2 | Docs | Đọc được trên A4/A3, đúng UML |
| P0-04 | Conceptual Model đầy đủ | CF-16 | 1.5 | Docs | Theo `07-…` §14.1 |
| P0-05 | C4 L1/L2 + Deployment thật (As-Is, ghi chú To-Be) | CF-17 | 2 | Docs | Có Vercel/Render/Atlas/payOS/Jira |
| P0-06 | RCR/R7: bổ sung kết quả folder depth-2, thống nhất RQ numbering, hoàn tất `\todo` paper | K, C1, C2 | 2 | Research | Không đổi số; có bảng ánh xạ RQ |
| P0-07 | Đổi nhãn PM / Platform Admin / Project (FE + report) | CF-01, NF-01 | 2 | FE + Docs | Không còn "Maintainer" trên UI |
| P0-08 | Folder view toggle + header view (loại/nguồn/coverage) | CF-02, CF-03, NF-05 (phần 1) | 4 | BE + FE | Toggle chạy trên 3 repo demo; `npm run rq1` không đổi |
| P0-09 | Compare mặc định theo tag, component diff trước | CF-07, NF-07 | 3 | FE | Đếm 7 loại thay đổi hiển thị đầu trang |
| P0-10 | Suitability check sau scan | CF-04, NF-04 | 2 | BE + FE | Nhãn Phù hợp/Hạn chế/Không hỗ trợ |
| P0-11 | Bộ repo demo chuẩn, mine sẵn theo tag trên staging | CF-04 | 2 | Demo | 3 repo TS/ESM pass DS trên staging |
| P0-12 | Giảm rủi ro K16 bằng cấu hình + đo log Render | K16 | 2 | BE/DevOps | Mine repo demo không restart; có log nguyên nhân |
| P0-13 | Project switcher toàn cục + badge role (bản tối thiểu) | CF-11, NF-03 | 3 | FE | E2E 3 project pass |
| P0-14 | Fix K17 + audit project membership | NF-13 | 1 | BE | role sai → 400 |
| P0-15 | Đổi tên Learning Path → Onboarding Plan (nhãn) | CF-09 | 0.5 | FE | — |
| P0-16 | Cập nhật R3/R4/R6 theo các thay đổi P0 | — | 3 | Docs | Truy vết UC ↔ màn hình |

### P1 — Hoàn thiện Option B (~46 pd)

| ID | Hạng mục | Nguồn | Effort | Stream |
|---|---|---|---|---|
| P1-01 | Org Admin role + `requireOrgAdmin` + test ma trận RBAC | CF-05, NF-02 | 5 | BE |
| P1-02 | Mời nhân viên chưa có tài khoản (pending account, kích hoạt) | CF-05, NF-02 | 4 | BE + FE |
| P1-03 | Admin gán/bỏ PM, BR-PRJ-1 | CF-05 | 2 | BE + FE |
| P1-04 | OrgUnit tùy chọn + lọc báo cáo | CF-05, NF-10 | 4 | BE + FE |
| P1-05 | Onboarding Plan mở rộng (doc/checklist/task, ngưỡng, nộp/duyệt) | CF-09, NF-08 | 8 | BE + FE |
| P1-06 | Mentor chế độ onboarding (cờ) + test | H3, NF-09 | 2 | BE |
| P1-07 | Component Diagram: import JSON, generate từ folder/mined, 5 template, kéo node, export Mermaid/C4 | CF-10, NF-06 | 6 | FE + BE |
| P1-08 | Pattern detection có confidence (ngưỡng hiệu chỉnh trên dev set) | CF-02, NF-05 (phần 2) | 4 | BE + FE |
| P1-09 | Mining worker tách (DB queue, lease, Render background worker) | K16, NF-11 | 7 | BE/DevOps |
| P1-10 | Bản đánh giá đóng băng (tag, `--frozen`, CI kiểm recovery.csv) | K3 | 1 | Research |
| P1-11 | Cập nhật report/sơ đồ theo P1 (R3, R4 ERD, R5 test, R6, R7) | CF-15 | 3 | Docs |

### P2 — Sau bảo vệ / nếu dư thời gian (~20 pd)
Blocked chain từ Jira (NF-12, 4); hạn mức credit theo project (3); import Mermaid (3); lưu graph đầy đủ chỉ ở milestone (5); đánh giá extractor held-out 2 người không AI (5).

### Future Work (không làm trong đồ án)
SSO/SCIM; quyền kế thừa theo OrgUnit; CPM/sprint planning; trình vẽ đầy đủ; assessment engine; tree-sitter đa ngôn ngữ + alias resolution + đánh giá lại RQ; nhận dạng microservices; RQ3 user study onboarding; invoice/VAT.

## 22. Roadmap

### 22.1 Giả định
- 4 thành viên; mỗi người ~4 pd/tuần dành cho đồ án (còn học phần khác) → **~16 pd/tuần** cả nhóm. **[GIẢ ĐỊNH — cần PO xác nhận]**
- Có trợ giúp AI coding; ước lượng đã tính review + test.
- Ngày bảo vệ tiếp theo: **[UNKNOWN]** → roadmap tính theo tuần tương đối T1, T2…
- Không có thay đổi lớn về yêu cầu trong lúc làm.

### 22.2 Lịch

```mermaid
gantt
  title Roadmap Option B (tuần tương đối)
  dateFormat  X
  axisFormat  T%s
  section P0 Docs
  Số trang, Scrum, Use Case, Conceptual, C4     :d1, 0, 1
  RCR/R7/paper (depth-2, RQ, todo)              :d2, 0, 1
  Cập nhật R3/R4/R6 theo P0                     :d3, 1, 2
  section P0 Product
  Nhãn + switcher                               :p1, 0, 1
  Folder view + header                          :p2, 0, 1
  Compare theo version                          :p3, 1, 2
  Suitability + repo demo + K16 cấu hình        :p4, 0, 2
  section P1
  Org Admin + mời pending + gán PM              :b1, 2, 4
  Onboarding Plan mở rộng + mentor cờ           :b2, 2, 4
  Diagram import/template + pattern             :b3, 2, 4
  Mining worker                                 :b4, 2, 4
  OrgUnit                                       :b5, 4, 5
  Report/sơ đồ P1 + test hồi quy + demo rehearsal :b6, 4, 5
```

- **P0 ≈ 2 tuần** (32 pd / 16 pd/tuần). **P1 ≈ 3 tuần** (46 pd). Tổng **~5 tuần**.

### 22.3 Phụ thuộc then chốt
1. **PO quyết định §26** (vai trò, thuật ngữ, chi phí worker) → chặn P1-01..04, P1-09.
2. P0-08 (Folder view) → P1-07 (generate diagram từ folder) và P1-08 (pattern).
3. P0-12 (log K16) → thiết kế P1-09.
4. P1-01 (Org Admin) → P1-02, P1-03, P1-04.
5. Jira link commit có sẵn → P1-05 step `task`.
6. P1-10 (đóng băng) phải xong **trước** mọi thay đổi chạm thuật toán (không có trong B, nhưng là hàng rào an toàn).

### 22.4 Việc chạy song song (4 stream)
- **Stream Docs** (1 người): P0-01..05, P0-16, P1-11.
- **Stream Research** (chia với Docs): P0-06, P1-10.
- **Stream FE** (1–1.5 người): P0-07, 09, 13, 15; FE của P1-05, 07.
- **Stream BE/DevOps** (1–1.5 người): P0-08 (BE), 10, 12, 14; P1-01..04, 06, 08, 09.
Không gán tên cụ thể — PO/leader phân công (feature owner hiện có trong R2 §4).

## 23. Rủi ro và đánh đổi

| # | Rủi ro | Xác suất | Ảnh hưởng | Giảm thiểu |
|---|---|---|---|---|
| R1 | K16 tái diễn trong demo | Cao | Rất cao | Mine sẵn; repo nhỏ; cấu hình; worker (P1-09); video dự phòng |
| R2 | Đổi trình bày bị hiểu là "đổi kết quả nghiên cứu" | TB | Cao | Không đổi số; bảng ánh xạ RQ; trích paper |
| R3 | Org Admin gây lỗ hổng quyền | TB | Cao | Flag; test ma trận RBAC từng ô; review 2 người |
| R4 | Scope creep (hội đồng hỏi thêm CPM/LMS) | Cao | TB | Non-goals ghi trong R1; lập luận Scrum Guide |
| R5 | Pattern detection sai trên repo demo | TB | TB | "Không xác định" khi dưới ngưỡng; chọn repo demo phù hợp |
| R6 | Thanh toán thật vô tình (payOS LIVE) | Thấp | Rất cao | Demo chỉ simulator; không bấm thanh toán thật; kiểm cấu hình trước demo |
| R7 | Thời gian không đủ cho P1 | TB | TB | P0 là gói tự đứng được; P1 theo thứ tự ưu tiên |
| R8 | Chi phí Render worker | TB | TB | PO quyết; phương án tạm: worker chạy local khi demo (ghi rõ) |
| R9 | Report và code lệch lại sau sửa | TB | TB | Bảng truy vết; checklist đồng bộ ở mỗi PR |
| R10 | Thuật ngữ "bowl/bown" hiểu sai | TB | Thấp | Không dùng cho tới khi PO xác nhận; OrgUnit.type tự do |

**Đánh đổi chính:** (1) Không đổi thuật toán → hình component vẫn có thể "lạ", bù bằng Folder view; (2) OrgUnit không quyền → đơn giản nhưng doanh nghiệp lớn có thể muốn phân quyền theo đơn vị (Future); (3) DB queue thay Redis → ít hạ tầng nhưng throughput thấp (đủ cho đồ án).
