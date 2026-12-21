# Hướng dẫn sử dụng: Feature Journey (đi theo một chức năng)

Áp dụng cho bản trên nhánh `feat/feature-journey` từ ngày 21/12/2026.

Feature Journey trả lời câu hỏi của người mới vào dự án: *"Khi tôi làm việc X trên ứng dụng, mã nào chạy, theo thứ tự nào,
và dữ liệu nằm ở đâu?"* ArchTime dẫn bạn đi qua từng bước, mỗi lần một bước, kèm bằng chứng của từng bước.

> **Đây là tái dựng tĩnh.** Hành trình được dựng lại từ mã nguồn tại commit của snapshot: những lời gọi mà mã thực hiện
> trên đường đó, theo thứ tự chúng nằm trên đường. Đây không phải một request được quan sát khi hệ thống chạy, và thứ tự
> giữa các lời gọi song song không được khẳng định.

| Việc | Ở đâu | Mục |
|---|---|---|
| Chọn điều muốn hiểu | *Bắt đầu* → mục 2, hoặc tab *Luồng chức năng* | [1](#1-chọn-điều-bạn-muốn-hiểu) |
| Đi theo hành trình | Sân khấu hành trình | [2](#2-đi-theo-hành-trình) |
| Xem bằng chứng, độ chắc chắn | Nút *Bằng chứng* | [3](#3-bằng-chứng-và-độ-chắc-chắn) |
| Xem toàn bộ luồng, tự khám phá | Nút *Toàn bộ luồng*, *Thoát* | [4](#4-toàn-bộ-luồng-và-tự-khám-phá) |

---

## 1. Chọn điều bạn muốn hiểu

Ở tab *Bắt đầu*, mục **2. Đi theo một chức năng, từng bước** hỏi *"Bạn muốn hiểu điều gì?"* và gợi ý ba chức năng. Bấm
một thẻ là hành trình bắt đầu ngay, không cần chọn gì thêm.

![Mục "Đi theo một chức năng" ở trang Bắt đầu](img/fj-01-start-here.jpg)

Muốn hỏi điều khác, bấm *Câu hỏi khác, hoặc tìm trong mọi trang và API*. Màn chọn tính năng hiện sáu gợi ý và một ô tìm
kiếm. Bạn có thể gõ tên trang, nhãn nút, tên tệp hoặc một từ trong URL (ví dụ `where to start`, `onboarding`, `billing`).

![Màn "Bạn muốn hiểu điều gì?"](img/fj-02-picker.jpg)

- Mỗi thẻ là một câu hỏi được ghép từ bằng chứng: tên trang (từ tên component), nhãn nút (khi đọc được nhãn hiển thị),
  và request mà nó gửi (method, đường dẫn). ArchTime không tự đặt tên nghiệp vụ.
- Chỉ những request mà phân tích màn hình nối được với **một** endpoint mới được đưa vào danh sách bắt đầu từ trang.
  Mọi endpoint còn lại vẫn có thể bắt đầu trực tiếp (*Xem tất cả … endpoint*).
- Gợi ý ưu tiên những trang gửi nhiều request riêng nhất, và ưu tiên việc *mở trang*. Các thao tác của phần khung dùng
  chung (ví dụ chuông thông báo trên mọi trang) không được gợi ý như chức năng của một trang.

## 2. Đi theo hành trình

![Sân khấu hành trình, bước request tới server](img/fj-03-stage.jpg)

- **Ba làn**: *Ứng dụng web*, *server* (tên container), *Dữ liệu & hệ thống ngoài*. Hành trình chỉ hiện những làn mà nó
  đi qua. Khi bạn rẽ sang một lời gọi khác, các làn của đường ban đầu vẫn giữ nguyên để sân khấu không nhảy.
- **Mỗi bước một ý.** Bước hiện tại nằm giữa sân khấu và được tô rõ. Bước trước vẫn thấy, bước sau mờ đi, phần còn lại
  rất mờ. Camera tự trượt theo nên không cần kéo hay phóng to.
- **Hình theo vai trò**: trang, khởi động (mở trang, bấm nút), mã ứng dụng web, request, handler, use case, callback,
  service, hàm, dữ liệu, hệ thống ngoài, chạy sau, chưa rõ. Vai trò lấy từ loại nút trong luồng, rồi từ vai trò mà thư
  mục gợi ra. Một ô có số ở góc gom 2–3 lời gọi liền nhau cùng loại. Dòng dưới tên ô ghi đủ các lời gọi đó: cùng một
  class thì ghi các method nối nhau (`.get() → .parse()`), khác class thì ghi `+ tên còn lại`. Mọi lời gọi vẫn liệt kê ở
  câu chú thích và trong *Bằng chứng*. Lời gọi bạn tự chọn (qua *Còn gọi* hoặc cảnh cuối) luôn là một cảnh riêng.
- **Đường nối**: nét liền là căn cứ FACT, nét đứt là INFERENCE hoặc kém hơn. Trên đường đang đi có nhãn động từ (*gọi*,
  *await*, *đọc*, *request GET*). Các chấm chạy dọc đường chỉ để dễ nhìn hướng đi, không phải số đo khi chạy thật.
- **Câu chú thích** ở dưới: số bước, vai trò, một câu chính, một câu phụ, và (nếu có) lý do bước này chưa chắc chắn.
- **Còn gọi**: những lời gọi khác của bước này. Bấm một cái để đi theo nó.
- **Về đường trước**: sau khi rẽ sang lời gọi khác, nút này (cạnh số bước, hoặc phím Backspace) đưa bạn về đúng đường và
  đúng bước vừa rời. Rẽ nhiều lần thì quay lại từng lần một.
- **Cảnh cuối: "Tiếp theo trong mã".** Sau bước cuối của đường, hành trình mở một thẻ liệt kê mọi lời gọi của hàm làm
  việc chính (hàm cuối cùng trên đường gọi từ hai việc trở lên), xếp theo số dòng trong mã. Ví dụ với *Start here*:
  `OnboardingGuideService.get` gọi 7 việc, từ `snapshotFiles()` ở dòng 173 tới `readingOrder` ở dòng 195. Lời gọi đường
  này đã đi được đánh dấu *đang ở đường này*; lời gọi chỉ chạy khi có điều kiện thì ghi điều kiện bên cạnh (`nếu
  mapped.length ?`). Bấm một dòng để đi theo lời gọi đó. Đây là **thứ tự viết trong mã**, không phải thứ tự chạy đã quan
  sát được: một lời gọi có thể nằm trong điều kiện hoặc vòng lặp. Thẻ chỉ dùng các cạnh có sẵn trong luồng, không thêm
  bước nào và không đặt tên nghiệp vụ.
- **Điều khiển**: *Trước*, *Phát/Dừng* (tự sang bước sau mỗi ~3 giây), *Tiếp*, *Bằng chứng*. Có thể dùng phím ←/→ và
  phím cách. Bấm vào một ô hoặc một vạch tiến độ để nhảy tới bước đó.
- Nếu hệ điều hành bật *giảm chuyển động*, camera và đường nối không chuyển động.

## 3. Bằng chứng và độ chắc chắn

Nút **Bằng chứng** mở một ngăn bên phải nhưng không đổi bước bạn đang xem.

![Ngăn Bằng chứng của bước request](img/fj-04-evidence.jpg)

Với mỗi lời gọi gom trong bước, ngăn này cho biết:

- căn cứ của nút và của lời gọi: **FACT** (trình biên dịch TypeScript xác định từ mã), **INFERENCE** (kết luận theo
  quy tắc, có thể sai), **AMBIGUOUS** (nhiều ứng viên, không chọn), **UNKNOWN** (không xác định được);
- tệp và dòng khai báo, nơi gọi, kiểu gọi (gọi trực tiếp, await, không await, chạy sau, trong callback), kèm link *Xem
  mã nguồn*;
- các ứng viên khi lời gọi còn mơ hồ, ghi chú của phân tích, và link mở component chứa nó (C3);
- với request: middleware mà route khai báo. Middleware gắn bằng `use()` trên router hoặc app thì không được liệt kê
  (xem *Giới hạn của luồng này*);
- commit, phiên bản phân tích và phiên bản luồng, cùng các giới hạn của luồng.

**Khi mối nối từ trang tới server chưa được xác nhận**, tức request chỉ khớp với route theo địa chỉ, ngăn bằng chứng có
nút **Bắt đầu từ endpoint**. Hành trình phía server được đọc từ chính mã của server, nên nó không phụ thuộc vào mối nối
chưa chắc chắn này.

## 4. Toàn bộ luồng và tự khám phá

- **Toàn bộ luồng** chuyển sang sơ đồ đầy đủ của luồng: mọi lời gọi, middleware, hàm phụ. Hành trình vẫn được tô sáng.
  Thanh phía trên có *Quay lại câu chuyện*, và bạn quay về đúng bước đang xem.
- **Thoát** rời hành trình và mở sơ đồ đầy đủ để tự khám phá: danh sách màn hình hoặc endpoint, thanh công cụ, ô chi
  tiết của từng nút.
- Đường dẫn trên trình duyệt giữ trang, thao tác, request và hành trình, nên có thể gửi link cho người khác.

---

## Dành cho nhà phát triển

| Tệp | Vai trò |
|---|---|
| `FE/src/features/c4/story.ts` | Phần thuần: gom các bước của hành trình thành cảnh (`buildScenes`), vai trò và làn, lý do chưa chắc chắn; danh mục tính năng (`featureCatalog`, `suggestFeatures`, `featureMatches`). |
| `FE/src/components/c4/useFeatureCatalog.ts` | Tải màn hình của các web app và endpoint của các API ở một snapshot, rồi dựng danh mục. |
| `FE/src/components/c4/JourneyPicker.tsx` | Màn "Bạn muốn hiểu điều gì?", `FeatureCard` dùng chung với trang Bắt đầu. |
| `FE/src/components/c4/JourneyStage.tsx` | Sân khấu: làn, camera, đường nối, câu chú thích, điều khiển, ngăn Bằng chứng. |
| `FE/src/components/c4/JourneyArt.tsx` | Hình SVG theo vai trò. |
| `FE/src/components/c4/journey-words.ts` | Câu hỏi của một tính năng (vi/en) và `featureLink`. |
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
