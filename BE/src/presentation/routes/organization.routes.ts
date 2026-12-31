import { Router } from "express";
import type { OrganizationController } from "../controllers/OrganizationController.js";
import type { OrgUnitController } from "../controllers/OrgUnitController.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";

/**
 * Organizations (T28). Access is checked in the use cases: members see an organization, owners change it. A
 * non-member gets 404 so organization ids cannot be probed. System Administrators have no access to organization content.
 */
export function createOrganizationRouter(controller: OrganizationController, jwtTokenService: JwtTokenService, units?: OrgUnitController): Router {
  const router = Router();
  router.use(createAuthenticateMiddleware(jwtTokenService));

  /**
   * @swagger
   * /api/organizations:
   *   get:
   *     tags: [Organizations]
   *     summary: Các tổ chức tôi là thành viên, kèm role của tôi
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200:
   *         description: "{ organizations: [{ id, name, myRole, memberCount }] }"
   */
  // BR-ACC-14: opening an organization is POST /api/admin/organizations, by a System Administrator.
  router.get("/", controller.listMine);

  /**
   * @swagger
   * /api/organizations/invitations:
   *   get:
   *     tags: [Organizations]
   *     summary: Lời mời vào tổ chức đang chờ tôi trả lời (UC-28)
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200:
   *         description: "{ invitations: [{ organizationId, organizationName, role, invitedBy, invitedAt, workspaces: [{ projectId, name, role, pathTitle }] }] }"
   * /api/organizations/{orgId}/invitation/accept:
   *   post:
   *     tags: [Organizations]
   *     summary: Chấp nhận lời mời; membership chuyển từ invited sang active
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ organization, workspaceIds }: workspaceIds là các workspace lời mời đã mở (N5), theo thứ tự"
   *       404:
   *         $ref: '#/components/responses/NotFound'
   * /api/organizations/{orgId}/invitation/decline:
   *   post:
   *     tags: [Organizations]
   *     summary: Từ chối lời mời; lời mời bị xoá
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ declined: true }"
   *       404:
   *         $ref: '#/components/responses/NotFound'
   */
  router.get("/invitations", controller.myInvitations);
  router.post("/:orgId/invitation/accept", controller.acceptInvitation);
  router.post("/:orgId/invitation/decline", controller.declineInvitation);

  /**
   * @swagger
   * /api/organizations/{orgId}:
   *   get:
   *     tags: [Organizations]
   *     summary: Chi tiết tổ chức (thành viên)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ organization }"
   *       404:
   *         $ref: '#/components/responses/NotFound'
   *   patch:
   *     tags: [Organizations]
   *     summary: Đổi tên / mô tả (Organization Owner)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               name: { type: string, minLength: 2, maxLength: 100 }
   *               description: { type: string, maxLength: 500 }
   *     responses:
   *       200:
   *         description: "{ organization }"
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   */
  router.get("/:orgId", controller.get);
  router.patch("/:orgId", controller.update);

  /**
   * @swagger
   * /api/organizations/{orgId}/members:
   *   get:
   *     tags: [Organizations]
   *     summary: Danh sách thành viên (thành viên xem được)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ members: [{ id, userId, name, email, role, addedBy, createdAt }] }"
   *   post:
   *     tags: [Organizations]
   *     summary: Thêm thành viên bằng email của tài khoản đã có (Organization Owner)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [email]
   *             properties:
   *               email: { type: string, format: email }
   *               role: { type: string, enum: [owner, admin, member], default: member, description: "Admin chỉ mời được member; role khác từ Admin → 403 (BR-ACC-10)" }
   *               workspaces:
   *                 type: array
   *                 maxItems: 20
   *                 description: "N5: các workspace mà chấp nhận lời mời sẽ vào luôn. Người mời phải là Owner hoặc PM của workspace đó (403), workspace phải thuộc tổ chức (404), lộ trình phải đã công bố (400)."
   *                 items:
   *                   type: object
   *                   required: [projectId]
   *                   properties:
   *                     projectId: { type: string }
   *                     role: { type: string, enum: [developer-analyst, project-maintainer], default: developer-analyst }
   *                     pathId: { type: string, description: "Lộ trình (đã công bố) giao cho người mới khi vào workspace" }
   *     responses:
   *       201:
   *         description: "{ member }"
   *       404:
   *         description: Không có tài khoản nào dùng email này
   *       409:
   *         description: Người này đã là thành viên
   */
  /**
   * @swagger
   * /api/organizations/{orgId}/ai-cost:
   *   get:
   *     tags: [Organizations]
   *     summary: Token và chi phí AI theo từng project của tổ chức trong một khoảng thời gian (Organization Owner/Admin, org:reports, UC-30)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: query, name: from, schema: { type: string, format: date } }
   *       - { in: query, name: to, schema: { type: string, format: date } }
   *     responses:
   *       200:
   *         description: "{ period, projects: [{ projectId, projectName, runs, inputTokens, outputTokens, totalTokens, cost, currency }], total }"
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   */
  router.get("/:orgId/ai-cost", controller.aiCost);
  /**
   * @swagger
   * /api/organizations/{orgId}/onboarding-progress:
   *   get:
   *     tags: [Organizations]
   *     summary: Tổng tiến độ onboarding của cả tổ chức (Organization Owner/Admin)
   *     description: Chỉ có con số tổng. Tên dự án, lộ trình và người học không được trả về, vì quản lý tổ chức không mở nội dung dự án.
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: orgId, required: true, schema: { type: string } }]
   *     responses:
   *       200:
   *         description: "{ totals: { workspaces, paths, people, assignments, completed, averagePercent, passed, notPassed } }"
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   */
  router.get("/:orgId/onboarding-progress", controller.onboarding);
  router.get("/:orgId/members", controller.listMembers);
  router.post("/:orgId/members", controller.addMember);

  /**
   * @swagger
   * /api/organizations/{orgId}/members/{memberId}:
   *   patch:
   *     tags: [Organizations]
   *     summary: Đổi role thành viên (chỉ Organization Owner, org:roles); không ai tự đổi role của mình (403 SELF_GRANT_FORBIDDEN); không hạ được owner cuối cùng (409 LAST_OWNER)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: memberId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [role]
   *             properties:
   *               role: { type: string, enum: [owner, admin, member] }
   *     responses:
   *       200:
   *         description: "{ member }"
   *       403:
   *         description: Không có org:roles, hoặc tự đổi role của chính mình
   *   delete:
   *     tags: [Organizations]
   *     summary: Gỡ thành viên (Owner gỡ bất kỳ ai; Admin chỉ gỡ Member) hoặc tự rời tổ chức; người bị gỡ mất quyền ở mọi project của tổ chức
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: memberId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ removedProjectMemberships }"
   *       409:
   *         description: Không gỡ được owner cuối cùng (LAST_OWNER)
   */
  router.patch("/:orgId/members/:memberId", controller.updateMemberRole);
  router.delete("/:orgId/members/:memberId", controller.removeMember);

  /**
   * @swagger
   * /api/organizations/{orgId}/members/{memberId}/suspend:
   *   post:
   *     tags: [Organizations]
   *     summary: Tạm ngưng thành viên (BR-ORG-06, org:members). Mất quyền vào mọi project của tổ chức ngay, không chiếm seat, dữ liệu giữ nguyên. Admin chỉ tạm ngưng Member; không tự tạm ngưng mình; không tạm ngưng Owner cuối cùng (409 LAST_OWNER) hay Owner còn sở hữu project (409 OWNS_PROJECTS)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: memberId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ member } với status suspended"
   *       403:
   *         description: Không có org:members, Admin tác động Owner/Admin, hoặc tự tạm ngưng mình (SELF_GRANT_FORBIDDEN)
   *       409:
   *         description: Thành viên không ở trạng thái active (CONFLICT), LAST_OWNER, OWNS_PROJECTS
   * /api/organizations/{orgId}/members/{memberId}/reactivate:
   *   post:
   *     tags: [Organizations]
   *     summary: Kích hoạt lại thành viên đã tạm ngưng (cần seat trống)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: memberId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ member } với status active"
   *       402:
   *         description: Tổ chức đã hết seat
   *       409:
   *         description: Thành viên không bị tạm ngưng (CONFLICT)
   */
  router.post("/:orgId/members/:memberId/suspend", controller.setMemberSuspended(true));
  router.post("/:orgId/members/:memberId/reactivate", controller.setMemberSuspended(false));

  /**
   * @swagger
   * /api/organizations/{orgId}/projects:
   *   get:
   *     tags: [Organizations]
   *     summary: Các project của tổ chức kèm chủ sở hữu và quản lý (org:projects, Owner và Admin). Chỉ metadata, không có nội dung project
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ projects: [{ id, name, status, createdAt, owner: { userId, name }, managers: [{ userId, name }] }] }"
   *       403:
   *         description: Không có org:projects
   */
  router.get("/:orgId/projects", controller.listProjects);

  /**
   * @swagger
   * /api/organizations/{orgId}/projects/{projectId}/manager:
   *   put:
   *     tags: [Organizations]
   *     summary: Gán quản lý project (assignProjectManager, org:projects); Owner tự gán mình được và có ghi audit (BR-ACC-12), Admin thì không (BR-ACC-02)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: projectId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [pmUserId]
   *             properties:
   *               pmUserId: { type: string, description: "Thành viên đang hoạt động của tổ chức" }
   *     responses:
   *       200:
   *         description: "{ member }"
   *       403:
   *         description: Không có org:projects, hoặc Admin tự gán mình (SELF_GRANT_FORBIDDEN)
   *       404:
   *         description: Project không thuộc tổ chức này
   */
  router.put("/:orgId/projects/:projectId/manager", controller.assignProjectManager);

  /**
   * @swagger
   * /api/organizations/{orgId}/projects/{projectId}/manager/{pmUserId}:
   *   delete:
   *     tags: [Organizations]
   *     summary: Thu lại vai trò quản lý project (org:projects). Admin chỉ thu của Member; chủ project thì vẫn là chủ
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: projectId, required: true, schema: { type: string } }
   *       - { in: path, name: pmUserId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ projectId, pmUserId }"
   *       403:
   *         description: Không có org:projects, hoặc Admin thu vai trò của Owner hay Admin
   *       404:
   *         description: Project không thuộc tổ chức này, hoặc người này không phải quản lý của project
   */
  router.delete("/:orgId/projects/:projectId/manager/:pmUserId", controller.unassignProjectManager);

  /**
   * @swagger
   * /api/organizations/{orgId}/projects/{projectId}/owner:
   *   put:
   *     tags: [Organizations]
   *     summary: Chuyển quyền sở hữu project cho một Org Owner khác (chỉ Owner, org:owner; BR-ACC-11). Cần làm trước khi hạ hoặc gỡ một Owner đang sở hữu project (409 OWNS_PROJECTS)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: projectId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [ownerUserId]
   *             properties:
   *               ownerUserId: { type: string, description: "Một Org Owner đang hoạt động" }
   *     responses:
   *       200:
   *         description: "{ projectId, previousOwnerId, ownerUserId }"
   *       400:
   *         description: Người nhận không phải Org Owner đang hoạt động (OWNER_REQUIRED)
   *       403:
   *         description: Không có org:owner
   */
  router.put("/:orgId/projects/:projectId/owner", controller.transferProjectOwnership);

  /**
   * @swagger
   * /api/organizations/{orgId}/credentials:
   *   get:
   *     tags: [Organizations]
   *     summary: Credential repo của tổ chức (Organization Owner); không bao giờ trả về token
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ credentials: [{ id, name, provider, last4, usedBy, createdBy, rotatedAt, lastUsedAt }] }"
   *   post:
   *     tags: [Organizations]
   *     summary: Thêm credential (token được mã hóa AES-256-GCM khi lưu)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [name, token]
   *             properties:
   *               name: { type: string, maxLength: 80, example: "GitHub bot (read-only)" }
   *               provider: { type: string, enum: [github, gitlab, bitbucket, other], default: github }
   *               token: { type: string, minLength: 8, maxLength: 1024, writeOnly: true }
   *     responses:
   *       201:
   *         description: "{ credential } - chỉ có last4, không có token"
   *       409:
   *         description: Tên credential đã tồn tại trong tổ chức
   */
  /**
   * @swagger
   * /api/organizations/{orgId}/ai-models:
   *   get:
   *     tags: [Organizations]
   *     summary: Các model AI mà project của tổ chức được dùng (mọi thành viên xem được)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ models (model admin cho phép, kèm external và dataAccess), allowed, defaultModelId, systemDefaultModelId, canEdit, updatedAt }" }
   *   put:
   *     tags: [Organizations]
   *     summary: Chủ tổ chức chọn model được phép và model mặc định; danh sách rỗng là bỏ giới hạn
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [allowed]
   *             properties:
   *               allowed: { type: array, items: { type: string } }
   *               defaultModelId: { type: string, nullable: true }
   *     responses:
   *       200: { description: Đã lưu }
   *       400: { description: Model không được admin cho phép, hoặc model mặc định không nằm trong danh sách }
   *       403: { description: Không phải chủ tổ chức, hoặc tổ chức đang bị tạm khoá }
   */
  router.get("/:orgId/ai-models", controller.aiModels);
  router.put("/:orgId/ai-models", controller.setAiModels);

  router.get("/:orgId/credentials", controller.listCredentials);
  router.post("/:orgId/credentials", controller.createCredential);

  /**
   * @swagger
   * /api/organizations/{orgId}/credentials/{credentialId}:
   *   put:
   *     tags: [Organizations]
   *     summary: Thay token (rotate); các project dùng credential này nhận token mới ở job kế tiếp
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: credentialId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [token]
   *             properties:
   *               token: { type: string, minLength: 8, maxLength: 1024, writeOnly: true }
   *     responses:
   *       200:
   *         description: "{ credential }"
   *   delete:
   *     tags: [Organizations]
   *     summary: Xóa credential; bị từ chối (409) khi còn project dùng nó
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: orgId, required: true, schema: { type: string } }
   *       - { in: path, name: credentialId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: Đã xóa
   *       409:
   *         description: Còn project dùng credential này
   */
  router.put("/:orgId/credentials/:credentialId", controller.rotateCredential);
  router.delete("/:orgId/credentials/:credentialId", controller.deleteCredential);

  if (units) {
    /**
     * @swagger
     * /api/organizations/{orgId}/units:
     *   get:
     *     tags: [Organizations]
     *     summary: Phòng ban, team và thành viên của chúng (mọi thành viên tổ chức, org:read). Đơn vị không cấp quyền project (Q-13)
     *     security: [{ BearerAuth: [] }]
     *     parameters:
     *       - { in: path, name: orgId, required: true, schema: { type: string } }
     *     responses:
     *       200: { description: "{ units, memberships }" }
     *       404: { description: Không phải thành viên }
     *   post:
     *     tags: [Organizations]
     *     summary: Tạo phòng ban hoặc team (org:units). Tên duy nhất trong cùng đơn vị cha (BR-OU-01); team chỉ nằm trong phòng ban
     *     security: [{ BearerAuth: [] }]
     *     parameters:
     *       - { in: path, name: orgId, required: true, schema: { type: string } }
     *     requestBody:
     *       required: true
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             required: [type, name]
     *             properties:
     *               type: { type: string, enum: [department, team] }
     *               name: { type: string, maxLength: 80 }
     *               parentId: { type: string, nullable: true }
     *               description: { type: string, maxLength: 500 }
     *     responses:
     *       201: { description: Đã tạo }
     *       403: { description: Không có org:units }
     *       409: { description: Trùng tên trong cùng đơn vị cha }
     */
    router.get("/:orgId/units", units.list);
    router.post("/:orgId/units", units.create);
    /**
     * @swagger
     * /api/organizations/{orgId}/units/{unitId}:
     *   patch:
     *     tags: [Organizations]
     *     summary: Đổi tên, mô tả hoặc chuyển đơn vị sang đơn vị cha khác (BR-OU-05; không đổi quyền project)
     *     security: [{ BearerAuth: [] }]
     *     parameters:
     *       - { in: path, name: orgId, required: true, schema: { type: string } }
     *       - { in: path, name: unitId, required: true, schema: { type: string } }
     *     responses:
     *       200: { description: Đã cập nhật }
     *       400: { description: Đặt đơn vị vào chính nó hoặc vào một team }
     *   delete:
     *     tags: [Organizations]
     *     summary: Giải thể đơn vị; đơn vị con chuyển lên đơn vị cha (BR-OU-02), membership kết thúc (xoá mềm)
     *     security: [{ BearerAuth: [] }]
     *     parameters:
     *       - { in: path, name: orgId, required: true, schema: { type: string } }
     *       - { in: path, name: unitId, required: true, schema: { type: string } }
     *     responses:
     *       200: { description: "{ movedUnits, removedMemberships }" }
     */
    router.patch("/:orgId/units/:unitId", units.update);
    router.delete("/:orgId/units/:unitId", units.remove);
    /**
     * @swagger
     * /api/organizations/{orgId}/units/{unitId}/members:
     *   post:
     *     tags: [Organizations]
     *     summary: Thêm thành viên đang hoạt động vào đơn vị; phòng ban đầu tiên của một người là phòng ban chính (isPrimary)
     *     security: [{ BearerAuth: [] }]
     *     parameters:
     *       - { in: path, name: orgId, required: true, schema: { type: string } }
     *       - { in: path, name: unitId, required: true, schema: { type: string } }
     *     requestBody:
     *       required: true
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             required: [userId]
     *             properties:
     *               userId: { type: string }
     *               isPrimary: { type: boolean }
     *               roleInUnit: { type: string, enum: [member, lead] }
     *     responses:
     *       201: { description: Đã thêm }
     *       409: { description: Đã ở trong đơn vị }
     */
    router.post("/:orgId/units/:unitId/members", units.addMember);
    /**
     * @swagger
     * /api/organizations/{orgId}/unit-memberships/{membershipId}:
     *   patch:
     *     tags: [Organizations]
     *     summary: Đặt phòng ban chính hoặc vai trò hiển thị (member/lead) trong đơn vị
     *     security: [{ BearerAuth: [] }]
     *     parameters:
     *       - { in: path, name: orgId, required: true, schema: { type: string } }
     *       - { in: path, name: membershipId, required: true, schema: { type: string } }
     *     responses:
     *       200: { description: Đã cập nhật }
     *   delete:
     *     tags: [Organizations]
     *     summary: Gỡ khỏi đơn vị
     *     security: [{ BearerAuth: [] }]
     *     parameters:
     *       - { in: path, name: orgId, required: true, schema: { type: string } }
     *       - { in: path, name: membershipId, required: true, schema: { type: string } }
     *     responses:
     *       200: { description: Đã gỡ }
     * /api/organizations/{orgId}/unit-memberships/{membershipId}/transfer:
     *   post:
     *     tags: [Organizations]
     *     summary: Chuyển nhân viên sang đơn vị khác trong một thao tác (BR-OU-04)
     *     security: [{ BearerAuth: [] }]
     *     parameters:
     *       - { in: path, name: orgId, required: true, schema: { type: string } }
     *       - { in: path, name: membershipId, required: true, schema: { type: string } }
     *     requestBody:
     *       required: true
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             required: [toUnitId]
     *             properties:
     *               toUnitId: { type: string }
     *     responses:
     *       200: { description: Đã chuyển }
     */
    router.patch("/:orgId/unit-memberships/:membershipId", units.updateMember);
    router.delete("/:orgId/unit-memberships/:membershipId", units.removeMember);
    router.post("/:orgId/unit-memberships/:membershipId/transfer", units.transfer);
  }

  return router;
}
