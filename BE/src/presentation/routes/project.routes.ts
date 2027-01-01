import { Router, type RequestHandler } from "express";
import type { ProjectController } from "../controllers/ProjectController.js";
import type { MemberController } from "../controllers/MemberController.js";
import type { WorkspaceController } from "../controllers/WorkspaceController.js";
import type { ProjectMaintainerController } from "../controllers/ProjectMaintainerController.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import type { ProjectAction } from "../middlewares/projectRole.js";

export function createProjectRouter(
  projectController: ProjectController,
  jwtTokenService: JwtTokenService,
  memberController?: MemberController,
  projectRoleMiddleware?: (action: ProjectAction) => RequestHandler,
  workspaceController?: WorkspaceController,
  pmController?: ProjectMaintainerController,
): Router {

  const router = Router();

  // Apply auth middleware to all project routes
  router.use(createAuthenticateMiddleware(jwtTokenService));

  const checkRole = (action: ProjectAction): RequestHandler => {
    return projectRoleMiddleware
      ? projectRoleMiddleware(action)
      : (_req, _res, next) => next();
  };

  /**
   * @swagger
   * tags:
   *   name: Projects
   *   description: Quản lý dự án, kho code và thành viên
   */

  /**
   * @swagger
   * /api/projects:
   *   post:
   *     tags: [Projects]
   *     summary: Đăng ký dự án mới
   *     security:
   *       - BearerAuth: []
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [name, repoUrl]
   *             properties:
   *               name:
   *                 type: string
   *                 example: My Awesome Project
   *               description:
   *                 type: string
   *                 example: A project about software evolution
   *               repoUrl:
   *                 type: string
   *                 format: uri
   *                 example: https://github.com/org/repo
   *               visibility:
   *                 type: string
   *                 enum: [public, private]
   *                 example: public
   *               token:
   *                 type: string
   *                 description: GitHub personal access token (chỉ cần nếu repo private). Chỉ ghi, không bao giờ được trả về; lưu dạng mã hoá AES-256-GCM.
   *               organizationId:
   *                 type: string
   *                 description: Tạo project trong tổ chức này (người gọi phải là Organization Owner). Bỏ trống = không gian cá nhân.
   *               credentialId:
   *                 type: string
   *                 description: Credential của tổ chức dùng để clone (cần organizationId; không gửi kèm token).
   *     responses:
   *       201:
   *         description: Dự án đã được đăng ký
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *             example:
   *               success: true
   *               data: { project: { id: "64f1...", name: "My Awesome Project", status: "pending" } }
   *               message: "Workspace registered successfully."
   *       400:
   *         $ref: '#/components/responses/ValidationError'
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *   get:
   *     tags: [Projects]
   *     summary: Lấy danh sách dự án của người dùng (có phân trang)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *         description: Số trang (bắt đầu từ 1)
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 10, maximum: 100 }
   *         description: Số bản ghi mỗi trang
   *       - in: query
   *         name: scope
   *         schema: { type: string, enum: [all, managed, participating, owned], default: all }
   *         description: Phạm vi dự án cần lấy (managed = quản lý, participating = tham gia, owned = sở hữu, all = tất cả)
   *       - in: query
   *         name: search
   *         schema: { type: string }
   *         description: Từ khóa tìm kiếm theo tên hoặc mô tả dự án
   *     responses:
   *       200:
   *         description: Danh sách dự án
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *             example:
   *               success: true
   *               data: { projects: [] }
   *               meta: { page: 1, limit: 10, total: 3, totalPages: 1 }
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   */
  router.post("/", projectController.registerProject);
  router.get("/", projectController.getProjects);

  /**
   * @swagger
   * /api/projects/jobs:
   *   get:
   *     tags: [Projects]
   *     summary: Lấy danh sách mining jobs (có phân trang)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 10, maximum: 100 }
   *     responses:
   *       200:
   *         description: Danh sách mining jobs
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *             example:
   *               success: true
   *               data: { jobs: [] }
   *               meta: { page: 1, limit: 10, total: 0, totalPages: 0 }
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   */
  router.get("/jobs", projectController.getMiningJobs); // must be before /:id

  // ── Team Member Routes (for Project manager dashboard) ──
  if (memberController) {
    /**
     * @swagger
     * /api/projects/team/members:
     *   get:
     *     tags: [Projects]
     *     summary: Lấy danh sách thành viên nhóm tổng hợp (theo quyền quản trị hoặc dự án)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: query
     *         name: project
     *         schema: { type: string }
     *         description: ID dự án hoặc "all"
     *       - in: query
     *         name: q
     *         schema: { type: string }
     *         description: Tìm kiếm theo tên hoặc email
     *     responses:
     *       200:
     *         description: Danh sách thành viên nhóm
     *         content:
     *           application/json:
     *             schema:
     *               $ref: '#/components/schemas/SuccessResponse'
     *       401:
     *         $ref: '#/components/responses/Unauthorized'
     */
    router.get("/team/members", memberController.getTeamMembers);
  }

  /**
   * @swagger
   * /api/projects/jobs/{jobId}/cancel:
   *   post:
   *     tags: [Projects]
   *     summary: Hủy một mining job đang chạy
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: jobId
   *         required: true
   *         schema: { type: string }
   *         description: ID của mining job
   *     responses:
   *       200:
   *         description: Job đã được hủy
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       404:
   *         $ref: '#/components/responses/NotFound'
   */
  router.post("/jobs/:jobId/cancel", projectController.cancelMiningJob);

  /**
   * @swagger
   * /api/projects/{id}:
   *   get:
   *     tags: [Projects]
   *     summary: Lấy thông tin chi tiết một dự án
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *         description: ID của project
   *     responses:
   *       200:
   *         description: Thông tin chi tiết dự án kèm quyền người dùng
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   *       404:
   *         $ref: '#/components/responses/NotFound'
   */
  router.get("/:id", checkRole("metadata"), projectController.getProjectById);

  /**
   * @swagger
   * /api/projects/{id}:
   *   delete:
   *     tags: [Projects]
   *     summary: Xóa dự án (chỉ Project Owner hoặc Organization Owner)
   *     description: |
   *       Quản lý dự án, Member và System Administrator không xóa được project (403).
   *       Project thuộc tổ chức: Organization Owner xóa được; người không còn trong tổ chức bị từ chối kể cả khi là người tạo.
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *         description: ID của project
   *     responses:
   *       200:
   *         description: Dự án đã được xóa
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *             example:
   *               success: true
   *               data: null
   *               message: "Workspace deleted successfully."
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   *       404:
   *         $ref: '#/components/responses/NotFound'
   */
  router.delete("/:id", checkRole("owner"), projectController.deleteProject);

  /**
   * @swagger
   * /api/projects/{id}/viewer-access:
   *   get:
   *     tags: [Projects]
   *     summary: Viewer được làm gì trong workspace cá nhân công khai (UC-16, BR-17)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ viewerAccess: { publicRead, allowChat, dailyLimit } }"
   *   patch:
   *     tags: [Projects]
   *     summary: "Chủ workspace bật/tắt cho viewer xem, cho viewer hỏi mentor và giới hạn số câu hỏi mỗi ngày"
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               publicRead: { type: boolean }
   *               allowChat: { type: boolean }
   *               dailyLimit: { type: integer, minimum: 1, maximum: 200 }
   *     responses:
   *       200:
   *         description: "{ viewerAccess }"
   *       400:
   *         $ref: '#/components/responses/ValidationError'
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   */
  router.get("/:id/viewer-access", checkRole("read"), projectController.getViewerAccess);
  router.patch("/:id/viewer-access", checkRole("owner"), projectController.updateViewerAccess);

  /**
   * @swagger
   * /api/projects/{id}/repository-token:
   *   put:
   *     tags: [Projects]
   *     summary: Nhập lại token Git của dự án cá nhân private (chỉ chủ dự án)
   *     description: Server dùng token đọc danh sách nhánh của đúng kho đã đăng ký trước khi lưu. Mọi lỗi đều giữ nguyên token cũ. Không phản hồi nào chứa token.
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [token]
   *             properties:
   *               token: { type: string, format: password, minLength: 8, maxLength: 500 }
   *     responses:
   *       200:
   *         description: "{ saved: true, verified: true }"
   *       400:
   *         description: "reason token_format (sai dạng) hoặc token_refused (máy chủ Git từ chối)"
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   *       409:
   *         description: "reason organization_project, public_repository, untrusted_host hoặc changed"
   *       503:
   *         description: "reason host_unreachable: chưa kiểm được nên chưa lưu"
   */
  // "metadata": the use case tells an owner of an organization why not, and everybody else who can see the project that it is the owner's.
  router.put("/:id/repository-token", checkRole("metadata"), projectController.replaceRepositoryToken);

  /**
   * @swagger
   * /api/projects/{id}/scan:
   *   post:
   *     tags: [Projects]
   *     summary: Quét (clone/fetch) repository và ghi nhận lịch sử commit
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *     responses:
   *       202:
   *         description: Scan job đã được tạo
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       404:
   *         $ref: '#/components/responses/NotFound'
   */
  router.post("/:id/scan", checkRole("write"), projectController.scanProject);

  /**
   * @swagger
   * /api/projects/{id}/mine:
   *   post:
   *     tags: [Projects]
   *     summary: Bắt đầu mining Git history của dự án (Chỉ Quản lý dự án / Admin)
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
   *               mode:
   *                 type: string
   *                 enum: [range, remaining, milestones]
   *                 example: remaining
   *                 description: "milestones: mine tagged commits (releases) first, then the rest, skipping anything already mined"
   *               milestonesOnly:
   *                 type: boolean
   *                 description: "milestones mode: stop after the tagged commits"
   *               since:
   *                 type: string
   *                 format: date
   *                 example: "2024-02-01"
   *               until:
   *                 type: string
   *                 format: date
   *                 example: "2024-02-29"
   *               force:
   *                 type: boolean
   *                 example: false
   *                 description: "range mode: also mine again the commits of the range that are already mined"
   *     responses:
   *       200:
   *         description: Mining job đã được tạo
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *             example:
   *               success: true
   *               data: { jobId: "64f1..." }
   *               message: "Mining job started."
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   *       404:
   *         $ref: '#/components/responses/NotFound'
   */
  router.post("/:id/mine", checkRole("write"), projectController.mineProject);

  /**
   * @swagger
   * /api/projects/{id}/mining:
   *   get:
   *     tags: [Projects]
   *     summary: Tổng quan tiến trình mining (coverage, remaining, active job)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *     responses:
   *       200:
   *         description: Mining overview
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   */
  router.get("/:id/mining", checkRole("metadata"), projectController.getMiningOverview);

  /**
   * @swagger
   * /api/projects/{id}/mining/estimate:
   *   get:
   *     tags: [Projects]
   *     summary: Ước tính số commit trong khoảng thời gian chỉ định
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *       - in: query
   *         name: since
   *         schema: { type: string, format: date }
   *       - in: query
   *         name: until
   *         schema: { type: string, format: date }
   *       - in: query
   *         name: force
   *         description: true thì tính cả các commit đã mining (mining lại)
   *         schema: { type: boolean, default: false }
   *     responses:
   *       200:
   *         description: Kết quả ước tính
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   */
  router.get("/:id/mining/estimate", checkRole("write"), projectController.estimateMining);

  /**
   * @swagger
   * /api/projects/{id}/snapshots:
   *   get:
   *     tags: [Projects]
   *     summary: Lấy danh sách snapshots của dự án (có phân trang, hỗ trợ summary)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 10, maximum: 100 }
   *       - in: query
   *         name: summary
   *         schema: { type: string, enum: ["1", "true"] }
   *         description: Nếu "1" hoặc "true", loại bỏ nodes/edges để giảm dung lượng
   *     responses:
   *       200:
   *         description: Danh sách snapshots
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *             example:
   *               success: true
   *               data: { snapshots: [] }
   *               meta: { page: 1, limit: 10, total: 0, totalPages: 0 }
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   */
  router.get("/:id/snapshots", checkRole("read"), projectController.getSnapshots);

  /**
   * @swagger
   * /api/projects/{id}/snapshots/compare:
   *   get:
   *     tags: [Projects]
   *     summary: So sánh hai snapshots
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *       - in: query
   *         name: baseId
   *         required: true
   *         schema: { type: string }
   *         description: ID của snapshot gốc (cũ hơn)
   *       - in: query
   *         name: targetId
   *         required: true
   *         schema: { type: string }
   *         description: ID của snapshot đích (mới hơn)
   *     responses:
   *       200:
   *         description: Kết quả so sánh hai snapshots
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *       400:
   *         $ref: '#/components/responses/ValidationError'
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   */
  router.get(
    "/:id/snapshots/compare",
    checkRole("read"),
    projectController.compareSnapshots,
  );

  /**
   * @swagger
   * /api/projects/{id}/evidences:
   *   get:
   *     tags: [Projects]
   *     summary: Lấy danh sách evidences của dự án (có phân trang)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *       - in: query
   *         name: page
   *         schema: { type: integer, default: 1 }
   *       - in: query
   *         name: limit
   *         schema: { type: integer, default: 10, maximum: 100 }
   *     responses:
   *       200:
   *         description: Danh sách evidences
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *             example:
   *               success: true
   *               data: { evidences: [] }
   *               meta: { page: 1, limit: 10, total: 0, totalPages: 0 }
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   */
  router.get("/:id/evidences", checkRole("read"), projectController.getEvidences);

  /**
   * @swagger
   * /api/projects/{id}/evidences/{evidenceId}/impact:
   *   get:
   *     tags: [Projects]
   *     summary: Commit của một evidence đã thay đổi những component và cạnh component nào (suy luận)
   *     description: >
   *       Cầu nối đọc-lúc-gọi giữa evidence (cấp commit) và component (cấp snapshot), không lưu gì thêm. Snapshot của commit
   *       tìm bằng evidence.commit == snapshot.hash trong project; baseline là snapshot sớm hơn gần nhất (giống lúc mining).
   *       So sánh các dependency file-với-file đã resolve giữa hai snapshot rồi chiếu lên mapping đã lưu của snapshot đó.
   *       File đổi tên = một file bị xoá + một file mới; file bị commit xoá không thuộc component nào (unmapped).
   *       Không bao giờ tự tạo mapping (có thể gọi AI và tốn tiền).
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: evidenceId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: >
   *           Luôn có { label: "INFERENCE", note, evidence, snapshot, baseline, hasBaseline, fileChanges: { pairsAdded, pairsRemoved, filesAdded, filesRemoved }, grouped }.
   *           Nếu snapshot chưa có mapping thì grouped=false kèm reason (và chỉ có số liệu file thô ở fileChanges).
   *           Nếu có (grouped=true) thì thêm mapping: { generator, createdAt, stale, staleReasons (graph-changed, algorithm-changed; chỉ có khi stale) },
   *           components: [{ id, filesAdded, filesRemoved, pairsAdded, pairsRemoved }],
   *           componentEdges: [{ id, kind (cross, internal hoặc unmapped), source, target, added, removed }] với added/removed = { totalFilePairs, filePairs: [{ source, target }] } (tối đa 10 cặp file mỗi bên),
   *           unmappedFiles: { total, files } (tối đa 20 file) và unmappedPairs (dependency mà cả hai file đều không thuộc component).
   *           Cạnh unmapped có một đầu không thuộc component (source hoặc target là null, id dùng "(unmapped)").
   *       400: { description: evidenceId không hợp lệ }
   *       404: { description: Không có evidence này trong project, hoặc chưa có snapshot của commit }
   */
  router.get("/:id/evidences/:evidenceId/impact", checkRole("read"), projectController.getEvidenceImpact);

  // ── Project Member Management Endpoints ──
  if (memberController) {
    /**
     * @swagger
     * /api/projects/{id}/members:
     *   get:
     *     tags: [Projects]
     *     summary: Lấy danh sách thành viên của dự án
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Danh sách thành viên dự án
     *         content:
     *           application/json:
     *             schema:
     *               $ref: '#/components/schemas/SuccessResponse'
     *       401:
     *         $ref: '#/components/responses/Unauthorized'
     *       403:
     *         $ref: '#/components/responses/Forbidden'
     *   post:
     *     tags: [Projects]
     *     summary: Mời thành viên mới vào dự án (Chỉ Quản lý dự án / Admin)
     *     description: Gửi cùng một lời mời như POST /members/invite. Người được mời chỉ thành thành viên sau khi chấp nhận; phản hồi trả về member có status là invited.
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
     *             required: [email, name]
     *             properties:
     *               email:
     *                 type: string
     *                 format: email
     *                 example: dev@example.com
     *               name:
     *                 type: string
     *                 example: Alice Developer
     *               role:
     *                 type: string
     *                 enum: [developer-analyst, project-maintainer]
     *                 default: developer-analyst
     *     responses:
     *       201:
     *         description: Đã mời thành viên thành công
     *         content:
     *           application/json:
     *             schema:
     *               $ref: '#/components/schemas/SuccessResponse'
     *       400:
     *         $ref: '#/components/responses/ValidationError'
     *       401:
     *         $ref: '#/components/responses/Unauthorized'
     *       403:
     *         $ref: '#/components/responses/Forbidden'
     */
    router.get("/:id/members", checkRole("read"), memberController.getProjectMembers);
    router.post("/:id/members", checkRole("admin"), memberController.inviteMember);

    /**
     * @swagger
     * /api/projects/{id}/members/{memberId}:
     *   patch:
     *     tags: [Projects]
     *     summary: Cập nhật vai trò thành viên trong dự án (Chỉ Quản lý dự án / Admin)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: memberId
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
     *               role:
     *                 type: string
     *                 enum: [developer-analyst, project-maintainer]
     *     responses:
     *       200:
     *         description: Đã cập nhật vai trò thành công
     *         content:
     *           application/json:
     *             schema:
     *               $ref: '#/components/schemas/SuccessResponse'
     *       400:
     *         $ref: '#/components/responses/ValidationError'
     *       401:
     *         $ref: '#/components/responses/Unauthorized'
     *       403:
     *         $ref: '#/components/responses/Forbidden'
     *   delete:
     *     tags: [Projects]
     *     summary: Xóa thành viên hoặc thu hồi lời mời (Chỉ Quản lý dự án / Admin)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: memberId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Đã xóa thành viên thành công
     *         content:
     *           application/json:
     *             schema:
     *               $ref: '#/components/schemas/SuccessResponse'
     *       401:
     *         $ref: '#/components/responses/Unauthorized'
     *       403:
     *         $ref: '#/components/responses/Forbidden'
     */
    router.patch(
      "/:id/members/:memberId",
      checkRole("admin"),
      memberController.updateMemberRole,
    );
    router.delete(
      "/:id/members/:memberId",
      checkRole("admin"),
      memberController.removeMember,
    );
  }

  if (workspaceController) {
    /**
     * @swagger
     * /api/projects/{id}/workspace:
     *   get:
     *     tags: [Workspace]
     *     summary: Lấy dữ liệu kiến trúc workspace của dự án (diagram, rules, decisions)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *         description: Project ID
     *     responses:
     *       200:
     *         description: Dữ liệu workspace của dự án
     *         content:
     *           application/json:
     *             schema:
     *               $ref: '#/components/schemas/SuccessResponse'
     *             example:
     *               success: true
     *               data:
     *                 workspace:
     *                   id: "64f1a2b3c4d5e6f7a8b9c0d1"
     *                   projectId: "64f1a2b3c4d5e6f7a8b9c0d1"
     *                   revision: 1
     *                   diagram:
     *                     components: []
     *                     dependencies: []
     *                     revision: 1
     *                     confirmedAt: null
     *                   rules: []
     *                   decisions: []
     *       401:
     *         $ref: '#/components/responses/Unauthorized'
     *       403:
     *         $ref: '#/components/responses/Forbidden'
     *       404:
     *         $ref: '#/components/responses/NotFound'
   *   put:
   *     tags: [Workspace]
   *     summary: Lưu dữ liệu kiến trúc workspace (kiểm soát revision - Optimistic Concurrency Control)
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *         description: Project ID
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [diagram]
   *             properties:
   *               expectedRevision:
   *                 type: integer
   *                 example: 1
   *                 description: Revision hiện tại mà client đang có để kiểm tra xung đột
   *               diagram:
   *                 $ref: '#/components/schemas/WorkspaceDiagram'
   *               rules:
   *                 type: array
   *                 items:
   *                   $ref: '#/components/schemas/WorkspaceRule'
   *               decisions:
   *                 type: array
   *                 items:
   *                   $ref: '#/components/schemas/WorkspaceDecision'
   *     responses:
   *       200:
   *         description: Lưu dữ liệu workspace thành công
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/SuccessResponse'
   *       400:
   *         $ref: '#/components/responses/ValidationError'
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       403:
   *         $ref: '#/components/responses/Forbidden'
   *       404:
   *         $ref: '#/components/responses/NotFound'
   *       409:
   *         description: Xung đột revision (Optimistic Concurrency Control)
   *         content:
   *           application/json:
   *             schema:
   *               $ref: '#/components/schemas/ErrorResponse'
   *             example:
   *               success: false
   *               error:
   *                 code: CONFLICT
   *                 message: "Workspace revision conflict: expected revision 1, but current revision on server is 2. Please reload to avoid overwriting newer changes."
   */
    router.get(
      "/:id/workspace",
      checkRole("read"),
      workspaceController.getWorkspace,
    );
    router.put(
      "/:id/workspace",
      checkRole("write"),
      workspaceController.saveWorkspace,
    );
    /**
     * @swagger
     * /api/projects/{id}/workspace/components/{componentId}/paths:
     *   put:
     *     tags: [Workspace]
     *     summary: Gán path prefix cho một component của sơ đồ (RF-08, BR-27)
     *     description: >
     *       Prefix được chuẩn hoá (dấu /, bỏ ./ ở đầu và / ở cuối). Mỗi prefix chỉ thuộc một component (MSG24);
     *       prefix lồng nhau được phép, prefix dài nhất thắng. Không làm mất xác nhận của sơ đồ.
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - { in: path, name: id, required: true, schema: { type: string } }
     *       - { in: path, name: componentId, required: true, schema: { type: string } }
     *     requestBody:
     *       required: true
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             required: [pathPrefixes]
     *             properties:
     *               pathPrefixes: { type: array, maxItems: 50, items: { type: string, maxLength: 200 }, example: ["BE/src/billing", "BE/src/payments"] }
     *               expectedRevision: { type: integer, example: 4 }
     *     responses:
     *       200: { description: "{ component, revision }" }
     *       400: { description: "Prefix không hợp lệ, hoặc trùng với component khác (MSG24)" }
     *       404: { description: "Không có workspace hoặc component" }
     *       409: { description: "Workspace đã bị người khác sửa (revision cũ)" }
     */
    router.put(
      "/:id/workspace/components/:componentId/paths",
      checkRole("write"),
      workspaceController.setComponentPaths,
    );
  }

  /**
   * @swagger
   * /api/projects/{id}/architecture:
   *   get:
   *     tags: [Projects]
   *     summary: Lấy bản đồ kiến trúc (architecture map) của snapshot
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - in: path
   *         name: id
   *         required: true
   *         schema: { type: string }
   *       - in: query
   *         name: snapshotId
   *         schema: { type: string }
   *         description: ID snapshot cần xem (mặc định snapshot mới nhất)
   *     responses:
   *       200:
   *         description: "Architecture map data; mapping: { generator, algorithmVersion, createdAt, stale, staleReasons (graph-changed, algorithm-changed; chỉ có khi stale), confirmed (PM đã xác nhận cách nhóm này), receipt }"
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   */
  /**
   * @swagger
   * /api/projects/{id}/architecture/overview:
   *   get:
   *     summary: Tổng quan kiến trúc của snapshot (kiểu kiến trúc kèm bằng chứng, các lớp, Folder view)
   *     description: |
   *       Trả lời "đây là kiến trúc gì": các kiểu kiến trúc (Clean, Layered, Hexagonal, MVC, Modular monolith, Front end
   *       theo component) với mức Strong/Moderate/Weak/None suy ra từ checklist tiêu chí, độ phủ phụ thuộc, các lớp và số
   *       phụ thuộc giữa chúng, cùng Folder view (FACT) dựng từ cây thư mục. Dùng được cả khi chưa nhóm component.
   *       Đây là gợi ý của sản phẩm, không phải kết quả nghiên cứu; không thay đổi phương pháp đã đóng băng.
   *     tags: [Architecture]
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string }, description: "Mặc định: snapshot mới nhất" }
   *       - { in: query, name: depth, schema: { type: integer, minimum: 1, maximum: 6 }, description: "Độ sâu thư mục của Folder view; mặc định tự chọn 5–20 thư mục" }
   *     responses:
   *       200: { description: Tổng quan kiến trúc }
   *       404: { description: Không có project hoặc snapshot }
   */
  router.get("/:id/architecture/overview", checkRole("read"), projectController.getArchitectureOverview);
  router.get("/:id/architecture", checkRole("read"), projectController.getArchitecture);
  router.post("/:id/architecture", checkRole("write"), projectController.generateArchitecture);

  /**
   * @swagger
   * /api/projects/{id}/architecture/refine:
   *   post:
   *     tags: [Projects]
   *     summary: Tinh chỉnh bản đồ kiến trúc bằng AI; kết quả đạt kiểm chứng thành đề xuất, sơ đồ đang lưu không đổi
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
   *               snapshotId: { type: string, description: "Snapshot cần vẽ (mặc định snapshot mới nhất)" }
   *               modelId: { type: string, description: "Model AI (GET /api/llm/models); bỏ trống = model mặc định do Admin chọn" }
   *     responses:
   *       202:
   *         description: Refine job đã được tạo
   *       400:
   *         description: Model không tồn tại, bị tắt hoặc không dành cho user
   *       401:
   *         $ref: '#/components/responses/Unauthorized'
   *       403:
   *         description: Admin đã tắt quyền chọn model
   */
  router.post("/:id/architecture/refine", checkRole("write"), projectController.refineArchitecture);

  /**
   * @swagger
   * /api/projects/{id}/architecture/refine/preview:
   *   get:
   *     tags: [Projects]
   *     summary: Xem trước Refine sẽ làm gì với model đã chọn; không gọi AI, không trừ credit
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *       - { in: query, name: modelId, schema: { type: string } }
   *     responses:
   *       200: { description: "{ mode: refine|name-only, reason: null|file-count|too-few-files|few-clusters|request-limit, files, maxRefineFiles, minFiles, minComponents, filesSent, clusters, tokens: { prompt, answer, limit }, sends, sourceCode, model, blocked: null|{ code, message } }" }
   */
  router.get("/:id/architecture/refine/preview", checkRole("write"), projectController.getRefinePreview);

  /**
   * @swagger
   * /api/projects/{id}/architecture/refinements:
   *   get:
   *     tags: [Projects]
   *     summary: Các lượt tinh chỉnh bằng AI của một snapshot, mới nhất trước, kể cả lượt bị loại, lỗi hoặc hủy
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string } }
   *       - { in: query, name: limit, schema: { type: integer, default: 20, maximum: 100 } }
   *     responses:
   *       200: { description: "{ refinements: [{ id, status: pending|applied|discarded|superseded|rejected|failed|cancelled, createdAt, decidedAt, mode, model, provider, fallback, fallbackReason, createdBy, accepted, movedRatio, attempts, issues }] }" }
   * /api/projects/{id}/architecture/refinements/{refinementId}:
   *   get:
   *     tags: [Projects]
   *     summary: Một lượt tinh chỉnh; nếu đang chờ quyết định thì kèm thay đổi so với sơ đồ đang lưu và các tệp chuyển thiếu căn cứ
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: refinementId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ id, status, snapshotId, receipt, components, audit, comparison, requires: [replaces-manual|replaces-ai|replaces-confirmed|unsupported-moves], blocked: null|{ code: SNAPSHOT_CHANGED|GROUPING_CHANGED, message } }" }
   *       404: { description: Không có lượt này trong workspace }
   * /api/projects/{id}/architecture/refinements/{refinementId}/apply:
   *   post:
   *     tags: [Projects]
   *     summary: Áp dụng một đề xuất lên sơ đồ đang lưu
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: refinementId, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [snapshotId]
   *             properties:
   *               snapshotId: { type: string, description: "Snapshot đang xem; phải là snapshot của đề xuất" }
   *               acknowledge: { type: array, items: { type: string }, description: "Mọi mục trong requires mà người dùng đã đồng ý" }
   *     responses:
   *       200: { description: Sơ đồ sau khi áp dụng }
   *       409: { description: "error.reason: CONFIRMATION_REQUIRED (kèm requires) | WRONG_SNAPSHOT | SNAPSHOT_CHANGED | GROUPING_CHANGED | ALREADY_DECIDED" }
   * /api/projects/{id}/architecture/refinements/{refinementId}/discard:
   *   post:
   *     tags: [Projects]
   *     summary: Bỏ một đề xuất, giữ nguyên sơ đồ đang lưu
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: refinementId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: Sơ đồ đang lưu }
   *       409: { description: "error.reason: ALREADY_DECIDED" }
   */
  router.get("/:id/architecture/refinements", checkRole("write"), projectController.getRefinements);
  router.get("/:id/architecture/refinements/:refinementId", checkRole("write"), projectController.getRefinement);
  router.post("/:id/architecture/refinements/:refinementId/apply", checkRole("write"), projectController.applyRefinement);
  router.post("/:id/architecture/refinements/:refinementId/discard", checkRole("write"), projectController.discardRefinement);

  /**
   * @swagger
   * /api/projects/{id}/architecture/ai-reading:
   *   get:
   *     tags: [Projects]
   *     summary: Nhận định của AI về mô hình kiến trúc của một snapshot (đã lưu); null nếu chưa ai chạy. Chỉ là gợi ý sản phẩm, không phải kết quả nghiên cứu
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string }, description: "Mặc định snapshot mới nhất" }
   *     responses:
   *       200: { description: "{ reading: { snapshotId, language, model, systems, attempts, usage, latencyMs, createdAt } | null }" }
   *   post:
   *     tags: [Projects]
   *     summary: Nhờ AI nhận diện mô hình kiến trúc. Dùng được mọi model tổ chức cho phép, kể cả model ngoài mạng (quyết định PO 14/12/2026); giao diện ưu tiên model nội bộ và hỏi người dùng trước khi gửi cho model bên ngoài. Chỉ gửi đường dẫn thư mục, số tệp và số lượng import, không gửi mã nguồn. Câu trả lời được kiểm chứng với code rồi lưu theo snapshot
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               snapshotId: { type: string }
   *               modelId: { type: string, description: "Bỏ trống = model mặc định" }
   *               language: { type: string, enum: [en, vi] }
   *     responses:
   *       200: { description: "{ reading }" }
   *       400: { description: "Không có model dùng được, snapshot không có tệp nguồn hoặc quá nhiều tệp, hoặc model không đưa ra câu trả lời dùng được" }
   *       409: { description: "AI đang đọc snapshot này" }
   */
  router.get("/:id/architecture/ai-reading", checkRole("read"), projectController.getArchitectureAiReading);
  router.post("/:id/architecture/ai-reading", checkRole("write"), projectController.readArchitectureWithAi);

  /**
   * @swagger
   * /api/projects/{id}/architecture/runs:
   *   get:
   *     tags: [Projects]
   *     summary: Lịch sử các lần dùng AI của project, gồm vẽ kiến trúc và câu hỏi ở AI Insights (model, token input/output/total, latency, cost; chất lượng chỉ có ở lần vẽ kiến trúc, mode chat thì quality là null). Chủ project, quản lý dự án và chủ tổ chức thấy của mọi người; thành viên và người xem chỉ thấy các lần của chính mình
   *     security:
   *       - BearerAuth: []
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: page, schema: { type: integer, default: 1 } }
   *       - { in: query, name: limit, schema: { type: integer, default: 20 } }
   *     responses:
   *       200:
   *         description: "{ runs, totals, meta }"
   */
  router.get("/:id/architecture/runs", checkRole("read"), projectController.getArchitectureRuns);

  /**
   * @swagger
   * /api/projects/{id}/architecture/reference:
   *   get:
   *     tags: [Projects]
   *     summary: Kiến trúc tham chiếu (do người dùng khai báo) để chấm điểm sơ đồ (Adjusted Rand Index)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: "{ components: [{ name, prefixes }] }" } }
   *   put:
   *     tags: [Projects]
   *     summary: Lưu kiến trúc tham chiếu (danh sách rỗng = xoá)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             properties:
   *               components:
   *                 type: array
   *                 items: { type: object, properties: { name: { type: string, example: "Domain" }, prefixes: { type: array, items: { type: string }, example: ["BE/src/domain/"] } } }
   *     responses: { 200: { description: OK } }
   */
  /**
   * @swagger
   * /api/projects/{id}/architecture/match:
   *   get:
   *     tags: [Projects]
   *     summary: Ghép component giữa hai snapshot (giữ nguyên, đổi tên, tách, gộp, tái cấu trúc, xoá, thêm)
   *     description: >
   *       Ghép qua các file chung, không qua id component (mỗi snapshot được phân cụm riêng). Snapshot có ngày commit sớm
   *       hơn là "before". Cả hai snapshot phải đã có component (POST /api/projects/{id}/architecture).
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: baseId, required: true, schema: { type: string } }
   *       - { in: query, name: targetId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ before, after, regrouped (hai cách nhóm do ArchTime tạo theo cách không so sánh được: thay đổi có thể không đến từ mã nguồn, không xác nhận hay bác bỏ được), regenerate (chỉ khi regrouped: before và/hoặc after, bên cần tạo lại component), matching: { links, changes, successor, moves, moveSource (git | names), files, summary } }" }
   *       400: { description: Thiếu snapshot, hai snapshot trùng nhau, hoặc snapshot chưa có component }
   *       404: { description: Snapshot không thuộc workspace này }
   * /api/projects/{id}/architecture/packages:
   *   get:
   *     tags: [Projects]
   *     summary: Các thư mục (package) đổi gì giữa hai snapshot
   *     description: >
   *       Không cần snapshot đã có component và không dùng AI. Cho thấy những thay đổi nhỏ hơn một component. Mỗi thay đổi
   *       nói về một thư mục mới, mất, chuyển chỗ, gộp hay tách, ở bất kỳ cấp nào, tính cả mọi thứ bên trong; inside là các
   *       thư mục lớn nhất trong đó. removed: số file bị xoá nhiều hơn số file chuyển đi, after là nơi phần lớn hơn của số
   *       còn lại chuyển đến. folderStays (renamed): chỉ một phần chuyển đi, thư mục cũ vẫn còn file. elsewhere (renamed,
   *       merged, split): số file của thư mục đã mất chuyển đến nơi không được nêu tên. split: part là số file đi về từng nơi;
   *       dưới hai nơi có từ 3 file trở lên thì chỉ là vài file rời nhau. isNew: thư mục sau chưa có file nào ở snapshot
   *       trước. Một hai file rời một thư mục còn lại thì không báo. within: package (thư mục tối đa 3 cấp) có ở cả hai
   *       snapshot mà thay đổi nằm gọn bên trong; inPackages: tổng của các package có nhiều thay đổi, mỗi file đếm một lần. restructured, reason "replaced": package có ở cả hai snapshot nhưng ít
   *       nhất một nửa số file đã là file khác (direct: chỉ tính các file nằm ngay trong thư mục đó). extraction.sameFiles = false: có thể một trong hai snapshot do bản ArchTime
   *       cũ đọc, bản này bỏ qua file Kotlin, nên file .kt báo mới hay bị xoá có thể vốn có ở cả hai; cũng có thể là false
   *       khi cùng một bản đọc cả hai.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: baseId, required: true, schema: { type: string } }
   *       - { in: query, name: targetId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ before, after, extraction: { comparable, before, after, sameFiles }, depth, packages, files, moveSource (git | names), changes: [{ kind, before, after (mỗi bên: { folder, files, inside, insideTotal, isNew, part }), reason, folderStays, elsewhere, direct, within, moved, added, removed }], inPackages: [{ folder, moved, added, removed }] }" }
   *       400: { description: Thiếu snapshot hoặc hai snapshot trùng nhau }
   *       404: { description: Snapshot không thuộc workspace này }
   * /api/projects/{id}/architecture/lineage:
   *   get:
   *     tags: [Projects]
   *     summary: Theo dõi từng component qua các snapshot đã có component (tối đa 60 snapshot gần nhất)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: "{ snapshots, lineages, byComponent, steps }" } }
   */
  router.get("/:id/architecture/match", checkRole("read"), projectController.getArchitectureMatch);
  router.get("/:id/architecture/packages", checkRole("read"), projectController.getArchitecturePackages);

  /**
   * @swagger
   * /api/projects/{id}/architecture/versions:
   *   get:
   *     tags: [Projects]
   *     summary: Dòng thời gian Architecture Version (CF-07, thiết kế 09 §1) gồm các release (snapshot có tag) và các mốc PM đánh dấu, cũ trước mới sau, kèm trạng thái PM xác nhận
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: "{ versions: [{ snapshotId, hash, date, label, kind: release|milestone, confirmed, confirmedBy, confirmedAt, note }] }" } }
   * /api/projects/{id}/architecture/versions/{snapshotId}:
   *   put:
   *     tags: [Projects]
   *     summary: PM đánh dấu một commit đã mine là mốc (milestone) và/hoặc xác nhận một version (chỉ quản lý dự án)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: snapshotId, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema: { type: object, properties: { milestone: { type: boolean }, confirmed: { type: boolean }, note: { type: string, maxLength: 500 } } }
   *     responses:
   *       200: { description: "{ version }" }
   *       400: { description: Xác nhận một commit chưa là mốc, hoặc dữ liệu sai }
   *       404: { description: Snapshot không thuộc workspace này }
   * /api/projects/{id}/architecture/change-reviews:
   *   get:
   *     tags: [Projects]
   *     summary: Quyết định của PM (confirmed/rejected) cho các thay đổi phát hiện giữa hai snapshot; thay đổi chưa có quyết định là "detected"
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: before, required: true, schema: { type: string } }
   *       - { in: query, name: after, required: true, schema: { type: string } }
   *     responses: { 200: { description: "{ reviews: [{ changeKey, status, note, reviewedBy, reviewedAt }] }" } }
   *   put:
   *     tags: [Projects]
   *     summary: PM xác nhận hoặc bác bỏ một thay đổi đã phát hiện (status detected để bỏ quyết định). Có audit log
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [before, after, changeKey, status]
   *             properties:
   *               before: { type: string }
   *               after: { type: string }
   *               changeKey: { type: string, example: "split:c1>c4,c5" }
   *               status: { type: string, enum: [detected, confirmed, rejected] }
   *               note: { type: string, maxLength: 500 }
   *     responses:
   *       200: { description: "{ review }" }
   *       400: { description: Dữ liệu sai }
   *       409: { description: "Hai snapshot được ArchTime nhóm theo cách không so sánh được (regrouped): tạo lại component của bên mà /architecture/match nêu trong regenerate rồi quyết định" }
   */
  router.get("/:id/architecture/versions", checkRole("read"), projectController.getArchitectureVersions);
  router.put("/:id/architecture/versions/:snapshotId", checkRole("admin"), projectController.setArchitectureVersion);
  router.get("/:id/architecture/change-reviews", checkRole("read"), projectController.getChangeReviews);
  router.put("/:id/architecture/change-reviews", checkRole("admin"), projectController.reviewChange);
  router.get("/:id/architecture/lineage", checkRole("read"), projectController.getArchitectureLineage);

  /**
   * @swagger
   * /api/projects/{id}/architecture/evaluation:
   *   get:
   *     tags: [Projects]
   *     summary: So sánh kiến trúc khôi phục với baseline theo thư mục qua các snapshot (MoJoFM, độ ổn định, thay đổi cấu trúc)
   *     description: >
   *       Mỗi snapshot: MoJoFM của kiến trúc khôi phục và của baseline so với kiến trúc tham chiếu (nếu có), và MoJoFM
   *       giữa kiến trúc khôi phục và baseline. Mỗi bước giữa hai snapshot liên tiếp: độ ổn định (MoJoFM) và số thay đổi
   *       cấu trúc (ghép component) của từng bên. Dùng tối đa 60 snapshot gần nhất đã có component.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: depth, schema: { type: integer, minimum: 1, maximum: 6 }, description: "Số cấp thư mục của baseline; bỏ trống = tự chọn theo snapshot mới nhất" }
   *     responses:
   *       200: { description: "{ baselineDepth, snapshots, steps, overall, hasReference }" }
   *       400: { description: depth không hợp lệ }
   */
  router.get("/:id/architecture/evaluation", checkRole("read"), projectController.getArchitectureEvaluation);

  /**
   * @swagger
   * /api/projects/{id}/architecture/impact:
   *   get:
   *     tags: [Projects]
   *     summary: Các commit đã thay đổi component của một snapshot đang xem, mới nhất trước (suy luận)
   *     description: >
   *       Lấy mapping của snapshot, rồi với tối đa N evidence gần nhất có ngày không muộn hơn snapshot đó, chiếu thay đổi của
   *       từng commit (snapshot của nó so với snapshot sớm hơn gần nhất) lên mapping này. File không còn trong mapping tính vào
   *       unmappedCount. Chỉ đọc, không tạo mapping. Chi phí bị chặn bởi limit (tối đa 2 x limit snapshot được nạp, lần lượt từng cái).
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string }, description: "Snapshot đang xem (mặc định snapshot mới nhất)" }
   *       - { in: query, name: limit, schema: { type: integer, default: 20, minimum: 1, maximum: 50 }, description: "Số evidence gần nhất cần xét; ngoài khoảng thì bị chặn về 1 đến 50" }
   *     responses:
   *       200:
   *         description: >
   *           Luôn có { label: "INFERENCE", note, snapshot, limit, grouped }. Nếu snapshot chưa có mapping thì grouped=false kèm reason và commits rỗng.
   *           Nếu có (grouped=true) thì thêm mapping: { generator, createdAt }, skipped (evidence không còn snapshot) và
   *           commits: [{ commit, title, date, evidenceId, comparable, components: [id], componentEdges: [{ id, kind, source, target, added, removed }], unmappedCount }]
   *           sắp xếp mới nhất trước; added/removed là số cặp file. Chi tiết từng cặp file xem GET /api/projects/{id}/evidences/{evidenceId}/impact.
   *       400: { description: snapshotId không hợp lệ }
   *       404: { description: Snapshot không thuộc workspace này }
   */
  router.get("/:id/architecture/impact", checkRole("read"), projectController.getArchitectureImpact);

  router.get("/:id/architecture/reference", checkRole("read"), projectController.getArchitectureReference);
  router.put("/:id/architecture/reference", checkRole("write"), projectController.saveArchitectureReference);

  // ────────────────────────────────────────────────────────────
  // Project manager Routes (PM-01 to PM-07)
  // ────────────────────────────────────────────────────────────
  if (pmController) {
    /**
     * @swagger
     * /api/projects/{id}/dashboard:
     *   get:
     *     tags: [Projects - Dashboard]
     *     summary: Lấy dữ liệu tổng quan và chỉ số sức khỏe dự án (PM-01)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Dữ liệu dashboard dự án
     *         content:
     *           application/json:
     *             schema:
     *               $ref: '#/components/schemas/ProjectDashboard'
     */
    router.get("/:id/dashboard", checkRole("read"), pmController.getDashboard);

    /**
     * @swagger
     * /api/projects/{id}/diagram:
     *   get:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Lấy sơ đồ thành phần kiến trúc dự án (PM-02)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Sơ đồ thành phần hiện tại
     *   put:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Lưu bản nháp sơ đồ thành phần kiến trúc (PM-02)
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
     *             required: [diagram]
     *             properties:
     *               expectedRevision: { type: integer, example: 1 }
     *               diagram: { $ref: '#/components/schemas/WorkspaceDiagram' }
     *     responses:
     *       200:
     *         description: Lưu sơ đồ thành công
     *       409:
     *         description: "CONFLICT: expectedRevision đã cũ. DIAGRAM_LOCKED: sơ đồ đã xác nhận, phải bỏ xác nhận (POST /diagram/unconfirm) hoặc gửi yêu cầu thay đổi kiến trúc"
     */
    router.get("/:id/diagram", checkRole("read"), pmController.getDiagram);
    router.put("/:id/diagram", checkRole("write"), pmController.saveDiagram);

    /**
     * @swagger
     * /api/projects/{id}/diagram/confirm:
     *   post:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Xác nhận sơ đồ kiến trúc chính thức (PM-02)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Sơ đồ đã được xác nhận
     */
    router.post("/:id/diagram/confirm", checkRole("write"), pmController.confirmDiagram);

    /**
     * @swagger
     * /api/projects/{id}/diagram/unconfirm:
     *   post:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Bỏ xác nhận sơ đồ để sửa trực tiếp (F-07)
     *     description: Sơ đồ đã xác nhận bị khoá; PUT /diagram hoặc PUT /workspace đổi nội dung sẽ trả 409 DIAGRAM_LOCKED. Gọi route này để sơ đồ thành bản nháp (giữ nguyên nội dung, bỏ xác nhận và baseline), hoặc đổi qua yêu cầu thay đổi kiến trúc được duyệt.
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Sơ đồ đã thành bản nháp
     *       400:
     *         description: Sơ đồ chưa được xác nhận
     */
    router.post("/:id/diagram/unconfirm", checkRole("write"), pmController.unconfirmDiagram);

    /**
     * @swagger
     * /api/projects/{id}/rules:
     *   get:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Lấy danh sách quy tắc kiến trúc (PM-03)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: query
     *         name: search
     *         schema: { type: string }
     *       - in: query
     *         name: enabled
     *         schema: { type: boolean }
     *       - in: query
     *         name: constraint
     *         schema: { type: string, enum: [forbidden, required] }
     *       - in: query
     *         name: severity
     *         schema: { type: string, enum: [error, warning] }
     *     responses:
     *       200:
     *         description: Danh sách quy tắc
     *   post:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Tạo quy tắc kiến trúc mới (PM-03)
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
     *             required: [name, source, target, constraint]
     *             properties:
     *               name: { type: string, example: "Web cannot call DB directly" }
     *               source: { type: string, example: "web" }
     *               target: { type: string, example: "db" }
     *               constraint: { type: string, enum: [forbidden, required], example: "forbidden" }
     *               severity: { type: string, enum: [error, warning], default: "error" }
     *               rationale: { type: string, example: "Must go through API gateway" }
     *               enabled: { type: boolean, default: true }
     *     responses:
     *       201:
     *         description: Quy tắc đã tạo
     */
    router.get("/:id/rules", checkRole("read"), pmController.getRules);
    router.post("/:id/rules", checkRole("write"), pmController.createRule);

    /**
     * @swagger
     * /api/projects/{id}/rules/{ruleId}:
     *   put:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Cập nhật quy tắc kiến trúc (PM-03)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: ruleId
     *         required: true
     *         schema: { type: string }
     *     requestBody:
     *       required: true
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             properties:
     *               name: { type: string }
     *               source: { type: string }
     *               target: { type: string }
     *               constraint: { type: string, enum: [forbidden, required] }
     *               severity: { type: string, enum: [error, warning] }
     *               rationale: { type: string }
     *               enabled: { type: boolean }
     *     responses:
     *       200:
     *         description: Quy tắc đã cập nhật
     *   delete:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Xóa quy tắc kiến trúc (PM-03)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: ruleId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Quy tắc đã xóa
     */
    router.put("/:id/rules/:ruleId", checkRole("write"), pmController.updateRule);
    router.delete("/:id/rules/:ruleId", checkRole("write"), pmController.deleteRule);

    /**
     * @swagger
     * /api/projects/{id}/rules/{ruleId}/toggle:
     *   patch:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Bật hoặc tắt quy tắc kiến trúc (PM-03)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: ruleId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Trạng thái quy tắc đã thay đổi
     */
    router.patch("/:id/rules/:ruleId/toggle", checkRole("write"), pmController.toggleRule);

    /**
     * @swagger
     * /api/projects/{id}/rules/evaluate:
     *   get:
     *     tags: [Projects - Diagram & Rules]
     *     summary: Đánh giá tự động mức độ tuân thủ quy tắc kiến trúc (PM-03)
     *     description: Kiểm tra quy tắc trên sơ đồ đã vẽ (basis là diagram), không đọc mã nguồn. Kiểm tra mã nguồn nằm ở /conformance (basis là code).
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Kết quả đánh giá tuân thủ quy tắc
     *         content:
     *           application/json:
     *             schema:
     *               $ref: '#/components/schemas/RuleEvaluationSummary'
     */
    router.get("/:id/rules/evaluate", checkRole("read"), pmController.evaluateRules);

    /**
     * @swagger
     * /api/projects/{id}/decisions:
     *   get:
     *     tags: [Projects - Decisions (ADR)]
     *     summary: Lấy danh sách quyết định thiết kế kiến trúc (ADR) (PM-04)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: query
     *         name: search
     *         schema: { type: string }
     *       - in: query
     *         name: status
     *         schema: { type: string, enum: [Proposed, Accepted, Deprecated] }
     *       - in: query
     *         name: origin
     *         schema: { type: string, enum: [recorded, reconstructed] }
     *       - in: query
     *         name: page
     *         schema: { type: integer, default: 1 }
     *       - in: query
     *         name: limit
     *         schema: { type: integer, default: 10 }
     *     responses:
     *       200:
     *         description: Danh sách quyết định kiến trúc, mỗi ADR kèm origin, sources, statusHistory, createdBy, updatedBy
     *   post:
     *     tags: [Projects - Decisions (ADR)]
     *     summary: Tạo quyết định thiết kế kiến trúc mới (PM-04)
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
     *             required: [title, context, decision]
     *             properties:
     *               title: { type: string, example: "Use PostgreSQL for Datastore" }
     *               context: { type: string, example: "Need transactional ACID guarantees" }
     *               decision: { type: string, example: "Adopt PostgreSQL 16" }
     *               alternatives: { type: string, example: "MongoDB, MySQL" }
     *               consequences: { type: string, example: "Requires schema migrations" }
     *               status: { type: string, enum: [Proposed, Accepted, Deprecated], default: "Proposed" }
     *               componentIds: { type: array, items: { type: string }, example: ["db"] }
     *               origin:
     *                 type: string
     *                 enum: [recorded, reconstructed]
     *                 default: recorded
     *                 description: "recorded: ghi lúc ra quyết định; reconstructed: viết bù sau từ lịch sử"
     *               sources:
     *                 type: array
     *                 maxItems: 20
     *                 description: Bằng chứng ADR dựa vào; mỗi nguồn phải tồn tại trong project này (400 nếu không)
     *                 items:
     *                   type: object
     *                   required: [kind, ref]
     *                   properties:
     *                     kind: { type: string, enum: [commit, snapshot, evidence, approval] }
     *                     ref: { type: string, description: "Commit hash (>= 7 ký tự) hoặc id của snapshot / evidence / approval" }
     *                     note: { type: string, maxLength: 300 }
     *                 example: [{ kind: commit, ref: "a1b2c3d", note: "Tách module auth" }]
     *     responses:
     *       201:
     *         description: Quyết định thiết kế đã tạo
     *       400:
     *         description: Thiếu trường bắt buộc, hoặc nguồn không tồn tại trong project
     */
    router.get("/:id/decisions", checkRole("read"), pmController.getDecisions);
    router.post("/:id/decisions", checkRole("write"), pmController.createDecision);

    /**
     * @swagger
     * /api/projects/{id}/decisions/{decisionId}:
     *   get:
     *     tags: [Projects - Decisions (ADR)]
     *     summary: Xem chi tiết quyết định thiết kế kiến trúc (PM-04)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: decisionId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Chi tiết quyết định thiết kế
     *   put:
     *     tags: [Projects - Decisions (ADR)]
     *     summary: Cập nhật quyết định thiết kế kiến trúc (PM-04)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: decisionId
     *         required: true
     *         schema: { type: string }
     *     requestBody:
     *       required: true
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             properties:
     *               title: { type: string }
     *               context: { type: string }
     *               decision: { type: string }
     *               alternatives: { type: string }
     *               consequences: { type: string }
     *               status: { type: string, enum: [Proposed, Accepted, Deprecated] }
     *               componentIds: { type: array, items: { type: string } }
     *               origin: { type: string, enum: [recorded, reconstructed] }
     *               sources:
     *                 type: array
     *                 description: Khi gửi sẽ thay toàn bộ danh sách nguồn (cùng quy tắc kiểm tra như khi tạo)
     *                 items:
     *                   type: object
     *                   properties:
     *                     kind: { type: string, enum: [commit, snapshot, evidence, approval] }
     *                     ref: { type: string }
     *                     note: { type: string }
     *     responses:
     *       200:
     *         description: Quyết định đã được cập nhật; đổi status được ghi thêm vào statusHistory
     *   delete:
     *     tags: [Projects - Decisions (ADR)]
     *     summary: Xóa quyết định thiết kế kiến trúc (PM-04)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: decisionId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Quyết định đã bị xóa
     */
    router.get("/:id/decisions/:decisionId", checkRole("read"), pmController.getDecisionDetail);
    router.put("/:id/decisions/:decisionId", checkRole("write"), pmController.updateDecision);
    router.delete("/:id/decisions/:decisionId", checkRole("write"), pmController.deleteDecision);

    /**
     * @swagger
     * /api/projects/{id}/approvals:
     *   get:
     *     tags: [Projects - Approvals]
     *     summary: Lấy danh sách yêu cầu xét duyệt kiến trúc (PM-05)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: query
     *         name: status
     *         schema: { type: string, enum: [pending, approved, rejected] }
     *       - in: query
     *         name: type
     *         schema: { type: string, enum: [architecture_change, rule_exception, snapshot_baseline, member_invite] }
     *       - in: query
     *         name: page
     *         schema: { type: integer, default: 1 }
     *       - in: query
     *         name: limit
     *         schema: { type: integer, default: 10 }
     *     responses:
     *       200:
     *         description: Danh sách yêu cầu xét duyệt
     *   post:
     *     tags: [Projects - Approvals]
     *     summary: Gửi yêu cầu xét duyệt mới (PM-05)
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
     *             required: [title]
     *             properties:
     *               title: { type: string, example: "Refactor order processing module" }
     *               description: { type: string }
     *               type: { type: string, enum: [architecture_change, rule_exception, snapshot_baseline, member_invite], default: "architecture_change" }
     *               data: { type: object }
     *     responses:
     *       201:
     *         description: Yêu cầu xét duyệt đã tạo
     */
    router.get("/:id/approvals", checkRole("read"), pmController.getApprovals);
    router.post("/:id/approvals", checkRole("propose"), pmController.createApproval);

    /**
     * @swagger
     * /api/projects/{id}/approvals/{approvalId}:
     *   get:
     *     tags: [Projects - Approvals]
     *     summary: Xem chi tiết yêu cầu xét duyệt (PM-05)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: approvalId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Chi tiết yêu cầu xét duyệt
     */
    router.get("/:id/approvals/:approvalId", checkRole("read"), pmController.getApprovalDetail);

    /**
     * @swagger
     * /api/projects/{id}/approvals/{approvalId}/approve:
     *   post:
     *     tags: [Projects - Approvals]
     *     summary: Chấp thuận yêu cầu xét duyệt kiến trúc (PM-05)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: approvalId
     *         required: true
     *         schema: { type: string }
     *     requestBody:
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             properties:
     *               reviewNote: { type: string, example: "Approved after verifying test coverage" }
     *     responses:
     *       200:
     *         description: Yêu cầu đã được chấp thuận
     */
    router.post("/:id/approvals/:approvalId/approve", checkRole("admin"), pmController.approveRequest);

    /**
     * @swagger
     * /api/projects/{id}/approvals/{approvalId}/reject:
     *   post:
     *     tags: [Projects - Approvals]
     *     summary: Từ chối yêu cầu xét duyệt kiến trúc (PM-05)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: approvalId
     *         required: true
     *         schema: { type: string }
     *     requestBody:
     *       required: true
     *       content:
     *         application/json:
     *           schema:
     *             type: object
     *             required: [reviewNote]
     *             properties:
     *               reviewNote: { type: string, example: "Violates architecture layering rules" }
     *     responses:
     *       200:
     *         description: Yêu cầu đã bị từ chối
     */
    router.post("/:id/approvals/:approvalId/reject", checkRole("admin"), pmController.rejectRequest);

    /**
     * @swagger
     * /api/projects/{id}/members/invite:
     *   post:
     *     tags: [Projects - Invitations]
     *     summary: Gửi lời mời tham gia dự án qua email (PM-06)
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
     *             required: [email]
     *             properties:
     *               email: { type: string, format: email, example: "architect@archtime.io" }
     *               role: { type: string, enum: [project-maintainer, developer-analyst], default: "developer-analyst" }
     *     responses:
     *       201:
     *         description: Lời mời đã được gửi
     */
    router.post("/:id/members/invite", checkRole("admin"), pmController.inviteMember);

    /**
     * @swagger
     * /api/projects/{id}/invitations:
     *   get:
     *     tags: [Projects - Invitations]
     *     summary: Lấy danh sách lời mời đang chờ xử lý của dự án (PM-06)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Danh sách lời mời
     */
    router.get("/:id/invitations", checkRole("admin"), pmController.getInvitations);

    /**
     * @swagger
     * /api/projects/{id}/invitations/{invitationId}:
     *   delete:
     *     tags: [Projects - Invitations]
     *     summary: Hủy lời mời tham gia dự án (PM-06)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: invitationId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Lời mời đã hủy
     */
    router.delete("/:id/invitations/:invitationId", checkRole("admin"), pmController.cancelInvitation);

    /**
     * @swagger
     * /api/projects/{id}/reports:
     *   get:
     *     tags: [Projects - Reports]
     *     summary: Lấy lịch sử báo cáo tổng hợp kiến trúc dự án (PM-07)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Lịch sử báo cáo
     */
    router.get("/:id/reports", checkRole("read"), pmController.getReports);

    /**
     * @swagger
     * /api/projects/{id}/reports/generate:
     *   post:
     *     tags: [Projects - Reports]
     *     summary: Tạo báo cáo tổng hợp kiến trúc dự án (PM-07)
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
     *               title: { type: string, example: "Monthly Architecture Compliance" }
     *               type: { type: string, enum: [architecture_summary, rules_compliance, evolution_history, full_audit], default: "architecture_summary" }
     *     responses:
     *       201:
     *         description: Báo cáo đã tạo thành công
     */
    router.post("/:id/reports/generate", checkRole("write"), pmController.generateReport);

    /**
     * @swagger
     * /api/projects/{id}/reports/{reportId}:
     *   get:
     *     tags: [Projects - Reports]
     *     summary: Xem chi tiết báo cáo kiến trúc (PM-07)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: reportId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: Chi tiết báo cáo
     */
    router.get("/:id/reports/:reportId", checkRole("read"), pmController.getReportDetail);

    /**
     * @swagger
     * /api/projects/{id}/reports/{reportId}/download:
     *   get:
     *     tags: [Projects - Reports]
     *     summary: Tải báo cáo kiến trúc định dạng Markdown (PM-07)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: reportId
     *         required: true
     *         schema: { type: string }
     *     responses:
     *       200:
     *         description: File markdown của báo cáo
     */
    router.get("/:id/reports/:reportId/download", checkRole("read"), pmController.downloadReport);

    /**
     * @swagger
     * /api/projects/{id}/reports/{reportId}/pdf:
     *   get:
     *     tags: [Projects - Reports]
     *     summary: Tải báo cáo kiến trúc định dạng PDF (PM-07)
     *     security:
     *       - BearerAuth: []
     *     parameters:
     *       - in: path
     *         name: id
     *         required: true
     *         schema: { type: string }
     *       - in: path
     *         name: reportId
     *         required: true
     *         schema: { type: string }
     *       - in: query
     *         name: lang
     *         description: Ngôn ngữ của PDF ("en" mặc định, hoặc "vi")
     *         schema: { type: string, enum: [en, vi] }
     *     responses:
     *       200:
     *         description: File PDF của báo cáo
     *         content:
     *           application/pdf:
     *             schema: { type: string, format: binary }
     *       404:
     *         description: Không có báo cáo này trong project
     */
    router.get("/:id/reports/:reportId/pdf", checkRole("read"), pmController.downloadReportPdf);
  }

  return router;
}
