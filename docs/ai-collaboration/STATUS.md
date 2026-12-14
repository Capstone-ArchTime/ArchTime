# Trạng thái (13/12/2026)

## Tổng quan
| Hạng mục | Trạng thái |
|---|---|
| Quy trình cộng tác Claude ↔ Codex | Đã thiết lập (CLAUDE.md, AGENTS.md, thư mục này, script đã test dry-run và guard) |
| Design Finalization (00–28) | Đã hoàn tất tài liệu; review Codex cuối: xem [reviews/DESIGN-FINALIZATION-REVIEW.md](reviews/DESIGN-FINALIZATION-REVIEW.md) |
| Prototype CPM | Revision 2.1: 37/37 test pass |
| Code sản phẩm | E0 + E1 đã commit trên nhánh `feat/org-admin-research-freeze`: 9aa34aa, c95785f, b44720c, 6d89bfe, 6b4ebf9. E4 lát cắt 1 (tóm tắt kiến trúc + Folder view) đã commit: 9de9df7. Tất cả chưa push |
| Git | Đã commit local, chưa push. Local `Develop` = `origin/Develop` a5cbe9c (PO pull 13/12). Tag `eval-frozen-v1` → `0c5e1f8` đã tạo **local**, chưa push |
| Sẵn sàng thiết kế | CONDITIONALLY READY |
| Sẵn sàng production | NOT READY |

## Quyết định của PO (13/12/2026)
- Đồng ý đề xuất Q-02, Q-03, Q-12; Q-16 đã pull; các câu còn lại làm theo đề xuất ([27](../design-finalization/27-product-owner-decisions.md)). Q-09 (ngày bảo vệ) còn mở.

## E0 + E1 (13/12/2026, chưa commit)
- E0-F2: `scripts/research/freeze-manifest.mjs` → `docs/research-freeze-manifest.md` (`--check` khớp). F3 (graphHash 7 repo), F4 (CI regression), RI-01 (phụ lục đối chiếu) chưa làm.
- E1 BE: role `admin`, `OrganizationAccessPolicy`, BR-ACC-01/02/05/09/10, Q-03, `PUT /organizations/:orgId/projects/:projectId/manager`, mời người chưa có tài khoản + `POST /api/auth/activate` (410 `ACTIVATION_EXPIRED`), audit `ORGANIZATION_MEMBER_ROLE_CHANGE`/`PROJECT_MANAGER_ASSIGN`.
- E1 FE: chỉ trang `/activate`. UI Admin (member/invite/gán PM, hiển thị role admin) chưa làm: FE hiện coi Admin như Member khi hiển thị (không lỗi, chỉ thiếu nút).
- Test: `tests/e1-org-admin-rbac.test.mjs` (21), `tests/e1-invited-accounts.test.mjs` (8, có 1 test MongoDB thật).

## E4, lát cắt 1: "Đây là kiến trúc gì?" (14/12/2026, commit 9de9df7)
Mục tiêu: xử lý góp ý hội đồng CF-02/CF-03 (người xem không biết đang xem kiến trúc gì; hình không khớp kiến trúc thật). PO ưu tiên ngày 14/12; phần nghiên cứu để sau.
- BE:
  - `domain/architecture/identify.ts` nhận dạng kiến trúc bằng checklist tiêu chí theo doc 06 §5 (Clean, Layered, Hexagonal, MVC, Modular monolith, Front end theo component), không dùng điểm tin cậy tự đặt.
  - Mức nhận dạng Strong/Moderate/Weak/None. Độ phủ dưới 40% thì chỉ tới mức Weak (ngưỡng là ASSUMPTION).
  - Tóm tắt các lớp và số phụ thuộc giữa chúng; tách riêng back end và front end.
  - Folder view (FACT) dựng từ cây thư mục.
  - Endpoint `GET /api/projects/:id/architecture/overview` (quyền read).
  - Không sửa pipeline đóng băng: chỉ đọc `fileDependencies`, `groupByDirectory`, `roleOfFile`.
- FE:
  - Khung "Đây là kiến trúc gì?" phía trên sơ đồ: đang xem view nào (Theo thư mục · SỰ THẬT / Thành phần đề xuất · SUY LUẬN), ảnh chụp nào, độ phủ.
  - Kiểu kiến trúc kèm mô tả một câu, nút "Vì sao?" mở checklist bằng chứng, và luồng các lớp.
  - Folder view mở trước khi chưa có thành phần hoặc độ phủ thấp. Lựa chọn view lưu trong URL (`source=`).
- Chạy thử trên chính ArchTime: BE nhận là Clean Architecture mức Mạnh (Layered mức Vừa); FE nhận là Front end theo component mức Mạnh.
- Test: BE `architecture-identify.test.mjs` (8 test), FE `architecture-overview.test.mjs` (5 test).
- Ghi chú: `npm run check:bundle` của FE đã vượt ngân sách từ trước, ngay trên Develop a5cbe9c (720.374 > 700.000 byte). Phần E4 chỉ tăng khoảng 10 byte.

## CF-07 / E6 lát cắt 1: So sánh theo release (14/12/2026, commit 95a3322)
- Trang So sánh mở trên hai release mới nhất đã mine, nếu có ít nhất hai tag; nếu không thì so sánh theo commit như cũ. Chuyển chế độ bằng nút "Theo release (tag)" / "Theo commit bất kỳ".
- Hai mốc mặc định được so sánh ngay khi mở trang.
- Thứ tự kết quả:
  1. Kiến trúc: kiểu kiến trúc và mức trước → sau, các lớp tăng hoặc giảm, tách back end / front end.
  2. Thành phần: bảng đối chiếu kept / renamed / split / merged có sẵn.
  3. Chi tiết theo tệp và thư mục: thu gọn, mở khi cần xem sâu.
- Chưa làm: lưu `architecture_versions`, PM xác nhận thay đổi (change review), nhãn `Low evidence`.
- Test FE: `compare-releases.test.mjs` (3 test); toàn bộ FE 509/509 pass.

## Hoàn thiện quản lý tổ chức và visualize kiến trúc (14/12/2026, commit 050527c)
PO giao cho Claude làm hết hai mảng này. Các phần việc khác được bàn giao cho thành viên trong `docs/handover/2026-12-14-ban-giao-phan-viec-con-lai.md`.
- Tổ chức:
  - A1: tab Chủ & quản lý (gán PM, chuyển chủ dự án).
  - A2: chọn chủ dự án và PM khi tạo dự án trong tổ chức.
  - A3: tạm ngưng / kích hoạt lại thành viên (BR-ORG-06).
  - A4: Phòng ban & nhóm (OrgUnit, BR-OU-01..05, BR-ORG-07). Chỉ dùng để gom người, không cấp quyền (Q-13).
  - A5: khoá theo email khi nhiều tổ chức cùng mời một người.
- Visualize:
  - B1: Architecture Version, xác nhận / bác bỏ thay đổi, nhãn Low evidence.
  - B2: Component Diagram có import JSON, 5 template, tạo từ thành phần tìm thấy, kéo thả và lưu vị trí.
  - B3: bộ chọn dự án trên header.
  - B4: đánh giá độ phù hợp của repo.
  - B5: tìm theo đường dẫn, gộp theo thư mục khi hơn 300 tệp, link sang Git host.
- Collection mới, chỉ thêm, không migrate dữ liệu cũ: `architecture_versions`, `change_reviews`, `orgunits`, `orgunit_memberships`.
- Trường mới, tuỳ chọn: `projects.suitability`, `diagram.components[].x/y`.
- Kết quả kiểm tra: BE 1110/1110 pass, `tsc` sạch. FE 537/537 pass, `tsc -b` sạch, build OK. Bundle vẫn 720.384 byte (lỗi có từ trước).
- **Chưa được Codex review**: cần mở task mới nếu PO muốn review độc lập.
- Chưa làm (đã bàn giao): nhãn Newcomer (cần dữ liệu E7), route `/p/:projectId` đầy đủ, `ACCESS_REVOKED` realtime.

## Sơ đồ kiến trúc dễ đọc hơn (14/12/2026, commit 15888b7 + cfbe24d, PR #107)

PO duyệt ba việc giao diện; không chạm extractor/clustering (phương pháp v1 giữ nguyên).
- Tên thành phần xuống tối đa 2 dòng (ngắt ở khoảng trắng, dấu phân cách hoặc chỗ đổi chữ hoa); rê chuột hiện tên đầy đủ và thư mục chính.
- Rê chuột lên một khối khi chưa chọn gì: chỉ sáng khối đó và các cạnh nối trực tiếp; cạnh còn lại mờ 85%.
- Khung nền theo từng hàng (tầng) của sơ đồ, ghi các vai trò chính; bấm nhãn để thu gọn cả tầng thành một khối, bấm khối để mở lại. Tầng đang chứa vùng chọn luôn mở.
- Mã: `FE/src/features/architecture/tiers.ts` (mới), `scene.ts`, `navigation.ts`, `DiagramSvg.tsx`, `ArchitectureViewer.tsx`, `ArchitectureDiagram.tsx`, `messages.ts`; test `FE/tests/architecture-tiers.test.mjs` (5).
- Đường nối vuông góc (theo ảnh mẫu PO gửi): mỗi cạnh đi thẳng xuống, chạy ngang trên một làn riêng giữa hai tầng (làn chỉ dùng chung khi không chồng nhau), rồi thẳng xuống đích; góc bo 6px; khoảng giữa hai tầng tự giãn theo số làn. `layout.ts`; test thêm trong `FE/tests/architecture-layout.test.mjs`. 300 bố cục ngẫu nhiên qua `validateLayout` không lỗi.
- Tinh chỉnh theo góp ý: phần "Đây là kiến trúc gì?" mặc định chỉ còn tên kiến trúc + mức độ + 2 dòng giải thích, các lớp/phụ thuộc ẩn sau nút "Các lớp và phụ thuộc"; đường nối mặc định mờ 40%, sáng khi chọn/rê chuột/"Hiện trên sơ đồ" (ảnh xuất vẫn đậm); tiêu đề "Vấn đề" không xuống dòng; thanh chuyển chế độ chữ rõ và giãn hơn.
- Sửa theo báo cáo Impeccable (35 mục): chữ 10px trên trang kiến trúc lên 11px, đoạn 11px lên 12px; `text-wrap: pretty` cho p/li; theme Ember tối bỏ bóng phát sáng màu cam ở nút (thay bằng bóng trung tính) và đặt màu placeholder 5:1; minimap mờ 45% và không làm nhòe, rõ lại khi rê chuột. Không đổi: font Inter (lựa chọn thiết kế, NEEDS CONFIRMATION), hiệu ứng ánh sáng chữ ArchTime ở sidebar (#00f0ff, chỉ chạy khi bấm), bóng màu của các theme khác.
- Cột phải sắp lại (sau commit 15888b7, chưa commit): Vấn đề → Tiến hoá → Tổng quan → Kiến trúc → Chất lượng (thu gọn) → Tinh chỉnh bằng AI (thu gọn).
- Thẻ vấn đề (chưa commit): mặc định chỉ tiêu đề + 2 dòng "nghĩa là gì"; nút "Cách xử lý" mở phần "Nên làm gì" và "Ở đâu trong mã (N)" (import/lời gọi tạo nên mũi tên, tệp:dòng, link Git host). Chỉ hiện 3 vấn đề nặng nhất, phần còn lại và gợi ý sau nút "Xem thêm"; thẻ được chọn từ sơ đồ luôn mở. Tiến hoá hiện 4 thay đổi đầu. Hàm `issueEvidence` trong `issues.ts`, `SourcePath.tsx` dùng chung với Inspector.
- Cảnh báo phụ thuộc vòng (chưa commit): cụm hơn 2 thành phần được gọi là "cụm vòng"; thay "mắt xích yếu nhất" bằng tập mũi tên cần cắt để hết mọi vòng (`loopCut`: cắt mũi tên nhẹ nhất còn nằm trên vòng, rồi trả lại mũi tên không cần cắt; kết quả tối thiểu, không bỏ thừa); "Ở đâu trong mã" chỉ các mũi tên đó; ở chế độ thành phần đề xuất có câu nhắc vòng có thể do cách gom.
- Chế độ mới "Theo mô hình" (chưa commit): mỗi phần repo vẽ theo hình của kiến trúc ArchTime nhận ra — Clean = vòng tròn đồng tâm, Hexagonal = lục giác + adapter hai bên, Layered/Frontend = tầng xếp chồng, MVC = tam giác; mũi tên xanh/đỏ/xám = đúng chiều/ngược mô hình/không có quy tắc, số trên mũi tên = số import. Dữ liệu chỉ lấy từ identification của server (lớp theo tên thư mục, import giữa lớp). Mặc định mở chế độ này khi nhận ra mô hình ở mức mạnh/vừa. `model-view.ts`, `ModelView.tsx`; test `architecture-model-view.test.mjs` (4). Microservice, event-driven, microkernel chưa được server nhận diện nên chưa vẽ (FUTURE WORK).
- ASSUMPTION: "tầng" là hàng của bố cục phân lớp (theo phụ thuộc), không phải nhãn Presentation/Application/Domain/Infrastructure; nhãn tầng ghi vai trò thực có trong hàng.

## Nhận diện kiến trúc bằng AI, chỉ model nội bộ (14/12/2026, commit cfbe24d, PR #107)
- CONFIRMED BY PRODUCT OWNER: "đồng ý, làm theo hướng đó với model nội bộ". Đây là gợi ý sản phẩm, đặt cạnh kết quả theo quy tắc. Không thay đổi `identify.ts`, không thay đổi ARCHTIME_METHOD=v1, và không dùng trong kết quả nghiên cứu.
- BE:
  - `domain/architecture/llm/identifyAi.ts` dựng prompt gồm cây thư mục (tối đa 180 mục), số import giữa các thư mục và kết quả theo quy tắc. Prompt không chứa mã nguồn.
  - AI chọn một trong 10 kiểu: 6 kiểu cũ, microservices, event-driven, microkernel và "unclear". Mỗi hệ thống (BE/FE…) được ánh xạ thư mục vào các phần của mô hình.
  - Kiểm chứng câu trả lời: bỏ thư mục không tồn tại; xếp tệp theo thư mục; đếm import giữa các phần từ mã thật; gắn cờ khi có import ngược mô hình (ví dụ service gọi thẳng service khác), khi AI chỉ xếp được dưới 50% tệp (ASSUMPTION), hoặc khi một thư mục bị xếp vào hai phần. Kết quả cũng được so với kết quả theo quy tắc (khớp, khác, hoặc quy tắc chưa nhận ra).
  - Câu trả lời không dùng được thì hỏi lại 1 lần. Lỗi nghiêm trọng thì dừng ngay.
  - `ArchitectureAiReadingService`:
    - từ chối model có `external = true`;
    - kiểm tra hạn mức AI (FE-17) như refine;
    - chặn chạy trùng;
    - lưu vào collection mới `architectureaireadings`, mỗi snapshot một bản ghi (tạo mới, không migrate dữ liệu cũ);
    - ghi sổ `LlmRun` với mode mới `identify`, không có điểm chất lượng và không vào bảng xếp hạng.
  - Route `GET` và `POST /api/projects/:id/architecture/ai-reading`: GET cần quyền read, POST cần quyền write.
  - Hai test cũ trong `chat-run-log.test.mjs` được cập nhật vì bộ lọc đổi từ `$ne: chat` sang `$in: [refine, name-only]`.
- FE:
  - Khung "Nhận định của AI · SUY LUẬN" nằm đầu chế độ "Theo mô hình". Khung hiển thị tên model, thời gian, độ tin cậy do AI tự đánh giá, mức khớp với quy tắc, lý do kèm thư mục, các cờ cảnh báo, và hình vẽ theo nhận định AI.
  - Hình mới "tiers" dùng cho microservices, event-driven, microkernel và modular monolith.
  - Nút "Nhận diện bằng AI" chỉ hiện với maintainer. Hệ thống tự chọn model nội bộ; nếu không có thì báo cần admin thêm model.
  - Trang lịch sử AI hiển thị loại lần chạy "AI nhận diện kiến trúc".
- Test:
  - BE: `architecture-ai-reading.test.mjs` (6 test, client LLM giả); toàn bộ 1116/1116.
  - FE: `architecture-ai-reading.test.mjs` (5); toàn bộ 556/556.
  - tsc sạch; build OK; lint FE không có cảnh báo mới. `npm run lint` của BE hỏng từ trước vì thiếu flat config của eslint.
- Chưa kiểm chứng với model nội bộ thật (chưa có Ollama hoặc dữ liệu thật trong môi trường này). Chưa đo chất lượng nhận định của AI: FUTURE WORK.

## Model AI theo tổ chức, phần 1 (14/12/2026, chưa commit)
- CONFIRMED BY PRODUCT OWNER: chủ tổ chức chọn model trong danh sách admin cho phép. Model nội bộ được đọc mã nguồn; model API chỉ được đọc tên tệp, import và commit.
- BE:
  - `LlmModel.dataAccess` nhận một trong hai giá trị: `metadata` (mặc định) hoặc `source`.
  - `LlmModelRegistry.access()` chỉ trả `source` khi admin đã cho phép VÀ model có host thuộc mạng nội bộ. Model không có host được coi là ở bên ngoài.
  - Admin không thể đặt `source` cho model bên ngoài (trả lỗi 400). Nếu đổi URL của model sang địa chỉ bên ngoài, quyền đọc mã nguồn tự bị thu hồi.
  - Collection mới `organizationaipolicies` lưu `allowed[]` và `defaultModelId`. Danh sách rỗng nghĩa là không giới hạn. Không migrate dữ liệu cũ.
  - `GET` và `PUT /api/organizations/:orgId/ai-models`: mọi thành viên xem được, chỉ owner sửa được (`org:owner`, bị chặn khi tổ chức đang tạm khoá). Thao tác sửa có audit `ORGANIZATION_AI_MODELS_UPDATE`.
  - `LlmModelRegistry.resolveForProject()` thay cho `resolve()` ở refine, chat AI Insights, giải thích conformance và nhận diện bằng AI. Benchmark của admin vẫn dùng `resolve()`.
  - Model được dùng theo thứ tự: model người dùng chọn (nếu được phép), rồi model mặc định của tổ chức, rồi model mặc định hệ thống (nếu được phép), cuối cùng là model đầu tiên được phép. Chọn model không được phép bị trả lỗi 403.
  - `/api/llm/models?projectId=` chỉ trả về model của tổ chức, kèm `organizationChoice` và `dataAccess`.
- FE:
  - Tab "Model AI" trong trang tổ chức: tick các model cho phép, chọn model mặc định, có nhãn Nội bộ/API bên ngoài và nhãn mức đọc.
  - Trang admin AI Models có trường "AI được đọc gì" và nhãn mức đọc thực tế.
- Test:
  - BE: `organization-ai-models.test.mjs` (4 test, chạy MongoDB thật); toàn bộ 1120/1120.
  - FE: `organization-ai-models.test.mjs` (3); toàn bộ 559/559.
  - tsc sạch, build OK, lint không có cảnh báo mới.
- NEEDS CONFIRMATION:
  - Nhận diện bằng AI vẫn chỉ dùng model nội bộ theo quyết định trước, dù quy tắc mới cho phép model API đọc tên tệp và import.
  - Mức "tệp cấu hình" chưa làm vì chưa được chốt.
- Chưa có tính năng nào thật sự gửi mã nguồn cho AI. Mức `source` mới chỉ là quyền đã khai báo; phần đọc mã nguồn thuộc phần 3 (FUTURE WORK). Phần 2 (PM xin thêm model) chưa làm.

## Review E1 (task E1-20261213-01): đã dùng hết 3/3 lượt
- Lượt 3 (commit 6d89bfe): REJECT. Codex xác nhận đã sửa R-04, C-03, C-07, C-09, C-12.
- Còn 6 điểm (N-01, N-02, N-03, phần còn lại của R-02, C-04, và R-03 giữa hai tổ chức): Claude sửa ở commit 6b4ebf9, test BE 1084/1084 pass. Phần sửa này chưa được review độc lập; muốn review phải mở task mới.
- Khoá theo email cho lời mời giữa nhiều tổ chức: chuyển sang E2.

## Còn chờ
1. Chọn gói 4T/5T (Q-18 chốt 25/12). PO cho phép commit/push nhánh E0/E1.
2. Push tag `eval-frozen-v1` (nhóm làm).
3. 3 file `BE/rq1-results.failed-run-2026-11-24/*` đang staged, không do agent tạo: nhóm quyết định giữ hay bỏ.
4. CI chưa có MongoDB replica set (cần cho test transaction, E17).

## Việc tiếp theo khi được phép
W1: E0 → E1 → E2 → E5 ([28 §4](../design-finalization/28-implementation-readiness-review.md)). Mỗi epic P0 tối đa 2 review DEVELOPMENT MODE trên diff thật.

## Quyết định của PO (14/12/2026) và việc đã làm theo

| # | Quyết định | Nhãn | Trạng thái |
|---|---|---|---|
| 1 | Commit và push phần 1 sau khi kiểm tra tab "Model AI" trên trình duyệt | CONFIRMED BY PRODUCT OWNER | Đã kiểm tra trên Chrome (BE/FE tạm, DB cục bộ `archtime-uicheck`, đã xóa): chủ tổ chức lưu được, tải lại vẫn giữ; thành viên chỉ xem. Commit `e12db78`, push lên `feat/org-admin-research-freeze` (PR #107) |
| 2 | Nhận diện kiến trúc bằng AI cho phép model API, chỉ gửi tên tệp và import | CONFIRMED BY PRODUCT OWNER | Commit `6fa00a7`, đã push: BE bỏ lệnh chặn model ngoài; FE ưu tiên model nội bộ, model ngoài phải xác nhận trước khi gửi. Test BE 1120/1120, FE 559/559, build OK |
| 3 | Mức "đọc tệp cấu hình" | FUTURE WORK | — |
| 4 | Phần 2: System Admin duyệt yêu cầu thêm model; phí trừ vào AI credit của tổ chức (hoặc key riêng của tổ chức) | CONFIRMED BY PRODUCT OWNER | Chưa làm |
| 5 | Phần 3: AI đọc mã nguồn thật | FUTURE WORK | — |
| 6 | Việc tiếp theo: thuật toán hotspot và thứ tự đọc cho onboarding | CONFIRMED BY PRODUCT OWNER | Commit `e1d3940`, đã push: `domain/onboarding/guide.ts` (thuần), `OnboardingGuideService`, `GET /api/projects/:id/onboarding/guide` (quyền đọc), khối "Bắt đầu từ đâu" (thu gọn) trong trang lộ trình học. Test BE 1129/1129, FE 562/562. Đã xem trên Chrome với lịch sử thật (262 commit/90 ngày) |
| 7 | Kiểm tra RQ trước khi sửa luồng onboarding | CONFIRMED BY PRODUCT OWNER | Đã kiểm tra: không có RQ3 đo trải nghiệm onboarding. RQ2 đo Mentor (`domain/mentor/*`), nên việc mới không đụng ngữ cảnh Mentor |
| 8 | Dọn việc tồn trước | CONFIRMED BY PRODUCT OWNER | Đã gỡ 3 tệp `rq1-results.failed-run-2026-11-24` khỏi stage (tệp còn trên đĩa) và thêm `rq1-results.*/` vào `BE/.gitignore` (commit `d70330e`). Đã push tag `eval-frozen-v1` (→ `0c5e1f8`) lên origin sau khi PO cho phép |

### Hotspot và thứ tự đọc: quy tắc đang dùng (RECOMMENDED, chờ PO xem)
- Component: mapping kiến trúc của snapshot; không có mapping thì theo thư mục.
- Thứ tự đọc: component đứng sau mọi thứ nó import; các component import lẫn nhau (vòng) đọc cùng một bước; cùng lúc thì component được dùng nhiều hơn đứng trước.
- Hotspot: số commit (bỏ merge) trong 90 ngày tính tới snapshot, chỉ tính tệp còn trong snapshot. Ổn định: ≤ 1 commit; nóng: thuộc 1/4 đầu và ≥ 3 commit; còn lại: đang thay đổi.
- Lịch sử đọc bằng `git log` trên bản clone của workspace (chỉ đọc). Không có clone thì không có hotspot (`hotspotsUnavailable: "no-clone"`), không đoán.
- Lưu ý cho bước 2 (bản nháp lộ trình): bước của lộ trình tham chiếu component của sơ đồ đã xác nhận (workspace), khác component của mapping; cần ghép hai bên.

### Nút "Tạo bản nháp từ mã nguồn" trong trình soạn lộ trình (14/12/2026, CHƯA commit)
- PO yêu cầu: "làm nút tạo bản nháp lộ trình đi". Chưa có lệnh commit cho việc này.
- BE: `domain/onboarding/draft.ts` (thuần, en/vi), `OnboardingGuideService.draft`, `GET /api/projects/:id/onboarding/guide/draft?language=` (quyền ghi; newcomer nhận 403). Không lưu gì.
- Cách ghép: không ghép mapping với sơ đồ; tệp của snapshot được gán vào component của sơ đồ theo `pathPrefixes` (hàm `componentOf` có sẵn ở conformance.ts), rồi tính thứ tự đọc và hotspot trên chính các component đó. Sơ đồ chưa có prefix → 409.
- Bước: mỗi component có tệp một bước (số tệp, dựa trên gì, được dùng bao nhiêu, mức thay đổi 90 ngày, tệp đổi nhiều), sau nó là các quyết định Accepted về nó (Proposed/Deprecated bỏ qua). Tối đa 50 bước.
- FE: nút trong PathEditor (có xác nhận khi đã có bước), điền bước, giữ tiêu đề/mô tả nếu đã có, đặt trạng thái về bản nháp; thông báo các component bị bỏ, số tệp không thuộc component nào, thiếu lịch sử.
- Kiểm tra: BE 1133/1133, FE 563/563, build và lint sạch; xem trên Chrome với lịch sử thật; lưu bản nháp qua API tạo được lộ trình 8 bước, mọi bước "current".
