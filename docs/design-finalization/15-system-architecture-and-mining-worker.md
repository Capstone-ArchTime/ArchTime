# 15 — System Architecture, K16 & Mining Worker

> Định hướng: **Modular Monolith + Separate Background Worker**. Không microservices (không có nhu cầu đã chứng minh: một đội, một DB, một ngôn ngữ, tải thấp).

## 0. Hạ tầng thực tế — đã biết và UNKNOWN

| Hạng mục | Đã biết (nguồn) | UNKNOWN | Cách kiểm chứng (không chạm production) |
|---|---|---|---|
| Web | Vercel, project `arch-time`, `https://arch-time-teal.vercel.app` (`docs/deploy/staging.md`, nhánh `chore/render-deploy`, 02/12) | — | — |
| API | Render web service `archtime-be` (staging doc); `render.yaml` (chưa merge) ghi `archtime-api`, `plan: free`, `MINING_MAX_CONCURRENT=1`, region singapore | **Gói hiện tại sau nâng cấp** (RAM, CPU, số instance), service nào là thật (`archtime-be` vs Blueprint), auto-deploy có lấy `Develop` mới (a5cbe9c) chưa | Owner xem Render Dashboard → Settings → Instance Type; Events (deploy gần nhất có commit a5cbe9c?); Metrics (memory/CPU trong lần mine gần nhất). Hoặc chạy Render MCP **read-only** (`get_service`, `get_metrics`) sau khi PO cho phép |
| DB | MongoDB Atlas M0 (512 MB) theo staging doc | Đã nâng cấp cluster chưa; replica set (cần cho transaction/change stream — M0 vẫn là replica set) | Atlas UI → Cluster tier |
| Đĩa | Render free: đĩa tạm, mất khi restart | Gói mới có persistent disk? | Dashboard → Disks |
| Số instance API | Giả định 1 | — | Dashboard → Scaling |

**Kết luận:** mọi target hiệu năng dưới đây là **đề xuất**; số đo thật chỉ có từ commit message #102/#106 (đo trên máy dev và giới hạn heap 200 MB).

## 1. K16 — đánh giá lại

### 1.1 Bằng chứng mới (origin/Develop)
| Commit | Bằng chứng ghi trong commit | Kết luận |
|---|---|---|
| eb6dcfd (#102) | `commons-cli` (Java): 50 commit × ~2.000 cạnh = 90.000 cạnh/batch; Mongoose biến mỗi node/edge thành subdocument → `insertMany` cả batch cần > 100 MB → hết heap trên 512 MB, restart; watcher thử lại 6 giờ một lần và làm sập lại. Sau fix (5 snapshot/insert): dưới heap 200 MB qua 260 commit | **Nguyên nhân gốc 1: bộ nhớ khi lưu batch** |
| a5cbe9c (#106) | Mine chính repo ArchTime: heap OOM, exit 134 ở commit đầu; `ts.Program` giữ mọi AST + default lib ~200 MB; sau fix đỉnh 49 MB thay vì 220 MB; graph (nodes, edges, graphHash) trùng bản cũ trên 7 repo | **Nguyên nhân gốc 2: bộ nhớ extractor TS** |

**Trạng thái K16: _MITIGATED — CHƯA XÁC MINH_ (không phải "đã giải quyết").** Hai nguyên nhân gốc đã được xác định và có bản sửa trên origin/Develop. Bằng chứng duy nhất là commit message, đo trên máy dev với giới hạn heap 200 MB. Chưa có số đo nào trên hạ tầng đã nâng cấp, và local `Develop` (5ca793e) **chưa có** hai bản sửa này. K16 chỉ được đóng khi BM-K1, BM-K2, BM-K3 và BM-K5 đạt ngưỡng trên môi trường đích (§1.3). Gói 5 tuần chỉ cấp effort cho BM-K1/K3 trên hạ tầng đích (E3b), nên kể cả ở 5 tuần, K16 dự kiến là **MITIGATED — XÁC MINH MỘT PHẦN**, trừ khi PO cấp thêm ~0,5–1 pd cho BM-K2/K5 trên hạ tầng đích (Q-07). Báo cáo và slide phải dùng đúng cách gọi này.

### 1.2 Các giả thuyết còn lại

| Yếu tố | Trạng thái | Cần đo |
|---|---|---|
| Memory | Hai nguồn chính đã fix; còn `batchGraphs` (≤ 50 graph) + 64 graph gần nhất trong RAM | heap peak khi mine repo lớn trên gói mới |
| Event loop blocking | **Còn** — parse đồng bộ từng file, `readFileSync`, tính diff đồ thị đều trên main thread | event loop delay p99 trong lúc mine; `/api/health` p95 |
| CPU | Một core free tier bị chia sẻ | CPU % |
| Git checkout overhead | `git checkout` mỗi commit | thời gian/commit |
| AST parsing cost | tỷ lệ với số file | ms/file |
| Graph storage | full graph mỗi snapshot (MongoDB 512 MB nếu vẫn M0) | dung lượng DB sau mine |
| Batch size / concurrency | 50 / `MINING_MAX_CONCURRENT=1` | thử 20/50 |
| Health check timeout | Render kiểm `/api/health` | độ trễ health khi mine |
| Repository size, disk, temp files | clone trong `mining-cache/`; đĩa tạm | dung lượng đĩa, dọn sau job |

### 1.3 Kế hoạch benchmark (chạy trên **local** trước; staging chỉ khi PO cho phép)

| ID | Kịch bản | Repo | Đo | Ngưỡng đạt (đề xuất) |
|---|---|---|---|---|
| BM-K1 | Mine 200 commit, 1 job | ArchTime (TS, monorepo) | heap peak (`process.memoryUsage`), RSS, event loop delay (`perf_hooks.monitorEventLoopDelay`), thời gian/commit | heap < 60 % RAM gói; ELD p99 < 200 ms |
| BM-K2 | Như trên | `apache/commons-cli` (Java, regex) | như trên | như trên |
| BM-K3 | Mine + 20 req/s vào API đọc (k6/autocannon) | ArchTime | `/api/health` & `/projects/:id` p95 | p95 < 500 ms |
| BM-K4 | 2 job đồng thời | 2 repo vừa | heap, ELD | không OOM |
| BM-K5 | Restart giữa job | bất kỳ | thời gian khôi phục, batch đã lưu | job tiếp tục được, không mất batch đã lưu |
| BM-K6 | Dung lượng | 3 repo demo đầy đủ | MB DB, MB đĩa clone | < 50 % quota |

Công cụ: script đo trong `BE/scripts/bench-mining.ts` (đề xuất, khi implement), không dùng dịch vụ trả phí.

## 2. Mining Worker

### 2.1 So sánh phương án

| Phương án | Ưu | Nhược | Hợp stack/thời gian? |
|---|---|---|---|
| **Database-backed queue** (`miningjobs` + lease) | Không thêm hạ tầng; `MiningJob` đã có status/progress/batch; `recoverInterruptedJobs` đã có | Throughput thấp (đủ) ; polling DB | **Có — chọn** |
| Redis queue / **BullMQ** | Chuẩn, retry/backoff sẵn | Thêm Redis (Render Key Value trả phí), viết lại enqueue | Không cần ở quy mô này |
| Worker Threads | Gỡ CPU khỏi event loop API | Chung heap giới hạn process; lỗi OOM vẫn giết process | Dùng **bên trong** worker cho parse (P2) |
| Child process (`fork`) | Cô lập heap/crash khỏi API, cùng instance, không thêm chi phí service | Chung CPU/RAM instance | **Chế độ triển khai `fork`** |
| Dedicated background service | Cô lập hoàn toàn | Chi phí thêm một service (Render Background Worker) | **Chế độ `service`** nếu gói cho phép |

**Quyết định (RECOMMENDED):** một entrypoint mới `src/worker.ts` chạy `MiningService` + `RepositoryWatcher` + conformance background + billing reconcile; hàng đợi là `miningjobs`. Ba chế độ cấu hình `WORKER_MODE`:
- `inline` — như hiện tại (mặc định cho dev/test, giữ test hiện có);
- `fork` — API `child_process.fork('dist/worker.js')`, tự khởi động lại khi chết;
- `service` — chạy như Render Background Worker riêng (`startCommand: node dist/worker.js`), API không chạy job.

### 2.2 Thiết kế hàng đợi

| Chức năng | Thiết kế |
|---|---|
| Job creation | API `enqueue` tạo `MiningJob{status:'queued'}` (giữ API hiện có) |
| Deduplication | Unique partial index **`{projectId}`** với `status ∈ {queued, running}` cho mọi kind ghi dữ liệu mining (`mine/scan/watch`) → **một writer cho mỗi project** (khớp BR hiện có "một job/project"). Trước đây là `{projectId, kind}`, cho phép `scan` và `mine` cùng chạy và cùng ghi `projects.status` (review cuối N-05) |
| Worker claim | `findOneAndUpdate({status:'queued', $or:[{notBefore:null},{notBefore:{$lte:now}}]}, {$set:{status:'running', leaseOwner:workerId, leaseToken:<UUID mới>, leaseExpiresAt:now+60s, startedAt}, $inc:{fencingToken:1}}, {sort:{createdAt:1}, returnDocument:'after'})`. Worker giữ `(jobId, leaseToken, fencingToken)` trong bộ nhớ |
| Lease & heartbeat | Gia hạn có điều kiện **giống hệt điều kiện fence**: `updateOne({_id, leaseToken, fencingToken, status:'running', leaseExpiresAt:{$gt:now}}, {$set:{leaseExpiresAt:now+60s, progress…}})` mỗi ≤ 20 s. Lease đã hết hạn thì **không tự gia hạn được**, kể cả khi sweeper chưa chạy (N-05). `matchedCount = 0` nghĩa là **đã mất quyền sở hữu**: worker dừng ngay, không ghi gì thêm, dọn thư mục tạm của mình |
| Dead job recovery | sweeper: `updateOne({_id, status:'running', leaseToken: <giá trị vừa đọc>, leaseExpiresAt:{$lt: now − 30 s}}, {$set:{status:'queued'}, $unset:{leaseToken:1, leaseOwner:1}, $inc:{attempts:1}})` (CAS trên `leaseToken`, nên không requeue job vừa được claim lại). Thay cho `recoverInterruptedJobs` lúc khởi động |
| **Fencing khi ghi** (mới) | Mọi lệnh ghi được bảo vệ (lưu batch snapshot + evidence, cập nhật `projects.status/lastMinedAt`, chuyển trạng thái job sang terminal) chạy trong **một transaction** bắt đầu bằng `miningjobs.updateOne({_id, leaseToken, fencingToken, status:'running', leaseExpiresAt:{$gt:now}}, {$set:{leaseExpiresAt:now+60s, lastBatchAt:now}})`. Nếu `matchedCount = 0` thì abort và worker dừng. Vì vậy một worker đã mất lease **không thể** ghi kết quả, kể cả khi nó chạy chậm hơn thời hạn lease. Snapshot ghi thêm `jobId`, `fencingToken` để truy vết |
| Idempotency | Unique partial index snapshot `{projectId, fullHash, extractorVersion}` với `supersededAt: null`. Ghi batch bằng `bulkWrite` gồm `updateOne({projectId, fullHash, extractorVersion, supersededAt:null}, {$setOnInsert: snapshot}, {upsert:true})` cho từng snapshot (cùng evidence), **không** dùng `insertMany` rồi bỏ qua duplicate key: một batch lẫn snapshot đã có và snapshot mới vẫn ghi đủ phần mới, không abort cả transaction (N-05). Một batch nằm trọn trong một transaction (5 snapshot/lần như #102) |
| Ghi một phần / retry | Lỗi giữa batch thì transaction rollback; job retry từ checkpoint `progress.lastCommittedHash`, **được ghi trong cùng transaction với batch** (không ghi checkpoint riêng). `attempts ≤ 3` rồi `failed` |
| Phạm vi fence | Mọi lệnh ghi của worker đều nằm sau fence: lưu batch snapshot + evidence, checkpoint, `discard/supersede` khi re-mine `force`, dọn evidence, cập nhật `projects.status/lastMinedAt`, chuyển job sang terminal. Re-mine `force`: snapshot mới được ghi trước với `stagedFor: jobId` (nằm ngoài unique active, nên không đụng bản cũ cùng `fullHash` + `extractorVersion`); commit có cùng hash **và** cùng extractor version thì giữ bản cũ, không ghi lại (extract tất định). Cuối cùng **một** transaction có fence xóa `stagedFor` của bản mới và supersede/xóa bản cũ (theo quy tắc `pinCount`, [16 §3.19](16-database-design.md)). Crash giữa chừng chỉ để lại snapshot mới thừa, resume dọn tiếp; không bao giờ có trạng thái "đã xóa cũ, chưa có mới" |
| Thư mục làm việc | Hiện tại `repoDir(projectId)` dùng chung cho cả project. Đổi thành mỗi lần claim một thư mục checkout riêng `<cache>/<projectId>/<jobId>-<fencingToken>`; clone cache dùng chung chỉ để đọc (fetch dưới khóa theo project). Như vậy worker cũ và worker mới không giẫm lên nhau |
| Concurrency ban đầu | `MINING_MAX_CONCURRENT = 1` cho mỗi worker và một worker. Chỉ tăng khi BM-K4 đạt ngưỡng |
| Retry & backoff | `attempts ≤ 3`; `notBefore = now + 2^attempts phút`; lỗi không thể thử lại (repo không tồn tại, token sai) → `failed` ngay |
| Cancellation | API đặt `cancelRequestedAt`; worker kiểm tra giữa commit (cờ hiện có) |
| Resume | batch đã lưu giữ nguyên; job "remaining" tiếp từ snapshot cuối (đã có) |
| Progress tracking | giữ trường hiện có; API đọc DB và phát SSE `MINING_PROGRESS_UPDATED` (poll 2 s mỗi project đang có người xem) |
| Resource limits | `--max-old-space-size` theo gói; `MINING_MAX_CONCURRENT` per worker; giới hạn file/repo (`maxRepoSizeMb`) |
| Cleanup | xóa thư mục checkout tạm sau job; giữ clone cache theo LRU dung lượng |
| Observability | log JSON có `jobId`, `projectId`, heap/ELD mỗi batch; `GET /api/admin/jobs` (có) thêm `leaseOwner`, `attempts` |

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running: worker claim (lease)
  running --> running: heartbeat / progress
  running --> completed
  running --> failed: lỗi không thử lại / hết attempts
  running --> queued: lease hết hạn + grace (worker chết/treo), attempts+1, fencingToken tăng ở lần claim kế tiếp
  queued --> cancelled: hủy
  running --> cancelled: hủy (giữa commit)
```

**Rủi ro tách worker:** API hiện có đọc clone cho việc gì khác ngoài mining không? Kiểm tra sơ bộ: không có tham chiếu `mining-cache` trong `application/` và `presentation/`; co-change (v2) đọc clone **trong** mining. Cần xác nhận lại khi implement (RISK-12 ở [26](26-risks-and-fallbacks.md)).

## 3. C4 — To-Be

```mermaid
flowchart LR
  U[Users: Org Owner/Admin, PM, Member/Newcomer, Platform Admin] --> SPA[Web App<br/>React 19 SPA · Vercel]
  AG[AI Coding Agent] -->|MCP / agent token| API
  SPA -->|HTTPS REST| API[API Service<br/>Node/Express modular monolith · Render web]
  SPA -->|SSE /api/realtime/stream| API
  API --> DB[(MongoDB Atlas)]
  W[Worker<br/>node dist/worker.js · fork hoặc Render worker] -->|claim/lease/progress| DB
  W --> GIT[Git hosting]
  W --> LLM[LLM providers]
  API --> LLM
  API --> PAY[payOS / MoMo / VNPay / simulator]
  API --> JIRA[Jira Cloud]
  API --> MAIL[SMTP]
  API --> GHO[GitHub OAuth]
```

Module của API (giữ cấu trúc 4 lớp hiện có): Identity & Org · Projects & Access · Mining (enqueue) · Architecture (views, versions, models, conformance) · Onboarding (plans, assignments, assessment, contributions) · Tasks & Schedule · Mentor · Billing · Realtime · Admin.

## 4. Performance targets (ĐỀ XUẤT — chưa đo)

| Chỉ số | Target đề xuất | Cách đo | Đã đo? |
|---|---|---|---|
| API latency (đọc thường) | p95 < 300 ms, khi đang mine p95 < 500 ms | BM-K3 | Chưa |
| Mining throughput | ≥ 1 commit/s cho repo ~500 file TS | BM-K1 | Chưa (chỉ có "260 commit dưới heap 200 MB") |
| Memory | heap peak < 60 % RAM gói khi mine | BM-K1/K2 | Một phần: 49 MB đỉnh extractor (#106, máy dev) |
| Event loop delay (API) | p99 < 100 ms khi worker `fork/service` | ELD monitor | Chưa |
| Concurrent mining jobs | 2 job không OOM | BM-K4 | Chưa |
| Architecture graph rendering | ≤ 300 node hiển thị < 1 s trên laptop | đo FE | Chưa |
| Critical path recalculation | < 100 ms cho 2.000 task (server) | test unit | Prototype revision 2.1: 10.000 task / 29.970 cạnh 73–112 ms (máy dev) |
| Realtime latency | p95 < 1 s từ commit DB tới client | đo timestamp event | Chưa |
| Multi-user consistency | 0 lost update trong test 2 người | AT-06 | Prototype mô phỏng: pass |
| Failure recovery | job tiếp tục < 2 phút sau worker chết | BM-K5 | Chưa |
| Fencing | worker cũ bị treo quá lease rồi chạy tiếp: 0 lệnh ghi được chấp nhận | test tích hợp WK-01 (tạm dừng worker bằng debugger/`SIGSTOP`) | Chưa |

### 4.1 Thứ tự đưa vào (khớp roadmap)
1. **4 tuần:** giữ `WORKER_MODE=inline`; thêm `leaseToken/fencingToken` + điều kiện fence cho các lệnh ghi (vẫn cần vì restart và watcher có thể chạy chồng nhau); concurrency 1; chạy BM-K1/K2/K5 local. **Chưa tách process.**
2. **Chỉ khi BM-K3 không đạt** (API chậm khi đang mine): bật `WORKER_MODE=fork`. Không nằm trong gói nào ([22 §2.1](22-implementation-backlog.md), MD 1,5 pd); muốn làm phải đổi lấy hạng mục khác.
3. `service` chỉ dùng khi gói Render cho phép và có số đo chứng minh cần thiết.
