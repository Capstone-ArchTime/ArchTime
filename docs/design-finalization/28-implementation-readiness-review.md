# 28 — Implementation Readiness Review

> Ngày 13/12/2026. Đánh giá dựa trên `origin/Develop` a5cbe9c (local 5ca793e chậm 7 merge). Kết quả review độc lập của Codex và cách xử lý từng phát hiện: [../ai-collaboration/reviews/DESIGN-FINALIZATION-REVIEW.md](../ai-collaboration/reviews/DESIGN-FINALIZATION-REVIEW.md).

## 1. Traceability: Council Feedback → Requirement → Feature → Story → API → Entity → Screen → Test → Report

| CF | Requirement | Feature (epic) | Story | API ([17](17-api-and-event-contracts.md)) | Entity ([16](16-database-design.md)) | Screen ([18](18-ui-ux-and-navigation.md)) | Test ([21](21-testing-strategy.md)) | Report ([20](20-report-and-diagram-plan.md)) |
|---|---|---|---|---|---|---|---|---|
| CF-01 Maintainer → PM | NF-01 | E1/E4 nhãn | — (đổi nhãn, giữ id DB) | — | `projectmembers.role` (giữ id) | mọi màn hình (bảng thuật ngữ 18 §6) | rà UI thủ công + snapshot test nhãn | thuật ngữ mọi report |
| CF-02 Visualization mơ hồ | NF-05 | E4 | US-ARC-01 | GET architecture view (header) | `architecture_mapping_revisions` (`mappingRevision`) | Architecture Explorer | AT-04, FE-PERF-01 | chương visualization |
| CF-03 Không khớp kiến trúc thật | NF-05 | E4 Folder lens | US-ARC-01 | GET folder view | snapshot (`groupByDirectory`) | Explorer (Folder lens) | AT-04, RES-01 | 19 §3 (Folder depth 2 = 84,4 công bố) |
| CF-04 Repo demo + fallback | NF-04 | E4 + E18 | US-ARC-01 | — (suitability check: P1) | — | Explorer header | AT-04 | tiêu chí repo demo, 25 |
| CF-05 Org enterprise | NF-02, NF-10 | E1 (Dept/Team: ngoài gói) | US-ORG-01/02/03 | org members/invitations, PM assign | `organizationmembers` (`admin`, `suspended`), `users.status=invited`, `projectmembers.grants[]` | Members & invitations, Project & PM | AT-01, AT-02, RB-N21, RB-N22, RB-N24, RB-N28…N30 | chương tổ chức, D1, D8 |
| CF-06 Role/permission/billing | NF-13 | E1, E2 | US-ACC-01, US-ISO-01 | `me/context`, members (403/404) | `projectmembers.grants[]` (`source`, `grantedBy`) | switcher + badge | RB-N01…N27, AT-10 | ma trận quyền |
| CF-07 Compare theo version | NF-07 | E6 | US-CMP-01 | GET versions, compare | `architecture_versions` (`mappingId` bắt buộc) | Versions & Compare | AT-05, IM-01 | chương evolution |
| CF-08 Sprint/dependency/CPM | NF-12 | E8 (4T) · E9 (stretch 4T / P0 5T) · E10a/b (5T) | US-TSK-01, US-SCH-01 | tasks, dependencies, `GET /schedule`, SSE | `project_tasks` (`source`), `task_dependencies`, `projects.graphRevision`, `project_schedules` | Task list, Schedule, My Tasks | TS-ISO-01…04, CPM-01…37, CPM-TX-01…03, AT-06, AT-SCH-01/02 | chương task/CPM + prototype |
| CF-09 Onboarding theo project | NF-08, NF-09 | E7, E8, (E16) | US-ONB-01/02, US-TSK-02, US-CON-01 | plans/publish, assignments, migrate, contributions | `plan_versions`, `onboardingassignments.planVersion`, `contributions.reviews[]`, `artifact_pins` | Plan builder, Learner, Review queue, Task Detail | OB-PIN-01…05, OB-MIG-01…03, MT-01…05, AT-07…AT-09 | chương onboarding + metric (không tuyên bố cải thiện) |
| CF-10 Component editor | NF-06 | ngoài gói (form hiện có) | — | — | `workspaces.diagram` (hiện có) | Designed view (form) | test hiện có | thiết kế 08 (FUTURE WORK phần canvas) |
| CF-11 UX 2–3 project | NF-03 | E2 | US-ISO-01 | `me/context` | — | switcher, URL `/projects/:id` | AT-03, RB-N04 | — |
| CF-12 Số trang | — | E18 | — | — | — | — | rà thủ công | mọi report |
| CF-13 Scrum/Process | — | E18 | — | — | — | — | — | D10 |
| CF-14 Use Case tổng | — | E18 | — | — | — | — | — | D1 |
| CF-15 Database diagram | — | E18 | — | — | toàn bộ 16 | — | — | D3 |
| CF-16 Conceptual model | — | E18 | — | — | 16 §1 | — | — | D2 |
| CF-17 System architecture | NF-11 | E3, E18 | US-MIN-01 | mining jobs | `miningjobs` (`leaseToken`, `fencingToken`) | — | WK-01, WK-02, BM-K1…K6 | D4, D6 |
| CF-18 "bowl/bown" | — | — | — | — | `OrgUnit.type` trung tính (P2) | — | — | PO xác nhận thuật ngữ |
| (Bảo vệ nghiên cứu) | — | E0 | — | — | — | Explorer header (`methodVersion`) | RES-01 | 19 |
| (Bất biến kiến trúc) | — | E5 | US-ARC-02 | regenerate mapping, re-mine | mappings append-only, `artifact_pins`, snapshot `supersededAt` | — | IM-01…04, AT-11 | D9 |

## 2. Trạng thái phát hiện của review độc lập

Đánh số theo review gốc của Codex (F-01…F-10) và review cuối DF-20261213-01 (N-01…N-13). Bằng chứng từng mục: [DESIGN-FINALIZATION-REVIEW.md](../ai-collaboration/reviews/DESIGN-FINALIZATION-REVIEW.md).

Cycle 2 của Codex đánh giá bản sửa: 7 FIXED, 7 PARTIALLY FIXED, thêm R-01…R-05. Claude đã sửa tiếp các mục PARTIALLY và R-01…R-05 (xem báo cáo review); **những sửa đổi cuối này chưa được review độc lập**, nên trạng thái dưới đây là "đã sửa trong thiết kế", không phải "đã được xác nhận".

| ID | Chủ đề | Sau review cuối (Codex) | Sau khi Claude sửa (13/12) |
|---|---|---|---|
| F-01 | Phạm vi vượt năng lực | PARTIALLY | Bảng tuần đã cộng lại từng ô (N-07); CPM giữ stretch (DD-11) → **RESOLVED trong thiết kế**, năng lực vẫn là ASSUMPTION (Q-15) |
| F-02 | Nhất quán CPM realtime | PARTIALLY | N-08 đã sửa (đọc lại khi trùng key, event sau khi ghi) → RESOLVED trong thiết kế; cần CPM-TX-01…04 trên MongoDB thật |
| F-03 | Lỗi prototype CPM | RESOLVED | + N-11 sửa trong revision 2.1 (37/37) |
| F-04 | Ghi đè task Jira/native | PARTIALLY | N-09 đã sửa (sprint có `sourceConnectionId`, commit key trùng → `ambiguous`) |
| F-05 | Leo thang quyền org | PARTIALLY | N-01/N-02 đã sửa (BR-ACC-09…11, RB-N28…30) |
| F-06 | Version kiến trúc bất biến | PARTIALLY | N-03/N-04 đã sửa (`pinCount` trên artifact, collection mapping mới, API đọc model theo revision) |
| F-07 | Claim chất lượng extraction | PARTIALLY | N-13: phương án đóng RI-01 bằng phụ lục mới (chờ PO); số liệu không đổi |
| F-08 | Mining reliability | PARTIALLY | N-05 đã sửa (heartbeat cùng điều kiện fence, một writer/project, upsert idempotent, checkpoint cùng transaction). K16 vẫn MITIGATED |
| F-09 | Tiêu chí visualization | RESOLVED | — |
| F-10 | Bằng chứng onboarding/metric | RESOLVED | + N-10 (AOD dùng hợp khoảng chờ; một contribution chờ mỗi assignment) |
| N-06 | Migrate quiz / unique attempt | (mới) | Đã sửa: unique có `planVersion`, Start/Submit, migrate trong transaction |
| N-12 | Mâu thuẫn phạm vi giữa tài liệu | (mới) | Đã sửa 9 điểm; 22 là nguồn chuẩn về effort/gói, 27 về quyết định PO |

## 3. Danh sách kiểm tra sẵn sàng

| Hạng mục | Trạng thái |
|---|---|
| Phạm vi 4T/5T có ước lượng theo người; bảng tuần cộng đúng từng người | Đạt sau N-07 (4T: MD 19, B/C/D 10; 5T: MD 24, B/C/D 12,5); năng lực là ASSUMPTION (Q-15) |
| Mỗi story P0 có tiêu chí chấp nhận và ID test | Đạt ([22 §5](22-implementation-backlog.md), [21](21-testing-strategy.md)) |
| API, entity, index unique, transaction được đặc tả | Đạt (16, 17), gồm các sửa đổi N-03…N-09 |
| Rủi ro có fallback và thứ tự cắt | Đạt (26) |
| Quyết định PO bắt buộc trước W1 | **Đạt** (13/12/2026); chỉ Q-09 ngày bảo vệ còn mở |
| Local code đồng bộ với origin | **Đạt**: local `Develop` = origin a5cbe9c. Còn 3 file `BE/rq1-results.failed-run-2026-11-24/*` staged, không do agent tạo, nhóm cần quyết định |
| Tag đóng băng nghiên cứu | **Một phần**: `eval-frozen-v1` đã tạo local, chưa push; manifest F2 chưa làm (E0) |
| CI chạy được transaction MongoDB (replica set) | **Chưa**, có trong E17; cần trước E5/E7/E9 vì IM-05, OB-MIG-04, CPM-TX cần transaction thật |
| Phép triển khai production code từ PO | **Chưa** |

### 3.1 Cổng theo epic (khi đã được phép triển khai)

| Trước khi bắt đầu | Điều kiện |
|---|---|
| W1 | ~~6 câu PO bắt buộc~~ ✓; ~~đồng bộ `Develop`~~ ✓; push tag + manifest F2; **phép triển khai** |
| E1 | BR-ACC-09…11 được PO chấp nhận (thuộc Q-02) |
| E5 | Replica set chạy được ở local/CI cho IM-05 |
| E3 | WK-01…06 viết trước code |
| E7/E7b | OB-PIN-06, OB-MIG-04/05 viết trước code |
| E9/E10 | CPM-TX-01…04 viết trước code; Q-18 đã chốt (25/12) |

## 4. Kết luận

- **Thiết kế: CONDITIONALLY READY.** 6 câu PO bắt buộc đã được trả lời (13/12/2026), local đã đồng bộ, tag đóng băng đã tạo local. Điều kiện còn lại: phép triển khai, push tag, manifest F2, CI replica set. Các lỗ hổng do review cuối tìm ra (N-01…N-13, R-01…R-05) đã có thiết kế sửa, phần sửa sau cycle 2 chưa được review lại; việc kiểm chứng cuối cùng là test trên MongoDB thật khi triển khai.
- **Production: NOT READY.** Chưa có code, migration, test transaction thật hay benchmark trên hạ tầng. K16 mới ở mức "MITIGATED, chưa xác minh".
- **Giai đoạn đầu khuyến nghị (W1):** E0 freeze nghiên cứu → E1 org essentials + chống leo thang (gồm BR-ACC-09…11) → E2 bộ negative test → E5 mapping append-only + `pinCount`. Lý do: đây là nền an toàn mà mọi tính năng sau dựa vào, và không phụ thuộc vào câu hỏi phạm vi (Q-04, Q-18).
