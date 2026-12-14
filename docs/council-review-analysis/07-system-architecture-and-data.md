# 07 — Kiến trúc hệ thống đề xuất, Database và Conceptual Model (mục 13, 14)

> Chỉ nói về **kiến trúc của chính ArchTime**. Không lẫn với kiến trúc repo được phân tích hay diagram do người dùng chỉnh (xem `03-answers-A-to-K.md` I0).

## 13. Kiến trúc hệ thống

### 13.1 As-Is (đã kiểm với code & deploy)

```mermaid
flowchart LR
  subgraph Browser
    FE[React SPA\nVercel static]
  end
  subgraph Render["Render web service (1 process)"]
    API[Express API\npresentation/application/domain/infra]
    Q[In-process mining queue\nMiningService maxConcurrent=2]
    T1[RepositoryWatcher timer]
    T2[Billing reconcile timer 5 min]
    MC[(mining-cache/\nđĩa tạm)]
  end
  DB[(MongoDB Atlas)]
  FE -- REST/JSON + SSE --> API
  Agent[AI coding agent] -- /api/agent Bearer --> API
  API --- Q
  Q --> MC
  API --> DB
  Q --> DB
  API --> Git[GitHub/GitLab/Bitbucket]
  API --> LLM[Claude / Gemini / OpenAI-compatible]
  API --> SMTP[SMTP]
  API --> Jira[Jira Cloud]
  API --> Pay[payOS LIVE / MoMo / VNPay]
  Pay -- IPN/webhook --> API
```
Bằng chứng: `server.ts`, `app.ts`, `MiningService.ts:63`, `FE/vercel.json`, R4 §1.2 (Vercel, Render `archtime-be`, Atlas Cluster0), `JiraCloudClient.ts`, `gateways.ts`.

**Sai lệch của sơ đồ hiện có:** Deployment (`5_System_Architecture`) thiếu Vercel/Render/Atlas, payOS, Jira; D-12 đúng logic nhưng không theo C4 và không đặt trong ngữ cảnh người dùng.

### 13.2 To-Be (Option B — khuyến nghị)

**C4 Level 1 — System Context**
```mermaid
flowchart TB
  PA[Platform Admin] --> AT((ArchTime))
  OA[Org Owner / Org Admin] --> AT
  PM[Project Manager] --> AT
  NM[Member / Newcomer] --> AT
  AG[AI Coding Agent] --> AT
  AT --> GIT[Git hosting]
  AT --> LLM[AI model providers]
  AT --> JIRA[Jira Cloud]
  AT --> PAY[Payment gateways]
  AT --> MAIL[E-mail]
  AT --> GH[GitHub OAuth]
```

**C4 Level 2 — Containers**
```mermaid
flowchart LR
  SPA[Web App\nReact SPA - Vercel] -->|HTTPS REST, SSE| API[API Service\nNode/Express - Render web]
  API -->|enqueue MiningJob| DB[(MongoDB Atlas)]
  W[Mining & Analysis Worker\nNode - Render background worker] -->|claim job, lease, progress| DB
  W --> CACHE[(Clone cache\nđĩa worker)]
  W --> GIT[Git hosting]
  W --> LLM[LLM providers\n(refine/naming)]
  API --> LLM
  API --> PAY[payOS/MoMo/VNPay]
  API --> JIRA[Jira]
  SCH[Scheduler\ntimers trong worker] --> DB
```
Thay đổi so với As-Is: (1) tách **Worker** chạy mining, ArchitectureJob, RepositoryWatcher, conformance; (2) API chỉ nhận request, enqueue, đọc tiến độ; (3) hàng đợi = collection `MiningJob` (claim atomic + lease), **không** thêm Redis ở giai đoạn này; (4) billing reconcile có thể ở API hoặc worker (một nơi duy nhất).

**Deployment To-Be:** Vercel (SPA) · Render web service (API, health `/api/health`) · Render background worker (cùng repo, lệnh khởi động khác) · MongoDB Atlas · đĩa worker cho clone cache (mất khi redeploy là chấp nhận được — clone lại). Đề xuất thêm `render.yaml` vào repo (IaC) — **cần PO duyệt** vì chạm cấu hình deploy.

### 13.3 NFR liên quan

| NFR | Hiện tại | Mục tiêu đề xuất | Cách |
|---|---|---|---|
| Availability khi mine | API restart (K16) | API không restart; health p95 < 1 s | Worker tách, yield/worker_threads |
| Scalability mining | 2 job/process | N worker ngang hàng | claim atomic |
| Tenant isolation | Policy tập trung | Giữ + test ma trận RBAC tự động | test theo từng ô ma trận 8.3 |
| Audit | Org/admin actions | + project membership, onboarding approve, diagram confirm | thêm AuditAction |
| Lưu trữ | toàn bộ graph mỗi commit | giảm (P2): lưu graph đầy đủ chỉ ở milestone, diff ở commit thường | thay đổi schema có migration |
| Bảo mật payment | HMAC, applyOnce | giữ; demo chỉ simulator | — |

## 14. Database & Conceptual Model

### 14.1 Conceptual Model đề xuất (đủ thực thể nghiệp vụ)

```mermaid
erDiagram
  ORGANIZATION ||--o{ ORG_MEMBERSHIP : has
  USER ||--o{ ORG_MEMBERSHIP : holds
  ORGANIZATION ||--o{ ORG_UNIT : "is divided into (optional)"
  ORG_UNIT ||--o{ ORG_UNIT : contains
  ORGANIZATION ||--o{ PROJECT : owns
  ORG_UNIT |o--o{ PROJECT : groups
  USER ||--o{ PROJECT : "owns (personal)"
  ORGANIZATION ||--o{ REPOSITORY_CREDENTIAL : keeps
  REPOSITORY_CREDENTIAL |o--o{ PROJECT : "gives access to"
  PROJECT ||--o{ PROJECT_MEMBERSHIP : has
  USER ||--o{ PROJECT_MEMBERSHIP : holds
  PROJECT ||--o{ INVITATION : sends
  ORGANIZATION ||--o{ INVITATION : sends
  PROJECT ||--o{ MINING_JOB : runs
  PROJECT ||--o{ SNAPSHOT : records
  SNAPSHOT ||--o{ CHANGE_EVIDENCE : "is explained by"
  SNAPSHOT ||--o| ARCHITECTURE_VERSION : "is marked as (milestone)"
  ARCHITECTURE_VERSION ||--|{ RECOVERED_COMPONENT : "is grouped into"
  ARCHITECTURE_VERSION ||--o{ COMPONENT_CHANGE : "differs from previous by"
  PROJECT ||--|| KNOWLEDGE_BASE : keeps
  KNOWLEDGE_BASE ||--o| INTENDED_ARCHITECTURE : "confirms"
  INTENDED_ARCHITECTURE ||--|{ DESIGNED_COMPONENT : contains
  KNOWLEDGE_BASE ||--o{ ARCHITECTURE_RULE : holds
  KNOWLEDGE_BASE ||--o{ DESIGN_DECISION : records
  SNAPSHOT ||--o{ CONFORMANCE_FINDING : "is checked in"
  ARCHITECTURE_RULE ||--o{ CONFORMANCE_FINDING : "is violated in"
  PROJECT ||--o{ APPROVAL_REQUEST : receives
  USER ||--o{ APPROVAL_REQUEST : proposes
  PROJECT ||--o{ ONBOARDING_PLAN : "onboards with"
  ONBOARDING_PLAN ||--|{ ONBOARDING_STEP : "is made of"
  ONBOARDING_PLAN ||--o{ ONBOARDING_ASSIGNMENT : "is assigned as"
  USER ||--o{ ONBOARDING_ASSIGNMENT : follows
  ONBOARDING_ASSIGNMENT ||--o{ STEP_PROGRESS : tracks
  PROJECT ||--o{ SPRINT : "imports"
  SPRINT ||--o{ TASK : contains
  TASK }o--o{ SNAPSHOT : "is implemented by (task-commit link)"
  TASK }o--o{ TASK : "blocks (P2)"
  ONBOARDING_STEP }o--o| TASK : "refers to (task step)"
  PROJECT ||--o| ISSUE_TRACKER_CONNECTION : "syncs via"
  PROJECT ||--o{ CONVERSATION : "is discussed in"
  USER ||--o{ CONVERSATION : holds
  AI_MODEL ||--o{ AI_RUN : serves
  USER ||--o{ AI_RUN : triggers
  SPACE_ACCOUNT ||--o{ AI_RUN : "pays for"
  ORGANIZATION ||--o| SPACE_ACCOUNT : holds
  USER ||--o| SPACE_ACCOUNT : "holds (personal)"
  SPACE_ACCOUNT ||--o{ ORDER : "is bought with"
  PLAN_CATALOG ||--o{ ORDER : prices
  PROJECT ||--o{ AGENT_TOKEN : grants
  PROJECT ||--o{ EVOLUTION_REPORT : publishes
  USER ||--o{ NOTIFICATION : receives
  USER ||--o{ AUDIT_EVENT : performs
```
So với Conceptual ERD hiện tại (`4_ERD_Conceptual.drawio`): thêm ORG_MEMBERSHIP, PROJECT_MEMBERSHIP (mang role), ORG_UNIT, ARCHITECTURE_VERSION, COMPONENT_CHANGE, INTENDED_ARCHITECTURE/DESIGNED_COMPONENT (tách khỏi RECOVERED_COMPONENT), ONBOARDING_ASSIGNMENT/STEP_PROGRESS, ISSUE_TRACKER_CONNECTION, NOTIFICATION, AUDIT_EVENT; đổi KNOWLEDGE_WORKSPACE → KNOWLEDGE_BASE (hết trùng nghĩa "workspace"); bỏ REFERENCE_ARCHITECTURE khỏi conceptual sản phẩm (là dữ liệu nghiên cứu — ghi chú riêng).

### 14.2 Logical → Physical (MongoDB) — thay đổi

| Collection | Hiện tại | Thay đổi đề xuất | Loại |
|---|---|---|---|
| `organizationmembers` | role owner/member | role += `admin` | enum mở rộng |
| `users` | status active/suspended | status += `invited`; token kích hoạt | enum + field |
| `orgunits` | — | `{organizationId, name, type, parentId?, createdBy}`; index `{organizationId, parentId}` | mới |
| `projects` | — | `orgUnitId?` | field optional |
| `workspaces` | diagram components | `components[].position?`, `diagram.source?` | field optional |
| `onboardingpaths` | step kinds 4 | kinds += `doc, checklist, task`; `passThreshold?`; step `url?, items?, taskKey?` | enum + field |
| `onboardingassignments` | progress | `status, submittedAt, reviewedBy, reviewNote, approvedAt` | field |
| `project_tasks` | — | `blocks[]`, `blockedBy[]` (P2) | field |
| `architecturemappings` | theo snapshot | `isMilestone`, `anchoredFrom?` (Architecture Version) | field |
| `miningjobs` | queue in-memory + doc | `leaseOwner`, `leaseUntil`, `heartbeatAt` | field (worker) |
| `auditlogs` | ~30 action | + `PROJECT_MEMBER_*`, `ONBOARDING_APPROVE`, `DIAGRAM_CONFIRM`, `ORG_UNIT_*` | enum |

Tất cả additive → không cần downtime; dữ liệu cũ đọc được với default.

### 14.3 Database Diagram (cách trình bày lại cho report)
Tách Physical ERD theo bounded context, mỗi trang ≤ 12 collection: (a) Identity & Organization; (b) Repository, Mining & Snapshot; (c) Architecture (mapping, version, knowledge base, conformance); (d) Onboarding & Mentor; (e) Tasks & Integration; (f) Billing & AI credit; (g) Platform (settings, audit, notification, LLM models). Ghi rõ đây là **document store**: quan hệ là tham chiếu id (không FK), mảng nhúng vẽ như composition.

### 14.4 Migration & backward compatibility
- Script idempotent chạy khi khởi động (mẫu: `MongoUserRepository.migrateLegacyRoles`, `encryptLegacyTokens` trong `server.ts`).
- Feature flag cho mọi luồng mới (Org Admin, onboarding mở rộng, worker).
- Test hồi quy: toàn bộ test policy hiện có + test ma trận RBAC mới + `npm run rq1` trên bản đóng băng cho ra kết quả trùng `BE/rq1-results/recovery.csv`.
- Rollback: field mới optional → rollback code không làm hỏng dữ liệu.
