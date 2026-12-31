import { Router, type RequestHandler } from "express";
import type { ProjectChatController } from "../controllers/ProjectChatController.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";
import type { ProjectAction } from "../middlewares/projectRole.js";

export function createProjectChatRouter(
  controller: ProjectChatController,
  jwtTokenService: JwtTokenService,
  projectRoleMiddleware: (action: ProjectAction) => RequestHandler,
): Router {
  const router = Router();

  /**
   * @swagger
   * /api/projects/{id}/chat:
   *   post:
   *     tags: [AI Models]
   *     summary: Hỏi đáp về kiến trúc dự án, trả lời dựa trên snapshot và evidence đã lưu (gắn nhãn FACT / INFERENCE / UNKNOWN)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     requestBody:
   *       required: true
   *       content:
   *         application/json:
   *           schema:
   *             type: object
   *             required: [messages]
   *             properties:
   *               messages:
   *                 type: array
   *                 description: Lịch sử hội thoại, tin cuối cùng phải là của user (giữ tối đa 10 tin gần nhất)
   *                 items:
   *                   type: object
   *                   properties:
   *                     role: { type: string, enum: [user, assistant] }
   *                     content: { type: string }
   *               conversationId:
   *                 type: string
   *                 description: Cuộc trò chuyện đã lưu cần nối tiếp; bỏ trống để bắt đầu cuộc mới. Câu hỏi và câu trả lời được lưu vào đó.
   *               snapshotId:
   *                 type: string
   *                 description: Snapshot đang xem (tuỳ chọn). Server mô tả snapshot này cho AI; sai định dạng là 400, không thuộc dự án là 404, khác focus.snapshotId là 400.
   *               focus:
   *                 type: object
   *                 description: Phần tử đang xem khi hỏi (tuỳ chọn). Server mô tả nó từ snapshot (import vào và ra, thành phần, ADR, commit gần đây) và thêm vào dữ liệu cho AI. Chỉ file có trong snapshot mới được tính.
   *                 required: [kind, id]
   *                 properties:
   *                   kind: { type: string, enum: [component, file, dependency, learning, jira, finding] }
   *                   id: { type: string, description: "Id thành phần trên bản đồ, đường dẫn file, id bước học (learning), mã issue (jira, chỉ thành viên dự án) hoặc id finding" }
   *                   pathId: { type: string, description: "Bắt buộc với learning: lộ trình đã giao cho người hỏi" }
   *                   name: { type: string }
   *                   files: { type: array, items: { type: string }, description: "File của thành phần khi nhóm đã lưu không có id này (vd. Folder view); tối đa 400" }
   *                   to: { type: object, description: "Đầu kia của dependency: { id, name, files }" }
   *                   snapshotId: { type: string, description: "Snapshot đang xem; bỏ trống là snapshot mặc định" }
   *     responses:
   *       200:
   *         description: "{ answer, evidence: { commits, files, dependencies, items: [{ commit, kind, title, type, date, files, dependencies, sourceFiles }] } | null, model: { name, host, external }, usage, documentSources?: [{ fileId, name, type, ref, page?, quote?, rect? }] (câu trả lời về tài liệu học; rect là tỉ lệ 0..1 từ góc trên trái), conversation: { id, title } | null (null khi không lưu được) }"
   *       400:
   *         description: Tin nhắn không hợp lệ, hoặc cuộc trò chuyện đã đầy (100 tin)
   *       404:
   *         description: Không có cuộc trò chuyện, snapshot, bước học, task hoặc finding này (của bạn) trong dự án
   *       429:
   *         description: Gửi quá nhanh
   *       503:
   *         description: Dịch vụ AI chưa sẵn sàng
   */
  router.post("/:id/architecture/mentor", createAuthenticateMiddleware(jwtTokenService), projectRoleMiddleware("read"), controller.diagram);
  router.post("/:id/chat", createAuthenticateMiddleware(jwtTokenService), projectRoleMiddleware("read"), controller.chat);

  /**
   * @swagger
   * /api/projects/{id}/chat/capabilities:
   *   get:
   *     tags: [AI Models]
   *     summary: Bạn có được hỏi mentor trong workspace này không (viewer chỉ khi chủ workspace cho phép)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses:
   *       200:
   *         description: "{ canChat }. Giới hạn mỗi ngày của viewer và AI credit được kiểm tra khi gửi câu hỏi."
   */
  router.get("/:id/chat/capabilities", createAuthenticateMiddleware(jwtTokenService), projectRoleMiddleware("read"), controller.capabilities);

  /**
   * @swagger
   * /api/projects/{id}/chat/conversations:
   *   get:
   *     tags: [AI Models]
   *     summary: Các cuộc trò chuyện đã lưu của bạn về dự án này, mới nhất trước (tối đa 50)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses:
   *       200:
   *         description: "{ conversations: [{ id, title, messageCount, createdAt, updatedAt }] }"
   */
  router.get("/:id/chat/conversations", createAuthenticateMiddleware(jwtTokenService), projectRoleMiddleware("read"), controller.listConversations);

  /**
   * @swagger
   * /api/projects/{id}/chat/conversations/{conversationId}:
   *   get:
   *     tags: [AI Models]
   *     summary: Đọc lại một cuộc trò chuyện đã lưu, gồm các tin nhắn và evidence được trích dẫn
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: conversationId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ conversation: { id, title, messageCount, createdAt, updatedAt, messages: [{ role, content, evidence, model, createdAt, focus?, snapshotId?, documentSources? }] (focus và snapshotId ở tin nhắn của user) } }"
   *       404:
   *         description: Không có cuộc trò chuyện này của bạn trong dự án
   *   delete:
   *     tags: [AI Models]
   *     summary: Xóa một cuộc trò chuyện đã lưu của bạn
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: conversationId, required: true, schema: { type: string } }
   *     responses:
   *       200:
   *         description: "{ deleted: true }"
   *       404:
   *         description: Không có cuộc trò chuyện này của bạn trong dự án
   */
  router.get("/:id/chat/conversations/:conversationId", createAuthenticateMiddleware(jwtTokenService), projectRoleMiddleware("read"), controller.getConversation);
  router.delete("/:id/chat/conversations/:conversationId", createAuthenticateMiddleware(jwtTokenService), projectRoleMiddleware("read"), controller.deleteConversation);

  return router;
}
