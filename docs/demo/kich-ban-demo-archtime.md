# Kịch bản demo: ArchTime tự phân tích chính mình

**Repo dùng để demo:** <https://github.com/Capstone-ArchTime/ArchTime>. Repo công khai, nhánh mặc định `Develop`, khoảng 511 commit (tính đến 24/12/2026).

**Câu chuyện:** nhóm dùng ArchTime để mining chính codebase của ArchTime. Một người mới được mời vào tổ chức, nhận link, tự mining repo, hiểu kiến trúc Clean Architecture của dự án, đặt luật cho các tầng, rồi soạn lộ trình học cho người mới tiếp theo. Người mới tiếp theo học xong lộ trình và mentor thấy kết quả.

**Thời lượng:** khoảng **25 phút**. Mỗi cảnh có mốc thời gian, lời thoại, thao tác, kết quả cần thấy và phương án dự phòng.

> **Quy ước:** "Kỳ vọng" là điều cần thấy trên màn hình. Mọi con số (số commit đã mining, số thành phần, tên thành phần,
> số finding) **phải được ghi lại từ lần chạy thử**, không đọc theo trí nhớ hay theo tài liệu này. Ô `[ghi khi chạy thử]` là chỗ điền.

---

## 1. Repo này là gì (để người trình bày nắm trước)

| Phần | Công nghệ | Nằm ở |
|---|---|---|
| Frontend | React 19 + Ant Design 6 + Vite | `FE/src/pages`, `FE/src/features`, `FE/src/components` |
| Backend | Express + Mongoose + TypeScript, chia 4 tầng Clean Architecture | `BE/src/domain`, `application`, `infrastructure`, `presentation` |
| Mining | Đọc lịch sử Git bằng `simple-git`, dựng lại từng phiên bản | `BE/src/infrastructure/services/MiningService.ts` |
| AI | Claude và các model tương thích OpenAI, chọn model theo chính sách tổ chức | `BE/src/infrastructure/llm/registry.ts` (`LlmModelRegistry`) |
| Bên ngoài | MongoDB, GitHub (OAuth + API), nhà cung cấp AI, payOS / VNPay / MoMo, email (nodemailer), Jira | `infrastructure/billing`, `infrastructure/jira`, `infrastructure/llm` |

**Điểm kiến trúc đáng nói (đã kiểm tra trên code ngày 26/12/2026):**
- **`domain` không import tầng nào bên ngoài**, và **`application` không import `infrastructure`**. Nó chỉ dùng các *port* (interface) đặt ở `domain/interfaces`. Có một test tự động canh luật này: `BE/tests/clean-architecture-boundaries.test.mjs`.
- **7/22 controller ở `presentation` gọi thẳng vào `infrastructure`**, vì đó là chỗ nối service thật vào use case. Ví dụ `OnboardingController` truyền `OnboardingGuideService` và `OnboardingProseService` vào `OnboardingGuideUseCase`.
- Cả hai điều trên là chất liệu cho cảnh 7. Một luật đang được giữ đúng, sẽ cho 0 vi phạm. Một luật chặt hơn sẽ lộ ra đúng chỗ dự án chấp nhận phá lệ.

**Luồng nên đi theo ở cảnh 5:**
- Nút **Thu thập dữ liệu** trên FE gọi `POST /api/projects/:id/mine`.
- Route này đi qua `ProjectController.mineProject`, rồi `MineProjectUseCase`, rồi hàng đợi job mining và `MiningService`.
- Câu nói khi demo: *"ArchTime đang lần theo chính đường đi của nút mà ta vừa bấm."*

---

## 2. Nhân vật và tài khoản

| Nhân vật | Vai trò trong ArchTime | Việc trong câu chuyện | Mở ở |
|---|---|---|---|
| **Chị Lan**, trưởng nhóm | Owner của tổ chức *Capstone ArchTime* | Tạo tổ chức và workspace, gửi lời mời | Chrome profile 1 |
| **Anh Minh**, thành viên mới phụ trách BE | `project-maintainer` của workspace *ArchTime* | Nhận link, mining, đặt luật, soạn lộ trình | Chrome profile 2 |
| **Huy**, thành viên mới | `developer-analyst` của workspace *ArchTime* | Học lộ trình | Cửa sổ ẩn danh |

- Mỗi nhân vật cần một **email nhận được thư thật**, vì lời mời gửi qua email và chỉ email được mời mới chấp nhận được.
- Chị Lan đăng nhập sẵn. Minh và Huy **chưa có tài khoản**, sẽ tạo trong lúc demo bằng đúng email được mời.

---

## 3. Chuẩn bị (ít nhất 1 ngày trước)

- [ ] **Môi trường demo riêng.** Không dùng DB Atlas dùng chung của nhóm. Khi khởi động, BE sẽ khôi phục các job mining dở dang và chạy migration trên DB nó trỏ tới. Tắt cổng thanh toán thật (`BILLING_SIMULATOR=true`).
- [ ] **AI:** tổ chức có model mặc định và còn credit. Các nút "Tinh chỉnh bằng AI", "Hỏi AI", "Viết bằng AI" đều trừ credit thật.
- [ ] **Chạy thử toàn bộ một lần**, từ cảnh 1 đến cảnh 10, trên một tổ chức nháp, và ghi lại:
  - Thời gian "Quét lịch sử" và "Chạy mining" với khoảng 511 commit (repo khoảng 57 MB): `[ghi khi chạy thử]`.
  - Số commit đã mining, số thành phần sau khi nhóm, tên các thành phần: `[ghi khi chạy thử]`.
  - Sơ đồ thành phần 5 tầng, 3 quy tắc và một lần "Chạy kiểm tra" đã làm xong theo phần *Chuẩn bị* của cảnh 7 (luật viết trên sơ đồ vẽ tay, không phải trên kết quả mining).
  - Hai commit để So sánh. Gợi ý: `4295b0b` (PR #146, trang Simple/Expert) và `8a9e366` (PR #150, Feature Journey). Nếu hai commit này không được mining thành snapshot, chọn hai snapshot gần nhất: `[hash 1]` và `[hash 2]`.
  - Luồng `POST /api/projects/:id/mine` có hiện trong "Luồng chức năng" và đi tới đâu: `[ghi khi chạy thử]`.
  - Số finding của hai luật ở cảnh 7: `[ghi khi chạy thử]`.
- [ ] **Bản "nấu sẵn" (cooking show):** giữ lại workspace đã mining xong của lần chạy thử, đặt tên *ArchTime (đã mining)*. Trên sân khấu chỉ bấm bắt đầu mining rồi chuyển sang bản này.
- [ ] **Dự phòng cuối cùng:** ArchTime có sẵn bản mẫu C4 của chính nó, *"Demo · ArchTime C2/C3 (demo data)"*. Nếu mining hỏng hẳn, cảnh 5 vẫn chiếu được trên bản mẫu này, nhưng phải nói rõ đó là dữ liệu mẫu.
- [ ] **Quay video** từng cảnh của lần chạy thử, và chụp ảnh: kết quả mining, sơ đồ thành phần, luồng mining, câu trả lời AI, finding, lộ trình.
- [ ] Mở sẵn các tab: hộp thư của Minh, hộp thư của Huy, trang GitHub của repo.

---

## 4. Kịch bản

### Cảnh 0. Mở đầu (0:00 → 1:00)

**Lời thoại:**
> "Cách tốt nhất để chứng minh một công cụ đọc kiến trúc là cho nó đọc chính nó. Hôm nay tụi em đưa repo ArchTime, hơn
> 500 commit, vào ArchTime, và xem một thành viên mới đi từ con số 0 tới chỗ hiểu kiến trúc và dẫn dắt người mới tiếp theo."

**Thao tác:** mở trang GitHub của repo trong 5 giây, cho thấy hai thư mục `BE/` và `FE/`, rồi chuyển sang ArchTime.

---

### Cảnh 1. Owner tạo tổ chức và workspace (1:00 → 3:00) · Chị Lan

**Thao tác:**
1. Vào **Tổ chức**, tạo tổ chức **Capstone ArchTime**.
2. Trong tổ chức, bấm **Tạo không gian làm việc**:
   - Tên: **ArchTime**
   - URL repository: `https://github.com/Capstone-ArchTime/ArchTime`
   - Repo công khai nên không cần token.
3. Lưu. **Chưa** bấm thu thập dữ liệu, vì việc đó để người mới làm.

**Lời thoại:**
> "Trưởng nhóm chỉ cần dán URL repo, không cần tự đọc code."

**Kỳ vọng:** workspace mới xuất hiện trong tổ chức, trạng thái chưa mining.

---

### Cảnh 2. Mời người mới bằng một lời mời duy nhất (3:00 → 4:00) · Chị Lan

**Thao tác:**
1. Trong trang tổ chức, mời **email của Minh**. Ở mục **Thêm vào workspace**, chọn *ArchTime* với vai trò **project-maintainer**, rồi **Gửi lời mời**.
2. Mời tiếp **email của Huy**. Ở mục **Thêm vào workspace**, chọn *ArchTime* với vai trò **developer-analyst**, rồi **Gửi lời mời**.

**Lời thoại:**
> "Một lời mời cho cả tổ chức lẫn workspace, một lần chấp nhận."

**Kỳ vọng:** cả hai hiện ở trạng thái *đang mời*.

---

### Cảnh 3. Người mới nhận link và vào tổ chức (4:00 → 5:30) · Minh

**Thao tác:**
1. Chuyển sang hộp thư của Minh và mở thư mời. Bấm link, trang **Lời mời tham gia** hiện ra, ghi người mời và vai trò.
2. Minh chưa có tài khoản: bấm tạo tài khoản **bằng đúng email được mời**, kích hoạt, rồi được đưa về lại trang lời mời.
3. Bấm **Chấp nhận lời mời**, rồi **Mở không gian làm việc**.

**Lời thoại:**
> "Lời mời gắn với đúng email được gửi. Đăng nhập nhầm tài khoản khác thì hệ thống nói rõ và không cho nhận."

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
> "ArchTime đọc lại lịch sử Git của chính nó, dựng lại từng phiên bản, rồi tự gom hàng trăm tệp thành vài thành phần
> dựa trên việc tệp nào import tệp nào. Bước gom này không dùng AI."

**Thao tác:** khi bước 2 đang chạy, nói *"Để không bắt mọi người chờ, em mở bản đã chạy xong hôm qua"*, rồi chuyển sang **ArchTime (đã mining)**.

**Kỳ vọng:** `[số commit đã mining]` commit, `[số thành phần]` thành phần, kèm nhãn cho biết thành phần được tạo thế nào.

---

### Cảnh 5. Hiểu kiến trúc trong 5 phút (8:30 → 13:30) · Minh

**5a. Bắt đầu (1')**
- Mở tab **Bắt đầu**: nên đọc gì trước, các quyết định cần biết, hỏi ai.

**5b. Container (1')**
- **Kỳ vọng:** Frontend React/Vite, Backend Express, MongoDB, cùng các hệ thống bên ngoài như GitHub, nhà cung cấp AI, cổng thanh toán, email. `[xác nhận khi chạy thử]`
- **Lời thoại:** "Một hình, đủ để biết hệ thống gồm những khối nào và dựa vào ai bên ngoài."

**5c. Thành phần và Phụ thuộc (1')**
- Mở container Backend. **Kỳ vọng:** các thành phần phản ánh 4 tầng `domain`, `application`, `infrastructure`, `presentation`, hoặc các mảng nghiệp vụ như mining, onboarding, billing. `[ghi khi chạy thử]`
- Bấm vào một thành phần để xem nó dùng ai và ai dùng nó.
- **Lời thoại:** "Mũi tên chỉ đi vào trong, về phía domain. Đó là Clean Architecture, và ArchTime vẽ lại được điều đó từ import thật, không từ tài liệu."

**5d. Luồng chức năng: đi theo chính nút "Thu thập dữ liệu" (2')**
- Mở tab **Luồng chức năng** và chọn `POST /api/projects/:id/mine`.
- Đi từng bước: route trong `project.routes.ts`, rồi `ProjectController.mineProject`, rồi `MineProjectUseCase`, rồi hàng đợi job mining và `MiningService`.
- Mở tab **Màn hình** để thấy phía FE: nút **Thu thập dữ liệu** gọi tới endpoint này.
- **Lời thoại:**
  > "Đây chính là cái nút em vừa bấm ở cảnh 4. Từ nút trên giao diện, đi một mạch qua controller, use case, tới service
  > đọc Git. Người mới muốn sửa lỗi mining biết ngay phải mở tệp nào."

**Dự phòng:** nếu luồng không đi tới cuối, dùng ảnh chụp từ lần chạy thử, và nói rõ *"ArchTime chỉ ghi những gì nó chứng minh được từ code"*.

---

### Cảnh 6. Hỏi AI về code (13:30 → 15:00) · Minh

**Thao tác:** bấm **Hỏi AI** (Ctrl+J). Hỏi một trong hai câu:
- *"Nếu server khởi động lại giữa chừng, job mining đang chạy dở được xử lý thế nào?"*
- *"Model AI nào một workspace được dùng là do đâu quyết định?"*

**Kỳ vọng:**
- Câu 1: câu trả lời nhắc tới `MiningService` (khôi phục job bị gián đoạn khi khởi động) và có trích dẫn tới tệp thật.
- Câu 2: câu trả lời nhắc tới `LlmModelRegistry.resolveForProject`.
- `[chép câu trả lời thật khi chạy thử]`

**Lời thoại:**
> "AI trả lời dựa trên kiến trúc đã mining của chính workspace này, có trích dẫn tệp để kiểm chứng."

---

### Cảnh 7. Đặt luật kiến trúc và kiểm tra tuân thủ (15:00 → 17:30) · Minh

**Cách hệ thống làm (người trình bày cần nắm):**
- Luật được viết giữa các thành phần của **sơ đồ thành phần đã vẽ và đã xác nhận**, không viết trên các thành phần do mining gom.
- Mỗi thành phần có **đường dẫn** (path prefix) cho biết tệp nào thuộc về nó.
- Việc kiểm tra chỉ xét **các commit được mining sau lúc xác nhận sơ đồ** (commit nền, *baseline*). Mỗi commit đó được so toàn bộ với sơ đồ, nên vi phạm có sẵn từ trước vẫn hiện ra.

**Chuẩn bị trước buổi demo (làm một lần, giữ lại trong bản "nấu sẵn"):**
1. **Quản lý → Sơ đồ thành phần.** Bấm **Thêm thành phần** 5 lần, mỗi thành phần kèm **đường dẫn**:

   | Thành phần | Đường dẫn |
   |---|---|
   | Domain | `BE/src/domain` |
   | Application | `BE/src/application` |
   | Infrastructure | `BE/src/infrastructure` |
   | Presentation | `BE/src/presentation` |
   | Shared | `BE/src/shared` |

2. Bấm **Thêm phụ thuộc** cho các hướng được phép (đếm theo import thật ngày 26/12/2026):
   - Application → Domain
   - Infrastructure → Domain
   - Infrastructure → Application
   - Presentation → Domain
   - Presentation → Application
   - Application / Infrastructure / Presentation / Domain → Shared

   **Không** khai báo Presentation → Infrastructure, vì đó là thứ cần bắt.
3. **Lưu nháp**, rồi **Xác nhận sơ đồ**. Commit mới nhất đã mining lúc này trở thành commit nền.
4. **Quản lý → Quy tắc kiến trúc → Định nghĩa quy tắc**, tạo 3 quy tắc:

   | Tên quy tắc | Nguồn → Đích | Ràng buộc | Mức độ | Lý do |
   |---|---|---|---|---|
   | Domain đứng độc lập | Domain → Infrastructure | Cấm | Lỗi | Domain không biết DB, AI hay HTTP |
   | Use case chỉ dùng port | Application → Infrastructure | Cấm | Lỗi | Application chỉ dùng interface ở domain/interfaces |
   | Controller không gọi thẳng service | Presentation → Infrastructure | Cấm | Cảnh báo | Nối service thật nên nằm ở composition root |

5. **Cần ít nhất 1 commit mới sau commit nền.** Bấm **Mining** để lấy commit mới của `Develop`. Nếu `Develop` không có commit mới, nhóm merge một PR nhỏ (ví dụ chính tài liệu kịch bản này), rồi Mining.
6. **Quản lý → Kiểm tra tuân thủ → Chạy kiểm tra.** Ghi lại kết quả.

**Kỳ vọng** (ước tính từ import thật trên code, phải xác nhận khi chạy thử):
- **Domain đứng độc lập: 0 vi phạm.** `domain` không import tầng ngoài nào.
- **Use case chỉ dùng port: 0 vi phạm.** `application` chỉ nhắc `infrastructure` trong comment.
- **Controller không gọi thẳng service: có vi phạm.**
  - 26 tệp ở `presentation` import `infrastructure`: 7 controller, 1 middleware, 18 route.
  - 19 trong số đó chỉ là `import type`. Con số thật phụ thuộc vào việc trình trích xuất có tính `import type` hay không: `[ghi khi chạy thử]`.
- **Có thể có thêm vi phạm "phụ thuộc chưa khai báo":** `shared/types/express.d.ts` import cả `domain` và `application`. Đây là một phát hiện thật, đáng nói.

**Trên sân khấu (2:30):**
1. Mở **Sơ đồ thành phần** đã xác nhận (15s): "5 tầng, mỗi tầng gắn với một thư mục."
2. Mở **Quy tắc kiến trúc** (45s). Hoặc tạo trực tiếp quy tắc thứ 3 trước mặt hội đồng, hoặc chỉ vào 3 quy tắc đã có.
3. Mở **Kiểm tra tuân thủ** (1:30): hai quy tắc đầu 0 vi phạm, quy tắc thứ 3 có vi phạm. Bấm vào một vi phạm để thấy đúng tệp và dòng import, ví dụ `OnboardingController.ts` import `OnboardingGuideService`.

**Lời thoại:**
> "Hai luật quan trọng nhất của Clean Architecture đang được giữ đúng. Dự án còn có test tự động canh chúng. Luật thứ
> ba cho thấy chỗ dự án chủ động phá lệ: controller là nơi nối service thật vào use case. ArchTime không phán xét, nó
> chỉ cho thấy rõ ranh giới bị vượt ở đâu, ở tệp nào, để nhóm quyết định chấp nhận hay sửa. Và từ giờ, mỗi commit mới
> đều được kiểm tra lại."

**Lưu ý:**
- Khi đã có sơ đồ vẽ tay, **lộ trình học ở cảnh 9 sẽ dựa trên sơ đồ này** thay vì kiến trúc mining. Dòng thông tin trên trang soạn sẽ ghi *"Dựa trên sơ đồ thành phần đã vẽ…"*.
- Bản nháp lộ trình khi đó đi theo 5 tầng: Domain, Application, Infrastructure, Presentation, Shared. Câu hỏi ở cảnh 9 càng khớp hơn.

---

### Cảnh 8. So sánh hai phiên bản (17:30 → 19:00) · Minh

**Thao tác:** mở **So sánh phiên bản** và chọn `[hash 1]` với `[hash 2]`, gợi ý `4295b0b` (PR #146) và `8a9e366` (PR #150).

**Kỳ vọng:** thấy những thành phần hoặc phụ thuộc thay đổi khi thêm Feature Journey. `[ghi khi chạy thử]`

**Lời thoại:**
> "Kiến trúc không đứng yên. So sánh cho thấy một pull request đã thêm hay bỏ những phụ thuộc nào."

---

### Cảnh 9. Minh soạn lộ trình học cho người mới tiếp theo (19:00 → 22:00) · Minh

**Thao tác:**
1. Vào **Học tập**, mở **Quản lý lộ trình**, chọn workspace **ArchTime**, rồi bấm **Lộ trình mới**.
   - **Chỉ cho khán giả** dòng ghi lộ trình dựa trên kiến trúc nào. Sau cảnh 7 đó là *"Dựa trên sơ đồ thành phần đã vẽ của workspace ArchTime"*. Nếu bỏ cảnh 7 thì là *"Dựa trên kiến trúc đã mining … ở commit …"*.
2. Tiêu đề: **Tuần 1: một lần mining chạy thế nào**.
3. Bấm **Tạo bản nháp từ mã nguồn**. Hệ thống tạo các bước theo thứ tự đọc, không dùng AI.
4. Bấm **Tour từ sơ đồ** để thêm các bước tour C4 ở đầu lộ trình.
5. *(Tùy chọn, trừ credit)* bấm **Viết bằng AI**. Mỗi câu có nhãn FACT/INFERENCE/UNKNOWN, kèm câu hỏi gợi ý cho từng thành phần.
6. **+ Câu hỏi:** *"Tầng nào không được import tầng infrastructure?"* Đáp án đúng: `application` (và `domain`). Thêm 2 đáp án sai: `presentation`, `shared`.
7. **Chấm điểm:** điểm đạt 60%, 2 lần trả lời mỗi câu, hiện đáp án khi đã hết lượt.
8. Chọn **Đã xuất bản**, bấm **Tạo lộ trình**. Bấm **Người học**, rồi **Giao lộ trình** cho **Huy**.

**Lời thoại:**
> "Kinh nghiệm Minh vừa có trong 15 phút được đóng gói lại cho người sau. Bản nháp dựng từ kiến trúc thật. AI chỉ gợi ý,
> mọi câu AI viết đều có nhãn là sự thật hay suy luận, và mentor là người quyết định cuối cùng."

---

### Cảnh 10. Huy học và mentor theo dõi (22:00 → 24:30) · Huy, rồi Minh

**Thao tác (Huy, cửa sổ ẩn danh):**
1. Mở thư mời của Huy và **Chấp nhận lời mời** (tạo tài khoản bằng đúng email).
2. Vào **Học tập**, mở **Việc học của tôi**, rồi mở lộ trình **Tuần 1**.
   - **Kỳ vọng:** có dòng *"Workspace: ArchTime"* và thẻ *"Kiến trúc đã mining"*.
3. Mở một bước tour: sơ đồ mở đúng chỗ. Bấm **Đánh dấu đã xong**.
4. Câu hỏi về các tầng: cố tình chọn `presentation` (sai). **Kỳ vọng:** *"Còn 1 lần thử"*, chưa lộ đáp án. Lần hai chọn đúng.

**Thao tác (Minh):**
- Mở **Người học** của lộ trình: thấy tiến độ và điểm của Huy, cùng **Các lần trả lời**.
- Khi Huy làm xong, chuông thông báo báo Huy đã hoàn thành.

**Lời thoại:**
> "Mentor không phải hỏi 'em học tới đâu rồi'. Tiến độ, điểm, và cả những câu người mới hay sai đều hiện ở đây."

---

### Cảnh 11. Kết (24:30 → 25:00)

**Lời thoại:**
> "ArchTime vừa đọc chính nó: Lan mời người, Minh tự mining, thấy lại đúng Clean Architecture mà nhóm thiết kế, đặt
> luật, phát hiện chỗ phá lệ, rồi soạn lộ trình, và Huy học có chấm điểm. Tất cả từ một URL repo."

---

## 5. Khi bị chậm thì bỏ gì

| Thứ tự bỏ | Bước | Tiết kiệm |
|---|---|---|
| 1 | Cảnh 8, So sánh phiên bản | 1:30 |
| 2 | Bước 5 của cảnh 9, Viết bằng AI | 0:45 |
| 3 | Cảnh 5c, Phụ thuộc | 1:00 |
| 4 | Cảnh 6, Hỏi AI (chiếu ảnh chụp thay thế) | 1:00 |

Không bỏ: cảnh 3 (nhận link), cảnh 4 (mining), cảnh 5d (luồng mining), cảnh 7 (luật 1 và luật 2), cảnh 9 và 10 (lộ trình).

## 6. Câu hỏi hội đồng có thể đặt

| Câu hỏi | Gợi ý trả lời |
|---|---|
| Tự phân tích chính mình thì có thiên vị không? | Bước gom thành phần không dùng AI, chỉ dựa vào import thật. Cảnh 7 cho thấy ArchTime chỉ ra cả chỗ chính dự án vượt ranh giới. |
| Repo private thì sao? | Gắn thông tin xác thực (token) của tổ chức khi tạo workspace. |
| AI có đọc mã nguồn không? | Các tính năng AI chỉ nhận metadata (tên, đường dẫn tệp, số liệu), và câu nào nhắc tới thứ không có thật sẽ bị loại. |
| Có 2 repo (FE riêng, BE riêng) thì sao? | Mỗi repo là một workspace. Lộ trình, AI và mọi nút đều chỉ dựa trên kiến trúc của workspace mà lộ trình thuộc về, và trang lộ trình ghi rõ workspace và commit. |
| Code thay đổi thì lộ trình có cũ không? | Bước nào trỏ tới thành phần đã đổi sẽ được đánh dấu "có thể đã cũ". Mentor sửa rồi xuất bản phiên bản mới, người đang học bản cũ vẫn học tiếp hoặc được chuyển sang bản mới. |
| Mining mất bao lâu? | Với repo này là `[thời gian khi chạy thử]`, và chỉ chạy lại cho các commit mới. |
