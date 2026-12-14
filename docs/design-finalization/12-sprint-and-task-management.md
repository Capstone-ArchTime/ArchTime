# 12 — Sprint & Task Management

> As-Is (origin/Develop): `project_tasks` (key, summary, status, `statusCategory todo|in-progress|done`, `assignee` = **chuỗi tên từ Jira**, storyPoints, sprintId, removed, lastImportedAt; unique projectId+key) · `project_sprints` (sprintId, name, state, start/end) · `task_commits` (liên kết commit theo key trong subject/trailer) · import từ file export Jira hoặc Jira Cloud (`JiraCloudClient`) · `GET /:id/tasks/:key/impact` (component bị ảnh hưởng, `domain/tasks/impact.ts`). **Không có**: tạo task trong ArchTime, dependency, duration, ngày bắt đầu, issue links Jira.

## 1. Định vị
Scrum Guide 2020 không dùng Critical Path; Sprint Backlog do Developers tự quản. Vì vậy tính năng này được định vị là **"Delivery Dependency Insight" cho PM**: thấy task nào chặn task nào, chuỗi nào quyết định ngày xong, và mỗi người nên làm gì tiếp — **gắn với kiến trúc và onboarding**. Không thay thế Jira, không phải công cụ lập kế hoạch Scrum.

## 2. So sánh chiến lược

| Tiêu chí | A. Chỉ Jira Integration | B. Native lightweight | **C. Hybrid** |
|---|---|---|---|
| Tái dùng code | Cao (import có sẵn) | Thấp (bỏ import) | **Cao** (giữ import, thêm native) |
| Độ phức tạp | Thấp, nhưng thiếu duration/dependency (Jira cần cấu hình field) | Trung bình | Trung bình |
| Nhất quán dữ liệu | Jira là nguồn duy nhất | ArchTime là nguồn duy nhất | Mỗi trường có **một chủ** (§4) |
| Demo offline | **Không** (phụ thuộc Jira Cloud, token, mạng) | Có | Có |
| Giới hạn Jira API | rate limit, field tùy biến, issue link phải bật | — | Chỉ đọc, chịu được lỗi |
| Xung đột đồng bộ | — | — | Tránh bằng **một chiều** (Jira → ArchTime), không ghi ngược |
| UX | Phải sang Jira để sửa | Liền mạch | Liền mạch cho task native; task Jira hiển thị "Managed in Jira" |
| Effort | ~2 pd (issue links) | ~8 pd | ~6–7 pd |
| Phù hợp capstone | Thấp (demo phụ thuộc bên ngoài) | Trung bình (bị hỏi "clone Jira?") | **Cao** |

**Chọn C (RECOMMENDED).** Task native cho project không dùng Jira và cho onboarding task; Jira tiếp tục import một chiều. Không ghi ngược lên Jira trong capstone.

## 3. Thực thể và quan hệ

```mermaid
erDiagram
  PROJECT ||--o{ SPRINT : has
  PROJECT ||--o{ TASK : has
  SPRINT |o--o{ TASK : "contains (optional)"
  TASK ||--o{ TASK_DEPENDENCY : "is predecessor in"
  TASK ||--o{ TASK_DEPENDENCY : "is successor in"
  TASK ||--o{ TASK_STATUS_HISTORY : records
  USER |o--o{ TASK : "is assigned (assigneeUserId)"
  ORG_UNIT |o--o{ TASK : "team (optional)"
  TASK ||--o{ TASK_COMPONENT_REF : "touches"
  ARCHITECTURE_VERSION ||--o{ TASK_COMPONENT_REF : "pinned at"
  TASK ||--o{ TASK_COMMIT : "implemented by"
  TASK ||--o{ CONTRIBUTION : "evidenced by"
  ONBOARDING_STEP |o--o| TASK : "task step"
  ONBOARDING_ASSIGNMENT |o--o{ TASK : "onboarding task of"
  TASK }o--o{ DOCUMENT_REF : "references"
  PROJECT ||--o| PROJECT_SCHEDULE : "cached CPM result"
```

| Thực thể | Nội dung chính | Ghi chú |
|---|---|---|
| Sprint | giữ `project_sprints`; thêm `source native|jira`, `goal?` | Sprint native chỉ để nhóm; không có sprint planning |
| Task | giữ `project_tasks`; thêm `source`, `title`, `description`, `assigneeUserId`, `teamId?`, `estimateHours`, `remainingHours`, `startDate?`, `dueDate?`, `status` native, `version` (OCC), `externalRef` | `key` native dạng `AT-<n>` theo project |
| Task Assignment | **một người** (`assigneeUserId`) trong v1 | nhiều người = Future |
| Task Dependency | collection `task_dependencies` {predecessorId, successorId, type `FS`, source native|jira} | DAG, kiểm tra chu trình trước khi lưu |
| Task Status History | `task_status_history` {from, to, by, at, reason} | metric review cycles, audit |
| Estimated / Remaining Duration | giờ nguyên; CPM dùng ngày làm việc = giờ / 8 (cấu hình) | tránh sai số thực |
| Start / Due Date | ngày dự kiến/cam kết; CPM tính ES/EF độc lập, so với dueDate để cảnh báo | không ép |
| Architecture Component Reference | `componentRefs[{modelKind designed|recovered, componentKey, architectureVersionId, confirmedBy?, source manual|suggested}]` | [14 §3](14-task-driven-architecture-onboarding.md) |
| Onboarding Assignment Reference | `onboardingAssignmentId?` | task step |
| External Issue Reference | `externalRef {system:'jira', key, url, lastSyncedAt}` | |
| Contribution Evidence | `contributions` ([10 §4](10-project-based-onboarding.md#4-first-contribution)) | |
| Document ref | `docRefs[{kind adr|doc-step|url, id|url}]` | |
| Quiz ref | qua onboarding plan (task step có prerequisite quiz) | không nối trực tiếp task→quiz |

## 4. Chủ sở hữu trường (tránh xung đột hybrid)

| Trường | Task native | Task Jira |
|---|---|---|
| title, description, status, assignee, sprint | ArchTime | **Jira** (read-only trong ArchTime, ghi đè mỗi lần sync) |
| estimateHours, remainingHours | ArchTime | ArchTime (Jira thường không có; nếu Jira có Original Estimate thì import làm giá trị **mặc định** khi trường ArchTime còn trống) |
| Dependencies | ArchTime | Từ Jira issue links "blocks" (source `jira`, read-only) **+** ArchTime có thể thêm (source `native`) |
| componentRefs, docRefs, onboarding link | ArchTime | ArchTime |
| assigneeUserId | ArchTime | ánh xạ email Jira → user ArchTime nếu khớp; không khớp → để trống, hiển thị tên Jira |

Task Jira bị xóa ở Jira → `removed: true` (đã có). Khi tính lịch, task đó được coi như `cancelled` (rời đồ thị hoạt động, Q-12); lần import đó là một mutation đồ thị (tăng `graphRevision`, [13 §4.3](13-critical-path-and-realtime.md#43-ranh-giới-nhất-quán-graphrevision)).

**Quy tắc khi có xung đột (RECOMMENDED):**
- Trường do Jira sở hữu: mỗi lần sync, **Jira luôn thắng**. ArchTime từ chối mọi lệnh sửa các trường này: 409 `FIELD_OWNED_BY_JIRA`.
- Trường do ArchTime sở hữu (estimate/remaining/refs/dependency native): sync **không bao giờ** ghi đè, trừ trường hợp giá trị mặc định khi trường còn trống như ở bảng trên.
- **Assignee-update rule với task Jira:** assignee chỉ được sửa `remainingHours`. `status` hiển thị "Managed in Jira" vì Jira là chủ của status. Như vậy BR-TSK-02 không mâu thuẫn với quyền sở hữu của Jira.

### 4.1 Tách dữ liệu theo nguồn (bắt buộc trước khi bật task native)

**As-Is đã xác minh** (`BE/src/infrastructure/repositories/MongoTaskRepository.ts`, origin/Develop):

| Thao tác | Code hiện tại | Rủi ro khi có task native |
|---|---|---|
| `applyImport` | `updateOne({projectId, key: t.key}, …, {upsert:true})`; `remove` → `{projectId, key, removed:false}` set `removed:true` | Import Jira có key `AT-12` sẽ **ghi đè** task native `AT-12`; một issue biến mất khỏi file Jira có thể đánh dấu `removed` một task native trùng key |
| `clearProject` (dòng 75–81) | `TaskCommitModel.deleteMany({projectId})`, `TaskModel.deleteMany({projectId})`, `SprintModel.deleteMany({projectId})` | "Xóa dữ liệu Jira" sẽ **xóa toàn bộ task native**, sprint native và link commit, kéo theo mất `componentRefs`, step task của onboarding, contribution và dependency |
| Unique index `TaskModels.ts:22` | `{projectId:1, key:1}` | Task native và task Jira không thể có cùng key |
| `task_commits` | unique `{projectId, taskKey, hash}`, liên kết theo **key** | Link commit của task Jira `AT-12` sẽ gắn nhầm vào task native `AT-12` |

**Thiết kế:**

| Hạng mục | Quy tắc |
|---|---|
| Trường | `source: 'native'|'jira'` (bắt buộc), `sourceConnectionId: String` (`'native'` cho task native; với Jira là id của kết nối/site, ví dụ `jira-cloud:<siteId>/<projectKey>` hoặc `jira-file`) |
| Unique key | **`{projectId, source, sourceConnectionId, key}`**. Chỉ dùng `{projectId, source, key}` thì đủ khi mỗi project có **một** nguồn Jira, nhưng sẽ hỏng ngay khi PM đổi từ import file sang Jira Cloud (cùng key, khác nguồn) hoặc gắn hai project Jira. Thêm `sourceConnectionId` gần như không tốn gì, nên chọn phương án này. Capstone vẫn giới hạn BR-TSK-09 "một nguồn Jira đang hoạt động cho mỗi project" |
| Mọi thao tác import | Filter luôn có `source:'jira', sourceConnectionId` (upsert, remove, unchanged). Import **không bao giờ** chạm tới `source:'native'` |
| Clear | `clearProject` đổi thành `clearImported(projectId, sourceConnectionId)`: chỉ xóa task/sprint `source:'jira'` **có `sourceConnectionId` đó** (sprint cũng mang `sourceConnectionId`). Dependency nối tới các task bị xóa được gỡ trong **cùng một mutation đồ thị** và ghi vào `task_status_history`. Nếu một task Jira đang là step task của assignment mở thì chặn với 409 `TASK_IN_OPEN_ASSIGNMENT` (giống BR-TSK-07) |
| Link commit | `task_commits` thêm `taskId`; unique mới `{projectId, taskId, hash}`. `taskKey` chỉ dùng để khớp lúc link (commit message chứa key). Nếu key khớp **đúng một** task (xét mọi nguồn) thì link. Nếu khớp **nhiều** task (ví dụ `AT-12` native và `AT-12` Jira) thì **không tự chọn**: ghi `task_commits{taskId: null, candidates[], state:'ambiguous'}` và PM xác nhận trên Task Detail. Khuyến nghị đặt prefix native khác prefix Jira khi tạo project (kiểm tra lúc import đầu tiên và cảnh báo) (review cuối N-09) |
| Key native | `<prefix>-<n>` theo `projects.taskSeq`, prefix mặc định `AT`. UI luôn hiện **badge nguồn** (Native / Jira) để không nhầm khi hai nguồn có cùng key |
| Xóa project | `purge` vẫn xóa mọi nguồn (đúng hành vi hiện tại) |

**Migration dữ liệu cũ (chưa chạy, theo [16 §7](16-database-design.md#7-schema-evolution--migration-không-thực-thi-bây-giờ)):**
1. Mọi task hiện có đều từ import (code hiện chưa có đường tạo task native, đã xác minh), nên backfill `updateMany({source:{$exists:false}}, {$set:{source:'jira', sourceConnectionId: <nguồn của project: 'jira-file' hoặc jira-cloud:…>}})`.
2. Tạo unique index mới **trước** (index cũ vẫn còn, nên cả hai cùng được thỏa).
3. Deploy code ghi/lọc theo `source`. `FEATURE_TASKS_NATIVE` **tắt**.
4. Backfill `task_commits.taskId` theo `(projectId, taskKey)` → task Jira.
5. Bỏ index cũ `{projectId, key}`. Chỉ bật `FEATURE_TASKS_NATIVE` sau bước này. Lý do: code cũ khi rollback sẽ upsert theo `{projectId, key}`, nên một khi đã có task native thì **không được rollback về code cũ**; phải ghi rõ vào runbook.
6. Test: import Jira có key trùng với task native thì task native không đổi; `clearImported` không xóa task native; rollback trước bước 5 vẫn an toàn.

## 5. Quy tắc nghiệp vụ

| ID | Rule |
|---|---|
| BR-TSK-01 | Chỉ PM tạo/sửa/xóa task native, dependency, sprint native (`write`). |
| BR-TSK-02 | Assignee (Member) được đổi `status` và `remainingHours` của task native **được giao cho mình** (assignee-update rule). Với task Jira, assignee chỉ được sửa `remainingHours` (§4). |
| BR-TSK-03 | Dependency chỉ trong cùng project; hai đầu phải tồn tại; không tự phụ thuộc; không trùng; không tạo chu trình trên **đồ thị đã lưu** (409 `DEPENDENCY_CYCLE` kèm chu trình) ([13 §1](13-critical-path-and-realtime.md)). |
| BR-TSK-04 | Mọi cập nhật task mang `expectedVersion`; lệch → 409 `VERSION_CONFLICT` kèm bản hiện tại. Mutation ảnh hưởng lịch còn phải đi qua ranh giới `graphRevision` ([13 §4.3](13-critical-path-and-realtime.md#43-ranh-giới-nhất-quán-graphrevision)). |
| BR-TSK-05 | **Q-12:** task `done`/`cancelled` (và task Jira `removed`) rời đồ thị lập lịch hoạt động cùng các cạnh của nó. Không tự nối lại predecessor → successor. Cạnh được giữ để audit; khi mở lại thì các cạnh hoạt động trở lại ([13 §1.1](13-critical-path-and-realtime.md#11-chính-sách-task-bị-hủy-q-12)). |
| BR-TSK-06 | Task live thiếu estimate → lịch đánh dấu `incomplete`, task hiển thị "No estimate"; CPM vẫn chạy với 0 nhưng UI cảnh báo rõ. |
| BR-TSK-07 | Xóa task: gỡ mọi dependency của nó (successor mất predecessor), ghi history; chặn xóa nếu task là step task của assignment đang mở (phải gỡ khỏi plan trước). |
| BR-TSK-08 | Cross-sprint dependency hợp lệ; Sprint view coi predecessor ngoài sprint là ràng buộc ngoài ([13 §3](13-critical-path-and-realtime.md#3-critical-path-method)). |
| BR-TSK-09 | Mỗi project có tối đa **một** nguồn Jira đang hoạt động; import/clear chỉ tác động `source:'jira'` của nguồn đó (§4.1). |

## 6. Phạm vi theo kịch bản (cập nhật 13/12/2026)
- **4 tuần:** task native tối thiểu (title, description, assignee, status, estimate/remaining, componentRefs, docRefs) + step task + contribution + **tách nguồn §4.1 (bắt buộc)** + **CPM-core tính khi đọc nếu đạt cut-off W2** (dependency FS, `graphRevision`, bảng ES/EF/float, tô critical) ([13 §6](13-critical-path-and-realtime.md#6-phạm-vi-và-effort-cập-nhật-13122026)).
- **5 tuần:** + CPM-core (nếu chưa có), realtime SSE, Personal Blocking View (My Tasks), quiz scoring. Dependency Graph dạng SVG và Critical Path Dashboard dạng đồ thị **không vừa** ([22 §2.1](22-implementation-backlog.md)); thay bằng bảng có tô đỏ task critical. Tùy chọn: schedule impact notifications, impact preview.
- **P2:** import Jira issue links "blocks".
