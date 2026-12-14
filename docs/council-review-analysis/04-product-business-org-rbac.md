# 04 — Tầm nhìn sản phẩm, mô hình kinh doanh, mô hình tổ chức và RBAC (mục 6, 7, 8)

> Toàn bộ file này là **[ĐỀ XUẤT]**, dựa trên hiện trạng ở `01-as-is-audit.md`.

## 6. Tầm nhìn sản phẩm đề xuất

**Một câu:** *ArchTime giúp đội phần mềm trong doanh nghiệp hiểu kiến trúc thực của từng codebase và cách nó thay đổi theo thời gian — có bằng chứng từ Git — để PM onboard người mới nhanh và giữ kiến trúc không trôi.*

**Người dùng mục tiêu:** công ty phần mềm/outsourcing 20–500 kỹ sư, nhiều project, luân chuyển người thường xuyên (đặc thù outsourcing VN).

**Ba trụ giá trị (giữ nguyên lõi, đổi cách kể):**
1. **Understand** — Folder view (thật) + Recovered component view (suy luận, có confidence) + Evolution theo phiên bản.
2. **Govern** — Intended architecture (diagram PM xác nhận, có template) + conformance/drift + ADR.
3. **Onboard** — Onboarding Plan theo project (doc, checklist, component, ADR, commit, quiz, task) + AI Mentor có trích dẫn.

**Không làm (non-goals, ghi vào R1 §5.3):** quản lý quyền Git, sprint planning/CPM, LMS (khóa học/chứng chỉ), trình vẽ diagram tổng quát, static analysis mức mã (để SonarQube).

**Định vị nghiên cứu ↔ sản phẩm:** engine nghiên cứu (reconstruction + grounding, đã đánh giá ở bản đóng băng) là "động cơ"; sản phẩm là ứng dụng doanh nghiệp xây trên động cơ đó.

## 7. Mô hình kinh doanh đề xuất

| Thành phần | Đề xuất | Hiện trạng có sẵn |
|---|---|---|
| Khách hàng trả tiền | Organization (Org Owner/billing admin) | `space.kind = organization`, Team plan |
| Đơn vị tính | **Seat** = thành viên org active (gồm cả lời mời đang giữ seat) | `effectiveSeats`, `reserveSeat` |
| AI | **Credit** kèm seat (1.500/seat/tháng) + top-up | `creditsPerSeat`, `topup` |
| Free tier | Org Free: giới hạn thành viên + credit | `organizationFree` |
| Cá nhân | Personal Free/Pro (giữ cho sinh viên, freelancer) | `personalFree`, `pro` |
| Gia hạn | Trả trước, không auto-renew (phù hợp cổng VN) | đã có |
| Cổng | payOS (LIVE), MoMo/VNPay (sandbox, Needs Confirmation), simulator cho demo | `gateways.ts` |
| Mở rộng sau (Future) | Hóa đơn VAT, gói Enterprise (SSO, giới hạn credit theo project), on-prem | — |

Business case: chi phí biến đổi chính là LLM → credit tách khỏi seat là đúng; seat phản ánh giá trị onboarding (theo người). Doanh thu ước tính **[UNKNOWN]** — không có dữ liệu thị trường trong repo; không đưa con số.

## 8. Mô hình tổ chức và ma trận RBAC

### 8.1 Phân cấp

```mermaid
flowchart TD
  P[Platform - ArchTime SaaS] --> O[Organization]
  O --> U1[OrgUnit - tùy chọn, cây, type tự do]
  U1 --> U2[OrgUnit con]
  O --> PR1[Project]
  U2 --> PR2[Project]
  PR1 --> M1[ProjectMember: PM / Member]
  PR1 --> OP[Onboarding Plan -> Assignment]
  O --> OM[OrgMember: Owner / Admin / Member]
```

- OrgUnit **không** mang quyền ở P1 (chỉ nhóm, lọc, báo cáo tiến độ onboarding theo đơn vị). Phân quyền theo OrgUnit (vd. "Unit Manager") = Future Work.
- Tên đơn vị ("phòng", "bộ phận", "BU", hay từ "bowl/bown" hội đồng nhắc) **chưa xác nhận** → `OrgUnit.type` là chuỗi tự do + nhãn cấu hình theo org.

### 8.2 Actors và vai trò

| Tầng | Vai trò | Id đề xuất | Id hiện có | Ghi chú |
|---|---|---|---|---|
| Platform | Platform Admin | `system-administrator` (nhãn mới "Platform Admin") | có | Không đọc nội dung project org |
| Platform | User | `developer-analyst` (nhãn "User") | có | Mọi tài khoản thường |
| Org | Owner | `owner` | có | Hợp đồng + billing + toàn quyền org |
| Org | **Admin** | `admin` | **mới** | Nhân sự, OrgUnit, project, gán PM; không billing (trừ khi Owner cấp) |
| Org | Member | `member` | có | |
| Project | Owner (người tạo) | `userId` trên Project | có | Với project org: tương đương PM + xóa |
| Project | **Project Manager** | `project-maintainer` (nhãn mới) | có | |
| Project | Member | `developer-analyst` (nhãn "Member") | có | |
| Project | Newcomer | *(trạng thái)* `OnboardingAssignment.status ≠ approved` | — | Không phải role |
| Project | Viewer | ngầm định | có | Chỉ personal public project |
| Machine | AI Coding Agent | agent token | có | Read-only 1 project |

### 8.3 Ma trận RBAC (C = create, R = read, U = update, D = delete, A = approve; ✓ = có; — = không; (own) = của mình)

| Chức năng | Platform Admin | Org Owner | Org Admin | PM | Member | Newcomer (Member đang onboard) | Viewer | Agent |
|---|---|---|---|---|---|---|---|---|
| Quản lý model AI, gói giá, suspend org | CRUD | — | — | — | — | — | — | — |
| Xem danh sách org/metadata project | R | R (org mình) | R | — | — | — | — | — |
| Nội dung project org (map, chat, ADR) | — | R/U (như PM) | R (như PM, cấu hình) | R/U | R | R | — | R (context) |
| Tạo/sửa org, chuyển Owner | — | CRU | — | — | — | — | — | — |
| Billing: mua gói, seat, credit | — | ✓ | ✓ nếu được cấp | — | — | — | — | — |
| Mời nhân viên vào org (kể cả chưa có tài khoản) | — | ✓ | ✓ | — | — | — | — | — |
| Gỡ / tạm khóa thành viên org | — | ✓ | ✓ (không gỡ Owner) | — | — | — | — | — |
| OrgUnit CRUD | — | ✓ | ✓ | — | — | — | — | — |
| Tạo project org, gán vào OrgUnit | — | ✓ | ✓ | — | — | — | — | — |
| Gán/bỏ PM cho project | — | ✓ | ✓ | — | — | — | — | — |
| Credential repo của org | — | CRUD | CRUD | dùng | — | — | — | — |
| Thêm/mời Member vào project | — | ✓ | ✓ | ✓ | — | — | — | — |
| Scan/mine/cancel job | — | ✓ | ✓ | ✓ | — | — | — | — |
| Chỉnh Component Diagram, rules, confirm canonical | — | ✓ | ✓ | ✓ | đề xuất (approval) | đề xuất | — | — |
| Duyệt approval request | — | ✓ | ✓ | A | — | — | — | — |
| ADR | — | CRUD | CRUD | CRUD | R + đề xuất | R | R* | R |
| Onboarding Plan (template, giao) | — | ✓ | ✓ | CRUD + giao | — | — | — | — |
| Làm plan, nộp, quiz | — | — | — | — | ✓ (own) | ✓ (own) | — | — |
| Duyệt hoàn thành onboarding | — | ✓ | ✓ | A | — | — | — | — |
| Xem tiến độ onboarding theo org/OrgUnit | — | ✓ | ✓ | ✓ (project mình) | own | own | — | — |
| Hỏi AI Mentor | — | ✓ | ✓ | ✓ | ✓ | ✓ (chế độ không lộ quiz) | nếu `allowChat` | — |
| Agent token | — | ✓ | ✓ | CRUD | — | — | — | dùng |
| Jira connection/import | — | ✓ | ✓ | ✓ | R | R | — | — |
| Audit log toàn hệ thống | R | — | — | — | — | — | — | — |
| Audit log của org | — | R | R | — | — | — | — | — |

\*Viewer chỉ khi project personal public và `viewerAccess.publicRead`.

Ánh xạ sang action của `ProjectAccessPolicy` (không phải viết lại): Org Admin → giống nhánh `organization-owner` hiện tại nhưng **không** có `owner` action (không xóa project, không billing); PM → `MAINTAINER`; Member/Newcomer → `MEMBER`. Thêm org-level check `requireOrgAdmin()` cạnh `requireOwner()` trong `OrganizationUseCases.ts:116`.

### 8.4 Business rules mới

| ID | Quy tắc |
|---|---|
| BR-ORG-4 | Org Admin không thể hạ/gỡ Owner, không chuyển quyền sở hữu org |
| BR-ORG-5 | Lời mời nhân viên chưa có tài khoản tạo `User` trạng thái `invited` (không đăng nhập được) và giữ seat đến khi hết hạn |
| BR-PRJ-1 | Project org phải có ≥1 PM; gỡ PM cuối cùng bị chặn |
| BR-PRJ-3 | Gỡ thành viên khỏi org → chuyển ownership project họ tạo cho Org Admin/PM được chỉ định trước |
| BR-ONB-1 | Newcomer = Member có assignment chưa `approved`; khi `approved` trạng thái kết thúc |
| BR-ONB-2 | Quiz đạt khi điểm ≥ `passThreshold`; đáp án chỉ hiển thị sau khi nộp |
| BR-ONB-3 | Mentor ở chế độ onboarding không đưa phương án đúng cho câu hỏi trùng quiz đang mở |
| BR-UNIT-1 | OrgUnit chỉ dùng để nhóm/lọc; không cấp quyền |

### 8.5 Migration từ mô hình hiện tại

| Bước | Thay đổi | Tương thích ngược |
|---|---|---|
| M1 | Thêm `admin` vào `OrganizationRole` | dữ liệu cũ không đổi |
| M2 | Nhãn: Maintainer→Project Manager, System Administrator→Platform Admin | chỉ FE/i18n/report |
| M3 | `UserStatus` thêm `invited`; lời mời tạo user pending | user cũ `active` |
| M4 | Collection `orgunits` + `Project.orgUnitId?` | optional |
| M5 | `OnboardingAssignment.status`, `submittedAt`, `approvedBy/At`; `OnboardingPath.passThreshold`, step kind `doc/checklist/task` | default suy ra từ `progress`; enum mở rộng |
| M6 | Audit actions mới (PROJECT_MEMBER_*, ONBOARDING_APPROVE, DIAGRAM_CONFIRM) | thêm |
| M7 | Script idempotent khi khởi động (theo mẫu `MongoUserRepository.migrateLegacyRoles`) | chạy lại an toàn |
