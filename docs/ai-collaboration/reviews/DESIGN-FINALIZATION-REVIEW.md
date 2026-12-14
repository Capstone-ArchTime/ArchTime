# Design Finalization: báo cáo cross-review (Claude ↔ Codex)

| | |
|---|---|
| Task | DF-20261213-01 (DESIGN MODE) |
| Ngày | 13/12/2026 |
| Reviewer | Codex CLI 0.177.4, model `gpt-6.3-astra`, sandbox read-only |
| Lần gọi model trong yêu cầu này | 2/2: cycle 1 (346 s), cycle 2 (kiểm tra bản sửa) |
| Cơ sở | Working tree tại local `Develop` 5ca793e (tài liệu chưa commit) + code `origin/Develop` a5cbe9c qua `git show` |
| Phản hồi đã làm sạch | [../responses/DF-20261213-01-cycle1.md](../responses/DF-20261213-01-cycle1.md), [../responses/DF-20261213-01-cycle2.md](../responses/DF-20261213-01-cycle2.md) |
| Review trước | Codex review lần 1 (cùng ngày, chạy trực tiếp trước khi có script): 10 phát hiện F-01…F-10, verdict CONDITIONAL APPROVAL |

**Cách đọc.** Mỗi phát hiện được Claude kiểm chứng lại với code hoặc tài liệu trước khi sửa. Phân loại: VERIFIED / PARTIALLY VERIFIED / REJECTED / NEEDS BUSINESS DECISION / NEEDS MORE EVIDENCE. "Kết quả test" chỉ ghi test đã **chạy thật**; test thiết kế cho giai đoạn triển khai được ghi là "đã đặc tả".

## 1. Mười phát hiện của review trước (F-01…F-10)

| ID | Phát hiện gốc | Mức | Bằng chứng trước | Thay đổi đã làm | Bằng chứng mới | Kết quả test | Rủi ro còn lại | Trạng thái cuối |
|---|---|---|---|---|---|---|---|---|
| F-01 | Phạm vi vượt năng lực (78 pd vs 50/62,5); Codex khuyến nghị CPM tối thiểu bắt buộc trong 4T | Critical | roadmap 78 pd của council-review-analysis/12 | Backlog theo người (22); CPM là stretch (DD-11, **REJECTED một phần** khuyến nghị "bắt buộc"); bảng tuần cộng lại từng ô sau N-07 | 22 §3; 23 §3; 24 §2; Codex cycle 1 chấp nhận DD-11 | Script cộng từng ô: 4T MD 19, B/C/D 10; 5T MD 24, B/C/D 12,5 | Năng lực là ASSUMPTION (Q-15) | VERIFIED → **RESOLVED trong thiết kế** |
| F-02 | CPM realtime: A→B ∥ B→A tạo chu trình; schedule cũ ghi đè; SSE ≠ nhất quán | Critical | 13 bản trước dùng OCC theo task | `graphRevision` CAS trong transaction (13 §4.3, 16 §4); `inputGraphRevision`; N-08: đọc lại khi trùng key, event sau khi ghi | 13 §4.3; 16 §3.16; prototype C01–C06 | Prototype C01–C06 pass | Chưa có test MongoDB thật (CPM-TX-01…04 đã đặc tả) | VERIFIED → RESOLVED trong thiết kế |
| F-03 | Prototype CPM: task cancelled vẫn làm trễ; cạnh tới task không tồn tại được chấp nhận; bỏ qua nguồn lực | Critical | Codex tái hiện A(5)→B(cancelled)→C(2) = 7 | Revision 2 (Q-12, validation, DAG invariant) + 2.1 (N-11) | `cpm.mjs`; `run-output.txt` | **37/37 pass** (Node v24.18.0); Codex tự chạy 31/31 ở cycle 1 | Không giới hạn nguồn lực (đã công bố) | VERIFIED → RESOLVED |
| F-04 | Task native và Jira ghi đè/xóa lẫn nhau | Critical | `MongoTaskRepository.applyImport` upsert `{projectId,key}`; `clearProject` `deleteMany({projectId})` (đã xác minh ở origin) | 12 §4.1 tách nguồn, unique `{projectId, source, sourceConnectionId, key}`, `clearImported`, migration 5 bước; N-09 sprint + commit `ambiguous` | 12 §4.1; 16 §2, §3.13 | Đã đặc tả TS-ISO-01…05 | Migration chưa chạy; điểm không rollback | VERIFIED → RESOLVED trong thiết kế |
| F-05 | RBAC org: Admin tự cấp quyền; team grant materialized để lại quyền cũ; Platform Admin MAINTAINER | Critical | `ProjectAccessPolicy.ts:68` | BR-ACC-01…08; team không cấp quyền (P2); SysAdmin → metadata (Q-03); N-01/N-02: BR-ACC-09…11 | 04 §3.1; 03; 17 §2–3 | Đã đặc tả RB-N01…N30 (27 case trong 4T) | Chờ PO Q-02/Q-03/Q-13/Q-14 | VERIFIED → RESOLVED trong thiết kế |
| F-06 | Versioning kiến trúc không bất biến | Critical | `ArchitectureService.store()` upsert `{projectId, snapshotId}`; `discardSnapshots` xóa khi `force` | Mapping append-only, `artifact_pins`; N-03 `pinCount`; N-04 collection mới + `schema_meta` + API model theo revision | 14 §3; 16 §3.19–3.20, §7 | Đã đặc tả IM-01…06 | Cần replica set cho IM-05 | VERIFIED → RESOLVED trong thiết kế |
| F-07 | Chất lượng extraction vs claim sản phẩm | High | recall .37; Folder depth 2 cao hơn; report extractor lỗi thời | 06, 19: tách số định trước / post hoc, công bố Folder depth 2, sổ RI; N-13 phụ lục đối chiếu | 19 §3–4 | — | RI-01 đóng khi PO duyệt phụ lục | VERIFIED → PARTIALLY RESOLVED (chờ PO) |
| F-08 | Mining reliability; lease không có fencing | High | 15 bản trước | `leaseToken`/`fencingToken`, fence transaction; N-05 toàn vòng đời lease | 15 §2.2 | Đã đặc tả WK-01…06 | K16 MITIGATED, chưa xác minh trên hạ tầng (5T chỉ có BM-K1/K3) | VERIFIED → RESOLVED trong thiết kế; K16 **chưa đóng** |
| F-09 | Visualization thiếu tiêu chí nghiệm thu | High | 07 | Task Focus ≤ 2 thao tác, FE-PERF-01, aggregation > 300 node | 18; 21 | Chưa đo (đã đặc tả) | Số đo thực tế | VERIFIED → RESOLVED |
| F-10 | Onboarding/FAC không chứng minh được hiệu quả | High | 10 bản trước | Metric TTFS/TWR/TTFAC/AOD/cycles + quy tắc thiếu dữ liệu; không claim cải thiện; N-10 | 10 §6; 19 §5 | Đã đặc tả MT-01…05, OB-CON-01 | — | VERIFIED → RESOLVED |

## 2. Phát hiện mới của review cuối (cycle 1: N-01…N-13)

| ID | Phát hiện | Mức (Codex) | Kiểm chứng của Claude | Phân loại | Thay đổi | Trạng thái |
|---|---|---|---|---|---|---|
| N-01 | Org Admin tạo project vẫn có toàn quyền qua `Project.userId` | High | Đúng: `RegisterProjectUseCase.ts:93,98–109` lưu `userId` = người tạo và tự thêm MAINTAINER; `ProjectAccessPolicy.ts` trả `EVERYTHING` khi `project.userId === user.userId` (origin) | **VERIFIED** | BR-ACC-09 (`createdBy` ≠ `userId`, owner = Org Owner, không auto-add, tạo + PM trong một transaction), RB-N28, API 17, DB 16, UI 18, demo 25 | Đã sửa |
| N-02 | Quy tắc cấp quyền 4T chưa thống nhất; lời mời có thể mang role | High | Đúng: 03 BR-ORG-03 cho Admin quản lý Admin khác, trái 04 BR-ACC-05; 04 cho Admin quyền `members`, trái Q-14; `OrganizationUseCases.ts` nhận `role` từ payload | **VERIFIED** | BR-ORG-03/08, role table, BR-ACC-10/11, RB-N29/N30, API 17 tách `assignProjectManager`/`grantProjectContent` | Đã sửa |
| N-03 | Pin và GC/re-mine song song tạo tham chiếu mồ côi | High | Đúng về lập luận: hai transaction ghi hai document khác nhau thì snapshot isolation không phát hiện xung đột (write skew) | **VERIFIED** | `pinCount` + `deletingAt` trên document artifact; hai luồng cùng ghi một document | Đã sửa (IM-05 đặc tả) |
| N-04 | Append-only không chặn rollback code cũ; thiếu API đọc model theo revision | High | Đúng: code cũ `findOneAndUpdate({projectId, snapshotId}, $set, upsert)` sẽ sửa tại chỗ một revision nếu dùng chung collection; nhận định cũ trong 16 §7 ("sẽ lỗi unique") sai | **VERIFIED** | Collection mới `architecture_mapping_revisions`, legacy đóng băng, `schema_meta`, `GET /model/:intent/revisions/:rev`, refHistory tràn sang audit | Đã sửa |
| N-05 | Fencing chưa bao phủ heartbeat, nhiều kind, retry batch | High | Đúng: heartbeat cũ không kiểm `leaseExpiresAt`; dedup theo `{projectId, kind}`; "bỏ qua duplicate key" làm abort cả transaction | **VERIFIED** | 15 §2.2: cùng điều kiện fence, một writer/project, sweeper CAS, `bulkWrite` upsert `$setOnInsert`, checkpoint cùng transaction, thứ tự re-mine `force` | Đã sửa (WK-03…06) |
| N-06 | Migrate quiz đụng unique; tiến độ ghi sai version | High | Đúng: unique `{assignmentId, stepId, attemptNo}` không có `planVersion` | **VERIFIED** | Unique có `planVersion`; Start/Submit; migrate trong transaction; `void` attempt | Đã sửa (OB-MIG-04) |
| N-07 | Bảng tuần vượt năng lực B/D; E4 MD thiếu | High | Đúng sau khi tự cộng: 4T D 10,5, C 9,5; 5T B 13,5; E4 MD 0,5 không có trong lịch | **VERIFIED** | Viết lại 23 §3, 24 §2; checkpoint E9 kiểm cả MD/B/D | Đã sửa; script cộng lại xác nhận |
| N-08 | Upsert schedule đầu tiên song song | Medium | Đúng: duplicate key không chứng minh bản lưu mới hơn | **VERIFIED** | Đọc lại + thử lại có điều kiện; event sau khi ghi; client bỏ event cũ | Đã sửa (CPM-TX-04) |
| N-09 | Sprint và commit matching chưa tách nguồn | Medium | Đúng: `project_sprints` chỉ có `source` | **VERIFIED** | Sprint có `sourceConnectionId`; commit key trùng → `ambiguous` | Đã sửa (TS-ISO-05) |
| N-10 | AOD âm khi nhiều contribution chờ cùng lúc | Medium | Đúng với công thức cộng; thiết kế chưa cấm nhiều bản chờ | **VERIFIED** | Bất biến một contribution chờ + hợp khoảng chờ | Đã sửa (OB-CON-01) |
| N-11 | Prototype: đếm cạnh O(V²), đệ quy sao chép path | Medium | Đúng về độ phức tạp (đọc `cpm.mjs`) | **VERIFIED** | Revision 2.1 + 6 test mới | **Đã chạy: 37/37 pass**; chuỗi 10.000 task ~48–56 ms, 90 % inactive ~26–47 ms |
| N-12 | Mâu thuẫn phạm vi giữa tài liệu | Medium | Đúng cả 9 điểm (E9 P1/P0, CPM 4T, E16, GC job, worker fork, K16 benchmark, số câu PO, Q-18, phạm vi RB) | **VERIFIED** | Sửa 13, 14, 15, 22, 23, 24, 27, 04 | Đã sửa |
| N-13 | RI-01 chưa có cách đóng mà vẫn giữ report gốc | Medium | Đúng | **VERIFIED** | 19: phụ lục đối chiếu mới, không sửa report gốc | Chờ PO cho phép tạo phụ lục |
| B (hợp đồng dữ liệu) | Tên trường lệch 13↔16; ERD 0..1; grants; soft removal; `pathId`/`planId` | Low | Đúng | **VERIFIED** | Chuẩn hóa theo 16 | Đã sửa |
| H | Sáu hàm learner hiện đọc plan live; trường nào được ghim; v1 legacy | — | Đúng (đọc `OnboardingLearningUseCases.ts` ở origin) | **VERIFIED** | 10 §5.1 checklist + OB-PIN-06; ghi chú baseline | Đã sửa |

Không có phát hiện nào bị REJECTED ở cycle 1. Codex chấp nhận lý do của DD-11 (giữ CPM là stretch trong 4T).

## 3. Kiểm tra bản sửa (cycle 2, 102 s)

Codex: **7 FIXED, 7 PARTIALLY FIXED, 0 NOT FIXED**; tự chạy lại prototype (**37/37 pass**) và tự cộng lại bảng năng lực (4T và 5T đều PASS). Verdict: **CONDITIONAL APPROVAL**.

| ID | Cycle 2 | Kiểm chứng của Claude | Phân loại | Sửa sau cycle 2 |
|---|---|---|---|---|
| N-01, N-03, N-08, N-11, N-12, N-13, H | FIXED | — | — | — |
| N-02 | PARTIALLY: 04 dòng 76 vẫn ghi Admin có `members` | Đúng, sót một câu | VERIFIED | Sửa 04 §3 (Admin chỉ `metadata`) |
| N-04 | PARTIALLY: chưa ghim snapshot/mapping nguồn khi publish designed model | Đúng | VERIFIED | `origin.mappingId`; publish ghim nguồn (16 §4, 14 §3.3) |
| N-05 / R-01 | PARTIALLY + High: ghi snapshot mới trước bị unique active chặn khi cùng hash + extractor | Đúng: unique partial `{projectId, fullHash, extractorVersion}` khi `supersededAt: null` | VERIFIED | `stagedFor` nằm ngoài unique active; cùng hash + cùng extractor thì giữ bản cũ; WK-06 mở rộng |
| N-06 / R-02 | PARTIALLY + High: Start attempt và nộp contribution không đồng bộ với migrate | Đúng: chỉ có insert/unique, không chạm `assignment.version` | VERIFIED | Cả hai chạy transaction CAS `assignment.version` + kiểm `planVersion`; OB-MIG-05 |
| N-09 / R-03 | PARTIALLY + Medium: `taskId: null` đụng unique khi commit có nhiều key mơ hồ | Đúng | VERIFIED | Hai unique partial theo `state` (linked / ambiguous) |
| N-07 / R-04 | PARTIALLY + Medium: điều kiện MD ở checkpoint W2 bằng đúng kế hoạch, không phải dư 1,5 pd | Đúng | VERIFIED | 23 và 13 §6.1: MD/B/D dư ≥ 1,5/1/1,5 pd |
| N-10 / R-05 | PARTIALLY + Medium: nhánh `ongoing` của AOD vẫn trừ tổng TWR | Đúng | VERIFIED | Dùng hợp khoảng chờ cắt vào `[assignedAt, now]` |

**Giới hạn:** các sửa đổi sau cycle 2 **chưa được Codex review lại**, vì đã dùng hết 2 lần gọi được phép cho yêu cầu này. Theo REVIEW-PROTOCOL, chúng cần được kiểm tra ở review DEVELOPMENT MODE đầu tiên của epic tương ứng (E1, E3, E5, E7, E8).

## 4. Kết luận

- Không có phát hiện nào bị REJECTED trong cả hai cycle; mọi phát hiện đều được Claude kiểm chứng lại với code (`origin/Develop`) hoặc tài liệu trước khi sửa. Lần duy nhất Claude không theo Codex là khuyến nghị gốc "CPM bắt buộc trong 4 tuần" (DD-11); Codex đã chấp nhận lý do ở cycle 1.
- **Thiết kế: CONDITIONALLY READY.** Điều kiện: 6 câu PO bắt buộc (Q-02, Q-03, Q-12, Q-15, Q-16, Q-17) và các cổng theo epic ở [28 §3.1](../../design-finalization/28-implementation-readiness-review.md).
- **Production: NOT READY.** Chưa có code; các test transaction MongoDB (CPM-TX, IM-05, OB-MIG-05, WK-01…06) mới được đặc tả, chưa chạy; K16 vẫn MITIGATED.
