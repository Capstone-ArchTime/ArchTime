# 16 — Database Design (MongoDB, Mongoose)

> Quy ước: document store, quan hệ = tham chiếu id kiểu `String` như code hiện tại (không FK; toàn vẹn do use case + index). Mọi collection mới có `createdAt/updatedAt` (`timestamps: true`). Tên collection theo mặc định Mongoose trừ khi ghi rõ. **Không thực thi migration trong giai đoạn này.**

## 1. Conceptual model (To-Be)

```mermaid
erDiagram
  USER ||--o{ ORG_MEMBERSHIP : holds
  ORGANIZATION ||--o{ ORG_MEMBERSHIP : has
  ORGANIZATION ||--o{ ORG_UNIT : "structured into"
  ORG_UNIT |o--o{ ORG_UNIT : "parent of"
  ORG_UNIT ||--o{ ORG_UNIT_MEMBERSHIP : has
  USER ||--o{ ORG_UNIT_MEMBERSHIP : belongs
  ORGANIZATION ||--o{ PROJECT : owns
  USER ||--o{ PROJECT : "owns (personal)"
  PROJECT ||--o{ PROJECT_TEAM : "is staffed by"
  ORG_UNIT ||--o{ PROJECT_TEAM : "team assigned"
  PROJECT ||--o{ PROJECT_MEMBERSHIP : has
  USER ||--o{ PROJECT_MEMBERSHIP : holds
  ORGANIZATION ||--o{ REPOSITORY_CREDENTIAL : keeps
  PROJECT ||--o{ MINING_JOB : runs
  PROJECT ||--o{ SNAPSHOT : records
  SNAPSHOT ||--o{ CHANGE_EVIDENCE : "explained by"
  SNAPSHOT ||--o{ RECOVERED_MAPPING : "grouped as"
  SNAPSHOT ||--o{ ARCHITECTURE_VERSION : "marked as (mỗi version ghim 1 snapshot + 1 mapping)"
  ARCHITECTURE_VERSION ||--o{ CHANGE_REVIEW : "reviewed changes"
  PROJECT ||--|| KNOWLEDGE_BASE : keeps
  KNOWLEDGE_BASE ||--o{ ARCHITECTURE_MODEL_REVISION : "history of designed model"
  KNOWLEDGE_BASE ||--o{ DESIGN_DECISION : records
  SNAPSHOT ||--o{ CONFORMANCE_FINDING : "checked in"
  PROJECT ||--o{ ONBOARDING_PLAN : has
  ONBOARDING_PLAN ||--o{ PLAN_VERSION : "published as"
  PLAN_VERSION ||--o{ ONBOARDING_ASSIGNMENT : "pinned by"
  USER ||--o{ ONBOARDING_ASSIGNMENT : follows
  ONBOARDING_ASSIGNMENT ||--o{ ASSESSMENT_ATTEMPT : records
  ONBOARDING_ASSIGNMENT ||--o{ CONTRIBUTION : "evidenced by"
  PROJECT ||--o{ SPRINT : has
  PROJECT ||--o{ TASK : has
  TASK ||--o{ TASK_DEPENDENCY : "linked by"
  TASK ||--o{ TASK_STATUS_HISTORY : records
  TASK ||--o{ TASK_COMMIT : "implemented by"
  TASK }o--o{ CONTRIBUTION : "covered by"
  PROJECT ||--o| PROJECT_SCHEDULE : caches
  PROJECT ||--o{ PROJECT_EVENT : emits
  PROJECT ||--o{ CONVERSATION : "discussed in"
  SPACE_ACCOUNT ||--o{ ORDER : "bought with"
  ORGANIZATION ||--o| SPACE_ACCOUNT : holds
  USER ||--o| SPACE_ACCOUNT : "holds (personal)"
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ AUDIT_EVENT : performs
```

## 2. Phân loại toàn bộ collection

| Collection | Phân loại | Thay đổi |
|---|---|---|
| `users` | MODIFY | `status` += `invited`; `activationTokenHash?`, `activationExpiresAt?` |
| `organizations` | MODIFY nhỏ | `eventSeq?` không cần; giữ |
| `organizationmembers` | MODIFY | `role` += `admin`; `status` += `suspended`, `removed`; `suspendedAt?`, `suspendedBy?`, `removedAt?` (soft remove, §6) |
| `orgunits` | **ADD** | §3.1 |
| `orgunit_memberships` | **ADD** | §3.2 |
| `project_teams` | **ADD** | §3.3 |
| `projects` | MODIFY | `createdBy` (người thực hiện tạo; project org: `userId` là một Org Owner, BR-ACC-09), `archivedAt?`, `archivedBy?`, `eventSeq: Number (0)`, `taskSeq: Number (0)`, **`graphRevision: Number (0)`** ([13 §4.3](13-critical-path-and-realtime.md#43-ranh-giới-nhất-quán-graphrevision)) |
| `projectmembers` | MODIFY | `grants[]` §3.4 (capstone chỉ `source:'direct'`); `role` = vai trò hiệu lực |
| `project_access_requests` | **ADD** | §3.18 |
| `projectinvitations`, `organizationcredentials`, `otps`, `ratelimits` | KEEP | — |
| `miningjobs` | MODIFY | `leaseOwner?`, `leaseToken?`, `leaseExpiresAt?`, `fencingToken (0)`, `attempts (0)`, `notBefore?`, `cancelRequestedAt?`, `lastBatchAt?`; partial unique index ([15 §2.2](15-system-architecture-and-mining-worker.md)) |
| `snapshots` | MODIFY | `repositoryKey`, `extractorVersion`, `supersededAt?`, `supersededBy?`, `jobId?`, `fencingToken?` (+ trường v2 khi merge nhánh v2); `stagedFor?` (jobId khi đang ghi cho re-mine `force`); unique partial `{projectId, fullHash, extractorVersion}` khi `supersededAt: null` **và** `stagedFor: null` |
| `evidences` | KEEP | — |
| `architecturemappings` (legacy) | KEEP, **đóng băng** | Sau migration code mới không ghi vào đây nữa; giữ nguyên index cũ. Nếu rollback về binary cũ, binary đó chỉ đụng tới collection này, **không** đụng revision đã ghim (§3.19, review cuối N-04) |
| `architecture_mapping_revisions` | **ADD** | append-only: `methodVersion`, `mappingRevision`, `isCurrent`, `pinCount`, `deletingAt?`; unique `{projectId, snapshotId, methodVersion, mappingRevision}` (§3.19) |
| `schema_meta` | **ADD** | `{_id:'archtime', version, migratedAt}`; code mới từ chối khởi động khi `version` lớn hơn bản nó hỗ trợ; runbook cấm rollback qua mốc E5 nếu không khôi phục backup |
| `artifact_pins` | **ADD** | §3.20 |
| `architecture_versions` | **ADD** | §3.5 |
| `change_reviews` | **ADD** | §3.6 |
| `workspaces` (Knowledge Base) | MODIFY | `diagram.intent?`, `components[].position?`, `components[].parentId?`, `diagram.origin?`, `curated?` (model curated) |
| `architecture_model_revisions` | **ADD** | §3.7 |
| conformance (findings/checks) | MODIFY nhỏ | `modelRevision`, `exception?{by, at, reason, until?}` |
| `onboardingpaths` (Onboarding Plan) | MODIFY | §3.8 |
| `plan_versions` | **ADD** | §3.9 |
| `onboardingassignments` | MODIFY | §3.10 |
| `assessment_attempts` | **ADD** | §3.11 |
| `contributions` | **ADD** | §3.12 |
| `project_tasks` | MODIFY | §3.13 |
| `project_sprints` | MODIFY nhỏ | `source ('jira')`, **`sourceConnectionId`**, `goal?`; unique `{projectId, source, sourceConnectionId, externalId}` để `clearImported` chỉ xóa sprint của đúng nguồn (review cuối N-09) |
| `task_dependencies` | **ADD** | §3.14 |
| `task_status_history` | **ADD** | §3.15 |
| `task_commits` | MODIFY | `taskId?`, `taskKey`, `state linked|ambiguous`, `candidates[]`; unique partial `{projectId, taskId, hash}` khi `state:'linked'`, unique partial `{projectId, hash, taskKey}` khi `state:'ambiguous'` (một commit có thể chứa nhiều key mơ hồ), thay cho `{projectId, taskKey, hash}` ([12 §4.1](12-sprint-and-task-management.md#41-tách-dữ-liệu-theo-nguồn-bắt-buộc-trước-khi-bật-task-native)) |
| `project_schedules` | **ADD** | §3.16 |
| `project_events` | **ADD** | §3.17 |
| `notifications` | KEEP (TTL 90 ngày) | kinds mới |
| `auditlogs` | MODIFY | enum action mới (§5) |
| `spaceaccounts`, `billingorders`, `billingsettings`, `seatlocks` | KEEP | `billingsettings.visibleGateways?` |
| `llmmodels`, `llmruns`, `chatconversations`, agent tokens, `approvalrequests`, `projectreports`, `systemsettings` | KEEP | — |
| `architecturereferences` | KEEP (dữ liệu nghiên cứu) | ghi chú "research-only" trong ERD |
| DEPRECATE | — | `project_tasks.assignee` (chuỗi Jira) giữ để hiển thị, logic dùng `assigneeUserId`; step kind `question` giữ đọc, nội dung mới dùng `quiz`; nhãn "Learning Path", "Workspace" (nghĩa project) |

## 3. Định nghĩa schema mới / sửa

### 3.1 `orgunits`
| Field | Type | Req | Default | Ghi chú |
|---|---|---|---|---|
| organizationId | String | ✓ | | |
| type | enum `department|team` | ✓ | | |
| name | String (trim, ≤ 80) | ✓ | | |
| parentId | String | | null | department; team chỉ nhận parent department |
| description | String | | "" | |
| deletedAt / deletedBy | Date / String | | null | soft delete |
| createdBy | String | ✓ | | |
Index: `{organizationId:1, type:1, parentId:1}`; unique partial `{organizationId, parentId, name}` khi `deletedAt=null`.

### 3.2 `orgunit_memberships`
| Field | Type | Req | Default |
|---|---|---|---|
| organizationId, orgUnitId, userId | String | ✓ | |
| isPrimary | Boolean | | false (một true / user / org cho type department — kiểm ở use case) |
| roleInUnit | enum `member|lead` | | member (chỉ hiển thị) |
| addedBy | String | ✓ | |
| removedAt | Date | | null |
Index: unique partial `{orgUnitId, userId}` khi `removedAt=null`; `{organizationId, userId}`.

### 3.3 `project_teams`
| Field | Type | Req | Default |
|---|---|---|---|
| projectId, orgUnitId (type team), organizationId | String | ✓ | |
| defaultRole | enum `developer-analyst|project-maintainer` | | `developer-analyst` |
| addedBy | String | ✓ | |
Index unique `{projectId, orgUnitId}`; `{orgUnitId}`.

### 3.4 `projectmembers.grants[]`
*(Gói 4 tuần chỉ tạo `direct`; `exception` (BR-ACC-08) là P1, `team` là P2.)* `{ source: enum direct|team|exception, orgUnitId?: String, role: ProjectMemberRole, grantedBy: String, grantedAt: Date, approvalRequestId?: String, until?: Date, reason?: String }`. Invariant: `role = max(grants.role)` trên các grant còn hiệu lực (`until` null hoặc > now); `grants` rỗng ⇒ document bị xóa. Capstone: chỉ `direct` và `exception` (break-glass, BR-ACC-08); `team` là P2. Use case từ chối `grantedBy = userId` của chính grant, trừ Org Owner (BR-ACC-01). Bản ghi cũ không có `grants` ⇒ đọc như `[{source:'direct', role}]` (migration lazy + script).

### 3.5 `architecture_versions`
| Field | Type | Req | Ghi chú |
|---|---|---|---|
| projectId, snapshotId, commit | String | ✓ | |
| label | String | ✓ | tag hoặc tên PM đặt |
| kind | enum `tag|milestone|manual` | ✓ | |
| mappingId | String | ✓ | bản mapping bất biến được ghim lúc đánh dấu |
| methodVersion | String | ✓ | |
| anchoredFrom | String | | versionId trước nếu anchored |
| confirmedBy / confirmedAt | String / Date | | PM-confirmed milestone |
| date | Date | ✓ | ngày commit |
Index unique `{projectId, snapshotId, mappingId}`; `{projectId, date:-1}`. Đánh dấu version thì tạo pin cho snapshot + mapping (§3.20).

### 3.6 `change_reviews`
`projectId, fromVersionId, toVersionId, changeKey (hash ổn định của before/after component ids + kind), status enum confirmed|rejected, note, reviewedBy, reviewedAt`. Unique `{projectId, fromVersionId, toVersionId, changeKey}`.

### 3.7 `architecture_model_revisions`
`projectId, intent enum target|curated, revision Number, state enum draft|published, diagram (JSON: components, dependencies, rules?), origin {kind recovered|folder|template|import|manual, snapshotId?, mappingId?, methodVersion?, template?}, savedBy, savedAt, publishedBy?, publishedAt?, baselineCommit?`. Unique `{projectId, intent, revision}`. Retention: giữ mọi bản published; draft giữ 20 bản gần nhất/intent.

### 3.8 `onboardingpaths` (Onboarding Plan) — thêm
| Field | Type | Default |
|---|---|---|
| targetRole | String | null |
| isTemplate | Boolean | false |
| reviewerId | String | null (= PM bất kỳ) |
| dueInDays | Number | null |
| publishedVersion | Number | 0 |
| archivedAt | Date | null |
| steps[].kind | enum += `document, checklist, architecture, quiz, task, review` | |
| steps[].required | Boolean | true |
| steps[].prerequisites | [String] | [] |
| steps[].url / markdown / items[] / lens / source / versionId / focus[] / taskId / acceptance / instructions | theo kind | |
| steps[].quiz | `{questions[{id, type single|multiple|truefalse|short, prompt, options[], answerKey (Mixed), points, explanation}], passingScore (70), maxAttempts (3), cooldownMinutes (0), revealAnswers ('after-pass'), shuffle (true)}` | |
`revision` hiện có giữ cho OCC khi soạn.

### 3.9 `plan_versions`
`planId` (= `_id` của `onboardingpaths`; assignment hiện có giữ tên trường `pathId`, API gọi là `planId`), `projectId, version, title, description, steps (bản sao bất biến, kèm quiz), reviewerPolicy, publishedBy, publishedAt`. Unique `{planId, version}`. Không xóa.

### 3.10 `onboardingassignments` — thêm
| Field | Type | Default |
|---|---|---|
| planVersion | Number | (version publish mới nhất lúc giao) |
| status | enum `ASSIGNED|IN_PROGRESS|PENDING_REVIEW|CHANGES_REQUESTED|COMPLETED|CANCELLED` | ASSIGNED |
| statusHistory | `[{from, to, by, at, reason}]` (≤ 50) | [] |
| dueAt | Date | null |
| reviewerId | String | plan.reviewerId |
| blocked | `{at, note}` | null |
| submittedAt, completedAt, cancelledAt | Date | null |
| cancelReason | enum `PM|ACCESS_REVOKED|PROJECT_ARCHIVED` | null |
| version | Number | 1 (OCC cho chuyển trạng thái) |
| migratedFrom | `[{fromVersion, toVersion, by, at, droppedProgress (Mixed)}]` | [] (workflow [10 §5.1](10-project-based-onboarding.md#51-ghim-phiên-bản-kế-hoạch-bắt-buộc-sửa-đổi-13122026)) |
`progress` giữ; thêm `progress[stepId].openedAt`, `items`, `reviewNote`. Index thêm `{projectId, status}`.

### 3.11 `assessment_attempts`
`assignmentId, projectId, userId, stepId, planVersion, attemptNo, startedAt, submittedAt?, optionOrder (Mixed, server-only), answers (Mixed), score?, passed?, perQuestion[{questionId, correct?, manual?}], gradedBy? (short answer), gradedAt?`. `status started|submitted|void`. Unique **`{assignmentId, stepId, planVersion, attemptNo}`**: `attemptNo` đếm **theo plan version**, `maxAttempts` cũng tính theo version (migrate sang version có quiz đổi đáp án thì mở lượt mới mà không đụng bản ghi cũ). `{userId, startedAt:-1}`. Không xóa (lịch sử đánh giá). *(Sửa theo review cuối N-06.)*

### 3.12 `contributions`
`projectId, assignmentId?, planVersion?, userId, taskIds[], evidence {prUrl?, commitHashes[], links[], note}, evidenceType pr|commit|link|manual, verification {checkedAt?, prState? open|closed|merged, mergedAt?, commitsFound[]}, status SUBMITTED|CHANGES_REQUESTED|ACCEPTED|WITHDRAWN, reviewerId?, reviews[{round, submittedAt, reviewedAt?, decision? CHANGES_REQUESTED|ACCEPTED, reviewerId?, note?}], submittedAt, reviewedAt?, version`. Mỗi lần nộp lại thêm một `round`; metric TTFS/TWR/TTFAC/review cycles tính từ `reviews[]` ([10 §6](10-project-based-onboarding.md#6-metrics-sửa-đổi-13122026)). Index `{projectId, status}`, `{assignmentId}`, `{userId, submittedAt}`.

### 3.13 `project_tasks` — thêm
| Field | Type | Default | Ghi chú |
|---|---|---|---|
| source | enum `native|jira` | `jira` cho bản ghi cũ | bắt buộc |
| sourceConnectionId | String | `'native'` / id nguồn Jira | [12 §4.1](12-sprint-and-task-management.md#41-tách-dữ-liệu-theo-nguồn-bắt-buộc-trước-khi-bật-task-native) |
| title, description | String | summary / "" | |
| status | enum native `todo|in-progress|done|cancelled` | từ statusCategory | Jira giữ `status` gốc trong `externalStatus` |
| assigneeUserId | String | null | |
| teamId | String | null | |
| estimateHours, remainingHours | Number ≥ 0 | null | |
| startDate, dueDate | Date | null | |
| componentRefs | `[{refId, modelKind designed|recovered, state suggested|confirmed|stale, reason?, confirmedBy?, confirmedAt?, designed?: {intent, modelRevision, componentKey}, recovered?: {repositoryKey, commitSha, snapshotId, methodVersion, mappingId, mappingRevision, componentId}, display: {name, representativeFiles[≤20]}}]` | [] | bộ định danh bất biến [14 §3.2](14-task-driven-architecture-onboarding.md#32-định-danh-bất-biến); `confirmed` thì tạo pin |
| refHistory | `[{refId, from, to, by, at, reason}]` (≤ 50; mục cũ hơn chuyển sang `auditlogs` action `TASK_REF_CHANGED`, không mất lịch sử) | [] | |
| docRefs | `[{kind adr|doc|url, id?, url?}]` | [] | |
| onboardingAssignmentId | String | null | |
| externalRef | `{system, key, url, lastSyncedAt}` | null | |
| version | Number | 1 | OCC |
| deletedAt | Date | null | soft delete native |
Index thêm `{projectId, assigneeUserId}`, `{projectId, sprintId}`. **Unique đổi** từ `{projectId, key}` sang `{projectId, source, sourceConnectionId, key}` (migration 5 bước ở [12 §4.1](12-sprint-and-task-management.md#41-tách-dữ-liệu-theo-nguồn-bắt-buộc-trước-khi-bật-task-native)).

### 3.14 `task_dependencies`
`projectId, predecessorId, successorId, type 'FS', source native|jira, createdBy, createdAt, graphRevision (revision tạo ra cạnh)`. Unique `{projectId, predecessorId, successorId}`; `{projectId, successorId}`. Cạnh nối task cancelled/done **giữ nguyên** (Q-12); trạng thái "tạm ngưng" được tính khi đọc. Mọi ghi chỉ diễn ra trong transaction đồ thị (§4).

### 3.15 `task_status_history`
`projectId, taskId, field (status|estimate|remaining|assignee), from, to, by, at`. Index `{taskId, at}`. Retention: vĩnh viễn (nhỏ).

### 3.16 `project_schedules`
`projectId (unique), inputGraphRevision, computedAt, projectDurationDays, incomplete, missingEstimate[], warnings[], tasks[{taskId, ES, EF, LS, LF, TF, FF, critical}], inactive[{taskId, status, droppedEdges}], criticalPaths[[taskId]], truncated`. Chỉ ghi bằng `updateOne({projectId, inputGraphRevision: {$lt: n}}, …, {upsert:true})`; lỗi duplicate key thì đọc lại và thử lại có điều kiện nếu bản đã lưu cũ hơn ([13 §4.3](13-critical-path-and-realtime.md), N-08), bỏ qua.

### 3.17 `project_events`
`eventId (ULID, unique), projectId, organizationId?, projectSeq, graphRevision?, type, resourceType, resourceId, resourceVersion?, actorId?, payload (Mixed), occurredAt` — TTL 7 ngày trên `occurredAt`. Unique `{projectId, projectSeq}`.

### 3.18 `project_access_requests`
`projectId, organizationId, requesterId, role (developer-analyst|project-maintainer), reason, until?, status PENDING|APPROVED|REJECTED|EXPIRED|CANCELLED, decidedBy?, decidedAt?, decisionNote?, expiresAt (createdAt + 7 ngày)`. Unique partial `{projectId, requesterId}` khi `status = PENDING`. `decidedBy ≠ requesterId` (403 `SELF_APPROVAL`). Duyệt = tạo grant `direct` kèm `approvalRequestId` trong cùng transaction. Không xóa.

### 3.19 `architecture_mapping_revisions` (append-only, thay cho `architecturemappings`)
Giữ các trường hiện có (`generator`, `algorithmVersion`, `graphHash`, `components`, `options`, `receipt`) + `methodVersion` (bắt buộc), `mappingRevision` (1, 2, …, tăng theo `{projectId, snapshotId, methodVersion}`), `isCurrent` (đúng một bản true cho mỗi `{projectId, snapshotId, methodVersion}`), `createdBy`, `supersededAt?`. Generate lại = insert bản mới + chuyển `isCurrent` trong một transaction; **không update tại chỗ**. Collection **mới** (không sửa index của `architecturemappings`) để binary cũ, nếu bị rollback, không thể `findOneAndUpdate({projectId, snapshotId})` lên một revision đã ghim (`ArchitectureService.ts:211–216` ở origin). Unique `{projectId, snapshotId, methodVersion, mappingRevision}`; partial unique `{projectId, snapshotId, methodVersion}` khi `isCurrent: true`. Migration: **sao chép** mỗi document cũ sang collection mới thành `mappingRevision: 1, isCurrent: true, methodVersion` suy từ `algorithmVersion` (+ `method:v1`); collection cũ giữ nguyên.

**Đếm pin trên artifact (review cuối N-03):** `snapshots`, `architecture_mapping_revisions`, `architecture_model_revisions` có thêm `pinCount: Number (0)` và `deletingAt?`. Tạo pin = trong cùng transaction: `artifact.updateOne({_id, deletingAt: null}, {$inc:{pinCount: 1}})` (matched 0 → abort, 409 `ARTIFACT_GONE`) + insert `artifact_pins`. Gỡ pin: `$inc: -1` + xóa dòng pin. GC/re-mine chỉ xóa sau `artifact.updateOne({_id, pinCount: 0, deletingAt: null}, {$set:{deletingAt: now}})` trong **cùng transaction** với lệnh xóa. Hai luồng luôn ghi **cùng một document**, nên MongoDB phát hiện write conflict và một bên bị abort/retry. Không còn tình huống "đọc thấy chưa có pin → xóa" song song với "tạo pin". Snapshot được giữ thì evidence của nó cũng được giữ (GC chỉ xóa evidence khi xóa snapshot).

### 3.20 `artifact_pins`
`projectId, artifactType snapshot|mapping|modelRevision|architectureVersion|planVersion, artifactId, holder {kind task|planVersion|quiz|assignment|comparison|changeReview|research, id}, createdAt`. Unique `{artifactType, artifactId, holder.kind, holder.id}`; `{projectId, artifactType, artifactId}`. Ghi/xóa pin cùng transaction với thao tác tạo/gỡ tham chiếu **và** với `$inc pinCount` trên artifact (§3.19). Bảng này là danh sách chi tiết; quyết định xóa dựa vào `pinCount` trên document artifact. Script mồ côi đối chiếu `pinCount` = số dòng pin ([14 §3.3](14-task-driven-architecture-onboarding.md#33-ghim-pin-lưu-giữ-và-thu-gom)).

## 4. Transaction requirements

| Thao tác | Yêu cầu |
|---|---|
| Gắn team vào project | Capstone: chỉ ghi `project_teams` (không sinh grant). P2: transaction ProjectTeam + upsert ProjectMember |
| Rời team / xóa team | Capstone: chỉ membership đơn vị. P2: gỡ grant + BR-PRJ-01 trong transaction |
| **Mutation đồ thị lập lịch** (task create/delete, estimate, remaining, status, dependency, import Jira) | **Một transaction**: `projects.updateOne({_id, graphRevision: r}, {$inc:{graphRevision:1, eventSeq:1}})` (CAS) + ghi task/edge (kèm OCC `version`) + insert `project_events`. CAS trượt thì abort, kiểm tra lại, tối đa 3 lần ([13 §4.3](13-critical-path-and-realtime.md#43-ranh-giới-nhất-quán-graphrevision)) |
| Lưu schedule | Sau transaction; ghi có điều kiện theo `inputGraphRevision` |
| Duyệt access request | Transaction: request → APPROVED + thêm grant |
| Generate lại mapping | Transaction: insert revision mới + chuyển `isCurrent` |
| Tạo/gỡ pin; GC/re-mine xóa artifact | Cùng transaction với `$inc pinCount` / điều kiện `pinCount: 0` trên **chính document artifact** (§3.19) |
| Xác nhận componentRef / publish plan version / đánh dấu architecture version / **publish designed model có `origin.snapshotId`/`mappingId`** | Cùng transaction với `artifact_pins` (holder `modelRevision` ghim snapshot + mapping nguồn, review cycle 2 N-04) |
| Lưu batch mining | Transaction bắt đầu bằng fence `miningjobs.updateOne({_id, leaseToken, fencingToken, …})` ([15 §2.2](15-system-architecture-and-mining-worker.md)) |
| Migrate assignment sang plan version mới | **Transaction**: OCC `assignment.version` + đổi `planVersion` + chuyển progress/`migratedFrom` + đặt `status:'void'` cho attempt `started` của version cũ. Cấm khi có contribution `SUBMITTED` (assignment `PENDING_REVIEW`) |
| Start attempt / Submit attempt | Start: **transaction** gồm CAS `assignment.version` (`$inc`) với điều kiện `planVersion` = version ghim, rồi insert attempt; migrate cũng tăng `assignment.version`, nên Start chạy song song với migrate sẽ có một bên bị abort (review cycle 2 R-02). Submit: **transaction** cập nhật attempt `submitted` + `progress` với điều kiện `assignment.planVersion = attempt.planVersion` và OCC `assignment.version`; lệch → 409 `PLAN_VERSION_MISMATCH`, attempt thành `void` |
| Nộp contribution | **Transaction** CAS `assignment.version` + kiểm `planVersion`, rồi insert contribution (`planVersion` ghim); unique partial `{assignmentId}` khi `status = SUBMITTED`: **mỗi assignment tối đa một contribution đang chờ review** (bất biến cho TWR/AOD, N-10) |
| Approve contribution → step done → assignment status | OCC trên assignment `version` |
| Billing | giữ `applyOnce` và seat lock |

## 5. Audit actions mới
`ORGANIZATION_MEMBER_ROLE_CHANGE`, `ORGANIZATION_MEMBER_SUSPEND/REACTIVATE`, `ORG_UNIT_CREATE/UPDATE/DELETE`, `ORG_UNIT_MEMBER_ADD/REMOVE`, `PROJECT_TEAM_ADD/REMOVE`, `PROJECT_MEMBER_GRANT_ADD/REMOVE`, `PROJECT_ARCHIVE/UNARCHIVE`, `ARCHITECTURE_MODEL_PUBLISH`, `CHANGE_REVIEW`, `ONBOARDING_PLAN_PUBLISH`, `ONBOARDING_ASSIGN/CANCEL`, `ONBOARDING_REVIEW_DECISION`, `CONTRIBUTION_REVIEW`, `TASK_DELETE`, `CONFORMANCE_EXCEPTION_ACCEPT`, `PROJECT_ACCESS_REQUEST_CREATE/APPROVE/REJECT/EXPIRE`, `PROJECT_ACCESS_EXCEPTION_GRANT/EXPIRE`, `ONBOARDING_ASSIGNMENT_MIGRATE`, `TASK_IMPORT_CLEAR`, `ARCHITECTURE_REF_REMAP`.

## 6. Soft delete & retention

| Dữ liệu | Chính sách |
|---|---|
| OrgUnit, membership đơn vị, task native | soft delete (`deletedAt`/`removedAt`) |
| OrganizationMember bị gỡ | **soft remove**: `status:'removed'`, `removedAt` (khớp §2); không chiếm seat, không truy cập; giữ tham chiếu userId trong lịch sử (hiển thị "Former member") |
| Assignment, attempt, contribution, status history, audit | **không xóa** khi mất quyền hoặc archive |
| `project_events` | TTL 7 ngày |
| `notifications` | TTL 90 ngày (có) |
| Draft model revisions | 20 bản gần nhất |

## 7. Schema evolution & migration (không thực thi bây giờ)
1. Mọi field mới optional có default → đọc được dữ liệu cũ; rollback code không hỏng dữ liệu.
2. Script idempotent khi khởi động theo mẫu `migrateLegacyRoles()`: suy `assignment.status`, tạo `plan_versions` v1 cho plan published, điền `grants` cho ProjectMember cũ, `source:'jira'` cho task cũ.
3. Feature flag cho mỗi luồng mới (`FEATURE_ORG_ADMIN`, `FEATURE_ORG_UNITS`, `FEATURE_ONBOARDING_V2`, `FEATURE_TASKS_NATIVE`, `FEATURE_SCHEDULE`, `WORKER_MODE`).
4. Test hồi quy: 1021 test BE hiện có + test mới; với dữ liệu demo seed trước/sau migration.
5. Thứ tự: users/org enum → grants → **mappings append-only + snapshot fields + pins** → onboarding (plan_versions, assignment.planVersion) → **tasks (source backfill → index mới → code → task_commits.taskId → bỏ index cũ)** → schedule/events.
6. Kiểm tra sau mỗi bước: (a) số tham chiếu mồ côi (`componentRefs`/`architecture_versions`/`plan_versions` trỏ tới snapshot/mapping không tồn tại) = 0; (b) số task không có `source` = 0; (c) mỗi `{projectId, snapshotId, methodVersion}` có đúng một mapping `isCurrent`.
7. Điểm không thể rollback: sau khi có task native thì không quay lại code cũ được ([12 §4.1](12-sprint-and-task-management.md#41-tách-dữ-liệu-theo-nguồn-bắt-buộc-trước-khi-bật-task-native) bước 5); sau khi chuyển sang `architecture_mapping_revisions` thì binary cũ chỉ thấy collection legacy đã đóng băng (không phá dữ liệu ghim, nhưng thiếu mapping mới), nên rollback qua mốc E5 phải đi kèm khôi phục backup; `schema_meta.version` chặn binary mới chạy trên schema lạ. Cả hai phải ghi vào runbook triển khai.
