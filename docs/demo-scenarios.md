# Kịch bản demo: mỗi người một workflow

| | |
|---|---|
| Ngày soạn | 2026-11-28 |
| Dựa trên | Review 2 Commitment (sheet Workflow: chủ workflow, DS-xxa/b), code Develop `9cee2f0` (27/11/2026), [demo-manual-guide.md](demo-manual-guide.md) (repo demo 3 commit của Đức), [manual-test-guide.md](manual-test-guide.md) |
| Trạng thái | **Chưa tổng duyệt.** Tên nút và thông báo lấy từ code FE/BE; thời gian là ước lượng. Cả nhóm cần chạy thử trọn kịch bản ít nhất một lần trên máy demo (hoặc staging) trước buổi bảo vệ |

## 1. Phân tích 9 workflow

| WF | Tên | Chủ (hỗ trợ) | Feature | Giá trị khi demo | Phụ thuộc, rủi ro |
|---|---|---|---|---|---|
| WF-01 | Onboard a repository | Công (Bảo) | F-03, F-05 | Điểm vào của sản phẩm: đưa repo vào, mine, ra architecture map. Hội đồng hiểu ngay ArchTime làm gì | Mine repo thật mất thời gian; DS-01b (job thứ hai bị từ chối) chỉ thấy được khi job chạy đủ lâu |
| WF-02 | Analyse architecture evolution | Trường (Công, Đức) | F-04, F-06 | Cốt lõi nghiên cứu: so sánh hai snapshot, evidence, AI mentor có nhãn FACT/INFERENCE/UNKNOWN | Cần dữ liệu đã mine (từ WF-01); mentor và DS-02b cần model AI có key |
| WF-03 | Organize a team | Công (Bảo, Trường) | F-10, F-02 | Tổ chức, credential, cô lập dữ liệu | Phần lớn là CRUD, ít "wow"; trùng chủ với WF-01 |
| WF-04 | Govern the architecture | Bảo (Công) | F-07 | Sơ đồ chuẩn, luật, đề xuất và phê duyệt, ADR: phần quản trị kiến trúc | Cần 2 tài khoản (maintainer, member); tạo ra sơ đồ chuẩn mà WF-05 dùng |
| WF-05 | Onboard a newcomer with a learning path | Đức (Công, Trường) | F-11, F-12 | Đúng mục tiêu "onboarding newcomer" của đề tài; có câu hỏi kiểm tra, tiến độ 100 % | Cần sơ đồ đã xác nhận (từ WF-04) để bước component hiện *Used by* |
| WF-06 | Operate the platform | Bảo (Trường) | F-08, F-09, F-01 | Quản trị hệ thống: model AI, job, user | Trang quản trị, ít liên quan mạch câu chuyện |
| WF-07 | Track project work against architecture changes | Trường | F-13 | Jira (file hoặc Jira Cloud), sprint, tác động kiến trúc của task | Cần file export hoặc tài khoản Jira Cloud; mạch câu chuyện riêng |
| WF-08 | Check architecture conformance of new commits | Đức | F-14 | Finding tự động khi có commit vi phạm luật | Cần sơ đồ đã xác nhận và commit mới sau baseline |
| WF-09 | Give AI coding agents the architecture context | Đức | F-15 | Token cho coding agent, gọi API bằng curl | Demo bằng dòng lệnh |

**Chọn WF-01, WF-02, WF-04, WF-05**, vì:

- Đây là 4 workflow lõi đề xuất trong Report 1 §5.1 (hướng dẫn SEP490 yêu cầu 2–4 workflow lõi).
- Mỗi workflow có đúng một chủ trong Review 2 Commitment, và bốn chủ là bốn người khác nhau: Công WF-01, Trường WF-02, Bảo WF-04, Đức WF-05. Không ai phải demo phần của người khác.
- Bốn workflow nối thành một câu chuyện trên cùng một workspace: **đưa repo vào → hiểu nó thay đổi thế nào → chốt kiến trúc → dạy newcomer**. Dữ liệu của người trước là đầu vào của người sau.

Phương án thay thế, nếu hội đồng muốn xem feature mới của Iteration 2:

- Trường đổi sang WF-07 (Jira).
- Đức đổi sang WF-08 (conformance check), theo §4–§4.2 của [demo-manual-guide.md](demo-manual-guide.md).

Khi đổi, mạch câu chuyện vẫn giữ được nếu WF-08 chạy sau WF-04.

## 2. Chuẩn bị chung (trước buổi demo)

| # | Việc | Người làm | Ghi chú |
|---|---|---|---|
| 1 | Môi trường: backend `http://localhost:4000`, frontend `http://localhost:5173` (hoặc staging), MongoDB | Bảo | `cd BE && npm run seed:test`: tài khoản test, mật khẩu chung `Test@12345` |
| 2 | Repo demo 3 commit `C:\archtime-demo-repo` và `ARCHTIME_ALLOW_LOCAL_REPOS=true` trong `BE/.env` | Công | Theo §0.1–0.2 của [demo-manual-guide.md](demo-manual-guide.md). Kết quả luôn giống nhau, mine trong vài giây |
| 3 | **Một workspace lớn đã mine sẵn** (repo thật, vài trăm file) để chiếu architecture map 8–15 component | Công | Repo demo chỉ có 3 thư mục, nên map của nó có 3 component. Nên dùng một repo đã mine trong tập đánh giá (ví dụ react-router) hoặc chính repo ArchTime. **Mine từ hôm trước**, đừng mine trong lúc demo |
| 4 | Một model AI hoạt động: key thật trong `BE/.env` (`LLM_*`) hoặc trang *AI Models*. Bật **Let users choose the model** | Bảo (admin) | Cần cho mentor (WF-02, WF-05) và *Refine with AI* (WF-01). Kiểm tra bằng nút **Test** |
| 5 | Một model **có key sai** tên `broken-demo` (thêm bằng **Add manually**, key bất kỳ) | Bảo (admin) | Cho DS-02b. Không đặt model này làm default |
| 6 | Trình duyệt: Project Owner (cửa sổ thường), Mentor (ẩn danh), Newcomer (trình duyệt thứ hai), System Admin (khi cần) | Từng người | Mỗi cửa sổ giữ phiên riêng |
| 7 | Quay video dự phòng toàn bộ kịch bản sau buổi tổng duyệt | Cả nhóm | Mạng hoặc model AI lỗi thì chiếu video |

Tài khoản (đều do `npm run seed:test` tạo):

| Vai trong câu chuyện | Tài khoản | Dùng ở |
|---|---|---|
| Chủ workspace (owner) | `owner@archtime.test` | WF-01, WF-02, WF-04 |
| Maintainer (mentor) | `mentor@archtime.test` | WF-04, WF-05 |
| Newcomer (member) | `newcomer@archtime.test` | WF-02, WF-04, WF-05 |
| System Administrator | `sysadmin@archtime.test` | Chuẩn bị model AI, DS-02b |

## 3. Thứ tự và thời lượng

| Lượt | Người | Workflow | Thời lượng | Kết thúc ở trạng thái (người sau dùng) |
|---|---|---|---|---|
| 0 | Công (mở đầu) | Giới thiệu vấn đề và câu chuyện | 1 phút | — |
| 1 | Công | WF-01 Onboard a repository | 6–7 phút | *Shop Demo* đã mine đủ 3 commit; Mentor, Newcomer là thành viên |
| 2 | Trường | WF-02 Analyse architecture evolution | 6–7 phút | Hội đồng đã thấy thay đổi Billing → Orders và Orders → Database |
| 3 | Bảo | WF-04 Govern the architecture | 6–7 phút | Sơ đồ *Shop Demo* đã xác nhận (Canonical map), có luật và ADR |
| 4 | Đức | WF-05 Onboard a newcomer | 5–6 phút | Newcomer học xong path, tiến độ 100 % |
| 5 | Công | Tổng kết, kết quả RQ1 | 1–2 phút | — |

Tổng khoảng 26–30 phút.

---

## 4. Công — WF-01 Onboard a repository

**Mục tiêu:** cho thấy một repo Git được đưa vào, mine theo từng batch, ra snapshot và architecture map. Kịch bản DS-01a, ngoại lệ DS-01b.

**Tài khoản:** Project Owner. **Điều kiện trước:** repo demo đã tạo; workspace lớn đã mine sẵn (chuẩn bị #3).

| # | Thao tác | Kết quả mong đợi | Lời thoại gợi ý |
|---|---|---|---|
| 1 | Đăng nhập Project Owner → *Workspaces* → **New workspace**: tên `Shop Demo`, URL `file:///C:/archtime-demo-repo`, **Public** → tạo | Thẻ *Shop Demo* xuất hiện, trạng thái PENDING | "Newcomer chỉ cần link repo; ArchTime không cần ai viết tài liệu trước." |
| 2 | Trên thẻ bấm **Manage mining** → **Scan repository** | Biểu đồ *Commit history by month*: 3 commit trong 10/2026; chưa có snapshot | "Scan chỉ đọc lịch sử để chọn phạm vi mine, chưa phân tích mã." |
| 3 | **Time range** chọn 30/09–02/10/2026 → **Mine this range** | Dòng ước lượng *… commits, … to mine in 1 batch*; job xong, *1 / 3 commits mined* | "Mine theo batch, lưu từng batch; huỷ hay khởi động lại server không mất phần đã xong (N-03)." |
| 4 | **Continue: mine all remaining** | *Fully mined*, 3 snapshot | — |
| 5 | *Maintain → Team* → mời `mentor@archtime.test` vai **Maintainer**, `newcomer@archtime.test` vai **Member** | Cả hai *Active* ngay (tài khoản đã có) | "Chuẩn bị đội cho các phần sau." |
| 6 | Chuyển sang **workspace lớn đã mine sẵn** → *Architecture Map* | Map khoảng 8–15 component, có lớp; bấm một mũi tên thấy các import làm căn cứ (BR-08) | "Mỗi mũi tên đều có import chứng minh; AI không tạo ra quan hệ." |
| 7 | (Nếu model AI sẵn sàng) **Refine with AI** → xác nhận gửi đường dẫn file | Biên nhận: model, số lần thử, token; tên và vai trò component cập nhật | "Model chỉ đặt tên và di chuyển tối đa 40 % file, qua 8 luật kiểm tra M001–M008; sai 3 lần thì giữ kết quả phân cụm." |
| 8 | Mở **How these components were made** / **Quality** | Cách tạo nhóm và chỉ số chất lượng | Nối sang RQ1: "Trên 5 repo mã nguồn mở, MoJoFM trung bình 84,5 so với 56,2 của baseline theo thư mục." |

**Ngoại lệ DS-01b: job thứ hai bị từ chối (BR-05)**

1. Trên workspace lớn, mở **Manage mining** ở **hai tab**.
2. Tab A: chọn một khoảng thời gian dài (nhiều commit chưa mine) → **Mine this range**.
3. Tab B: chưa tải lại, bấm mine ngay.

**Mong đợi:** tab B báo *A job is already queued or running for this workspace*. Job ở tab A vẫn chạy (nút **N running** trên thanh đầu trang).

Repo demo 3 commit mine quá nhanh nên không dùng được cho bước này. Cần một khoảng có ít nhất vài trăm commit chưa mine.

**Dự phòng:**
- Model AI lỗi: bỏ bước 7, nói rằng hệ thống tự giữ kết quả phân cụm (DS-02b của Trường sẽ cho thấy điều này).
- DS-01b không kịp chạy: nhắc test tự động `SM-02` và `MSG04` đã pass trong CI.

---

## 5. Trường — WF-02 Analyse architecture evolution

**Mục tiêu:** so sánh hai revision, mở evidence của thay đổi, hỏi AI mentor và nhận câu trả lời có nhãn, chỉ trích dẫn commit có thật. Kịch bản DS-02a, ngoại lệ DS-02b.

**Tài khoản:** Newcomer. DS-02b dùng Project Owner. **Điều kiện trước:** *Shop Demo* đã mine đủ 3 commit (lượt của Công); model AI hoạt động.

| # | Thao tác | Kết quả mong đợi | Lời thoại gợi ý |
|---|---|---|---|
| 1 | Đăng nhập Newcomer → *Analyze → Compare* → *Workspace* `Shop Demo` | Danh sách revision có hash, message, tác giả, ngày | "Newcomer mới vào nhóm, chưa biết gì về repo." |
| 2 | **Base Revision** = commit 01/10 *Baseline: orders, billing, db*; **Target Revision** = commit 09/10 *Orders writes to the db* → **Compare** | Thẻ *Dependencies* có phụ thuộc thêm; sơ đồ tô màu *Added*; *Detailed Change Log* có *Dependency Added* billing → orders và orders → db | "So sánh là phép hiệu tập file và phụ thuộc giữa hai snapshot; N-02: liệt kê 1.000 snapshot vẫn dưới 1 giây." |
| 3 | *Analyze → Changes & Evidence* → `Shop Demo` → **View** trên commit 05/10 *Billing reads orders directly* | Chi tiết: commit, loại thay đổi, *+1 dependencies added*, file `src/billing/invoice.ts`, **View diff** | "Mỗi thay đổi kiến trúc truy về đúng commit và dòng import gây ra." |
| 4 | *AI Insights* → `Shop Demo` → hỏi: `Which commit made billing depend on orders, and why might that matter?` | Câu trả lời có nhãn **[FACT]**, **[INFERENCE]**, **[UNKNOWN]**; hash trích dẫn là commit 05/10 có thật | "Mentor chỉ dùng dữ liệu đã mine; trích hash không có thật thì bị gỡ và FACT bị hạ xuống INFERENCE (BR-10)." |
| 5 | Hỏi câu ngoài dữ liệu: `Who approved this design?` | Trả lời không xác định được (UNKNOWN), không bịa commit | "Không biết thì nói không biết." |

**Ngoại lệ DS-02b: model AI hỏng thì vẫn giữ kết quả phân cụm (MSG08)**

1. Đăng nhập Project Owner.
2. *Architecture Map* của `Shop Demo` → **Refine with AI** → chọn model `broken-demo` (đã thêm với key sai ở chuẩn bị #5).
3. Chờ job xong.

**Mong đợi:**
- Job vẫn **hoàn thành**, với ghi chú *Completed without AI: …*.
- Biên nhận ghi *No usable AI answer; the grouping by dependencies is shown*, kèm mã kiểm tra của từng lần thử.
- Map phân cụm giữ nguyên.

Lời thoại: "AI là phần có thể hỏng; hệ thống không bao giờ để lỗi của model làm mất kết quả."

**Dự phòng:** nếu model AI thật không trả lời, chiếu một cuộc hỏi đáp đã lưu (*History → Saved chats*) từ buổi tổng duyệt, và nói rõ đó là bản đã lưu.

---

## 6. Bảo — WF-04 Govern the architecture

**Mục tiêu:**
- Maintainer chốt sơ đồ thành phần và đặt luật.
- Member đề xuất thay đổi, maintainer duyệt.
- Ghi lại quyết định (ADR).

Kịch bản DS-04a, ngoại lệ DS-04b (làm **trước** khi xác nhận sơ đồ, vì sơ đồ đã xác nhận sẽ bị khoá).

**Tài khoản:** Project Owner (cũng là maintainer) và Newcomer (member). Mentor duyệt đề xuất. **Điều kiện trước:** *Shop Demo* có Mentor và Newcomer (lượt của Công).

| # | Thao tác | Kết quả mong đợi | Lời thoại gợi ý |
|---|---|---|---|
| 1 | Project Owner: *Maintain → Component Diagram* → `Shop Demo` → **Add component** ba lần: Orders (Service, prefix `src/orders`), Billing (Service, `src/billing`), Database (Database, `src/db`) | Ba component trên sơ đồ | "Đây là kiến trúc mà đội muốn newcomer tin." |
| 2 | **Add dependency** Orders → Billing, protocol `REST` → **Save draft** | *Diagram draft saved.*, *Draft · needs confirmation*, *Revision N* | — |
| 3 | **DS-04b**: mở thêm một tab trang này. Tab A sửa mô tả một component → **Save draft**. Tab B (bản cũ) sửa khác → **Save draft** | Tab B bị từ chối: *Diagram revision conflict: expected revision …, but the server has revision …. Reload before saving.* (MSG11). Bản của tab A được giữ | "Hai người sửa cùng lúc thì không ai ghi đè mất công của người kia (BR-11)." |
| 4 | Tải lại tab B. *Maintain → Architecture Rules* → **Define rule**: `Billing never calls back into Orders`, Source Billing, Target Orders, **Forbidden**, mức Error, lý do `Orders publishes events; Billing consumes them.` → **Save rule** | *Architecture rule saved.* | "Luật biến kiến trúc thành thứ kiểm tra được." |
| 5 | Về *Component Diagram* → **Confirm diagram** → OK | *Component diagram confirmed.*; tag **Canonical map**; khung *This diagram is confirmed and locked* | "Sơ đồ đã chốt chỉ đổi qua đề xuất được duyệt (BR-32)." |
| 6 | Newcomer: *Propose a change* → `Shop Demo` → **Add dependency** Billing → Database → **Send proposal**, tiêu đề `Billing stores invoices`, lý do tuỳ ý → **Send** | *Proposal sent. A maintainer will review it in the Approval Queue.*; ở *Your proposals* trạng thái *Pending* | "Member không sửa trực tiếp, chỉ đề xuất." |
| 7 | Mentor: *Maintain → Approval Queue* → `Shop Demo` → mở đề xuất → **APPROVE** → ghi chú → **Submit** | *Proposal approved.*; sơ đồ có thêm Billing → Database, vẫn là Canonical map | — |
| 8 | Mentor: **APPROVE** lần nữa trên cùng đề xuất (nếu nút còn, hoặc gọi lại) | Bị từ chối vì đã quyết định (MSG12, BR-12) | Chỉ làm nếu giao diện còn cho bấm; nếu không thì nói "đề xuất đã duyệt không duyệt lại được". |
| 9 | Project Owner hoặc Mentor: *Maintain → Design Decisions* → **Record design decision**: tiêu đề `Billing keeps its own invoice store`, quyết định và lý do → Status **Accepted** → **Save decision** | *Design decision recorded.*; ADR có số tiếp theo, trạng thái Accepted | "Lý do của kiến trúc được lưu cạnh kiến trúc; đây cũng là nguyên liệu học cho newcomer." |

**Dự phòng:** nếu bước 3 khó dựng lại trên sân khấu, nói rằng test `FE-08-TC01` và `DS-04b` đã pass trong CI, rồi chuyển tiếp.

---

## 7. Đức — WF-05 Onboard a newcomer with a learning path

**Mục tiêu:** mentor soạn và giao learning path dựa trên sơ đồ đã chốt; newcomer học, trả lời câu hỏi kiểm tra, đạt 100 %; mentor thấy tiến độ. Kịch bản DS-05a, ngoại lệ DS-05b. Các bước theo §6 của [demo-manual-guide.md](demo-manual-guide.md).

**Tài khoản:** Mentor, Newcomer. **Điều kiện trước:** sơ đồ *Shop Demo* đã xác nhận (lượt của Bảo).

| # | Thao tác | Kết quả mong đợi | Lời thoại gợi ý |
|---|---|---|---|
| 1 | Mentor: *Learning* → **Manage paths** → `Shop Demo` → **New**: tiêu đề `Week 1: how billing fits in` | Trang *New learning path* | "Mentor viết tài liệu một lần, gắn với kiến trúc thật." |
| 2 | **Add a step** loại **Component** → chọn *Billing*, viết vài dòng | Bước 1 gắn với component Billing | — |
| 3 | **Add a step** loại **Question**: `Which direction is allowed between Orders and Billing?`, đáp án `Billing calls Orders` và `Orders calls Billing`, đánh dấu cái thứ hai đúng | Bước 2 là câu hỏi kiểm tra | — |
| 4 | **Published: people it is given to** → Save → ở danh sách bấm **People** → giao cho Newcomer | *Learning path saved.*; path có 1 người | "Chỉ giao được path đã xuất bản, và chỉ cho thành viên của workspace (BR-19)." |
| 5 | Newcomer: *Learning* → *My learning* → mở path | Dải **Canonical map**; bước Billing hiện *Used by: Orders · REST* (và Billing → Database vừa được duyệt) | "Bài học luôn dựa trên sơ đồ đã chốt; sơ đồ đổi thì bước liên quan được báo có thể đã cũ." |
| 6 | **Mark as done** bước 1; câu hỏi chọn `Billing calls Orders` → **Check my answer** | *Not quite. Read the step again…* | — |
| 7 | Chọn `Orders calls Billing` → **Check my answer** | **You finished this path**, tiến độ 100 % | — |
| 8 | (Nếu model AI sẵn sàng) **Ask the AI mentor about this** | Câu trả lời có nhãn, trích commit có thật | — |
| 9 | Mentor: *Manage paths* → cột *People* 1, *Finished* 1 | Mentor thấy tiến độ của Newcomer | "Mentor biết ai đang kẹt ở bước nào." |

**Ngoại lệ DS-05b: member không soạn path, không xem tiến độ người khác (403)**

1. Newcomer mở `http://localhost:5173/learning?tab=manage`.
2. Newcomer thử tạo path hoặc xem tiến độ của người khác.

**Mong đợi:** Newcomer không được phép (403); không có gì được tạo hay hiển thị.

**Dự phòng:** nếu UI không cho thấy rõ lỗi 403, nói rằng test `TC-05-02` và `onboarding-*` đã pass.

---

## 8. Mở đầu và tổng kết (Công)

- **Mở đầu (1 phút):**
  - Vấn đề: newcomer mất nhiều tuần để hiểu kiến trúc, tài liệu lệch khỏi code, AI trả lời không có căn cứ.
  - Câu chuyện hôm nay: một repo nhỏ đi qua 4 bước, do 4 người trình bày.
- **Tổng kết (1–2 phút):**
  - Kết quả RQ1-A: MoJoFM trung bình 84,5 so với 56,2 trên 59 mốc của 5 repo, cao hơn baseline ở 4/5 repo.
  - Bộ test: 1.422 test tự động (BE 945, FE 477) pass trong CI ngày 27/11/2026 (`Develop` `9cee2f0`).
  - Những phần chưa demo (WF-03, WF-06–WF-09) có trong video hoặc trong phần hỏi đáp.
  - Kết quả RQ1-B và RQ2 **chỉ nêu khi đã có số liệu chính thức**.

## 9. Bảng kiểm tổng duyệt

| # | Kiểm tra | Người |
|---|---|---|
| 1 | Chạy trọn kịch bản 4 lượt liên tiếp trên máy demo, đo thời gian từng lượt | Cả nhóm |
| 2 | Model AI trả lời (nút **Test** xanh); model `broken-demo` không phải default | Bảo |
| 3 | Workspace lớn đã mine, map có component và tên; khoảng thời gian chưa mine đủ dài cho DS-01b | Công |
| 4 | Sau tổng duyệt: `npm run seed:test` để đưa tài khoản về trạng thái đầu, xoá *Shop Demo* cũ, tạo lại repo demo | Bảo, Công |
| 5 | Video dự phòng đã quay và mở được trên máy chiếu | Cả nhóm |
| 6 | Sau buổi demo: xoá `ARCHTIME_ALLOW_LOCAL_REPOS=true` khỏi `BE/.env` | Công |
