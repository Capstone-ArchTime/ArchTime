# 02 — Product Vision, Positioning và Scope

## 1. Đánh giá vision đề xuất

> *"ArchTime is an architecture-aware developer onboarding and software evolution management system that helps software organizations reconstruct and understand software architecture, explore architectural evolution, and connect technical knowledge with real project tasks to accelerate newcomers' first meaningful contributions."*

| Câu hỏi | Đánh giá | Lý do / bằng chứng |
|---|---|---|
| Phù hợp đề tài capstone? | **Có, với điều kiện** | Đề tài và paper ("Evidence-Grounded Reconstruction of Software Architecture Evolution from Git History", `archtime_lncs.tex:31-32`) là **engine**. Onboarding là ứng dụng của engine. Vision phải giữ "evidence-grounded" và "evolution" ở vị trí trung tâm, nếu không sẽ lệch đề tài. |
| Làm lệch phạm vi nghiên cứu? | **Có rủi ro** nếu câu chuyện nói ArchTime "giúp newcomer đóng góp nhanh hơn" như một kết quả | Hiệu quả onboarding (RQ3 gốc) **chưa được đánh giá** và đã dời sang Future Work. Vision là định hướng sản phẩm, không phải claim nghiên cứu ([19](19-research-protection.md)). |
| Lợi thế cạnh tranh rõ? | **Có, nếu nhấn đúng chỗ** | Không công cụ phổ biến nào nối *thay đổi kiến trúc có bằng chứng commit* với *task thật của người mới*. GitHub/Jira/Confluence/SonarQube đều làm một mảnh ([council 03 A3](../council-review-analysis/03-answers-A-to-K.md)). |
| Khả thi 4–5 tuần? | **Một phần** | Phần lớn đã có code (onboarding path ~70 %, task↔commit↔component, mentor có citation, compare component). Phần mới: task-driven flow, assessment, org admin. CPM realtime chỉ ở kịch bản 5 tuần. |
| Chức năng làm loãng? | **Có** | Xem §4. |
| Đổi tên/tagline? | **Giữ tên ArchTime** (PRODUCT.md: "do not shorten or reorder"); **đổi tagline và câu định vị** | Vision gốc dài, liệt kê 5 động từ, đặt "management system" (gợi Jira) lên đầu. |

### Phản biện cấu trúc "bốn trụ"
"Organization Management" là **nền tảng** cho B2B (ai cũng phải có), không phải lý do khách hàng chọn ArchTime. Đặt nó ngang hàng với ba trụ kiến trúc làm loãng thông điệp trước hội đồng. Đề xuất: **3 trụ giá trị + 1 nền tảng**.

## 2. Vision khuyến nghị (RECOMMENDED — chờ PO duyệt)

**Câu định vị (EN, dùng trong R1/R7):**
> ArchTime turns a repository's Git history into an evidence-backed, versioned view of its architecture, and uses that view to guide each newcomer from an assigned task to a first accepted contribution.

**Tiếng Việt:**
> ArchTime biến lịch sử Git của một repository thành bức tranh kiến trúc có phiên bản và có bằng chứng, rồi dùng nó để dẫn mỗi người mới từ task được giao đến đóng góp đầu tiên được chấp nhận.

**Tagline (chọn 1, NEEDS CONFIRMATION Q-01):**
1. "Understand the architecture. Ship the first contribution." *(khuyến nghị)*
2. "Architecture, with evidence, for every newcomer."
3. Giữ tagline cũ "Reconstruct how your architecture evolved." cho trang nghiên cứu.

**Không đổi:** tên đề tài đăng ký, tên paper, tên sản phẩm.

### Ba trụ giá trị + nền tảng

```mermaid
flowchart LR
  subgraph F[Nền tảng B2B]
    ORG[Organization, Members, Teams, RBAC, Billing]
  end
  subgraph V[Ba trụ giá trị]
    U[1. Understand<br/>Folder view + Recovered components<br/>+ Designed architecture + Conformance]
    E[2. Evolve<br/>Architecture Versions theo tag<br/>Compare component-level có bằng chứng]
    O[3. Onboard<br/>Onboarding Plan + Assessment<br/>Task-driven guidance + AI Mentor có citation]
  end
  ORG --> U & E & O
  U --> O
  E --> O
```

### Chuỗi giá trị (điều chỉnh)

```mermaid
flowchart LR
  R[Repository] --> S[Suitability check]
  S --> REC[Evidence-grounded recovery<br/>Folder + Components]
  REC --> UND[Understanding<br/>Designed vs Recovered]
  REC --> EVO[Evolution<br/>Versions & Compare]
  UND --> T[Task gắn component]
  EVO --> T
  T --> K[Knowledge acquisition<br/>Plan steps, Mentor, Quiz]
  K --> C[Contribution submitted]
  C --> FAC[First Accepted Contribution<br/>PM duyệt]
```

Thay đổi so với chuỗi đề xuất: (1) thêm **Suitability check** ở đầu vì chất lượng phụ thuộc repo; (2) **Task đứng trước Knowledge acquisition**: người mới học *vì* một task, không học tràn lan — đây là điểm khác biệt so với LMS; (3) kết thúc bằng **PM duyệt**, không phải chỉ "có commit".

## 3. Đối tượng và tình huống mục tiêu

| Persona | Tình huống | Giá trị đo được (log hệ thống) |
|---|---|---|
| Org Admin (công ty phần mềm 20–500 kỹ sư, outsourcing luân chuyển người) | Thêm nhân viên, xếp vào team/project | Thời gian từ mời → active |
| Project Manager | Onboard người mới vào project có kiến trúc lớn | Time to First Accepted Contribution, review cycles |
| Newcomer | Nhận task đầu tiên, cần biết "bắt đầu từ đâu trong code" | Số bước hoàn thành, attempts, câu hỏi mentor có citation |
| Member hiện hữu | Hiểu thay đổi kiến trúc giữa 2 release | Số thay đổi được PM xác nhận |

Personal Workspace vẫn phục vụ sinh viên/freelancer (Personal Free/Pro) nhưng **không có** org/team/onboarding review ([03 §7](03-organization-business-design.md#7-personal-workspace)).

## 4. Chức năng làm loãng giá trị lõi

| Chức năng hiện có | Đề xuất | Lý do |
|---|---|---|
| Nhiều theme UI (Ember, Halftone, Pure white…) | **Giữ, không đầu tư thêm, không demo** | Không liên quan giá trị |
| AI model benchmark / metrics (admin) | Giữ cho Platform Admin, **không đưa vào demo hội đồng** | Phục vụ vận hành, không phải người dùng doanh nghiệp |
| Agent token / MCP cho coding agent | Giữ; nhắc ngắn như "mở rộng" | Đã có, giá trị phụ |
| MoMo / VNPay / payOS trên UI demo | Ẩn gateway không có sandbox | D13 |
| Insights / Reports nhiều biểu đồ | Gộp vào Project Overview | Tránh dashboard quá tải ([18](18-ui-ux-and-navigation.md)) |
| Propose Change + Approval Queue | Giữ, gộp vào Designed Architecture | Là luồng governance |
| "Learning" như mục menu riêng | Đổi thành **My Onboarding** (theo project) | CF-09 |

## 5. Phạm vi (Scope) — tóm tắt

| Nhóm | Trong phạm vi capstone | Ngoài phạm vi (Future Work) |
|---|---|---|
| Tổ chức | Org Owner/Admin/Member, mời nhân viên chưa có tài khoản, gán PM, vòng đời thành viên; Department/Team (P2, chỉ để nhóm người, không cấp quyền) | SSO/SCIM, HRM sync, quyền kế thừa theo phòng ban |
| Kiến trúc | Folder view, Recovered components, suitability, pattern evidence (P1), Designed architecture + conformance, editor (P1/P2) | Nhận dạng microservices, đa ngôn ngữ bằng tree-sitter, đánh giá lại RQ |
| Evolution | Architecture Version theo tag, compare component-level, nhãn độ chắc chắn, PM review (P1) | Phân tích trách nhiệm component bằng NLP |
| Onboarding | Plan builder có version, 9 loại step, assessment có passing score (gói 5 tuần), task-driven, PM review, metrics (tính toán; dashboard P1) | LMS (khóa học, chứng chỉ), ngân hàng câu hỏi liên org |
| Task | Task native nhẹ + Jira import một chiều, FS dependency, CPM (stretch ở 4 tuần, P0 ở 5 tuần), realtime SSE (5 tuần) | Thay Jira, resource-constrained scheduling, SS/FF/SF |
| AI | Mentor theo project/task, citation, chống lộ đáp án, gợi ý quiz cho PM (P2) | Fine-tuning, vector DB |
| Vận hành | Xác minh hạ tầng, worker tách (P1), IaC | Autoscale, Kafka |

Chi tiết ưu tiên: [22](22-implementation-backlog.md).
