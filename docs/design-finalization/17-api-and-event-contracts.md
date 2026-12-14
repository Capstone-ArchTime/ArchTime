# 17 — API & Event Contracts

> Kế thừa quy ước hiện có (origin/Develop): REST JSON dưới `/api`, xác thực bằng phiên/Bearer như hiện tại, mọi quyết định quyền ở backend qua `ProjectAccessPolicy` và `OrganizationAccessPolicy` (mới). Endpoint **(có)** = đã tồn tại, **(mới)**, **(sửa)**. Đây là đặc tả thiết kế; chưa có code.

## 1. Quy ước chung

| Chủ đề | Quy tắc |
|---|---|
| Lỗi | `{ error: { code, message, details? } }`. `code` là hằng số UPPER_SNAKE (bảng §8) |
| Không có quyền với project/org | **404** (không lộ sự tồn tại, N-05). Có quyền đọc nhưng thiếu action → **403** |
| OCC | Cập nhật tài nguyên có version gửi `expectedVersion`; lệch → **409 `VERSION_CONFLICT`** + `{ current }` |
| Ranh giới đồ thị lập lịch | Mutation ảnh hưởng lịch chạy trong transaction `graphRevision` ([13 §4.3](13-critical-path-and-realtime.md#43-ranh-giới-nhất-quán-graphrevision)); hết 3 lần thử → **503 `GRAPH_BUSY`** (client thử lại) |
| Phân trang | `?limit=&cursor=` → `{ items, nextCursor }` cho list có thể dài (tasks, events, audit) |
| Idempotency | Billing giữ `applyOnce`/khóa hiện có; attempt unique theo `(assignment, stepId, planVersion, attemptNo)`; contribution: tối đa một `SUBMITTED` mỗi assignment, round unique trong `reviews[]`; client gửi header `Idempotency-Key` cho POST tạo contribution/attempt, server lưu kết quả 24 giờ |
| Feature flag | Endpoint mới trả **404** khi flag tắt (`FEATURE_ORG_ADMIN`, `FEATURE_ORG_UNITS`, `FEATURE_ONBOARDING_V2`, `FEATURE_TASKS_NATIVE`, `FEATURE_SCHEDULE`, `FEATURE_REALTIME_SCHEDULE`) |
| Thời gian | ISO-8601 UTC |

## 2. Organization & access

| Method · Path | Mô tả | Quyền | Ghi chú |
|---|---|---|---|
| GET `/api/me/context` (mới) | Org + project của tôi kèm `actions[]` đã tính | đăng nhập | [04 §5](04-rbac-and-access-control.md#5-frontend-visibility) |
| GET/PATCH `/api/organizations/:orgId` (có/sửa) | Hồ sơ org | `org:read` / `org:members` | |
| GET `/api/organizations/:orgId/members` (có) | Danh sách thành viên | `org:read` | |
| POST `/api/organizations/:orgId/invitations` (sửa) | Mời theo email, **kể cả chưa có tài khoản** → user `invited` + email kích hoạt, giữ seat. Admin: luôn `member`; chỉ Owner mời với role `admin` | `org:members` | 409 `SEAT_LIMIT`; 403 khi Admin gửi `role: admin` (BR-ACC-10) |
| POST `/api/auth/activate` (mới) | Đặt mật khẩu bằng token kích hoạt (hash, 7 ngày) | công khai + token | 410 `ACTIVATION_EXPIRED` |
| PATCH `/api/organizations/:orgId/members/:userId` (mới) | Đổi role (`admin`↔`member`) / suspend / reactivate | `org:roles` (role) · `org:members` (trạng thái của Member) | 403 khi `userId = actor`; 409 `LAST_OWNER` |
| DELETE `/api/organizations/:orgId/members/:userId` (sửa) | Offboarding | `org:members` | assignment mở → `CANCELLED(ACCESS_REVOKED)` |
| POST `/api/organizations/:orgId/projects` (sửa) | Tạo project org + PM đầu tiên trong một transaction; `{..., pmUserId, ownerUserId?}`; `ownerUserId` phải là Org Owner active (mặc định: actor nếu actor là Owner) | `org:projects` | `pmUserId ≠ actor` khi actor là Admin (403 `SELF_GRANT_FORBIDDEN`); 422 `OWNER_REQUIRED` khi Admin không chọn Owner; actor Admin **không** được thêm làm member (BR-ACC-09) |
| PUT `/api/organizations/:orgId/projects/:id/manager` (mới) | `assignProjectManager`: đổi PM | `org:projects` | `pmUserId ≠ actor` (403); 409 `LAST_PROJECT_MANAGER` |
| GET/POST/PATCH/DELETE `/api/organizations/:orgId/units` (mới, 5 tuần tùy chọn) | Department/Team | `org:units` | không sinh quyền |
| GET `/api/organizations/:orgId/audit` (có/sửa) | Audit org | `org:audit` | |

## 3. Project membership & access requests

| Method · Path | Mô tả | Quyền | Lỗi đặc thù |
|---|---|---|---|
| GET `/api/projects/:id/members` (có) | Thành viên | `read` | |
| POST `/api/projects/:id/members` (sửa) | `grantProjectContent`: thêm grant direct | `members` (chỉ `owner`, Org Owner, PM; **không** có Org Admin) | 403 `SELF_GRANT_FORBIDDEN` (BR-ACC-01) |
| PATCH/DELETE `/api/projects/:id/members/:userId` (sửa) | Đổi role / gỡ | `members` | 409 `LAST_PROJECT_MANAGER`; self-elevation 403 |
| POST `/api/projects/:id/access-requests` (mới, P1) | Xin quyền | thành viên org | 409 nếu đã có request PENDING |
| POST `/api/projects/:id/access-requests/:rid/decision` (mới, P1) | `{decision: APPROVE|REJECT, note}` | Org Owner hoặc PM ≠ requester | 403 `SELF_APPROVAL` |

## 4. Mining & architecture

| Method · Path | Mô tả | Quyền | Ghi chú |
|---|---|---|---|
| POST `/api/projects/:id/scan` · `/mine` (có) | Tạo `MiningJob` | `write` | job có `leaseToken`/`fencingToken` ở worker |
| GET `/api/projects/:id/jobs/:jobId` (có) | Tiến độ | `metadata` | |
| GET `/api/projects/:id/snapshots` (có) | Danh sách snapshot | `read` | ẩn `superseded` trừ khi `?includeSuperseded=1` |
| GET `/api/projects/:id/architecture?snapshotId&lens=folder|recovered|designed&depth=` (sửa) | View kiến trúc; `lens=folder` dùng `groupByDirectory` | `read` | trả `source{lens, snapshotId, commitSha, methodVersion, mappingId, mappingRevision}` cho header |
| POST `/api/projects/:id/architecture/mappings` (sửa) | Generate → **insert** revision mới | `write` | không update tại chỗ ([16 §3.19](16-database-design.md)) |
| GET `/api/projects/:id/architecture/mappings/:mappingId` (mới) | Đọc **đúng** revision đã ghim | `read` | dùng cho task/plan/compare cũ |
| GET/POST `/api/projects/:id/architecture-versions` (mới) | Danh sách / đánh dấu version (ghim snapshot + mapping, tạo pin) | `read` / `write` | |
| GET `/api/projects/:id/compare?fromVersion&toVersion` (sửa) | So sánh component-level giữa 2 version; `to` luôn mới hơn `from` (#103) | `read` | |
| POST `/api/projects/:id/change-reviews` (mới) | Xác nhận/bác một change | `admin` | |
| GET `/api/projects/:id/model/:intent/revisions/:rev` (mới) | Đọc **đúng** designed model revision đã ghim (task/conformance/plan cũ) | `read` | 404 nếu revision không tồn tại |
| GET/PUT `/api/projects/:id/model?intent=target|curated` (có/sửa) | Designed model; publish tạo `modelRevision` | `read` / `write` | |

## 5. Onboarding

| Method · Path | Mô tả | Quyền | Ghi chú |
|---|---|---|---|
| GET/POST/PUT `/api/projects/:id/plans[/:planId]` (có/sửa) | Soạn plan (bản nháp) | `write` | `revision` OCC khi soạn |
| POST `/api/projects/:id/plans/:planId/publish` (mới) | Tạo `plan_versions{version+1}` + pin artifact | `write` | không chạm assignment đang mở |
| POST `/api/projects/:id/assignments` (sửa) | Giao plan cho user, `planVersion` = mới nhất | `admin` | |
| GET `/api/projects/:id/assignments/:aid` (sửa) | Learner view **từ version ghim** | own / `admin` / reviewer | không có `answerKey` khi chưa đạt |
| POST `/api/projects/:id/assignments/:aid/steps/:stepId/complete` (sửa) | Đánh dấu xong | own | 404 nếu step không thuộc version ghim |
| POST `/api/projects/:id/assignments/:aid/steps/:stepId/attempts` (mới, E7b) | **Start**: tạo attempt (thứ tự phương án đã xáo, `planVersion` ghim) | own | 409 `ATTEMPTS_EXHAUSTED` |
| POST `/api/projects/:id/assignments/:aid/attempts/:attemptId/submit` (mới, E7b) | **Submit** một lần toàn bộ câu trả lời | own | 409 `PLAN_VERSION_MISMATCH` (assignment đã migrate), `ATTEMPT_CLOSED` |
| POST `/api/projects/:id/assignments/:aid/migrate` (mới) | `{toVersion, expectedVersion, confirm?}` → preview hoặc áp dụng | `admin` | 409 khi `PENDING_REVIEW` |
| POST `/api/projects/:id/contributions` (mới) | Nộp evidence (round 1) | own (`propose`) | 409 `CONTRIBUTION_PENDING` nếu assignment đã có contribution đang chờ review |
| POST `/api/projects/:id/contributions/:cid/resubmit` (mới) | Round mới | own | |
| POST `/api/projects/:id/contributions/:cid/review` (mới) | `{decision, note, expectedVersion}` | `admin` hoặc reviewer | 403 `SELF_REVIEW` |
| GET `/api/projects/:id/onboarding/metrics` (mới, P1) | TTFS/TWR/TTFAC/AOD/cycles (trung vị + n) | `admin` / `org:reports` | [10 §6](10-project-based-onboarding.md#6-metrics-sửa-đổi-13122026) |

## 6. Tasks, dependencies, schedule

| Method · Path | Mô tả | Quyền | Ghi chú |
|---|---|---|---|
| GET `/api/projects/:id/tasks?source=&assignee=&sprint=` (sửa) | List; luôn có `source` | `read` | |
| POST `/api/projects/:id/tasks` (mới) | Task native (key `<prefix>-<n>`) | `write` | mutation đồ thị |
| PATCH `/api/projects/:id/tasks/:taskId` (mới) | `{patch, expectedVersion}` | `write` / assignee rule | 409 `FIELD_OWNED_BY_JIRA` |
| DELETE `/api/projects/:id/tasks/:taskId` (mới) | Soft delete native | `write` | 409 `TASK_IN_OPEN_ASSIGNMENT` |
| POST `/api/projects/:id/tasks/import` (có/sửa) | Import Jira, lọc theo `source/sourceConnectionId` | `write` | một mutation đồ thị |
| DELETE `/api/projects/:id/tasks/imported?connection=` (sửa từ "clear") | Chỉ xóa task Jira của nguồn đó | `write` | không bao giờ xóa task native |
| PUT `/api/projects/:id/tasks/:taskId/component-refs` (mới) | Đặt refs (bất biến) + pin | `write` | |
| POST `/api/projects/:id/dependencies` (mới, E9) | `{predecessorId, successorId}` | `write` | 400 `MISSING_PREDECESSOR`/`MISSING_SUCCESSOR`; 409 `SELF_DEPENDENCY`, `DUPLICATE_DEPENDENCY`, `CROSS_PROJECT_DEPENDENCY`, `DEPENDENCY_CYCLE {cycle}` |
| DELETE `/api/projects/:id/dependencies/:depId` (mới) | | `write` | |
| GET `/api/projects/:id/schedule` (mới, E9) | CPM tính khi đọc, `inputGraphRevision`, `inactive[]`, `warnings[]` | `read` | `incomplete:true` khi thiếu estimate |
| POST `/api/projects/:id/tasks/:taskId/status-preview` (mới, tùy chọn) | `{status}` → `diffSchedules` | `write` | không ghi gì |
| GET `/api/projects/:id/my-tasks` (mới, E10b) | Personal views | `read` | |

## 7. Realtime (SSE)

| Method · Path | Mô tả |
|---|---|
| GET `/api/notifications/stream` (có) | Notification theo user (giữ nguyên) |
| GET `/api/realtime/stream?projects=P1,P2` (mới, E10a) | Một kết nối/người; tối đa 20 project; mỗi project kiểm `read` khi subscribe và **mỗi lần publish**; heartbeat 25 s; đóng sau 25 phút để xác thực lại |
| GET `/api/projects/:id/events?afterSeq=` (mới) | Gửi bù event (giữ 7 ngày); quá cũ → `RESYNC_REQUIRED` |

### 7.1 Event envelope

```json
{ "eventId": "01JF…(ULID)", "type": "CRITICAL_PATH_RECALCULATED", "organizationId": "o1", "projectId": "p1",
  "resourceType": "schedule", "resourceId": "p1", "resourceVersion": 42, "projectSeq": 1057, "graphRevision": 42,
  "occurredAt": "2027-01-05T03:12:44Z", "actorId": "u7", "scope": "project", "payload": { } }
```

| Type | Khi nào | Payload chính |
|---|---|---|
| `TASK_CREATED` / `TASK_UPDATED` / `TASK_DELETED` | mutation task | `{taskId, version, changed[]}` |
| `DEPENDENCY_ADDED` / `DEPENDENCY_REMOVED` | mutation cạnh | `{predecessorId, successorId}` |
| `CRITICAL_PATH_RECALCULATED` | sau khi lưu schedule | `{inputGraphRevision, durationBefore, durationAfter, changed[]}` (`diffSchedules`) |
| `TASK_BLOCKED` (tùy chọn) | task của user mất "ready" | `{taskId, blockedBy[]}`; đồng thời ghi `notifications` |
| `MINING_PROGRESS_UPDATED` | worker ghi tiến độ | `{jobId, progress, stage}` |
| `ONBOARDING_ASSIGNED` / `REVIEW_REQUESTED` / `REVIEW_DECIDED` | onboarding | `{assignmentId, …}`; đồng thời ghi `notifications` (bền) |
| `ACCESS_REVOKED` | grant bị gỡ / org suspend | `{projectId}`; gửi riêng cho user đó, rồi gỡ subscription |
| `RESYNC_REQUIRED` | khoảng trống seq quá 7 ngày hoặc server khởi động lại | `{projectId}` |

**Ngữ nghĩa giao nhận:** at-most-once qua SSE + gửi bù theo `projectSeq` → client nhận at-least-once và **bỏ trùng** bằng `projectSeq ≤ lastSeq` hoặc `eventId` đã thấy. Event realtime là "best effort"; sự kiện quan trọng đồng thời được ghi vào `notifications`.

## 8. Mã lỗi

| Code | HTTP | Ý nghĩa |
|---|---|---|
| `VALIDATION_ERROR` | 400 | đầu vào sai |
| `MISSING_PREDECESSOR` / `MISSING_SUCCESSOR` | 400 | đầu cạnh không tồn tại |
| `ACTIVATION_EXPIRED` | 410 | token kích hoạt hết hạn |
| `SELF_GRANT_FORBIDDEN` / `SELF_APPROVAL` / `SELF_REVIEW` | 403 | tự cấp quyền / tự duyệt |
| `VERSION_CONFLICT` | 409 | OCC theo tài nguyên |
| `DEPENDENCY_CYCLE` / `SELF_DEPENDENCY` / `DUPLICATE_DEPENDENCY` / `CROSS_PROJECT_DEPENDENCY` | 409 | vi phạm DAG |
| `FIELD_OWNED_BY_JIRA` | 409 | sửa trường Jira sở hữu |
| `TASK_IN_OPEN_ASSIGNMENT` | 409 | xóa/clear task đang là step |
| `ATTEMPTS_EXHAUSTED` / `PLAN_VERSION_MISMATCH` | 409 | quiz |
| `LAST_OWNER` / `LAST_PROJECT_MANAGER` / `SEAT_LIMIT` | 409 | bất biến tổ chức |
| `GRAPH_BUSY` | 503 | hết lượt thử CAS `graphRevision` |
| `ARTIFACT_GONE` | 409 | tạo pin trên artifact đang bị xóa (`deletingAt`) |
| `PLAN_VERSION_MISMATCH` | 409 | attempt/progress không thuộc plan version đang ghim |
| `CONTRIBUTION_PENDING` | 409 | đã có contribution chờ review |
| `JOB_ACTIVE` | 409 | project đã có job mining đang chạy/chờ (một writer/project) |
| `OWNER_REQUIRED` | 422 | Admin tạo project org mà không chọn Org Owner |
