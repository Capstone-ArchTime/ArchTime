# 22 — Implementation Backlog (bản mới nhất, 13/12/2026)

> Thay cho roadmap cũ 78 pd ở `council-review-analysis/12`. Review độc lập đã chỉ ra rằng roadmap cũ không còn phản ánh phạm vi; mọi tính khả thi dưới đây dựa trên backlog này. Ước lượng tính theo **person-day (pd)** ở mức thiết kế, đã tính phần tái dùng code hiện có (origin/Develop a5cbe9c). Đây là **ASSUMPTION** cho tới khi nhóm tự ước lượng lại ở buổi planning W1.

## 1. Năng lực (Q-15: PO chấp nhận làm cơ sở kế hoạch, 13/12/2026; điều chỉnh khi có số thực)

| Thành viên | Vai trò giả định | pd/tuần | 4 tuần | 5 tuần |
|---|---|---|---|---|
| MD | Lead developer: backend, dữ liệu, tích hợp, review code của người khác | 5 | 20 | 25 |
| B | Frontend | 2,5 | 10 | 12,5 |
| C | Nghiên cứu, tài liệu/báo cáo, benchmark | 2,5 | 10 | 12,5 |
| D | QA/test, FE phụ, dữ liệu demo | 2,5 | 10 | 12,5 |
| **Tổng** | | | **50** | **62,5** |

Ràng buộc thật là **MD**: 62,5 pd tổng không thay được 25 ngày của người duy nhất làm backend và tích hợp. Phần dự phòng cho tích hợp, hồi quy, sửa lỗi nằm ở E17 cộng với phần MD còn trống.

## 2. Epic và ước lượng

Cột 4T/5T: ✓ = trong phạm vi đề xuất; S = stretch (chỉ làm khi checkpoint cho phép); — = không.

| Epic | Nội dung (đặc tả) | MD | B | C | D | 4T | 5T | Ưu tiên |
|---|---|---|---|---|---|---|---|---|
| **E0** Research protection | Đề xuất tag đóng băng, checksum artifact, sổ mâu thuẫn tài liệu, căn chỉnh claim ([19](19-research-protection.md)) | 0,5 | — | 2 | — | ✓ | ✓ | P0 |
| **E1** Org essentials | Role Admin, `OrganizationAccessPolicy`, BR-ACC-01/02/05/06/07, SysAdmin → metadata (Q-03), gán PM, **mời nhân viên chưa có tài khoản + kích hoạt** (CF-05/NF-02) ([03](03-organization-business-design.md), [04](04-rbac-and-access-control.md)) | 3 | 1,5 | — | 0,5 | ✓ | ✓ | P0 |
| **E2** RBAC & multi-project isolation | `GET /api/me/context`, project switcher (FE do D làm), negative test RB-N01…N30, 27 case trong 4T (table-driven + API) | 0,5 | — | — | 3 | ✓ | ✓ | P0 |
| **E3** Mining reliability | Đồng bộ bản sửa #102/#106 (đã có ở origin), `leaseToken` + `fencingToken` + fence transaction (inline), concurrency 1, BM-K1/K2/K5 chạy local ([15](15-system-architecture-and-mining-worker.md)) | 1,5 | — | 1,5 | — | ✓ | ✓ | P0 |
| **E4** Explorer + Folder fallback | Folder lens (`groupByDirectory` có sẵn), header nguồn/version/method, inspector, Task Focus, benchmark render 300 node (FE-PERF-01) ([07](07-architecture-visualization-design.md)) | 0,5 | 3 | — | 0,5 | ✓ | ✓ | P0 |
| **E5** Architecture immutability | Mapping append-only, `artifact_pins`, giữ snapshot có pin khi re-mine, script đếm tham chiếu mồ côi ([14 §3](14-task-driven-architecture-onboarding.md)) | 2 | — | — | 0,5 | ✓ | ✓ | P0 |
| **E6** Version-based compare | `architecture_versions` ghim snapshot + mapping, chọn version ở Compare (đã có), change review ([09](09-architecture-evolution-and-compare.md)) | 0,5 | 0,5 | — | 0,5 | ✓ | ✓ | P0 |
| **E7** Onboarding v2 | `plan_versions`, ghim version cho mọi thao tác, state machine assignment, migrate có preview ([10 §5](10-project-based-onboarding.md)) | 3 | 2 | — | 1 | ✓ | ✓ | P0 |
| E7b Quiz scoring | `passingScore`, `maxAttempts`, `revealAnswers`, `assessment_attempts` (chặn đoán dần) | 1 | 0,5 | — | — | — | ✓ | P1 (gần P0) |
| **E8** Task + First Contribution | Task native tối thiểu, **tách nguồn Jira/native** ([12 §4.1](12-sprint-and-task-management.md)), contribution + `reviews[]`, componentRefs thủ công + gợi ý lexical, Task Detail ([14](14-task-driven-architecture-onboarding.md)) | 4 | 2,5 | — | 1 | ✓ | ✓ | P0 |
| E9 CPM-core (tính khi đọc) | `task_dependencies`, `graphRevision` + transaction, port engine (D port từ prototype), `GET /schedule`, bảng ES/EF/float ([13 §6](13-critical-path-and-realtime.md)) | 1,5 | 1 | — | 1,5 | S | ✓ | P1 ở 4T (stretch) · **P0 ở 5T** |
| E10a Realtime SSE theo project | `project_events`, `projectSeq`, resync, `ACCESS_REVOKED`; UI làm mới khi có event | 2 | 0,5 | — | — | — | ✓ | P1 |
| E10b Personal Blocking View | My Tasks: blockers, waiting for me, suggested next (D làm FE) | 0,5 | — | — | 1 | — | ✓ | P1 |
| **E16** AI Mentor theo task (P0-thin) | Tái dùng `TaskContextPack`, citation ([11](11-ai-mentor-design.md)). **Cắt đầu tiên** nếu thiếu thời gian | 1 | 0,5 | — | — | ✓ | ✓ | P0-thin |
| **E17** Tích hợp, hồi quy, deploy, dữ liệu demo | CI xanh, 1021+ test BE, E2E AT-01…AT-12, seed demo, runbook migration | 2,5 | — | 1 | 2 | ✓ | ✓ | P0 |
| **E18** Báo cáo, diagram, slide, bảo vệ | [20](20-report-and-diagram-plan.md), [25](25-demo-and-defense-plan.md) | 0,5 | — | 5,5 | 1 | ✓ | ✓ | P0 |
| E3b Benchmark trên hạ tầng đích | BM-K1/K3 trên Render/Atlas (cần PO cho phép, Q-07) | — | — | 1 | — | — | ✓ | P1 |
| E18b Báo cáo bổ sung | phần CPM/realtime, kết quả benchmark | — | — | 1,5 | — | — | ✓ | P1 |

### 2.1 Không nằm trong gói nào (đánh đổi tường minh)

| Hạng mục | MD | B | Giá trị | Ghi chú |
|---|---|---|---|---|
| Dependency Graph (SVG) + Critical Path Dashboard dạng đồ thị | 0,5 | 3,5 | Trung bình (demo đẹp hơn bảng) | Bảng CPM + tô critical đã trả lời câu hỏi nghiệp vụ |
| Schedule impact notifications + impact preview | 1,5 | 1 | Trung bình | Q-12 preview là FUTURE WORK nếu không có thời gian |
| Component Diagram Editor (canvas, template, import, export) | 3 | 5 | Cao với CF-10 | Form editor hiện có vẫn dùng được; đây là P1 ([08](08-component-editor-and-conformance.md)) |
| Department/Team (nhóm, báo cáo; không cấp quyền) | 1,5 | 1,5 | Trung bình với CF-05 | NF-10 "tùy chọn" theo phân tích hội đồng |
| Selected templates (plan/kiến trúc) | 0,5 | 1 | Thấp–TB | |
| Access-request workflow + break-glass UI | 1,5 | 1 | TB (bảo mật đã có nhờ quy tắc "chỉ Owner/PM thêm member") | BR-ACC-03/08 |
| Onboarding metrics dashboard (TTFS/TWR/TTFAC/AOD) | 1 | 1 | TB | Dữ liệu đã được lưu (`reviews[]`), có thể tính sau |
| Worker `fork` mode | 1,5 | — | Chỉ khi BM-K3 không đạt | [15 §4.1](15-system-architecture-and-mining-worker.md) |
| GC artifact job | 0,5 | — | Thấp ở quy mô demo | |

**Cách hoán đổi:** muốn thêm một mục ở §2.1 thì phải bỏ ra một mục có tổng MD và B **ít nhất bằng** nó. Ví dụ đổi E10a (MD 2, B 0,5) lấy Department/Team (MD 1,5, B 1,5): MD còn dư 0,5 nhưng B thiếu 1, vậy phải bỏ thêm E10b hoặc chuyển 1 pd FE sang D.

## 3. Tổng theo gói

| Gói | MD | B | C | D | Tổng | MD còn trống |
|---|---|---|---|---|---|---|
| **4 tuần** (✓) | **19,5 / 20** | 10 / 10 | 10 / 10 | 10 / 10 | 49,5 / 50 | 0,5 pd |
| 4 tuần + E9 (stretch) | 21 / 20 | 11 / 10 | 10 | 11,5 / 10 | — | **âm**: chỉ làm khi checkpoint W2 cho thấy MD đi trước ≥ 1,5 pd |
| **5 tuần** (✓) | **24,5 / 25** | 12 / 12,5 | 12,5 / 12,5 | 12,5 / 12,5 | 61,5 / 62,5 | 0,5 pd |

Dự phòng thực tế cho tích hợp, hồi quy, sửa lỗi là **E17 (MD 2,5) + phần MD còn trống**, tức khoảng 15 % năng lực của MD. Mức này thấp; vì vậy E16 và E6-change-review là hai mục cắt đầu tiên.

**Lịch thực:** 01/01/2027 là ngày nghỉ, nên năng lực thực của MD là **19 pd (4 tuần) / 24 pd (5 tuần)**. Ngoài ra E17 + E18 (3 pd của MD) diễn ra **sau** hard freeze. Do đó MD có **16 pd cho feature (4 tuần) / 21 pd (5 tuần)**, trong khi feature ✓ cần 16,5 / 21,5. Hệ quả: **E16 bị cắt mặc định ở gói 4 tuần**, và chỉ làm ở gói 5 tuần nếu không có trễ ([23](23-roadmap-4-weeks.md), [24](24-roadmap-5-weeks.md)).

## 4. Thứ tự phụ thuộc

```mermaid
flowchart LR
  E0[E0 Research freeze] --> E3[E3 Mining]
  E0 --> E5[E5 Immutability]
  E1[E1 Org] --> E2[E2 RBAC tests]
  E5 --> E6[E6 Compare]
  E5 --> E8[E8 Task + refs]
  E7[E7 Onboarding v2] --> E8
  E8 --> E9[E9 CPM-core]
  E9 --> E10a[E10a SSE]
  E9 --> E10b[E10b My Tasks]
  E4[E4 Explorer] --> E8
  E8 --> E16[E16 Mentor]
  E2 & E6 & E8 --> E17[E17 Integration]
```

Thứ tự migration theo [16 §7](16-database-design.md#7-schema-evolution--migration-không-thực-thi-bây-giờ). **Điều kiện tiên quyết trước mọi story:** local `Develop` được đồng bộ với `origin/Develop` (thao tác của nhóm, không phải agent) và có tag đóng băng nghiên cứu (PO cho phép).

## 5. Story chính (P0) và tiêu chí chấp nhận

| Story | Epic | Tiêu chí chấp nhận | Test |
|---|---|---|---|
| US-ORG-01 Owner gán Admin | E1 | Chỉ Owner; Admin không đổi được role của chính mình | RB-N24 |
| US-ORG-02 Admin mời nhân viên chưa có tài khoản | E1 | User `invited`, giữ seat, email kích hoạt hết hạn sau 7 ngày | AT-02 |
| US-ORG-03 Admin không tự cấp quyền | E1 | 403 `SELF_GRANT_FORBIDDEN` cả khi thêm member lẫn khi tự gán PM | RB-N21, RB-N22 |
| US-ACC-01 Platform Admin chỉ thấy metadata | E1 | Project personal private trả 403 nội dung | RB-N12 |
| US-ISO-01 Một người ở 2–3 project | E2 | Switcher, badge role theo project, mất quyền thì xóa cache | AT-03, RB-N04 |
| US-MIN-01 Worker mất lease không ghi được | E3 | Fence trả `matchedCount 0`, transaction abort | WK-01 |
| US-ARC-01 Folder view là điểm vào | E4 | Repo coverage < 40 % thì mặc định Folder; header ghi nguồn + version + method | AT-04 |
| US-ARC-02 Generate lại không đổi kiến trúc đã giao | E5 | Assignment/quiz cũ vẫn hiển thị mapping đã ghim sau khi generate lại và mine lại có `force` | IM-01…IM-04 |
| US-CMP-01 So sánh hai Architecture Version | E6 | Chọn version theo tag; khác biệt có evidence commit | AT-05 |
| US-ONB-01 Giao plan đã ghim version | E7 | Sửa plan sau khi giao không đổi step/chấm điểm của learner | OB-PIN-01…05 |
| US-ONB-02 Migrate assignment | E7 | Có preview; OCC; cấm khi PENDING_REVIEW | OB-MIG-01…03 |
| US-TSK-01 Task native không bị import Jira đụng tới | E8 | Import trùng key, `clearImported` → task native không đổi | TS-ISO-01…04 |
| US-TSK-02 Task Detail nối kiến trúc | E8 | Component đã xác nhận, version ghim, tài liệu bắt buộc | AT-07 |
| US-CON-01 Nộp và duyệt First Contribution | E8 | Rounds lưu trong `reviews[]`; cấm tự duyệt | AT-08, RB-N09 |
| US-SCH-01 CPM tính khi đọc (E9) | E9 | Kết quả trùng prototype trên 37 case đã port; A→B ∥ B→A ra 409 | CPM-01…37, AT-06 |
