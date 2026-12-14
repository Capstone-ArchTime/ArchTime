# 03 — Organization & Enterprise Business Design

> As-Is (đã xác minh trên origin/Develop): `Organization` (name, description, createdBy, suspension) · `OrganizationMember` (role `owner|member`, status `invited|active`, unique `organizationId+userId`) · `Project.organizationId?` · `ProjectMember` (role `project-maintainer|developer-analyst`, status `invited|active`, unique `projectId+email`) · mời org bắt buộc đã có tài khoản (`OrganizationUseCases.ts:189`) · seat lock `seatlocks` khi mời · không có phòng ban/team.

## 1. Mô hình mục tiêu

```mermaid
flowchart TD
  PL[Platform] --> ORG[Organization]
  PL --> PW[Personal Workspace<br/>project không có organizationId]
  ORG --> OM[OrganizationMember<br/>owner / admin / member<br/>invited / active / suspended]
  ORG --> OU[OrgUnit<br/>type = department / team<br/>parentId?]
  OU --> OUM[OrgUnitMembership<br/>userId, isPrimary, roleInUnit?]
  ORG --> P[Project]
  P --> PT[ProjectTeam<br/>projectId + orgUnitId team<br/>defaultRole]
  P --> PM[ProjectMember<br/>role hiệu lực + grants[]]
  P --> R[Repository<br/>repoUrl, credentialId]
  P --> OA[OnboardingAssignment]
  ORG --> SUB[SpaceAccount org:<id><br/>plan, seats, segments]
```

## 2. So sánh phương án cấu trúc

| Tiêu chí | A. `Department` và `Team` là entity riêng | B. `OrgUnit` có `type` + `OrgUnitMembership` + `ProjectTeam` |
|---|---|---|
| Số collection mới | 4–5 (departments, teams, department_members, team_members, project_teams) | 3 (orgunits, orgunit_memberships, project_teams) |
| Business clarity | Cao: tên rõ ràng | Trung bình–cao nếu `type` là enum đóng (`department`, `team`) và rule theo type |
| Query complexity | Mỗi loại query riêng; "mọi đơn vị của user" phải union 2 bảng | Một query cho cây và membership; rule theo `type` |
| Performance | Tương đương (vài trăm–nghìn bản ghi/org) | Tương đương; index `{organizationId, type, parentId}` |
| Maintainability (1 main dev) | Gấp đôi API/use case/test | Một bộ CRUD + rule theo type |
| Migration cost | Không có dữ liệu cũ → như nhau | Như nhau |
| Mở rộng | Thêm loại đơn vị = thêm entity | Thêm giá trị enum (vd. "division", hoặc từ hội đồng nhắc chưa xác nhận) |
| Rủi ro | Trùng lặp code | Rule theo type bị bỏ sót → cần validate tập trung |

**Chọn B** (RECOMMENDED). Lý do quyết định: ít code hơn cho một main developer, khớp document store, và hấp thụ được thuật ngữ đơn vị chưa xác nhận ([council CF-18](../council-review-analysis/02-council-feedback-and-root-causes.md)). Rủi ro "rule theo type" được chặn bằng một hàm `assertUnitRules()` duy nhất và test.

### Ràng buộc theo type

| Rule | department | team |
|---|---|---|
| Parent cho phép | department hoặc không có | department hoặc không có (team không lồng team) |
| Độ sâu tối đa | 3 cấp | — |
| Gắn vào project (ProjectTeam) | **Không** | **Có** |
| Mang quyền project | Không | **Capstone: không** (chỉ nhóm/báo cáo). P2: qua grant được ghi vào ProjectMember (§4) |
| Người dùng thuộc nhiều đơn vị | Có (1 `isPrimary`) | Có |

## 3. Business rules (mã định danh)

### Organization & membership
| ID | Rule |
|---|---|
| BR-ORG-01 | Org luôn có ≥ 1 Owner `active`. Gỡ/hạ/tạm khóa Owner cuối cùng bị chặn (409 `LAST_OWNER`). *(đã có cho gỡ — mở rộng cho suspend)* |
| BR-ORG-02 | Chỉ Owner chuyển quyền sở hữu, thêm/gỡ Owner, và quản lý billing. |
| BR-ORG-03 | Org Admin: mời/gỡ/tạm khóa **Member** (không tác động Owner, Admin khác hay chính mình; lời mời của Admin luôn tạo role `member`), quản lý OrgUnit, tạo/lưu trữ project, gán PM **là người khác**, quản lý credential. Admin **không** cấp quyền nội dung project ([04 §3.1](04-rbac-and-access-control.md)). *(Sửa 13/12/2026, review cuối N-02.)* |
| BR-ORG-04 | Mời email chưa có tài khoản → tạo `User{status:'invited'}` không đăng nhập được, token kích hoạt 7 ngày (`ORG_INVITATION_TTL_DAYS`), giữ seat tới khi hết hạn. |
| BR-ORG-05 | Một user thuộc nhiều org; mỗi cặp (org, user) có đúng một membership. |
| BR-ORG-06 | `suspended`: không truy cập bất kỳ project nào của org, không nhận realtime event, **không chiếm seat**; dữ liệu và lịch sử giữ nguyên; kích hoạt lại cần seat trống. |
| BR-ORG-07 | Gỡ khỏi org (offboarding): thu hồi mọi ProjectMember trong org, OrgUnitMembership, agent token do họ tạo; giải phóng seat; **giữ** lịch sử onboarding, contribution, chat, audit (gắn userId, hiển thị "Former member"). |
| BR-ORG-08 | Project do người bị gỡ *sở hữu* (`Project.userId`) phải được chuyển **trước** khi gỡ (chặn với danh sách cần xử lý). Với project org, người nhận là **một Org Owner** (BR-ACC-09), không phải Admin; người nhận ≠ người thực hiện thao tác, trừ khi người thực hiện là Owner. |
| BR-ORG-09 | Org bị Platform Admin suspend: mọi project đóng (đã có RF-14). |

### Project & PM
| ID | Rule |
|---|---|
| BR-PRJ-01 | Project org có ≥ 1 PM active. Gỡ/hạ PM cuối cùng bị chặn (409 `LAST_PROJECT_MANAGER`) trừ khi project đang `archived`. |
| BR-PRJ-02 | Một user có **đúng một** ProjectMember mỗi project; vai trò hiệu lực = vai trò cao nhất trong các grant (§4). |
| BR-PRJ-03 | Chỉ thành viên org `active` mới được thêm vào project org (đã có `organizationGate`). |
| BR-PRJ-04 | Một user có thể là PM ở nhiều project và Member ở project khác (đã đúng ở mức dữ liệu). |
| BR-PRJ-05 | Archive project: chỉ đọc; hủy job đang chờ; dừng watcher; assignment đang mở chuyển `CANCELLED` (lý do `PROJECT_ARCHIVED`); dữ liệu giữ nguyên; unarchive khôi phục quyền ghi (assignment không tự mở lại). |
| BR-PRJ-06 | Project reassignment sang org khác: **không hỗ trợ** trong capstone (đã có transfer personal→org; giữ nguyên). |

### OrgUnit
| ID | Rule |
|---|---|
| BR-OU-01 | Tên đơn vị duy nhất trong cùng parent của một org. |
| BR-OU-02 | Giải thể department: các đơn vị con được chuyển lên parent của nó (hoặc gốc); membership của chính department bị xóa (soft delete, giữ lịch sử). Không ảnh hưởng quyền project. |
| BR-OU-03 | Xóa team: gỡ mọi ProjectTeam của team. *(Chỉ áp dụng khi bật team grant ở P2:)* thu hồi các grant nguồn team (§4); ProjectMember chỉ còn grant team đó bị xóa, trừ khi user là PM cuối cùng (BR-PRJ-01 → chặn thao tác, yêu cầu gán PM khác trước). |
| BR-OU-04 | Chuyển nhân viên (employee transfer) giữa đơn vị = gỡ membership cũ + thêm mới trong một thao tác; quyền project không đổi trong capstone (P2: grant team được tính lại). |
| BR-OU-05 | Chuyển team sang department khác chỉ đổi `parentId`; không đổi quyền project. |

## 4. Kế thừa quyền Team → Project: "grant có nguồn, ghi xuống"

> **Sửa đổi 13/12/2026: chuyển phần này sang P2 (Q-13, CONFIRMED BY PRODUCT OWNER).** Trong capstone, gắn team vào project (`ProjectTeam`) **chỉ dùng để nhóm, lọc và báo cáo**; **không sinh grant**. Quyền project chỉ cấp trực tiếp (`source:'direct'`), qua PM, Owner hoặc access request đã được duyệt ([04 §3.1](04-rbac-and-access-control.md#31-chống-leo-thang-đặc-quyền-recommended-sửa-đổi-13122026), BR-ACC-04/06). Lý do: (1) chi phí đảm bảo tính đúng đắn (reconcile, ghi giữa chừng, thu hồi đúng lúc) lớn hơn giá trị demo; (2) một Org Admin tự vào team đang gắn project sẽ thành đường leo thang gián tiếp. Thiết kế dưới đây được **giữ làm đặc tả cho P2**; cấu trúc `grants[]` vẫn giữ để nâng cấp sau không phải migration lại.

**Vấn đề:** cần (a) thêm team vào project thì thành viên có quyền, (b) rời team thì mất quyền đúng lúc, (c) một người có nhiều nguồn quyền, (d) không làm phức tạp `ProjectAccessPolicy` (điểm quyết định duy nhất, đã test kỹ).

**Quyết định:** quyền **không suy diễn lúc runtime** từ team. Mỗi nguồn cấp quyền được **ghi** thành một phần tử trong `ProjectMember.grants[]`; `ProjectMember.role` là giá trị tổng hợp (vai trò cao nhất). Policy tiếp tục đọc `ProjectMember.role/status` như hiện nay → **không đổi policy**.

```
ProjectMember {
  projectId, userId, email, name, status,
  role,                                  // hiệu lực = max(grants.role)
  grants: [
    { source: 'direct', role: 'project-maintainer', grantedBy, grantedAt },
    { source: 'team', orgUnitId: 'T-payments', role: 'developer-analyst', grantedBy, grantedAt }
  ]
}
```

| Câu hỏi | Trả lời |
|---|---|
| Membership có kế thừa từ Team sang Project? | **Có**, khi Admin/PM gắn team vào project (ProjectTeam). Mỗi thành viên team active nhận grant `source:'team'` với `ProjectTeam.defaultRole` (mặc định Member). |
| Thêm team vào project có tự cấp quyền? | Có, ngay trong cùng thao tác (một transaction ghi ProjectTeam + upsert ProjectMember). Thành viên mới vào team sau đó cũng nhận grant (hook ở `addUnitMember`). |
| Rời team thì sao? | Grant team đó bị xóa. Nếu không còn grant nào → ProjectMember bị xóa (mất quyền, ngắt realtime). Nếu còn grant direct → giữ với vai trò còn lại. |
| Direct vs inherited? | Hiển thị cả hai trên Team page ("Direct", "via Payments Team"). PM nâng vai trò = thêm grant direct `project-maintainer`. |
| Nhiều nguồn quyền? | Vai trò hiệu lực = cao nhất. Gỡ một nguồn không ảnh hưởng nguồn khác. |
| PM cuối cùng rời project? | Chặn (BR-PRJ-01) — kể cả khi việc rời là hệ quả gián tiếp (rời team) → thao tác rời team báo lỗi liệt kê project cần gán PM khác. |
| Owner cuối cùng rời org? | Chặn (BR-ORG-01); yêu cầu chuyển quyền sở hữu trước. |
| Lịch sử? | Assignment, attempt, contribution, audit **không xóa** khi mất quyền; chỉ đổi khả năng truy cập. Audit ghi `PROJECT_MEMBER_GRANT_ADD/REMOVE` kèm nguồn. |

**Đánh đổi:** dữ liệu trùng (grant được ghi thay vì suy ra) → cần job đối soát idempotent `reconcileTeamGrants(projectId)` chạy khi đổi ProjectTeam và chạy được thủ công. Đổi lại policy không đổi, đọc nhanh, test hiện có giữ nguyên.

## 5. Ma trận tình huống nghiệp vụ

| Tình huống | Xử lý |
|---|---|
| Nhân viên thuộc 1 hoặc nhiều phòng ban | Nhiều OrgUnitMembership `type=department`, đúng 1 `isPrimary` (dùng cho báo cáo) |
| Nhân viên ở nhiều team | Nhiều membership `type=team`; grant từ mọi team được gắn project |
| Team ở nhiều project / project có nhiều team | ProjectTeam n–n, unique `{projectId, orgUnitId}` |
| PM quản lý nhiều project; project có nhiều PM | ProjectMember role PM ở nhiều project; nhiều PM/project cho phép |
| PM ở A, Member ở B | Đã có; FE hiển thị badge vai trò theo project ([18](18-ui-ux-and-navigation.md)) |
| Đang onboarding ở C | OnboardingAssignment ở C, trạng thái ≠ terminal; không đổi quyền |
| Thuộc nhiều org | Nhiều OrganizationMember; context switcher chọn org/personal |
| Personal + Org cùng lúc | Project personal (không `organizationId`) và project org cùng xuất hiện trong switcher, nhóm theo "Personal" / tên org; billing tách space |
| Employee transfer | BR-OU-04 |
| Team transfer | BR-OU-05 |
| Project reassignment (đổi PM) | Admin thêm grant direct PM cho người mới rồi gỡ người cũ (BR-PRJ-01 bảo vệ) |
| Suspension | BR-ORG-06 |
| Resignation | BR-ORG-07, BR-ORG-08 |
| Ownership transfer org | Owner chỉ định Owner mới (phải là member active) → người cũ có thể hạ xuống Admin/Member |
| Project archive | BR-PRJ-05 |
| Department dissolution | BR-OU-02 |
| Team deletion | BR-OU-03 |
| Subscription hết hạn | Về Free: không gỡ ai; chặn mời mới khi số thành viên > giới hạn Free; AI credit theo Free ([05](05-subscription-and-billing.md)) |

## 6. Vòng đời tổ chức end-to-end

```mermaid
sequenceDiagram
  actor O as Org Owner
  actor A as Org Admin
  actor PM as Project Manager
  actor N as Newcomer
  participant AT as ArchTime
  O->>AT: Đăng ký tài khoản, tạo Organization (Free)
  O->>AT: Mua Team plan N seat (simulator khi demo)
  O->>AT: Đổi role một member thành Admin
  A->>AT: Tạo Department "Engineering", Team "Payments"
  A->>AT: Mời email nhân viên (chưa có tài khoản) → User invited, giữ seat
  AT-->>N: Email kích hoạt
  N->>AT: Đặt mật khẩu / GitHub → OrganizationMember active
  A->>AT: Thêm N vào Team "Payments"
  A->>AT: Tạo Project "ArchTime BE", gắn credential org
  A->>AT: Gán PM (người khác, BR-ACC-02) cho project
  PM->>AT: Suitability check → scan → mine theo tag
  A->>AT: Gắn Team "Payments" vào project (nhóm/báo cáo, không cấp quyền)
  PM->>AT: Thêm N làm Member project (grant direct)
  PM->>AT: Giao Onboarding Plan + task "Implement VNPay Refund"
  N->>AT: Học, làm quiz, nộp contribution (PR)
  PM->>AT: Review → Approve → First Accepted Contribution
  A->>AT: Theo dõi tiến độ theo team/department
  A->>AT: Offboarding khi nghỉ việc (BR-ORG-07)
```

Trạng thái thành viên org:

```mermaid
stateDiagram-v2
  [*] --> Invited: Admin mời (giữ seat)
  Invited --> Active: kích hoạt / chấp nhận
  Invited --> Expired: hết 7 ngày (nhả seat)
  Active --> Suspended: Admin tạm khóa (nhả seat)
  Suspended --> Active: kích hoạt lại (cần seat trống)
  Active --> Removed: offboarding
  Suspended --> Removed
  Removed --> [*]
```

## 7. Personal Workspace

| Khía cạnh | Personal | Organization |
|---|---|---|
| Chủ sở hữu | User | Organization |
| Billing | Personal Free / Pro | Org Free / Team (seat) |
| Thành viên project | Có (mời theo email, như hiện nay) | Có (grant direct; team grant là P2) |
| OrgUnit, Org Admin, onboarding review dashboard | Không | Có |
| Onboarding Plan | Có (PM = owner) — giữ để không phá tính năng hiện có | Có |
| Chuyển sang org | Có (transfer đã có) | — |

Ưu tiên phát triển: mọi tính năng mới **thiết kế cho org trước**; personal chỉ cần không bị vỡ.

## 8. Dữ liệu và API

Schema chi tiết: [16 §3](16-database-design.md). API: [17 §2](17-api-and-event-contracts.md). Quyền: [04](04-rbac-and-access-control.md).
