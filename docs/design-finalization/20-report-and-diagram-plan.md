# 20 — Report & Diagram Plan

> Không sửa báo cáo và diagram **gốc** (`Capstone/Document`, `Capstone/Diagram`, `Report3_Software Requirement Specification.docx`). Kế hoạch dưới đây tạo **phiên bản mới** khi PO cho phép; nguồn Mermaid đã có sẵn trong các tài liệu thiết kế. Không tự tạo thông tin nhân sự: tên PO/Scrum Master và phân công lấy từ nhóm (Q-08).

## 1. Phản hồi hội đồng → sản phẩm cần làm

| CF | Phản hồi | Sản phẩm | Nguồn trong bộ thiết kế | Người làm | Gói |
|---|---|---|---|---|---|
| CF-12 | Report cần số trang | Bật đánh số trang + mục lục tự động ở mọi report mới | — | C | 4T |
| CF-13 | Project Process Diagram và thuật ngữ Scrum sai | Vẽ lại quy trình theo Scrum Guide 2020: Sprint Planning, Daily Scrum, Sprint Review, Retrospective; Product/Sprint Backlog, Increment; **không** gán Critical Path vào quy trình Scrum (CPM là "Delivery Dependency Insight", [12 §1](12-sprint-and-task-management.md#1-định-vị)) | 12 §1 | C | 4T |
| CF-14 | Vẽ lại Use Case Diagram thành một sơ đồ tổng | Một Use Case Diagram tổng (actor: Platform Admin, Org Owner, Org Admin, PM, Member/Newcomer, AI Coding Agent; hệ thống ngoài: Git host, Jira, LLM, payment) + sơ đồ con theo module | 04 §1, 03, 10, 12 | C (vẽ tay theo yêu cầu, sau đó số hóa) | 4T |
| CF-15 | Thiết kế lại Database Diagram | ERD vật lý theo [16](16-database-design.md) (collection, field chính, index unique) | 16 §1–3 | C + MD review | 4T |
| CF-16 | Conceptual Model đủ thực thể và quan hệ | Conceptual model nghiệp vụ (không theo collection) | 16 §1 | C | 4T |
| CF-17 | System Architecture Diagram sai | C4 Context + Container ([15 §3](15-system-architecture-and-mining-worker.md#3-c4--to-be)) + sơ đồ module 4 lớp | 15 §3 | C + MD | 4T |
| CF-01 | Thuật ngữ vai trò | Bảng thuật ngữ thống nhất ([18 §6](18-ui-ux-and-navigation.md#6-thuật-ngữ-trên-ui-cf-01-nf-01)) áp dụng cho mọi report | 18 §6 | C | 4T |
| CF-02/03/04 | Visualization mơ hồ, không khớp kiến trúc thật, repo demo | Chương "Architecture visualization": lens, header, Folder fallback, giới hạn extractor, tiêu chí chọn repo demo | 06, 07, 19 §3 | C | 4T |
| CF-05/06 | Org enterprise, RBAC | Chương tổ chức + ma trận quyền + chống leo thang đặc quyền | 03, 04 | C | 4T |
| CF-07 | Compare theo phiên bản | Chương evolution theo Architecture Version | 09 | C | 4T |
| CF-08 | Sprint, dependency, Critical Path | Chương task/CPM + kết quả prototype (37 test) | 12, 13 | C | 4T (thiết kế) / 5T (có demo) |
| CF-09 | Learning Path → onboarding thực tế | Chương onboarding theo project + metric | 10, 14 | C | 4T |
| CF-10 | Component editor | Thiết kế + phạm vi thực tế (form có sẵn; canvas là P1) | 08 | C | 4T (thiết kế) |
| CF-11 | Đa project | UX switcher + test cô lập | 18 §2, 21 | C | 4T |

## 2. Danh sách diagram mới

| # | Diagram | Loại | Nguồn | Trạng thái |
|---|---|---|---|---|
| D1 | Use Case tổng | UML use case | 04, 10, 12 | cần vẽ |
| D2 | Conceptual model | ERD khái niệm | 16 §1 | Mermaid có sẵn |
| D3 | ERD vật lý | ERD | 16 §2–3 | cần vẽ từ bảng |
| D4 | C4 Context/Container | C4 | 15 §3 | Mermaid có sẵn |
| D5 | Luồng mutation đồ thị (`graphRevision`) | Sequence | 13 §4.2 | Mermaid có sẵn |
| D6 | Fencing của worker | Sequence + state | 15 §2.2 | state có sẵn; sequence cần vẽ |
| D7 | Vòng đời assignment + migrate version | State | 10 §5 | Mermaid có sẵn |
| D8 | Vòng đời member org | State | 03 §6 | Mermaid có sẵn |
| D9 | Tham chiếu kiến trúc bất biến (snapshot → mapping → version → pin) | Class/flow | 14 §3.2 | cần vẽ |
| D10 | Quy trình Scrum đúng thuật ngữ | Activity | 12 §1 | cần vẽ |
| D11 | Task-driven onboarding (task → component → học → nộp → duyệt) | Activity | 14 | cần vẽ |

## 3. Quy tắc
- Mỗi diagram ghi phiên bản thiết kế (ngày + tài liệu nguồn); khi sơ đồ và tài liệu thiết kế khác nhau, sửa tài liệu trước.
- Số liệu nghiên cứu trong report tuân theo [19 §3, §5](19-research-protection.md).
- Report mới đặt tên theo SEP490 (không dùng SWP490).
