# 21 — Testing Strategy

> Nền hiện có: **1021/1021 test BE pass** (chạy cô lập trên bản export origin/Develop, 13/12/2026), CI chạy `npm test` cho BE (có MongoDB) và FE, và **cấm test bị skip** (`.github/workflows/ci.yml`). Prototype CPM: **31/31 pass** ([prototypes/critical-path](prototypes/critical-path/README.md)).

## 1. Các tầng

| Tầng | Công cụ | Phạm vi mới |
|---|---|---|
| Unit | `node:test` (BE như hiện có) | policy table-driven, engine CPM, validate DAG, quy tắc thời gian metric, sanitize |
| Repository/tích hợp | MongoDB thật trong CI (replica set một node để chạy được transaction) | `graphRevision` CAS, `clearImported`, append-only mapping, pin, fence worker |
| API | supertest-style theo mẫu test hiện có | mã lỗi §8 của [17](17-api-and-event-contracts.md), 404 vs 403 |
| E2E | Playwright (repo đã có cấu hình report trong `.gitignore`) | AT-01…AT-12 |
| Hiệu năng | script local | BM-K1…K6, FE-PERF-01, CPM 2.000 task |
| Hồi quy nghiên cứu | script so `graphHash` | RES-01 |

**Lưu ý CI:** transaction MongoDB cần replica set. CI hiện có MongoDB service; phải cấu hình `--replSet rs0` + `rs.initiate()` (MD, 0,25 pd, tính trong E17). Nếu không làm được, test của ranh giới `graphRevision` sẽ bị skip, và CI hiện tại sẽ fail vì đã cấm skip. Đây là hành vi mong muốn.

## 2. Bộ test theo rủi ro

| ID | Rủi ro / tính năng | Test chính | Gói |
|---|---|---|---|
| RB-N01…N30 (4T: 27 case, bỏ N23/N25/N26) | Phân quyền, chống leo thang | [04 §6](04-rbac-and-access-control.md#6-negative-test-cases-bắt-buộc-chạy-tự-động), table-driven trên cả hai policy + API cho các ô nhạy cảm | 4T |
| CPM-01…37 | Thuật toán CPM | Port nguyên 37 case của prototype sang TS; kết quả phải **trùng** prototype (R01–R13, Q12-1…6, V01–V04, G01–G04, C01–C06, P01–P04) | 5T (4T nếu stretch) |
| CPM-TX-01 | A→B ∥ B→A trên MongoDB thật | 2 request song song (Promise.all, có độ trễ chèn giữa validate và commit): đúng 1 thành công, 1 nhận 409 `DEPENDENCY_CYCLE`; đồ thị cuối là DAG | 5T |
| CPM-TX-02 | Schedule cũ ghi muộn | ghi schedule rev 5 sau rev 6 → bị bỏ qua | 5T |
| CPM-TX-03 | Sửa không liên quan cùng lúc | cả hai thành công, `graphRevision` +2, `projectSeq` liên tục | 5T |
| CPM-TX-04 | Hai lần ghi schedule đầu tiên song song (rev 5, rev 6, chưa có document) | bản lưu cuối cùng là rev 6; event chỉ phát sau khi ghi thành công | 5T |
| TS-ISO-01 | Import trùng key native | task native không đổi | 4T |
| TS-ISO-02 | `clearImported` | chỉ xóa task Jira của nguồn đó; task native, refs, contribution còn nguyên | 4T |
| TS-ISO-03 | Link commit | commit có key `AT-12` chỉ link vào task đúng nguồn | 4T |
| TS-ISO-05 | Commit chứa `AT-12` và `AT-13` cùng mơ hồ, khi có cả task native và Jira cùng key; `clearImported` với sprint của hai nguồn | link ở trạng thái `ambiguous`, không tự chọn; chỉ sprint của nguồn bị clear mới bị xóa | 4T |
| TS-ISO-04 | Migration 5 bước | chạy trên bản sao dữ liệu seed: trước/sau đếm task = nhau, 0 task thiếu `source` | 4T |
| IM-01 | Generate lại mapping | mapping cũ vẫn đọc được qua `mappingId`; `isCurrent` đúng một | 4T |
| IM-02 | Re-mine `force` | snapshot có pin được giữ (`supersededAt`), snapshot không có pin bị xóa | 4T |
| IM-03 | Task/plan/quiz/compare cũ | hiển thị artifact đã ghim sau IM-01/IM-02 | 4T |
| IM-04 | Orphan check | script đếm tham chiếu mồ côi = 0 | 4T |
| IM-05 | Tạo pin song song với GC/re-mine trên cùng snapshot (MongoDB thật, chèn độ trễ) | đúng một bên thành công; không có pin trỏ tới artifact đã xóa; `pinCount` = số dòng pin | 4T |
| IM-06 | Rollback binary cũ sau E5 | binary cũ chỉ ghi `architecturemappings` (legacy); revision đã ghim không đổi; `schema_meta` chặn binary mới trên schema lạ | 4T |
| WK-01 | Worker mất lease | tạm dừng worker A quá lease + grace, worker B claim; A tiếp tục chạy → mọi lệnh ghi của A bị fence từ chối, không có snapshot trùng | 4T |
| WK-02 | Crash giữa batch | không có batch ghi một nửa; retry không tạo bản trùng (unique partial) | 4T |
| WK-03 | Lease hết hạn trước khi sweeper chạy | heartbeat của worker cũ trả `matchedCount 0`, worker dừng; không tự gia hạn | 4T |
| WK-04 | Job `scan` khi `mine` đang chạy cùng project | bị chặn bởi unique `{projectId}` (409 `JOB_ACTIVE`) | 4T |
| WK-05 | Batch có 2 snapshot đã tồn tại + 3 snapshot mới | ghi đủ 3 bản mới, không abort, không trùng | 4T |
| WK-06 | Crash giữa ghi snapshot mới và supersede bản cũ (re-mine `force`), gồm commit có cùng hash + extractor version | bản cũ còn nguyên; snapshot `stagedFor` không hiển thị; resume hoàn tất; pin không mất | 4T |
| OB-PIN-01…05 | Ghim plan version | sửa plan sau khi giao: (1) step hiển thị, (2) chấm quiz, (3) tiến độ, (4) ngữ cảnh mentor, (5) review dùng version ghim | 4T |
| OB-PIN-06 | Sáu hàm learner hiện có (`mine`, `myPaths`, `view`, `complete`, `reopen`, `answer`) | đều đọc version ghim sau khi plan được sửa/gỡ publish | 4T |
| OB-MIG-01…03 | Migrate | preview đúng giữ/mới/bỏ; OCC; cấm khi PENDING_REVIEW | 4T |
| OB-MIG-05 | Start attempt / nộp contribution chạy song song với migrate | đúng một bên thành công; không có attempt/contribution mang version cũ sau migrate | 4T |
| OB-MIG-04 | Migrate khi đang có attempt `started`; quiz đổi đáp án | attempt cũ `void`; lượt mới bắt đầu từ `attemptNo` 1 của version mới, không đụng unique | 4T (5T với E7b) |
| OB-CON-01 | Nộp contribution thứ hai khi lượt đầu chưa review | 409 `CONTRIBUTION_PENDING`; AOD ≥ 0 trên dữ liệu có khoảng chờ chồng nhau | 4T |
| MT-01…05 | Metric | TTFS/TWR/TTFAC/AOD/cycles với dữ liệu mẫu có nhiều round, reviewer chậm, CANCELLED, reassignment | 4T (tính) / P1 (dashboard) |
| RES-01 | Hồi quy extractor | `graphHash` tại `0c5e1f8` = tại HEAD trên 7 repo (F3 của [19](19-research-protection.md)) | 4T |
| FE-PERF-01 | Render 300 node | < 1 s trên laptop của nhóm; > 300 node thì aggregation | 4T |
| BM-K1…K6 | K16 | [15 §1.3](15-system-architecture-and-mining-worker.md#13-kế-hoạch-benchmark-chạy-trên-local-trước-staging-chỉ-khi-po-cho-phép) | 4T local / 5T hạ tầng |

## 3. Acceptance test (E2E, kịch bản demo)

| ID | Kịch bản | Kỳ vọng |
|---|---|---|
| AT-01 | Owner tạo org, gán Admin | Admin thấy menu tổ chức, không thấy Billing |
| AT-02 | Admin mời email chưa có tài khoản → kích hoạt | member `active`, seat được tính |
| AT-03 | Một user ở 2 project với 2 role | badge đúng; gỡ khỏi project A thì A biến mất, B không đổi |
| AT-04 | PM mine repo demo → Explorer | header đủ lens/commit/version/method; repo coverage thấp mở Folder lens mặc định |
| AT-05 | So sánh 2 version theo tag | khác biệt component có evidence commit |
| AT-06 | (E9) Hai PM cùng thêm A→B và B→A | một bên 409 với chu trình; bảng CPM đúng |
| AT-07 | PM tạo task native, gắn component, gắn vào plan | Task Detail hiện component đã xác nhận + version ghim |
| AT-08 | Newcomer học, nộp PR, PM yêu cầu sửa, newcomer nộp lại, PM duyệt | 2 round; TTFAC và TWR tính đúng |
| AT-09 | PM sửa plan rồi publish v2 | learner đang học v1 không đổi; migrate có preview |
| AT-10 | Admin cố tự thêm mình vào project | 403; audit ghi lại lần thử |
| AT-11 | Generate lại mapping + re-mine force | task/plan cũ vẫn hiển thị kiến trúc đã ghim |
| AT-12 | Import Jira trùng key với task native | task native không đổi |
| AT-SCH-01 | (E10a) Đổi estimate T2 | cửa sổ newcomer cập nhật < 1 s; mất mạng 30 s thì resync đúng |
| AT-SCH-02 | (E10a) Gỡ quyền khi đang mở | nhận `ACCESS_REVOKED`, không nhận event tiếp |

## 4. Điều kiện vào/ra
- **Vào (mỗi story):** tiêu chí chấp nhận + ID test được viết **trước** code; dữ liệu seed có sẵn.
- **Ra (release candidate):** CI xanh, không skip; 1021 test cũ + test mới pass; AT-01…AT-12 pass (AT-06, AT-SCH chỉ khi tính năng có trong gói); không còn lỗi Critical/High mở; RES-01 pass; FE-PERF-01 có số đo.
- **Review AI (khi đã được phép triển khai):** mỗi epic P0 có tối đa 2 lượt review DEVELOPMENT MODE của Codex trên diff thật ([../ai-collaboration/REVIEW-PROTOCOL.md](../ai-collaboration/REVIEW-PROTOCOL.md)).
