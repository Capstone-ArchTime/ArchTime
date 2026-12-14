# 07 — Architecture Explorer & Visualization

> As-Is: `ArchitectureMap.tsx` + `ArchitectureWorkspace.tsx` (canvas SVG tự layout `features/architecture/layout.ts`, `DiagramSvg.tsx`, Layers panel, Inspector, Minimap, Quality panel, export SVG/PNG/HTML); Compare là trang riêng; Component Diagram và Conformance nằm ở menu "Maintain". Không dùng thư viện graph.

## 1. Tổ chức: một Explorer, bốn "lens", không thêm màn hình

Thay vì 8 màn hình (Overview, Component, Module, Folder, Dependency, Evolution, Designed, Conformance), dùng **một trang Architecture Explorer** theo project với:

| Thành phần | Lựa chọn | Ghi chú |
|---|---|---|
| **Lens** (tab chính) | `Structure` · `Evolution` · `Designed` · `Conformance` | Overview là trạng thái mặc định của Structure ở mức thu gọn |
| **Source** (trong Structure) | `Folder` (FACT) · `Suggested components` (INFERENCE) · `Designed` overlay | Dependency view = bật cạnh trên bất kỳ source nào |
| **Level** (drill-down) | Module/thư mục cấp 1 → component → file | Expand/collapse thay cho màn hình riêng |
| **Version** | Architecture Version (tag) hoặc snapshot | Thanh chọn version chung mọi lens |

```mermaid
flowchart LR
  EX[Architecture Explorer /p/:projectId/architecture] --> ST[Structure lens]
  EX --> EV[Evolution lens<br/>timeline + compare]
  EX --> DE[Designed lens<br/>xem / mở Editor]
  EX --> CO[Conformance lens<br/>overlay drift]
  ST --> S1[Folder]
  ST --> S2[Suggested components]
  ST --> S3[+ Dependencies toggle]
  ST --> S4[Level: module / component / file]
```

Lý do: người dùng giữ ngữ cảnh (project, version, vùng đang zoom) khi đổi góc nhìn; giảm số mục menu; khớp góp ý "không biết đang xem gì" bằng cách bắt mọi lens dùng chung header.

## 2. Diagram metadata header (bắt buộc ở mọi lens)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ [Folder view · FACT]  ArchTime BE  ▸ repo Capstone-ArchTime/ArchTime  ▸ v1.3.0 (a5cbe9c) │
│ Pattern: Layered — Strong (4/4 bắt buộc, 2 bổ trợ)  [Why?]                      │
│ Coverage 68% file có dependency · Extractor v2 (Product, chưa đánh giá) · Mined 12/12/2026 10:41 │
│ Legend ▾   Known limitations ▾   Export ▾                                       │
└──────────────────────────────────────────────────────────────────────────────┘
```

| Trường | Nguồn dữ liệu |
|---|---|
| Diagram type + nhãn FACT/INFERENCE/DESIGNED | lens + source |
| Project, repository, commit/tag | project, snapshot, architecture version |
| Architecture version | `architecture_versions` ([09](09-architecture-evolution-and-compare.md)) |
| Pattern (nếu có) + mức + link "Why?" | pattern evidence ([06 §5](06-architecture-extraction-design.md#5-nhận-dạng-kiến-trúc-architecture-identification--dựa-trên-bằng-chứng-không-có-điểm-giả)) |
| Source of information | "Recovered from imports at commit X", "Folder structure depth 2", "Designed by PM, revision 7, published 10/12" |
| Extraction coverage + phiên bản method | snapshot metrics, `extractor` field |
| Last updated | snapshot/mapping/revision timestamps |
| Legend | màu theo role/layer, kiểu cạnh (import, vi phạm, thay đổi) |
| Known limitations | sinh từ suitability (vd. "dynamic import không thấy", "Java: regex") |

## 3. Tương tác

| Tính năng | Thiết kế | Có sẵn? |
|---|---|---|
| Automatic layout | Giữ engine `layout.ts` (layered theo LAYER khi có pattern Layered; grid theo thư mục khi Folder) | Có |
| Hierarchical grouping | Node nhóm = thư mục cha / component; nhóm lồng tối đa 3 cấp | Một phần |
| Expand/collapse | Click nhóm → mở file con; "Collapse all" | Mới |
| Zoom, minimap | Giữ | Có |
| Search | Ô tìm theo tên component/file/đường dẫn; kết quả nhảy tới và highlight | Mới |
| Filtering | Theo role, layer, thư mục, chỉ cạnh vi phạm, ẩn cạnh weight < k | Một phần (Layers panel) |
| Highlight dependencies | Hover node → sáng cạnh vào/ra; chọn 2 node → đường đi ngắn nhất | Một phần |
| Focus mode | Chỉ node chọn + hàng xóm bậc 1/2 | Có (focus) |
| Component details (Inspector) | Trách nhiệm (mô tả LLM có nhãn INFERENCE), file thành viên, cạnh vào/ra, ADR liên quan, task đang mở chạm component, thay đổi gần nhất | Mở rộng |
| Source code navigation | Link `blob/<sha>/<path>` trên Git host (không phục vụ mã) | Mới |
| Evidence inspection | Panel evidence (commit, file, dep +/-) của component/cạnh | Có (trang Evidence) → nhúng vào Inspector |
| Large graph | Mặc định hiển thị mức module (≤ 40 nhóm); > 300 node thì gộp theo thư mục, cạnh gộp có số đếm; "Show more" | Mới |
| Export | SVG/PNG/HTML (có), + Mermaid/PlantUML cho Designed ([08](08-component-editor-and-conformance.md)) | Một phần |

Không thêm thư viện graph cho Explorer (renderer SVG hiện có đủ ở mức module ≤ 300 node). Editor dùng thư viện riêng ([08 §4](08-component-editor-and-conformance.md#4-canvas-editor)).

## 4. Trạng thái

| Trạng thái | Hiển thị |
|---|---|
| Chưa scan | Thẻ "Connect repository" + suitability preview |
| Đang mine | Tiến độ (SSE `MINING_PROGRESS_UPDATED`), Folder view của snapshot mới nhất nếu có |
| Empty (repo rỗng) | Lý do + hướng dẫn |
| Partial extraction (coverage thấp) | Banner vàng "Chỉ 32 % file có dependency được tìm thấy — đang hiển thị Folder view", nút xem Suggested components vẫn có |
| Unsupported | Banner + chỉ thông tin repo |
| Lỗi tải | Thông báo + thử lại; không giữ dữ liệu project cũ |
| Không có quyền (403/404) | Về project switcher ([§5](#5-multi-project-visualization)) |

## 5. Multi-project visualization

### 5.1 Rủi ro hiện tại (đã xác minh)
- Project chọn qua query `?projectId=`/`?project=`; nhiều trang tự giữ `selectedProjectId`; `pickWorkspace()` fallback **`projects[0]`** âm thầm (`managed-access.ts`).
- FE **không dùng React Query**; dữ liệu tải bằng effect riêng từng trang → nguy cơ **response trễ của project A ghi đè** trang đã chuyển sang B nếu thiếu guard.
- `localStorage` chỉ giữ theme/ngôn ngữ/panel — không giữ project (tốt).
- SSE hiện chỉ có kênh notification theo user — chưa có kênh theo project.

### 5.2 Thiết kế

| Hạng mục | Quyết định |
|---|---|
| Project context | `ProjectContext` duy nhất suy từ **route param** `/p/:projectId/...`; không có state project nào khác |
| Route | `/p/:projectId/overview`, `/architecture?lens=&source=&version=`, `/onboarding`, `/tasks`, `/team`, `/settings`; route cũ redirect giữ query |
| Switcher | Header: nhóm theo "Personal" / tên org; mỗi dòng có badge vai trò (PM / Member / Newcomer) |
| Repository/branch/tag | Thuộc project; version chọn nằm trong query (`version=`), không lưu global |
| Caching | Hook `useProjectResource(projectId, key, fetcher)`: cache key **luôn chứa projectId**; `AbortController` hủy request khi projectId đổi; bỏ response có `projectId` ≠ hiện tại |
| Local storage | Chỉ lưu "project mở gần nhất" theo user (để mở lại), không lưu dữ liệu project |
| Background requests | Polling/mining progress gắn projectId; dừng khi rời project |
| Realtime | Subscription theo project hiện tại + "My tasks" xuyên project; server lọc theo quyền ([13](13-critical-path-and-realtime.md)) |
| AI Mentor | Hội thoại gắn `projectId` (đã có); đổi project → mở hội thoại của project mới, không mang context |
| Architecture snapshot/diagram state | Zoom/vị trí lưu theo `projectId+lens` trong memory; không áp sang project khác |
| Mất quyền giữa chừng | 403/404 → xóa cache project, toast "Bạn không còn quyền ở project này", về switcher |

### 5.3 Kịch bản test chuyển nhanh 3 project (AT-01 mở rộng)
User U: **PM** ở P-A, **Member** ở P-B, **Newcomer** ở P-C.

| # | Bước | Kỳ vọng |
|---|---|---|
| MP-1 | Mở P-A Explorer, lập tức chuyển P-B trước khi map P-A tải xong | Chỉ hiện map P-B; request P-A bị hủy/bỏ qua |
| MP-2 | Ở P-B tìm menu Manage | Không có (Member) |
| MP-3 | Chuyển P-C | Badge "Newcomer", có "My Onboarding", mentor ở protect mode nếu có quiz mở |
| MP-4 | Bấm Back trình duyệt | Quay về P-B đúng lens/version trong URL |
| MP-5 | PM gỡ U khỏi P-B khi U đang mở P-B | U nhận `ACCESS_REVOKED`, bị đưa về switcher; GET tiếp theo 404 |
| MP-6 | Mở 2 tab P-A và P-C | Hai tab độc lập; event P-A không hiện ở tab P-C (trừ My tasks) |
| MP-7 | Đổi version ở P-A rồi chuyển P-C rồi về P-A | P-A giữ version trong URL; P-C không bị áp version |
| MP-8 | Mentor: hỏi ở P-A rồi chuyển P-B | Hội thoại P-B riêng, không trích dữ liệu P-A |

## 6. Wireframe — Explorer (Structure lens)

```
┌ Header: [Org ▾ Acme] [Project ▾ ArchTime BE · PM] ............ 🔔  Mentor  Avatar ┐
├ Project nav: Overview | Architecture | Onboarding | Tasks | Team | Settings        ┤
├ Metadata header (§2) ──────────────────────────────────────────────────────────────┤
│ Lens: [Structure] Evolution  Designed  Conformance     Version: [v1.3.0 ▾]          │
│ Source: (•) Folder  ( ) Suggested components   [✓] Dependencies   Level: Module ▾   │
├──────────────┬─────────────────────────────────────────────────────┬──────────────┤
│ Filters      │                                                     │ Inspector    │
│ □ controller │        ┌presentation┐ ──▶ ┌application┐ ──▶ ┌domain┐  │ application  │
│ □ service    │              │                 │                   │ 41 files     │
│ □ repository │              └──────▶ ┌infrastructure┐ ◀──────┘      │ Role: service│
│ Search [   ] │                                                     │ ADR: 3       │
│ Coverage 68% │                                       [minimap]     │ Open tasks: 2│
└──────────────┴─────────────────────────────────────────────────────┴──────────────┘
```
