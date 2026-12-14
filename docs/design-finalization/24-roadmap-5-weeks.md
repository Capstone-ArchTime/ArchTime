# 24 — Roadmap 5 tuần (14/12/2026 – 17/01/2027)

> Phạm vi: các epic ✓ cột 5T của [22](22-implementation-backlog.md). Ba tuần đầu giống [23 §3](23-roadmap-4-weeks.md#3-kế-hoạch-theo-tuần), trừ việc E17 và freeze dời sang W5.

## 1. Mốc

| Mốc | Ngày | Điều kiện |
|---|---|---|
| M1, Checkpoint W2 | 18/12, 25/12 | Như gói 4 tuần; tại W2 PO chốt Q-18 (lựa chọn ở §3), vì E9/E10a tiêu tốn công từ W4 |
| Checkpoint W4 | Thứ Sáu 08/01 | E9 (CPM-core) chạy với dữ liệu seed và AT-06 pass. Nếu không: tắt `FEATURE_REALTIME_SCHEDULE`, giữ CPM tính khi đọc |
| Soft freeze | Thứ Sáu 08/01 | |
| **Hard freeze** | Thứ Tư 13/01 | |
| Release candidate | Thứ Sáu 15/01 | AT-01…AT-12 + AT-SCH-01/02 pass |

## 2. Kế hoạch W4–W5 (MD 5/5 pd)

| Tuần | MD | B | C | D |
|---|---|---|---|---|
| **W4** 04–10/01 | E8 phần cuối (1) · E6 (0,5) · E7b quiz scoring (1) · E9 dependency + `graphRevision` transaction + `GET /schedule` (1,5) · E10a project events + `projectSeq` (1) | E8 contribution UI (1,5) · E9 bảng CPM (1) | E3b benchmark trên hạ tầng đích nếu được phép (1) · báo cáo (1,5) | E9 port engine + 37 case (1,5) · E1 test invite/activation (0,5) · E18 (0,5) |
| **W5** 11–17/01 | E10a resync + `ACCESS_REVOKED` (1) · E10b API personal views (0,5) · *hard freeze 13/01* · E17 (2,5) · E18 (0,5) · dự phòng (0,5) | E6 compare UI (0,5) · E7b UI (0,5) · E10a làm mới khi có event (0,5) · sửa lỗi (1) | E17 (1) · E18 + E18b (1,5) | E10b My Tasks UI (1) · E17 E2E (1) · E18 (0,5) |

Tổng (W1–W3 như [23 §3](23-roadmap-4-weeks.md), cộng lại từng ô, sửa theo review cuối N-07): **MD 24/24** (epic 23,5 + dự phòng 0,5) · **B 12,5/12,5** (epic 11,5 + sửa lỗi 1) · **C 12,5/12,5** · **D 12,5/12,5**. **E16 (Mentor theo task)** không nằm trong baseline cam kết; chỉ thêm nếu W1–W3 không trễ.

## 3. So sánh các tính năng tùy chọn cho tuần thứ năm

| Lựa chọn | MD | B | D | Giá trị với hội đồng | Rủi ro | Khuyến nghị |
|---|---|---|---|---|---|---|
| **A. CPM-core + Realtime SSE + Personal Blocking View** (mặc định) | 4,5 | 1,5 | 2,5 | Trả lời trực tiếp CF-08 (Sprint → dependency → Critical Path); demo 2 cửa sổ rất thuyết phục | Concurrency: giảm nhờ prototype + `graphRevision` | **RECOMMENDED** |
| B. Component Diagram Editor (canvas + template + import/export) | 3 | 5 | — | Trả lời CF-10 | B quá tải (+5 pd FE); canvas tốn công kiểm thử | Không vừa nếu không bỏ A |
| C. Department/Team + báo cáo theo team | 1,5 | 1,5 | — | CF-05 phần "phòng ban" | Thấp | Thay được E10a (cần chuyển 1 pd FE sang D) |
| D. Schedule impact notifications + impact preview | 1,5 | 1 | — | Bổ sung cho A | Thấp | Chỉ khi A xong trước 08/01 |
| E. Selected templates | 0,5 | 1 | — | Thấp | Thấp | Sau bảo vệ |
| F. Quiz scoring (E7b) | 1 | 0,5 | — | Khắc phục điểm yếu "đoán dần đáp án" | Thấp | **Đã nằm trong gói 5 tuần** |

Không giả định mọi tính năng tùy chọn đều vừa: gói 5 tuần chỉ chứa A + F. Muốn có B (editor) thì phải bỏ A.

## 4. Kết quả giao được (thêm so với 4 tuần)
- Task dependency FS, CPM tính khi đọc (ES/EF/LS/LF/float, nhiều đường găng, Q-12), ranh giới `graphRevision`.
- Realtime theo project qua SSE (resync theo `projectSeq`, thu hồi quyền ngay lập tức).
- My Tasks: blockers, task đang chờ tôi, gợi ý việc tiếp theo.
- Quiz có điểm đạt và giới hạn số lần làm.
- Benchmark trên hạ tầng đích (nếu PO cho phép), giúp đóng hoặc giữ mở K16 dựa trên số liệu.
