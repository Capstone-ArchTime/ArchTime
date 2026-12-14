# 06 — Chiến lược Extraction, Visualization và Compare (mục 10, 11)

## 10. Chiến lược extraction & visualization

### 10.1 Hiện trạng kỹ thuật (tóm tắt có bằng chứng)

```mermaid
flowchart LR
  A[git checkout commit] --> B[extractDependencies\nTS/JS: ts.createProgram\nkhác: regex]
  B --> C[Snapshot nodes+edges\nmỗi commit]
  C --> D[fileDependencies\nresolve, bỏ npm/test]
  D --> E[clusterFiles\nLouvain + folderAffinity 0.5\nmục tiêu 8-15]
  E --> F[LLM refine/naming\nverify M001-M008\n>400 file: name-only]
  F --> G[ArchitectureMapping]
  G --> H[matchComponents\nkept/renamed/split/merged...]
  G --> I[Architecture Map UI]
  C --> J[directoryBaseline\nCHỈ dùng trong evaluation]
```
Nguồn: `DependencyExtractor.ts:110-190`, `buildView.ts:51-91`, `cluster.ts:26,163`, `llm/verify.ts`, `matching.ts`, `baseline.ts`, `evaluation.ts`.

Số liệu đã công bố (không thay đổi, chỉ trích): extractor bản đóng băng precision 1.00 / recall 0.37 (nhãn có trợ giúp LLM); tập test 13–96 component/milestone; 57/59 milestone refine ở chế độ name-only; ArchTime MoJoFM 74.3 vs directory baseline 51.8 (độ sâu chọn cho 8–15 component) nhưng folder depth 2 (post hoc) 84.4 — paper abstract và Table `tab:robust`.

### 10.2 Nguyên tắc đề xuất
1. **Thật trước, suy luận sau:** Folder/Module view (FACT, từ cây thư mục) là nền; Component view (INFERENCE) là lớp đề xuất.
2. **Nói rõ đang xem gì:** mỗi view có header loại/nguồn/confidence/coverage.
3. **Không claim điều chưa đo:** pattern detection chưa được đánh giá → hiển thị như "gợi ý có bằng chứng", không đưa vào kết quả nghiên cứu.
4. **Không động vào pipeline đóng băng** khi chưa tách bản đánh giá (xem `08-research-impact.md`).

### 10.3 Bốn view và quan hệ

| View | Nguồn | Nhãn | Dùng cho | Có sẵn? |
|---|---|---|---|---|
| Folder/Module | cây thư mục snapshot, `groupByDirectory(depth)`; monorepo → package | FACT | đọc cấu trúc thật, fallback | Code có (`baseline.ts`), UI chưa |
| Recovered Components | `ArchitectureMapping` | INFERENCE | gợi ý ranh giới, evolution | Có |
| Intended (Canonical) | `Workspace.diagram` confirmed | Do PM xác nhận | conformance, onboarding | Có |
| Drift | conformance findings | FACT (từ import) so với Intended | quản trị | Có (trang Conformance) |

### 10.4 Pattern detection (đề xuất, có ngưỡng)

| Pattern | Tín hiệu | Điểm | Bằng chứng hiển thị |
|---|---|---|---|
| Layered | ≥3 role khác nhau trong `controller/service/repository|entity`; tỉ lệ cạnh theo đúng hướng `LAYER` ≥ 0.85 | `1 − layerViolations.ratio` × coverage-role | % cạnh đúng hướng, danh sách vi phạm |
| MVC | có controller + model(repository/entity) + view/pages; controller→model chiếm đa số cạnh chéo | heuristic | thư mục khớp, cạnh tiêu biểu |
| Clean/Hexagonal | có `domain` (entity) **không** import infrastructure/gateway; có `ports|adapters|interfaces` | heuristic | số cạnh domain→infra (=0 là tốt) |
| Modular monolith | ≥3 module cùng cấp, modularity Newman cao (`anchored.ts` `modularity`) | Q | Q, cạnh chéo module |
| FE component-based | `components/`, `pages|routes/`, `hooks/` | heuristic | thư mục khớp |
| Không xác định | không pattern nào ≥ ngưỡng, hoặc coverage < 40% | — | lý do |

Ngưỡng ban đầu đặt trên **dev set** (repo của nhóm), không chỉnh trên tập test của paper để tránh rò rỉ. Kết quả pattern **không** đưa vào R7/RCR như kết quả nghiên cứu trừ khi có đánh giá riêng (Future Work).

### 10.5 Fallback & repo không phù hợp

```mermaid
flowchart TD
  S[Scan xong] --> L{Ngôn ngữ chính TS/JS ESM?}
  L -- Không --> X[Nhãn experimental\nMặc định Folder view]
  L -- Có --> N{Số file nguồn <= giới hạn?}
  N -- Không --> T[Bắt buộc mine theo tag/milestone]
  N -- Có --> M[Mine]
  T --> M
  M --> C{coverage cạnh >= 40% và mapping có?}
  C -- Không --> F[Mặc định Folder view + cảnh báo]
  C -- Có --> V[Hiển thị Folder | Components, pattern nếu đủ ngưỡng]
```
Ngưỡng 40% là **giả định** cần hiệu chỉnh trên dev set.

### 10.6 Sơ đồ lớn & layout
Giữ engine layout tự viết; thêm collapse theo thư mục cha, lọc cạnh theo weight, giới hạn node hiển thị, tìm kiếm. Lưu vị trí node chỉ cho diagram `edited`.

### 10.7 Import/export
P1: import JSON; export Mermaid flowchart và C4-PlantUML (sinh text). P2: import Mermaid. Không: draw.io import.

### 10.8 Ngữ cảnh nhiều project
Mọi view khóa theo `projectId` trong URL; project switcher toàn cục (NF-03); test E2E chống rò ngữ cảnh.

## 11. Chiến lược Compare

### 11.1 Hiện trạng
Ba lớp so sánh đã tồn tại (xem `03-answers-A-to-K.md` F1). Hội đồng chỉ thấy lớp file vì UI dẫn bằng nó và chọn theo commit.

### 11.2 Đề xuất

| Khía cạnh | Hiện tại | Đề xuất |
|---|---|---|
| Đơn vị so sánh | 2 snapshot (commit bất kỳ) | 2 **Architecture Version** (tag/milestone; commit thủ công ở chế độ nâng cao) |
| Màn hình chính | đồ thị thư mục/file + panel match | **Component diff** (7 loại) + sơ đồ trước/sau; file diff là drill-down |
| Ổn định giữa version | mỗi snapshot cluster riêng (anchoring chỉ trong RQ1) | dùng mapping anchored theo chuỗi milestone (`anchorSequence`) — **lưu ý:** anchored là cấu hình đã đánh giá ở RQ1-B (recall cao nhất) → dùng nguyên tham số tolerance 0.02 |
| Bằng chứng | evidence theo commit (trang riêng) | chiếu evidence giữa hai mốc lên component thay đổi (`bridge.ts`) |
| AI | — | giải thích một thay đổi đã phát hiện, có citation; không tự phát hiện |
| Độ tin cậy | — | nhãn "Đề xuất — cần xem lại" vì precision RQ1-B ≈ 0.34 |
| Intended vs actual | conformance tách trang | thêm tab "So với kiến trúc mục tiêu" (drift tại version B) |

### 11.3 Snapshot vs Architecture Version (định nghĩa cho report)
- **Snapshot:** đồ thị phụ thuộc file-to-file tại một commit đã mine (`SnapshotModel`).
- **Architecture Version:** snapshot tại một milestone (tag release hoặc mốc PM đánh dấu) **kèm** mapping component đã tính; là đơn vị của Compare và Evolution.
- **Change:** một liên kết component giữa hai version được phân loại kept/renamed/split/merged/restructured/added/removed (`matching.ts`).

### 11.4 Phạm vi KHÔNG làm
So sánh nội dung mã (line diff) — để GitHub/GitLab. Compare giữa hai repo khác nhau — ngoài phạm vi.
