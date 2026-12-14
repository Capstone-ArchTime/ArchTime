# 23 — Roadmap 4 tuần (14/12/2026 – 10/01/2027)

> Phạm vi: các epic ✓ cột 4T của [22](22-implementation-backlog.md). Năng lực theo đề xuất Q-15 (PO chấp nhận làm cơ sở kế hoạch, 13/12/2026). **Không bắt đầu trước khi PO cho phép triển khai** và trước khi hai điều kiện tiên quyết ở §1 được đáp ứng.

## 1. Điều kiện tiên quyết (trước ngày đầu W1)
1. ~~Nhóm đồng bộ local `Develop` với `origin/Develop` (a5cbe9c).~~ **Xong** (PO pull, 13/12/2026).
2. ~~PO cho phép tạo tag đóng băng nghiên cứu.~~ **Xong**: `eval-frozen-v1` đã tạo local, còn push và manifest F2 ([19 §2](19-research-protection.md#2-đóng-băng)).
3. ~~PO trả lời Q-02, Q-03, Q-12, Q-15, Q-16, Q-17.~~ **Xong** (13/12/2026, [27](27-product-owner-decisions.md)).
4. **Còn lại:** PO cho phép triển khai production code (DEVELOPMENT MODE).

## 2. Mốc

| Mốc | Ngày | Điều kiện |
|---|---|---|
| M1 Nền tảng an toàn | Thứ Sáu 18/12 | Freeze xong; role Admin + policy + chặn tự cấp quyền có test; append-only mapping merge sau flag |
| **Checkpoint W2** | Thứ Sáu 25/12 | Đánh giá stretch E9: chỉ bật nếu **MD đi trước kế hoạch ≥ 1,5 pd** (đã xong toàn bộ việc W2 và ≥ 1,5 pd việc W3), **B đi trước ≥ 1 pd và D đi trước ≥ 1,5 pd** (hoặc đã cắt hạng mục tương ứng), **và** không có lỗi P0 mở. Nếu không thì E9 thành FUTURE WORK của gói 4 tuần. Cùng ngày chốt Q-18 (phương án gói 5 tuần) |
| Soft freeze | Thứ Năm 31/12 (01/01 nghỉ) | Không mở story mới; chỉ hoàn tất story đang làm |
| **Hard freeze** | Thứ Tư 06/01 | Chỉ sửa lỗi; bắt đầu E17 (hồi quy, deploy, seed demo) |
| Release candidate | Thứ Sáu 08/01 | AT-01…AT-12 pass; CI xanh; video demo dự phòng |

So với quyết định D2 cũ (freeze cuối W3): **lùi hard freeze tới 06/01**, vì MD chỉ có 14 pd trước soft freeze 31/12 trong khi feature cần 15,5 pd ([22 §3](22-implementation-backlog.md#3-tổng-theo-gói)). Phương án thay thế để giữ freeze 31/12 là cắt thêm 1,5 pd (ví dụ E1 mời nhân viên chưa có tài khoản), nhưng không khuyến nghị vì đó là yêu cầu CF-05.

## 3. Kế hoạch theo tuần

| Tuần | MD (5/5/4/5 pd) | B (FE) | C (nghiên cứu/tài liệu) | D (QA/FE phụ) |
|---|---|---|---|---|
| **W1** 14–20/12 | E0 freeze hỗ trợ (0,5) · E1 org BE: role Admin, policy, BR-ACC-01…11, SysAdmin, mời user chưa có tài khoản (3) · E2 `me/context` (0,5) · E4 API header/folder view (0,5) · E5 bắt đầu `architecture_mapping_revisions` (0,5) | E1 UI org/member/invite (1,5) · E4 khung Explorer + header (1) | E0 tag/checksum/sổ mâu thuẫn (2) · chuẩn bị BM-K (0,5) | E2 negative test RB, đợt 1 (1,5) · E17 seed demo (1) |
| **W2** 21–27/12 | E5 append-only + `pinCount` + giữ snapshot có pin (1,5) · E3 fencing + một writer/project + concurrency 1 (1,5) · E7 plan_versions + ghim (2) | E4 Folder lens + Task Focus + inspector (2) · E7 UI learner (0,5) | E3 BM-K1/K2/K5 local (1) · dàn ý báo cáo/diagram (1,5) | E2 API test + switcher (1,5) · E5 script orphan + IM-05 (0,5) · E4 FE-PERF-01 (0,5) |
| **W3** 28/12–03/01 (nghỉ 01/01) | E7 state machine + migrate trong transaction (1) · E8 tách nguồn + migration script + task native + contribution (3) | E7 UI PM/review (1,5) · E8 Task Detail (1) | Báo cáo chương thiết kế/diagram (2,5) | E7/E8 test tích hợp (2) · E6 chọn version (0,5) |
| **W4** 04–10/01 | E8 refs + gợi ý lexical (1) · E6 version ghim (0,5) · *hard freeze 06/01* · E17 tích hợp/hồi quy/deploy (2,5) · E18 (0,5) · dự phòng (0,5) | E8 contribution UI (1,5) · E6 compare UI (0,5) · sửa lỗi (0,5) | E17 (1) · slide + kịch bản ([25](25-demo-and-defense-plan.md)) (1) · E18 (0,5) | E17 E2E (1) · E18 (1) · E1 test invite/activation (0,5) |

Tổng (cộng lại từng ô, sửa theo review cuối N-07): **MD 19/19** (epic 18,5 + dự phòng 0,5) · **B 10/10** (epic 9,5 + sửa lỗi 0,5) · **C 10/10** · **D 10/10**. Từng epic khớp cột 4T của [22](22-implementation-backlog.md) (E16 cắt). **E16 (Mentor theo task) không có trong kế hoạch**, chỉ làm nếu W3 xong sớm. **E9 chỉ làm khi checkpoint W2 đạt cả ba ngân sách** (MD 1,5 · B 1 · D 1,5 pd đi trước kế hoạch, hoặc được giải phóng bằng cách cắt theo [26](26-risks-and-fallbacks.md)); không lấy từ phần dự phòng 0,5 pd của MD.

## 4. Kết quả giao được
- Org: Owner/Admin/Member, mời nhân viên chưa có tài khoản, gán PM, chặn tự cấp quyền, Platform Admin chỉ thấy metadata.
- Multi-project: switcher, badge role, cô lập dữ liệu (27 negative test).
- Kiến trúc: Explorer có Folder lens làm điểm vào, Recovered, Designed (form hiện có), header nguồn/version/method; tham chiếu bất biến.
- Compare theo Architecture Version.
- Onboarding theo project: plan có version, ghim, migrate; task native nối kiến trúc; First Contribution có nhiều vòng review.
- Mining: fencing, concurrency 1, benchmark local (K16 vẫn ở mức "MITIGATED – chưa xác minh trên hạ tầng").
- **Không có:** CPM (trừ khi đạt checkpoint), realtime, editor canvas, Department/Team, quiz scoring (chặn đoán dần), metric dashboard.

## 5. Rủi ro riêng của gói 4 tuần
Gói 4 tuần dùng 100 % năng lực của B, C, D và có dự phòng MD khoảng 1 pd cộng với E17. Bất kỳ trễ nào ở E5/E7/E8 sẽ đẩy E6 hoặc phần tách nguồn task sang sau freeze. Fallback: tắt `FEATURE_TASKS_NATIVE` và demo onboarding bằng task Jira import ([26](26-risks-and-fallbacks.md)).
