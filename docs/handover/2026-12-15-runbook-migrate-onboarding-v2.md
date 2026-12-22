# Runbook: migration Onboarding v2 (F1, lộ trình học có phiên bản)

**Để làm gì:** cấp "phiên bản 1" cho mọi lộ trình học đã xuất bản từ trước khi có phiên bản, đồng thời ghim người đang học vào phiên bản đó. Sau bước này, mentor sửa lộ trình sẽ không làm thay đổi nội dung người đang học; họ chỉ chuyển sang bản mới khi mentor bấm "Chuyển sang vN".

> **Cần PO cho phép trước khi chạy trên dữ liệu thật (staging, production).** Chưa có ai chạy migration này trên dữ liệu thật.

## Có bắt buộc chạy không?

Không. Lộ trình và lượt giao cũ vẫn hoạt động như trước: lượt giao chưa có `version` sẽ đi theo lộ trình hiện tại. Một lộ trình tự được tạo phiên bản 1 ở lần xuất bản hoặc lần giao cho người học tiếp theo. Chạy migration là để ghim mọi người cùng lúc, cho trang "Người học" hiển thị phiên bản ngay.

## Thay đổi gì trong DB

| Collection | Thay đổi |
|---|---|
| `plan_versions` (mới) | Mỗi lộ trình `published` chưa có phiên bản nhận đúng 1 bản ghi `version: 1`, là bản sao các bước và cài đặt chấm điểm tại thời điểm chạy. Có unique index `{pathId, version}`. |
| `onboarding_paths` | Gán `publishedVersion: 1` cho các lộ trình trên. |
| `onboarding_assignments` | Lượt giao chưa có `version` (thuộc lộ trình đã xuất bản) nhận `version: 1` và `state` suy ra từ tiến độ: `assigned`, `in_progress` hoặc `completed`. |

Không xóa và không sửa tiến độ: phiên bản 1 dùng chung id bước với lộ trình nên tiến độ cũ vẫn khớp. Lượt giao của lộ trình nháp được giữ nguyên.

Chạy lại nhiều lần đều an toàn: dữ liệu đã có phiên bản sẽ được bỏ qua.

## Các bước

1. **Sao lưu** các collection `onboarding_paths` và `onboarding_assignments`:
   ```
   mongodump --uri "$MONGODB_URI" --collection onboarding_paths --out backup-onboarding-v2
   mongodump --uri "$MONGODB_URI" --collection onboarding_assignments --out backup-onboarding-v2
   ```
2. **Xem trước** (không ghi gì vào DB):
   ```
   cd BE
   MONGODB_URI=... JWT_SECRET=... SMTP_USER=... SMTP_PASS=... SMTP_FROM=... npm run migrate:onboarding-v2
   ```
   Lệnh in ra danh sách lộ trình sẽ nhận phiên bản 1, số lượt giao sẽ được ghim và số lượt giao của lộ trình nháp (giữ nguyên). Gửi kết quả này cho PO.
3. **Chạy thật**, sau khi PO đồng ý:
   ```
   MIGRATION_APPROVED_BY="<tên người đồng ý thay PO>" npm run migrate:onboarding-v2:apply
   ```
   Thiếu `MIGRATION_APPROVED_BY` thì script từ chối ghi. Tên này được lưu vào phiên bản 1 (`publishedBy: "migration:<tên>"`) để biết ai đã cho phép.
4. **Kiểm tra lại:**
   - Chạy lại bước 2. Kết quả phải là `Published paths without a version: 0` và `Assignments to pin to version 1: 0`.
   - Mở trang Quản lý lộ trình: mỗi lộ trình đã xuất bản có thẻ `v1`.
   - Mở "Người học": cột phiên bản ghi v1, trạng thái khớp với tiến độ.

## Hoàn tác

1. Xóa các bản ghi `plan_versions` do migration tạo: `{ version: 1, publishedBy: /^migration:/ }`.
2. `$unset` trường `publishedVersion` trên các lộ trình có `_id` nằm trong `pathId` của các bản ghi vừa xóa, và trường `version`, `state` trên lượt giao của các lộ trình đó (nếu mentor chưa chuyển ai sang bản mới hơn).
3. Nếu cần, khôi phục từ bản sao lưu ở bước 1 (`mongorestore --drop`).

Sau khi hoàn tác, ứng dụng quay về hành vi cũ: lượt giao không có phiên bản đi theo lộ trình hiện tại.

## Điểm còn chờ PO

- Danh sách trạng thái `assigned / in_progress / completed / paused` là **giả định**, chờ PO xác nhận.
- Có cần chạy trên production không, hay để mỗi lộ trình tự nhận phiên bản ở lần xuất bản tiếp theo.
