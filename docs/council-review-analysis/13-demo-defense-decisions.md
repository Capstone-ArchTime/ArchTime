# 13 — Kịch bản demo, câu hỏi hội đồng, quyết định của PO (mục 24, 25, 26)

## 24. Kịch bản demo end-to-end (sau P0 + P1, ~15 phút)

**Chuẩn bị:** staging (Vercel + Render + Atlas); 1 org demo với Owner, Admin, PM, Member A (PM ở project 2), Newcomer; 2–3 repo TS/ESM nhỏ–vừa **đã mine sẵn theo tag**; billing ở **simulator** (payOS LIVE — không thanh toán thật); video dự phòng mỗi bước.

| # | Vai | Bước | Thông điệp | Tính năng |
|---|---|---|---|---|
| 1 | Org Admin | Mời nhân viên mới bằng email (chưa có tài khoản); gán PM cho project "Web Shop" | Quản trị tổ chức tách khỏi billing | NF-02, P1-03 |
| 2 | PM | Mở project: Suitability check "Phù hợp"; **Folder view** → toggle **Components** (header: Inferred, coverage, pattern "Layered — 0.9, 3 vi phạm") | "Thật trước, suy luận sau", có độ tin cậy | NF-04, NF-05 |
| 3 | PM | Tạo Component Diagram từ template "Layered" + gợi ý prefix từ folder → Confirm | Kiến trúc mục tiêu nhanh, không cần vẽ tay | NF-06 |
| 4 | PM | Compare v1.0 ↔ v2.0: 2 split, 1 renamed, 3 added; click "split" → file + commit evidence | So kiến trúc giữa phiên bản, không phải diff mã | NF-07 |
| 5 | PM | Conformance: 1 forbidden dependency sau baseline | Chống trôi kiến trúc | có sẵn |
| 6 | PM | Tạo Onboarding Plan: doc, checklist, component, ADR, commit, quiz (80%), task Jira | Onboarding theo project, không phải LMS | NF-08 |
| 7 | Newcomer | Đăng nhập, thấy project switcher (Newcomer@Web Shop); làm plan; hỏi Mentor (citation; câu trùng quiz → chỉ gợi ý) | Mentor có bằng chứng, không lộ đáp án | NF-03, NF-09 |
| 8 | Newcomer | Commit "SHOP-12 …" (đã chuẩn bị) → watcher mine → task liên kết commit, impact component | Đóng góp đầu tiên gắn kiến trúc | có sẵn |
| 9 | PM | Duyệt plan → Approved | Kết thúc trạng thái newcomer | NF-08 |
| 10 | Org Admin | Báo cáo tiến độ onboarding theo đơn vị; AI cost | Giá trị quản lý | P1-04, có sẵn |
| 11 | Member A | Chuyển sang project 2 nơi mình là PM → menu Manage xuất hiện | UX đa project đúng | NF-03 |

Nếu chỉ xong P0: bỏ bước 1, 3 (template), 6–9 (dùng path hiện có), 10 (OrgUnit).

## 25. Câu hỏi hội đồng có thể hỏi & gợi ý trả lời

| # | Câu hỏi | Gợi ý trả lời (có bằng chứng) |
|---|---|---|
| Q1 | Đây là kiến trúc thật hay chỉ thư mục? | Hai view: Folder (thật, từ cây thư mục) và Component (suy luận từ đồ thị import bằng Louvain + LLM đặt tên). Paper của nhóm cho thấy folder depth 2 khớp reference tốt hơn trên 4/5 repo, nên sản phẩm hiển thị song song và gắn nhãn suy luận. |
| Q2 | Tại sao không nhận diện microservices? | Đồ thị import tĩnh không thấy giao tiếp mạng giữa service; nhận diện cần manifest deploy — ngoài phạm vi, ghi Future Work. |
| Q3 | Extractor recall 0.37 có làm kết quả vô nghĩa? | Đã công bố minh bạch (paper Table extractor); precision 1.00 nên cạnh có là đúng; alias resolution post hoc lên 0.84 nhưng không áp dụng để giữ phương pháp đóng băng; kế hoạch đánh giá held-out 2 người. |
| Q4 | Vì sao RQ trong report khác paper? | Đã thống nhất (sau sửa) + bảng ánh xạ: RQ1-A = paper RQ1, RQ1-B = RQ2, RQ2 = RQ3; RQ3 onboarding của đăng ký đề tài là Future Work. |
| Q5 | Compare khác git diff thế nào? | So component giữa hai version (kept/renamed/split/merged/restructured/added/removed) qua file chung (`matching.ts`), có evidence commit; git diff chỉ cho dòng mã. Recall 0.79 / precision 0.34 nên hiển thị là đề xuất. |
| Q6 | Sao không làm Critical Path cho sprint? | Scrum Guide 2020 không dùng CPM; Sprint Backlog do Developers tự quản; CPM cần duration + dependency mà Jira/Scrum thường không có. ArchTime tích hợp Jira và hiển thị chuỗi blocked, không clone Jira. |
| Q7 | Newcomer là role à? | Là trạng thái onboarding của Member (kết thúc khi PM duyệt). Một người có thể là PM ở A và newcomer ở B. |
| Q8 | Org Admin khác Owner? | Owner = hợp đồng & billing; Admin = nhân sự, đơn vị, project, gán PM; Admin không gỡ được Owner. |
| Q9 | PM cấp quyền Git repo cho newcomer? | ArchTime mine bằng credential của org/project; newcomer học trên ArchTime không cần quyền Git. Quyền commit thật thuộc GitHub/GitLab — không quản lý thay để tránh rủi ro bảo mật. |
| Q10 | Hệ thống chịu repo lớn không? (K16) | Đã xác định nguyên nhân do mining chạy trong process API trên free tier; biện pháp: mine theo tag, giới hạn đồng thời, worker tách (P1). Trạng thái hiện tại trình bày trung thực trong R5. |
| Q11 | AI Mentor có bịa không? | RQ2: grounding giảm unsupported claim từ 90.9% (C0) xuống 27.3% (C1); labels + lọc citation (C2) 34.5% — không giảm thêm; mọi commit được trích đều tồn tại; vì vậy UI luôn hiển thị nguồn. |
| Q12 | Mentor có đưa đáp án quiz? | Context mentor không chứa đáp án; chế độ onboarding thêm chỉ dẫn chỉ gợi ý; chế độ này nằm sau cờ để không đổi điều kiện đã đánh giá ở RQ2. |
| Q13 | Bảo mật đa tenant? | Một điểm quyết định `ProjectAccessPolicy`; project ngoài quyền trả 404; Platform Admin không đọc nội dung project org; test ma trận RBAC. |
| Q14 | Thanh toán có thật không? | payOS chạy LIVE; logic ký HMAC, áp dụng đơn đúng một lần, đối soát 5 phút; demo dùng simulator. |
| Q15 | Khác SonarQube/Confluence? | SonarQube: rule mức mã; ArchTime: conformance mức component + tiến hóa. Confluence: tài liệu tĩnh; ArchTime: tài liệu onboarding gắn component/commit và cảnh báo khi lỗi thời. |
| Q16 | Kết quả có bị rò rỉ/thiên vị? | Đã công bố: Reference B viết sau khi có kết quả, reconciliation có AI gợi ý mặc định, Reference A cao hơn 12–14 điểm; kết luận vẫn giữ với từng reference riêng. |

## 26. Quyết định Product Owner cần xác nhận

| # | Quyết định | Phương án đề xuất | Ảnh hưởng nếu chưa quyết |
|---|---|---|---|
| D1 | Chọn Option A / B / C | **B, chia pha P0 → P1** | Không lập kế hoạch được |
| D2 | Ngày bảo vệ tiếp theo & yêu cầu nộp lại report | **[UNKNOWN]** | Roadmap chỉ là tương đối |
| D3 | Nhãn "Project Manager" thay "Maintainer"; giữ id DB | Đồng ý | Chặn P0-07, sửa report |
| D4 | Newcomer = trạng thái, không phải role | Đồng ý | Chặn Use Case, RBAC |
| D5 | Thêm Org Admin tách khỏi Owner; Admin có/không quyền billing mặc định | Có Admin; **không** billing mặc định | Chặn P1-01 |
| D6 | OrgUnit: có làm? không quyền? tên gọi đơn vị (kể cả từ "bowl/bown") | Làm, không quyền, `type` tự do; thuật ngữ chờ xác nhận | Chặn P1-04 |
| D7 | Chi phí Render background worker (gói trả phí?) | Có, nếu ngân sách cho phép; nếu không, worker local khi demo (công khai) | Chặn P1-09; K16 vẫn mở |
| D8 | Ai là Product Owner, Scrum Master (cho R2) | Needs Confirmation (đề xuất PO = leader, SM luân phiên hoặc một thành viên khác) | Chặn P0-02 |
| D9 | Thống nhất đánh số RQ theo paper | Theo paper + bảng ánh xạ | Chặn P0-06 |
| D10 | Bổ sung kết quả folder depth-2 vào RCR/R7 | Đồng ý (bắt buộc để tránh overclaim) | Rủi ro bị chất vấn |
| D11 | Tạo tag `eval-frozen-2026-11` và quy tắc tăng `ALGORITHM_VERSION` | Đồng ý | Rủi ro validity khi đổi thuật toán |
| D12 | Bộ repo demo (đề xuất từ tập test TS/ESM, nhỏ–vừa) | PO chọn 2–3 repo | Chặn P0-11 |
| D13 | MoMo/VNPay trên staging: giữ hay ẩn | Ẩn nếu không có sandbox hoạt động | Rủi ro lỗi demo |
| D14 | Từ chối CPM/sprint planning, LMS, quản lý quyền GitHub (ghi non-goals) | Đồng ý | Scope creep |
| D15 | Thêm `render.yaml` (IaC) vào repo | Đồng ý (sau khi PO xem) | Deploy khó tái lập |
