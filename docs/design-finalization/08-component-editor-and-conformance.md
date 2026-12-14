# 08 — Component Diagram Editor & Architecture Conformance

> As-Is: `Workspace.diagram` (components `{id, name, kind, description, pathPrefixes}`, dependencies, `revision` OCC, `confirmedAt/By/Revision`, `baselineCommit`); `ComponentDiagram.tsx` là **form** antd; export JSON; `canonical.ts` (confirm/unconfirm, `LOCKED_DIAGRAM_MESSAGE`); `conformance.ts` (longest-prefix mapping, finding forbidden / missing-required / undeclared); `validate.ts`; `folderSuggestions`.

## 1. Ba loại dữ liệu độc lập

| Loại | Ai tạo | Lưu ở | Sửa được? | Version | Dùng cho |
|---|---|---|---|---|---|
| **Recovered Architecture** | Hệ thống (mining) | `snapshots` + `architecture_mapping_revisions` (theo snapshot + method version) | **Không** (bất biến; tính lại = bản mới) | theo snapshot / Architecture Version | Explorer, Compare, nguồn để sinh draft |
| **Designed Architecture** (Target) | PM (vẽ, template, import) | `workspaces.diagram` (bản hiện hành) + `architecture_model_revisions` (lịch sử, **mới**) | Có, qua draft → publish | revision số nguyên + publish | Conformance, onboarding, task mapping |
| **User-edited Architecture** (Curated as-is) | PM hiệu chỉnh từ Recovered/Folder | Cùng cơ chế với Designed, `intent: 'curated'` và `origin {kind, snapshotId, methodVersion}` | Có | như trên | Giải thích "kiến trúc hiện tại đã được người hiểu biết xác nhận" |

**Quyết định:** Designed và User-edited dùng **cùng một entity** `ArchitectureModel` với trường `intent: 'target' | 'curated'` — cùng editor, cùng lịch sử, khác ý nghĩa. Mỗi project tối đa **một** model `target` được publish làm chuẩn conformance (= "canonical" hiện tại) và tùy chọn một model `curated`. Lý do: tránh hai editor/hai collection cho cùng cấu trúc dữ liệu; giữ ranh giới "máy sinh ↔ người sửa" tuyệt đối (Recovered không bao giờ bị ghi đè).

## 2. Tái sử dụng implementation hiện tại

| Hiện có | Tái sử dụng thế nào |
|---|---|
| `workspaces.diagram` + `revision` | Giữ làm **bản hiện hành** của model target; mọi lưu tiếp tục dùng OCC `expectedRevision` |
| `canonical.ts` confirm/unconfirm | Đổi tên hiển thị **Publish/Unpublish**; logic giữ |
| `validate.ts` | Validate import JSON và draft |
| `folderSuggestions` | Gợi ý `pathPrefixes` khi sinh từ Folder/Recovered |
| `conformance.ts` | Giữ thuật toán; thêm accepted exceptions (§6) |
| Export JSON `{project, diagram, source:'archtime'}` | Giữ làm định dạng **native**; thêm `schemaVersion` |

## 3. Chức năng và phạm vi

| Chức năng | Phạm vi | Ghi chú kỹ thuật | Effort |
|---|---|---|---|
| Create diagram | P1 | Có (form) → canvas | — |
| Import native JSON | **P1** | round-trip `diagramContentKey` bằng nhau | 0,5 pd |
| Generate from mined architecture | **P1** | component Recovered → component draft, `pathPrefixes` = thư mục chung lớn nhất của file thành viên; cạnh = cạnh component có weight ≥ k | 1 pd |
| Generate from folder structure | **P1** | mỗi thư mục cấp `d` → component | 0,5 pd |
| Architecture templates | **P1** | Layered, Clean, Hexagonal, MVC, Modular Monolith, FE component: component + rule forbidden mặc định (vd. domain ↛ infrastructure) | 1 pd |
| Drag & drop, add/edit/delete component & dependency, grouping | P1 | canvas (§4); grouping = `parentId` trên component | 2,5 pd |
| Auto layout | P1 | layout layered cho template; ELK/dagre không cần (dùng layout có sẵn) | 0,5 pd |
| Undo/redo | P1 | stack lệnh phía client (không lưu server) | 0,5 pd |
| Save draft / Publish | P1 | draft = revision chưa publish; publish = confirm hiện có | 0,5 pd |
| Version history / restore | P1 | `architecture_model_revisions` (snapshot JSON mỗi lần publish + mỗi lần lưu draft giữ 20 bản gần nhất) | 1 pd |
| Export Mermaid flowchart, PlantUML (C4-PlantUML) | **P1** | sinh chuỗi | 0,5 pd |
| Export draw.io (.drawio XML không nén) | P2 | mxGraph: mỗi component một `mxCell vertex`, mỗi cạnh `edge` | 0,5 pd |
| Import draw.io | P2 | đọc `mxCell` vertex/edge; diagram nén dùng `DecompressionStream('deflate-raw')` + base64; **chỉ hình chữ nhật + mũi tên**, bỏ style | 1,5 pd |
| Import Mermaid | P2 | tập con `flowchart` (node, `-->`) | 1 pd |
| Import PlantUML | Future | cú pháp rộng | — |
| Import ảnh → diagram chỉnh được | **Không làm** | Không có bằng chứng khả thi đủ chính xác (OCR/vision cho hộp+mũi tên không đảm bảo, khó kiểm chứng); thay bằng **đính ảnh làm nền tham chiếu** không chỉnh được (P2, 0,5 pd) | — |

## 4. Canvas editor
- **Khuyến nghị kỹ thuật:** dùng `@xyflow/react` (React Flow, MIT) **chỉ cho route Editor**, lazy-load, kiểm tra ngân sách bundle bằng `npm run check:bundle` đã có. Lý do: drag/drop, zoom, minimap, connect handles, selection có sẵn → tiết kiệm ~3 pd so với tự viết trên SVG; Explorer vẫn dùng renderer hiện có.
- Nếu bundle vượt ngân sách: phương án B là kéo-thả tối giản trên `DiagramSvg` (di chuyển node + lưu `position`, thêm cạnh bằng form) — đúng phạm vi đề xuất của audit trước.
- `position {x, y}` lưu trên component của model (optional, không ảnh hưởng conformance).

## 5. Conformance

```mermaid
flowchart LR
  T[Designed model target published<br/>components + pathPrefixes + rules] --> M[Mapping file → designed component<br/>longest prefix, có sẵn]
  S[Recovered snapshot tại version V] --> M
  M --> F[Findings]
  F --> F1[Forbidden dependency]
  F --> F2[Missing required dependency]
  F --> F3[Undeclared dependency]
  F --> F4[Unmapped files → Unexpected component]
  F --> F5[Designed component không có file → Missing component]
  F --> F6[Layer violation theo template]
  F --> R[PM review: Accept exception / Create task / Ignore]
```

| Khái niệm | Định nghĩa vận hành |
|---|---|
| Mapping designed ↔ recovered | Designed component ↔ tập file theo `pathPrefixes`; Recovered component ↔ tập file; độ khớp = Jaccard trên tập file (dùng cách tính của `matching.ts`) — hiển thị bảng "Designed X ≈ Suggested Y (72 % file chung)" |
| Missing component | Designed component có 0 file khớp ở version V |
| Unexpected component | Thư mục/cụm file ≥ N file không thuộc designed component nào |
| Unexpected dependency | Cạnh giữa hai designed component không khai báo (= undeclared, đã có) |
| Missing dependency | Rule `required` không có cạnh (đã có) |
| Layer violation / forbidden | Rule `forbidden` (đã có) + rule sinh từ template |
| Architecture drift | Số finding mới so với version trước (đã có cơ chế sau baseline) — hiển thị xu hướng theo version |
| PM confirmation / accepted exception | Finding có thể **Accept exception** với lý do + hạn (tùy chọn); exception khớp theo (rule, sourceComponent, targetComponent, filePattern?) và tự hết hiệu lực khi model đổi revision |

## 6. Re-mining và reconciliation

| Tình huống | Xử lý |
|---|---|
| Mine lại / mine version mới | Recovered mới được tạo; **không đụng** model (manual edits giữ nguyên) |
| `pathPrefixes` không còn khớp file (thư mục bị đổi tên) | Finding loại **Mapping conflict** "Designed X: prefix `src/payment/` không còn file nào; gợi ý `src/billing/` (khớp 90 % file cũ theo `detectMoves`)" → PM chọn **Apply suggestion** (tạo revision draft) hoặc bỏ qua |
| Recovered component bị split/merge | Không ảnh hưởng designed; bảng mapping hiển thị designed X giờ ≈ Y1 + Y2 |
| Lịch sử | Mỗi publish lưu revision + `baselineCommit`; conformance theo version luôn dùng **revision có hiệu lực tại thời điểm đó** (lưu `modelRevision` trên finding) |

## 7. Dữ liệu & API
Schema `architecture_model_revisions`, trường mới trên `workspaces`: [16](16-database-design.md). Endpoint: [17 §5](17-api-and-event-contracts.md).
