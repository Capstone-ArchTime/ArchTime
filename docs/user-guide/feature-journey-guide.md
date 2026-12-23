# Hướng dẫn sử dụng: Feature Journey (đi theo một chức năng)

Áp dụng cho bản trên nhánh `feat/feature-journey` từ ngày 22/12/2026 (sau review `da15652`, đã merge vào `Develop` ở PR #150). Ảnh chụp trên snapshot
`7d3619a`, bằng tài khoản thành viên chỉ xem.

Feature Journey trả lời câu hỏi của người mới vào dự án: *"Khi tôi làm việc X trên ứng dụng, mã nào chạy, theo thứ tự nào,
và dữ liệu nằm ở đâu?"* ArchTime dẫn bạn đi qua từng bước, mỗi lần một bước, kèm bằng chứng của từng bước.

> **Đây là tái dựng tĩnh.** Hành trình được dựng lại từ mã nguồn tại commit của snapshot: những lời gọi mà mã thực hiện
> trên đường đó, theo thứ tự chúng nằm trên đường. Đây không phải một request được quan sát khi hệ thống chạy, và thứ tự
> giữa các lời gọi song song không được khẳng định.

**Ba nguồn của lời kể.** Mỗi phần trên màn hình đến từ một nguồn, và màn hình nói rõ nguồn nào:

| Phần | Nguồn | Khi nào có |
|---|---|---|
| Các bước của hành trình, bằng chứng, dòng mã | **Phân tích mã tự động** của ArchTime | Luôn có, với mọi workspace và snapshot |
| Thứ tự đọc (ví dụ ở cảnh cuối) | **Thuật toán phụ thuộc** (`readingOrder`), tính trên snapshot | Khi workspace đã được nhóm thành phần |
| Tên dễ hiểu của chức năng, của một hàm hay một model, câu hỏi và câu trả lời ở cảnh cuối | **Ghi chú do nhóm biên tập** và đã đối chiếu với mã | Chỉ ở đúng repository, commit (hiện là `7d3619a`) và tệp đã đối chiếu |

Ngoài phạm vi của ghi chú (repository khác, snapshot khác như `e44a547`), hành trình chỉ nói điều phân tích tìm được, ví dụ
*Xử lý chính giao việc cho 7 bước khác*, và không đoán mục đích nghiệp vụ.

### Đơn giản và Chuyên gia

Nút *Đơn giản / Chuyên gia* ở góc trên của workspace cũng đổi cách hành trình kể. Thành viên chỉ xem mặc định thấy
*Đơn giản*; quản lý dự án mặc định thấy *Chuyên gia*; lựa chọn được lưu theo tài khoản.

| | Đơn giản | Chuyên gia |
|---|---|---|
| Trên sân khấu | Hình lớn, dưới hình là việc nó làm (*Hỏi máy chủ*, *Điều phối xử lý*, *Đọc ánh xạ kiến trúc*) | Vai trò, tên trong mã, các lời gọi được gom (`.get()`, `+ useEffect · apiRequest`) |
| Câu chú thích | Việc xảy ra, bằng lời thường; middleware chỉ được đếm, không nêu tên | Tên hàm, tệp và dòng, method và đường dẫn, tên middleware |
| Chỗ chưa chắc chắn | Một câu: *ArchTime chưa chắc chắn ở bước này. Mở Bằng chứng để xem vì sao.* | Lý do cụ thể (khớp theo địa chỉ, kết luận theo quy tắc…) |
| Còn gọi, danh sách lời gọi, điều kiện | Không hiện | Có |
| Căn cứ của từng bước, trong ngăn Bằng chứng | Bằng lời: *đọc từ mã*, *suy luận* | FACT, INFERENCE |
| Cảnh cuối | Bảng **Kết luận**: các bước của cách làm, kết quả, ví dụ | **Các lời gọi trong {hàm}**, sắp theo dòng mã |
| *Bằng chứng*, *Toàn bộ luồng*, *Trình chiếu* | Có | Có |

Cả hai chế độ dùng cùng một hành trình, cùng các bước, cùng bằng chứng; Đơn giản chỉ chọn lời khác và giấu chi tiết kỹ
thuật, không bỏ bước nào. Ở cảnh cuối của chế độ Đơn giản, nút **Chi tiết kỹ thuật** chuyển sang Chuyên gia.

Bước chạm dữ liệu được kể theo đúng điều mã cho thấy: **đọc** (*Đọc dữ liệu ánh xạ kiến trúc từ MongoDB — Bước này
lấy dữ liệu đã lưu ra*), **ghi** (*Lưu dữ liệu Notification vào MongoDB — Bước này ghi dữ liệu xuống*), hoặc **dùng mà
chưa rõ chiều** (*Mã không cho biết bước này đọc hay ghi*). Tên kho dữ liệu chỉ hiện khi luồng cho biết model được lưu ở
đâu. Tên model là tên thật trong mã (*Notification*), trừ khi ghi chú đã đối chiếu cho nó một tên dễ hiểu
(`ArchitectureMapping` → *ánh xạ kiến trúc*, chỉ ở `7d3619a`).

Các bước giữa đường được gọi theo vai trò: *Điều phối xử lý* (use case), *Gọi hàm xử lý được truyền vào* (callback),
*Phần xử lý chính bắt tay vào việc* (service). Một hàm phụ mà ghi chú đã đối chiếu giải thích (ví dụ `readingOrder`) hiện
bằng tên và mục đích trong ghi chú: *Xếp thứ tự đọc mã — Đọc một nhóm sau các nhóm nó import…*. Hàm phụ chưa có lời giải
thích thì hiện *Chạy một bước phụ — ArchTime chưa có lời giải thích cho bước này. Mở bằng chứng để xem mã của nó*: ArchTime
không tự suy ra mục đích từ tên hàm.

![Một bước ở chế độ Đơn giản: Điều phối xử lý](img/fj-11-simple-step.jpg)

| Việc | Ở đâu | Mục |
|---|---|---|
| Chọn điều muốn hiểu | *Bắt đầu* → mục 2 hoặc mục 3, hoặc tab *Luồng chức năng* | [1](#1-chọn-điều-bạn-muốn-hiểu) |
| Đi theo hành trình | Sân khấu hành trình | [2](#2-đi-theo-hành-trình) |
| Xem bằng chứng, độ chắc chắn | Nút *Bằng chứng* | [3](#3-bằng-chứng-và-độ-chắc-chắn) |
| Xem toàn bộ luồng, trình chiếu, tự khám phá | Nút *Toàn bộ luồng*, *Trình chiếu*, *Thoát* | [4](#4-toàn-bộ-luồng-trình-chiếu-và-tự-khám-phá) |
| Biết hành trình không nói được gì | | [5](#5-giới-hạn-của-phân-tích-tĩnh) |
| Xem bước đó trên sơ đồ, lùi thời gian, so sánh hai mốc (giao diện mới) | Nút *Xem trong kiến trúc*, thanh thời gian, *So sánh* | [6](#6-giao-diện-mới-bản-đồ-thời-gian-và-so-sánh) |

---

## 1. Chọn điều bạn muốn hiểu

Ở tab *Bắt đầu*, mục **2. Đi theo một chức năng, từng bước** hỏi *"Bạn muốn hiểu điều gì?"* và gợi ý ba chức năng. Bấm
một thẻ là hành trình bắt đầu ngay, không cần chọn gì thêm.

![Mục "Đi theo một chức năng" và nút cạnh "Đọc theo thứ tự này" ở trang Bắt đầu](img/fj-01-start-here.jpg)

**Mỗi thẻ có ba dòng.** Dòng chính nói việc làm và thứ được tải hoặc gửi (*Tải onboarding me khi mở trang*). Dòng phụ là
trang (*Trang Architecture workspace · /workspace/:projectId*). Dòng cuối là request. Khi cùng một trang gửi hai request
mà dòng chính đọc giống nhau, dòng chính được thêm method và phần đường dẫn đủ để phân biệt, ví dụ *(GET …/:orgId)*.
Thẻ, kết quả tìm kiếm và tiêu đề của hành trình dùng cùng một cách gọi tên này.

Với không gian mẫu *archtime (self)*, mục **3. Đọc theo thứ tự này** có thêm nút **ArchTime tính thứ tự này thế nào**. Nút
chỉ hiện khi danh mục tìm thấy đúng trang và đúng request mà nhóm đã khai báo cho mục này (xem *Dành cho nhà phát
triển*). Bấm nút là vào thẳng hành trình *Tính thứ tự đọc mã khi mở trang*. Tên này do nhóm đối chiếu với mã. Request
không có tên đối chiếu thì vẫn dùng tên ghép từ bằng chứng như trên.

Muốn hỏi điều khác, bấm *Câu hỏi khác, hoặc tìm trong mọi trang và API*. Ô tìm kiếm khớp với chữ in trên thẻ (dòng chính
và dòng trang), tên tệp, nhãn nút và đường dẫn. Có dấu hay không dấu đều được: `thu tu doc` tìm ra *Tính thứ tự đọc mã*.

![Tìm "thu tu doc": hai trang cùng gọi request tính thứ tự đọc](img/fj-02-picker.jpg)

- Số kết quả được đếm trước khi cắt. Danh sách hiện 40 kết quả đầu, kèm *đang hiện 40/515* và nút **Xem thêm 40**.
- Mỗi thẻ được ghép từ bằng chứng: tên trang (từ tên component), nhãn nút (khi đọc được nhãn hiển thị), request (method,
  đường dẫn). Ngoài các tên do nhóm đối chiếu, ArchTime không tự đặt tên nghiệp vụ.
- Chỉ những request mà phân tích màn hình nối được với **một** endpoint mới được đưa vào danh sách bắt đầu từ trang.
  Mọi endpoint còn lại vẫn có thể bắt đầu trực tiếp (*Xem tất cả … endpoint*).
- Gợi ý ưu tiên những trang gửi nhiều request riêng nhất, và ưu tiên việc *mở trang*. Các thao tác của phần khung dùng
  chung (ví dụ chuông thông báo trên mọi trang) không được gợi ý như chức năng của một trang.

## 2. Đi theo hành trình

![Sân khấu hành trình, bước request tới server](img/fj-03-stage.jpg)

- **Ba làn**: *Ứng dụng web*, *server* (tên container), *Dữ liệu & hệ thống ngoài*. Hành trình chỉ hiện những làn mà nó
  đi qua. Làn mà hành trình chưa tới được thu nhỏ thành một dải hẹp, rồi mở ra khi tới, nên ở cảnh đầu sân khấu không
  bị hai làn trống chiếm chỗ. Khi bạn rẽ sang một lời gọi khác, các làn của đường ban đầu vẫn giữ nguyên.
- **Mỗi bước một ý.** Bước hiện tại nằm giữa sân khấu và được tô rõ. Bước trước vẫn thấy, bước sau mờ đi, phần còn lại
  rất mờ. Camera tự trượt theo nên không cần kéo hay phóng to.
- **Hình theo vai trò**: trang, khởi động (mở trang, bấm nút), mã ứng dụng web, request, handler, use case, callback,
  service, hàm, dữ liệu, hệ thống ngoài, chạy sau, chưa rõ. Vai trò lấy từ loại nút trong luồng, rồi từ vai trò mà thư
  mục gợi ra. Một ô có số ở góc gom 2–3 lời gọi liền nhau cùng loại. Dòng dưới tên ô ghi đủ các lời gọi đó: cùng một
  class thì ghi các method nối nhau (`.get() → .parse()`), khác class thì ghi `+ tên còn lại`. Tên đầy đủ có ở câu chú
  thích và trong *Bằng chứng*. Lời gọi bạn tự chọn luôn là một cảnh riêng.
- **Đường nối**: nét liền là căn cứ FACT, nét đứt là INFERENCE hoặc kém hơn. Trên đường đang đi có nhãn động từ (*gọi*,
  *await*, *đọc*, *request GET*). Các chấm chạy dọc đường chỉ để dễ nhìn hướng đi, không phải số đo khi chạy thật.
- **Câu chú thích** ở dưới: số bước, vai trò, một câu chính, một câu phụ, và (nếu có) lý do bước này chưa chắc chắn.

### Còn gọi: rẽ sang lời gọi khác (Chuyên gia)

![Cảnh service: Còn gọi, đã mở hết](img/fj-07-more-calls.jpg)

- **Còn gọi** liệt kê những lời gọi khác của mọi ô trong cảnh, kể cả các ô bên trong một cảnh gom. Bốn lời gọi hiện sẵn.
  Nếu còn nữa, nút **+N nữa** mở hết ngay tại chỗ (chuột hoặc Tab rồi Enter); *Thu gọn* đóng lại. Phương thức của chính
  class đó được ghi gọn bằng tên method (`hotspotsFor()`).
- Bấm một lời gọi để đi theo nó. Cạnh số bước hiện **Đang theo {tên} · dòng N** để bạn luôn biết mình đang ở nhánh nào.
  Nếu sau đó bạn chuyển sang Đơn giản, nhãn này thành **Đang ở một nhánh khác** (không có tên hàm, số dòng), và *Về điểm
  rẽ* vẫn ở đó.

### Về điểm rẽ (Chuyên gia)

![Đang theo readingOrder, nút Về điểm rẽ](img/fj-08-branch.jpg)

**Về điểm rẽ** (cạnh số bước, hoặc phím Backspace ở bất kỳ đâu trong hành trình trừ ô nhập chữ) đưa bạn về đúng màn hình
nơi bạn đã chọn: cùng cảnh, cùng trạng thái của danh sách ở cảnh cuối, và tiêu điểm đặt lại trên lời gọi vừa chọn. Rẽ
nhiều lần thì quay lại từng lần một. Mở *Toàn bộ luồng* rồi *Quay lại câu chuyện* không làm mất các điểm rẽ. Đang tự
phát thì việc rẽ sẽ dừng phát.

![Quay về cảnh cuối, danh sách vẫn mở, tiêu điểm ở readingOrder](img/fj-09-back.jpg)

### Cảnh cuối ở chế độ Đơn giản: Kết luận

![Bảng Kết luận ở chế độ Đơn giản](img/fj-12-simple-conclusion.jpg)

Khi nhóm đã viết và đối chiếu một kết luận cho workspace này (xem *Ghi chú đã đối chiếu* bên dưới), cảnh cuối là một bảng:

- **Câu hỏi và câu trả lời ngắn** ở đầu bảng: *ArchTime chọn thứ tự đọc thế nào?* — *Đọc phần nền trước. Các phần phụ
  thuộc vòng vào nhau được đọc cùng một nhóm.*
- **Ba ô ở giữa**, mỗi ô có hình nhỏ: *Bước 1 · Xác định quan hệ phụ thuộc*, *Bước 2 · Xếp thứ tự đọc mã* (*Các phần
  phụ thuộc vòng được đọc cùng nhau. Trong các nhóm đã đủ điều kiện đọc, tức mọi phần nó import đã được đọc, ArchTime
  ưu tiên nhóm có tổng số lượt import từ các nhóm khác cao hơn*), rồi **Kết quả**. Hai ví dụ:
  - A→B, B→C, C→A và D→B: bước 1 là A, B, C (đọc cùng nhau), bước 2 là D.
  - X được một nhóm import 3 lần, Y được hai nhóm import mỗi nhóm 1 lần: X (3 lượt) đứng trước Y (2 lượt). Thuật toán
    đếm số lượt import, không đếm số nhóm dùng nó.
- Mỗi bước có một liên kết **Xem dòng mã**. Nó mở *Bằng chứng* ngay tại lời gọi của bước đó (dòng 185 hoặc 195), cuộn
  tới, tô viền và đặt tiêu điểm. Ở đó có cả dòng nơi hàm được gọi và nơi quy tắc được viết (`componentDependencies` ở
  dòng 16, `readingOrder` ở dòng 87 của `BE/src/domain/onboarding/guide.ts` tại `7d3619a`), kèm link mã nguồn. Tên tệp
  và số dòng chỉ nằm trong *Bằng chứng*, không nằm trên bảng.
- **Trên workspace này**: thứ tự đọc thật ở trang *Bắt đầu*, kèm lý do từng bước (*không dựa vào phần nào*, *sau …*,
  *đọc cùng nhau*). Dòng ghi chú nói rõ: số là thứ tự đọc đề xuất, hai ô cạnh nhau không nhất thiết phụ thuộc nhau. Bên
  dưới có một câu giải thích lấy từ dữ liệu, ví dụ vì sao một nhóm được đọc cùng nhau. Nút **Xem đủ … bước và tên**
  (dùng được bằng bàn phím) mở mọi bước và tên đầy đủ của từng nhóm.
- Phần này đọc hướng dẫn **ở đúng snapshot của hành trình** và chỉ hiện khi luồng có mã snapshot, kết quả trả về đúng
  snapshot đó và cùng commit. Thiếu mã snapshot, khác snapshot hoặc khác commit thì bảng vẽ một hình minh họa quy tắc, ghi
  rõ *Ví dụ*, không phải dữ liệu của workspace.
- **Thanh chú thích** bên dưới không nhắc lại kết luận. Nó ghi *Hết hành trình* và ba nguồn của nội dung: các bước do
  ArchTime tự dựng lại từ mã, thứ tự đọc do thuật toán phụ thuộc tính ra, lời giải thích do nhóm biên tập và đã đối chiếu
  với mã. Bên dưới có nút **Chi tiết kỹ thuật** (chuyển sang Chuyên gia).
- Chỉ có một nút **Bằng chứng**, ở thanh điều khiển như mọi cảnh. Ở cảnh cuối, nút *Tiếp* đổi thành **Khám phá chức năng
  khác**, đưa bạn về danh sách *Bạn muốn hiểu điều gì?*.

Nếu workspace không có kết luận đã đối chiếu, giữa sân khấu chỉ nói phần xử lý chính giao việc cho bao nhiêu bước khác
và rằng chưa có lời giải thích đã đối chiếu. Thanh chú thích ghi *Hết hành trình — Các bước do ArchTime tự dựng lại từ
mã. Nhóm chưa viết lời giải thích cho chức năng này.* Các nút chỉ nằm ở thanh chú thích, mỗi nút một lần: *Bằng chứng*,
*Chi tiết kỹ thuật* (chế độ Chuyên gia liệt kê các bước theo dòng mã) và *Khám phá chức năng khác*. Nút cuối luôn đưa về
trang *Bạn muốn hiểu điều gì?*, kể cả khi bạn vào hành trình từ danh sách *Xem tất cả … endpoint*.

### Cảnh cuối ở chế độ Chuyên gia: Các lời gọi trong {hàm}

![Cảnh cuối của hành trình Tính thứ tự đọc mã](img/fj-05-final.jpg)

Sau bước cuối của đường, cảnh **Xem lại** cho thấy mọi lời gọi của hàm làm việc chính (hàm cuối cùng trên đường gọi từ
hai việc trở lên), **sắp theo dòng mã**. Đây là thứ tự mã được viết, không phải thứ tự chạy đã quan sát. Cảnh chỉ dùng các
cạnh có sẵn trong luồng. Nó không thêm bước nào, cũng không nối dữ liệu với kết quả.

- **Kết luận.** Nếu nhóm đã viết tóm tắt cho hàm này và đối chiếu với mã, câu tóm tắt hiện ở đây kèm *Tóm tắt đã đối
  chiếu với mã · dòng 185, dòng 195*. Ví dụ: *ArchTime xác định phần nào phụ thuộc vào phần nào, rồi dùng các quan hệ đó
  để xếp thứ tự đọc.* Câu này chỉ hiện khi luồng vẫn có đúng các lời gọi nó dẫn, ở đúng các dòng đó. Nếu mã đổi, câu tự
  ẩn và cảnh chỉ nói điều phân tích tìm được: tên hàm, số lời gọi, và rằng phân tích tĩnh không biết mục đích.
- Nút **Bằng chứng** ở thanh điều khiển mở ngăn *Bằng chứng*. Các dòng được dẫn nằm trên cùng, có số dòng và link *Xem mã nguồn* tới
  đúng commit của snapshot.
- **Xem các lời gọi (n)** mở danh sách đầy đủ dạng nút: dùng được bằng chuột, Tab, Enter; Escape đóng. Thẻ trên sân khấu
  chỉ vẽ tối đa 9 dòng (luôn giữ dòng đang theo hoặc đã chọn) và ghi *+N lời gọi nữa: mở danh sách*. Bấm vào thẻ cũng mở
  danh sách. Dòng nào không phải FACT thì có nhãn căn cứ (ví dụ `ArchitectureMapping` là INFERENCE); chân danh sách
  nhắc rằng đây là tái dựng tĩnh.

![Danh sách các lời gọi, sắp theo dòng mã](img/fj-06-list.jpg)

- **Nhánh điều kiện.** Lời gọi nằm trong một nhánh ghi rõ khi nào nó chạy: *khi mapped.length đúng* (sau `?` hoặc trong
  `if`), *khi mapped.length sai* (sau `:` hoặc trong `else`), *khi … là null hoặc undefined* (`??`), *ở case …*, *khi bắt
  được lỗi*. Nếu phân tích không ghi được nhánh, ví dụ dữ liệu cũ trước `flow-v0.4` ghi cả hai vế của `?:` giống nhau,
  dòng đó ghi **Có điều kiện · xem mã**. Biểu thức gốc luôn có trong *Bằng chứng*. ArchTime không đoán nhánh từ tên hàm.
- **Điều khiển**: *Trước*, *Phát/Dừng* (tự sang bước sau mỗi ~3 giây, dừng ở cảnh cuối), *Tiếp* (ở cảnh cuối là *Khám
  phá chức năng khác*), *Bằng chứng*. Có thể dùng
  phím ←/→ và phím cách khi sân khấu đang có tiêu điểm. Bấm vào một ô hoặc một vạch tiến độ để nhảy tới bước đó.
- Nếu hệ điều hành bật *giảm chuyển động*, camera, làn và đường nối không chuyển động.

## 3. Bằng chứng và độ chắc chắn

Nút **Bằng chứng** mở một ngăn bên phải nhưng không đổi bước bạn đang xem.

![Ngăn Bằng chứng của cảnh cuối: dòng 185 và 195 được dẫn trước](img/fj-04-evidence.jpg)

Với mỗi lời gọi gom trong bước, ngăn này cho biết:

- căn cứ của nút và của lời gọi: **FACT** (xác định được từ mã: bằng trình biên dịch TypeScript, hoặc theo kiểu viết trong mã Java, Kotlin), **INFERENCE** (kết luận theo
  quy tắc, có thể sai), **AMBIGUOUS** (nhiều ứng viên, không chọn), **UNKNOWN** (không xác định được);
- tệp và dòng khai báo, nơi gọi, kiểu gọi (gọi trực tiếp, await, không await, chạy sau, trong callback), kèm link *Xem
  mã nguồn*. Đường dẫn dài có thể bị rút gọn, nhưng số dòng luôn hiện;
- nhánh điều kiện của lời gọi bằng lời, kèm biểu thức như viết trong mã;
- các ứng viên khi lời gọi còn mơ hồ, ghi chú của phân tích, và link mở component chứa nó (C3);
- với request: middleware mà route khai báo. Middleware gắn bằng `use()` trên router hoặc app thì không được liệt kê
  (xem *Giới hạn của luồng này*);
- commit, phiên bản phân tích và phiên bản luồng, cùng các giới hạn của luồng.

**Khi mối nối từ trang tới server chưa được xác nhận**, tức request chỉ khớp với route theo địa chỉ, ngăn bằng chứng có
nút **Bắt đầu từ endpoint**. Hành trình phía server được đọc từ chính mã của server, nên nó không phụ thuộc vào mối nối
chưa chắc chắn này.

## 4. Toàn bộ luồng, trình chiếu và tự khám phá

- **Toàn bộ luồng** chuyển sang sơ đồ đầy đủ của luồng: mọi lời gọi, middleware, hàm phụ. Hành trình vẫn được tô sáng.
  Thanh phía trên có *Về điểm rẽ* (khi bạn đã rẽ) và *Quay lại câu chuyện*; bạn quay về đúng bước đang xem.
- **Trình chiếu** ẩn các thanh của không gian làm việc (thanh trên cùng, tab, đường dẫn vị trí) để sân khấu chiếm gần hết
  màn hình. Bấm lại hoặc nhấn Escape để thôi. Escape trong ngăn *Bằng chứng* hay danh sách chỉ đóng ngăn hoặc danh sách đó.
- **Thoát** rời hành trình và mở sơ đồ đầy đủ để tự khám phá: danh sách màn hình hoặc endpoint, thanh công cụ, ô chi
  tiết của từng nút.
- Đường dẫn trên trình duyệt giữ trang, thao tác, request và hành trình, nên có thể gửi link cho người khác. Các điểm rẽ
  và bước đang xem không nằm trong đường dẫn: tải lại trang thì hành trình bắt đầu lại từ cảnh đầu.

## 5. Giới hạn của phân tích tĩnh

- Hành trình cho biết mã **có thể** gọi gì, theo thứ tự nào trên đường. Nó không cho biết một request thật đã chạy qua
  đâu, mất bao lâu, hay nhánh điều kiện nào được chọn ở lần chạy cụ thể.
- Cảnh cuối sắp theo dòng mã. Một lời gọi có thể nằm trong điều kiện, vòng lặp hoặc callback và chạy nhiều lần hoặc
  không chạy.
- Mối nối từ trang tới server theo địa chỉ route là suy luận (INFERENCE). Ngăn *Bằng chứng* nói rõ khi chưa xác nhận.
- Middleware gắn bằng `use()` trên router hoặc app không được liệt kê; lời gọi động (tên ghép lúc chạy, `eval`, tiêm phụ
  thuộc) có thể thiếu hoặc mơ hồ.
- Tên nghiệp vụ và câu kết luận chỉ có ở những chỗ nhóm đã đối chiếu; ở đó luôn ghi rõ là đã đối chiếu và với dòng nào.

---

## 6. Giao diện mới: bản đồ, thời gian và so sánh

> Phần này chỉ có ở bản build bật giao diện mới (`VITE_HYBRID_START=on` hoặc `opt-in`). Bản mặc định vẫn là giao diện cũ,
> nơi mục 1 đến 5 vẫn đúng. Ảnh chụp ngày 22/12/2026, tài khoản thành viên chỉ xem, chế độ *Đơn giản*.

**Đổi giao diện.** Vào *Cài đặt* → *Hiển thị* → *Giao diện*, chọn **Mới** hoặc **Thường dùng**. Có tác dụng ngay, không cần tải lại,
và được nhớ trong trình duyệt đó.

![Chọn giao diện trong Cài đặt](img/fj-23-look.jpg)

### Từ một bước sang sơ đồ, rồi quay lại

1. Ở một bước của hành trình, bấm **Xem trong kiến trúc**. Sơ đồ mở đúng thành phần chứa bước đó; số trên góc mỗi ô là số thứ tự bước.
2. Ngăn bên phải, mục **Trong bước này**, cho biết hàm nào gọi hàm nào và liên kết tới đúng dòng mã. Hai bước cùng nằm trong một
   thành phần vẫn có dòng mã riêng.
3. Dùng mũi tên ở thanh dưới để đi tiếp trên sơ đồ. **Về hành trình** đưa bạn về đúng câu hỏi, nhánh và **bước lúc bạn rời đi**, kể
   cả khi đã đi thêm vài bước trên sơ đồ.
4. Bạn cũng có thể mở sơ đồ từ ngăn **Bằng chứng**, bằng nút *Mở thành phần chứa nó (C3)*.

![Bước 7 trên sơ đồ, kèm dòng mã của đúng bước đó](img/fj-20-map-step.jpg)

Khi không đặt được một bước lên sơ đồ, màn hình nói lý do và không vẽ thêm đường nối: tệp chưa thuộc thành phần nào, ứng dụng chưa
chia được thành phần, sơ đồ chỉ có quan hệ ngược chiều, hoặc sơ đồ đang ở snapshot khác với hành trình.

### Xem kiến trúc ở một thời điểm khác

Thanh trên đầu sơ đồ là lịch sử của kiến trúc. Bấm **‹ ›** để đi từng mốc, mở rộng để kéo trên trục hoặc bấm phát. Bên cạnh ngày
là khác biệt so với mốc liền trước. Các ô giữ nguyên chỗ để bạn thấy cái gì thêm, bớt.

![Sơ đồ máy chủ ở một mốc trước](img/fj-21-map-time.jpg)

- Mỗi mốc là một commit **đã phân tích**. Thanh này ghi số commit chưa phân tích ở trước mốc đầu tiên.
- *Đổi bên trong* nghĩa là các tệp của thành phần đã đổi, còn thành phần đó vẫn ở đó.
- Địa chỉ trang ghi lại mốc đang xem, nên gửi liên kết là người nhận mở đúng mốc đó.

### So sánh hai mốc

Bấm **So sánh** trên thanh thời gian, hoặc mở tab *So sánh*. Tiêu đề nói kết quả chính. **Xem từng thay đổi** đi lần lượt qua các thay
đổi; **Xem bằng chứng** mở các tệp hoặc dòng mã làm căn cứ. *Chồng lớp* và *Song song* là hai cách xem cùng một kết quả.

![So sánh hai mốc](img/fj-22-compare.jpg)

*Không còn ghi nhận liên kết* không có nghĩa mã đã ngừng dùng: khi mã vẫn còn dùng, màn hình ghi thêm số chỗ. Hai mốc được chia
thành phần theo hai cách khác nhau thì ArchTime không so, và nói lý do.

Muốn dùng sơ đồ và công cụ cũ, bấm **Sơ đồ kỹ thuật** trên sơ đồ, hoặc **Theo tệp** ở trang So sánh.

---

## Dành cho nhà phát triển

| Tệp | Vai trò |
|---|---|
| `FE/src/features/c4/story.ts` | Phần thuần: gom các bước của hành trình thành cảnh (`buildScenes`), vai trò và làn, lý do chưa chắc chắn; danh mục tính năng (`featureCatalog`, `suggestFeatures`, `featureMatches`). |
| `FE/src/components/c4/useFeatureCatalog.ts` | Tải màn hình của các web app và endpoint của các API ở một snapshot, rồi dựng danh mục. |
| `FE/src/components/c4/JourneyPicker.tsx` | Màn "Bạn muốn hiểu điều gì?", `FeatureCard` dùng chung với trang Bắt đầu. |
| `FE/src/components/c4/JourneyStage.tsx` | Sân khấu: làn, camera, đường nối, câu chú thích, điều khiển, ngăn Bằng chứng. |
| `FE/src/components/c4/JourneyArt.tsx` | Hình SVG theo vai trò. |
| `FE/src/components/c4/journey-words.ts` | Tên của một tính năng (dòng chính, dòng trang, request) và `featureLink`. |
| `FE/src/features/c4/journey-walk.ts` | Đường đang đi: bước, trạng thái cảnh cuối, điểm rẽ, lời gọi đã chọn, và ngăn xếp để *Về điểm rẽ*. |
| `FE/src/features/c4/journey-notes.ts` | Tên và kết luận do nhóm đối chiếu với mã, theo request, giới hạn theo repository và commit (`notesIn`); kết luận chỉ dùng khi luồng còn đúng các lời gọi được dẫn, ở đúng tệp và dòng. |
| `FE/src/components/c4/journey-scope.ts` | Repository của workspace (do trang workspace cung cấp) và `useJourneyNotes(commit)`. |
| `FE/src/features/c4/journey-plain.ts`, `FE/src/components/c4/journey-plain-words.ts` | Lời kể của chế độ Đơn giản. |
| `FE/src/components/c4/ConclusionBoard.tsx` | Bảng Kết luận của chế độ Đơn giản. |
| `BE/src/infrastructure/c4/flowTrace.ts` | Ghi nhánh của lời gọi (`c ?` hay `c ? … :`) từ `flow-v0.4`. |
| `FE/src/components/c4/C4FeatureFlow.tsx` | Chọn hiện màn chọn, sân khấu, hay sơ đồ đầy đủ. |

Những ràng buộc mà phần này giữ (có test trong `FE/tests/c4-story.test.mjs`):

- Một cảnh chỉ gom các bước **liền nhau** cùng vai trò, tối đa ba bước. Request, dữ liệu, hệ thống ngoài, callback, chạy
  sau và chưa rõ luôn đứng riêng. Mọi bước của hành trình nằm trong đúng một cảnh, theo đúng thứ tự, và không thêm nút
  hay cạnh nào.
- Căn cứ của cảnh là căn cứ yếu nhất trong các nút và cạnh của nó. Lý do chưa chắc chắn được nói ở chính cảnh mà nó ảnh
  hưởng.
- Đường đi vẫn do `journey.ts` tính trên các cạnh mà server trả về. Thuật toán phân tích không bị sửa để phục vụ giao
  diện.
- Số cảnh chỉ phụ thuộc độ dài hành trình, không phụ thuộc kích thước của luồng, nên sân khấu nhẹ cả với repo lớn.
- Nhánh điều kiện được đọc từ dữ liệu của phân tích (`conditionNote`); dữ liệu không ghi nhánh thì UI ghi *Có điều kiện ·
  xem mã*, không suy ra từ tên hàm.
- `JOURNEY_NOTES` là cấu hình do nhóm viết, không phải kết quả phân tích. Mỗi mục ghi request, tên, và (nếu có) câu kết
  luận cùng các dòng được dẫn; `conclusionFor` kiểm tra lại các dòng đó trên luồng mỗi lần hiển thị.
- **Phạm vi của ghi chú.** Mỗi ghi chú thuộc về **một repository** (`host/owner/name`, so không phân biệt hoa thường) và
  **các commit đã đối chiếu**. `notesIn` chỉ trả ghi chú khi workspace đang đọc đúng repository đó ở một trong các commit
  đó; thiếu repository hoặc commit thì không có ghi chú nào. Kết luận còn phải khớp **tệp** của hàm và của từng lời gọi
  được dẫn. Vì vậy một workspace khác có cùng màn hình và API, một snapshot khác của chính repository này, hay một tệp
  khác có cùng tên hàm và số dòng, đều chỉ thấy những gì phân tích tìm được. Khi workspace mẫu sang snapshot mới, người
  phụ trách đối chiếu lại rồi thêm commit đó vào `scope.commits`.
- Chế độ Đơn giản (`journey-plain.ts`) chỉ chọn câu từ vai trò của cảnh và loại cạnh; test kiểm tra mọi câu có đủ hai thứ
  tiếng và không có tên hàm, tệp, đường dẫn hay middleware.
