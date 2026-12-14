# Prototype CPM (Critical Path Method): độc lập, KHÔNG tích hợp vào sản phẩm

| | |
|---|---|
| Mục đích | Chứng minh thuật toán CPM chạy đúng và khả thi cho [13-critical-path-and-realtime.md](../../13-critical-path-and-realtime.md) |
| Phiên bản | **Revision 2.1** (13/12/2026): revision 2 sửa theo review Codex lần 1; 2.1 sửa theo review cuối (N-11) ([../../../ai-collaboration/reviews/DESIGN-FINALIZATION-REVIEW.md](../../../ai-collaboration/reviews/DESIGN-FINALIZATION-REVIEW.md)) |
| File | `cpm.mjs` (thuật toán, không dùng thư viện ngoài) · `test-cpm.mjs` (37 test, `node:test`) · `run-output.txt` (log của lần chạy thật) |
| Chạy | `node --test test-cpm.mjs` (Node ≥ 20; đã chạy bằng Node v24.18.0 trên Windows 11, 13/12/2026) |
| Kết quả | **37/37 pass**, xem `run-output.txt` |

## Thay đổi so với revision 1 (14 test)

| Lỗi / thiếu sót | Revision 1 | Revision 2 |
|---|---|---|
| Task cancelled vẫn kéo trễ successor (lỗi Codex tái hiện được) | Chỉ đặt duration = 0 và giữ nguyên cạnh, nên A(5)→B(cancelled)→C(2) ra **7** ngày | Áp dụng chính sách Q-12: task cancelled cùng mọi cạnh nối với nó **rời khỏi đồ thị lập lịch đang hoạt động** và **không nối lại** predecessor với successor. Kết quả **5** ngày. Cạnh vẫn được lưu để audit và để khôi phục |
| Task done | Duration = 0, cạnh vẫn giữ | Task done coi như đã thỏa và rời đồ thị hoạt động; nếu một task done còn predecessor đang live thì sinh cảnh báo `DONE_WITH_LIVE_PREDECESSOR` |
| `canAddDependency` chấp nhận cạnh tới task không tồn tại (lỗi Codex tái hiện được) | `{ok:true}` | Trả `MISSING_PREDECESSOR` / `MISSING_SUCCESSOR` |
| Các kiểm tra còn thiếu | Không có | Thêm `DUPLICATE_DEPENDENCY`, `CROSS_PROJECT_DEPENDENCY`, `INVALID_STATUS` |
| Bất biến chu trình | Chỉ kiểm tra trên đồ thị đang tính | **Đồ thị đã lưu (mọi trạng thái) luôn là DAG**, nên mở lại một task cancelled không bao giờ tạo chu trình |
| Đồng thời | OCC theo từng task; không chặn được A→B và B→A cùng lúc | `createGraphStore`: dùng một `graphRevision` cho cả project. `prepare` kiểm tra toàn bộ đồ thị tại revision r, `commit` dùng compare-and-set r→r+1, `mutate` tự retry phía server. Schedule mang `inputGraphRevision`; schedule cũ không ghi đè được schedule mới |
| `Math.max(...array)` | Có thể tràn stack | Thay bằng vòng lặp |

## Kết quả (lần chạy thật)

| Nhóm | Test | Nội dung kiểm tra | Pass |
|---|---|---|---|
| Tham chiếu | R01–R10 | T1–T6: 9 ngày, path T1→T2→T4→T5; T2 +2 ngày thì 11 ngày; chu trình; nhiều path; đồ thị rời rạc; remaining; duration sai/thiếu/status sai; xóa task; thêm T6→T5; personal views | ✔ |
| Q-12 | Q12-1…6 | Task cancelled ở giữa (5 ngày, C bắt đầu ngày 0), ở gốc, ở cuối; task done; mở lại task (5→10 ngày) và impact preview (hủy: −5); chu trình đi qua task cancelled bị từ chối | ✔ |
| Validation | V01–V03 | Thiếu đầu cạnh, tự phụ thuộc, cạnh trùng, cạnh khác project | ✔ |
| Hình đồ thị | G01–G04 | Diamond cân (2 path) và lệch (1 path, float 1); milestone 0 ngày ở đầu và cuối; đồ thị rỗng, không còn task live; cắt bớt khi liệt kê path (64 path tồn tại, trả 20, `truncated`) | ✔ |
| Đồng thời | C01–C06 | Cách làm ngây thơ để lọt chu trình; CAS theo `graphRevision` từ chối cạnh thứ hai (`REVISION_CONFLICT`, kiểm tra lại thì ra `CYCLE`); hai sửa đổi không liên quan đều được áp dụng nhờ retry; `VERSION_CONFLICT` theo task; `STALE_SCHEDULE`; hủy / mở lại / xóa qua store | ✔ |
| Hiệu năng | P01–P02 | 10.000 task / 29.970 cạnh: **73–112 ms** qua 7 lần chạy trong ngày (kể cả lần Codex chạy: 74,6 ms); 200 task: **0,59–0,75 ms** mỗi lần tính lại | ✔ |
| Bổ sung 2.1 | R11–R13, V04, P03–P04 | `diffSchedules` báo thay đổi ES; toàn milestone song song; mở lại task done có predecessor live; estimate null/NaN/Infinity/âm/rất lớn/thập phân; **chuỗi sâu 10.000 task** (1 path dài 10.000, ~48–56 ms, không tràn stack); **10.000 task với 90 % done/cancelled** (~26–47 ms) | ✔ |

Các số đo thời gian lấy trên máy phát triển, chỉ cho biết bậc độ lớn; **đây không phải benchmark server**. Số đo dao động giữa các lần chạy, nên ghi theo khoảng. So với revision 1 (~64 ms) chậm hơn chủ yếu vì bước kiểm tra DAG trên đồ thị đã lưu được chạy thêm một lượt.

## Độ phức tạp
- Validate, Kahn trên đồ thị đã lưu, Kahn trên đồ thị đang hoạt động, forward pass, backward pass: **O(V + E)**.
- Liệt kê critical path: trường hợp xấu nhất là hàm mũ, nên giới hạn bằng `maxPaths` (mặc định 20) và trả cờ `truncated`. Từ 2.1 dùng DFS lặp với một buffer đường đi chung (không đệ quy, không sao chép từng bước).
- Đếm cạnh bị loại của task inactive: một lượt O(V + E) (2.1; trước đó O(V²) khi nhiều task inactive).
- Tính lại toàn bộ sau mỗi thay đổi là đủ ở quy mô capstone/SMB.

## Giới hạn đã biết
1. Chỉ hỗ trợ **Finish-to-Start**, không có lag/lead.
2. Không có lịch làm việc: đơn vị là "ngày làm việc tính từ ngày trạng thái".
3. **Không giới hạn nguồn lực** (cảnh báo trùng người làm là việc của UI/E9, chưa có trong prototype). UI phải ghi rõ "Không tính giới hạn người làm" và cảnh báo khi một người có hai task song song cùng nằm trên critical path ([13 §2](../../13-critical-path-and-realtime.md)).
4. `createGraphStore` chỉ là mô phỏng trong bộ nhớ của ranh giới transaction. Bản sản phẩm phải dùng transaction MongoDB (replica set) như mô tả ở [13 §4.3](../../13-critical-path-and-realtime.md#43-ranh-giới-nhất-quán-graphrevision).
5. Phần lưu số thực so sánh với epsilon 1e-9; bản sản phẩm nên lưu theo **giờ nguyên**.
