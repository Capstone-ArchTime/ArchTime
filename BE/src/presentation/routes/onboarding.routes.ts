import { Router, type RequestHandler } from "express";
import type { OnboardingController } from "../controllers/OnboardingController.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";
import type { ProjectAction } from "../middlewares/projectRole.js";

/**
 * Lộ trình onboarding của một dự án (gắn dưới /api/projects). Soạn và giao lộ trình cần quyền ghi (chủ project, quản lý dự án,
 * chủ tổ chức); học theo lộ trình chỉ cần quyền đọc và chỉ đụng tới tiến độ của chính người gọi.
 */
export function createOnboardingRouter(
  controller: OnboardingController,
  jwtTokenService: JwtTokenService,
  projectRoleMiddleware: (action: ProjectAction) => RequestHandler,
): Router {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(jwtTokenService);
  const write = [authenticate, projectRoleMiddleware("write")];
  const read = [authenticate, projectRoleMiddleware("read")];

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths:
   *   get:
   *     tags: [Onboarding]
   *     summary: Các lộ trình của dự án, kèm số người được giao, số người đã học xong và số bước cần cập nhật (chỉ người có quyền ghi)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses:
   *       200:
   *         description: "{ paths: [{ id, title, description, status, revision, stepCount, assigned, finished, outdatedSteps, missingSteps, updatedAt }] }"
   *       403:
   *         description: Chỉ chủ project, quản lý dự án và chủ tổ chức mới soạn lộ trình
   *   post:
   *     tags: [Onboarding]
   *     summary: Soạn một lộ trình mới (bản nháp hoặc công bố ngay)
   *     description: |
   *       Mỗi bước thuộc một loại: component (id của component trong sơ đồ workspace), commit (hash đã mine, từ 7 ký tự),
   *       adr (id quyết định thiết kế trong workspace), tour (góc nhìn C4) hoặc question (câu hỏi trắc nghiệm 2 đến 6 đáp án, có đáp án đúng và lời giải thích).
   *       Mỗi bước được ghim vào revision hiện tại (commit đã mine và revision của canonical map); khi commit biến mất hoặc map đổi,
   *       bước được đánh dấu cần cập nhật. Lộ trình công bố cần ít nhất một bước.
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [title, steps]
   *             properties:
   *               title: { type: string, maxLength: 120 }
   *               description: { type: string, maxLength: 2000 }
   *               status: { type: string, enum: [draft, published], default: draft }
   *               autoAssign: { type: boolean, default: false, description: "Tự giao cho người mới vào dự án với vai trò thành viên, khi lộ trình đã công bố" }
   *               steps:
   *                 type: array
   *                 maxItems: 50
   *                 items:
   *                   type: object
   *                   required: [kind, title]
   *                   properties:
   *                     kind: { type: string, enum: [component, commit, adr, question, tour, material] }
   *                     material:
   *                       type: object
   *                       description: Liên kết https (source là link, có url) hoặc tệp đã tải lên qua /onboarding-materials (source là upload, có fileId)
   *                       required: [source]
   *                       properties:
   *                         source: { type: string, enum: [link, upload] }
   *                         url: { type: string }
   *                         fileId: { type: string }
   *                         name: { type: string }
   *                         type: { type: string, enum: [pdf, docx, pptx, link] }
   *                     tour:
   *                       type: object
   *                       required: [level, type, snapshotId, label, signature]
   *                       properties:
   *                         level: { type: string, enum: [containers, components, flows] }
   *                         type: { type: string, enum: [overview, node, edge, entry] }
   *                         snapshotId: { type: string }
   *                         container: { type: string }
   *                         id: { type: string }
   *                         label: { type: string }
   *                         signature: { type: string, description: SHA-256 of the selected C4 identity }
   *                     title: { type: string }
   *                     body: { type: string }
   *                     componentId: { type: string }
   *                     commit: { type: string, example: "a1b2c3d" }
   *                     adrId: { type: string }
   *                     question:
   *                       type: object
   *                       properties:
   *                         prompt: { type: string }
   *                         options: { type: array, items: { type: string } }
   *                         correctIndex: { type: integer }
   *                         explanation: { type: string }
   *     responses:
   *       201:
   *         description: "{ path } kèm assessment của từng bước (current | outdated | missing); outdated chỉ khi chính component hoặc ADR của bước đã đổi"
   *       400:
   *         description: Dữ liệu không hợp lệ (theo từng trường), hoặc bước trỏ tới thứ workspace không có
   */
  /**
   * @openapi
   * /api/projects/{id}/onboarding/guide:
   *   get:
   *     tags: [Onboarding]
   *     summary: Thứ tự đọc component và vùng thay đổi nhiều (hotspot) cho người mới
   *     description: >
   *       Không dùng AI. Component lấy từ mapping kiến trúc của snapshot (không có thì theo thư mục). Thứ tự đọc: component
   *       đứng sau mọi thứ nó import; các component import lẫn nhau (vòng) đọc cùng một bước. Hotspot: số commit trong
   *       `days` ngày trước snapshot (mặc định 90), đọc từ danh sách tệp thay đổi được lưu mỗi lần scan/mine (mọi commit,
   *       kể cả chưa mine); lịch sử đọc trước khi có dữ liệu này thì đọc từ bản clone. Không có cả hai thì `hotspots` là
   *       null và `hotspotsUnavailable` = "no-clone".
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string }, description: "Mặc định: snapshot mới nhất" }
   *       - { in: query, name: days, schema: { type: integer, minimum: 7, maximum: 365 } }
   *     responses:
   *       200:
   *         description: "{ guide: { snapshot, source, components, dependencies, readingOrder, hotspots, hotspotsUnavailable? } }"
   *       400:
   *         description: snapshotId hoặc days không hợp lệ, hoặc snapshot không có tệp mã nguồn
   *       404:
   *         description: Workspace chưa có snapshot
   */
  router.get("/:id/onboarding/guide", ...read, controller.guideFacts);

  /**
   * @openapi
   * /api/projects/{id}/onboarding/changes:
   *   get:
   *     tags: [Onboarding]
   *     summary: Các tệp của snapshot mà mỗi commit trong `days` ngày trước nó đã sửa (để trang kiến trúc tính hotspot)
   *     description: >
   *       Không dùng AI, không ghi gì. Cùng nguồn với hotspot của /onboarding/guide (danh sách tệp thay đổi được lưu khi
   *       scan/mine, không có thì bản clone). Chỉ giữ các tệp có trong snapshot; commit không sửa tệp nào của snapshot bị bỏ.
   *       `files` liệt kê mỗi tệp một lần, `changes` là danh sách chỉ số vào `files` cho từng commit (mới nhất trước).
   *       Không đọc được lịch sử thì `files` và `changes` rỗng và `unavailable` = "no-clone" hoặc "git-failed".
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: snapshotId, schema: { type: string }, description: "Mặc định: snapshot mới nhất" }
   *       - { in: query, name: days, schema: { type: integer, minimum: 7, maximum: 365 } }
   *     responses:
   *       200:
   *         description: "{ changes: { snapshot, window: { from, to, days }, files, changes, truncated, unavailable? } }"
   *       400:
   *         description: snapshotId hoặc days không hợp lệ, hoặc snapshot không có tệp mã nguồn
   *       404:
   *         description: Workspace chưa có snapshot, hoặc không có snapshot này
   */
  router.get("/:id/onboarding/changes", ...read, controller.snapshotChanges);

  /**
   * @openapi
   * /api/projects/{id}/onboarding/architecture:
   *   get:
   *     tags: [Onboarding]
   *     summary: Lộ trình học của workspace này dựa trên kiến trúc nào
   *     description: >
   *       Sơ đồ thành phần do quản lý vẽ (source "diagram"); nếu chưa vẽ thì kiến trúc đã mining của snapshot đang hiển thị,
   *       hoặc của lần mining gần nhất (source "mined", kèm snapshot); chưa có gì thì source "none". Các bước "Thành phần"
   *       của lộ trình trỏ vào đúng các thành phần này.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ architecture: { source, workspace: { id, name }, snapshot, components: [{ id, name, kind, description, files }], dependencies } }"
   */
  router.get("/:id/onboarding/architecture", ...read, controller.architecture);

  /**
   * @openapi
   * /api/projects/{id}/onboarding/guide/draft:
   *   get:
   *     tags: [Onboarding]
   *     summary: Bản nháp lộ trình học viết từ mã nguồn và lịch sử Git (không dùng AI, không lưu)
   *     description: >
   *       Mỗi component của sơ đồ (có path prefix) nhận các tệp của snapshot mới nhất nằm dưới prefix của nó; các bước theo
   *       thứ tự đọc, mỗi bước nêu số tệp, thành phần nó dựa trên, mức thay đổi trong 90 ngày, và các quyết định đã chấp
   *       nhận về nó. Mentor sửa rồi mới lưu; API này không tạo lộ trình.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: language, schema: { type: string, enum: [en, vi] } }
   *     responses:
   *       200:
   *         description: "{ draft: { title, description, steps: [{ kind, title, body, componentId?, adrId? }], skippedComponents, droppedSteps, unmappedFiles, snapshot, hotspotsUnavailable? } }"
   *       404:
   *         description: Workspace chưa có snapshot
   *       409:
   *         description: Chưa có sơ đồ thành phần (có path prefix) và cũng chưa có kiến trúc mining
   */
  router.get("/:id/onboarding/guide/draft", ...write, controller.pathDraft);

  /**
   * @openapi
   * /api/projects/{id}/onboarding/guide/draft/ai:
   *   post:
   *     tags: [Onboarding]
   *     summary: "J2: bản nháp lộ trình có lời giải thích và câu hỏi do AI viết (không lưu, trừ AI credit)"
   *     description: >
   *       Như bản nháp thường, cộng thêm 2–4 câu giải thích cho mỗi component và một câu hỏi gợi ý. Mỗi câu gắn nhãn
   *       FACT / INFERENCE / UNKNOWN; câu nào nhắc tới tệp, commit hay component không có thật bị loại và liệt kê trong
   *       ai.dropped. Model chọn qua chính sách AI của tổ chức; chỉ gửi metadata (tên, đường dẫn tệp, số liệu), không gửi mã nguồn.
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema: { type: object, properties: { language: { type: string, enum: [en, vi] }, modelId: { type: string } } }
   *     responses:
   *       200:
   *         description: "{ draft: { ...bản nháp, steps có thêm bước question, ai: { model, external, labels, questions, dropped } } }"
   *       400:
   *         description: Model không trả lời được, hoặc AI chưa được cấu hình
   *       402:
   *         description: Hết AI credit
   *       409:
   *         description: Đang viết một bản nháp khác cho workspace này
   */
  router.post("/:id/onboarding/guide/draft/ai", ...write, controller.aiPathDraft);

  router.get("/:id/onboarding-paths", ...write, controller.list);
  router.post("/:id/onboarding-paths", ...write, controller.create);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}:
   *   get:
   *     tags: [Onboarding]
   *     summary: Một lộ trình đầy đủ cho người soạn (có đáp án) và tình trạng từng bước
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ path }"
   *       404:
   *         description: Không có lộ trình này
   *   put:
   *     tags: [Onboarding]
   *     summary: Sửa lộ trình (thay toàn bộ nội dung). Gửi kèm expectedRevision, bước cũ giữ id để tiến độ của người học không mất
   *     description: |
   *       Bước đã có thì gửi lại id của nó; bước không đổi giữ nguyên revision đã ghim, trừ khi gửi repin=true hoặc đổi thứ nó trỏ tới.
   *       Nếu người khác đã lưu lộ trình trong lúc bạn sửa thì trả 409 và không ghi gì.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [title, steps, expectedRevision]
   *             properties:
   *               expectedRevision: { type: integer }
   *               title: { type: string }
   *               description: { type: string }
   *               status: { type: string, enum: [draft, published] }
   *               steps: { type: array, items: { type: object } }
   *     responses:
   *       200:
   *         description: "{ path }"
   *       409:
   *         description: Lộ trình đã được người khác sửa (CONFLICT)
   *   delete:
   *     tags: [Onboarding]
   *     summary: Xóa lộ trình và các lần giao của nó
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ deleted: true }"
   */
  router.get("/:id/onboarding-paths/:pathId", ...write, controller.get);
  router.put("/:id/onboarding-paths/:pathId", ...write, controller.update);
  router.delete("/:id/onboarding-paths/:pathId", ...write, controller.remove);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}/assignments:
   *   get:
   *     tags: [Onboarding]
   *     summary: Tiến độ của mọi người được giao lộ trình này (chỉ người có quyền ghi; thành viên không xem được tiến độ của đồng nghiệp)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ path: { id, title, status, steps }, learners: [{ userId, name, email, assignedAt, lastActivityAt, done, total, percent, steps: [{ stepId, completed, completedAt, attempts }] }] }"
   *       403:
   *         description: Chỉ chủ project, quản lý dự án và chủ tổ chức mới xem tiến độ của người khác
   *   post:
   *     tags: [Onboarding]
   *     summary: Giao lộ trình đã công bố cho các thành viên của dự án (giao lại cho người đã có thì không đổi gì)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [userIds]
   *             properties:
   *               userIds: { type: array, minItems: 1, maxItems: 50, items: { type: string } }
   *     responses:
   *       200:
   *         description: "{ assigned: [userId] }"
   *       400:
   *         description: Lộ trình chưa công bố, hoặc có người không thuộc dự án
   */
  router.get("/:id/onboarding-paths/:pathId/assignments", ...write, controller.progress);
  router.post("/:id/onboarding-paths/:pathId/assignments", ...write, controller.assign);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}/assignments/{userId}:
   *   delete:
   *     tags: [Onboarding]
   *     summary: Thu hồi lộ trình đã giao cho một người (mất tiến độ của người đó)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *       - { in: path, name: userId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ unassigned: true }"
   *       404:
   *         description: Lộ trình này chưa được giao cho người đó
   */
  router.delete("/:id/onboarding-paths/:pathId/assignments/:userId", ...write, controller.unassign);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}/assignments/{userId}/migration:
   *   get:
   *     tags: [Onboarding]
   *     summary: "F1: xem trước việc chuyển một người sang phiên bản mới (bước giữ tiến độ, bước học lại, bước mới, bước bị bỏ)"
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *       - { in: path, name: userId, required: true, schema: { type: string } }
   *       - { in: query, name: to, required: false, schema: { type: integer }, description: "Phiên bản đích; mặc định là bản mới nhất" }
   *     responses:
   *       200:
   *         description: "{ preview: { fromVersion, toVersion, kept, relearn, added, removed, progressBefore, progressAfter } }"
   *   post:
   *     tags: [Onboarding]
   *     summary: "F1: chuyển một người sang phiên bản mới như đã xem trước"
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *       - { in: path, name: userId, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema: { type: object, properties: { toVersion: { type: integer }, fromVersion: { type: integer, nullable: true } } }
   *     responses:
   *       200:
   *         description: "{ userId, version, state, done, total, percent }"
   *       409:
   *         description: Người này đã được chuyển phiên bản trong lúc đó
   */
  router.get("/:id/onboarding-paths/:pathId/assignments/:userId/migration", ...write, controller.migrationPreview);
  router.post("/:id/onboarding-paths/:pathId/assignments/:userId/migration", ...write, controller.migrate);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}/assignments/{userId}/state:
   *   post:
   *     tags: [Onboarding]
   *     summary: "F1: tạm dừng hoặc tiếp tục lộ trình của một người"
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *       - { in: path, name: userId, required: true, schema: { type: string } }
   *     requestBody:
   *       content:
   *         application/json:
   *           schema: { type: object, required: [action], properties: { action: { type: string, enum: [pause, resume] } } }
   *     responses:
   *       200:
   *         description: "{ userId, state }"
   *       409:
   *         description: "INVALID_TRANSITION: trạng thái hiện tại không cho phép thao tác này"
   */
  router.post("/:id/onboarding-paths/:pathId/assignments/:userId/state", ...write, controller.setState);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}/attempts:
   *   get:
   *     tags: [Onboarding]
   *     summary: "F2: mọi lần trả lời câu hỏi kiểm tra của lộ trình (của một người nếu có userId)"
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *       - { in: query, name: userId, required: false, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ attempts: [{ userId, stepId, version, choice, correct, attempt, at }] }"
   */
  router.get("/:id/onboarding-paths/:pathId/attempts", ...write, controller.attempts);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}/mine:
   *   get:
   *     tags: [Onboarding]
   *     summary: Lộ trình được giao cho tôi, kèm tiến độ của riêng tôi (đáp án chỉ lộ ra sau khi trả lời đúng)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ path: { id, projectId, title, description, steps: [{ ..., progress, assessment }] }, progress: { done, total, percent } }"
   *       404:
   *         description: Lộ trình này chưa được giao cho bạn (hoặc chưa công bố)
   */
  router.get("/:id/onboarding-paths/:pathId/mine", ...read, controller.mine);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}/steps/{stepId}/complete:
   *   post:
   *     tags: [Onboarding]
   *     summary: Đánh dấu tôi đã học xong một bước (không áp dụng cho câu hỏi; câu hỏi xong khi trả lời đúng)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *       - { in: path, name: stepId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ progress: { done, total, percent } }"
   *       400:
   *         description: Bước này là câu hỏi
   *       404:
   *         description: Lộ trình chưa được giao cho bạn, hoặc không có bước này
   *   delete:
   *     tags: [Onboarding]
   *     summary: Đánh dấu một bước là chưa xong để học lại. Câu hỏi được hỏi lại từ đầu (ẩn đáp án); số lần thử cũ được giữ
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *       - { in: path, name: stepId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ progress: { done, total, percent } }"
   *       404:
   *         description: Lộ trình chưa được giao cho bạn, hoặc không có bước này
   */
  router.post("/:id/onboarding-paths/:pathId/steps/:stepId/complete", ...read, controller.complete);
  router.delete("/:id/onboarding-paths/:pathId/steps/:stepId/complete", ...read, controller.reopen);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-paths/{pathId}/steps/{stepId}/answer:
   *   post:
   *     tags: [Onboarding]
   *     summary: Trả lời một câu hỏi kiểm tra. Đúng thì bước xong và lộ ra đáp án cùng lời giải thích; sai thì chỉ tăng số lần thử
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: pathId, required: true, schema: { type: string } }
   *       - { in: path, name: stepId, required: true, schema: { type: string } }
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [choice]
   *             properties:
   *               choice: { type: integer, description: Chỉ số (từ 0) của đáp án đã chọn }
   *     responses:
   *       200:
   *         description: "{ correct, attempts, completed, correctIndex?, explanation?, progress }"
   *       400:
   *         description: Đáp án không hợp lệ, hoặc bước này không có câu hỏi
   */
  router.post("/:id/onboarding-paths/:pathId/steps/:stepId/answer", ...read, controller.answer);

  return router;
}

/** Lộ trình của chính tôi ở mọi dự án (gắn dưới /api/onboarding). */
export function createLearningRouter(controller: OnboardingController, jwtTokenService: JwtTokenService): Router {
  const router = Router();

  /**
   * @swagger
   * /api/onboarding/me:
   *   get:
   *     tags: [Onboarding]
   *     summary: Các lộ trình đã giao cho tôi, ở các dự án tôi còn là thành viên, kèm tiến độ của tôi
   *     security: [{ BearerAuth: [] }]
   *     responses:
   *       200:
   *         description: "{ paths: [{ pathId, projectId, projectName, title, description, assignedAt, assignedBy: 'auto' | 'manual', lastActivityAt, done, total, percent, score, nextStep: { id, title, kind, index } | null }] }; percent là phần đã học, score.passed là có đạt điểm hay không; nextStep là bước đầu tiên chưa xong, null khi đã học xong"
   */
  router.get("/me", createAuthenticateMiddleware(jwtTokenService), controller.myPaths);
  return router;
}
