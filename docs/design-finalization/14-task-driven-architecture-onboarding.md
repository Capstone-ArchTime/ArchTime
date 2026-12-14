# 14 — Task-driven Architecture Onboarding (use case xuyên suốt)

> Đây là chức năng nối mọi trụ: **task thật → kiến trúc liên quan → kiến thức cần có → đóng góp → PM duyệt**. Tái dùng: `domain/tasks/impact.ts` (component bị ảnh hưởng bởi commit của task), `TaskContextPack` (`domain/agent/context.ts`), `task_commits`, `bridge.ts`, onboarding plan, mentor.

## 1. Use case: "Implement VNPay Refund Functionality"

**Bối cảnh demo (đề xuất, Q-06):** project "ArchTime BE" (chính repo ArchTime). Repo có `VnpayGateway` (`BE/src/infrastructure/billing/gateways.ts`), ký HMAC (`domain/billing/signatures.ts`), `BillingUseCases`, `BillingModels` (orders), route `/api/billing/vnpay/ipn|return`, policy không hoàn tiền LI-10, **chưa có refund** → task có thật, kiến trúc có thật, newcomer phải hiểu đúng các ranh giới (gateway ↔ use case ↔ order model ↔ reconcile).

| Liên kết | Ví dụ cụ thể | Ai tạo | Cách |
|---|---|---|---|
| Assigned Task | `AT-12 Implement VNPay refund` (native) hoặc Jira `PAY-12` | PM | thủ công |
| Relevant Component | "Payment gateways" (`BE/src/infrastructure/billing/`), "Billing use cases" (`BE/src/application/use-cases/billing/`) | **AI/heuristic đề xuất → PM xác nhận** | §2 |
| Related Dependencies | Billing use cases → Payment gateways → signatures; Billing use cases → BillingModels | Tự động suy ra | cạnh component từ snapshot |
| Architecture Version | v1.3.0 (`a5cbe9c`) | Tự động (version mới nhất khi tạo link) | ghim vào ref |
| Relevant Documents | `docs/billing/pricing-policy.md` (LI-10 không hoàn tiền), `docs/billing/payment-setup.md` | PM chọn; AI gợi ý theo tên/đường dẫn | thủ công/gợi ý |
| Related ADRs | ADR "Prepaid, no auto-renew", "Idempotent order apply" (nếu có trong Knowledge Base) | PM chọn; AI gợi ý | gợi ý |
| Related Commits | commit thêm payOS, commit #102 (batch insert) không liên quan → **không** đề xuất | Tự động: commit chạm file của component trong N version gần nhất, xếp theo số file chung | `bridge.ts` / evidence |
| Architecture Changes | "Payments split into PaymentGateways + PaymentOrders" (Detected/Confirmed) | Tự động | change ở [09](09-architecture-evolution-and-compare.md) |
| Required Quiz | Quiz "Billing flow & idempotency" (3 câu, đạt 70 %) | PM | step quiz là prerequisite của step task |
| Blocking Tasks | `AT-10 Add refund status to order model` (5 tuần: dependency FS) | PM | thủ công |
| Affected Components | Sau khi có commit/PR: component thực sự bị chạm (`impact.ts`) — so với component dự kiến | Tự động | sau contribution |
| Reviewer | PM hoặc Member được chỉ định | PM | thủ công |
| Submission Evidence | PR URL + commit hash + ghi chú | Newcomer | [10 §4](10-project-based-onboarding.md#4-first-contribution) |

## 2. Thủ công / tự động / AI / xác nhận

| Loại thông tin | Nguồn | Quy tắc chống liên kết sai |
|---|---|---|
| **Thủ công bởi PM** | task, reviewer, quiz, tài liệu bắt buộc, blocking task | — |
| **Tự động suy ra (FACT)** | dependency của component, version, commit chạm component, change giữa version, component bị ảnh hưởng thực tế sau commit | chỉ từ dữ liệu đã mine; luôn ghi version |
| **AI/heuristic đề xuất** | component liên quan từ tiêu đề/mô tả task; tài liệu/ADR liên quan; thứ tự học | Đề xuất = **xếp hạng lexical** (tên component, `pathPrefixes`, tên file, mô tả) ± LLM diễn giải; mỗi đề xuất kèm **lý do** ("khớp 'vnpay' trong `gateways.ts`, `vnpayPayUrl`") |
| **Cần PM xác nhận** | mọi đề xuất trước khi thành `componentRefs`/`docRefs` hiển thị cho newcomer | trạng thái `suggested` → `confirmed`; newcomer chỉ thấy `confirmed` (hoặc thấy `suggested` với nhãn "chưa xác nhận" nếu PM bật) |

Thêm kiểm tra sau: khi contribution được nộp, so **component dự kiến** với **component bị chạm** (`impact.ts`). Lệch nhiều → hiển thị cho reviewer ("PR chạm `domain/billing/billing.ts` — component Billing domain không có trong task") → giúp PM sửa liên kết cho lần sau.

## 3. Tham chiếu kiến trúc bất biến (sửa đổi 13/12/2026)

### 3.1 Vấn đề đã xác minh
| Bằng chứng (origin/Develop) | Hệ quả |
|---|---|
| `ArchitectureMappingModel.ts:47` unique `{projectId, snapshotId}`; `ArchitectureService.store()` (dòng ~212) dùng `findOneAndUpdate(..., {upsert:true})` | "Generate lại" **ghi đè** mapping cũ của cùng snapshot. Một assignment/quiz/so sánh đang trỏ tới component của mapping cũ sẽ hiển thị grouping khác |
| `MiningService.discardSnapshots` (gọi khi `request.force`, dòng ~404) **xóa** snapshot + evidence của các commit được mine lại | Snapshot mới có `_id` mới, nên mọi tham chiếu `snapshotId` cũ thành mồ côi |
| `SnapshotModel.ts:83` index `{projectId, hash}` **không unique** | Thuận lợi: nhiều snapshot của cùng một commit (khác extractor) có thể cùng tồn tại |
| Doc 14 (bản trước) ghi `modelRevision` nhưng `componentRefs` ở doc 16 không có trường này | Mâu thuẫn giữa hai tài liệu (đã sửa ở [16 §3.13](16-database-design.md)) |

Chỉ thêm `methodVersion` vào key **không đủ**: cùng method vẫn có thể generate lại với tham số khác (`minComponents`) hoặc có `cluster+llm` khác nhau, và việc xóa snapshot vẫn làm mất tham chiếu.

### 3.2 Định danh bất biến

```text
ArchitectureRef (recovered) = {
  projectId, repositoryKey,          // repositoryKey = hash(URL remote đã chuẩn hóa) lưu trên snapshot lúc mine
  commitSha,                         // full SHA
  snapshotId,                        // snapshot cụ thể (extractor + graphHash cố định)
  methodVersion,                     // "extractor:<ver>|cluster:<ALGORITHM_VERSION>|method:v1|v2"
  mappingId, mappingRevision,        // bản mapping bất biến
  componentId,                       // id trong mapping đó
  display: { name, representativeFiles[≤20] }   // để hiển thị/khớp lại khi bản gốc không còn
}
ArchitectureRef (designed) = { projectId, intent: 'target'|'curated', modelRevision, componentKey, display }
```

| Artifact | Bất biến khi nào | Tạo revision mới khi |
|---|---|---|
| Snapshot | luôn (nội dung graph + `graphHash`) | mine lại commit với extractor khác, hoặc `force` |
| Mapping | ngay khi lưu | mọi lần generate/LLM label/sửa tay: **insert** bản mới `mappingRevision+1`, cờ `isCurrent` chuyển sang bản mới. Không bao giờ update tại chỗ |
| Designed model revision | khi `published` | mỗi lần publish (đã có, [16 §3.7](16-database-design.md)) |
| Architecture version | khi được đánh dấu | ghim `snapshotId + mappingId` lúc đánh dấu; generate lại không đổi version cũ |
| Plan version / quiz | khi publish | publish mới ([10 §5.1](10-project-based-onboarding.md#51-ghim-phiên-bản-kế-hoạch-bắt-buộc-sửa-đổi-13122026)) |

### 3.3 Ghim (pin), lưu giữ và thu gom
- **Pin:** collection `artifact_pins {projectId, artifactType: snapshot|mapping|modelRevision|architectureVersion, artifactId, holder: {kind: task|planVersion|quiz|assignment|comparison|changeReview|research, id}}`, unique theo cả bộ. Ghi pin **trong cùng thao tác** tạo tham chiếu (publish plan version, xác nhận componentRef, lưu change review, đánh dấu version, **publish designed model sinh từ recovered/folder**: ghim snapshot + mapping nguồn).
- **Re-mine:** `discardSnapshots` đổi thành: snapshot **có pin** thì **giữ**, gắn `supersededAt`, `supersededBy` và tạo snapshot mới bên cạnh; snapshot không có pin thì xóa như hiện nay. Mine lại **không bao giờ** xóa artifact đang được tham chiếu.
- **Lưu giữ:** artifact có pin được giữ vô thời hạn khi project còn tồn tại. Mapping không phải bản hiện hành, không có pin và cũ hơn 30 ngày thì được thu gom. Snapshot `superseded` không có pin cũng được thu gom.
- **GC job** (worker, hằng ngày): xóa các artifact trên theo lô. Việc "kiểm tra lại pin rồi xóa" **không đủ** khi chạy song song với việc tạo pin (hai transaction ghi hai document khác nhau). Vì vậy mỗi artifact mang `pinCount`; tạo pin tăng `pinCount` có điều kiện `deletingAt: null`, còn GC/re-mine chỉ xóa sau khi đặt `deletingAt` với điều kiện `pinCount: 0`. Cả hai cùng ghi một document nên một bên bị abort ([16 §3.19](16-database-design.md), review cuối N-03). Re-mine `force` áp dụng cùng quy tắc.
- **Xóa project:** xóa mọi thứ (hành vi `purgeProject` giữ nguyên; đây là thao tác rõ ràng của owner, có audit).
- **Research:** các mapping/snapshot dùng trong đánh giá nghiên cứu **không** phụ thuộc DB sản phẩm. Dữ liệu đóng băng là bộ file export + commit + checksum ([19](19-research-protection.md)). Nếu demo dùng DB có dữ liệu RQ thì đặt pin `holder.kind:'research'` cho các artifact đó.
- **Kiểm tra migration:** script đếm tham chiếu mồ côi (ref có `snapshotId`/`mappingId` không tồn tại) phải trả 0 trước và sau mỗi bước.

### 3.4 Khi kiến trúc đổi: remap

| Tình huống | Xử lý |
|---|---|
| Ref trỏ tới **designed component** (khuyến nghị cho task) | Ghim `modelRevision`. Model có revision mới thì ref **giữ nguyên**; UI hiện "Có revision mới r+1" và nút "Xem ở revision mới" (khớp theo `componentKey`, key giữ nguyên khi rename) |
| Ref trỏ tới **recovered component** | Ghim đủ bộ định danh §3.2. Có version mới thì `matchComponents` (theo `representativeFiles`) đề xuất: kept/renamed → gợi ý chuyển; split → mọi phần chứa file đại diện, cờ "review"; merged → component gộp; removed → cờ "stale". **Không tự chuyển trong capstone**; PM bấm "Chuyển tham chiếu" tạo ref mới (ref cũ và pin cũ giữ trong `refHistory`). Tự chuyển là P2 |
| Ghim theo version | Task hiển thị kiến trúc **tại artifact đã ghim**, kèm "Xem ở version mới nhất" có khác biệt |
| Bằng chứng | Mọi thay đổi ref ghi `refHistory {from, to, by, at, reason}` |

## 4. Learning prerequisites từ task
1. Lấy `componentRefs` (confirmed) + hàng xóm bậc 1 trong đồ thị component.
2. Tìm trong plan được giao các step `component/architecture/adr/document/quiz` tham chiếu các component/ADR/tài liệu đó → đề xuất chúng làm **prerequisite của step task**.
3. Nếu thiếu: gợi ý PM "Thêm step đọc ADR-7" / "Thêm quiz về Payment gateways" (P2: mentor soạn nháp quiz, PM duyệt).
4. Thứ tự học = topological order của prerequisite (cùng engine DAG với task).

## 5. "Bắt đầu từ đâu trong code"
**Entry points** trong Task Detail: danh sách file đề xuất, mỗi file có lý do và link Git host:
- File public của component (được import từ component khác nhiều nhất): `gateways.ts` (VnpayGateway).
- File tương tự đã làm việc tương tự (pattern tham chiếu): `vnpayQueryBody` trong `signatures.ts` (gọi API VNPay có ký).
- Điểm tích hợp: `BillingUseCases.ts` (nơi đơn hàng chuyển trạng thái), `billing.routes.ts`.
- Test liên quan: test chứa tên file/hàm (`tests/*billing*`).
Xếp hạng: in-degree trong component + khớp từ khóa task + gần với commit tham chiếu. Nhãn INFERENCE.

## 6. Màn hình

| Màn hình | Mục tiêu | Nội dung chính | Hành động chính | Quyền |
|---|---|---|---|---|
| **Task Detail** | Hiểu task và bắt đầu đúng chỗ | tiêu đề, mô tả, acceptance, trạng thái, assignee, reviewer, version, tabs dưới | Start / Submit contribution | read (+ assignee update) |
| Related Architecture (tab) | Thấy component và phụ thuộc liên quan | mini Explorer focus vào `componentRefs` + bậc 1, version ghim, change gần đây | Mở Explorer | read |
| Required Knowledge (tab) | Biết phải học gì trước | step prerequisite + trạng thái (✓/khóa) | Mở step | own assignment |
| Suggested Learning (tab) | Gợi ý thêm (không bắt buộc) | ADR/doc/commit đề xuất có lý do, nhãn suggested/confirmed | Đánh dấu đã đọc | read |
| Dependency Impact (tab, 5 tuần) | Thấy blocker và tác động | blocking chain, downstream, float, có critical không | — | read |
| AI Guidance (panel) | Hỏi đáp theo task | mentor seed bằng task; citation | Hỏi | read + credit |
| Contribution Submission | Nộp bằng chứng | PR URL/commit/link/ghi chú, task liên quan, tự kiểm tra PR | Submit | own |
| Manager Review | Duyệt | evidence, kết quả kiểm tra PR, component dự kiến vs thực tế, finding conformance mới, quiz attempts | Approve / Request changes | admin hoặc reviewerId |

Wireframe Task Detail:
```
┌ AT-12 Implement VNPay refund        [In progress] Assignee: Newcomer · Reviewer: PM ┐
│ Architecture v1.3.0 (a5cbe9c) · 2 components confirmed · Blocked by AT-10 (Dev)    │
├ Tabs: Related architecture | Required knowledge (2/3) | Suggested | Impact | Submit ┤
│ [Payment gateways] ──▶ [signatures]                                                │
│        ▲                                                                           │
│ [Billing use cases] ──▶ [BillingModels: orders]                                    │
│ Start here: gateways.ts (VnpayGateway) · signatures.ts (vnpayQueryBody) · ...      │
├ AI Guidance ───────────────────────────────────────────────────────────────────────┤
│ Q: Refund nên đặt ở đâu?  A: ... [C:payment-gateways] [E:3f2a1b9] [DOC:pricing-policy] │
└────────────────────────────────────────────────────────────────────────────────────┘
```

## 7. Có thể thành điểm khác biệt chính?
**Có — nhưng phải giữ đúng mức claim.** Lý do: không công cụ phổ biến nào nối task ↔ thay đổi kiến trúc có bằng chứng commit ↔ lộ trình học ↔ kiểm chứng đóng góp. Mọi mảnh đã có sẵn trong code (impact, evidence, matching, plan, mentor), nên chi phí là **tích hợp + UI**, không phải nghiên cứu mới. Không claim "rút ngắn onboarding X %" (chưa đánh giá). Claim được: "ArchTime cho PM liên kết task với kiến trúc đã khôi phục và kiểm tra đóng góp đầu tiên dựa trên bằng chứng."

## 8. Phạm vi theo kịch bản
| Hạng mục | 4 tuần | 5 tuần |
|---|---|---|
| Task native tối thiểu + componentRefs thủ công (PM chọn) | ✓ | ✓ |
| Đề xuất component bằng lexical + xác nhận | ✓ (đơn giản) | ✓ |
| Task Detail: Related architecture, Required knowledge, Submit, Review | ✓ | ✓ |
| AI Guidance theo task (E16) | — (cắt mặc định; chỉ khi W3 xong sớm) | — (ngoài baseline cam kết; chỉ khi W1–W3 không trễ) |
| Entry points "Start here" | — | ✓ |
| Dependency Impact | ✓ (bảng, nếu CPM-core đạt checkpoint W2) | ✓ (bảng) |
| Ref bất biến + pin + giữ snapshot có pin khi re-mine (§3.2–3.3) | ✓ (bắt buộc) | ✓ |
| Mapping append-only (`mappingRevision`) | ✓ (bắt buộc) | ✓ |
| GC job | — (dữ liệu nhỏ) | — (ngoài cả hai gói, [22 §2.1](22-implementation-backlog.md); dọn thủ công bằng script nếu cần) |
| Ref recovered tự cập nhật qua matchComponents | — | P2 |
