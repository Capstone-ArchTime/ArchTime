# 08 — Tác động nghiên cứu (mục 15)

> Quy tắc: **không thay đổi, không làm tròn lại, không suy diễn thêm số liệu**. Mọi con số dưới đây trích nguyên văn từ RCR v2, R7 v2 hoặc paper `archtime_lncs.tex`, kèm nguồn.

## 15.1 Hiện trạng nghiên cứu (đã kiểm)

| Hạng mục | Nội dung | Nguồn |
|---|---|---|
| Tiêu đề paper | "ArchTime: Evidence-Grounded Reconstruction of Software Architecture Evolution from Git History" | `archtime_lncs.tex:31-32` |
| Tập test | 5 repo JS/TS (outline, docusaurus, actual, react-admin, react-router), 59 milestone, chạy 21/11/2026, BE commit `0c5e1f8` | RCR §4 Evaluation Data |
| RQ1-A (report) / RQ1 (paper) | MoJoFM vs reference; reference A, B, reconciled; Wilcoxon + Holm | RCR §5; paper §Results RQ1 |
| Kết quả phụ quan trọng | Folder depth 2 (post hoc) MoJoFM 84.4 vs ArchTime 74.3; "grouping files by folders one level deeper … agrees with the references better on four of five repositories" | paper abstract dòng 61-63, Table `tab:robust` |
| RQ1-B (report) / RQ2 (paper) | 54 cặp milestone, 133 thay đổi thật; anchored recall 78.9% (105/133), precision 33.9%; kappa 0.21 | RCR §5 RQ1-B |
| RQ2 (report) / RQ3 (paper) | Unsupported claim: C0 90.9%, C1 27.3%, C2 34.5%; kappa claim 0.80 | bối cảnh phiên + paper abstract + RCR Table VII-3 |
| Extractor | Frozen precision 1.00, recall 0.37 (actual 0.20); nhãn tạo với trợ giúp LLM; alias resolution post hoc 0.84 | paper Table `tab:extractor`; R7 dòng 1146 |
| Component count | mục tiêu 8–15, thực tế 13–96/milestone, trung bình 32–72/repo | RCR §4 Pipeline |
| Refinement | 57/59 name-only; 8/59 fallback clustering | RCR §5 Failures |
| RQ3 onboarding (report) | Dời sang Future Work | RCR §1 |

## 15.2 Ma trận tác động thay đổi → validity

| Thay đổi đề xuất | Ảnh hưởng | Cần chạy lại? | Biện pháp |
|---|---|---|---|
| Nhãn role, IA, project switcher, số trang, sơ đồ | Không | Không | — |
| Folder view (dùng `baseline.ts` nguyên vẹn) | Không — trái lại **khớp khuyến nghị của paper** | Không | Trích paper §Implications làm lý do thiết kế |
| Compare theo version dùng `matchComponents` + anchored tolerance 0.02 | Không (đúng cấu hình đã đánh giá RQ1-B) | Không | Ghi chú cấu hình |
| Pattern detection | Không ảnh hưởng RQ cũ; **chưa có đánh giá** | — | Không claim độ chính xác; Future Work nếu muốn đo |
| Đổi tham số clustering / range 8–15 / folderAffinity | **RQ1-A, RQ1-B** không còn mô tả sản phẩm | Có, nếu muốn claim cho bản mới | Giữ bản đóng băng; tăng `ALGORITHM_VERSION` |
| Bật alias resolution / đổi extractor / thêm tree-sitter | **Tất cả RQ** (graph khác → evidence khác) | Có | Đánh giá extractor trên mẫu held-out **do 2 người gán nhãn không dùng AI** (R7 nhắc `docs/phase1-extractor-protocol.md` ngày 03/12/2026, "not yet run" — **file này không có trong worktree tại `5ca793e`** → Needs Confirmation nó nằm ở nhánh nào) |
| Mentor chế độ onboarding (chặn lộ quiz) | **RQ2 điều kiện C2** | Không bắt buộc | Cờ tắt mặc định trong bản đánh giá; report ghi kết quả RQ2 thuộc mentor không có cờ |
| Tách worker | Không (cùng thuật toán) | Không | Test: kết quả mine trùng trước/sau trên 1 repo |

## 15.3 Bản đánh giá đóng băng cạnh sản phẩm

**Khuyến nghị: Có.**
- Tạo tag `eval-frozen-2026-11` tại BE commit `0c5e1f8` (grouping RQ1) và ghi commit/ngày của RQ2 (28/11/2026, model `gemini/gemini-3.1-flash-lite` — theo RCR).
- Dùng `ALGORITHM_VERSION` (`buildView.ts:25`, hiện `cluster-louvain-1`) làm khóa: mọi thay đổi thuật toán sản phẩm phải tăng version; mapping lưu kèm version.
- `npm run rq1 --frozen` (đề xuất) chạy đúng cấu hình cũ; CI kiểm `recovery.csv` không đổi.
- Tag `council-1.1` (6e92372) là mốc demo, **không** dùng làm mốc đánh giá.

## 15.4 Reproducibility, leakage, bias, overclaim

| Vấn đề | Hiện trạng | Đề xuất |
|---|---|---|
| Reproducibility | `BE/rq1-results` có trong repo; RQ2 trong Zenodo (DOI trong RCR); `BE/rq2-results` **không** có trong worktree | Ghi rõ trong R7: RQ2 tái lập từ gói Zenodo |
| Leakage reference | Reference B viết sau khi kết quả đã commit; reconciliation có AI gợi ý mặc định | Đã công khai ở Threats — giữ, nhấn mạnh kết luận vẫn đúng với từng reference |
| Bias người thiết kế | Reference A (người thiết kế phương pháp) cao hơn 12–14 điểm | Giữ cảnh báo |
| Nhãn có AI | Extractor ground truth tạo với LLM; annotator dev set là Claude | Không gọi là "human ground truth"; hoàn tất `\todo` tên model trong paper |
| Kappa thấp | RQ1-B kappa 0.21 | Luôn báo recall cùng precision (RCR đã làm) |
| **Overclaim** | RCR/R7 nói ArchTime > directory baseline nhưng **không nêu** kết quả folder depth 2 của paper | **Bổ sung** đoạn depth-2 vào RCR §5 và R7 (đúng như paper); sửa câu kết luận RQ1-A |
| Đánh số RQ | report RQ1-A/RQ1-B/RQ2 ≠ paper RQ1/RQ2/RQ3 | Chọn một hệ (đề xuất theo paper vì là bản công bố) + bảng ánh xạ trong R7/RCR |
| `\todo` trong paper | 5 chỗ | Hoàn tất trước khi nộp |

## 15.5 Khoảng cách tiêu đề ↔ sản phẩm
Không đổi tiêu đề paper. Trong R1/R7: "Nghiên cứu đánh giá engine tái dựng tiến hóa kiến trúc có bằng chứng; sản phẩm áp dụng engine cho onboarding doanh nghiệp. Hiệu quả onboarding (RQ3 gốc) chưa được đánh giá." Tránh bất kỳ câu nào gợi ý ArchTime đã chứng minh giảm thời gian onboarding.

## 15.6 Có cần làm thêm nghiên cứu trước buổi bảo vệ tiếp?
**Không bắt buộc.** Việc bắt buộc là **sửa trình bày** (C1, C2, `\todo`). Việc tùy chọn (nếu còn thời gian, sau P0): chạy đánh giá extractor held-out 2 người (đã có protocol) — cải thiện độ tin cậy con số recall 0.37 mà không đổi kết quả RQ.
