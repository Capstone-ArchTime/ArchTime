# Phân tích sau buổi bảo vệ — Góp ý hội đồng & Audit toàn diện ArchTime

| | |
|---|---|
| Dự án | ArchTime — SEP490, nhóm 3, FA26SE279 |
| Ngày phân tích | 13/12/2026 |
| Mốc code | Develop `5ca793e` (tag `council-1.1` = `6e92372` là mốc demo) |
| Tài liệu đã đọc | Report R1–R7 + Research Component Report (v2, .docx), paper `Document/Paper/lncs/archtime_lncs.tex`, thư mục `Diagram/` (drawio), `docs/` |
| Phạm vi | **Chỉ phân tích.** Không sửa code, report, paper, sơ đồ, DB, cấu hình deploy; không commit/push |
| Quy ước | **[CODE]** đã đọc code · **[DOC]** đọc tài liệu · **[GIẢ ĐỊNH]** · **[UNKNOWN]** cần xác nhận · **[ĐỀ XUẤT]** ý kiến nhóm phân tích. Góp ý hội đồng (CF-xx), phát hiện code, giả định và đề xuất được tách riêng |

## Mục lục

| File | Mục yêu cầu |
|---|---|
| [README.md](README.md) | 1. Executive Summary · 20. Khuyến nghị (tóm tắt) |
| [01-as-is-audit.md](01-as-is-audit.md) | 2. As-Is audit (29 khu vực, K15–K17, 13 mâu thuẫn) |
| [02-council-feedback-and-root-causes.md](02-council-feedback-and-root-causes.md) | 3. Phân tích góp ý · 4. Nguyên nhân gốc · **Bảng truy vết** |
| [03-answers-A-to-K.md](03-answers-A-to-K.md) | 5. Trả lời A–K |
| [04-product-business-org-rbac.md](04-product-business-org-rbac.md) | 6. Tầm nhìn · 7. Mô hình kinh doanh · 8. Mô hình tổ chức & ma trận RBAC |
| [05-workflows-and-feature-specs.md](05-workflows-and-feature-specs.md) | 9. Workflow end-to-end · 12. Onboarding & quản lý dự án · đặc tả NF-01…NF-13 |
| [06-extraction-visualization-compare.md](06-extraction-visualization-compare.md) | 10. Extraction & visualization · 11. Compare |
| [07-system-architecture-and-data.md](07-system-architecture-and-data.md) | 13. Kiến trúc hệ thống · 14. Database & Conceptual Model |
| [08-research-impact.md](08-research-impact.md) | 15. Tác động nghiên cứu |
| [09-reports-and-diagrams.md](09-reports-and-diagrams.md) | 16. Ma trận thay đổi report & sơ đồ (câu J) |
| [10-gap-analysis-and-kirra-matrix.md](10-gap-analysis-and-kirra-matrix.md) | 17. Gap As-Is/To-Be · 18. Keep/Improve/Replace/Remove/Add |
| [11-options-and-recommendation.md](11-options-and-recommendation.md) | 19. So sánh Option A/B/C · 20. Khuyến nghị |
| [12-backlog-roadmap-risks.md](12-backlog-roadmap-risks.md) | 21. Backlog P0/P1/P2/Future · 22. Roadmap · 23. Rủi ro |
| [13-demo-defense-decisions.md](13-demo-defense-decisions.md) | 24. Kịch bản demo · 25. Câu hỏi hội đồng · 26. Quyết định PO |

## 1. Executive Summary

**Kết luận chính.** Nhiều góp ý của hội đồng là đúng. Nhưng nhiều thứ hội đồng cho là thiếu **thật ra đã có trong code**, chỉ bị che bởi cách trình bày, cách đặt tên và cách sắp xếp màn hình (IA). Phần thiếu thật sự nằm ở bốn chỗ: (1) cách trình bày kiến trúc đã khôi phục, (2) mô hình tổ chức cho doanh nghiệp, (3) chạy mining trong process API (K16), (4) chất lượng một số tài liệu và sơ đồ.

**Phát hiện quan trọng nhất (có bằng chứng):**
1. **Hội đồng nói "visualization không khớp kiến trúc thật". Paper của nhóm cũng đã thấy điều này.** Gom file theo thư mục ở độ sâu 2 (post hoc) đạt MoJoFM 84.4, so với 74.3 của ArchTime, và khớp reference tốt hơn trên 4/5 repo. Chính paper khuyến nghị "present its grouping alongside the folder view" (`archtime_lncs.tex` abstract, Table `tab:robust`, §Implications). Tuy vậy, RCR và R7 **chưa nêu** kết quả này → nguy cơ overclaim, phải bổ sung.
2. **Compare mức kiến trúc đã có**: `matching.ts` phân loại component thành kept/renamed/split/merged/restructured/added/removed, gọi qua `GET /:id/architecture/match`. Màn hình lại mở đầu bằng diff file/thư mục, và chỉ chọn được hai commit → bị xem là so sánh code.
3. **"Onboarding do PM soạn theo project" đã có khoảng 70%**: path gồm các step component/commit/ADR/quiz, giao cho người học, theo dõi tiến độ, ghim revision. Còn thiếu step tài liệu, checklist và task, ngưỡng đạt, và bước PM duyệt.
4. **Extraction thực chất là clustering trên đồ thị import** (Louvain, ép về 8–15 component, nhưng tập test ra 13–96), cộng gán nhãn theo tên thư mục và LLM. Code **không nhận dạng kiểu kiến trúc**. Hàm folder grouping (`baseline.ts`) có sẵn nhưng chỉ dùng cho đánh giá, chưa có trên UI.
5. **Mô hình tổ chức phẳng.** Org chỉ có owner/member, không có Org Admin, không có đơn vị. Chỉ mời được người đã có tài khoản. "Newcomer" chỉ xuất hiện trong sơ đồ, không có trong code. Ngược lại, một người làm PM ở nhiều project hoặc PM ở A nhưng Member ở B **đã làm được** ở mức dữ liệu.
6. **Tài liệu:**
   - chỉ R3 có số trang;
   - sơ đồ Process và R2 lệch Scrum Guide 2020 (không có PO/SM, gọi "Daily stand-up", backlog ghi FE-01…13 và "GitHub issues" trong khi repo chưa có issue nào);
   - Deployment thiếu Vercel, Render, Atlas, payOS và Jira;
   - Use Case bị chia 9 trang sinh bằng script;
   - Conceptual ERD thiếu các thực thể membership, assignment, notification, audit;
   - **đánh số RQ của report khác paper**.
7. **Rủi ro vận hành:** K16 vẫn mở. Nguyên nhân gốc **[UNKNOWN]**; giả thuyết chính là công việc CPU đồng bộ hoặc bộ nhớ trong process API làm health check của Render hết hạn. Repo demo bị lỗi là `commons-cli`, viết bằng Java, nằm ngoài phạm vi extractor đã đánh giá. K15 đã fix. K17 vẫn mở: role không được validate nên trả 500 (`MemberController.ts:27-34`).

**Phản biện có lý do:** không làm Critical Path hay sprint planning (Scrum không dùng CPM, và dữ liệu không đủ); không biến onboarding thành LMS; không quản lý quyền GitHub thay cho nền tảng Git; OrgUnit chỉ dùng để nhóm, không mang quyền; Newcomer là **trạng thái**, không phải role. Về từ "bowl/bown": **không có bằng chứng** nào trong repo hay tài liệu, nên ghi Needs Confirmation và không đoán nghĩa.

**Tác động nghiên cứu:** mọi thay đổi trong Option B dùng nguyên các thuật toán đã đánh giá, nên **không cần chạy lại RQ**, với điều kiện giữ một bản đánh giá đóng băng (đề xuất tag `eval-frozen-2026-11` tại `0c5e1f8` và khóa thay đổi bằng `ALGORITHM_VERSION`). Những việc bắt buộc là sửa phần trình bày: thống nhất đánh số RQ, bổ sung kết quả folder depth-2, hoàn tất 5 chỗ `\todo` trong paper.

## 20. Khuyến nghị (tóm tắt)

**Option B (Cân bằng), làm theo pha:**
- **P0 (~32 pd, khoảng 2 tuần):** gần bằng Option A. Gồm số trang, Scrum, Use Case tổng, Conceptual, C4/Deployment, RCR/R7/paper, đổi nhãn PM, Folder view kèm header, Compare theo version, suitability check, bộ repo demo mine sẵn, giảm rủi ro K16 bằng cấu hình, project switcher, K17.
- **P1 (~46 pd, khoảng 3 tuần):** Org Admin, mời nhân viên chưa có tài khoản, gán PM, OrgUnit, mở rộng Onboarding Plan kèm PM duyệt, chế độ mentor không lộ đáp án quiz (bật bằng cờ), Component Diagram có import/template/generate, phát hiện pattern kèm confidence, **tách mining worker**, bản đánh giá đóng băng.
- **Option C để làm Future Work.**

Lý do và bảng so sánh xem [11-options-and-recommendation.md](11-options-and-recommendation.md). Các quyết định PO cần xác nhận trước khi làm P1 xem [13-demo-defense-decisions.md](13-demo-defense-decisions.md) §26.

## Giới hạn của phân tích này
- Chưa đọc log hay metrics Render: Render MCP chưa được xác thực trong phiên này, nên nguyên nhân K16 vẫn là giả thuyết.
- Chưa chạy test, chưa chạy staging. Mọi nhận định đều dựa trên việc đọc code và tài liệu.
- Chưa quét hết 192 route để chắc rằng route nào cũng đi qua `ProjectAccessPolicy` ([UNKNOWN], xem I4).
- Nội dung ảnh PNG của sơ đồ được đánh giá qua nhãn trích từ file drawio, không xem ảnh trực tiếp.
- `docs/phase1-extractor-protocol.md` (R7 có nhắc) và `BE/rq2-results` không có trong worktree tại `5ca793e`.
- Effort (pd) là ước lượng, dựa trên giả định ở `12-…` §22.1.
