# Protocol đánh giá ArchTime v2 (BẢN NHÁP)

| | |
|---|---|
| ID | EV-v2-draft-1 |
| Ngày | 2026-12-03 |
| Trạng thái | **Nháp, chờ nhóm duyệt.** Chưa có quyết định nào được đóng băng. Chưa chọn repo, chưa chạy gì trên tập test v2. |
| Thay cho | Không thay. Protocol v1 ([rq1-protocol.md](rq1-protocol.md), [rq2-protocol.md](rq2-protocol.md)) và mọi kết quả v1 giữ nguyên |
| Căn cứ | Bản thăm dò `Document/Paper/v2-exploration-2026-12-03/README.md`, đánh giá theo LLM guidelines (`Paper/lncs/llm-guidelines-report.md`), [phase1-extractor-protocol.md](phase1-extractor-protocol.md) |

## 0. Vì sao cần v2

Bản thăm dò ngày 03/12 (post hoc, trên tập test C11 đã dùng) cho thấy năm điều:
1. Phân giải alias tăng số cạnh 1.3–3.3 lần nhưng **làm ARI giảm** (0.47 → 0.34). Nguyên nhân là import qua workspace package gộp các package lại với nhau.
2. Trên graph đóng băng, clustering cho trung bình 48 thành phần (mục tiêu là 8–15), vì các thư mục rời rạc không gộp được.
3. MoJoFM thưởng cho việc chia vụn: thư mục độ sâu 4 có 150 thành phần mà vẫn đạt MoJoFM 87.8.
4. Tham chiếu được định nghĩa bằng tiền tố đường dẫn, nên về bản chất là một phân hoạch thư mục.
5. Tập dev chỉ có một repo có tham chiếu.

Tập test C11 không được dùng để chỉnh v2. Mọi thay đổi phải được chỉnh trên tập dev v2, sau đó đánh giá **một lần** trên tập test v2 mới.

## 1. Câu hỏi nghiên cứu (đề xuất)

| RQ | Câu hỏi | Khác v1 |
|---|---|---|
| RQ0 | Extractor v2 tìm được bao nhiêu dependency (theo loại relative/alias)? | Ground truth do hai người gán nhãn độc lập, không có LLM (Phase 1, seed 2027) |
| RQ1 | Ở **cùng độ mịn**, cách nhóm của ArchTime khớp tham chiếu hơn baseline thư mục không, đặc biệt trên các file **không** theo thư mục? | Thước đo chính ARI; khớp số thành phần; tách tập "ngoại lệ thư mục" |
| RQ2 | ArchTime phát hiện thay đổi kiến trúc chính xác đến đâu? | Ngưỡng kích thước và hysteresis chốt trên dev; hướng dẫn đếm thay đổi được sửa để tăng κ |
| RQ3 | Grounding có giảm claim không căn cứ không, có ổn định qua các model và lần chạy, và có bị ảnh hưởng bởi rò rỉ dữ liệu không? | Thêm một model open-weight, lặp 3 lần, thêm repo ít phổ biến để kiểm tra rò rỉ |
| RQ4 | ArchTime có giúp người mới trả lời câu hỏi kiến trúc đúng hơn hoặc nhanh hơn không? | Mới: user study nhỏ |

## 2. Tập dev và tập test

**Nguồn ứng viên:** repo JS/TS mã nguồn mở. Điều kiện:
- ít nhất 80% JS/TS, 200–3.000 file nguồn;
- ít nhất 10 tag release;
- có tài liệu kiến trúc công khai;
- **chưa có trong C11 hoặc tập dev v1**.

Ít nhất 40% số repo phải là monorepo hoặc dùng `tsconfig paths`, vì đây là chỗ extractor v1 hỏng.

**Quy trình chọn (chống chọn lọc theo ý muốn):**
1. Nhóm lập danh sách ứng viên (đề cử dưới đây) và ghi vào bảng **trước khi** clone.
2. Kiểm tra tiêu chí bằng `git ls-tree`, ghi số liệu thật như [repo-selection.md](repo-selection.md). Loại repo không đạt, ghi lý do.
3. Xếp các repo đạt theo thứ tự ngẫu nhiên với **seed 2028** (mulberry32, như các bước lấy mẫu khác). Lấy 4 repo đầu cho **dev**, 5 repo kế tiếp cho **test**.
4. Ghi commit cố định của từng repo. Sau bước này không đổi danh sách.

**Đề cử ban đầu (chưa kiểm tra số liệu, có thể sai tiêu chí):**

| Repo | Ghi chú cần kiểm tra |
|---|---|
| excalidraw/excalidraw | monorepo `packages/` |
| hoppscotch/hoppscotch | monorepo, alias |
| tldraw/tldraw | monorepo, có thể quá lớn |
| payloadcms/payload | monorepo, có thể quá lớn |
| directus/directus | monorepo |
| vitest-dev/vitest | monorepo |
| mermaid-js/mermaid | monorepo |
| Kong/insomnia | monorepo |
| strapi/strapi | có thể quá lớn |
| immich-app/immich (`web/`) | chỉ phần web, SvelteKit |
| (một repo ít phổ biến, < 500 sao) | để kiểm tra rò rỉ dữ liệu ở RQ3 |

## 3. Kiến trúc tham chiếu

- Vẫn viết theo tiền tố đường dẫn (như v1), do **hai người độc lập**, sau đó hòa giải. Đo độ đồng thuận trước khi hòa giải.
- **Mới:** mỗi người đánh dấu thêm **ngoại lệ mức file**, tức file mà vai trò không khớp với thư mục chứa nó (ví dụ một tiện ích auth nằm trong `utils/`). Ngoại lệ phải có lý do viết ra.
- Báo cáo RQ1 trên toàn bộ file và **riêng trên tập file ngoại lệ**. Đây là nơi duy nhất cách nhóm dựa trên dependency có thể vượt baseline thư mục một cách có ý nghĩa.
- Tham chiếu được viết **trước khi** chạy ArchTime trên repo đó và không được xem output của ArchTime. Đây là điều kiện bắt buộc.

## 4. Thước đo và so sánh

- **Chính:** ARI trên các file tham chiếu bao phủ. **Phụ:** MoJoFM theo cả hai chiều, kèm số thành phần.
- **Khớp độ mịn:** với mỗi mốc, chọn độ sâu thư mục có số thành phần gần nhất với số thành phần của ArchTime. Báo cáo thêm thư mục ở mọi độ sâu 1–5, như thông tin, không dùng để kiểm định.
- **Baseline:**
  - thư mục khớp độ mịn;
  - thư mục theo protocol v1;
  - clustering không anchoring;
  - **nhóm ngẫu nhiên** cùng số thành phần (cận dưới).
- **Kiểm định:** Wilcoxon theo repo, Holm cho toàn bộ họ kiểm định đã đăng ký. Báo cáo kèm rank-biserial r.

## 5. Thay đổi phương pháp được phép chỉnh trên dev

Mỗi mục phải được chốt (ghi commit BE) trước khi chạy test v2:

| Thành phần | Ứng viên | Chỉnh trên |
|---|---|---|
| Extractor | `all-static` + phân giải alias (tsconfig `paths`, `package.json` `imports`/`exports`, tên workspace package), barrel nối tới file định nghĩa | Ground truth Phase 1 (seed 2027) |
| Trọng số cạnh | cạnh qua ranh giới workspace package nhân hệ số w_pkg ∈ {0, 0.25, 0.5, 1} | dev v2 |
| Clustering | (a) nối nút thư mục với thư mục cha để gộp được nhóm rời rạc; (b) phân cấp: package trước, Louvain bên trong | dev v2 |
| Co-change | thêm cạnh co-change (Jaccard theo commit, cửa sổ N commit) với trọng số w_cc | dev v2 |
| RQ2 | ngưỡng kích thước tối thiểu, hysteresis 2 mốc | dev v2 (RQ2 v1 đã gợi ý ngưỡng 5 file, nhưng chọn sau khi xem test nên phải chọn lại trên dev) |
| LLM refinement | chỉ đặt tên và mô tả (đánh giá bằng người, mục 6), **hoặc** đề xuất gộp/tách có kiểm chứng modularity, báo cáo như ablation | dev v2 |

### 5a. Đã cài đặt (03/12/2026, chưa commit, mặc định tắt)

| Phần | Mã | Bật bằng |
|---|---|---|
| Extractor v2 | `DependencyExtractor.extractorOptions('v2')`, `domain/architecture/aliasResolver.ts` (`aliasConfigFrom`, `resolveGraphAliases`, `workspacePackageDirs`). Snapshot lưu `extractor` và `packageDirs` | `ARCHTIME_EXTRACTOR=v2` (mine lại project) |
| Grouping v2 | `domain/architecture/clusterV2.ts` (`clusterHierarchical`), `coChange.ts`, `infrastructure/services/CoChangeSource.ts`. `cluster.ts` có thêm `folderHierarchy` (mặc định 0, giữ v1). Mapping lưu `algorithmVersion = cluster-hierarchical-2` | `ARCHTIME_GROUPING=v2` |
| Thay đổi v2 | `domain/architecture/changeFilter.ts` (`minFiles` 5, flicker), áp dụng trên Architecture Map (lineage). Compare và mọi script RQ giữ v1 | `ARCHTIME_CHANGES=v2` |
| Mentor v2 | `domain/mentor/claimSupport.ts` (FACT phải có thuật ngữ chung với evidence của commit được trích dẫn) | `ARCHTIME_MENTOR_CHECK=v2` |
| Cấu hình LLM | `LLM_TEMPERATURE`, `LLM_MAX_TOKENS`. Model open-weight qua `LLM_PROVIDER=openai-compatible`, `LLM_BASE_URL=http://localhost:11434/v1` (Ollama), `LLM_MODEL=<tên>` | biến môi trường |

`ARCHTIME_METHOD=v2` bật cả bốn phần. Không đặt gì thì mọi thứ chạy như v1 đóng băng; các script `rq1`/`rq2`/`extractor-eval` không đổi. Test: `BE/tests/method-v2.test.mjs`. Kết quả thử nghiệm ban đầu (post hoc, trên C11): `Document/Paper/v2-exploration-2026-12-03/README.md`, phần 2.

## 6. Đánh giá phần LLM

Phần này đáp ứng các mục bắt buộc trong `llm-guidelines-report.md`:
- Ghi model, ngày chạy, temperature, max tokens, JSON mode, đường truy cập. Lưu toàn bộ prompt và câu trả lời, kể cả các lần thử lại của refinement.
- **Tên thành phần:** hai người chấm mỗi tên là đúng, mơ hồ hay sai lệch. Báo cáo κ.
- **RQ3:**
  - `gemini-3.1-flash-lite` và một model open-weight chạy cục bộ (ví dụ qua Ollama), cùng prompt;
  - mỗi câu hỏi 3 lần, báo cáo độ dao động giữa các lần;
  - một repo ít phổ biến để so sánh C0 (rò rỉ dữ liệu).
- Mọi chỗ dùng LLM trong quy trình nghiên cứu (gợi ý nhãn RQ1-B theo [rq1b-assisted-annotation.md](rq1b-assisted-annotation.md), nếu được duyệt) phải được ghi rõ trong paper.

## 7. RQ4: user study (phác thảo)

- 8–12 người tham gia chưa từng xem repo (sinh viên năm 3–4 hoặc dev mới). Phân nhóm ngẫu nhiên, thiết kế within-subject với 2 repo, đối trọng thứ tự.
- **Điều kiện:** ArchTime, so với Git + IDE + chatbot thường.
- **Nhiệm vụ:** 6 câu hỏi kiến trúc và lịch sử, có đáp án chuẩn viết trước. Thêm 1 nhiệm vụ "tìm nơi cần sửa cho tính năng X".
- **Đo:** độ đúng, thời gian, NASA-TLX, phỏng vấn ngắn.
- Cần xin phép theo quy định nghiên cứu có người tham gia của trường.

## 8. Thứ tự thực hiện

1. Hoàn tất ground truth Phase 1. Chốt extractor v2.
2. Chọn repo dev và test v2 theo mục 2. Viết tham chiếu cho dev (và cho test, trước khi chạy).
3. Chỉnh mục 5 trên dev. Chốt và ghi commit.
4. Chạy test v2 một lần (RQ0–RQ3).
5. User study (RQ4).

## 9. Câu hỏi nhóm cần quyết định

- Giữ phạm vi JS/TS hay mở thêm ngôn ngữ?
- Model open-weight nào chạy được trên máy nhóm?
- Có đủ người để viết tham chiếu độc lập (2 người × 9 repo) không? Nếu không, giảm còn 3 dev + 4 test.
- Nộp bản v1 hiện tại trước (đóng khung lại theo mentor), hay chờ v2?
