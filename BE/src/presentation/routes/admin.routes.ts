import { Router } from "express";
import type { AdminUserController } from "../controllers/AdminUserController.js";
import type { AdminJobController } from "../controllers/AdminJobController.js";
import type { AdminAuditController } from "../controllers/AdminAuditController.js";
import type { AdminSettingsController } from "../controllers/AdminSettingsController.js";
import type { AdminMetricsController } from "../controllers/AdminMetricsController.js";
import type { AdminLlmController } from "../controllers/LlmController.js";
import type { AdminOrganizationController } from "../controllers/AdminOrganizationController.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";
import { authorize } from "../middlewares/authorize.js";
import { UserRole } from "../../domain/entities/User.js";

export interface AdminControllersConfig {
  userController: AdminUserController;
  jobController: AdminJobController;
  auditController: AdminAuditController;
  settingsController: AdminSettingsController;
  metricsController: AdminMetricsController;
  llmController: AdminLlmController;
  organizationController?: AdminOrganizationController;
}

export function createAdminRouter(
  controllers: AdminControllersConfig,
  jwtTokenService: JwtTokenService,
): Router {
  const router = Router();
  const {
    userController,
    jobController,
    auditController,
    settingsController,
    metricsController,
    llmController,
    organizationController,
  } = controllers;

  // All admin routes require authentication and SYSTEM_ADMINISTRATOR role
  router.use(createAuthenticateMiddleware(jwtTokenService));
  router.use(authorize(UserRole.SYSTEM_ADMINISTRATOR));

  // ────────────────────────────────────────────────────────────
  // Organizations (T44): metadata only
  // ────────────────────────────────────────────────────────────
  /**
   * @swagger
   * /api/admin/organizations:
   *   get:
   *     tags: [Admin - Organizations]
   *     summary: Danh sách tổ chức (chỉ metadata)
   *     description: Tên, mô tả, người tạo, owner, số thành viên, số project. Không có nội dung project nào.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: query, name: page, schema: { type: integer, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, default: 10, maximum: 50 } }
   *       - { in: query, name: search, schema: { type: string }, description: Tìm theo tên tổ chức }
   *     responses:
   *       200:
   *         description: "{ organizations: [{ id, name, description, createdAt, createdBy, owners, memberCount, projectCount }] } + meta"
   *       401: { $ref: "#/components/responses/Unauthorized" }
   *       403: { $ref: "#/components/responses/Forbidden" }
   *   post:
   *     tags: [Admin - Organizations]
   *     summary: Tạo tổ chức và mời người làm chủ (BR-ACC-14)
   *     description: >
   *       Chỉ System Administrator tạo được tổ chức. Người được mời trở thành Organization Owner khi chấp nhận; nếu chưa có
   *       tài khoản, email chứa link kích hoạt (7 ngày) để họ tự đặt mật khẩu. Admin không trở thành thành viên. Có ghi audit log.
   *     security: [{ BearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content: { application/json: { schema: { type: object, required: [name, ownerEmail], properties: { name: { type: string, minLength: 2, maxLength: 100 }, description: { type: string, maxLength: 500 }, ownerEmail: { type: string, format: email } } } } }
   *     responses:
   *       201: { description: "{ organization } với invitedOwners" }
   *       400: { $ref: "#/components/responses/ValidationError" }
   *       403: { $ref: "#/components/responses/Forbidden" }
   * /api/admin/organizations/{id}/owner:
   *   post:
   *     tags: [Admin - Organizations]
   *     summary: Mời (lại) người làm chủ cho tổ chức chưa có chủ (BR-ACC-14)
   *     description: Thay cho lời mời làm chủ còn mở. Bị từ chối khi tổ chức đã có chủ.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content: { application/json: { schema: { type: object, required: [email], properties: { email: { type: string, format: email } } } } }
   *     responses:
   *       200: { description: "{ organization } với invitedOwners" }
   *       404: { $ref: "#/components/responses/NotFound" }
   *       409: { description: Tổ chức đã có chủ }
   * /api/admin/organizations/{id}:
   *   get:
   *     tags: [Admin - Organizations]
   *     summary: Chi tiết tổ chức (chỉ metadata)
   *     description: >
   *       Thành viên (tên, email, vai trò) và project ở mức metadata (tên, trạng thái, visibility, số commit, ngày tạo).
   *       Không có địa chỉ repository, mô tả project, token, mã nguồn, evidence, map hay ADR.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ organization }" }
   *       404: { $ref: "#/components/responses/NotFound" }
   * /api/admin/organizations/{id}/suspend:
   *   post:
   *     tags: [Admin - Organizations]
   *     summary: Tạm khoá tổ chức (RF-14, UC-25)
   *     description: >
   *       Mọi workspace của tổ chức bị đóng với mọi người (kể cả owner) và owner không sửa được tổ chức cho tới khi mở lại.
   *       Không xoá dữ liệu nào. Có ghi audit log. Admin vẫn chỉ xem metadata.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content: { application/json: { schema: { type: object, required: [reason], properties: { reason: { type: string, minLength: 5, maxLength: 500 } } } } }
   *     responses:
   *       200: { description: "{ organization } với status = suspended" }
   *       400: { description: Thiếu lý do }
   *       404: { $ref: "#/components/responses/NotFound" }
   *       409: { description: Tổ chức đã bị khoá }
   * /api/admin/organizations/{id}/reactivate:
   *   post:
   *     tags: [Admin - Organizations]
   *     summary: Mở lại tổ chức đã tạm khoá (RF-14, UC-25)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ organization } với status = active" }
   *       404: { $ref: "#/components/responses/NotFound" }
   *       409: { description: Tổ chức không bị khoá }
   */
  if (organizationController) {
    router.get("/organizations", organizationController.list);
    router.post("/organizations", organizationController.create);
    router.post("/organizations/:id/owner", organizationController.inviteOwner);
    router.get("/organizations/:id", organizationController.get);
    router.post("/organizations/:id/suspend", organizationController.suspend);
    router.post("/organizations/:id/reactivate", organizationController.reactivate);
  }

  // ────────────────────────────────────────────────────────────
  // 1. User Management (SA-02)
  // ────────────────────────────────────────────────────────────
  /**
   * @swagger
   * /api/admin/users:
   *   get:
   *     tags: [Admin - User Management]
   *     summary: Lấy danh sách người dùng hệ thống (SA-02)
   *     description: Hỗ trợ tìm kiếm theo tên/email, lọc theo vai trò (role), trạng thái (status) và phân trang.
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 10 }
   *       - in: query
   *         name: search
   *         schema: { type: string }
   *         description: Tìm theo tên hoặc email người dùng
   *       - in: query
   *         name: role
   *         schema: { type: string, enum: [developer-analyst, system-administrator] }
   *       - in: query
   *         name: status
   *         schema: { type: string, enum: [active, suspended] }
   *     responses:
   *       200:
   *         description: Danh sách người dùng thành công
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success: { type: boolean, example: true }
   *                 data:
   *                   type: object
   *                   properties:
   *                     users:
   *                       type: array
   *                       items: { $ref: "#/components/schemas/AdminUser" }
   *                 meta: { $ref: "#/components/schemas/PaginationMeta" }
   *       401:
   *         $ref: "#/components/responses/Unauthorized"
   *       403:
   *         $ref: "#/components/responses/Forbidden"
   */
  router.get("/users", userController.getUsers);

  /**
   * @swagger
   * /api/admin/users/invite:
   *   post:
   *     tags: [Admin - User Management]
   *     summary: Mời/tạo người dùng mới vào hệ thống (SA-02)
   *     description: Tạo tài khoản với vai trò chỉ định và gửi email cấp mật khẩu tạm thời.
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [name, email, role]
   *             properties:
   *               name: { type: string, example: "Nguyen Van A" }
   *               email: { type: string, format: email, example: "user@archtime.io" }
   *               role: { type: string, enum: [developer-analyst, system-administrator], example: "developer-analyst" }
   *               temporaryPassword: { type: string, example: "ArchTime#2026!" }
   *     responses:
   *       201:
   *         description: Mời người dùng thành công
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success: { type: boolean, example: true }
   *                 data:
   *                   type: object
   *                   properties:
   *                     user: { $ref: "#/components/schemas/AdminUser" }
   *                     temporaryPassword: { type: string }
   *                 message: { type: string, example: "User invited successfully." }
   *       400:
   *         $ref: "#/components/responses/ValidationError"
   *       401:
   *         $ref: "#/components/responses/Unauthorized"
   *       403:
   *         $ref: "#/components/responses/Forbidden"
   *       409:
   *         description: Email đã tồn tại
   */
  router.post("/users/invite", userController.inviteUser);

  /**
   * @swagger
   * /api/admin/users/{id}/role:
   *   patch:
   *     tags: [Admin - User Management]
   *     summary: Cập nhật vai trò (role) của người dùng (SA-02)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [role]
   *             properties:
   *               role: { type: string, enum: [developer-analyst, system-administrator], example: "system-administrator" }
   *     responses:
   *       200:
   *         description: Cập nhật vai trò thành công
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success: { type: boolean, example: true }
   *                 data:
   *                   type: object
   *                   properties:
   *                     user: { $ref: "#/components/schemas/AdminUser" }
   *                 message: { type: string, example: "User role updated successfully." }
   *       400:
   *         $ref: "#/components/responses/ValidationError"
   *       401:
   *         $ref: "#/components/responses/Unauthorized"
   *       403:
   *         $ref: "#/components/responses/Forbidden"
   *       404:
   *         $ref: "#/components/responses/NotFound"
   */
  router.patch("/users/:id/role", userController.updateRole);

  /**
   * @swagger
   * /api/admin/users/{id}/suspend:
   *   patch:
   *     tags: [Admin - User Management]
   *     summary: Khóa / Đình chỉ tài khoản người dùng (SA-02)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               reason: { type: string, example: "Vi phạm quy định hệ thống" }
   *     responses:
   *       200:
   *         description: Khóa tài khoản thành công
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success: { type: boolean, example: true }
   *                 data:
   *                   type: object
   *                   properties:
   *                     user: { $ref: "#/components/schemas/AdminUser" }
   *                 message: { type: string, example: "User suspended successfully." }
   *       400:
   *         description: Không thể tự khóa tài khoản của mình hoặc tài khoản admin duy nhất
   *       401:
   *         $ref: "#/components/responses/Unauthorized"
   *       403:
   *         $ref: "#/components/responses/Forbidden"
   *       404:
   *         $ref: "#/components/responses/NotFound"
   */
  router.patch("/users/:id/suspend", userController.suspendUser);

  /**
   * @swagger
   * /api/admin/users/{id}/reactivate:
   *   patch:
   *     tags: [Admin - User Management]
   *     summary: Mở khóa / Kích hoạt lại tài khoản người dùng (SA-02)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Mở khóa tài khoản thành công
   *         content:
   *           application/json:
   *             schema:
   *               type: object
   *               properties:
   *                 success: { type: boolean, example: true }
   *                 data:
   *                   type: object
   *                   properties:
   *                     user: { $ref: "#/components/schemas/AdminUser" }
   *                 message: { type: string, example: "User reactivated successfully." }
   *       401:
   *         $ref: "#/components/responses/Unauthorized"
   *       403:
   *         $ref: "#/components/responses/Forbidden"
   *       404:
   *         $ref: "#/components/responses/NotFound"
   */
  router.patch("/users/:id/reactivate", userController.reactivateUser);

  // ────────────────────────────────────────────────────────────
  // 2. Mining Jobs Monitor (SA-03)
  // ────────────────────────────────────────────────────────────
  /**
   * @swagger
   * /api/admin/jobs:
   *   get:
   *     tags: [Admin - Mining Jobs]
   *     summary: Lấy toàn bộ danh sách mining jobs của hệ thống
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 10 }
   *       - in: query
   *         name: status
   *         schema: { type: string, enum: [queued, running, completed, failed, cancelled] }
   *       - in: query
   *         name: kind
   *         schema: { type: string, enum: [scan, mine, abstract] }
   *       - in: query
   *         name: projectId
   *         schema: { type: string }
   *       - in: query
   *         name: search
   *         schema: { type: string }
   *         description: Tìm theo tên dự án hoặc email người yêu cầu
   *     responses:
   *       200:
   *         description: Danh sách mining jobs thành công
   */
  router.get("/jobs", jobController.getJobs);

  /**
   * @swagger
   * /api/admin/jobs/{id}/cancel:
   *   post:
   *     tags: [Admin - Mining Jobs]
   *     summary: Quản trị viên hủy một mining job đang chạy hoặc trong hàng đợi
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Hủy job thành công
   */
  router.post("/jobs/:id/cancel", jobController.cancelJob);

  // ────────────────────────────────────────────────────────────
  // 3. Audit Log (SA-05)
  // ────────────────────────────────────────────────────────────
  /**
   * @swagger
   * /api/admin/audit-logs:
   *   get:
   *     tags: [Admin - Audit Logs]
   *     summary: Lấy nhật ký kiểm toán hệ thống
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 20 }
   *       - in: query
   *         name: action
   *         schema: { type: string }
   *       - in: query
   *         name: userId
   *         schema: { type: string }
   *       - in: query
   *         name: targetType
   *         schema: { type: string }
   *       - in: query
   *         name: from
   *         schema: { type: string, format: date-time }
   *       - in: query
   *         name: to
   *         schema: { type: string, format: date-time }
   *     responses:
   *       200:
   *         description: Danh sách sự kiện kiểm toán
   */
  router.get("/audit-logs", auditController.getAuditLogs);

  // ────────────────────────────────────────────────────────────
  // 4. System Settings (SA-04)
  // ────────────────────────────────────────────────────────────
  /**
   * @swagger
   * /api/admin/settings:
   *   get:
   *     tags: [Admin - System Settings]
   *     summary: Lấy thông tin cấu hình hệ thống
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: Cấu hình hệ thống hiện tại
   *   put:
   *     tags: [Admin - System Settings]
   *     summary: Cập nhật cấu hình hệ thống
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               maxConcurrentJobs: { type: integer, example: 5 }
   *               maxRepoSizeMb: { type: integer, example: 500 }
   *               miningTimeoutMinutes: { type: integer, example: 60 }
   *               defaultLlmProvider: { type: string, enum: [gemini, claude, openai, none] }
   *               maintenanceMode: { type: boolean }
   *               allowPublicRegistration: { type: boolean }
   *     responses:
   *       200:
   *         description: Cập nhật cấu hình thành công
   */
  router.get("/settings", settingsController.getSettings);
  router.put("/settings", settingsController.updateSettings);

  /**
   * @swagger
   * /api/admin/settings/api-keys:
   *   post:
   *     tags: [Admin - System Settings]
   *     summary: Tạo API key mới
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [name]
   *             properties:
   *               name: { type: string, example: "CI Integration Key" }
   *     responses:
   *       201:
   *         description: API key tạo thành công
   */
  router.post("/settings/api-keys", settingsController.createApiKey);

  /**
   * @swagger
   * /api/admin/settings/api-keys/{id}:
   *   delete:
   *     tags: [Admin - System Settings]
   *     summary: Thu hồi API key
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Thu hồi API key thành công
   */
  router.delete("/settings/api-keys/:id", settingsController.revokeApiKey);

  // ────────────────────────────────────────────────────────────
  // 5. Dashboard Metrics & Services Status (SA-01)
  // ────────────────────────────────────────────────────────────
  /**
   * @swagger
   * /api/admin/metrics:
   *   get:
   *     tags: [Admin - Metrics & Health]
   *     summary: Lấy số liệu tài nguyên server và thống kê ứng dụng
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: "Metrics hệ thống: system, stats, build { version, commit, builtAt }, process, disk, quota [{ kind, used, limit, resetsAt }], jobIssues [{ kind, count, projectId, projectName, errorCode, retryable }]; không đo được thì null hoặc vắng"
   */
  router.get("/metrics", metricsController.getMetrics);

  /**
   * @swagger
   * /api/admin/services/status:
   *   get:
   *     tags: [Admin - Metrics & Health]
   *     summary: Kiểm tra tình trạng kết nối các dịch vụ (DB, Git, SMTP, AI)
   *     security:
   *       - BearerAuth: []
   *     responses:
   *       200:
   *         description: "Trạng thái các dịch vụ (status, latencyMs, configured, errorCode); không trả địa chỉ, tên DB hay nội dung lỗi thô"
   */
  router.get("/services/status", metricsController.getServicesStatus);

  /**
   * @swagger
   * /api/admin/logs:
   *   get:
   *     tags: [Admin - Metrics & Health]
   *     summary: Xem logs hệ thống phân trang
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 25 }
   *       - in: query
   *         name: level
   *         schema: { type: string, enum: [info, warn, error] }
   *       - in: query
   *         name: search
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Logs hệ thống
   */
  router.get("/logs", metricsController.getLogs);

  // ────────────────────────────────────────────────────────────
  // AI models: registry, health, usage, comparison, benchmark
  // ────────────────────────────────────────────────────────────

  /**
   * @swagger
   * /api/admin/llm-models:
   *   get:
   *     tags: [Admin - AI Models]
   *     summary: Danh sách model AI (không bao giờ trả API key, chỉ hasApiKey + apiKeyLast4) kèm usage 30 ngày
   *     security: [{ BearerAuth: [] }]
   *     responses: { 200: { description: "{ models, defaultModelId, allowUserModelChoice, scoring, serverConfig }" } }
   *   post:
   *     tags: [Admin - AI Models]
   *     summary: Thêm model
   *     security: [{ BearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [displayName, provider, model]
   *             properties:
   *               key: { type: string, example: "claude-sonnet-5-5" }
   *               displayName: { type: string, example: "Claude Sonnet 5.5" }
   *               provider: { type: string, enum: [anthropic, gemini, openai-compatible] }
   *               model: { type: string, example: "claude-sonnet-5-5" }
   *               baseUrl: { type: string, example: "http://localhost:11434/v1" }
   *               apiKey: { type: string, description: "Mã hoá AES-256-GCM bằng LLM_SECRET_KEY" }
   *               pricing: { type: object, properties: { inputPerMTok: { type: number }, outputPerMTok: { type: number }, cacheReadPerMTok: { type: number } } }
   *               options: { type: object, properties: { effort: { type: string, enum: [low, medium, high] }, maxTokens: { type: integer }, timeoutMs: { type: integer }, temperature: { type: number }, jsonMode: { type: boolean } } }
   *               enabled: { type: boolean }
   *               visibleToUsers: { type: boolean }
   *               isDefault: { type: boolean }
   *     responses: { 201: { description: Created }, 409: { description: "Key đã tồn tại" } }
   */
  router.get("/llm-models", llmController.list);
  router.post("/llm-models", llmController.create);

  /**
   * @swagger
   * /api/admin/llm-models/leaderboard:
   *   get:
   *     tags: [Admin - AI Models]
   *     summary: So sánh model (ModelScore 0-100, breakdown quality/stability/latency/cost/tokens) và model đề xuất
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: query, name: mode, schema: { type: string, enum: [refine, name-only] } }
   *       - { in: query, name: windowDays, schema: { type: integer } }
   *       - { in: query, name: purpose, schema: { type: string, enum: [user, benchmark, all] } }
   *       - { in: query, name: preset, schema: { type: string, enum: [balanced, quality, budget, custom] } }
   *     responses: { 200: { description: OK } }
   * /api/admin/llm-models/test-all:
   *   post:
   *     tags: [Admin - AI Models]
   *     summary: Health check mọi model đang bật
   *     security: [{ BearerAuth: [] }]
   *     responses: { 200: { description: OK } }
   */
  router.get("/llm-models/leaderboard", llmController.leaderboard);
  router.post("/llm-models/test-all", llmController.testAll);

  /**
   * @swagger
   * /api/admin/llm-models/discover:
   *   post:
   *     tags: [Admin - AI Models]
   *     summary: Liệt kê model nhà cung cấp có cho một API key (đánh dấu model chat / miễn phí / đã thêm). Key chỉ dùng cho request này
   *     security: [{ BearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [provider]
   *             properties:
   *               provider: { type: string, enum: [anthropic, gemini, openai-compatible] }
   *               baseUrl: { type: string, example: "https://api.groq.com/openai/v1" }
   *               apiKey: { type: string }
   *               fromModelId: { type: string, description: "Dùng key đã lưu của model này" }
   *     responses: { 200: { description: "{ models: [{ id, chat, reason, free, pricing, contextWindow, registered }] }" } }
   */
  router.post("/llm-models/discover", llmController.discover);

  /**
   * @swagger
   * /api/admin/llm-models/{id}:
   *   patch:
   *     tags: [Admin - AI Models]
   *     summary: Sửa model (apiKey null = xoá key; bỏ trống = giữ nguyên)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: OK } }
   *   delete:
   *     tags: [Admin - AI Models]
   *     summary: Xoá model (model đã có lịch sử chạy thì chỉ tắt và ẩn)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: "{ deleted, archived }" } }
   * /api/admin/llm-models/{id}/default:
   *   post:
   *     tags: [Admin - AI Models]
   *     summary: Đặt làm model mặc định (dùng khi user không chọn model)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: OK } }
   * /api/admin/llm-models/{id}/test:
   *   post:
   *     tags: [Admin - AI Models]
   *     summary: Health check (gửi prompt rất nhỏ, đo latency và token, cập nhật health)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: "{ status, latencyMs, usage, error }" } }
   */
  router.patch("/llm-models/:id", llmController.update);
  router.delete("/llm-models/:id", llmController.remove);
  router.post("/llm-models/:id/default", llmController.setDefault);
  router.post("/llm-models/:id/test", llmController.test);

  /**
   * @swagger
   * /api/admin/llm-usage:
   *   get:
   *     tags: [Admin - AI Models]
   *     summary: Thống kê token / cost / số lần chạy / lỗi theo ngày, model hoặc user
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: query, name: from, schema: { type: string, format: date } }
   *       - { in: query, name: to, schema: { type: string, format: date } }
   *       - { in: query, name: modelId, schema: { type: string } }
   *       - { in: query, name: userId, schema: { type: string } }
   *       - { in: query, name: groupBy, schema: { type: string, enum: [day, model, user] } }
   *     responses: { 200: { description: "{ totals, groupBy, rows }" } }
   */
  router.get("/llm-usage", llmController.usage);

  /**
   * @swagger
   * /api/admin/llm-benchmarks:
   *   get:
   *     tags: [Admin - AI Models]
   *     summary: Các lần benchmark đã chạy
   *     security: [{ BearerAuth: [] }]
   *     responses: { 200: { description: OK } }
   *   post:
   *     tags: [Admin - AI Models]
   *     summary: Chạy 2-8 model trên cùng một snapshot để so sánh công bằng (không ghi đè kiến trúc của project)
   *     security: [{ BearerAuth: [] }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [projectId, snapshotId, modelIds]
   *             properties:
   *               projectId: { type: string }
   *               snapshotId: { type: string }
   *               modelIds: { type: array, items: { type: string } }
   *     responses: { 202: { description: "{ jobId, benchmarkId }" } }
   * /api/admin/llm-benchmarks/targets:
   *   get:
   *     tags: [Admin - AI Models]
   *     summary: Project và snapshot có thể dùng để benchmark
   *     security: [{ BearerAuth: [] }]
   *     responses: { 200: { description: OK } }
   * /api/admin/llm-benchmarks/{id}:
   *   get:
   *     tags: [Admin - AI Models]
   *     summary: Kết quả một lần benchmark
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: OK } }
   */
  router.get("/llm-benchmarks", llmController.benchmarks);
  router.post("/llm-benchmarks", llmController.startBenchmark);
  router.get("/llm-benchmarks/targets", llmController.benchmarkTargets);
  router.get("/llm-benchmarks/:id", llmController.benchmark);

  return router;
}
