import { Router, type RequestHandler } from "express";
import type { AgentController } from "../controllers/AgentController.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";
import type { ProjectAction } from "../middlewares/projectRole.js";

/**
 * @swagger
 * tags:
 *   name: Agent
 *   description: Ngữ cảnh kiến trúc cho coding agent bằng project token (RF-09, UC-42 Get Architecture Context, UC-43 Generate Task Context Pack, UC-44 Manage Agent Access Tokens, BR-30, BR-31)
 * components:
 *   securitySchemes:
 *     AgentToken:
 *       type: http
 *       scheme: bearer
 *       description: Project token dạng atk_..., tạo ở trang Agent Access
 */

/** Mounted at /api/agent: called by coding agents with a project token, never with a person's session. */
export function createAgentRouter(controller: AgentController): Router {
  const router = Router();
  /**
   * @swagger
   * /api/agent/context:
   *   get:
   *     tags: [Agent]
   *     summary: Ngữ cảnh kiến trúc của một file (UC-42)
   *     description: >
   *       Component chứa file (prefix dài nhất), các component được phép / bị cấm phụ thuộc, ADR liên quan và quy ước
   *       commit, lấy từ sơ đồ đã xác nhận. Không có source code (BR-31).
   *     security: [{ AgentToken: [] }]
   *     parameters: [{ in: query, name: file, required: true, schema: { type: string }, example: "BE/src/billing/invoice.ts" }]
   *     responses:
   *       200: { description: "{ file, component, allowedDependencies, forbiddenDependencies, forbiddenCallers, decisions, commitConvention, diagram, guidance }" }
   *       400: { description: Thiếu file hoặc đường dẫn không hợp lệ }
   *       401: { description: Token không hợp lệ, hết hạn hoặc đã thu hồi }
   *       409: { description: Sơ đồ chưa được xác nhận }
   */
  router.get("/context", controller.agentAuth, controller.context);
  /**
   * @swagger
   * /api/agent/task-context:
   *   get:
   *     tags: [Agent]
   *     summary: Gói ngữ cảnh của một task (UC-43)
   *     description: >
   *       Task (key, summary, status), các component mà commit liên kết với task đã đụng tới, và với mỗi component: các
   *       phụ thuộc được phép, các phụ thuộc bị cấm (kèm luật và lý do) và ADR liên quan, lấy từ sơ đồ đã xác nhận.
   *       Commit chỉ có hash, tiêu đề và ngày; không bao giờ có source code hay patch (BR-31).
   *     security: [{ AgentToken: [] }]
   *     parameters: [{ in: query, name: task, required: true, schema: { type: string }, example: "SHOP-47" }]
   *     responses:
   *       200: { description: "{ task: { key, summary, status }, commits: [{ hash, title, date, mined }], components: [{ id, name, kind, description, allowedDependencies, forbiddenDependencies, forbiddenCallers, decisions }], commitConvention, diagram, guidance }" }
   *       400: { description: Thiếu task }
   *       401: { description: Token không hợp lệ, hết hạn hoặc đã thu hồi }
   *       404: { description: Task không tồn tại trong workspace của token }
   *       409: { description: Sơ đồ chưa được xác nhận }
   */
  router.get("/task-context", controller.agentAuth, controller.taskContext);
  /**
   * @swagger
   * /api/agent/agents-md:
   *   get:
   *     tags: [Agent]
   *     summary: AGENTS.md sinh từ sơ đồ đã xác nhận
   *     security: [{ AgentToken: [] }]
   *     responses: { 200: { description: text/markdown } }
   */
  router.get("/agents-md", controller.agentAuth, controller.agentsMd);
  /**
   * @swagger
   * /api/agent/mcp:
   *   post:
   *     tags: [Agent]
   *     summary: MCP server cho coding agent (Streamable HTTP, không giữ phiên)
   *     description: >
   *       Agent (Claude Code, Cursor, VS Code…) kết nối một lần bằng project token rồi tự gọi các tool get_file_context
   *       (UC-42), get_task_context (UC-43) và get_architecture_overview (AGENTS.md). Mỗi request là một thông điệp
   *       JSON-RPC 2.0 (initialize, ping, tools/list, tools/call) hoặc một batch; trả JSON. Không bao giờ trả source code (BR-31).
   *     security: [{ AgentToken: [] }]
   *     requestBody: { required: true, content: { application/json: { schema: { type: object }, example: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: get_file_context, arguments: { file: src/billing/invoice.ts } } } } } }
   *     responses:
   *       200: { description: Câu trả lời JSON-RPC }
   *       202: { description: Chỉ có notification, không có gì để trả }
   *       401: { description: Token không hợp lệ, hết hạn hoặc đã thu hồi }
   *   get:
   *     tags: [Agent]
   *     summary: Không mở luồng SSE (405)
   */
  router.post("/mcp", controller.agentAuth, controller.mcp);
  router.all("/mcp", (_req, res) => { res.setHeader("Allow", "POST"); res.status(405).json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Method not allowed: this MCP server answers POST only." } }); });
  return router;
}

/**
 * Mounted at /api/projects: token management and the AGENTS.md download, for people. Members reach the same routes as
 * project managers, for their own personal tokens only (AgentController.own).
 */
export function createAgentTokenRouter(controller: AgentController, jwtTokenService: JwtTokenService, projectRoleMiddleware: (action: ProjectAction) => RequestHandler): Router {
  const router = Router();
  const auth = createAuthenticateMiddleware(jwtTokenService);
  /**
   * @swagger
   * /api/projects/{id}/agent-tokens:
   *   get:
   *     tags: [Agent]
   *     summary: Danh sách project token (không bao giờ trả token hay hash)
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: "{ tokens: [{ id, name, prefix, createdAt, expiresAt, revokedAt, lastUsedAt, status, revealable, personal, taskKeys, ownerId, ownerName, mine, blockedReason }] }; thành viên chỉ thấy token của mình" } }
   *   post:
   *     tags: [Agent]
   *     summary: Tạo project token (UC-44) - trả token một lần, sau đó xem lại bằng /reveal
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     requestBody:
   *       required: true
   *       content: { application/json: { schema: { type: object, required: [name], properties: { name: { type: string, maxLength: 80 }, expiresInDays: { type: integer, minimum: 1, maximum: 90, default: 30 }, personal: { type: boolean, description: "Token riêng của người tạo; token của thành viên luôn là token riêng" }, taskKeys: { type: array, items: { type: string }, maxItems: 20, description: "Chỉ cho đọc ngữ cảnh của các task này; bỏ trống là không giới hạn" } } } } }
   *     responses:
   *       200: { description: "{ token: 'atk_...', record }" }
   *       400: { description: Tên hoặc thời hạn không hợp lệ }
   *       409: { description: Đã có đủ 10 token đang hoạt động }
   */
  router.get("/:id/agent-tokens", auth, projectRoleMiddleware("propose"), controller.listTokens);
  router.post("/:id/agent-tokens", auth, projectRoleMiddleware("propose"), controller.createToken);
  /**
   * @swagger
   * /api/projects/{id}/agent-tokens/{tokenId}:
   *   delete:
   *     tags: [Agent]
   *     summary: Thu hồi project token (UC-44)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: tokenId, required: true, schema: { type: string } }
   *     responses: { 200: { description: "{ token }" }, 404: { description: Không có token đang hoạt động } }
   */
  router.delete("/:id/agent-tokens/:tokenId", auth, projectRoleMiddleware("propose"), controller.revokeToken);
  /**
   * @swagger
   * /api/projects/{id}/agent-tokens/{tokenId}/reveal:
   *   post:
   *     tags: [Agent]
   *     summary: Xem lại một project token đang hoạt động (UC-44) - mỗi lần xem được ghi vào nhật ký kiểm toán
   *     description: >
   *       Token được lưu mã hoá AES-256-GCM (khoá LLM_SECRET_KEY, hoặc JWT_SECRET) bên cạnh hash dùng để xác thực, nên
   *       quản lý dự án xem lại được để kết nối thêm agent. Token đã thu hồi hoặc hết hạn thì không xem được.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: tokenId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ token: 'atk_...', record }" }
   *       404: { description: Không có token này trong workspace }
   *       409: { description: Token đã thu hồi hoặc hết hạn, hoặc tạo trước khi có thể xem lại }
   */
  router.post("/:id/agent-tokens/:tokenId/reveal", auth, projectRoleMiddleware("propose"), controller.revealToken);
  /**
   * @swagger
   * /api/projects/{id}/agent-tokens/{tokenId}/record:
   *   delete:
   *     tags: [Agent]
   *     summary: Xoá hẳn một project token đã thu hồi hoặc hết hạn khỏi danh sách (UC-44)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: tokenId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: "{ id }" }
   *       404: { description: Không có token này trong workspace }
   *       409: { description: Token vẫn còn dùng được, cần thu hồi trước }
   */
  router.delete("/:id/agent-tokens/:tokenId/record", auth, projectRoleMiddleware("propose"), controller.deleteToken);
  /**
   * @swagger
   * /api/projects/{id}/agent-tokens:
   *   delete:
   *     tags: [Agent]
   *     summary: Xoá mọi project token đã thu hồi hoặc hết hạn (UC-44); token đang hoạt động được giữ lại
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: query, name: status, required: true, schema: { type: string, enum: [inactive] } }
   *     responses: { 200: { description: "{ deleted }" }, 400: { description: Thiếu status=inactive } }
   */
  router.delete("/:id/agent-tokens", auth, projectRoleMiddleware("propose"), controller.deleteInactiveTokens);
  /**
   * @swagger
   * /api/projects/{id}/agents-md:
   *   get:
   *     tags: [Agent]
   *     summary: Tải AGENTS.md sinh từ sơ đồ đã xác nhận
   *     security: [{ BearerAuth: [] }]
   *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
   *     responses: { 200: { description: text/markdown }, 409: { description: Sơ đồ chưa được xác nhận } }
   */
  router.get("/:id/agents-md", auth, projectRoleMiddleware("read"), controller.downloadAgentsMd);
  return router;
}
