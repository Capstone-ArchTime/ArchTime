# 04 — RBAC & Access Control

> Nguyên tắc: (1) **mọi** quyết định ở backend, qua hai điểm quyết định: `ProjectAccessPolicy` (đã có) và `OrganizationAccessPolicy` (mới, cùng mẫu); (2) frontend chỉ ẩn/hiện dựa trên `actions` server trả về, không tự suy luận; (3) project ngoài quyền trả **404** (N-05, giữ nguyên), có quyền nhưng thiếu action trả **403**; (4) mỗi ô "—" trong ma trận có ít nhất một negative test.

## 1. Vai trò

| Tầng | Vai trò | Id kỹ thuật | Trạng thái |
|---|---|---|---|
| Platform | Platform Admin | `system-administrator` (nhãn mới) | Có |
| Platform | Authenticated User | `developer-analyst` system role (nhãn "User") | Có |
| Org | Organization Owner | `owner` | Có |
| Org | Organization Admin | `admin` | **Mới** |
| Org | Organization Member | `member` | Có |
| Project | Project Manager | `project-maintainer` (nhãn "Project Manager") | Có |
| Project | Project Member | `developer-analyst` (nhãn "Member") | Có |
| Project | Viewer | ngầm định (project personal public) | Có |
| Project | Project Owner | `Project.userId`: người tạo với project cá nhân; **một Org Owner** với project org (BR-ACC-09) | Có (đổi cho project org) |
| Máy | AI Coding Agent | agent token (read-only, 1 project) | Có |
| Trạng thái | Newcomer | `OnboardingAssignment.status` ∈ {ASSIGNED, IN_PROGRESS, PENDING_REVIEW, CHANGES_REQUESTED} | **Mới (trạng thái, không phải role)** |

### Có cần Mentor, Team Leader, Developer riêng?
| Đề xuất | Kết luận | Lý do |
|---|---|---|
| Mentor | **Không phải role**; là thuộc tính `reviewerId` trên Plan/Assignment | Mentor chỉ cần quyền review assignment cụ thể; người được chỉ định phải là PM hoặc Member của project. Nếu là Member, họ được action `review` **chỉ trên assignment đó** (kiểm tra theo resource). |
| Team Leader | **Không** trong capstone | Team không mang quyền quản trị; quyền quản trị thuộc PM/Admin. Có thể thêm `roleInUnit:'lead'` chỉ để hiển thị. |
| Developer | **Không** | Trùng Project Member. |

## 2. Điểm quyết định và tập action

### 2.1 Project actions (mở rộng `ProjectAccessPolicy`)

| Action | Ý nghĩa | Thay đổi |
|---|---|---|
| `metadata` | Tên, trạng thái, tiến độ mining | — |
| `read` | Nội dung kỹ thuật: snapshot, map, evidence, ADR, mentor, task, plan đã publish | — |
| `propose` | Đề xuất thay đổi kiến trúc, nộp contribution | — |
| `write` | Scan/mine, diagram, rules, ADR, plan, task, dependency | — |
| `members` | Quản lý thành viên, lời mời, team gắn project | **Mới** (tách khỏi `admin`) |
| `admin` | Duyệt approval request, review onboarding | — |
| `owner` | Xóa/archive project | — |

| Access role | Tập action |
|---|---|
| `owner` (`Project.userId`, BR-ACC-09) | tất cả |
| `organization-owner` | tất cả *(giữ hành vi hiện tại; xem Q-02)* |
| **`organization-admin`** (mới, không là member project) | `metadata`. Gán PM (người khác) đi qua `org:projects`, **không** qua quyền `members` của project (§3.1, sửa theo review cuối N-02) |
| `project-maintainer` (PM) | `metadata`, `read`, `propose`, `write`, `members`, `admin` |
| `developer-analyst` (Member) | `metadata`, `read`, `propose` |
| `viewer` | `metadata`, `read` |
| `system-administrator` — project org | `metadata` |
| `system-administrator` — project personal | hiện tại MAINTAINER → **`metadata`** (Q-03, CONFIRMED BY PRODUCT OWNER) |

Nếu một Org Admin cũng là ProjectMember **được cấp hợp lệ** (§3.1), áp dụng **hợp** của hai tập (ví dụ Admin + PM = PM + members).

### 2.2 Organization actions (mới: `OrganizationAccessPolicy`)

| Action | Owner | Admin | Member |
|---|---|---|---|
| `org:read` (tên, danh sách thành viên cơ bản) | ✓ | ✓ | ✓ |
| `org:members` (mời, tạm khóa, gỡ thành viên) | ✓ | ✓ (chỉ với **Member**; không tác động Owner, Admin khác hay chính mình) | — |
| `org:roles` (gán/gỡ role Admin) | ✓ | — | — |
| `org:units` (department/team CRUD, gán người) | ✓ | ✓ | — |
| `org:projects` (tạo/archive project org, gán PM **là người khác**, gắn team để nhóm/báo cáo) | ✓ | ✓ | — |
| `org:credentials` (CRUD credential repo) | ✓ | ✓ | — |
| `org:billing` (mua gói, seat, top-up, lịch sử thanh toán) | ✓ | — | — |
| `org:owner` (chuyển sở hữu, thêm/gỡ Owner, xóa org) | ✓ | — | — |
| `org:audit` (audit log của org) | ✓ | ✓ | — |
| `org:reports` (tiến độ onboarding, AI cost tổng hợp) | ✓ | ✓ | — |

Kiểm tra: `OrganizationAccessPolicy.require(orgId, user, action)` thay cho `requireOwner()` rải rác trong `OrganizationUseCases`. Org bị suspend: mọi action trừ `org:read` của Owner trả 403 (giữ RF-14).

## 3. Các câu hỏi phân quyền then chốt

| Câu hỏi | Khuyến nghị | Cơ sở |
|---|---|---|
| Org Admin có đọc source code/nội dung kỹ thuật mọi project? | **Không.** Admin chỉ có `metadata` trên project; gán PM (người khác) đi qua `org:projects`, Admin **không** có quyền `members` của project và **không được tự cấp** quyền nội dung (BR-ACC-09/10). Muốn đọc thì gửi **access request** và phải được **người duyệt độc lập** (Org Owner, hoặc PM hiện tại của project, khác người yêu cầu) chấp thuận (§3.1). | Least privilege. Audit chỉ truy vết được sau sự việc, không ngăn được truy cập, nên "tự cấp có audit" là chưa đủ (review độc lập 13/12). **Đã đổi khuyến nghị Q-02**, chờ PO xác nhận. |
| Org Owner có mặc định xem nội dung kỹ thuật? | **Có** (giữ hành vi hiện tại `organization-owner` = tất cả) | Owner là người chịu trách nhiệm hợp đồng; đổi hành vi này phá test và luồng hiện có. |
| Platform Admin truy cập dữ liệu riêng tư khách hàng? | **Không.** Project org: chỉ metadata (đã có). Project personal: hạ từ MAINTAINER xuống metadata (code hiện tại: `ProjectAccessPolicy.ts:68` trả `MAINTAINER` cho project không thuộc org). Đây là **điều kiện bắt buộc trước khi tuyên bố cô lập dữ liệu khách hàng**. Hỗ trợ kỹ thuật cần dữ liệu → Future Work "support access có đồng ý của owner, có thời hạn, có audit". | Định vị B2B; privacy. Q-03. |
| PM dùng repository credentials đến mức nào? | PM **chọn** credential org cho project mình quản lý (`write`); **không bao giờ** xem token (token mã hóa, chỉ hiện 4 ký tự cuối — đã có). PM không tạo/xóa credential org. | Giảm rò rỉ; credential thuộc org. |
| Newcomer yêu cầu mining/refresh? | **Không chạy được** (cần `write`). Có nút "Ask PM to refresh" → notification cho PM (dùng `propose`, P2). | Mining tốn tài nguyên và credit. |
| Source code navigation? | ArchTime **không phục vụ nội dung file**; chỉ tạo deep link tới Git host tại commit SHA (`<repo>/blob/<sha>/<path>`). Quyền xem mã do Git host quyết định. | ArchTime không thành kho mã thứ hai; khớp CF-05 "không quản lý quyền GitHub". |

### 3.1 Chống leo thang đặc quyền (RECOMMENDED, sửa đổi 13/12/2026)

**Nguyên tắc tách quyền:** quyền **quản trị tổ chức** (`org:*`: con người, cơ cấu, credential, billing, báo cáo tổng hợp) và quyền **nội dung kỹ thuật của project** (`read`, `propose`, `write`, `admin`) là hai miền riêng. Không có đường nào đi từ miền thứ nhất sang miền thứ hai mà chỉ cần **một** người tự quyết, trừ Org Owner (người chịu trách nhiệm hợp đồng, đã có toàn quyền, Q-02).

| ID | Quy tắc | Đường leo thang bị chặn |
|---|---|---|
| BR-ACC-01 | **Không ai tự tạo hoặc nâng grant cho chính mình** trên project mà mình chưa có `members` hợp lệ. Lệnh `POST/PATCH /projects/:id/members` với `userId = actor` từ Org Admin → 403 `SELF_GRANT_FORBIDDEN` | Tự thêm mình làm member |
| BR-ACC-02 | Org Admin **không tự bổ nhiệm mình làm PM**: `org:projects` chỉ gán PM là người khác; khi tạo project, Admin phải chọn PM ≠ chính mình (hoặc để Owner gán) | Tự bổ nhiệm PM |
| BR-ACC-03 | *(P1 — không có trong gói 4 tuần, Q-14; trong 4T chỉ Owner/PM khác người được thêm mới thêm member)* **Access request:** Admin (hoặc bất kỳ thành viên org nào) xin quyền project bằng `POST /projects/:id/access-requests {role, reason, until?}`. Người duyệt độc lập: Org Owner, hoặc PM hiện tại của project, và người duyệt ≠ người yêu cầu. Khi được duyệt thì tạo grant `source:'direct', grantedBy: approver, approvalRequestId`. Request hết hạn sau 7 ngày | Cấp quyền không có người duyệt |
| BR-ACC-04 | **Team không mang quyền trong capstone:** gắn team vào project chỉ dùng để nhóm, lọc và báo cáo; **không** sinh grant. Vì vậy Admin tự thêm mình vào team cũng không có thêm quyền project nào. Tự động cấp quyền theo team là **P2**; khi bật, việc thay đổi team của chính mình trên team đang gắn project phải qua BR-ACC-03 | Leo thang qua team |
| BR-ACC-05 | Org Admin chỉ quản lý **Member**. Gán/gỡ Admin, chuyển Owner: chỉ Owner (`org:roles`, `org:owner`). Không ai đổi role org của chính mình | Leo thang qua đổi role |
| BR-ACC-06 | Grant chỉ có `source: 'direct'` trong capstone (bảng `grants[]` giữ cấu trúc để mở rộng). Policy luôn đọc grant **tại thời điểm request** (không cache quá thời gian sống của request) | Thao túng quyền kế thừa; quyền còn sót sau khi thu hồi |
| BR-ACC-07 | **Thu hồi có hiệu lực ngay:** xóa grant → request tiếp theo trả 404/403; SSE kiểm tra lại quyền ở mỗi lần publish và gửi `ACCESS_REVOKED`; assignment mở chuyển `CANCELLED (ACCESS_REVOKED)` | Truy cập sau khi bị gỡ |
| BR-ACC-08 | **Truy cập ngoại lệ (break-glass):** Owner cấp cho Admin quyền tạm thời (`until` ≤ 7 ngày, `reason` bắt buộc). PM của project nhận notification; khi hết hạn, job tự gỡ grant. Audit `PROJECT_ACCESS_EXCEPTION_GRANT/EXPIRE` | Quyền ngoại lệ vô thời hạn |
| BR-ACC-09 | **Người tạo ≠ chủ sở hữu kỹ thuật (project org):** `Project.createdBy` = người thực hiện (audit); `Project.userId` = **một Org Owner** (Owner tự tạo thì là chính họ; Admin tạo thì là Owner do Admin chọn trong danh sách Owner đang active). Khi actor không phải Owner, **không** tự thêm actor làm MAINTAINER (khác `RegisterProjectUseCase.ts:98–109` hiện tại). Tạo project + grant PM đầu tiên trong **một transaction** | Admin tạo project rồi nhận `EVERYTHING` qua `project.userId` (`ProjectAccessPolicy.ts:79–91`) |
| BR-ACC-10 | **Tách ba thao tác:** `manageOrganizationMembers` (`org:members`, chỉ Member), `assignProjectManager` (`org:projects`, PM ≠ actor), `grantProjectContent` (project `members`: chỉ `owner`/Org Owner/PM, beneficiary ≠ actor). Lời mời do Admin tạo **bỏ qua** `role` trong payload, luôn là `member`; `role: admin` từ Admin → 403. Kích hoạt lời mời kiểm tra lại trạng thái `invited` và seat | Lời mời mang role đặc quyền; dùng quyền nhân sự để cấp quyền nội dung |
| BR-ACC-11 | Chuyển `Project.userId` (offboarding, BR-ORG-08) hoặc chuyển project cá nhân vào org (giữ điều kiện hiện có: cần cả chủ project cá nhân và Org Owner, `TransferProjectUseCase.ts:49–54`): người nhận ≠ actor trừ khi actor là Org Owner | Tự chuyển quyền sở hữu cho mình |

Audit cho các quy tắc trên: `PROJECT_ACCESS_REQUEST_CREATE/APPROVE/REJECT/EXPIRE`, `PROJECT_MEMBER_GRANT_ADD/REMOVE` (kèm `approvalRequestId`), `PROJECT_ACCESS_EXCEPTION_GRANT/EXPIRE`. Mọi bản ghi lưu actor, subject, role, lý do, người duyệt.

### Kiểm tra theo phạm vi

| Kiểm tra theo **Organization** | Kiểm tra theo **Project** | Phụ thuộc **trạng thái onboarding** / resource |
|---|---|---|
| Thành viên, OrgUnit, credential, billing, audit org, báo cáo tổng hợp, tạo project org, gán PM, suspend | Mọi nội dung kỹ thuật, mining, diagram, compare, plan, task, dependency, mentor, agent token, Jira | Xem/làm assignment của mình; nộp attempt (chỉ khi assignment mở và step không khóa bởi prerequisite); đáp án quiz chỉ trả khi đã đạt/hết lượt; mentor chế độ bảo vệ khi có assessment đang mở; reviewer không được tự duyệt assignment của chính mình |

## 4. Ma trận chi tiết theo resource

Ký hiệu: C tạo · R đọc · U sửa · D xóa · A duyệt · X thực thi · ✓ toàn quyền · own = của chính mình · — không có quyền. Cột: **PA** Platform Admin · **OO** Org Owner · **OA** Org Admin (không là member project) · **OM** Org Member (không là member project) · **PM** · **MB** Project Member · **NC** Newcomer (= MB có assignment mở) · **V** Viewer · **AG** Agent.

| Resource | PA | OO | OA | OM | PM | MB | NC | V | AG | Backend enforcement |
|---|---|---|---|---|---|---|---|---|---|---|
| Organization (hồ sơ) | R (meta), suspend | ✓ | R/U (tên, mô tả) | R | R | R | R | — | — | `OrganizationAccessPolicy` |
| Department / Team | — | ✓ | ✓ | R | R | R | R | — | — | `org:units` |
| Employee (OrganizationMember) | R (meta) | ✓ | C/R/U/suspend/D (≠ Owner) | R (danh bạ) | R | R | R | — | — | `org:members` + BR-ORG-01/03 |
| Project | R meta | ✓ | C, archive, R meta | — | R/U | R | R | R | R | `org:projects` / `owner` |
| Project membership | — | ✓ | **Không** cấp quyền nội dung; chỉ gán/đổi PM là người khác qua `org:projects` (BR-ACC-02) | — | ✓ (không tự nâng) | R | R | — | — | `members` (Owner/PM) + BR-PRJ-01 + BR-ACC-01..03 |
| Access request | — | A | C (cho mình) | C (cho mình) | A (≠ người yêu cầu) | C | C | — | — | BR-ACC-03 |
| Repository (URL, credential chọn) | — | ✓ | C/U | — | U (chọn credential) | R (URL) | R | R | — | `write`, `org:credentials` |
| Credential org | — | ✓ | ✓ | — | dùng | — | — | — | — | `org:credentials` |
| Mining Job | R/cancel (vận hành) | X | — | — | X/cancel | R tiến độ | R | R | — | `write` |
| Architecture Snapshot / Recovered | — (org) | R | — | — | R | R | R | R | R | `read` |
| Designed Architecture | — | ✓ | — | — | C/U/publish | R + đề xuất | R | R | R | `write` / `propose` |
| Architecture Comparison / Change review | — | R/A | — | — | R/A | R | R | R | R | `read` / `admin` |
| Onboarding Plan | — | ✓ | R (tiến độ tổng hợp) | — | ✓ | R (plan được giao) | R (own) | — | — | `write`; learner: own assignment |
| Learning Content (step DOCUMENT…) | — | ✓ | — | — | ✓ | R | R | — | — | `write` / own |
| Quiz / Assessment | — | ✓ | — | — | C/U, R kết quả | làm (own) | làm (own) | — | — | đáp án: chỉ PM; learner nhận key sau khi đạt/hết lượt |
| Onboarding Assignment & review | — | ✓ | R (tổng hợp) | — | C/A | own | own, submit | — | — | `admin` hoặc `reviewerId`; cấm tự duyệt |
| Sprint | — | ✓ | — | — | ✓ | R | R | R | R | `write` / `read` |
| Task | — | ✓ | — | — | ✓ | R; U trạng thái/remaining task được giao | như MB | R | R | `write`; assignee-update rule |
| Task Dependency | — | ✓ | — | — | ✓ | R | R | R | R | `write` + cycle check |
| Contribution submission | — | R/A | — | — | R/A | own | own | — | — | `propose` (own) / `admin` |
| AI Mentor | — | ✓ | — | — | ✓ | ✓ | ✓ (protect mode) | nếu `allowChat` | — | `read` + credit |
| AI Credits (xem số dư) | R (toàn hệ thống) | R | R | — | R (project) | — | — | — | — | `org:reports` |
| Billing / Subscription | catalog CRUD | ✓ | — | — | — | — | — | — | — | `org:billing`; PA: `admin` routes |
| Reports (onboarding, evolution) | — | ✓ | ✓ (org) | — | ✓ (project) | own | own | — | — | `org:reports` / `read` |
| Audit logs | R (toàn hệ thống) | R (org) | R (org) | — | — | — | — | — | — | `org:audit`; PA admin |
| Agent token | — | ✓ | — | — | C/R/D | — | — | — | dùng | `write` |
| Jira connection | — | ✓ | — | — | ✓ | R trạng thái | R | — | — | `write` |

## 5. Frontend visibility

- API `GET /api/me/context` (mới, gộp từ `readableProjects` + memberships org) trả `{ organizations:[{id, role, actions[]}], projects:[{id, organizationId, role, actions[], onboarding:{openAssignments}}] }`.
- Menu và nút hiển thị theo `actions` của project/org **đang chọn**. Ví dụ: menu "Manage" chỉ khi project có `write`; tab "Billing" chỉ khi org có `org:billing`.
- Khi server trả 403/404 cho một project đang mở (bị gỡ quyền), FE xóa cache project đó và chuyển về switcher ([07 §5](07-architecture-visualization-design.md#5-multi-project-visualization)).

## 6. Negative test cases (bắt buộc, chạy tự động)

| ID | Kịch bản | Kỳ vọng |
|---|---|---|
| RB-N01 | Org Admin gọi `POST /billing/orders` cho org | 403 |
| RB-N02 | Org Admin hạ/gỡ/tạm khóa Owner | 403 |
| RB-N03 | Org Admin (không là member) đọc `/projects/:id/snapshots` | 403 (có metadata, thiếu `read`) |
| RB-N04 | Org Member không là member project mở project org | 404 |
| RB-N05 | Member gọi scan/mine | 403 |
| RB-N06 | Member gọi `POST /projects/:id/members` | 403 |
| RB-N07 | Newcomer GET plan/step trước khi đạt → không có `correctIndex`, `explanation` | trường không tồn tại trong JSON |
| RB-N08 | Newcomer nộp attempt vượt `maxAttempts` | 409 `ATTEMPTS_EXHAUSTED` |
| RB-N09 | Reviewer duyệt assignment của chính mình | 403 `SELF_REVIEW` |
| RB-N10 | User bị gỡ khỏi project vẫn giữ kết nối SSE | không nhận event mới; nhận `ACCESS_REVOKED` |
| RB-N11 | Platform Admin đọc nội dung project org | 403 (đã có) |
| RB-N12 | Platform Admin đọc nội dung project personal private (Q-03 đã chốt) | 403 |
| RB-N13 | Gỡ PM cuối cùng / rời team làm mất PM cuối cùng | 409 `LAST_PROJECT_MANAGER` |
| RB-N14 | Gỡ Owner cuối cùng | 409 `LAST_OWNER` |
| RB-N15 | Thành viên org bị suspend gọi bất kỳ API project | 404/403, SSE đóng |
| RB-N16 | Agent token gọi endpoint ghi | 401/403 |
| RB-N17 | Thêm role không hợp lệ (K17) | 400 `VALIDATION_ERROR` |
| RB-N18 | Gửi `projectId` của org khác trong subscription SSE | bị loại khỏi subscription, không lỗi lộ thông tin |
| RB-N19 | PM đọc token credential | không có endpoint trả token (kiểm tra JSON không chứa trường token) |
| RB-N20 | Member sửa task không được giao cho mình | 403 |
| RB-N21 | Org Admin `POST /projects/:id/members {userId: self}` | 403 `SELF_GRANT_FORBIDDEN` |
| RB-N22 | Org Admin tạo project org với PM = chính mình / đổi PM thành chính mình | 403 `SELF_GRANT_FORBIDDEN` |
| RB-N23 | Org Admin tự thêm mình vào team đang gắn project, rồi đọc snapshot | 403 (team không sinh grant) |
| RB-N24 | Org Admin tự đổi role org của mình / nâng Member khác thành Admin | 403 |
| RB-N25 | Người yêu cầu tự duyệt access request của mình | 403 `SELF_APPROVAL` |
| RB-N26 | Grant ngoại lệ quá `until` | request kế tiếp 403/404; audit `…_EXPIRE` |
| RB-N27 | Assignee sửa `status` của task Jira | 409 `FIELD_OWNED_BY_JIRA` |
| RB-N28 | Org Admin tạo project org rồi **ngay lập tức** đọc `/projects/:id/snapshots` (trước mọi thao tác tự cấp quyền) | 403; `projectmembers` không có actor; `Project.userId` là Org Owner |
| RB-N29 | Org Admin mời với `role: admin` | 403; lời mời không được tạo |
| RB-N30 | Org Admin chuyển project của người bị offboard cho chính mình | 403 |

**Phạm vi gói 4 tuần:** RB-N23 (team), RB-N25 (access request), RB-N26 (grant ngoại lệ) thuộc tính năng P1/P2, **không** chạy trong 4T. Bộ 4T gồm **27 case**: RB-N01…N22, N24, N27…N30.

Test thực hiện dạng **table-driven** trên `ProjectAccessPolicy`/`OrganizationAccessPolicy` (unit) + một tập API test cho các ô nhạy cảm ([21](21-testing-strategy.md)).
