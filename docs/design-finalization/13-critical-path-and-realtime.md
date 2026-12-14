# 13 — Dependency Engine, Critical Path Method & Real-time Synchronization

> Prototype đã chạy: [prototypes/critical-path](prototypes/critical-path/README.md), **revision 2.1: 37/37 test pass**. Bộ T1–T6 cho critical path T1→T2→T4→T5 = 9 ngày; T2 tăng 2 ngày thì 11 ngày; A(5)→B(cancelled)→C(2) ra 5 ngày (Q-12); 10.000 task / 29.970 cạnh mất 73–112 ms. Số đo lấy trên máy phát triển, không phải benchmark server.
>
> **Sửa đổi 13/12/2026 (sau review độc lập):** (1) áp dụng chính sách task cancelled Q-12; (2) kiểm tra hai đầu cạnh, cạnh trùng, cạnh khác project; (3) đồ thị đã lưu luôn là DAG; (4) dùng **`graphRevision` cho cả project** làm ranh giới nhất quán (§4.3), thay cho OCC theo từng task, vì OCC từng task không chặn được A→B và B→A khi hai request chạy cùng lúc; (5) schedule mang `inputGraphRevision`; (6) gói 4 tuần có CPM tính khi đọc (§6).

## 1. Dependency engine (Finish-to-Start, v1)

| Chủ đề | Thiết kế |
|---|---|
| Mô hình | Đồ thị có hướng `predecessor → successor`, chỉ FS, không lag |
| DAG & cycle detection | Kahn; khi còn node có in-degree > 0 → tìm **một chu trình cụ thể** trả về người dùng (`CycleError.cycle`) |
| Validation trước khi lưu | `canAddDependency(pred, succ)` trên **đồ thị đã lưu** (mọi trạng thái, trừ task đã xóa). Lỗi 400/404: `MISSING_PREDECESSOR`, `MISSING_SUCCESSOR`. Lỗi 409: `SELF_DEPENDENCY`, `DUPLICATE_DEPENDENCY`, `CROSS_PROJECT_DEPENDENCY`, `DEPENDENCY_CYCLE` (kèm chu trình). Validate thêm duration (`INVALID_DURATION`, `MISSING_DURATION`) và status (`INVALID_STATUS`) |
| Bất biến | Đồ thị đã lưu **luôn là DAG**, kể cả các cạnh nối task done hoặc cancelled. Hệ quả: mở lại một task không bao giờ tạo chu trình; đổi lại, PM không thêm được cạnh tạo chu trình đi qua một task cancelled (test Q12-6) |
| Topological sort | thứ tự ổn định (sort id khi hòa) để kết quả tái lập |
| Blocking chain | chuỗi predecessor **chưa xong** của một task (truy ngược) |
| Upstream / downstream | tập tổ tiên / hậu duệ (DFS) |
| Cross-sprint | hợp lệ (BR-TSK-08) |
| Completed / cancelled | **Q-12 (CONFIRMED BY PRODUCT OWNER, 13/12/2026):** task `cancelled` và `done` **rời khỏi đồ thị lập lịch đang hoạt động** cùng mọi cạnh nối với chúng. Successor không còn bị chặn, và predecessor **không** được nối lại với successor. Cạnh vẫn được lưu (audit, khôi phục). Xem §1.1 |
| Missing estimate | `missing:'error'` từ chối; chế độ sản phẩm `missing:'zero'` + `incomplete: true` + danh sách task thiếu |
| Multiple predecessors / parallel | ES = max EF của predecessor; task song song có float |
| Multiple critical paths | liệt kê bằng DFS trên cạnh "tight" (EF(pred) = ES(succ), cả hai critical), giới hạn `maxPaths` (20), cờ `truncated` |
| Milestone | task live có duration 0; có thể nằm trên critical path (test G02) |

### 1.1 Chính sách task bị hủy (Q-12)

| Hạng mục | Quy tắc |
|---|---|
| Mặc định | Task `cancelled` bị loại khỏi phép tính CPM đang hoạt động, không chặn successor, và mọi cạnh nối với nó rời đồ thị hoạt động. **Không tự nối lại** predecessor → successor |
| Ví dụ | A(5) → B(cancelled) → C(2): A và C là hai task độc lập; thời gian dự án = **5 ngày** (giả định nguồn lực không giới hạn, cùng ngày bắt đầu); C có ES = 0 và float 3 (test Q12-1) |
| Lịch sử | Bản ghi `task_dependencies` **giữ nguyên**, có thêm `inactiveReason: 'endpoint-cancelled'` (tính khi đọc, không lưu) để hiển thị "dependency tạm ngưng" trong danh sách dependency |
| Impact preview | Trước khi hủy, UI gọi `POST /projects/:id/tasks/:taskId/status-preview {status:'cancelled'}` để xem `diffSchedules` (thời gian dự án đổi bao nhiêu; task nào vào/ra critical; successor nào mất blocker). Prototype: `previewStatusChange` (Q12-5). Khả thi vì một lần tính chỉ < 1 ms ở cỡ demo |
| Mở lại (reopen) | `cancelled → todo`: mọi cạnh đã lưu hoạt động lại. Server vẫn chạy `assertStoredGraph` (phòng dữ liệu import) rồi tính lịch; UI hiện preview "mở lại sẽ chặn lại C, +5 ngày" (Q12-5: 5 → 10) |
| Chu trình khi mở lại | Không xảy ra, vì đồ thị đã lưu luôn là DAG (§1). Nếu dữ liệu import vi phạm, reopen trả 409 `DEPENDENCY_CYCLE` kèm chu trình và không áp dụng |
| Tương lai (FUTURE WORK) | Khi hủy, PM chọn một trong ba: (a) bỏ dependency (mặc định); (b) giữ ràng buộc bằng cách **nối lại có kiểm tra** (pred → succ, validate DAG + preview); (c) gán lại thủ công |
| Task `done` | Được coi là đã thỏa nên cũng rời đồ thị hoạt động. Nếu task done có predecessor còn live thì đó là dữ liệu bất thường: sinh cảnh báo `DONE_WITH_LIVE_PREDECESSOR` và hiển thị cho PM (test Q12-4) |

## 2. Phân biệt các khái niệm (bắt buộc dùng đúng thuật ngữ trong UI/report)

| Khái niệm | Định nghĩa | ArchTime có? |
|---|---|---|
| **Task Dependency Graph** | Đồ thị FS giữa các task của project (mô hình dữ liệu; UI capstone hiển thị dạng bảng) | Có (4 tuần: stretch; 5 tuần: có) |
| **Project Critical Path** | Chuỗi task có total float = 0 quyết định thời gian hoàn thành **còn lại** của toàn project, tính từ ngày trạng thái | Có |
| **Sprint Critical Path** | CPM trên tập task của một sprint; predecessor ngoài sprint chưa xong được coi là **ràng buộc ngoài** với ES ≥ EF của nó trong lịch project | Có (cùng engine, lọc tập) |
| **Personal Blocking Chain** | Chuỗi predecessor chưa xong đứng trước task của một người | Có (view cá nhân) |
| **Resource-constrained Scheduling (RCPSP)** | Lập lịch có giới hạn nguồn lực (một người không làm 2 task cùng lúc) — NP-hard, cần heuristic | **Không** (Future Work). UI ghi "Không tính giới hạn người làm" và **cảnh báo quá tải**: một người có ≥ 2 task live mà khoảng [ES, EF) chồng nhau, nhất là khi các task đó critical. Ngày xong do CPM đưa ra là **ước tính khi nguồn lực không giới hạn**, không phải cam kết |
| **Onboarding Path** | Thứ tự học các step theo prerequisite của plan — là DAG học tập, **không phải lịch** và không có critical path | Có (prerequisite), không áp CPM |

**Không có "critical path của từng người".** Thay bằng các view cá nhân suy ra từ một lịch project (prototype test 11):

| View | Định nghĩa |
|---|---|
| My Critical Tasks | task live của tôi có total float = 0 |
| My Blockers | predecessor chưa xong của task tôi (kèm người phụ trách) |
| My Blocking Tasks / Tasks Waiting for Me | task của người khác đang chờ task chưa xong của tôi |
| My Downstream Impact | với mỗi task của tôi: số task live phía sau (hậu duệ) và tổng float nhỏ nhất của chúng |
| My Suggested Next Tasks | task của tôi đã sẵn sàng (mọi predecessor xong), sắp theo total float tăng dần, rồi thời lượng giảm dần |

## 3. Critical Path Method

### 3.1 Thuật toán (đã cài trong prototype `cpm.mjs`)

```
input: stored tasks (id, projectId, remaining d ≥ 0, status, deps), inputGraphRevision
validate(tasks)                         # id, status, duration, missing/self/duplicate/cross-project dependency
kahnTopologicalSort(all stored tasks)   # stored graph must be a DAG -> throws CycleError(cycle)
active ← tasks with status ∈ {todo, in-progress}; activeEdges ← edges with BOTH endpoints active   # Q-12
order ← kahnTopologicalSort(active, activeEdges)
for t in order:                         # forward pass
    ES[t] ← max(0, max_{p∈pred(t)} EF[p]);  EF[t] ← ES[t] + d(t)
T ← max_t EF[t]                         # thời gian còn lại của project
for t in reverse(order):                # backward pass
    LF[t] ← succ(t) empty ? T : min_{s∈succ(t)} LS[s];  LS[t] ← LF[t] − d(t)
for t: TF[t] ← LS[t] − ES[t]            # total float
       FF[t] ← (succ empty ? T : min_{s} ES[s]) − EF[t]   # free float
critical(t) ← live(t) ∧ TF[t] = 0
paths ← DFS over tight edges from critical tasks without tight predecessor, ending at EF = T (cap maxPaths)
```
`d(t)` = `remainingHours/8` nếu in-progress; = `estimateHours/8` nếu todo. Task done/cancelled không nằm trong đồ thị hoạt động (trả về trong danh sách `inactive`).

### 3.2 Tính lại và lan truyền trễ
- **Remaining critical path**: luôn tính từ ngày trạng thái (day 0) với thời lượng còn lại → task đã xong biến mất khỏi path.
- **Delay propagation**: `diffSchedules(before, after)` → task có EF thay đổi, task vào/ra critical, thay đổi float. Đây là payload của event `CRITICAL_PATH_RECALCULATED`.
- **Chiến lược tính**: tính lại **toàn bộ** O(V+E) sau mỗi thay đổi ảnh hưởng lịch (duration, remaining, status, dependency, xóa task). Với ≤ vài nghìn task là < 100 ms; không cần incremental.
- **Lưu kết quả**: `project_schedules {projectId, inputGraphRevision, computedAt, projectDurationDays, incomplete, tasks[{taskId, ES, EF, LS, LF, TF, FF, critical}], inactive[], criticalPaths, truncated}`. Mỗi project một document; chỉ được thay bằng lệnh ghi có điều kiện `inputGraphRevision < mới` ([16 §3.16](16-database-design.md)).
- **Tính khi đọc (stretch ở gói 4 tuần, P0 ở gói 5 tuần):** `GET /projects/:id/schedule` đọc `graphRevision` + task trong cùng một snapshot đọc (read concern `snapshot` trong transaction đọc, hoặc đọc project trước, task sau, rồi kiểm lại revision; nếu lệch thì đọc lại tối đa 2 lần). Kết quả tính xong được cache bằng lệnh ghi có điều kiện ở trên. Không cần SSE.

### 3.3 Độ phức tạp & giới hạn
O(V+E) thời gian/bộ nhớ; liệt kê path có thể hàm mũ → giới hạn. Giới hạn: chỉ FS, không lịch làm việc/ngày nghỉ (hiển thị ngày dự kiến = ngày trạng thái + ngày làm việc, bỏ qua cuối tuần ở lớp hiển thị), không giới hạn nguồn lực, một assignee/task.

## 4. Real-time synchronization

### 4.1 Đánh giá công nghệ

| Lựa chọn | Hiện trạng | Đánh giá |
|---|---|---|
| **Server-Sent Events** | **Đã có** `/api/notifications/stream` (fetch + Authorization header, heartbeat 25 s, đóng sau 25 phút để xác thực lại), `NotificationHub` EventEmitter theo user | **Chọn**: luồng server→client là đủ (cập nhật đi qua REST); không thêm thư viện; qua proxy tốt |
| WebSocket / Socket.IO | Không có | Hai chiều không cần; thêm phụ thuộc, sticky session |
| Redis Pub/Sub | Không có | Chỉ cần khi **nhiều instance API**. Hiện một instance (UNKNOWN — xác minh). Lộ trình: dùng MongoDB change stream trên `project_events` trước khi nghĩ tới Redis |
| Kafka / message broker | — | Quá mức quy mô |
| Polling fallback | — | Khi SSE lỗi liên tục: poll `GET /projects/:id/events?afterSeq=` mỗi 10 s |

### 4.2 Luồng

```mermaid
sequenceDiagram
  actor PM
  participant API as API (REST)
  participant DB as MongoDB
  participant HUB as RealtimeHub (SSE)
  actor NC as Newcomer (dashboard mở)
  PM->>API: PATCH /projects/P/tasks/T2 {estimateHours:40, expectedVersion:3}
  API->>API: Policy require(P, write)
  loop tối đa 3 lần khi REVISION_CONFLICT
    API->>DB: read project.graphRevision = r + toàn bộ task/edge của P
    API->>API: áp patch lên bản sao, kiểm task.version = 3, assertStoredGraph (DAG, endpoints, duration)
    API->>DB: BEGIN TRANSACTION
    API->>DB: projects.updateOne({_id:P, graphRevision:r}, {$inc:{graphRevision:1, eventSeq:1}})
    alt matchedCount = 0 (người khác đã đổi đồ thị)
      API->>DB: ABORT, thử lại vòng lặp
    end
    API->>DB: project_tasks.updateOne({_id:T2, version:3}, {$set, $inc:{version:1}})
    API->>DB: insert project_events {projectSeq = eventSeq mới, graphRevision: r+1}
    API->>DB: COMMIT
  end
  alt task.version lệch
    API-->>PM: 409 VERSION_CONFLICT + bản hiện tại (không retry)
  end
  API->>API: computeSchedule(snapshot tại r+1) + diff với schedule cũ
  API->>DB: project_schedules.updateOne({projectId:P, inputGraphRevision:{$lt:r+1}}, schedule, upsert)
  Note over API,DB: duplicate key → đọc lại; nếu bản đã lưu < r+1 thì thử lại updateOne (không upsert); chỉ khi ghi thành công mới phát event
  API->>HUB: publish(event CRITICAL_PATH_RECALCULATED {graphRevision:r+1, diff})
  HUB->>HUB: recipients = người đang subscribe P ∩ có quyền read P (kiểm tra lại)
  HUB-->>NC: event: CRITICAL_PATH_RECALCULATED {projectSeq, diff, myImpact}
  NC->>NC: seq liên tục? áp diff : GET /projects/P/schedule (resync)
  API-->>PM: 200 {task, schedule}
```

### 4.3 Ranh giới nhất quán: `graphRevision`

**Vấn đề (bản trước):** OCC theo từng task không đủ. Hai request thêm A→B và B→A cùng đọc một đồ thị không có cạnh, mỗi request tự kiểm tra thì đều không thấy chu trình, rồi cùng ghi vào **hai document khác nhau**, nên version của task không chặn được và kết quả là có chu trình (prototype C01). Cách "đọc thấy `task.updatedAt > schedule.computedAt` thì tính lại" cũng không phát hiện được trường hợp một lịch cũ được ghi muộn hoặc một dependency đã bị xóa.

**Thiết kế (RECOMMENDED):**

| Thành phần | Quy tắc |
|---|---|
| Đơn vị nhất quán | **Đồ thị lập lịch của một project.** `projects.graphRevision: Number` (bắt đầu từ 0) |
| Mutation thuộc ranh giới | Tạo/xóa task; sửa `estimateHours`, `remainingHours`, `status` (gồm cancel/reopen/done); thêm/xóa dependency; import Jira làm đổi task/edge; mọi trường khác là đầu vào CPM. Các trường **không** ảnh hưởng lịch (title, description, componentRefs, docRefs, assignee) chỉ cần OCC theo task, không tăng `graphRevision` |
| Nguyên tử | Một **transaction MongoDB** (Atlas là replica set, kể cả M0) gồm: (1) `projects.updateOne({_id, graphRevision: r}, {$inc:{graphRevision:1, eventSeq:1}})`; (2) ghi task/edge (kèm điều kiện `version` nếu client gửi `expectedVersion`); (3) insert `project_events`. Nếu (1) có `matchedCount = 0` thì abort, kiểm tra lại trên đồ thị mới, tối đa 3 lần (`REVISION_CONFLICT` nội bộ; client không thấy trừ khi hết lượt thì nhận 503 `GRAPH_BUSY`) |
| Validation | Chạy trên **ảnh đồ thị đã đọc ở revision r** (sau khi áp mutation): `assertStoredGraph`. Vì commit chỉ thành công khi revision vẫn là r, phần validate và phần ghi được buộc vào **cùng một trạng thái**. Chỉ đọc rồi tăng revision ở một chỗ khác là không đủ |
| Kết quả cho A→B ∥ B→A | Request thắng commit r→r+1. Request thua bị abort, kiểm tra lại tại r+1, thấy chu trình và trả 409 `DEPENDENCY_CYCLE` (prototype C02) |
| Sửa không liên quan cùng lúc | Request thua retry phía server và cả hai đều được áp dụng (C03). Tranh chấp chỉ xảy ra trong phạm vi một project, và mỗi transaction chỉ vài ms |
| OCC theo task | Vẫn giữ `expectedVersion` cho thao tác người dùng (tránh ghi đè mất dữ liệu khi hai tab sửa cùng task) → 409 `VERSION_CONFLICT`, **không** retry (C04) |
| Schedule | `inputGraphRevision` = revision đã dùng để tính. Ghi bằng `updateOne({projectId, inputGraphRevision: {$lt: n}}, …, {upsert:true})`; lịch cũ ghi muộn sẽ không khớp điều kiện. **Lỗi trùng key không tự chứng minh đã có bản mới hơn** (hai lần ghi đầu tiên song song, rev 5 và rev 6, khi chưa có document): khi gặp duplicate key thì đọc lại `inputGraphRevision` đã lưu; nếu nhỏ hơn n thì thử lại `updateOne` có điều kiện **không upsert** (tối đa 3 lần); nếu ≥ n thì bỏ qua. Event `CRITICAL_PATH_RECALCULATED` chỉ phát **sau** khi ghi thành công và mang `inputGraphRevision`; client bỏ qua event có revision nhỏ hơn bản đang hiển thị (review cuối N-08, test CPM-TX-04). Cache personal view theo assignee phải invalidation riêng vì đổi assignee không tăng `graphRevision`. Đọc lịch: nếu `schedule.inputGraphRevision < project.graphRevision` thì tính lại khi đọc |
| Phương án thay thế nếu không dùng được transaction | Khóa project bằng lease (`project_locks {projectId, owner, until}` qua `findOneAndUpdate`) bao quanh đọc-validate-ghi; chậm hơn và cần xử lý lock hết hạn. **Không chọn** vì Atlas đã hỗ trợ transaction |
| Import Jira | Toàn bộ một lần import là **một** mutation đồ thị (một transaction, tăng revision một lần) |

### 4.4 Vấn đề và cách giải (realtime)

| Vấn đề | Giải pháp |
|---|---|
| Concurrent task updates | Ranh giới `graphRevision` (§4.3) cho trường ảnh hưởng lịch; OCC theo `version` cho mọi cập nhật task |
| Optimistic concurrency control | client gửi `expectedVersion`; 409 kèm bản hiện tại để client áp lại |
| Event ordering | `projectSeq` tăng đơn điệu theo project (`$inc` atomic trên `projects.eventSeq`) |
| Duplicate events | client bỏ event có `projectSeq ≤ lastSeq` hoặc `eventId` đã thấy |
| Stale client state / out-of-order | thấy khoảng trống seq → `GET /projects/:id/events?afterSeq=` (giữ 7 ngày) hoặc tải lại schedule đầy đủ |
| Reconnect & resync | khi kết nối lại, client gửi `lastSeq` từng project; server gửi bù hoặc `RESYNC_REQUIRED` |
| Unauthorized subscriptions | subscribe chỉ chấp nhận projectId người dùng có `read`; **mỗi lần publish kiểm tra lại** quyền (người vừa bị gỡ không nhận) |
| Multi-project subscriptions | một kết nối SSE/người; danh sách project trong query `?projects=` hoặc cập nhật qua `POST /realtime/subscriptions`; tối đa 20 |
| Organization isolation | event mang `organizationId`; recipient phải là thành viên active của org đó (suspended → loại) |
| Jira webhook retries | Capstone không dùng webhook Jira (import một chiều theo yêu cầu); nếu thêm: idempotent theo `issue.id + updated` |
| Transaction consistency | Task/edge + `graphRevision` + event nằm trong **một transaction** (§4.3). Schedule ghi sau, có điều kiện theo `inputGraphRevision`; nếu ghi lỗi thì lần đọc sau thấy `inputGraphRevision < graphRevision` và tính lại. Không còn dựa vào `updatedAt` |
| Worker failure | Task/CPM chạy trong API (nhanh, đồng bộ); mining progress từ worker được API đọc DB và phát lại (không cần kênh giữa worker và API) |
| Notification delivery | Event realtime là "best effort"; điều quan trọng (ONBOARDING_ASSIGNED, REVIEW_REQUESTED, TASK_BLOCKED cho assignee) **đồng thời** ghi `notifications` (bền, 90 ngày) như hiện có |
| Thu hồi quyền | khi ProjectMember bị xóa: publish `ACCESS_REVOKED` cho user đó, gỡ khỏi subscription |
| Nhiều instance API | `NotificationHub` hiện dùng EventEmitter trong một process, nên event phát ở instance A không tới client nối vào instance B. Capstone chạy **một instance** (giả định, cần xác minh ở [15 §0](15-system-architecture-and-mining-worker.md)). Khi ≥ 2 instance thì xem §4.5 |

### 4.5 Có cần Redis/Kafka/broker?
**Không** ở quy mô capstone và một instance API. Điều kiện xem xét lại: chạy ≥ 2 instance API → bật change stream trên `project_events` (đã là collection bền) làm nguồn publish cho mọi instance; Redis chỉ khi change stream không đáp ứng độ trễ.

## 5. Kịch bản demo realtime (2 tài khoản)

| Bước | PM (cửa sổ trái) | Newcomer (cửa sổ phải, My Tasks đang mở) |
|---|---|---|
| 1 | Mở bảng Critical Path (danh sách task + dependency): T1→T2→T4→T5 tô đỏ, 9 ngày | My Tasks: T3 "Suggested next", T5 "Critical", T6 chờ T2 |
| 2 | Tăng estimate T2 "Authentication API" từ 3 lên 5 ngày | < 1 s: banner "Project finish moved +2 days (9 → 11)"; T5 vẫn critical; T6 chờ lâu hơn; T3 float 3→5 |
| 3 | Thêm dependency T6 → T5 | T5 thêm blocker T6; tổng thời gian giữ 11 ngày; float T6 từ 3 → 1 (T5 bắt đầu ngày 9, T6 xong ngày 8) |
| 4 | Đặt T3 thành `done` | T3 biến mất khỏi danh sách; Suggested next cập nhật |
| 5 | Thử thêm T5 → T1 | PM nhận 409 với chu trình "T1 → T2 → T4 → T5 → T1"; Newcomer không nhận event |
| 6 | Ngắt mạng Newcomer 30 s, PM đổi T4 | Khi có mạng lại: client phát hiện thiếu seq → resync → đúng trạng thái |

## 6. Phạm vi và effort (cập nhật 13/12/2026)

| Lát cắt | Nội dung | Effort | 4 tuần | 5 tuần |
|---|---|---|---|---|
| **CPM-core (tính khi đọc)** = E9 | `task_dependencies`, `graphRevision` + transaction, validate, engine (D port từ prototype), `GET /schedule`, bảng ES/EF/float + tô critical | MD 1,5 · D 1,5 · B 1 ([22](22-implementation-backlog.md)) | **Stretch** (cut-off §6.1) | ✓ |
| Dependency Graph (SVG) + Critical Path Dashboard dạng đồ thị | dùng lại layout SVG có sẵn | MD 0,5 · B 3,5 | — (bảng thay thế) | — (không vừa, [22 §2.1](22-implementation-backlog.md)) |
| Realtime SSE theo project = E10a | `project_events`, `projectSeq`, resync, `ACCESS_REVOKED` | MD 2 · B 0,5 | — | ✓ |
| Personal Blocking View (My Tasks) = E10b | personal views từ một lịch | MD 0,5 · D 1 | — | ✓ |
| Schedule impact notifications + impact preview | `TASK_BLOCKED`, banner thay đổi ngày xong, `status-preview` | MD 1,5 · B 1 | — | tùy chọn, chỉ khi xong trước 08/01 |

### 6.1 Cut-off
- **Checkpoint W2** (Thứ Sáu 25/12, gói 4 tuần): E9 chỉ được bắt đầu nếu MD/B/D đi trước kế hoạch lần lượt ≥ 1,5/1/1,5 pd (hoặc đã cắt hạng mục tương ứng) và không còn lỗi P0 mở ([23 §2](23-roadmap-4-weeks.md#2-mốc)); nếu không thì CPM là Future Work của gói 4 tuần (task native vẫn phục vụ onboarding).
- **Checkpoint W4** (Thứ Sáu 08/01, gói 5 tuần): nếu realtime chưa ổn định thì tắt `FEATURE_REALTIME_SCHEDULE`, giữ CPM tính khi đọc + nút làm mới.
