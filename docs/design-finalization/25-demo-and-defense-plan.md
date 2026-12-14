# 25 — Demo & Defense Plan

> Kịch bản cho buổi bảo vệ (ngày bảo vệ chưa có, Q-09). Thời lượng mục tiêu **12–15 phút demo**. Câu chuyện xuyên suốt là **dogfooding**: dùng ArchTime để onboard một người mới vào **chính repo ArchTime**, với task thật "Implement VNPay Refund". Repo có `VnpayGateway` nhưng **chưa có refund** (đã xác minh, [14](14-task-driven-architecture-onboarding.md)). Repo demo do PO chốt (Q-06).

## 1. Nguyên tắc
- Chỉ demo những gì nằm trong gói đã giao (4T hoặc 5T). Tính năng ngoài gói **không** xuất hiện, kể cả dạng mockup.
- Dữ liệu demo lấy từ seed (`chore(seed)` đã có tài khoản theo actor, #98). Không dùng dữ liệu người dùng thật, không cần credential production.
- Số liệu nghiên cứu chỉ lấy từ paper ([19 §5](19-research-protection.md)).
- Có **video dự phòng** quay ở RC, và bộ ảnh chụp cho từng bước.

## 2. Kịch bản (gói 4 tuần)

| # | Phút | Actor (tài khoản seed) | Bước | Phản hồi hội đồng được trả lời |
|---|---|---|---|---|
| 1 | 0:00–1:30 | Org Owner | Tổ chức: thêm Org Admin, mời nhân viên **chưa có tài khoản**, seat được tính | CF-05, CF-06 |
| 2 | 1:30–2:30 | Org Admin | Tạo project "ArchTime BE", chọn Org Owner làm chủ sở hữu và gán PM là người khác; ngay sau khi tạo, Admin mở nội dung → **403** (RB-N28); thử tự thêm mình → **403**, audit ghi lại | CF-05/06 (chống leo thang) |
| 3 | 2:30–4:30 | PM | Mine repo theo tag → Explorer: header lens/commit/version/method; **Folder lens** làm điểm vào; Recovered view là "đề xuất" | CF-02, CF-03, CF-04 |
| 4 | 4:30–5:30 | PM | So sánh hai Architecture Version (tag): component thay đổi + evidence commit | CF-07 |
| 5 | 5:30–7:00 | PM | Tạo task native "Implement VNPay Refund", gắn component Billing/Payment (đã xác nhận), thêm vào Onboarding Plan v1, giao cho Newcomer | CF-08 (phần task), CF-09 |
| 6 | 7:00–9:30 | Newcomer | Chuyển project bằng switcher (badge role khác ở project khác); mở task → Task Focus trên kiến trúc **đã ghim**; học các step; hỏi Mentor (không lộ đáp án) | CF-09, CF-11 |
| 7 | 9:30–11:00 | Newcomer → PM | Nộp PR; PM yêu cầu sửa; nộp lại; PM duyệt → TTFAC, số vòng review | CF-09 (onboarding thực tế) |
| 8 | 11:00–12:00 | PM | Sửa plan, publish v2: learner đang học v1 không bị ảnh hưởng; migrate có preview | tính đúng đắn |
| 9 | 12:00–13:00 | — | Slide: phương pháp nghiên cứu, kết quả RQ1–RQ3 đúng số paper, giới hạn (Folder depth 2 cao hơn, extractor recall) | research integrity |

**Gói 5 tuần chèn thêm sau bước 5 (2 phút):** PM thêm dependency T1→T2; bảng CPM hiển thị đường găng; đổi estimate thì cửa sổ Newcomer cập nhật qua SSE; thử tạo chu trình → 409 với đường chu trình. Bù lại, bước 8 được rút xuống 30 giây.

## 3. Câu hỏi dự đoán và câu trả lời (ngắn)

| Câu hỏi | Trả lời | Nguồn |
|---|---|---|
| Sao không dùng Jira cho task? | Jira vẫn được import một chiều; task native chỉ để nối task ↔ component ↔ onboarding, không thay Jira | 12 |
| Critical Path có trong Scrum không? | Không. Đây là "Delivery Dependency Insight", không thuộc quy trình Scrum | 12 §1, 13 |
| Kiến trúc khôi phục có đúng không? | Là đề xuất có độ tin cậy; Folder lens là điểm vào; paper công bố Folder depth 2 cao hơn (84,4) | 19 §3 |
| Org Admin có xem được code? | Không. Phải gửi access request và có người duyệt độc lập | 04 §3.1 |
| Sửa plan có làm hỏng tiến độ người đang học? | Không. Mọi thao tác ghim plan version | 10 §5.1 |
| Re-mine có làm mất kiến trúc mà task cũ dùng? | Không. Snapshot có pin được giữ; mapping append-only | 14 §3 |
| Worker chết giữa chừng? | Lease + fencing token; lệnh ghi của worker cũ bị từ chối (test WK-01) | 15 |
| Bằng chứng onboarding tốt hơn? | **Chưa có** và không tuyên bố. Có metric định nghĩa sẵn để đo trong tương lai | 10 §6 |

## 4. Dự phòng

| Sự cố | Xử lý |
|---|---|
| Render ngủ/chậm | Mở trước 10 phút; nếu lỗi thì chạy bản local cùng seed |
| Mining lâu | Dùng project đã mine sẵn; bước "mine" chỉ trình bày job đã xong |
| Mất mạng | Video dự phòng |
| Lỗi một bước | Bỏ qua bước đó, chuyển sang ảnh chụp tương ứng |
