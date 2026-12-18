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
   *       - { in: query, name: limit, description: "Mặc định 200", schema: { type: integer, minimum: 1, maximum: 2000 } }
   *       - { in: query, name: status, description: "Một hoặc nhiều trạng thái, ngăn bởi dấu phẩy (unique, specific, order, ambiguous, weak, conflict, external, unmatched, unresolved, observed)", schema: { type: string } }
   *       - { in: query, name: q, description: "Tìm trong tệp, endpoint, method, handler, host và ứng viên (tối đa 200 ký tự)", schema: { type: string, maxLength: 200 } }
   *       - { in: query, name: targets, description: "Chỉ các bằng chứng tới những tệp này (phân cách bằng dấu phẩy, tối đa 50): phạm vi một bước của Path Explorer", schema: { type: string } }
   *     responses:
   *       200: { description: "{ status: ready, data: RelationshipEvidence[], page: { offset, limit, stored, total, matched, counts, topTargets } } (total > stored khi danh sách đã bị rút gọn cho vừa bản ghi; matched: số mục qua bộ lọc; counts và topTargets tính trên mọi mục đã lưu) · { status: unavailable, reason: not-analyzed | relationship-not-found }" }
   * /api/projects/{id}/architecture/containers/{containerId}/components:
   *   get:
   *     tags: [C4]
   *     summary: Sơ đồ component (C3) của một container, chiếu mapping tệp→component của snapshot (đã lưu, hoặc đề xuất trong bộ nhớ và không lưu) lên các tệp của container
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: containerId, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *     responses:
   *       200: { description: "{ status: ready | degraded, data: ComponentView (components, neighbors, relationships, mapping { source, generator, stale, confirmed }, coverage, unattributed, limitations) } · { status: analyzing } · { status: unavailable, reason: container-not-found | no-dependency-graph | too-many-files | not-analyzed | source-not-available } · { status: empty }" }
   * /api/projects/{id}/architecture/containers/{containerId}/components/{componentId}/files:
   *   get:
   *     tags: [C4]
   *     summary: Các tệp của một component trong container, và import giữa chúng với tệp của component khác (có dòng, có đánh dấu import chỉ kiểu)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: containerId, required: true, schema: { type: string } }
   *       - { in: path, name: componentId, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *     responses:
   *       200: { description: "{ status: ready, data: FileView } · { status: unavailable, reason: component-not-found | container-not-found }" }
   * /api/projects/{id}/architecture/containers/{containerId}/entrypoints:
   *   get:
   *     tags: [C4]
   *     summary: "Feature Flow: các route HTTP container khai báo (từ phân tích C2 đã lưu), mỗi route có mã luồng"
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: containerId, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *     responses:
   *       200: { description: "{ status: ready, data: { snapshotId, fullHash, entries: FlowEntryPoint[] } } · { status: analyzing } · { status: unavailable, reason }" }
   * /api/projects/{id}/architecture/containers/{containerId}/flows/{entryId}:
   *   get:
   *     tags: [C4]
   *     summary: "Feature Flow: các lời gọi truy vết tĩnh từ một route tại commit của snapshot (TypeScript compiler, không chạy mã), mỗi bước có tệp, dòng, cơ sở và cách chạy"
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: containerId, required: true, schema: { type: string } }
   *       - { in: path, name: entryId, required: true, schema: { type: string, pattern: "^[a-z]{3,7}-[0-9a-f]{16}$" } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *     responses:
   *       200: { description: "{ status: ready, data: FeatureFlow (nodes, edges, coverage, limitations, stats) } · { status: unavailable, reason: entry-point-not-found | source-not-available | commit-not-in-clone | too-many-files | too-much-code | feature-flow-not-available }" }
   */
  router.get("/:id/architecture/timeline", ...read, controller.timeline);
  router.get("/:id/architecture/containers", ...read, controller.containers);
  router.post("/:id/architecture/containers/analyze", ...write, controller.analyze);
  router.get("/:id/architecture/relationships/:relationshipId/evidence", ...read, controller.evidence);
  router.get("/:id/architecture/containers/:containerId/components", ...read, controller.components);
  router.get("/:id/architecture/containers/:containerId/components/:componentId/files", ...read, controller.componentFiles);
  router.get("/:id/architecture/containers/:containerId/health", ...read, controller.health);
  router.get("/:id/architecture/containers/:containerId/responsibilities", ...read, controller.responsibilities);
  router.get("/:id/architecture/containers/:containerId/screens", ...read, controller.screens);
  router.get("/:id/architecture/containers/:containerId/entrypoints", ...read, controller.entrypoints);
  router.get("/:id/architecture/containers/:containerId/flows/:entryId", ...read, controller.flow);
  return router;
}
