import { Router, type RequestHandler } from "express";
import type { C4Controller } from "../controllers/C4Controller.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";
import type { ProjectAction } from "../middlewares/projectRole.js";

/**
 * Sơ đồ C4 của một dự án (gắn dưới /api/projects), dựng bằng phân tích tĩnh mã nguồn ở commit của snapshot.
 * Xem cần quyền đọc; chạy lại phân tích cần quyền ghi (chủ project, quản lý dự án, chủ tổ chức).
 */
export function createC4Router(
  controller: C4Controller,
  jwtTokenService: JwtTokenService,
  projectRoleMiddleware: (action: ProjectAction) => RequestHandler,
): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(jwtTokenService);
  const read = [authenticate, projectRoleMiddleware("read")];
  const write = [authenticate, projectRoleMiddleware("write")];

  /**
   * @swagger
   * /api/projects/{id}/architecture/containers:
   *   get:
   *     tags: [C4]
   *     summary: Sơ đồ container (C2) của một snapshot, suy ra bằng phân tích tĩnh mã nguồn
   *     description: |
   *       Đọc mã nguồn ở commit của snapshot từ bản clone của workspace (chỉ đọc git object, không checkout, không chạy mã
   *       của repository, không đọc tệp .env hay tệp bí mật). Kết quả được lưu theo (snapshot, phiên bản phân tích) và dùng lại
   *       khi commit, đồ thị và phiên bản phân tích không đổi. Đây là suy luận từ mã nguồn, không phải kiến trúc lúc chạy.
   *       Không có snapshotId thì dùng snapshot mặc định của Architecture Map.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *     responses:
   *       200:
   *         description: |
   *           { status: ready | degraded, data: ContainerView } · { status: analyzing } · { status: empty | unavailable, reason }
   *           · { status: error, message }. Lý do: no-snapshot, snapshot-not-found, source-not-available, commit-not-in-clone,
   *           no-manifest, no-application-container.
   * /api/projects/{id}/architecture/containers/analyze:
   *   post:
   *     tags: [C4]
   *     summary: Phân tích lại sơ đồ container của một snapshot (chủ project, quản lý dự án, chủ tổ chức)
   *     description: Bị từ chối khi đang quét hoặc mine repository (mining-in-progress) và khi vừa chạy lại dưới 30 giây (reanalyze-too-soon).
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     requestBody:
   *       content:
   *         application/json:
   *           schema: { type: object, properties: { snapshotId: { type: string } } }
   *     responses:
   *       200: { description: "Như GET containers" }
   * /api/projects/{id}/architecture/relationships/{relationshipId}/evidence:
   *   get:
   *     tags: [C4]
   *     summary: Bằng chứng mã nguồn của một quan hệ (hoặc các lời gọi chưa xếp được của một container, id calls-<container>) trong sơ đồ container (tệp, dòng, handler, host/port, trạng thái khớp)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: relationshipId, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *       - { in: query, name: offset, schema: { type: integer, minimum: 0 } }
   *       - { in: query, name: limit, schema: { type: integer, minimum: 1, maximum: 2000 } }
   *     responses:
   *       200: { description: "{ status: ready, data: RelationshipEvidence[], page: { offset, limit, stored, total } } (total > stored khi danh sách đã bị rút gọn cho vừa bản ghi) · { status: unavailable, reason: not-analyzed | relationship-not-found }" }
   * /api/projects/{id}/architecture/containers/{containerId}/components:
   *   get:
   *     tags: [C4]
   *     summary: Sơ đồ component (C3) của một container (chưa có, trả về unavailable not-built)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: containerId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ status: unavailable, reason: not-built }" }
   */
  router.get("/:id/architecture/containers", ...read, controller.containers);
  router.post("/:id/architecture/containers/analyze", ...write, controller.analyze);
  router.get("/:id/architecture/relationships/:relationshipId/evidence", ...read, controller.evidence);
  router.get("/:id/architecture/containers/:containerId/components", ...read, controller.components);
  router.get("/:id/architecture/components/:componentId/files", ...read, controller.components);
  return router;
}
