# Design Finalization — ArchTime (SEP490, FA26SE279)

Bộ tài liệu chốt thiết kế nghiệp vụ và kỹ thuật sau phản hồi hội đồng. Nguồn đầu vào: [../council-review-analysis/](../council-review-analysis/README.md) (không bị sửa). Cơ sở mã: `origin/Develop` a5cbe9c. Bắt đầu đọc từ [00](00-executive-summary.md).

## Mục lục

| # | Tài liệu | Nội dung |
|---|---|---|
| 00 | [Executive Summary](00-executive-summary.md) | Tóm tắt, phạm vi, trạng thái |
| 01 | [Decision Review](01-decision-review.md) | Đánh giá các quyết định D1–D14 |
| 02 | [Product Vision & Scope](02-product-vision-and-scope.md) | Định vị, tagline (Q-01) |
| 03 | [Organization Business Design](03-organization-business-design.md) | Org, Admin, mời nhân viên, Dept/Team |
| 04 | [RBAC & Access Control](04-rbac-and-access-control.md) | Ma trận quyền, chống leo thang (BR-ACC-01…11), RB-N01…N30 |
| 05 | [Subscription & Billing](05-subscription-and-billing.md) | Seat, credit (Q-10, Q-11) |
| 06 | [Architecture Extraction](06-architecture-extraction-design.md) | Research V1 và Product V2 |
| 07 | [Architecture Visualization](07-architecture-visualization-design.md) | Lens, header, Folder fallback |
| 08 | [Component Editor & Conformance](08-component-editor-and-conformance.md) | Editor (P1), conformance |
| 09 | [Evolution & Compare](09-architecture-evolution-and-compare.md) | Architecture Version |
| 10 | [Project-based Onboarding](10-project-based-onboarding.md) | Plan version, ghim, migrate, metric |
| 11 | [AI Mentor](11-ai-mentor-design.md) | Mentor theo task, không lộ đáp án |
| 12 | [Sprint & Task Management](12-sprint-and-task-management.md) | Task native + Jira, tách nguồn |
| 13 | [Critical Path & Realtime](13-critical-path-and-realtime.md) | CPM, Q-12, `graphRevision`, SSE |
| 14 | [Task-driven Architecture Onboarding](14-task-driven-architecture-onboarding.md) | Task ↔ component, tham chiếu bất biến |
| 15 | [System Architecture & Mining Worker](15-system-architecture-and-mining-worker.md) | C4, fencing, K16 |
| 16 | [Database Design](16-database-design.md) | Collection, index, transaction |
| 17 | [API & Event Contracts](17-api-and-event-contracts.md) | Endpoint, event, mã lỗi |
| 18 | [UI/UX & Navigation](18-ui-ux-and-navigation.md) | IA, màn hình, multi-project |
| 19 | [Research Protection](19-research-protection.md) | Freeze, claim, sổ mâu thuẫn |
| 20 | [Report & Diagram Plan](20-report-and-diagram-plan.md) | CF-12…CF-17 |
| 21 | [Testing Strategy](21-testing-strategy.md) | Bộ test theo rủi ro, AT-01…12 |
| 22 | [Implementation Backlog](22-implementation-backlog.md) | Epic, ước lượng theo người |
| 23 | [Roadmap 4 tuần](23-roadmap-4-weeks.md) | 14/12/2026 – 10/01/2027 |
| 24 | [Roadmap 5 tuần](24-roadmap-5-weeks.md) | đến 17/01/2027, phương án A–F |
| 25 | [Demo & Defense Plan](25-demo-and-defense-plan.md) | Kịch bản 12–15 phút |
| 26 | [Risks & Fallbacks](26-risks-and-fallbacks.md) | RISK-01…15, thứ tự cắt |
| 27 | [Product Owner Decisions](27-product-owner-decisions.md) | Q-01…Q-18 |
| 28 | [Implementation Readiness Review](28-implementation-readiness-review.md) | Traceability, kết luận |
| — | [prototypes/critical-path](prototypes/critical-path/README.md) | Prototype CPM, 37 test |
| — | [PROGRESS.md](PROGRESS.md) | Nhật ký làm việc |

## Nhãn quyết định

| Nhãn | Nghĩa |
|---|---|
| CONFIRMED BY PRODUCT OWNER | PO đã xác nhận bằng văn bản. Agent không tự gán nhãn này |
| RECOMMENDED | Đề xuất của nhóm thiết kế, có lý do, chờ PO |
| ASSUMPTION | Giả định dùng để lập kế hoạch, cần xác nhận |
| NEEDS CONFIRMATION | Câu hỏi mở cho PO (xem 27) |
| REJECTED | Phương án đã cân nhắc và loại, có lý do |
| FUTURE WORK | Ngoài phạm vi capstone |

## Quy ước
- Thuật ngữ thống nhất theo [18 §6](18-ui-ux-and-navigation.md): Project Manager (PM), Platform Admin, Project, Onboarding Plan, Architecture Version.
- Gói: **4T** = 4 tuần, **5T** = 5 tuần; **pd** = person-day; **MD** = main developer; B, C, D = ba thành viên còn lại (vai trò là ASSUMPTION, Q-15).
- Quy trình cộng tác AI (Claude ↔ Codex): [../ai-collaboration/](../ai-collaboration/README.md).
