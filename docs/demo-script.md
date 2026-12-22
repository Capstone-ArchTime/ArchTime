# Kịch bản demo thuyết trình ArchTime (SEP490), bản 2

**Mục tiêu:** đi qua đủ 9 workflow (WF-01 … WF-09), cùng FE-17 (gói & thanh toán), UC-34 (tiến độ onboarding), UC-43 (Task Context Pack cho coding agent) và trang quản trị.

**Thời lượng:** **mỗi thành viên đúng 6:00**, tổng **24:00**. Mỗi phần có mốc thời gian từng bước (tính từ lúc người đó bắt đầu nói) và danh sách bước được bỏ khi chậm.

**Cách kể:** một câu chuyện liền mạch về công ty Acme, mở bằng giá trị trước: ArchTime cho thấy gì (kiến trúc và công việc) → repo được đưa vào và nhóm được tổ chức thế nào (cả gói) → quản trị kiến trúc → kiểm tra tuân thủ → AI agent → onboarding người mới → vận hành nền tảng.

| Lượt | Người | Nội dung | Thời lượng |
|---|---|---|---|
| 1 | **Trường** | Mở đầu · WF-02 Analyse architecture evolution · WF-07 Track project work | 6:00 |
| 2 | **Công** | WF-01 Onboard a repository · WF-03 Organize a team · FE-17 Gói & thanh toán | 6:00 |
| 3a | **Bảo** | WF-04 Govern the architecture | 3:30 |
| 4 | **Đức** | WF-08 Conformance · WF-09 AI coding agents (cả UC-43) · WF-05 Onboarding kèm UC-34 | 6:00 |
| 3b | **Bảo** | WF-06 Operate the platform · Kết luận | 2:30 |
| | | **Tổng** | **24:00** |

Phần của Bảo chia hai lượt (3:30 + 2:30) để câu chuyện đi đúng thứ tự: quản trị kiến trúc ngay sau phân tích, vận hành nền tảng ở cuối.

> **TEAM:** nếu nhóm áp dụng phương án chia lại công việc (chuyển WF-09 từ Đức sang Trường), đổi khối WF-09 (1:45) từ phần
> Đức sang phần Trường. Khi đó Trường bỏ bước ARCH-13 và MSG22 của mình (1:15) và bớt 0:30 ở Compare để vẫn đủ 6:00; Đức thêm 1:45
> cho WF-05 và UC-34.

---

## 0. Chuẩn bị (trước buổi thuyết trình ít nhất 1 ngày)

### Tài khoản

Chạy `BE/scripts/seed-test-accounts.ts`. Mật khẩu chung nằm ở hằng `PASSWORD` trong file đó; không ghi mật khẩu lên slide.

| Tài khoản | Vai trò | Ai dùng | Mở ở |
|---|---|---|---|
| Alice Owner | Owner tổ chức Acme | Trường, Công, Đức (UC-34) | Chrome profile 1 |
| Bob Mentor | Maintainer của `acme-shop` và `shop-demo` | Bảo, Đức | Chrome profile 2 |
| Carl Newcomer | Member, người mới | Bảo, Đức | Cửa sổ ẩn danh |
| Ada Admin | System administrator | Bảo | Edge (hoặc profile 3) |

Đăng nhập sẵn cả 4. Mỗi người chỉ chuyển cửa sổ, không đăng nhập lại khi đang nói.

### Dữ liệu

- [ ] **Dữ liệu demo dựng bằng script:** làm theo [demo/README.md](../demo/README.md): `node demo/build-repos.mjs`, `node demo/setup.mjs`, các bước giao diện ở §2 của README, rồi `node demo/snapshot.mjs save`. Trước mỗi lần tổng duyệt: `node demo/snapshot.mjs restore` rồi khởi động lại `be-demo`.
  - `acme-shop` (Trường, Bảo): 17 commit đã mine, đã nhóm component; release **v1.0 `cf2ee54`** và **v1.1 `7a5bd9d`** để Compare; sơ đồ nháp chưa xác nhận.
  - `shop-demo` (Đức): sơ đồ đã xác nhận, luật *Billing never calls back into Orders*; **2 commit chưa mine** (vi phạm luật).
- [ ] **File Jira:** `docs/samples/jira-export-sample.json` và `docs/samples/jira-export-msg22-sample.json`.
- [ ] **Acme ở gói Free, đúng 3 thành viên:** bỏ Frank khỏi Acme, vì seed tạo 4 người. Không làm bước này thì bước "bị chặn khi mời" của Công không diễn được.
- [ ] **Còn AI credit ở gói Free** cho câu hỏi AI mentor của Trường, vì Trường trình bày trước khi Công nâng cấp lên Team.
- [ ] **Learning path:** có sẵn path *Week 1: how billing fits in* trên `shop-demo` (chưa giao), để Đức chỉ cần giao và học.
- [ ] **AI:** đã có model mặc định ở AI Models, tổ chức còn credit.
- [ ] **Thanh toán:** `BILLING_SIMULATOR=true` (cổng thử nghiệm). VNPay sandbox chỉ dùng khi chắc có mạng.
- [ ] **Terminal của Đức:** gõ sẵn ba lệnh `curl` ở §4, chỉ thiếu token.

### Dự phòng

- Mỗi người **quay video phần của mình** (đúng 6:00, có tiếng).
- Chụp ảnh: câu trả lời AI mentor, kết quả mining, finding conformance, JSON của agent.
- Bước nào lỗi khi demo trực tiếp: nói một câu ("phần này em xin chiếu video"), chuyển sang video, không debug trước hội đồng.

### Quy tắc giữ giờ

- Một người ngoài lượt cầm đồng hồ, **giơ tay ở 5:00** và **ở 5:45** của mỗi lượt.
- Mỗi phần có **"Bỏ khi chậm"**: chậm quá 30 giây so với mốc thì bỏ ngay các bước đó, không nói nhanh hơn.
- Không giải thích code hay kiến trúc trong lúc demo; để dành cho phần hỏi đáp.

---

## 1. Trường: Mở đầu, WF-02, WF-07 (6:00)

**Tài khoản:** Alice, workspace `acme-shop` đã mine sẵn.

| Mốc | Thao tác | Cần thấy | Lời nói gợi ý |
|---|---|---|---|
| 0:00–0:45 | Mở landing, đổi theme bằng nút trên header; mở workspace `acme-shop` | Landing, theme đổi ngay; workspace đã mine | "Kiến trúc phần mềm trôi dạt theo từng commit; người mới mất hàng tuần để hiểu hệ thống. ArchTime khôi phục kiến trúc từ lịch sử git và giữ nó đúng theo thời gian. Đây là repo của công ty Acme." |
| 0:45–1:40 | **Analyze → Architecture Map** | 9 component, 20 phụ thuộc; issue **HIGH: vòng phụ thuộc Billing ↔ Payments** | "Kiến trúc được khôi phục từ code và lịch sử, không ai phải vẽ tay." |
| 1:40–2:25 | **Compare** → Base `cf2ee54` (v1.0), Target `7a5bd9d` (v1.1) | Phụ thuộc mới Billing → Orders, component Notifications mới, change log | "Thấy ngay phụ thuộc nào mới xuất hiện giữa hai bản." |
| 2:25–3:00 | **Changes & Evidence** → mở một evidence | File, commit, phụ thuộc thêm hoặc bớt, nhãn **FACT / INFERENCE** | "Mỗi nhận định đều dẫn về commit cụ thể." |
| 3:00–3:40 | **AI Insights** → hỏi "Vì sao billing phụ thuộc orders?" | Câu trả lời có nhãn, chỉ trích commit đã mine | "AI chỉ được trích commit có thật; không chắc thì hạ nhãn." |
| 3:40–4:30 | **Tasks & Sprints** → nhập `jira-export-sample.json` | 5 task, tiến độ sprint (Sprint 2: 1/3, 33%) | "Nhập từ Jira bằng file export hoặc kết nối Jira Cloud." |
| 4:30–5:10 | Mở task ARCH-13 | Commit liên kết, "changing dependencies … Billing, Orders", nút **View evidence** | "Biết task nào làm thay đổi kiến trúc." |
| 5:10–5:45 | Nhập `jira-export-msg22-sample.json` | Từ chối, MSG22 nêu task 3, dòng 7; dữ liệu cũ giữ nguyên | "File lỗi bị từ chối toàn bộ, không nhập một nửa." |
| 5:45–6:00 | Chuyển lượt | | "Tất cả những gì vừa thấy bắt đầu từ một URL repo. Công sẽ cho thấy repo được đưa vào và nhóm được tổ chức thế nào." |

**Bỏ khi chậm:** câu hỏi AI mentor (chỉ chiếu ảnh chụp, 0:15); bước MSG22 (chỉ nói một câu).

---

## 2. Công: WF-01, WF-03, FE-17 (6:00)

**Tài khoản:** Alice Owner.

| Mốc | Thao tác | Cần thấy | Lời nói gợi ý |
|---|---|---|---|
| 0:00–0:15 | (nói) | | "Repo Trường vừa trình bày được đưa vào như sau." |
| 0:15–1:00 | **Workspaces** → tạo workspace → dán URL repo GitHub | Hệ thống đếm số commit tìm thấy | "Chỉ cần URL repo, public hoặc private." |
| 1:00–1:45 | Chọn khoảng mốc → **Mine commits** | Job mining bắt đầu, có tiến độ; Dashboard hiện các bước | "Mining chạy nền theo lô; repo `acme-shop` Trường vừa trình bày là kết quả của bước này." |
| 1:45–2:15 | (nói, chỉ vào tiến độ) | | "Mỗi lô được lưu ngay, nên hủy giữa chừng cũng không mất phần đã mine. Repo lớn thì mine theo mốc release trước." |
| 2:15–2:45 | **Organizations → Acme** | Thành viên, vai trò owner / member | "Tổ chức gom người và workspace." |
| 2:45–3:15 | Mời thêm một thành viên | **Bị chặn:** gói Free tối đa 3 thành viên | "Gói Free có giới hạn; lời mời đang chờ cũng giữ một chỗ." |
| 3:15–3:45 | Menu tài khoản → **Plans & billing**, chọn Acme | Tổng quan: Free, Thành viên 3/3, AI credit còn lại | "Mỗi không gian có gói riêng: Free, hoặc Team tính theo seat. AI vừa dùng ở phần của Trường trừ vào credit này." |
| 3:45–4:30 | Thẻ Team → **chọn 4 seat** (3 người hiện có + 1 chỗ cho người sắp mời) → **Nâng cấp** → hộp xác nhận → **Tiếp tục thanh toán** | Hộp xác nhận: "Team plan, 4 seats, 1 month · 236.000 ₫ · 4 seats × 59.000 ₫", chọn phương thức | "Giá luôn do server tính, client không gửi giá." **Bắt buộc chọn 4 seat:** để mặc định 3 seat thì bước mời lại bị chặn ("all seats are taken"). |
| 4:30–5:00 | Trang cổng thử nghiệm → **Thanh toán** | "Đã nhận thanh toán" | "Khi chạy thật đây là MoMo hoặc VNPay; chúng em đã thanh toán thành công trên VNPay sandbox." |
| 5:00–5:40 | Quay lại billing, rồi mời lại thành viên | Team đang hoạt động, Seat 3 / 4, AI credit 6.000, có dòng "Paid" trong lịch sử; mời được ("… was invited as a member. They join once they accept.") | "Đơn chỉ được áp dụng một lần, kể cả khi IPN và trang quay về cùng đến. Lời mời giữ chỗ một seat cho tới khi người đó nhận." |
| 5:40–6:00 | Chuyển lượt | | "Nhóm đã đủ người. Giờ maintainer đặt chuẩn kiến trúc cho cả nhóm. Mời Bảo." |

**Bỏ khi chậm:** bước 1:45–2:15; ở bước 5:00–5:40 chỉ cho thấy Team đang hoạt động, không mời lại.

---

## 3a. Bảo: WF-04 Govern the architecture (3:30)

**Tài khoản:** Bob Mentor (maintainer), Carl Newcomer (member).

| Mốc | Thao tác | Cần thấy | Lời nói gợi ý |
|---|---|---|---|
| 0:00–0:15 | (nói) | | "Maintainer đặt chuẩn kiến trúc cho cả nhóm." |
| 0:15–1:00 | Bob: **Maintain → Component Diagram** → **xác nhận sơ đồ** | Path prefix từng component; trạng thái đã xác nhận, sơ đồ bị khóa | "Sơ đồ đã xác nhận là chuẩn để so mọi commit sau." |
| 1:00–1:30 | Bob: **Architecture Rules** → thêm *Payments never calls Billing* (Forbidden, Error) | Luật xuất hiện | "Trường vừa cho thấy vòng Billing ↔ Payments; luật này chặn chiều ngược lại." |
| 1:30–2:15 | Carl: **Analyze → Propose a change** | Đề xuất ở trạng thái chờ duyệt | "Member không sửa trực tiếp, chỉ đề xuất." |
| 2:15–2:45 | Bob: **Approval Queue** → duyệt | Đề xuất được áp dụng | |
| 2:45–3:15 | Bob: **Design Decisions** | ADR tương ứng ở trạng thái accepted | "Mỗi thay đổi kiến trúc để lại một quyết định thiết kế." |
| 3:15–3:30 | Chuyển lượt | | "Luật đã có. Commit mới vi phạm thì sao? Mời Đức." |

**Bỏ khi chậm:** bước Design Decisions (chỉ nói một câu).

---

## 4. Đức: WF-08, WF-09 (cả UC-43), WF-05 kèm UC-34 (6:00)

**Tài khoản:** Bob, Carl, Alice; terminal.

| Mốc | Thao tác | Cần thấy | Lời nói gợi ý |
|---|---|---|---|
| 0:00–0:15 | (nói) | | "Em trình bày ba phần: kiểm tra commit mới, ngữ cảnh cho AI agent, và onboarding người mới." |
| **WF-08** | | | |
| 0:15–0:45 | Bob: fetch commit mới (đã chuẩn bị) | Check tuân thủ tự chạy sau khi mine | "Không ai phải nhớ chạy kiểm tra." |
| 0:45–1:30 | Badge chưa đọc (MSG26) → **Conformance Findings** | Finding forbidden dependency, có file; badge về 0 | "Owner và maintainer còn nhận e-mail, mỗi vấn đề một dòng." |
| 1:30–2:15 | **Accept** (bắt buộc nhập lý do); chuyển sang Carl thử quyết định | Quyết định được lưu; Carl bị 403 | "Chỉ maintainer được quyết định." |
| **WF-09 + UC-43** | | | |
| 2:15–2:40 | Bob: **Agent Access** → tạo token → sao chép → đóng | Token chỉ hiện một lần | |
| 2:40–3:10 | `curl -H "Authorization: Bearer <token>" "http://localhost:4320/api/agent/context?file=src/billing/invoice.ts"` | Component Billing, phụ thuộc bị cấm Orders, ADR; **không có source code** | "Agent như Claude Code hỏi trước khi sửa file." |
| 3:10–3:40 | `curl … "/api/agent/task-context?task=<key>"` (UC-43) | Task Context Pack: task (key, summary, status), commit liên kết (hash, tiêu đề, ngày), component commit đã đụng tới, kèm phụ thuộc được phép / bị cấm (có luật và lý do) và ADR; không có source code hay patch | "Agent nhận đúng ngữ cảnh của task đang làm." |
| 3:40–4:00 | Thu hồi token → chạy lại curl | 401 ngay | |
| **WF-05 + UC-34** | | | |
| 4:00–4:30 | Bob: **Learning** → giao path có sẵn cho Carl | Path được giao | "Mentor soạn lộ trình từ chính kiến trúc của dự án." |
| 4:30–5:15 | Carl: mở path → trả lời sai → trả lời đúng → tiến độ tăng | Sai thì chưa qua; đúng thì xong bước | |
| 5:15–5:45 | Alice: **Organizations → Acme → Tiến độ onboarding** | Số người, path đã giao, % trung bình; chế độ theo path và theo người học | "Owner thấy cả tổ chức đang onboard tới đâu." |
| 5:45–6:00 | Chuyển lượt | | "Đó là phía người dùng; còn người vận hành nền tảng? Mời Bảo." |

Cổng `4320` là cổng của server demo (`be-demo`); workspace là `shop-demo`.

**Bỏ khi chậm:** bước Carl bị 403 (chỉ nói); bước thu hồi token (chỉ nói); ở UC-34 chỉ chiếu bốn số tổng quan.

---

## 3b. Bảo: WF-06 Operate the platform, Kết luận (2:30)

**Tài khoản:** Ada Admin.

| Mốc | Thao tác | Cần thấy | Lời nói gợi ý |
|---|---|---|---|
| 0:00–0:25 | **User Management** → khóa một user | User bị từ chối ở request tiếp theo; không hạ quyền được admin cuối cùng | |
| 0:25–0:45 | **AI Models** → đặt model mặc định | Model mặc định đổi | |
| 0:45–1:00 | **Mining Jobs Monitor** → hủy job đang chạy | Job ở trạng thái đã hủy | |
| 1:00–1:20 | **Plans & Payments** | Danh mục giá có phiên bản; công tắc giá seat thêm giữa kỳ "Chờ PO"; các đơn vừa thanh toán | "Admin đổi giá, đơn cũ giữ nguyên giá đã trả." |
| 1:20–1:35 | **Audit Log** | Các thao tác vừa làm | |
| 1:35–2:30 | **Kết luận** (slide) | | "9 workflow, gói & thanh toán, tiến độ onboarding, ngữ cảnh cho AI agent. Kiểm thử: … test BE, … test FE, chạy trên CI mỗi lần push. Đánh giá nghiên cứu: phát hiện được 79% thay đổi kiến trúc trên 5 repo kiểm tra. Hướng tiếp theo: MoMo/VNPay live, staging, tham chiếu B." |

> **TEAM:** điền số test và kết quả CI mới nhất lên slide kết luận trước buổi thuyết trình.

**Bỏ khi chậm:** Mining Jobs Monitor; AI Models.

---

## Bảng kiểm thời lượng

| Người | Phần | Bắt đầu (trong 24') | Kết thúc |
|---|---|---|---|
| Trường | 1 | 0:00 | 6:00 |
| Công | 2 | 6:00 | 12:00 |
| Bảo | 3a | 12:00 | 15:30 |
| Đức | 4 | 15:30 | 21:30 |
| Bảo | 3b | 21:30 | 24:00 |

Mỗi người đúng **6:00** (Bảo: 3:30 + 2:30).

## Tổng duyệt

- [ ] Mỗi người tự chạy phần mình **3 lần**, bấm giờ; nếu lần nào vượt 6:00 thì cắt bước trong "Bỏ khi chậm" cho tới khi đủ.
- [ ] Chạy liền cả 24 phút ít nhất 1 lần, có người cầm đồng hồ.
- [ ] Sau mỗi lần tổng duyệt, đưa dữ liệu về như cũ: Acme về Free với 3 thành viên, commit vi phạm chưa fetch, chưa có token, path chưa giao.
- [ ] Kiểm tra video dự phòng của từng người dài đúng 6:00.

---

## Phụ lục: Feature Journey (khi có thời gian, hoặc khi hội đồng hỏi về onboarding)

Chưa nằm trong 24:00 ở trên; nhóm quyết định chèn vào lượt nào (gợi ý: WF-05 của Đức, thay bước 5:15–5:45 khi cần).

**Dữ liệu:** workspace *archtime (self)*, **snapshot `7d3619a`** (giữ nguyên snapshot này cho kịch bản), tài khoản thành viên
chỉ xem, chế độ *Đơn giản*. Đường đi: *Bắt đầu* → mục thứ tự đọc → **ArchTime tính thứ tự này thế nào?** → *Tiếp* cho tới
cảnh **Kết luận** → *Xem dòng mã* ở Bước 2 → *Khám phá chức năng khác*.

**Câu nói về nguồn (bắt buộc, một lần):** "Các bước của hành trình do ArchTime tự dựng lại từ mã. Thứ tự đọc do thuật toán
phụ thuộc tính trên snapshot. Còn lời giải thích bằng lời thường do nhóm biên tập và đã đối chiếu với mã ở đúng commit
này; sang snapshot khác như `e44a547`, phần đó tự tắt và hành trình chỉ nói điều phân tích tìm được."

**Chưa xong trước buổi bảo vệ:** chủ workspace xác nhận nội dung ghi chú (tên *Tính thứ tự đọc mã*, câu hỏi, câu trả lời,
hai bước, tên *ánh xạ kiến trúc*). Không ghi là đã duyệt khi chưa có xác nhận.

**Dự phòng:** video quay sẵn của đoạn này, theo §0 *Dự phòng*.

### Thử với một người chưa từng dùng ArchTime (trước tổng duyệt)

1. Người thử chưa từng mở ArchTime và không có trong nhóm. Đưa họ màn hình *Bắt đầu*, không giải thích gì thêm.
2. Bấm giờ **3 phút**. Người hướng dẫn chỉ được nói "bạn cứ bấm thử", không chỉ chỗ.
3. Hết giờ, hỏi ba câu. Ghi nguyên văn câu trả lời:
   - ArchTime tính thứ tự đọc như thế nào?
   - Vì sao một số phần được đọc cùng nhau?
   - Đoạn mã nào chứng minh điều đó? (đạt nếu họ mở được *Bằng chứng* ở dòng 195, `readingOrder`)
4. Ghi lại chỗ họ dừng lâu hơn 10 giây, chỗ bấm nhầm, và chữ nào họ hỏi nghĩa.
5. Đạt khi trả lời đúng cả ba câu trong 3 phút. Chưa đạt thì sửa đúng chỗ họ vướng, rồi thử với một người khác.
