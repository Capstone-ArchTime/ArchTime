# 09 — Ma trận thay đổi Report & Sơ đồ (mục 16, và câu J)

> Phân tích, **không sửa** report/sơ đồ trong phiên này. Report: `Document/New Report/New report/*.docx` (v2). Sơ đồ: `Document/../Diagram/` (drawio + png). Công cụ build: `_tools/build.py`, `figures.py` (không sửa).
> Chuẩn đối chiếu: Scrum Guide 2020 (https://scrumguides.org/scrum-guide.html), OMG UML 2.5.1 (https://www.omg.org/spec/UML/2.5.1), C4 model (https://c4model.com).

## 16.1 Vấn đề chung mọi report

| Vấn đề | Bằng chứng | Hành động |
|---|---|---|
| Thiếu số trang | Chỉ R3 có trường `PAGE` trong `word/footer1.xml`; R1, R2, R4, R5 (docx), R6, R7, RCR không có | Thêm PAGE field vào footer trong bước build (sửa `_tools`, việc của người giữ tool) rồi cập nhật TOC (`update_toc.ps1`) |
| Thuật ngữ vai trò | "Project Maintainer" 101 lần (R3), 105 lần (R7) | Đổi "Project Manager (PM)" + glossary ghi id `project-maintainer` |
| "Workspace" hai nghĩa | R3 glossary "Repository project (workspace)"; ERD `KNOWLEDGE_WORKSPACE` | Thống nhất: Project = repo đã đăng ký; Knowledge Base = diagram/rules/ADR |
| Đánh số RQ khác paper | RCR, R7 dùng RQ1-A/RQ1-B/RQ2; paper RQ1/RQ2/RQ3 | Thống nhất + bảng ánh xạ |

## 16.2 Ma trận theo report (Keep / Edit / Add / Remove)

| Report | Keep | Edit | Add | Remove |
|---|---|---|---|---|
| **R1** Project Introduction | Context diagram, Existing systems, Objectives | §4 Proposed Solution kể theo 3 trụ Understand/Govern/Onboard; §5.3 thêm non-goals (Jira clone, LMS, quyền Git) | Định vị "engine nghiên cứu ↔ sản phẩm enterprise"; actor Org Admin, PM | Câu ngụ ý đã chứng minh hiệu quả onboarding (nếu có) |
| **R2** Project Management Plan | Bảng nhiệm vụ, risk, version control | §3 Project Process và Figure 1 theo Scrum Guide 2020; bảng Communication: "Daily stand-up"→**Daily Scrum** (15 phút, của Developers), "Sprint review — Team members — Evaluate deliverables & quality"→**Sprint Review** (Scrum Team + stakeholder/supervisor, kiểm tra Increment và điều chỉnh Product Backlog); backlog "FE-01 – FE-17" → Product Backlog có thứ tự | Accountabilities: **Product Owner** (đề xuất: leader hoặc người PO chỉ định — Needs Confirmation), **Scrum Master**, **Developers**; **Product Goal**, **Sprint Goal**; Sprint Backlog; Increment + **Definition of Done** (DoD đã có, gắn vào Increment); Sprint Retrospective | Release "at milestones" như bước tách rời khỏi Sprint (Increment phải usable mỗi sprint) |
| **R3** SRS | BR, UC spec, NFR, Entity lifecycle | Actors: Platform Admin, Org Owner, **Org Admin**, **Project Manager**, Member (Newcomer = trạng thái); UC-11 Compare → so sánh Architecture Version; UC-13 → Folder/Component view; UC-32..34 → Onboarding Plan; WF-05 | UC mới: Manage Org Members & Units (Admin), Assign PM, Approve Onboarding, Import/Generate Diagram from Template, Suitability check; Use Case tổng 1 trang | "Member (Newcomer)" như actor riêng |
| **R4** SDD | Package diagrams, class diagrams sinh từ code, sequence UC | §1.1 → **C4 L1 + L2** (tách 3 loại kiến trúc); §1.2 Deployment thật (Vercel/Render/Atlas, payOS, Jira; To-Be worker); §2.1 Conceptual theo `07-…` §14.1; §2.3 Physical tách theo context | §1.3 ADR: "Folder view là nền, component là suy luận"; "Worker tách khỏi API"; "Bản đánh giá đóng băng" | Mô tả "three role workspaces" (maintainer không còn là system role) |
| **R5** Test | Test plan, kết quả, defect register | Cập nhật K16/K17; demo scenarios staging vs local | Test ma trận RBAC; E2E đa project; test round-trip diagram | — |
| **R6** User Guide | Hướng dẫn theo vai trò | Nhãn vai trò mới; Compare theo version | Mục "Tôi đang xem kiến trúc gì?" (giải thích 4 view) | Ảnh màn hình có dữ liệu mẫu (SampleDataNotice) nếu còn |
| **R7** Final Report | Toàn bộ khung | Đồng bộ mọi thay đổi trên; RQ numbering; RQ1-A thêm kết quả folder depth 2 | Mục "Council feedback & response" (bảng truy vết rút gọn) | Overclaim về recovery |
| **RCR** | Threats to Validity (rất tốt), Reproducibility | §5 RQ1-A thêm đoạn depth-2 (theo paper `tab:robust`); §6 Discussion theo paper §Implications | Bảng ánh xạ RQ report↔paper | — |
| **Paper** | Toàn bộ | Hoàn tất 5 `\todo` | — | — |

## 16.3 Ma trận sơ đồ

| Sơ đồ | File | Vấn đề | Hành động | Chuẩn |
|---|---|---|---|---|
| Project Process | `10_Project_Process/10_Project_Process.drawio` | Backlog "FE-01 … FE-13, GitHub issues" (không có issue nào, đã có 17 FE); vòng Design→Implement→PR→Merge không nối Sprint; thiếu PO/SM/Developers, Sprint Goal, Increment; "daily stand-up" | Vẽ lại: Product Backlog (PO sắp xếp, Product Goal) → Sprint Planning (Sprint Goal, Sprint Backlog) → Sprint 2 tuần chứa Daily Scrum + công việc phát triển (design/implement/PR review/merge) → Increment đạt DoD → Sprint Review (với supervisor) → Sprint Retrospective → lặp; release là hệ quả của Increment | Scrum Guide 2020 |
| Use Case | `02_Use_Case_Diagram/2_Use_Case_Diagram.drawio` (9 trang, sinh bởi `usecases.py`) | Overview chỉ có package; actor "Member (Newcomer)"; chưa có Org Admin | **1 sơ đồ tổng vẽ tay**: system boundary + 7 package chứa UC tên ngắn; actor người bên trái (Platform Admin, Org Owner, Org Admin, PM ← Member generalization), hệ thống ngoài bên phải; không include/extend; giữ trang chi tiết a–g làm phụ lục | UML 2.5.1 §18 Use Cases |
| Conceptual ERD | `04_ERD/4_ERD_Conceptual.drawio` | Thiếu membership có role, OrgUnit, assignment/progress, notification, audit, issue tracker; "KNOWLEDGE_WORKSPACE" | Vẽ lại theo `07-…` §14.1 | Crow's foot / Chen |
| Logical/Physical ERD | `4_ERD_Logical`, `4_ERD_a..e` | Đúng code nhưng dày | Tách 7 trang theo context, ≤12 collection/trang, chú thích embedded vs reference | — |
| System Architecture / Deployment | `05_System_Architecture/5_System_Architecture.drawio` | "Application server", "MongoDB local or Atlas"; Payment chỉ MoMo/VNPay; thiếu Vercel, Render, Atlas, payOS, Jira | Deployment UML với node thật: Vercel (static), Render web service, (To-Be) Render background worker, MongoDB Atlas; external: payOS/MoMo/VNPay, Jira Cloud, LLM, SMTP, Git hosting, GitHub OAuth | UML 2.5.1 §19 Deployments |
| Component (D-12) | `05_System_Architecture/D-12_Component_Diagram.drawio` | Đúng logic nhưng là "layers trong 1 process", không theo C4 | Chuyển thành **C4 L2 Container** (+ L3 Component cho API nếu cần) | C4 |
| Context | `01_Context_Diagram` | README nói "MoMo/VNPay"; cần kiểm thêm payOS, Jira | Cập nhật external entities | DFD L0 |
| Class / Sequence / State / Activity | `07`, `09`, `11`, `12` | Sinh từ code, đúng; cập nhật khi có NF mới | Chỉ cập nhật phần chạm NF (onboarding, org admin) | UML |
| Research charts | `15_Research_Charts` | — | Thêm biểu đồ folder depth-2 nếu R7/RCR bổ sung | — |

## 16.4 Hướng dẫn giữ Use Case tổng đọc được (49+ UC)
1. Khổ A3 ngang; font ≥ 9 pt khi in A4.
2. 7 package trong boundary, mỗi package 5–11 UC, xếp lưới 4×2.
3. Actor ↔ package khi actor dùng ≥ 70% UC của package; ngược lại nối tới UC cụ thể.
4. Generalization: Member ◁— Project Manager; Org Admin, Org Owner riêng; Platform Admin riêng; Guest → User.
5. Không vẽ «include»/«extend» ở sơ đồ tổng.
6. Hệ thống ngoài (Git hosting, LLM, Payment, Jira, SMTP, GitHub OAuth, AI Coding Agent) bên phải.
7. Mã UC giữ nguyên (UC-01…UC-49 + UC mới đánh số tiếp) để truy vết với R3/R4.
