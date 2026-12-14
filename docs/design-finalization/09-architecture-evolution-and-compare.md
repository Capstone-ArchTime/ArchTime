# 09 — Architecture Evolution & Compare

> As-Is (origin/Develop): `GET /:id/snapshots/compare` (node/edge mức file), FE `compare-graph.ts` (đồ thị thư mục), `GET /:id/architecture/match` → `matchComponents()` với 7 loại `kept | renamed | split | merged | restructured | removed | added` dựa trên file chung, `EVIDENCE_RULE.minPartFiles`; `anchorSequence` (tolerance 0.02) trong RQ2; #103: "After" luôn mới hơn "Before", mặc định bản mới nhất. Mỗi snapshot = 1 commit đã mine.

## 1. Khái niệm (thống nhất cho UI, report, DB)

| Khái niệm | Định nghĩa | Lưu ở |
|---|---|---|
| Snapshot | Đồ thị phụ thuộc file-file tại một commit đã mine | `snapshots` (giữ) |
| Git Tag / Release | Tên tag trên commit (release = tag semver) | snapshot `versionLabel` (có) |
| Milestone | Snapshot được chọn làm mốc so sánh: tag release, hoặc commit PM đánh dấu | `architecture_versions` |
| **Architecture Version** | Milestone **kèm** mapping component đã tính (method version ghi rõ) và tùy chọn model curated | `architecture_versions` (**mới**, mỏng: tham chiếu snapshot + mapping) |
| PM-confirmed milestone | Architecture Version có `confirmedBy/At` — dùng cho timeline "chính thức" và onboarding | trường trên `architecture_versions` |
| Architecture timeline | Dãy Architecture Version theo thời gian + thay đổi giữa các bước liên tiếp | tính từ versions + change records |
| Change | Liên kết component giữa 2 version với `kind` ∈ 7 loại (+ phân loại bổ sung §3) | tính khi compare; review lưu ở `change_reviews` |

## 2. Phân cấp so sánh

| Level | Nội dung | Nguồn |
|---|---|---|
| **1. Architecture Summary** | Đếm theo loại thay đổi, số cạnh component thêm/bớt, thay đổi layer, finding conformance mới, độ chắc chắn tổng | `matchComponents` + diff cạnh component |
| **2. Component & Dependency** | Danh sách thay đổi; sơ đồ before/after side-by-side hoặc overlay; bảng mapping before→after với % file chung | `matching.ts`, `bridge.ts` |
| **3. Source Code Evidence** | File di chuyển/thêm/xóa (`detectMoves`), commit evidence giữa 2 mốc, link Git host | `EvidenceModel`, `compare-graph`, `bridge.ts` |

## 3. Phân loại thay đổi: identity ≠ modification

7 loại hiện có trả lời câu hỏi **identity** (component trước và sau có phải "cùng một thứ" không). Bổ sung các **thuộc tính modification** trên các liên kết `kept`/`renamed` (không đổi thuật toán đã đánh giá — chỉ tính thêm trên kết quả):

| Thuộc tính | Định nghĩa vận hành | Ghi chú |
|---|---|---|
| Modified (membership) | Jaccard file của cặp < 0,8 hoặc ≥ 5 file thêm/bớt | ngưỡng giả định, hiệu chỉnh dev set |
| Moved files | file chuyển giữa component (từ `detectMoves`) | đã có hàm |
| Dependency changes | cạnh component vào/ra thêm/bớt, kèm số cặp file | `bridge.ts` |
| Breaking relationship change | cạnh bị bỏ mà trước đó có ≥ k cặp file, hoặc đảo chiều phụ thuộc | mới |
| Layer change | role/layer suy ra khác giữa 2 version | `naming.ts` |
| Responsibility change | mô tả component (LLM) khác → **chỉ gợi ý**, nhãn INFERENCE | không dùng làm sự thật |
| Architecture-level impact | thay đổi có làm đổi pattern evidence / tạo finding conformance mới không | [06](06-architecture-extraction-design.md), [08](08-component-editor-and-conformance.md) |

## 4. Xử lý hạn chế precision (0,34) và κ thấp (0,21)

Nguyên tắc: **không trình bày thay đổi tự phát hiện như sự thật đã xác nhận**.

| Biện pháp | Cơ sở | Hiển thị |
|---|---|---|
| Nhãn trạng thái mỗi change: `Detected` (mặc định) → `Confirmed` / `Rejected` bởi PM | precision 0,34 | chip màu; Summary đếm riêng "đã xác nhận" |
| Nhãn độ chắc chắn theo bằng chứng | sự kiện component < 5 file có precision 0,20 (post hoc) | `Low evidence` cho add/remove/split/merge chạm component < 5 file hoặc `minPartFiles` sát ngưỡng |
| Change filter v2 (nếu PO bật, [06 §4](06-architecture-extraction-design.md#4-pipeline-đề-xuất-khả-thi-45-tuần)) | post hoc | ẩn mặc định thay đổi nhỏ/nhấp nháy, nút "Show minor changes" |
| Ghi chú phương pháp ở Summary | κ 0,21: định nghĩa "thay đổi thật" mơ hồ | "Detected changes are suggestions: in our evaluation about 1 in 3 reported changes was confirmed by annotators." |
| AI giải thích chỉ trên change đã phát hiện, có citation | RQ3 | không cho AI tự phát hiện thay đổi |

## 5. UX Compare (trong Evolution lens)

```
┌ Evolution lens ───────────────────────────────────────────────────────────────┐
│ Timeline:  v1.0 ─── v1.1 ─── v1.2 ─── v1.3   (● confirmed  ○ detected)          │
│ Compare [v1.2 ▾] → [v1.3 ▾]   Mode: (•) Side-by-side ( ) Overlay   [Show minor] │
├ Summary: 1 split · 1 renamed · 2 added (1 low evidence) · 0 removed · +3/−1 deps │
│          Pattern: Layered Strong → Strong · New conformance findings: 1         │
├───────────────────────────────┬───────────────────────────────────────────────┤
│ Before v1.2                    │ After v1.3                                     │
│ [Billing]──▶[Payments]         │ [Billing]──▶[PaymentGateways] [PaymentOrders]  │
├───────────────────────────────┴───────────────────────────────────────────────┤
│ Changes                         │ Evidence panel                                │
│ ▸ Payments → split (Detected)   │ 14 files moved · commits: 3f2a… "split payOS" │
│   [Confirm] [Reject] [Explain]  │ deps +payOS→signatures  −vnpay→orders          │
└─────────────────────────────────────────────────────────────────────────────────┘
```

| Yêu cầu | Thiết kế |
|---|---|
| Version selector | Danh sách Architecture Version; mặc định **2 tag gần nhất** (After = mới nhất, giữ #103) |
| Không có tag | Chế độ nâng cao chọn commit (giữ hiện tại) |
| Version chưa có mapping | Nút "Compute architecture for this version" → job `abstract` hiện có |
| Side-by-side / overlay | Overlay: node màu theo loại thay đổi, cạnh xanh/đỏ thêm/bớt |
| Component mapping | Bảng before→after + % file chung |
| Dependency impact | Cạnh bị ảnh hưởng, component downstream (theo đồ thị component) |
| Evidence panel | Level 3 |
| AI explanation | Nút "Explain" → mentor với context = change + evidence; câu trả lời có citation commit |
| PM confirmation | Confirm/Reject có ghi chú → `change_reviews`; audit |
| Uncertain labels | `Detected`, `Low evidence` |

## 6. Ổn định giữa version
Compare dùng mapping **anchored** theo chuỗi version (`anchorSequence`, tolerance 0,02 — đúng cấu hình RQ2 đã đánh giá) khi các version được tính tuần tự; nếu một version được tính rời, ghi `anchoredFrom: null` và hiển thị "not anchored". Không đổi tham số.

## 7. Ảnh hưởng nghiên cứu
Level 1–3, nhãn, PM review, overlay: **No research impact** (trình bày trên kết quả `matchComponents`). Change filter v2: thuộc Product V2 ([19](19-research-protection.md)).
