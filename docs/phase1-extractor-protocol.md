# Phase 1: độ tin cậy của dữ liệu phụ thuộc (protocol)

| | |
|---|---|
| Phiên bản | 1.0, ngày 2026-12-03. Viết **trước khi** gán nhãn tập test và trước khi sửa extractor. |
| Mã thí nghiệm | `EX-P1-v1`: extractor hiện tại (hồ sơ `es-import`, đã đóng băng cho RQ1). `EX-P1-v2`: extractor có alias resolution, đóng băng trước khi chấm trên tập test. |
| Liên quan | [extractor-evaluation-report.md](extractor-evaluation-report.md) (cách chấm TP/FP/FN, micro/macro), [evaluation-protocol.md](evaluation-protocol.md) §3.3 |
| Mã nguồn | `BE/src/domain/evaluation/extractor.ts`, `BE/scripts/extractor-eval.ts` |

## 1. Vì sao có Phase 1

Paper hiện tại báo cáo rằng đồ thị phụ thuộc chỉ chứa khoảng 37% số cạnh mà nhãn ghi nhận. Mọi bước sau (gom cụm, phát hiện thay đổi, mentor) đều dựa trên đồ thị này. Có hai vấn đề:

1. Ground truth cũ được tạo với sự trợ giúp của mô hình ngôn ngữ, nên không phải là nhãn độc lập của người.
2. Không biết cạnh bị mất thuộc loại nào: import tương đối (`./x`) hay alias (`@/x`, tên package trong workspace, alias của bundler).

Kết quả 37% **được giữ nguyên** như giới hạn của phiên bản cũ. Phase 1 không viết lại con số đó. Phase 1 đo lại trên một tập file mới, do người gán nhãn độc lập, rồi mới sửa extractor.

## 2. Câu hỏi đo

- **Q1.** Trên tập test độc lập, extractor đạt precision, recall và F1 bao nhiêu (micro và macro qua 5 repo)?
- **Q2.** Recall khác nhau thế nào giữa cạnh viết bằng đường dẫn tương đối và cạnh viết bằng alias? Recall trên cạnh alias được dùng làm **độ chính xác alias resolution**.
- **Q3.** Extractor đọc được bao nhiêu phần trăm số file trong mẫu (**coverage**)? File không được đọc thì không sinh cạnh nào, kể cả cạnh sai.
- **Q4.** Hai người gán nhãn độc lập đồng thuận đến mức nào (Jaccard trên tập cạnh, trước khi hoà giải)?

Mỗi câu được trả lời cho cả `EX-P1-v1` và `EX-P1-v2` **trên cùng một tập test**.

## 3. Dữ liệu: tách dev và test

5 repo và commit giữ nguyên như tập kiểm tra của RQ1, nên một checkout dùng được cho cả hai việc:

| Repo | Commit | Checkout |
|---|---|---|
| outline | `c0288df` | `_checkouts/outline` |
| docusaurus | `4c4ec4a` | `_checkouts/docusaurus` |
| actual | `33912a0` | `_checkouts/actual` |
| react-admin | `f466cf7` | `_checkouts/react-admin` |
| react-router | `5d7962e` | `_checkouts/react-router` |

- **Tập dev:** 200 file trong `BE/eval/extractor/<repo>.json` (seed 2026, 40 file mỗi repo).
  - Được dùng tự do để viết và gỡ lỗi resolver: xem cạnh bị mất, thử cấu hình alias, chạy lại nhiều lần.
  - Số liệu trên tập dev **không** được báo cáo như kết quả.
- **Tập test (held-out):** 200 file mới, 40 file mỗi repo, seed 2027, nằm trong `BE/eval/extractor-v2/<repo>.json`.
  - Pool của tập test **loại trừ** mọi file đã có trong tập dev (`--exclude`).
  - Tập test **không ai được mở để chấm** cho đến khi `EX-P1-v2` được đóng băng (§6).
  - Người viết resolver không được xem nhãn của tập test.

Lệnh tạo tập test (đã chạy, xem §9):

```
cd BE
npm run extractor-eval -- sample --checkout ../../../_checkouts/<repo> --repo <repo> --n 40 --seed 2027 \
  --exclude eval/extractor/<repo>.json --sheet-version 2 --out eval/extractor-v2/<repo>.json
```

## 4. Gán nhãn

### 4.1 Định dạng phiếu (format 2)

Mỗi file trong mẫu bắt đầu là `null`. Người gán nhãn thay `null` bằng danh sách các phụ thuộc. Mỗi phụ thuộc ghi cả file đích và chuỗi import viết trong mã nguồn:

```json
"files": {
  "app/components/Editor.tsx": [
    { "target": "app/stores/DocumentsStore.ts", "specifier": "~/stores/DocumentsStore" },
    { "target": "app/components/Button.tsx", "specifier": "./Button" }
  ],
  "app/utils/time.ts": []
},
"unresolved": {
  "app/components/Editor.tsx": [
    { "specifier": "virtual:icons", "reason": "module sinh lúc build, không có file trong repo" }
  ]
}
```

- `[]` nghĩa là file không phụ thuộc file nào của repo. `null` nghĩa là chưa gán nhãn.
- `unresolved` chứa các import trỏ vào repo nhưng người gán nhãn không xác định được file. Mục này dùng để ghi lại, **không** được tính là cạnh và không ảnh hưởng điểm.
- Phiếu format 1 cũ (danh sách đường dẫn) vẫn đọc được; cạnh không có `specifier` được xếp loại `unknown`.

### 4.2 Quy tắc

Quy tắc đầy đủ nằm trong trường `rules` của phiếu (`LABEL_RULES_V2`). Tóm tắt:

1. **Tính:** `import`, `import type`, `export … from`, `require()`, `import()` với chuỗi cố định, ở mức module.
2. **Đích:** file JS/TS của repo, không phải test, build output, file khai báo `.d.ts` hay `node_modules`. Bỏ package npm và module có sẵn của Node.
3. **Alias:** đọc `tsconfig`/`jsconfig` (`paths`, `baseUrl`), `package.json` (`imports`, `exports`, `workspaces`) và cấu hình bundler (Vite, webpack, Babel) để tìm file đích.
4. **Re-export qua `index.ts`:** cạnh đi tới file `index` được import, không đi tiếp tới file mà `index` re-export.
5. **Không đoán.** Không chắc thì ghi vào `unresolved` kèm lý do.

### 4.3 Độc lập

- Hai người (A và B) gán nhãn **cùng 200 file**, mỗi người trên bản sao riêng của phiếu (§9).
- **Không dùng** đầu ra của ArchTime, của extractor, hay bất kỳ trợ lý mô hình ngôn ngữ nào (ChatGPT, Claude, Copilot chat, v.v.) để tạo hoặc kiểm tra danh sách. Gợi ý tự động hoàn thành mã cũng phải tắt khi gán nhãn.
- **Được dùng:** đọc mã nguồn, tìm kiếm văn bản, và Go to Definition của trình soạn thảo, nhưng phải mở file đích để xác nhận. Go to Definition dùng cùng bộ phân giải TypeScript với extractor, nên có thể làm hai bên sai giống nhau. Điểm này được ghi là mối đe doạ (§8).
- A và B không trao đổi về nhãn cho đến khi cả hai nộp phiếu. Không commit phiếu cá nhân lên nhánh chung trước thời điểm đó.
- Ghi lại thời gian gán nhãn mỗi repo (phút), để báo cáo chi phí.
- Người viết resolver cho `EX-P1-v2` **không** được là người gán nhãn tập test.

### 4.4 Đồng thuận và hoà giải

1. Sau khi cả hai nộp, chạy `extractor-eval agree` cho từng repo. Ghi Jaccard **trước khi hoà giải** vào trường `agreement` của phiếu cuối.
2. Một người thứ ba (không phải A, B hay người viết resolver) quyết định các file bất đồng, dựa trên mã nguồn. Người này không được xem đầu ra của extractor.
3. Phiếu cuối nằm ở `BE/eval/extractor-v2/<repo>.json`, `labeledBy` ghi A, B và người hoà giải.
4. Nếu Jaccard của một repo dưới 0,80, nhóm xem lại quy tắc, ghi nguyên nhân vào phần thảo luận và **giữ nguyên số đo trước hoà giải**. Không gán nhãn lại để nâng chỉ số.

## 5. Chỉ số

| Chỉ số | Định nghĩa | Nguồn |
|---|---|---|
| P, R, F1 | Trên cạnh có hướng file → file xuất phát từ file trong mẫu; micro và macro | `report.md`, `results.json`, `summary.csv` |
| Recall theo loại | Recall riêng cho cạnh `relative` (specifier bắt đầu bằng `./` hoặc `../`) và `alias` (mọi specifier khác) | `results.json` → `byRepository[].recallByClass`; cột `kind` của `edges.csv` |
| Độ chính xác alias resolution | Recall trên cạnh `alias` | như trên |
| Coverage | Số file đã gán nhãn mà extractor đọc được / số file đã gán nhãn | `byRepository[].coverage` |
| Import chưa xác định | Số mục trong `unresolved` | `byRepository[].unresolvedByLabeller` |
| Đồng thuận | Jaccard giữa A và B trước hoà giải | `extractor-eval agree` |

Precision **không** được tách theo loại, vì cạnh dự đoán không mang specifier.

Mỗi con số báo cáo kèm số đếm (TP/(TP+FN)). Khoảng tin cậy 95% sẽ tính bằng bootstrap theo file (lấy mẫu lại file trong mẫu, 10 000 lần). Script cho phần này **chưa viết**; khi viết sẽ ghi vào mục 9.

**Không đặt ngưỡng đạt/không đạt.** Phase 1 đo, không chọn tham số. Kết quả `EX-P1-v1` và `EX-P1-v2` được báo cáo cạnh nhau, kể cả khi v2 không tốt hơn.

## 6. Đóng băng và thứ tự

1. Tạo tập test (đã xong, §9). Giao phiếu cho A và B.
2. Song song: người viết resolver làm việc **chỉ trên tập dev**.
3. Đóng băng `EX-P1-v2`: ghi commit của BE vào mục 9, gắn tag `ex-p1-v2`. Sau thời điểm này, extractor không được sửa cho đến khi có kết quả.
4. Hoà giải tập test (§4.4), chạy `validate` cho từng phiếu, sửa đến khi không còn lỗi.
5. Chấm một lần:
   ```
   npm run extractor-eval -- score --syntax es-import \
     --truth eval/extractor-v2/outline.json --checkout <outline> ... (đủ 5 repo) \
     --out extractor-results/EX-P1-v1
   ```
   Sau đó chạy lại cùng lệnh trên commit đã đóng băng, ghi vào `extractor-results/EX-P1-v2`.
6. Nếu sau khi chấm mà sửa extractor, phiên bản mới là `EX-P1-v3`. Kết quả của nó trên tập test này phải ghi là **post hoc**, hoặc phải đo trên một tập test mới (seed khác, loại trừ cả hai tập hiện tại).

## 7. Báo cáo

- Bảng chính gồm P, R, F1, recall relative, recall alias, coverage cho v1 và v2, theo repo và micro/macro, kèm Jaccard trước hoà giải.
- Ghi rõ v1 là extractor đã sinh mọi kết quả RQ1–RQ3 trong paper hiện tại.
- Con số 37% cũ được giữ như kết quả lịch sử của tập dev, có ghi chú rằng nhãn đó có trợ giúp của mô hình ngôn ngữ.
- Không suy ra rằng gom cụm hay RQ2 tốt lên chỉ vì đồ thị đầy đủ hơn. Điều đó cần chạy lại ở Phase 2, với mã thí nghiệm riêng.

## 8. Mối đe doạ

- **Go to Definition dùng cùng bộ phân giải với extractor.** Lỗi chung của TypeScript language service có thể xuất hiện ở cả nhãn và dự đoán, làm recall cao lên. Giảm nhẹ: bắt mở file đích và đọc cấu hình alias; người hoà giải đọc mã nguồn trực tiếp.
- **Người gán nhãn là thành viên nhóm.** Họ biết hệ thống và có thể có kỳ vọng về kết quả. Giảm nhẹ: không cho xem đầu ra extractor, người viết resolver không gán nhãn. Phase 6 sẽ nhờ người ngoài nhóm gán nhãn.
- **5 repo đều là TypeScript/React có cấu hình alias.** Kết quả không đại diện cho dự án CommonJS hay dự án không có alias.
- **40 file mỗi repo.** Số cạnh alias trong một repo có thể nhỏ, khiến recall alias theo repo dao động mạnh. Vì vậy báo cáo số đếm và gộp micro.
- **Import động với chuỗi không cố định** không có trong nhãn, nên extractor không bị phạt khi bỏ qua chúng.

## 9. Nhật ký

| Ngày | Việc | Chi tiết |
|---|---|---|
| 2026-12-03 | Thêm format 2, `--exclude`, recall theo loại, coverage vào `extractor-eval` | test: `BE/tests/extractor-eval.test.mjs` (các test "Phase 1") |
| 2026-12-03 | Tạo tập test seed 2027 | `BE/eval/extractor-v2/<repo>.json`; bản sao cho A và B trong `BE/eval/extractor-v2/annotator-A/`, `annotator-B/` |
| | Đóng băng `EX-P1-v2` | commit BE: _chưa có_ |
| | Jaccard trước hoà giải | _chưa có_ |
| | Chấm `EX-P1-v1`, `EX-P1-v2` | _chưa có_ |
