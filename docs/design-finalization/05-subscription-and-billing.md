# 05 — Subscription & Billing Finalization

> **Kết luận:** billing là phần **hoàn thiện nhất** của hệ thống (đã có segments, seat lock, OCC, idempotency, reconcile). Không thiết kế lại. Việc cần làm: (1) PO chốt 2 quyết định chính sách đã mở từ trước, (2) bổ sung rule cho trạng thái `suspended` và Org Admin, (3) ẩn gateway không có sandbox khi demo. **Không đổi mức giá** (không có căn cứ thị trường trong repo).

## 1. Audit implementation hiện tại (origin/Develop)

| Hạng mục | Hiện trạng | Bằng chứng | Đánh giá |
|---|---|---|---|
| Personal Free | 3 project, 200 credit/tháng | `DEFAULT_SETTINGS.personalFree` | Giữ |
| Personal Pro | 79.000 ₫/tháng · 790.000 ₫/năm · 3.000 credit/tháng | `pro` | Giữ |
| Organization Free | 3 thành viên, 300 credit/tháng | `organizationFree` | Giữ |
| Organization Team | 59.000 ₫/seat/tháng · 590.000 ₫/seat/năm · 1.500 credit/seat/tháng, min 1 seat | `team` | Giữ |
| Top-up | 49.000 ₫ / 1.000 credit, không hết hạn, dùng sau credit tháng | `topup`, `topupSpend` | Giữ |
| Seat | active member + lời mời còn hạn; 1 người nhiều project = 1 seat (seat theo OrganizationMember) | `AiCreditService` (dòng ~148), `pricing-policy.md §6` | Đúng yêu cầu |
| Concurrent invitations | Seat lock theo org (lease 10 s) → đúng 1 lời mời thắng khi còn 1 seat; người kia nhận 402 | `reserveSeat` | **Đã giải quyết** |
| Gia hạn chồng kỳ | Mua khi đang chạy → nối từ `validUntil`; ghi `segments` (giá từng kỳ) | `applyOrder` | Đã ghi dữ liệu; **chính sách định giá chưa chốt** |
| Thêm seat giữa kỳ | `latest-period` (mặc định) hoặc `per-segment` (đã code, sau công tắc) | `quote()` | Cần PO chọn (Q-10) |
| Credit khi nâng cấp giữa tháng | Cấp đủ `seats × 1.500` cho tháng hiện tại | `pricing-policy.md §5` | Cần PO chọn (Q-11) |
| Credit seat thêm giữa tháng | Pro-rata theo ngày còn lại (`proratedCycleCredits`, `cycleAdjust`) | `applyOrder` | Giữ |
| Giảm seat | Hiệu lực ở kỳ sau (`nextSeats`, `pendingSeats`) | — | Giữ |
| Idempotency | `applyOnce`: OCC `rev` + `appliedOrders $ne orderId` (một document, atomic) | `AiCreditService.applyOnce` | Tốt |
| Catalog DB vs code | DB `billingsettings` là nguồn sự thật; server chỉ tạo default **khi chưa có**; `version` tăng mỗi lần lưu; order ghi `catalogVersion` | `pricing-policy.md §1` | **Đã giải quyết** việc lệch default; chỉ cần R4 ghi rõ "giá trong DB có thể khác default trong code" |
| Không hoàn tiền | LI-10 | `pricing-policy.md §7` | Giữ; nêu rõ trong Terms và R3 |
| Gateway | MoMo, VNPay (sandbox), payOS (**LIVE, không có sandbox**), simulator | `gateways.ts`, `docs/deploy/staging.md §4` | Demo chỉ simulator |
| Reconcile | 5 phút | `server.ts` | Giữ (chuyển sang worker khi tách — [15](15-system-architecture-and-mining-worker.md)) |

## 2. Business rules (giữ + bổ sung)

| ID | Rule | Trạng thái |
|---|---|---|
| BR-BIL-01 | Organization là đơn vị thanh toán của org space; Personal user là đơn vị của personal space. | Có |
| BR-BIL-02 | Seat đã dùng = OrganizationMember `active` + lời mời `invited` chưa hết hạn. **`suspended` không chiếm seat**; kích hoạt lại cần seat trống. | **Bổ sung** (suspended là trạng thái mới) |
| BR-BIL-03 | Một người tham gia nhiều project trong cùng org = 1 seat. | Có |
| BR-BIL-04 | Chỉ Org Owner xem/thao tác billing; Org Admin **không** (kể cả lịch sử thanh toán). | Bổ sung (Admin mới) |
| BR-BIL-05 | Mọi số tiền tính ở server từ catalog hiện hành; giá client gửi bị bỏ qua; order lưu `catalogVersion` và `amountVnd`; không tính lại order cũ. | Có |
| BR-BIL-06 | Tiền pro-rata làm tròn **lên** 1.000 ₫, tối thiểu 1.000 ₫; ngày còn lại làm tròn lên ngày nguyên. | Có |
| BR-BIL-07 | Thêm seat giữa kỳ, định giá theo `seatProration`: **khuyến nghị `per-segment`** (Q-10). | Quyết định PO |
| BR-BIL-08 | Credit tháng có trả phí một phần = `F × (1 − p) + S × p` với F = credit Free, S = credit gói, p = tỉ lệ ngày được trả phí trong tháng lịch (UTC+7); làm tròn xuống. Áp dụng cả tháng bắt đầu **và** tháng kết thúc gói. **Khuyến nghị** (Q-11). | Quyết định PO |
| BR-BIL-09 | Giảm seat có hiệu lực từ kỳ kế tiếp, không thấp hơn số thành viên tại thời điểm gia hạn. | Có |
| BR-BIL-10 | Hết hạn → về Free, **không gỡ thành viên**, không xóa dữ liệu; chặn mời mới khi số thành viên ≥ giới hạn Free; credit theo Free. Không có grace period trong logic (trả trước, nhắc trước 7 ngày đã có). | Khuyến nghị (soft lock) |
| BR-BIL-11 | Thanh toán thất bại/hết hạn (15 phút): order `failed/expired`, tài khoản không đổi, mua lại được. | Có |
| BR-BIL-12 | Gỡ thành viên hoặc giảm seat **không hoàn tiền** (LI-10). | Có |
| BR-BIL-13 | Org bị Platform Admin suspend: không mua được; plan vẫn chạy theo thời gian (không "đóng băng" ngày còn lại). | Khuyến nghị |
| BR-BIL-14 | AI run trừ credit của space chứa project: credit tháng trước, top-up sau; enforce bật thì từ chối khi hết (402). | Có |
| BR-BIL-15 | Môi trường demo: chỉ gateway `simulator` hiển thị; gateway không có cấu hình **hoặc** không có sandbox bị ẩn bằng cờ `BILLING_VISIBLE_GATEWAYS`. | Bổ sung (D13) |

## 3. Công thức và ví dụ

### 3.1 Thêm seat — vấn đề "năm rồi tháng"
Ký hiệu: `n` seat thêm; mỗi segment còn chạy `i` có giá/seat `u_i`, `d_i` ngày còn lại (làm tròn lên), `D_i` tổng ngày của segment.

- `latest-period`: `amount = roundUp1000( n × u_last × daysLeftToValidUntil / periodDays(last) )`
- `per-segment`: `amount = roundUp1000( Σ n × u_i × d_i / D_i )` (làm tròn **một lần** ở cuối)

**Ví dụ (Q-10):** Team 10 seat mua **năm** ngày 01/01/2027 (590.000 ₫/seat), rồi ngay đó gia hạn sớm **tháng** (59.000 ₫/seat) → `validUntil` 01/02/2028. Ngày 10/01/2027 thêm 1 seat.

| Cách | Tính | Kết quả |
|---|---|---|
| `latest-period` | 59.000 × 387 ngày / 31 ngày = 736.548 | **737.000 ₫** |
| `per-segment` | 590.000 × 356/365 = 575.452 + 59.000 × 31/31 = 59.000 → 634.452 | **635.000 ₫** |

`latest-period` thu dư ~102.000 ₫ (16 %) vì áp giá tháng cho cả phần năm. → **Khuyến nghị `per-segment`**. Chỉ là đổi `BillingSettings.seatProration` (Platform Admin), không cần code mới; tài khoản cũ không có segments vẫn rơi về `latest-period` (đã code).

### 3.2 Credit khi nâng cấp giữa tháng (Q-11)
Org Free (300) lên Team 1 seat, còn 10/30 ngày: hiện tại cấp **1.500**; đề xuất `300 × 20/30 + 1.500 × 10/30 = 700` (trùng ví dụ trong `pricing-policy.md §5`). Với 10 seat: hiện tại 15.000; đề xuất `200 + 5.000 = 5.200`.

Lý do khuyến nghị: không có auto-renew, gói 1 tháng mua ngày 30 đang hưởng **gần 2 tháng lịch** credit đầy đủ (tháng mua + tháng kế), trong khi chi phí LLM là chi phí biến đổi thật.

Chi phí triển khai: tính trong `includedCredits` từ `segments` (~1 pd + test). Ưu tiên P1-thấp; nếu PO chưa quyết thì giữ hành vi hiện tại.

### 3.3 Quy tắc làm tròn tổng hợp
- Tiền: lên 1.000 ₫ (pro-rata), giá nguyên giữ nguyên.
- Credit: xuống số nguyên (cấp), lên số nguyên (đã dùng) — không bao giờ hiển thị nhiều hơn thực có (đã có).
- Ngày: ngày còn lại làm tròn lên; ngày của kỳ là số ngày lịch thật (28–31, 365/366).

## 4. Data model (thay đổi tối thiểu)

| Collection | Thay đổi | Loại |
|---|---|---|
| `spaceaccounts` | Không đổi schema (đã có `segments`, `rev`, `appliedOrders`, `cycleAdjust`) | KEEP |
| `billingorders` | Không | KEEP |
| `billingsettings` | `seatProration` → giá trị PO chọn; thêm `visibleGateways?: string[]` (hoặc env) | MODIFY nhỏ |
| `seatlocks` | Không | KEEP |
| `organizationmembers` | status `suspended` → hàm đếm seat loại trừ | MODIFY (ở [16](16-database-design.md)) |

## 5. Transaction, idempotency, concurrency

| Thao tác | Ranh giới nhất quán | Cơ chế |
|---|---|---|
| Áp dụng order đã trả | 1 document `spaceaccounts` | `applyOnce` (OCC `rev` + guard `appliedOrders`), retry có backoff — **giữ** |
| Mời thành viên (giữ seat) | seat lock theo org + insert lời mời | `reserveSeat` — **giữ**; mở rộng dùng chung cho **kích hoạt lại suspended** và **gắn team vào project** (không tạo seat mới vì seat theo org) |
| IPN/webhook lặp | orderId duy nhất + `appliedAt` | Có |
| Reconcile | idempotent theo trạng thái order | Có |
| Đổi role/suspend thành viên | 1 document OrganizationMember + kiểm tra BR-ORG-01 | `findOneAndUpdate` có điều kiện; kiểm tra "Owner cuối cùng" bằng đếm trong cùng thao tác có điều kiện (đọc–kiểm–ghi với retry) |

## 6. Giữ / chỉnh / ẩn

| Chức năng | Quyết định |
|---|---|
| Toàn bộ logic quote/apply/segments/seat lock/reconcile | **Giữ** |
| `seatProration` | **Chỉnh cấu hình** sau Q-10 |
| Credit nâng cấp giữa tháng | **Chỉnh** sau Q-11 (P1-thấp) |
| Org Admin không thấy billing | **Chỉnh** (policy + FE ẩn tab) |
| MoMo/VNPay/payOS trên demo | **Ẩn** (simulator) |
| Hóa đơn VAT, auto-renew, refund | **Không làm** (Future Work) |

## 7. Migration
Không cần migration dữ liệu. Thay đổi cấu hình qua `PUT /api/admin/billing/settings` (tăng `version`). Thêm test: đếm seat bỏ qua `suspended`; Admin bị 403 ở mọi route `/billing` của org; ví dụ §3.1 là test hồi quy cho cả hai chế độ.
