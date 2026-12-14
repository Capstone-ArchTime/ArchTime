# 19 — Research Protection

> Mục tiêu: các thay đổi sản phẩm trong 4–5 tuần **không được làm thay đổi hay làm mờ** kết quả nghiên cứu đã báo cáo. Giai đoạn này **không sửa** paper, báo cáo hay tài liệu nghiên cứu gốc; mọi điều chỉnh dưới đây là **đề xuất** để nhóm thực hiện khi được phép.

## 1. Hiện trạng đã xác minh

| Hạng mục | Giá trị | Nguồn |
|---|---|---|
| Commit đóng băng phương pháp | `0c5e1f8` "docs(eval): freeze the test-set method, Reference A by Cong, RQ2 repos and protocol 1.2" | `git log` |
| Cổng phương pháp | `ARCHTIME_METHOD=v1` (mặc định, nghiên cứu) / `v2` (opt-in, nhánh `feat/archtime-method-v2` chưa merge) | [06](06-architecture-extraction-design.md) |
| Tag | Chỉ có `council-1.1` (6e92372). **Chưa có tag đóng băng đánh giá** | `git tag` |
| Paper | `Capstone/Document/Paper/lncs/archtime_lncs.tex`. File này **nằm ngoài repository** nên agent review trong sandbox không đọc được; còn 3 `\todo` (dòng 525, 544, 954) | kiểm tra trực tiếp 13/12/2026 |
| Extractor đã đổi sau khi đóng băng | #106 (a5cbe9c) parse từng file thay cho `ts.Program`; commit khẳng định graph (nodes, edges, graphHash) trùng bản cũ trên 7 repo | [15 §1](15-system-architecture-and-mining-worker.md) |

## 2. Đóng băng (E0, P0, trước mọi thay đổi thuật toán)

| Bước | Nội dung | Ai | Cần PO? |
|---|---|---|---|
| F1 | Tạo tag `eval-frozen-v1` tại `0c5e1f8` (tag annotated, ghi protocol 1.2) | C | **Xong 13/12/2026** (PO cho phép, Q-17): tag annotated tạo **local**; **chưa push**, nhóm push khi sẵn sàng (`git push origin eval-frozen-v1`) |
| F2 | Manifest artifact: dataset (`Capstone/Dataset`), file kết quả RQ (`BE/rq1-results*`, `docs/rq2/…`), cấu hình, kèm **SHA-256**; lưu `docs/research-freeze-manifest.md` (đề xuất) | C | **Xong bản đầu 13/12/2026** (PO cho phép E0): `scripts/research/freeze-manifest.mjs` sinh `docs/research-freeze-manifest.md` (file repo băm **tại tag**; dataset, nhãn RQ1, `research-backups/*`, `Document/Paper` băm từ đĩa, hash tổng hợp); `--check` để kiểm tra lại. Chưa commit |
| F3 | Hồi quy extractor: chạy extractor ở `0c5e1f8` và ở `origin/Develop` trên 7 repo, so `graphHash`; kết quả lưu kèm manifest | C + MD | Không (chạy local) |
| F4 | Quy tắc: mọi thay đổi ảnh hưởng graph/cluster/change detection đi sau `ARCHTIME_METHOD` hoặc flag; test hồi quy `graphHash` trong CI cho 1 repo nhỏ | MD | — |
| F5 | Báo cáo/slide dùng **đúng** số của paper; sản phẩm hiển thị nhãn phương pháp (`methodVersion`) ở header Explorer | C, B | — |

## 3. Kết quả định sẵn vs post hoc (bắt buộc ghi rõ ở mọi nơi trích dẫn)

| Kết quả | Loại | Giá trị | Ghi chú công bố |
|---|---|---|---|
| Extractor (ES imports) | **Định sẵn** | P 1.00, R 0.37 (thấp nhất `actual` 0.20) | Recall thấp: sơ đồ có thể **thiếu** dependency. UI ghi "Có thể thiếu phụ thuộc (alias, dynamic import)" |
| Extractor + alias | **Post hoc** | P 0.99, R 0.84; all static + aliases R 0.95 | Cùng bộ nhãn có trợ giúp LLM; **không** dùng làm bằng chứng cho phiên bản sản phẩm mới |
| Grouping ArchTime vs reference | **Định sẵn** | MoJoFM 74.3 (directory baseline 8–15 component: 51.8) | |
| **Folder depth 2** | **Post hoc** | MoJoFM **84.4**, ARI 0.72, **tốt hơn ArchTime trên 4/5 repo** | **Phải công bố cùng chỗ với 74.3.** Đây là lý do sản phẩm chọn Folder view làm điểm vào ([06](06-architecture-extraction-design.md), [07](07-architecture-visualization-design.md)). Giá trị bổ sung của Recovered view được trình bày là *dependency có bằng chứng + evolution*, **không** phải "grouping tốt hơn thư mục" |
| Architecture change detection | Định sẵn | precision 33.9 % (105/310), recall 78.9 % (105/133) | Precision thấp → UI gắn nhãn độ chắc chắn và cần PM review ([09](09-architecture-evolution-and-compare.md)) |
| Sự kiện component < 5 file | Post hoc | precision 0.20 (47/231) | Lý do cho change filter của v2 (opt-in) |
| Đồng thuận RQ1-B | Định sẵn | κ 0.21, AC1 0.53 (trước reconcile) | κ thấp phải nêu như một giới hạn |
| Đồng thuận RQ2 | Định sẵn | claims κ 0.80, AC1 0.82; refusals κ 0.90 | |

## 4. Sổ mâu thuẫn tài liệu (ghi nhận, không sửa trong giai đoạn này)

| ID | Mâu thuẫn | Bằng chứng | Đề xuất xử lý (khi được phép) |
|---|---|---|---|
| RI-01 | `docs/extractor-evaluation-report.md` (v2.1, 24/11) ghi "**Chưa có kết quả đánh giá** … không chứa precision/recall/F1 của repo thật nào", trong khi paper (Table extractor) và tài liệu thiết kế dùng P 1.00 / R 0.37 | `docs/extractor-evaluation-report.md` dòng 7; paper dòng ~564 | **Không sửa report gốc.** Đóng bằng một **phụ lục đối chiếu mới** có version (đề xuất `docs/research/extractor-evaluation-reconciliation.md`, cần PO cho phép): ghi report gốc (v2.1, 24/11) nói gì, số của paper lấy từ script/commit/dataset nào, ngày đánh giá, checksum file kết quả (từ manifest F2), và nếu là hai protocol khác nhau thì nói rõ là khác nhau, không trộn. Không đổi số, không đổi tên paper. Người làm: C, trong E0 (0,5 pd); RI-01 chỉ đóng khi phụ lục được PO duyệt (review cuối N-13) |
| RI-02 | Tài liệu nội bộ cũ có thể gọi K16 là "đã giải quyết" | [15 §1](15-system-architecture-and-mining-worker.md) | Dùng "MITIGATED – chưa xác minh trên hạ tầng" cho tới khi có BM-K |
| RI-03 | Paper còn 3 `\todo` | paper dòng 525, 544, 954 | Nhóm hoàn thiện; không đổi kết quả |
| RI-04 | Paper nằm ngoài repo nên không thể review tự động việc khớp code ↔ paper | đường dẫn §1 | Thêm bản copy chỉ đọc hoặc liên kết commit vào manifest F2 |

## 5. Claim được phép / không được phép

| Được phép | Không được phép |
|---|---|
| "ArchTime khôi phục dependency với precision cao (1.00) nhưng recall hạn chế (0.37) trên tập kiểm tra" | "ArchTime phát hiện kiến trúc chính xác" |
| "Grouping đạt MoJoFM 74.3; một baseline thư mục độ sâu 2 (post hoc) đạt 84.4" | Bỏ qua kết quả 84.4 |
| "Hệ thống hỗ trợ và đo được quá trình onboarding (TTFS, TWR, TTFAC)" | "ArchTime rút ngắn thời gian onboarding X %" khi chưa có nghiên cứu có đối chứng ([10 §6](10-project-based-onboarding.md#6-metrics-sửa-đổi-13122026)) |
| "Nguyên nhân OOM của K16 đã được xác định và có bản sửa; chưa xác minh trên hạ tầng mới" | "K16 đã được giải quyết" |
| "CPM cho thời gian hoàn thành ước tính khi nguồn lực không giới hạn" | "CPM dự báo ngày giao hàng" |

## 6. Rủi ro và kiểm soát
- Merge nhánh v2 trước F1–F3 → mất khả năng tái lập. Kiểm soát: chặn merge v2 tới khi có tag + manifest (PO duyệt).
- Thay đổi mapping append-only/pin ([14 §3](14-task-driven-architecture-onboarding.md)) **không** đổi thuật toán, chỉ đổi cách lưu; F3 phải chạy lại sau E5 để chứng minh `graphHash` và component không đổi.
