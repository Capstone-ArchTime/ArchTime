import { Router, type RequestHandler } from "express";
import type { ConformanceController } from "../controllers/ConformanceController.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";
import type { ProjectAction } from "../middlewares/projectRole.js";

/**
 * @swagger
 * tags:
 *   name: Conformance
 *   description: Kiểm tra code có tuân theo sơ đồ component đã xác nhận (RF-08, UC-40, UC-41)
 */
export function createConformanceRouter(
  controller: ConformanceController,
  jwtTokenService: JwtTokenService,
  projectRoleMiddleware: (action: ProjectAction) => RequestHandler,
): Router {
  const router = Router();
  const auth = createAuthenticateMiddleware(jwtTokenService);

  /**
   * @swagger
   * /api/projects/{id}/conformance:
   *   get:
   *     tags: [Conformance]
   *     summary: Trạng thái kiểm tra - sơ đồ đã xác nhận chưa, baseline, các snapshot đã kiểm tra
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses:
   *       200: { description: "{ basis: 'code', confirmed, baselineCommit, componentsWithoutPaths, head: { snapshotId, snapshotHash, commitDate } hoặc null (commit mới nhất đã kiểm trên nhánh mặc định), waiting: 'newest-commit' | 'diagram' | null (vì sao chưa báo ai về mã: commit mới nhất chưa được kiểm, hoặc sơ đồ, quy tắc đã đổi), checks: [{ snapshotId, snapshotHash, commitDate, counts, checkedAt, stale }] } — stale mà waiting = null và không có lượt kiểm nào đang chạy: kết quả theo quy tắc trước đây, là lịch sử của commit" }
   *   post:
   *     tags: [Conformance]
   *     summary: Kiểm tra các snapshot sau baseline với sơ đồ đã xác nhận (UC-40)
   *     description: Snapshot đã kiểm tra với cùng sơ đồ và luật thì bỏ qua, trừ khi force = true.
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     requestBody:
   *       content: { application/json: { schema: { type: object, properties: { force: { type: boolean } } } } }
   *     responses:
   *       200: { description: "{ baselineCommit, checked: [{ snapshotId, hash, findings }], skipped }" }
   *       409: { description: Sơ đồ chưa được xác nhận, hoặc commit baseline không còn trong lịch sử }
   */
  router.get("/:id/conformance", auth, projectRoleMiddleware("read"), controller.overview);
  router.post("/:id/conformance", auth, projectRoleMiddleware("write"), controller.run);

  /**
   * @swagger
   * /api/projects/{id}/conformance/code:
   *   get:
   *     tags: [Conformance]
   *     summary: Các tệp và import của commit mới nhất, để trang sơ đồ cho thấy trước khi xác nhận sơ đồ bao phủ tệp nào
   *     description: Cùng dữ liệu mà bộ kiểm tra đọc; chỉ có đường dẫn, không có mã nguồn.
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses:
   *       200: { description: "{ code: { hash, date, files: [path], imports: [[from, to]] } }, from và to là vị trí trong files; code = null khi chưa mining" }
   */
  router.get("/:id/conformance/code", auth, projectRoleMiddleware("read"), controller.code);

  /**
   * @swagger
   * /api/projects/{id}/conformance/findings:
   *   get:
   *     tags: [Conformance]
   *     summary: Danh sách finding, mới nhất trước
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *       - { in: query, name: status, schema: { type: string, enum: [open, decided, resolved] }, description: "open gồm cả finding đang chờ sửa" }
   *       - { in: query, name: type, schema: { type: string, enum: [forbidden-dependency, missing-required-dependency, undeclared-dependency, convention] } }
   *       - { in: query, name: limit, schema: { type: integer, maximum: 500 } }
   *     responses:
   *       200: { description: "{ findings: [{ id, snapshotHash, type, severity, sourceName, targetName, files, imports, importCount, decision, explanation, resolutionStatus (open, fix_requested, resolved, accepted, dismissed), assigneeId, assigneeName, resolvedByHash, resolvedAt, resolvedAtMerge (việc sửa giao trên nhánh phụ, đã hết ở commit merge), resolvedBranchGone (commit được giao sửa không còn trong kho; nhánh mặc định không có vấn đề ở resolvedByHash), recurredAfter, recurrence ({ after, place: same-files | other-files | some-files | unknown, filesBefore, filesSame, filesNew } hoặc null), commitUrl, resolvedByUrl }] }" }
   */
  router.get("/:id/conformance/findings", auth, projectRoleMiddleware("read"), controller.findings);

  /**
   * @swagger
   * /api/projects/{id}/conformance/assignees:
   *   get:
   *     tags: [Conformance]
   *     summary: Những người đang hoạt động trong dự án, để quản lý dự án chọn người sửa một finding
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses:
   *       200: { description: "{ assignees: [{ userId, name }] }" }
   */
  router.get("/:id/conformance/assignees", auth, projectRoleMiddleware("admin"), controller.assignees);

  /**
   * @swagger
   * /api/projects/{id}/conformance/findings/{findingId}/decision:
   *   put:
   *     tags: [Conformance]
   *     summary: Quyết định về một finding (UC-41) - fix, accept, dismiss hoặc reopen
   *     description: >
   *       accept và dismiss cần ghi chú lý do. fix có thể kèm assigneeId (một người đang hoạt động trong dự án), và finding
   *       vẫn mở cho tới khi một commit sau không còn vấn đề. Quyết định áp dụng tiếp cho các commit sau còn vấn đề đó.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: findingId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content: { application/json: { schema: { type: object, required: [decision], properties: { decision: { type: string, enum: [fix, accept, dismiss, reopen] }, note: { type: string, maxLength: 1000 }, assigneeId: { type: string, nullable: true } } } } }
   *     responses:
   *       200: { description: "{ finding }" }
   *       400: { description: Quyết định không hợp lệ hoặc thiếu ghi chú }
   *       404: { description: Không có finding }
   *       409: { description: Một commit đã sửa vấn đề này; mở lại finding trước }
   */
  router.put("/:id/conformance/findings/:findingId/decision", auth, projectRoleMiddleware("admin"), controller.decision);

  /**
   * @swagger
   * /api/projects/{id}/conformance/findings/{findingId}/explanation:
   *   post:
   *     tags: [Conformance]
   *     summary: Giải thích finding bằng AI (UC-41)
   *     description: >
   *       Gửi cho model tên, mô tả component, luật, ADR liên quan và đường dẫn file; không gửi source code. Câu trả lời được
   *       lưu lại; refresh = true (chỉ quản lý dự án) hỏi lại model.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: findingId, required: true, schema: { type: string } }
   *     requestBody:
   *       content: { application/json: { schema: { type: object, properties: { refresh: { type: boolean } } } } }
   *     responses:
   *       200: { description: "{ finding } với explanation { text, model, at }" }
   *       429: { description: Dịch vụ AI đang bận }
   *       503: { description: Dịch vụ AI không dùng được }
   */
  router.post("/:id/conformance/findings/:findingId/explanation", auth, projectRoleMiddleware("read"), controller.explanation);

  /**
   * @swagger
   * /api/projects/{id}/conformance/seen:
   *   post:
   *     tags: [Conformance]
   *     summary: Đánh dấu người dùng đã xem các finding của dự án (MSG26)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: "{ seen: true }" } }
   */
  router.post("/:id/conformance/seen", auth, projectRoleMiddleware("read"), controller.seen);

  /**
   * @swagger
   * /api/projects/{id}/conformance/notify:
   *   post:
   *     tags: [Conformance]
   *     summary: Gửi e-mail các finding mới ngay (thay vì chờ lần fetch/mine sau)
   *     description: >
   *       Cùng quy tắc với e-mail tự động (RF-29, BR-34): chỉ finding mở, chưa quyết định, chưa từng được báo, và còn ở commit
   *       mới nhất đã kiểm trên nhánh mặc định (lỗi quy ước commit thì ở commit của nó). Mỗi người nhận mỗi vấn đề một lần.
   *       Người nhận là quản lý dự án; workspace cá nhân thêm chủ workspace. Chủ tổ chức chỉ nhận khi là quản lý dự án.
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses:
   *       200: { description: "{ findings, problems, sent, recipients }: recipients = số người còn thiếu ở lần này, 0 khi findings > 0 = không có ai để gửi; sent < recipients = chưa gửi được hết, bấm lại chỉ gửi người còn thiếu. Thêm waiting khi đang chờ kiểm commit mới nhất hoặc sơ đồ mới, lúc đó chưa gửi gì" }
   */
  router.post("/:id/conformance/notify", auth, projectRoleMiddleware("write"), controller.notify);

  return router;
}

/**
 * Not tied to one project: mounted at /api/conformance.
 *
 * @swagger
 * /api/conformance/unread:
 *   get:
 *     tags: [Conformance]
 *     summary: Số finding mở chưa xem, theo từng dự án người dùng quản lý (MSG26)
 *     security: [{ BearerAuth: [] }]
 *     responses: { 200: { description: "{ total, projects: [{ projectId, projectName, count }] }" } }
 */
export function createConformanceInboxRouter(controller: ConformanceController, jwtTokenService: JwtTokenService): Router {
  const router = Router();
  router.get("/unread", createAuthenticateMiddleware(jwtTokenService), controller.unread);
  return router;
}
