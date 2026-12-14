# 18 — UI/UX & Navigation

> Giữ hệ thiết kế hiện có trong `DESIGN.md`: nền "misty slate" tối, glass + pearl, font Montserrat, theme registry (Ember mặc định theo commit gần đây), antd 6 + Tailwind 4, i18n vi/en đã có. **Không** thiết kế lại giao diện; tài liệu này chỉ thêm và sắp xếp lại điều hướng cho các luồng mới. FE hiện không dùng React Query, và project được chọn qua query `?projectId=` với fallback `projects[0]`; điều hướng mới sẽ sửa fallback này (§2).

## 1. Kiến trúc thông tin

```mermaid
flowchart TB
  TOP[Top bar: Org switcher · Project switcher + badge role · Notifications · Account]
  TOP --> HOME[Home theo vai trò]
  TOP --> ORG[Organization]
  TOP --> PRJ[Project]
  ORG --> ORG1[Members & invitations]
  ORG --> ORG2[Projects & PM assignment]
  ORG --> ORG3[Credentials]
  ORG --> ORG4[Billing · chỉ Owner]
  ORG --> ORG5[Audit · Reports]
  ORG --> ORG6[Departments/Teams · tùy chọn 5 tuần]
  PRJ --> P1[Overview: metadata, mining status]
  PRJ --> P2[Architecture Explorer: Folder · Recovered · Designed · Task Focus]
  PRJ --> P3[Evolution: Versions · Compare · Change review]
  PRJ --> P4[Tasks: list · Task Detail · Schedule (E9) · My Tasks (E10b)]
  PRJ --> P5[Onboarding: Plans · Assignments · Review queue]
  PRJ --> P6[Mentor]
  PRJ --> P7[Manage: members · Jira · agent token · settings]
```

Menu và nút chỉ hiển thị theo `actions[]` mà `GET /api/me/context` trả về cho org/project **đang chọn** ([04 §5](04-rbac-and-access-control.md#5-frontend-visibility)). Frontend không tự suy luận quyền.

## 2. Đa project (CF-11, NF-03)

| Quy tắc | Thiết kế |
|---|---|
| Project hiện tại | Lấy từ URL `/projects/:projectId/...` (thay cho query `?projectId=`); bỏ fallback `projects[0]` khi URL có id không hợp lệ → trang "Không tìm thấy hoặc bạn không có quyền" |
| Switcher | Liệt kê project gần đây + mọi project theo org; mỗi dòng có **badge role** (Owner · PM · Member · Viewer · Admin-metadata) và cờ "Onboarding đang mở" |
| Mất quyền khi đang mở | 403/404 hoặc event `ACCESS_REVOKED` → xóa cache project đó, toast, chuyển về switcher |
| Cùng lúc 2–3 project | Mỗi tab trình duyệt độc lập theo URL; SSE một kết nối với danh sách project của các tab đang mở |

## 3. Home theo vai trò

| Vai trò | Nội dung chính |
|---|---|
| Org Owner/Admin | Thành viên mới/đang mời, project chưa có PM, seat, tiến độ onboarding tổng hợp (không có nội dung kỹ thuật) |
| PM | Review queue (contribution chờ duyệt, kèm "đang chờ X giờ"), assignment quá hạn, mining job, (E9) thời gian dự án + task critical |
| Member/Newcomer | Assignment đang mở → step tiếp theo; task được giao; (E10b) My Tasks |

## 4. Màn hình chính

| Màn hình | Route | Mục tiêu | Thành phần | Quyền |
|---|---|---|---|---|
| Members & invitations | `/orgs/:orgId/members` | Quản lý nhân sự | bảng member (role, trạng thái), mời theo email, suspend/reactivate; Admin không thấy nút với Owner/Admin/chính mình | `org:members` |
| Project & PM | `/orgs/:orgId/projects` | Tạo project, gán PM | chọn Org Owner làm chủ sở hữu (BR-ACC-09) và PM (Admin không chọn được chính mình); Admin không thấy nút vào nội dung project | `org:projects` |
| **Architecture Explorer** | `/projects/:id/architecture` | Hiểu kiến trúc | **header bắt buộc**: lens · commit · version · method · mapping revision · nhãn "Recovered (suy luận)" hay "Designed (PM xác nhận)"; lens Folder là mặc định khi coverage < 40 %; inspector (file đại diện, dependency có bằng chứng import, commit gần đây); drill-down | `read` |
| Task Focus | `/projects/:id/architecture?focus=task:<taskId>` | Từ task tới component trong ≤ 2 thao tác | component đã xác nhận + hàng xóm bậc 1, version ghim, "Start here" | `read` |
| Versions & Compare | `/projects/:id/evolution` | So sánh 2 version | chọn version theo tag; khác biệt component; nhãn độ chắc chắn; evidence commit | `read` |
| Task list | `/projects/:id/tasks` | Quản lý task | badge **Native/Jira**; trường do Jira sở hữu bị khóa kèm "Managed in Jira"; (E9) cột ES/EF/float, task critical tô đỏ, cảnh báo "No estimate", "Không tính giới hạn người làm" | `read`/`write` |
| Task Detail | `/projects/:id/tasks/:taskId` | Bắt đầu đúng chỗ | [14 §6](14-task-driven-architecture-onboarding.md#6-màn-hình) | `read` |
| Plan builder | `/projects/:id/onboarding/plans/:planId` | Soạn và publish | nháp vs version đã publish; "Publish v4" có cảnh báo "3 assignment đang dùng v3 sẽ không đổi" | `write` |
| Learner | `/projects/:id/onboarding/assignments/:aid` | Học theo version ghim | banner "Bạn đang học phiên bản v3"; step khóa theo prerequisite | own |
| Review queue | `/projects/:id/onboarding/review` | Duyệt | round hiện tại + lịch sử round, PR state, component dự kiến vs thực tế, thời gian chờ | `admin`/reviewer |
| Migrate assignment | dialog | Chuyển version | preview: giữ / mới / bỏ / quiz phải làm lại → Xác nhận | `admin` |
| Schedule (E9) | `/projects/:id/tasks/schedule` | Critical path | bảng + danh sách dependency; thêm/xóa dependency với lỗi chu trình hiển thị chuỗi `T1 → T2 → T4 → T5 → T1`; task cancelled hiện "dependency tạm ngưng" | `read`/`write` |
| My Tasks (E10b) | `/projects/:id/my-tasks` | Việc của tôi | Critical, Blockers (kèm người phụ trách), Waiting for me, Suggested next | `read` |

## 5. Trạng thái giao diện bắt buộc
Mỗi màn hình có: loading skeleton · empty state có hành động tiếp theo (ví dụ "Chưa mine: Chạy suitability check") · lỗi mạng có nút thử lại · 403 "Bạn cần quyền X, liên hệ PM" · 404 trung tính · conflict 409 hiện **bản hiện tại** và nút "Áp dụng lại thay đổi của tôi" · `GRAPH_BUSY` tự thử lại 1 lần.

## 6. Thuật ngữ trên UI (CF-01, NF-01)
"Project Manager" (không dùng "Project Maintainer"), "Platform Admin", "Project" (không dùng "Workspace" theo nghĩa project), "Onboarding Plan" (không dùng "Learning Path"), "Recovered architecture" / "Designed architecture", "Critical path (ước tính, không giới hạn nguồn lực)".

## 7. Khả năng tiếp cận & hiệu năng
- Đồ thị kiến trúc có **danh sách thay thế** (bảng component + dependency) cho trình đọc màn hình; mọi thao tác đều dùng được bằng bàn phím.
- FE-PERF-01: render ≤ 300 node / ≤ 1.000 cạnh dưới 1 s trên laptop của nhóm, đo bằng `performance.now()` quanh layout + paint. Repo lớn hơn → bắt buộc aggregation (nhóm theo thư mục cấp 1) + drill-down. **Chưa có số đo**; đây là tiêu chí chấp nhận ([21](21-testing-strategy.md)).
