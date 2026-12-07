# Dữ liệu demo ArchTime: dựng, chụp, khôi phục

Đi kèm kịch bản [docs/demo-script.md](../docs/demo-script.md). Mọi thứ chạy trên **database riêng** `archtime_demo_flow`,
qua cặp server `be-demo` (cổng 4320) và `fe-demo` (cổng 5191) trong `.claude/launch.json`. Không đụng dữ liệu dev hay test.

## 0. Lệnh

| Việc | Lệnh (chạy ở thư mục gốc repo) |
|---|---|
| Dựng lại hai repo cục bộ | `node demo/build-repos.mjs` → `C:\archtime-demo\acme-shop`, `C:\archtime-demo\shop-demo` |
| Dựng dữ liệu (tài khoản, Acme, workspace, mining) | `node demo/setup.mjs` (server `be-demo` phải đang chạy) |
| Chụp trạng thái hiện tại | `node demo/snapshot.mjs save` → `archtime_demo_snapshot` |
| Khôi phục trước mỗi lần tổng duyệt | `node demo/snapshot.mjs restore`, rồi **khởi động lại `be-demo`** |
| Xem số tài liệu của hai DB | `node demo/snapshot.mjs status` |
| Bản gốc trước các bước giao diện | đã lưu ở `archtime_demo_base`; khôi phục: `node demo/snapshot.mjs restore --snap archtime_demo_base` |
| Mang DB sang máy khác (không cần mongodump) | máy cũ: `node demo/snapshot.mjs export --db <db> --file <db>.json.gz`; máy mới: `node demo/snapshot.mjs import --db <db> --file <db>.json.gz` (thay toàn bộ DB đó), rồi khởi động lại server. Repo `C:\archtime-demo` chép nguyên thư mục hoặc dựng lại bằng `build-repos.mjs`; `BE/.env` phải giống máy cũ |

- Sau mỗi lần khôi phục, **mọi người phải đăng nhập lại**: phiên đăng nhập nằm trong database.
- Mật khẩu chung của tài khoản test nằm ở hằng `PASSWORD` trong `BE/scripts/seed-test-accounts.ts`.
- Server `be-demo` có `ARCHTIME_ALLOW_LOCAL_REPOS=true` để mine repo `file:///`. Biến này **chỉ** đặt trong cấu hình
  `be-demo`, không ghi vào `BE/.env`.

## 1. Sau `setup.mjs` đã có gì

| Thành phần | Trạng thái |
|---|---|
| Tổ chức **Acme (test)** | Gói **Free**, đúng 3 thành viên: Org Owner, Mentor, Newcomer; 300 AI credit; chưa có đơn nào |
| Workspace **acme-shop** (Acme) | `file:///C:/archtime-demo/acme-shop`; **17/17 commit đã mine**; Mentor maintainer, Newcomer member |
| Workspace **shop-demo** (Acme) | `file:///C:/archtime-demo/shop-demo`; **1/3 commit đã mine** (baseline 01/10); 2 commit còn lại để Đức fetch trên sân khấu |
| Workspace `acme-api (test)`, `acme-web (test)` | Của seed (axios, koa trên GitHub), chưa mine. Bảo dùng `acme-web` để thử **hủy job mining** (cần mạng) |

### Repo `acme-shop`: những commit dùng trong kịch bản

| Commit | Ngày | Nội dung | Dùng ở |
|---|---|---|---|
| `cf2ee54` | 30/03 | **v1.0**: Billing (invoices) | Trường: mốc trước của Compare |
| `fe0e8e5` | 13/04 | `ARCH-12` import catalog từ CSV (không đổi phụ thuộc) | Trường: task ARCH-12 (+0/−0) |
| `d1be4c4` | 20/04 | Invoices read the order lines, trailer `Task: ARCH-13` → **Billing → Orders** | Trường: task ARCH-13; câu hỏi AI mentor |
| `7a5bd9d` | 04/05 | **v1.1**: gửi mail khi đặt hàng | Trường: mốc sau của Compare |
| `f1e1542` | 08/06 | `T22` commit convention check (không đổi phụ thuộc) | Trường: task T22 |
| `e94ce21` | 22/06 | Billing gọi Payments → **vòng phụ thuộc Billing ↔ Payments** | Trường (issue HIGH), Bảo (luật) |
| `957c4e3` | 14/09 | commit mới nhất | |

Hash giống nhau trên mọi máy, vì nội dung, ngày và tác giả đều cố định.

### Repo `shop-demo` (như `docs/demo-manual-guide.md` §0.2)

01/10 baseline (orders, billing, db) → 05/10 *Billing reads orders directly* (**vi phạm luật**) → 09/10 *Orders writes to
the db* (**phụ thuộc chưa khai báo**).

## 2. Các bước làm trên giao diện (một lần, khoảng 30–40 phút)

Làm trên `http://localhost:5191`, **theo đúng thứ tự**, rồi chụp lại (§3). Có thể chia việc: mỗi người làm phần mình sẽ
trình bày.

### 2.1 acme-shop: nhóm component (Trường) · khoảng 5 phút

Tài khoản **Org Owner**. *Analyze → Architecture Map* → **acme-shop** → *Open architecture*.

1. Ở danh sách snapshot bên trái, chọn commit mới nhất `957c4e3` → **Group files into components**.
   **Mong đợi** (khoảng 5 giây, không cần AI):
   - **9 component**: API / Routes, Billing, Notifications, Payments, Orders, Shared, Inventory, Catalog, Users;
   - 20 phụ thuộc;
   - khung *Issues*: **HIGH Circular dependency between Billing and Payments**, LOW *The name "Shared" is not supported…*.
2. Làm lại bước 1 cho **`7a5bd9d` (v1.1)** và **`cf2ee54` (v1.0)**. **Bắt buộc:** Compare chỉ ghép được component khi
   cả hai mốc đã được nhóm. Nếu chưa nhóm, trang báo *"Snapshot … has no components yet. Generate its architecture first."*
3. Kiểm tra *Compare*: Base `cf2ee54 · v1.0`, Target `7a5bd9d · v1.1` → **Compare**. **Mong đợi:** có phụ thuộc mới
   Billing → Orders và component Notifications mới. **Không** lưu báo cáo.
4. **Không** nhập file Jira ở bước này: Trường nhập trực tiếp trên sân khấu.

### 2.2 acme-shop: sơ đồ nháp cho Bảo · khoảng 10 phút

Tài khoản **Mentor**. *Maintain → Component Diagram* → **acme-shop**.

- Nếu sơ đồ đã có component (lấy từ bước 2.1): giữ nguyên, chỉ kiểm tra path prefix.
- Nếu trống: **Add component** theo bảng dưới (gõ path prefix rồi nhấn Enter):

  | Name | Type | Path prefixes |
  |---|---|---|
  | API | Service | `src/api` |
  | Orders | Service | `src/orders` |
  | Billing | Service | `src/billing` |
  | Payments | Service | `src/payments` |
  | Catalog | Service | `src/catalog` |
  | Inventory | Service | `src/inventory` |
  | Users | Service | `src/users` |
  | Notifications | Service | `src/notifications` |
  | Reports | Service | `src/reports` |
  | Shared | Library | `src/shared`, `src/db` |

  Rồi **Add dependency** cho các mũi tên chính: API → Orders, API → Billing, API → Catalog, API → Users;
  Orders → Catalog, Orders → Inventory, Orders → Notifications; Billing → Orders, Billing → Users, Billing → Payments;
  Inventory → Notifications; Reports → Orders, Reports → Billing.

- **Save draft**. **Không bấm Confirm diagram**: Bảo xác nhận trên sân khấu.
- **Không** tạo luật ở bước này. Luật của Bảo trên sân khấu: *Payments never calls Billing* (Source Payments, Target
  Billing, **Forbidden**, mức **Error**, lý do `Billing calls Payments; the reverse closes a cycle.`).

### 2.3 shop-demo: sơ đồ, luật, xác nhận (Đức) · khoảng 5 phút

Tài khoản **Mentor**. *Maintain → Component Diagram* → **shop-demo**:

1. **Add component** ba lần:

   | Name | Type | Path prefixes |
   |---|---|---|
   | Orders | Service | `src/orders` |
   | Billing | Service | `src/billing` |
   | Database | Database | `src/db` |

2. **Add dependency**: Orders → Billing, Protocol `REST` → **Save draft**.
3. *Maintain → Architecture Rules* → **shop-demo** → thêm luật: tên `Billing never calls back into Orders`, Source
   Billing, Target Orders, **Forbidden**, mức **Error**, lý do `Orders publishes events; Billing consumes them.` → lưu.
4. Về *Component Diagram* → **Confirm diagram** → OK. **Mong đợi:** tag **Canonical map**, khung *This diagram is
   confirmed and locked*. Commit 01/10 thành **baseline**.
5. **Không** mine thêm: 2 commit còn lại để Đức fetch trên sân khấu.

### 2.4 Learning path (Đức) · khoảng 5 phút

Tài khoản **Mentor**. *Learning* → **Manage paths** → **shop-demo** → **New**:

1. *Title* `Week 1: how billing fits in`.
2. **Add a step** loại **Component** → *Billing*, viết 2–3 dòng: Billing nhận sự kiện từ Orders, không gọi ngược lại.
3. **Add a step** loại **Question**: `Which direction is allowed between Orders and Billing?`, hai đáp án
   `Billing calls Orders` và `Orders calls Billing`; đáp án đúng là cái thứ hai.
4. *Who can see it* → **Published: people it is given to** → **Save**.
5. **Không** giao cho Newcomer: Mentor giao trên sân khấu, ở phần của Đức.

### 2.5 Kiểm tra AI (ai cũng được) · khoảng 2 phút

Tài khoản **Org Owner**. *Analyze → AI Insights* → **acme-shop** → hỏi `Why does Billing depend on Orders?`.
**Mong đợi:** câu trả lời có nhãn FACT / INFERENCE, có trích commit `d1be4c4`. Nếu lỗi (key AI hết hạn hoặc sai):
sửa key trong `BE/.env`, khởi động lại `be-demo`, hỏi lại.

> Câu hỏi này trừ AI credit của Acme. Chụp lại ở §3 **sau** bước này thì bản chụp có credit đã dùng. Credit của Free
> là 300, nên còn đủ cho câu hỏi của Trường trên sân khấu. Nếu muốn credit tròn 300, chạy 2.5 trước khi lưu bản gốc
> rồi khôi phục bản gốc, hoặc bỏ qua.

## 3. Chụp lại

```
node demo/snapshot.mjs save
```

Từ đây, mỗi lần tổng duyệt chỉ cần: `node demo/snapshot.mjs restore` → khởi động lại `be-demo` → đăng nhập 4 cửa sổ
(Org Owner, Mentor, Newcomer, System Admin) → chạy kịch bản.

## 4. Ngày thuyết trình

1. Khởi động `be-demo` và `fe-demo`; `node demo/snapshot.mjs restore`; khởi động lại `be-demo`.
2. Đăng nhập: Org Owner (Chrome profile 1), Mentor (profile 2), Newcomer (ẩn danh), System Admin (Edge).
3. Terminal của Đức: gõ sẵn `curl -H "Authorization: Bearer <token>" "http://localhost:4320/api/agent/context?file=src/billing/invoice.ts"`
   và lệnh `task-context` (xem kịch bản), chỉ thiếu token.
4. Trước lượt của Bảo (WF-06): bấm mine `acme-web (test)` để có job đang chạy cho Bảo hủy (cần mạng tới GitHub).
5. Mở sẵn video dự phòng.

## 5. Dọn dẹp sau khi bảo vệ

- Xóa các database `archtime_demo_flow`, `archtime_demo_snapshot`, `archtime_demo_base`.
- Xóa thư mục `C:\archtime-demo`, và trong `BE/mining-cache` các thư mục của workspace demo.
