# Tiến độ Design Finalization (file làm việc — dùng để tiếp tục nếu context bị cắt)

Ngày: 13/12/2026 · Người thực hiện: Claude (vai Technical Lead) · Chỉ phân tích, không sửa code sản phẩm.

## Phát hiện Git (đã xác minh)
- **Cập nhật 13/12/2026 (sau quyết định PO):** PO đã pull, local `Develop` = origin `a5cbe9c`. Tag `eval-frozen-v1` (annotated, → `0c5e1f8`) đã tạo **local**, chưa push. PO đồng ý Q-02/Q-03/Q-12, các Q còn lại theo đề xuất (trừ Q-09).
- Local `Develop` = `5ca793e` (mốc audit) nhưng **`origin/Develop` = `a5cbe9c` (08/12/2026), đi trước 7 merge**: K15 (#100), agent token guide (#101), **mining batch insert 5 snapshot/lần (#102)**, compare After luôn mới hơn (#103), agent MCP (#104), i18n + 1 nút conformance + chuyển DB demo (#105), **extractor parse từng file thay ts.Program (#106)**.
- **K16 đã có nguyên nhân gốc được ghi trong commit**: heap OOM (exit 134) trên instance 512 MB do (a) insertMany cả batch subdocument >100 MB, (b) ts.Program giữ toàn bộ AST ~200 MB. Cả hai đã fix trên origin/Develop. Commit #106 khẳng định graph (nodes, edges, graphHash) trùng khớp bản cũ trên 7 repo.
- Nhánh chưa merge: `feat/archtime-method-v2` (f0c1ff4, ARCHTIME_METHOD=v2 opt-in: extractor alias, clusterV2, changeFilter, claimSupport, docs/v2-protocol-draft.md) và `feat/phase1-extractor-ground-truth` (c73dc49, held-out sample 2 annotator, docs/phase1-extractor-protocol.md).
- `render.yaml` chỉ có ở nhánh `chore/render-deploy` (plan: free, MINING_MAX_CONCURRENT=1). Tài liệu `docs/deploy/staging.md` (nhánh đó) ghi free tier 512 MB.
- Tag duy nhất: `council-1.1` (6e92372). Chưa có tag eval-frozen. `0c5e1f8` tồn tại.
- Bản code mới nhất được export để đọc tại scratchpad `od/` (git archive origin/Develop).

## Phát hiện code bổ sung (origin/Develop)
- BE test: **1021/1021 pass** (chạy cô lập 13/12/2026, bản export origin/Develop, ~50 s).
- Paper `Document/Paper/lncs/archtime_lncs.tex`: số liệu khớp (74.3/51.8/84.4; RQ2 310 báo/105 đúng → P .34, R .79 (105/133); κ .21; RQ3 90.9/27.3/34.5; extractor P1.00 R.37; alias post hoc .84/.95). Còn **3 `\todo`** (dòng 525, 544, 954), không phải 5.
- SSE đã có: `NotificationHub` (EventEmitter in-memory, theo userId), `/api/notifications/stream` (fetch + Authorization, heartbeat 25 s, đóng sau 25 phút).
- Quiz: không có passing score; trả lời sai được thử lại vô hạn → đoán dần được; đáp án chỉ lộ sau khi đúng.
- Policy: `system-administrator` có MAINTAINER trên project cá nhân (kể cả private) → vấn đề privacy.
- Org: chỉ owner/member, mời bắt buộc có tài khoản (`OrganizationUseCases.ts:189`); seat lock `seatlocks` có sẵn.
- Billing: segments + `seatProration` (latest-period mặc định | per-segment) đã code; PO decision 1, 2 còn mở (`docs/billing/pricing-policy.md`).
- Tasks: không có dependency/duration/Jira issue links; `TaskContextPack` (`domain/agent/context.ts`) tái dùng được cho task guidance.
- Workspace diagram có `revision` (optimistic concurrency) — mẫu cho task OCC.
- FE: không React Query; project chọn qua query `?projectId=`; `pickWorkspace` fallback `projects[0]`.
- DESIGN.md thực tế: nền "misty slate" tối + glass + pearl + Montserrat, có theme registry (Ember mặc định theo commit). Không phải "light gray".
- Repo ArchTime có VnpayGateway nhưng **không có refund** → "Implement VNPay Refund" là task thật trên chính repo ArchTime (dogfooding).
- Prototype CPM: revision 1 có 14/14 test pass (~64 ms cho 10k task). **Revision 2 (13/12, sau review Codex): 31/31 pass; revision 2.1 (sau review cuối, N-11): 37/37 pass**, 10k task/29.970 cạnh 73–112 ms.

## Quyết định thiết kế đã chốt (để giữ nhất quán giữa các file)
- Org model: Phương án B (OrgUnit type department|team), nhưng **team không cấp quyền trong capstone** (P2, Q-13); chỉ direct grant; Admin không tự cấp quyền/tự làm PM (BR-ACC).
- Org Admin: actions {metadata, members} trên project org (không đọc nội dung) trừ khi là member/PM.
- Task: Option C hybrid (native + Jira one-way import, **tách theo `source`**), FS dependency, CPM tính khi đọc, `graphRevision` CAS trong transaction, task cancelled rời đồ thị (Q-12), realtime SSE chỉ ở gói 5 tuần, không Redis.
- Worker: DB-backed queue (MiningJob lease), entrypoint riêng, P1; K16 đã có root cause (OOM) + fix trên origin/Develop.
- Research: V1 = method v1 (ARCHTIME_METHOD mặc định), Product V2 = flag; freeze trước mọi merge v2.
- Capacity giả định: MD 5 pd/tuần; 3 thành viên khác 2,5 pd/tuần (chưa xác nhận năng lực).
- Lịch: W1 14–20/12, W2 21–27/12, W3 28/12–03/01 (nghỉ 01/01), W4 04–10/01, W5 11–17/01.

## Trạng thái file
- [x] 00–28, README (13/12/2026)
- [x] prototypes/critical-path revision 2.1 (37/37 pass, `run-output.txt`)
- [x] Cập nhật theo review Codex lần 1: 03, 04, 06, 10, 12, 13, 14, 15, 16
- [x] Quy trình cộng tác AI: `CLAUDE.md`, `AGENTS.md`, `docs/ai-collaboration/`, `scripts/ai/invoke-codex-review.ps1`
- [x] Review Codex cuối DF-20261213-01: 2 cycle (hết hạn mức), CONDITIONAL APPROVAL; sửa N-01…N-13, R-01…R-05 → `docs/ai-collaboration/reviews/DESIGN-FINALIZATION-REVIEW.md`

## Ghi chú cho lần tiếp
- Phân tích dựa trên origin/Develop a5cbe9c, không phải local HEAD.
- Năng lực đã tính lại: cả 4T và 5T dùng ~99 %; E16 cắt mặc định ở 4T; E9 là stretch ở 4T; access-request workflow không có trong 4T (Q-14).
