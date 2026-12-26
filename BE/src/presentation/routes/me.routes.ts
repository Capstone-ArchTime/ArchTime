import { Router } from "express";
import type { MeController } from "../controllers/MeController.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";

/**
 * @swagger
 * tags:
 *   - name: Me
 *     description: Ngữ cảnh của người đang đăng nhập (tổ chức, dự án và quyền ở từng nơi)
 */
export function createMeRouter(controller: MeController, jwtTokenService: JwtTokenService): Router {
  const router = Router();
  const auth = createAuthenticateMiddleware(jwtTokenService);

  /**
   * @swagger
   * /api/me/context:
   *   get:
   *     tags: [Me]
   *     summary: Các tổ chức và dự án của người đang đăng nhập, kèm vai trò và quyền ở từng nơi
   *     description: |
   *       Chỉ để giao diện biết nên hiện hay ẩn nút; mỗi route vẫn tự kiểm quyền (OrganizationAccessPolicy,
   *       ProjectAccessPolicy).
   *       - `organizations`: các tổ chức người dùng là thành viên đang hoạt động. Lời mời chưa nhận, người bị tạm ngưng
   *         trong tổ chức hay đã rời tổ chức thì không có tổ chức đó, cũng không có dự án của nó.
   *         `suspended: true` khi System Administrator đang khóa tổ chức; khi đó `actions` chỉ còn `org:read`.
   *       - `projects`: các dự án người dùng đọc được (chủ dự án cá nhân, người có vai trò trong dự án), và với Organization
   *         Owner hay Admin thì mọi dự án của tổ chức: chưa được giao vai trò thì chỉ `metadata` (Owner thêm `owner`). Dự án public của người khác không liệt kê (mở bằng link).
   *         `role`: owner, organization-owner, organization-admin, project-maintainer (Project manager),
   *         developer-analyst (Member), system-administrator, viewer. `actions`: metadata, read, propose, write, admin, owner.
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200:
   *         description: Ngữ cảnh của người dùng
   *         content:
   *           application/json:
   *             example:
   *               success: true
   *               data:
   *                 user: { id: "64f1...", role: "developer-analyst" }
   *                 organizations:
   *                   - { id: "6b0f...", name: "Acme", role: "member", suspended: false, actions: ["org:read"] }
   *                 projects:
   *                   - id: "6b10..."
   *                     name: "acme-api"
   *                     organizationId: "6b0f..."
   *                     role: "project-maintainer"
   *                     actions: ["metadata", "read", "propose", "write", "admin"]
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   */
  router.get("/context", auth, controller.getContext);

  return router;
}
