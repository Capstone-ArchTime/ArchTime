# Kịch bản demo ArchTime trên repo FreshMarket (ORGANIC-PRODUCE-DISTRIBUTION)

**Repo dùng để demo:** <https://github.com/KY7SIEUCANG/ORGANIC-PRODUCE-DISTRIBUTION>. Repo công khai, nhánh mặc định `Develop`, khoảng 368 commit.

**Câu chuyện:** một người mới được mời vào tổ chức, nhận link, tự mining repo, hiểu kiến trúc, đặt luật, rồi soạn lộ trình học cho người mới tiếp theo. Người mới tiếp theo học xong lộ trình và mentor thấy kết quả.

**Thời lượng:** khoảng **25 phút**. Mỗi cảnh có mốc thời gian, lời thoại, thao tác, kết quả cần thấy và phương án dự phòng.

> **Quy ước:** "Kỳ vọng" là điều cần thấy trên màn hình. Mọi con số (số commit đã mining, số thành phần, tên thành phần,
> số finding) **phải được ghi lại từ lần chạy thử**, không đọc theo trí nhớ hay theo tài liệu này. Ô `[ghi khi chạy thử]` là chỗ điền.

---

## 1. Repo này là gì (để người trình bày nắm trước)

FreshMarket là một sàn bán nông sản hữu cơ, viết bằng TypeScript.

| Phần | Công nghệ | Nằm ở |
|---|---|---|
| Frontend | React + Vite + Tailwind, khoảng 40 trang theo vai trò (Admin, Manager, Shipper, Staff, Customer) | `FE/src/pages/*` |
| Backend | Express + Mongoose, 19 nhóm route dưới `/api/*` | `BE/src/routes`, `controllers`, `services`, `models` |
| Thời gian thực | Socket.IO (chat, cập nhật đơn cho shipper, đơn nhóm) | `BE/src/socket.ts` |
| Bên ngoài | MongoDB, MoMo, ZaloPay, đăng nhập Google, gửi email | `momo.service.ts`, `config/passport.ts`, `email.service.ts` |

**Các nghiệp vụ đáng kể:**
- **Đặt hàng và thanh toán:** `CheckoutPage` gọi `momoService.createPayment`, rồi `POST /api/momo/create-payment`, rồi `MoMoController`. MoMo gọi lại qua `POST /api/momo/callback`.
- **Đơn nhóm (group buy):** tạo nhóm, mời tham gia, mỗi người thêm món, giữ tiền ví (`wallet-hold`), rồi trưởng nhóm đặt đơn (`place-order`).
- **Giao định kỳ (subscription):** chạy bằng một cron job (`jobs/subscriptionCron.ts`).
- **Ví, voucher, shipper:** shipper nhận và cập nhật đơn. Đơn đi qua các trạng thái `pending → confirmed → processing → shipped → delivered` (hoặc `cancelled / refunded / returned`).

**Điểm kiến trúc đáng nói (để demo có "câu chuyện"):**
- Chỉ một số mảng có tầng service (`group`, `product`, `user`, `blog`…).
- Các controller `order`, `payment`, `wallet`, `momo`, `shipper`, `subscription` **gọi thẳng vào model**, bỏ qua tầng service.
- Đây là chất liệu tốt cho cảnh đặt luật kiến trúc và kiểm tra tuân thủ (cảnh 7).

> **Cẩn thận:** repo có commit sẵn file `FE/.env` và hai file `BE.zip`, `FE.zip`. **Không mở `FE/.env` trên màn hình**,
> và không nêu nội dung của nó khi demo.

---

## 2. Nhân vật và tài khoản

| Nhân vật | Vai trò trong ArchTime | Việc trong câu chuyện | Mở ở |
|---|---|---|---|
| **Chị Lan**, CTO | Owner của tổ chức *FreshMarket Tech* | Tạo tổ chức và workspace, gửi lời mời | Chrome profile 1 |
| **Anh Minh**, dev lead mới | `project-maintainer` của workspace *FreshMarket* | Nhận link, mining, đặt luật, soạn lộ trình | Chrome profile 2 |
| **Huy**, dev mới vào | `developer-analyst` của workspace *FreshMarket* | Học lộ trình | Cửa sổ ẩn danh |

- Mỗi nhân vật cần một **email nhận được thư thật**, vì lời mời gửi qua email và chỉ email được mời mới chấp nhận được.
- Chị Lan đăng nhập sẵn. Minh và Huy **chưa có tài khoản**, sẽ tạo trong lúc demo bằng đúng email được mời.

---

## 3. Chuẩn bị (ít nhất 1 ngày trước)

- [ ] **Môi trường demo riêng.** Không dùng DB dùng chung hay cổng thanh toán thật. Kiểm tra `.env` của môi trường demo trước khi khởi động BE.
- [ ] **AI:** tổ chức có model mặc định và còn credit. Các nút "Tinh chỉnh bằng AI", "Hỏi AI", "Viết bằng AI" đều trừ credit thật.
- [ ] **Chạy thử toàn bộ một lần**, từ cảnh 1 đến cảnh 10, trên một tổ chức nháp, và ghi lại:
  - Thời gian "Quét lịch sử" và "Chạy mining" với khoảng 368 commit: `[ghi khi chạy thử]`.
  - Số commit đã mining, số thành phần sau khi nhóm, tên các thành phần: `[ghi khi chạy thử]`.
  - Hai commit để So sánh, ví dụ trước và sau khi gộp nhánh `Feature/OrderNPayment` (tích hợp MoMo): `[hash 1]` và `[hash 2]`.
  - Endpoint nào hiện trong "Luồng chức năng", và luồng `POST /api/momo/create-payment` có đi tới model không: `[ghi khi chạy thử]`.
  - Số finding của luật ở cảnh 7: `[ghi khi chạy thử]`.
- [ ] **Bản "nấu sẵn" (cooking show):** giữ lại workspace đã mining xong của lần chạy thử, đặt tên *FreshMarket (đã mining)*. Mining 368 commit có thể mất vài phút, nên trên sân khấu chỉ bấm bắt đầu rồi chuyển sang bản đã nấu sẵn.
- [ ] **Quay video** từng cảnh của lần chạy thử, và chụp ảnh: kết quả mining, sơ đồ thành phần, luồng MoMo, câu trả lời AI, finding, lộ trình.
- [ ] Mở sẵn các tab: hộp thư của Minh, hộp thư của Huy, GitHub repo (chỉ trang chủ repo).

---

## 4. Kịch bản

### Cảnh 0. Mở đầu (0:00 → 1:00)

**Lời thoại:**
> "Một người mới vào công ty thường mất vài tuần để hiểu một codebase lạ. Hôm nay tụi em lấy một repo thật, sàn nông sản
> hữu cơ FreshMarket, 368 commit, có MoMo, ZaloPay, đơn nhóm, giao định kỳ. Tụi em sẽ xem một người hoàn toàn mới dùng
> ArchTime để đi từ con số 0 tới chỗ hiểu kiến trúc và dẫn dắt người mới tiếp theo."

**Thao tác:** mở trang GitHub của repo trong 5 giây, cho thấy cây thư mục `BE/` và `FE/`, rồi chuyển sang ArchTime.

---

### Cảnh 1. Owner tạo tổ chức và workspace (1:00 → 3:00) · Chị Lan

**Thao tác:**
1. Vào **Tổ chức**, tạo tổ chức **FreshMarket Tech**.
2. Trong tổ chức, bấm **Tạo không gian làm việc**:
   - Tên: **FreshMarket**
   - URL repository: `https://github.com/KY7SIEUCANG/ORGANIC-PRODUCE-DISTRIBUTION`
   - Repo công khai nên không cần token.
3. Lưu. **Chưa** bấm thu thập dữ liệu, vì việc đó để người mới làm.

**Lời thoại:**
> "Chị Lan là CTO. Chị chỉ cần dán URL repo. Chị không cần tự đọc code, việc đó giao cho người mới."

**Kỳ vọng:** workspace mới xuất hiện trong tổ chức, trạng thái chưa mining.

---

### Cảnh 2. Mời người mới bằng một lời mời duy nhất (3:00 → 4:00) · Chị Lan

**Thao tác:**
1. Trong trang tổ chức, mời **email của Minh**. Ở mục **Thêm vào workspace**, chọn *FreshMarket* với vai trò **project-maintainer**, rồi **Gửi lời mời**.
2. Mời tiếp **email của Huy**. Ở mục **Thêm vào workspace**, chọn *FreshMarket* với vai trò **developer-analyst**, rồi **Gửi lời mời**.

**Lời thoại:**
> "Một lời mời cho cả tổ chức lẫn workspace, một lần chấp nhận. Minh sẽ là người quản lý workspace, còn Huy là người mới
> vào để học."

**Kỳ vọng:** cả hai hiện ở trạng thái *đang mời*.

---

### Cảnh 3. Người mới nhận link và vào tổ chức (4:00 → 5:30) · Minh

**Thao tác:**
1. Chuyển sang hộp thư của Minh và mở thư mời. Bấm link, trang **Lời mời tham gia** hiện ra: *"Lan đã mời bạn vào …"*, kèm vai trò.
2. Minh chưa có tài khoản: bấm tạo tài khoản **bằng đúng email được mời**, kích hoạt, rồi được đưa về lại trang lời mời.
3. Bấm **Chấp nhận lời mời**, rồi **Mở không gian làm việc**.

**Lời thoại:**
> "Lời mời gắn với đúng email được gửi. Nếu Minh đăng nhập nhầm tài khoản khác, hệ thống sẽ nói rõ và không cho nhận."

**Kỳ vọng:** *"Bạn đã tham gia không gian làm việc"*, vai trò project-maintainer.

**Dự phòng:** nếu thư đến chậm, mở link lời mời đã chuẩn bị sẵn từ lần chạy thử, hoặc chiếu video cảnh này.

---

### Cảnh 4. Mining repo (5:30 → 8:30) · Minh

**Thao tác:** trong workspace, bấm **Quản lý**, rồi **Thu thập dữ liệu**. Đây là luồng 4 bước:
1. **Quét lịch sử:** đọc danh sách commit của nhánh `Develop`.
2. **Chạy mining commit:** dựng lại cấu trúc từng phiên bản.
3. **Nhóm tệp thành các thành phần:** gom theo phụ thuộc, không dùng AI.
4. *(Tùy chọn)* **Tinh chỉnh bằng AI** để đặt tên dễ hiểu cho các thành phần (trừ credit).

**Lời thoại** (trong lúc chạy):
> "ArchTime đọc lại lịch sử Git, dựng lại từng phiên bản, rồi tự gom hàng trăm tệp thành vài thành phần dựa trên việc
> tệp nào import tệp nào. Bước gom này không dùng AI. AI chỉ là bước tùy chọn để đặt tên cho dễ đọc."

**Thao tác:** khi bước 2 đang chạy, nói *"Để không bắt mọi người chờ, em mở bản đã chạy xong hôm qua"*, rồi chuyển sang **FreshMarket (đã mining)**.

**Kỳ vọng:** `[số commit đã mining]` commit, `[số thành phần]` thành phần, kèm nhãn cho biết thành phần được tạo thế nào (không AI hay có AI tinh chỉnh).

---

### Cảnh 5. Hiểu kiến trúc trong 5 phút (8:30 → 13:30) · Minh

**5a. Bắt đầu (1')**
- Mở tab **Bắt đầu**: nên đọc gì trước, các quyết định cần biết, hỏi ai.
- **Lời thoại:** "Đây là trang đầu tiên một người mới nên mở."

**5b. Container (1')**
- **Kỳ vọng:** Frontend React/Vite, Backend Express, MongoDB, cùng các hệ thống bên ngoài như MoMo, ZaloPay, Google, email. `[xác nhận khi chạy thử]`
- **Lời thoại:** "Chỉ một hình, Minh đã biết hệ thống gồm những khối nào và dựa vào ai bên ngoài."

**5c. Thành phần và Phụ thuộc (1')**
- Mở container Backend để xem các thành phần, rồi bấm vào một thành phần để xem nó dùng ai và ai dùng nó.
- **Lời thoại:** "Đường nối dày nghĩa là nhiều import. Bấm vào sẽ thấy đúng các tệp và các dòng gây ra phụ thuộc đó."

**5d. Luồng chức năng: đi theo một lần thanh toán MoMo (2')**
- Mở tab **Luồng chức năng**, chọn `POST /api/momo/create-payment` (nếu lúc chạy thử không thấy endpoint này thì chọn `POST /api/orders`).
- Đi từng bước: route, rồi `MoMoController`, rồi `momo.service`, rồi các model `Order`, `Payment`, `Transaction`, `Cart`.
- Mở tab **Màn hình** để thấy phía FE: `CheckoutPage` gọi tới endpoint này.
- **Lời thoại:**
  > "Muốn sửa lỗi thanh toán, Minh không phải grep cả repo. Từ nút Thanh toán trên giao diện, đi một mạch tới chỗ ghi
  > xuống database. Và để ý: controller ghi thẳng vào model, không qua tầng service. Lát nữa mình sẽ biến điều này
  > thành một luật."

**Dự phòng:** nếu luồng không đi tới dữ liệu, dùng ảnh chụp từ lần chạy thử, và nói rõ *"ArchTime chỉ ghi những gì nó chứng minh được từ code"*.

---

### Cảnh 6. Hỏi AI về code (13:30 → 15:00) · Minh

**Thao tác:** bấm **Hỏi AI** (Ctrl+J). Hỏi một trong hai câu:
- *"Đơn mua nhóm được đặt ở đâu, và tiền ví của từng thành viên được giữ như thế nào?"*
- *"Khi MoMo gọi lại sau thanh toán, đơn hàng được cập nhật ở đâu?"*

**Kỳ vọng:**
- Câu 1: câu trả lời nhắc tới `group.controller` / `group.service` (`holdWalletShare`, `placeGroupOrder`) và có trích dẫn tới tệp thật.
- Câu 2: câu trả lời nhắc tới `MoMoController.handleCallback`.
- `[chép câu trả lời thật khi chạy thử]`

**Lời thoại:**
> "AI trả lời dựa trên kiến trúc đã mining của chính workspace này, có trích dẫn tệp để kiểm chứng, chứ không đoán."

---

### Cảnh 7. Đặt luật kiến trúc và kiểm tra tuân thủ (15:00 → 17:30) · Minh

**Thao tác:**
1. Vào **Quản lý**, mở **Quy tắc kiến trúc**. Thêm luật: thành phần chứa controller/HTTP **không được phụ thuộc trực tiếp** vào thành phần model/dữ liệu, mà phải đi qua tầng service. Dùng **tên thành phần thật** đã ghi ở bước chuẩn bị.
2. Mở **Kết quả kiểm tra tuân thủ** (conformance).

**Kỳ vọng:** có finding trỏ tới các controller `order`, `payment`, `wallet`, `momo`, `shipper`, `subscription`. Số finding: `[ghi khi chạy thử]`.

**Lời thoại:**
> "Đây là nợ kỹ thuật có thật trong repo. Từ giờ mỗi commit mới vi phạm luật này sẽ bị chỉ ra ngay, trước khi nó trở
> thành thói quen."

**Lưu ý:** cách mining gom thành phần quyết định luật viết thế nào. Nếu controller và model bị gom chung một thành phần, hãy chọn luật khác giữa hai thành phần tách biệt thật, ví dụ Frontend không được gọi thẳng vào Backend data.

---

### Cảnh 8. So sánh hai phiên bản (17:30 → 19:00) · Minh

**Thao tác:** mở **So sánh phiên bản** và chọn `[hash 1]` (trước khi tích hợp MoMo) với `[hash 2]` (sau khi tích hợp).

**Kỳ vọng:** thấy những thành phần hoặc phụ thuộc xuất hiện cùng với MoMo và ví. `[ghi khi chạy thử]`

**Lời thoại:**
> "Kiến trúc không đứng yên. So sánh cho thấy tính năng thanh toán đã kéo theo những phụ thuộc mới nào, và ai là
> người thêm chúng."

---

### Cảnh 9. Minh soạn lộ trình học cho người mới tiếp theo (19:00 → 22:00) · Minh

**Thao tác:**
1. Vào **Học tập**, mở **Quản lý lộ trình**, chọn workspace **FreshMarket**, rồi bấm **Lộ trình mới**.
   - **Chỉ cho khán giả** dòng thông tin: *"Dựa trên kiến trúc đã mining của workspace FreshMarket ở commit …"*.
2. Tiêu đề: **Tuần 1: từ giỏ hàng tới thanh toán MoMo**.
3. Bấm **Tạo bản nháp từ mã nguồn**. Hệ thống tạo các bước theo thứ tự đọc, không dùng AI.
4. Bấm **Tour từ sơ đồ** để thêm các bước tour C4 ở đầu lộ trình.
5. *(Tùy chọn, trừ credit)* bấm **Viết bằng AI**. Mỗi câu có nhãn FACT/INFERENCE/UNKNOWN, kèm câu hỏi gợi ý cho từng thành phần.
6. **+ Câu hỏi:** *"Khi MoMo gọi lại sau thanh toán, đơn được cập nhật ở đâu?"* Đáp án đúng: `MoMoController.handleCallback`. Thêm 2 đáp án sai có vẻ hợp lý.
7. **Chấm điểm:** điểm đạt 60%, 2 lần trả lời mỗi câu, hiện đáp án khi đã hết lượt.
8. Chọn **Đã xuất bản**, bấm **Tạo lộ trình**. Bấm **Người học**, rồi **Giao lộ trình** cho **Huy**.

**Lời thoại:**
> "Kinh nghiệm Minh vừa có trong 15 phút được đóng gói lại cho người sau. Bản nháp dựng từ kiến trúc thật. AI chỉ gợi ý,
> và mọi câu AI viết đều có nhãn là sự thật hay suy luận. Người quyết định cuối cùng vẫn là mentor."

---

### Cảnh 10. Huy học và mentor theo dõi (22:00 → 24:30) · Huy, rồi Minh

**Thao tác (Huy, cửa sổ ẩn danh):**
1. Mở thư mời của Huy và **Chấp nhận lời mời** (tạo tài khoản bằng đúng email).
2. Vào **Học tập**, mở **Việc học của tôi**, rồi mở lộ trình **Tuần 1**.
   - **Kỳ vọng:** có dòng *"Workspace: FreshMarket"* và thẻ *"Kiến trúc đã mining"*.
3. Mở một bước tour: sơ đồ mở đúng chỗ. Bấm **Đánh dấu đã xong**.
4. Câu hỏi MoMo: cố tình chọn sai một lần. **Kỳ vọng:** *"Còn 1 lần thử"*, chưa lộ đáp án. Lần hai chọn đúng.

**Thao tác (Minh):**
- Mở **Người học** của lộ trình: thấy tiến độ và điểm của Huy, cùng **Các lần trả lời**.
- Khi Huy làm xong, chuông thông báo báo Huy đã hoàn thành.

**Lời thoại:**
> "Mentor không phải hỏi 'em học tới đâu rồi'. Tiến độ, điểm, và cả những câu người mới hay sai đều hiện ở đây."

---

### Cảnh 11. Kết (24:30 → 25:00)

**Lời thoại:**
> "Từ một URL repo: Chị Lan mời người, Minh tự mining, hiểu kiến trúc, đặt luật, rồi soạn lộ trình, và Huy học có
> chấm điểm. Mọi thứ đều dựa trên code thật của workspace, có trích dẫn để kiểm chứng. Đó là ArchTime."

---

## 5. Khi bị chậm thì bỏ gì

| Thứ tự bỏ | Bước | Tiết kiệm |
|---|---|---|
| 1 | Cảnh 8, So sánh phiên bản | 1:30 |
| 2 | Bước 5 của cảnh 9, Viết bằng AI | 0:45 |
| 3 | Cảnh 5c, Phụ thuộc | 1:00 |
| 4 | Cảnh 6, Hỏi AI (chiếu ảnh chụp thay thế) | 1:00 |

Không bỏ: cảnh 3 (nhận link), cảnh 4 (mining), cảnh 5d (luồng MoMo), cảnh 9 và 10 (lộ trình). Đây là xương sống của câu chuyện.

## 6. Câu hỏi hội đồng có thể đặt

| Câu hỏi | Gợi ý trả lời |
|---|---|
| Repo private thì sao? | Gắn thông tin xác thực (token) của tổ chức khi tạo workspace. |
| AI có đọc mã nguồn không? | Bước gom thành phần không dùng AI. Các tính năng AI chỉ nhận metadata (tên, đường dẫn tệp, số liệu) và câu nào nhắc tới thứ không có thật sẽ bị loại. |
| Có 2 repo (FE riêng, BE riêng) thì sao? | Mỗi repo là một workspace. Lộ trình, AI và mọi nút đều chỉ dựa trên kiến trúc của workspace mà lộ trình thuộc về, và trang lộ trình ghi rõ workspace và commit. |
| Code thay đổi thì lộ trình có cũ không? | Bước nào trỏ tới thành phần đã đổi sẽ được đánh dấu "có thể đã cũ". Mentor sửa rồi xuất bản phiên bản mới, người đang học bản cũ vẫn học tiếp hoặc được chuyển sang bản mới. |
| Mining mất bao lâu? | Với repo này là `[thời gian khi chạy thử]`, và chỉ chạy lại cho các commit mới. |
