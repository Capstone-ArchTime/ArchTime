# 06 — Architecture Extraction Design (Research V1 vs Product V2)

## 1. Số liệu đã xác minh (không thay đổi, không làm tròn lại)

| Chỉ số | Giá trị | Nguồn đã đối chiếu |
|---|---|---|
| Extractor bản đóng băng (ES imports) | Precision **1.00**, Recall **0.37** (thấp nhất `actual` 0.20) | `archtime_lncs.tex` Table extractor dòng 564 |
| Extractor + alias (post hoc) | P 0.99, R **0.84**; all static + aliases R **0.95** | dòng 566–567 (đánh dấu †, post hoc, cùng bộ nhãn có trợ giúp LLM) |
| Grouping ArchTime vs reconciled reference | MoJoFM **74.3** (directory baseline 8–15 component: **51.8**) | dòng 60, Table `tab:rq1` |
| Folder depth 2 (post hoc) | MoJoFM **84.4**, ARI 0.72; tốt hơn ArchTime trên 4/5 repo | dòng 62, Table `tab:robust` |
| Change detection (anchored) | 310 báo / 105 đúng → Precision **0.34 (33,9 %)**; Recall **0.79 (78,9 % = 105/133)** | Table `tab:rq2` |
| Thỏa thuận annotator (change) | **κ = 0.21**, AC1 0.53, 70,6 % trên 792 verdict | dòng 753 |
| Sự kiện component < 5 file | precision 0.20 (47/231) | đoạn post hoc sau `tab:rq2` |

## 2. Nguyên nhân gốc (code đã đọc)

| Triệu chứng | Nguyên nhân | Bằng chứng |
|---|---|---|
| Thiếu dependency (recall 0.37) | v1 chỉ đọc `import` ES và **chỉ resolve specifier tương đối** (`target.startsWith('.')`); alias `@/…`, `paths` tsconfig, tên package workspace bị coi là external | `DependencyExtractor.ts` (origin/Develop dòng 112–124) |
| Thiếu `require`, `export … from`, `import()` | v1 `moduleSyntax:'es-import'`; "all static syntax" chỉ có ở v2 | Table extractor dòng 565; nhánh method-v2 |
| Dynamic import / DI theo chuỗi | Phân tích tĩnh không thấy | Giới hạn bản chất |
| Gom nhóm sai, ranh giới module sai | Louvain bị ép **8–15 component** (`DEFAULT_CLUSTER_OPTIONS`), trong khi test set có 13–96 component; `folderAffinity 0.5` chỉ là trọng số phụ | `cluster.ts:26`; RCR §4 |
| Quan hệ kiến trúc sai | Cạnh thiếu (recall) làm Louvain gộp nhầm; role suy từ **tên thư mục** bằng regex (`ROLE_RULES`) | `naming.ts:19-28` |
| Phân loại kiến trúc sai | Code **không nhận dạng kiểu kiến trúc**; chỉ có role/layer cho quality panel | `quality.ts:99` `layerViolations` |
| Ngôn ngữ khác TS/JS | Regex import, chưa đánh giá | `DependencyExtractor.ts:129+` |
| Quy ước framework (Next.js routes, NestJS module, Spring) | Không có rule framework | — |

## 3. Đánh giá các kỹ thuật kết hợp

| Kỹ thuật | Giá trị | Chi phí 4–5 tuần | Ảnh hưởng nghiên cứu | Quyết định |
|---|---|---|---|---|
| AST extraction (đã có) | Nền | — | — | Giữ |
| Alias resolution + all static syntax (đã code ở nhánh v2) | **Cao nhất** (R 0.37 → 0.84/0.95 post hoc) | Thấp: merge + giải xung đột với #106 | Đổi graph → mọi RQ | Product V2, sau cờ |
| Folder structure (`groupByDirectory`) | Cao, đã có bằng chứng (84.4) | Thấp: endpoint + UI | Không (dùng nguyên hàm) | **P0** |
| Architectural conventions / heuristic rules | Trung bình: giải thích được | Trung bình | Không (lớp trình bày) | P1, chỉ để **giải thích** (§4) |
| Graph clustering (Louvain v1, clusterV2) | Trung bình; khó đọc khi bị ép số lượng | v1 có sẵn; v2 chưa tune | v2 đổi RQ1/RQ2 | v1 = "Suggested components"; v2 không bật mặc định |
| PM-provided hints | Cao cho doanh nghiệp | Đã có: Designed Architecture với `pathPrefixes` | Không | Dùng làm **mapping** ([08](08-component-editor-and-conformance.md)) |
| User confirmation | Cao | Có (confirm canonical) | Không | Giữ |
| AI-assisted explanation | Trung bình | Có (naming M001–M008, mentor) | RQ3 nếu đổi prompt | Chỉ giải thích, không quyết định ranh giới |
| Tree-sitter đa ngôn ngữ | Cao dài hạn | Cao | Có | Future Work |

## 4. Pipeline đề xuất (khả thi 4–5 tuần)

```mermaid
flowchart TD
  A[Scan: clone/fetch, đếm file, ngôn ngữ, tag] --> B{Suitability check §6}
  B -- Unsupported --> F0[Chỉ Folder view + cảnh báo]
  B -- Supported / Partial / Limited --> C[Mine theo tag/milestone hoặc range]
  C --> D[Extractor<br/>Research: v1 es-import<br/>Product: v2 all-static + alias]
  D --> E[Snapshot graph + coverage metrics]
  E --> FV[Folder view<br/>groupByDirectory depth tự chọn / monorepo package]
  E --> CL[Suggested components<br/>Louvain v1, nhãn INFERENCE]
  E --> PE[Pattern evidence §5<br/>rule checklist, không có điểm giả]
  FV & CL & PE --> UI[Architecture Explorer]
  DM[Designed Architecture của PM] --> CF[Conformance + mapping]
  E --> CF
  CF --> UI
```

**Phân biệt hai thuật toán (bắt buộc ở UI, report, code):**

| | Research Baseline V1 | Product Method V2 |
|---|---|---|
| Kích hoạt | `ARCHTIME_METHOD` không đặt hoặc `v1` (mặc định) | `ARCHTIME_EXTRACTOR=v2` (và `ARCHTIME_CHANGES=v2` nếu PO đồng ý) |
| Extractor | `es-import`, chỉ relative | all static syntax + alias (tsconfig paths, package imports/exports, workspace) |
| Grouping | Louvain v1 8–15 + folder affinity | **Giữ v1** cho "Suggested components" (clusterV2 chưa tune → không bật) |
| Change filter | Không | v2: ẩn add/remove component < 5 file hoặc nhấp nháy một bước (có bằng chứng post hoc precision 0.20) |
| Kết quả được claim | Mọi số trong paper/RCR | **Không có số đánh giá trên test set**; chỉ được nói "post hoc cho thấy alias resolution tăng recall lên 0.84 trên bộ nhãn cũ" |
| Ghi trên snapshot | `extractor: es-import` | `extractor: v2` (nhánh v2 đã ghi trường này) — project mine bằng extractor này phải **mine lại**, không mine tiếp |

Khuyến nghị PO (Q-05): sản phẩm demo chạy **extractor v2 + change filter v2**, grouping v1, folder view làm mặc định; paper/RCR/R7 giữ V1. Nếu PO muốn rủi ro thấp nhất: giữ toàn bộ V1, chỉ thêm folder view.

> **Cập nhật 13/12/2026:** sau khi tính lại năng lực ([22](22-implementation-backlog.md)), backlog 4 tuần **không** có việc merge v2. Khuyến nghị được đổi thành: 4 tuần dùng V1 + Folder lens; v2 chỉ xét ở gói 5 tuần sau freeze F1–F3 ([27 Q-05](27-product-owner-decisions.md)).

## 5. Nhận dạng kiến trúc (Architecture Identification) — dựa trên bằng chứng, không có điểm giả

### 5.1 Nguyên tắc
- Một repo có thể có **nhiều nhãn** (vd. FE component-based + BE layered trong monorepo) hoặc **không nhãn nào**.
- Không hiển thị số kiểu "0.87 confidence". Hiển thị **checklist tiêu chí** và mức suy ra **Strong / Moderate / Weak / Not detected** từ số tiêu chí bắt buộc + bổ trợ đạt. Mức là quy tắc rõ ràng, người xem kiểm lại được.
- Mọi tiêu chí tính trên **cạnh đã trích xuất**; luôn hiện kèm *coverage* (tỉ lệ file có ≥1 cạnh nội bộ) vì recall extractor thấp.
- Ngưỡng được đặt trên **dev set** (repo của nhóm), không trên test set của paper (tránh rò rỉ). Kết quả **không** vào R7/RCR như kết quả nghiên cứu.

Quy tắc mức: **Strong** = mọi tiêu chí bắt buộc đạt + ≥ 2 bổ trợ, coverage ≥ 60 %; **Moderate** = mọi bắt buộc đạt; **Weak** = ≥ 1 bắt buộc đạt; còn lại **Not detected**. Coverage < 40 % → tối đa Weak. *(Ngưỡng 40/60 % là giả định, hiệu chỉnh trên dev set.)*

### 5.2 Bảng tiêu chí

| Kiểu | Tiêu chí bắt buộc | Bổ trợ | Ngôn ngữ/framework | Mơ hồ / false positive | Fallback | Đánh giá | Effort |
|---|---|---|---|---|---|---|---|
| Layered | ≥ 3 role khác nhau trong {controller, service, repository/entity}; ≥ 85 % cạnh chéo layer đi đúng hướng `LAYER` | `layerViolations` < 10 %; không chu trình giữa layer | TS/JS (v1/v2), khác: experimental | Repo đặt tên `services/` cho mọi thứ; MVC cũng thỏa | Folder view | Dev set: đối chiếu nhãn tay của nhóm | 1 pd |
| MVC | Có controller + model + view/pages; controller→model chiếm đa số cạnh controller ra ngoài | view không import repository trực tiếp | Express/Next/Laravel-like | Trùng Layered → hiển thị cả hai với tiêu chí | Folder | Dev set | 0,5 pd |
| Clean Architecture | Có `domain`/`entities` **không** import infrastructure/frameworks; có `application`/`usecases` | Có `interfaces`/`ports`; domain không import package ngoài | TS/JS | Layered đặt tên domain cũng thỏa | Báo "Layered (Clean-like)" | Dev set (ArchTime BE là ví dụ đúng) | 1 pd |
| Hexagonal | Có `ports` và `adapters` (hoặc `inbound/outbound`); domain không import adapters | adapters chỉ phụ thuộc ports | TS/JS | Hiếm ở repo mẫu | Folder | Dev set | 0,5 pd |
| Modular Monolith | ≥ 3 module cùng cấp (thư mục cấp 1 hoặc package workspace); modularity Newman Q ≥ ngưỡng; cạnh chéo module < 20 % | mỗi module có index/public API | TS/JS monorepo | Thư mục `utils/` chung kéo Q xuống | Folder theo package | Dev set | 1 pd (Q đã có `anchored.ts`) |
| Microservices | ≥ 2 thư mục có manifest triển khai độc lập (Dockerfile/package.json riêng + port), **không** import trực tiếp lẫn nhau | compose/k8s manifest | Mọi ngôn ngữ (chỉ manifest) | Monorepo nhiều app nhưng không phải service | "Multi-app repository" | Không đánh giá → chỉ gợi ý | 1 pd (P2) |
| Frontend component | Có `components/` + `pages|routes|app/` + (`hooks|stores|features`) | pages→components, không ngược | React/Vue/Next | Thư viện UI (không có pages) | Folder | Dev set | 0,5 pd |
| Folder-based modules | Luôn có (FACT) | — | Mọi | — | — | — | có sẵn |

Tổng P1: ~4–5 pd (gồm UI panel "Why we think this").

## 6. Repository Suitability

### 6.1 Trước scan (từ API Git host / `git ls-remote`, rẻ) và sau scan (từ clone)

| Tín hiệu | Thời điểm | Cách đo | Ảnh hưởng |
|---|---|---|---|
| Ngôn ngữ chính | sau scan | tỉ lệ file theo đuôi | TS/JS → AST; khác → Limited/experimental |
| Module system | sau scan | ESM/CJS (đã có trong `repo-selection.md`) | chọn `moduleSyntax` |
| Framework | sau scan | dependency trong manifest (react, next, express, nestjs…) | gợi ý pattern, quy ước |
| Kích thước repo / file nguồn | trước + sau | MB (đã có `maxRepoSizeMb`), số file nguồn | > ngưỡng → bắt buộc mine theo tag |
| Số commit | sau scan | `git rev-list --count` | ước lượng chi phí |
| Tag/release | trước + sau | số tag semver | 0 tag → Compare theo commit (nâng cao) |
| Monorepo | sau scan | workspaces / pnpm-workspace / lerna | folder view theo package |
| Dependency coverage | **sau mine** snapshot đầu | % file có cạnh nội bộ; số specifier không resolve | < 40 % → mặc định Folder view |
| Ước lượng chi phí mining | sau scan | commits × file × hệ số (hiệu chỉnh từ benchmark [15](15-system-architecture-and-mining-worker.md)) | hiển thị thời gian ước tính |

### 6.2 Kết luận hiển thị

| Mức | Điều kiện | UI |
|---|---|---|
| **Supported** | TS/JS ≥ 70 % file nguồn, có tag, file nguồn ≤ ngưỡng, coverage ≥ 60 % | Đủ mọi view |
| **Partially Supported** | TS/JS nhưng coverage 40–60 %, hoặc monorepo, hoặc > ngưỡng (mine theo tag) | Mọi view + cảnh báo coverage; pattern tối đa Moderate |
| **Limited** | Ngôn ngữ regex (Java, C#, Python…) hoặc coverage < 40 % | Folder view mặc định; components gắn nhãn experimental; pattern tối đa Weak |
| **Unsupported** | Không có file nguồn nhận dạng được, repo rỗng, hoặc vượt giới hạn cứng | Chỉ thông tin repo + lý do |

Mỗi kết luận kèm **lý do dạng danh sách** (vd. "Java: dependency đọc bằng regex, chưa được đánh giá; 0 tag: Compare theo commit").

## 7. Đánh giá (evaluation) cho phần mới
- Folder view: không cần đánh giá mới (đã có số paper).
- Pattern evidence: dev set nhỏ (repo của nhóm + ArchTime BE), báo cáo như **kiểm thử chức năng**, không như kết quả nghiên cứu.
- Extractor v2: nếu còn thời gian (P2), chạy protocol EX-P1 (nhánh `feat/phase1-extractor-ground-truth`, 2 annotator không dùng AI, mẫu held-out seed 2027) → con số recall độc lập. Không bắt buộc cho bảo vệ.
