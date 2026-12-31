import express, { Router, type RequestHandler, type Response } from "express";
import type { Readable } from "node:stream";
import type { OnboardingMaterialUseCases } from "../../application/use-cases/onboarding/OnboardingMaterialUseCases.js";
import type { JwtTokenService } from "../../infrastructure/services/JwtTokenService.js";
import { MAX_MATERIAL_BYTES } from "../../domain/onboarding/materialFile.js";
import { sendSuccess } from "../../shared/utils/apiResponse.js";
import { createAuthenticateMiddleware } from "../middlewares/authenticate.js";
import type { ProjectAction } from "../middlewares/projectRole.js";

/** `inline` is for the preview, which the page draws itself; a download is always saved, never opened as part of this site. */
function sendFile(res: Response, next: (error?: unknown) => void, file: { name: string; mime: string; size: number; stream: Readable }, as: "attachment" | "inline") {
  res.setHeader("Content-Type", file.mime);
  res.setHeader("Content-Length", String(file.size));
  res.setHeader("Content-Disposition", `${as}; filename="${file.name.replace(/[^\x20-\x7e]|["\\%]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16)}`)}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  if (as === "inline") res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'");
  file.stream.once("error", error => { if (res.headersSent) res.destroy(error); else next(error); });
  if (res.destroyed) { file.stream.destroy(); return; }
  res.once("close", () => file.stream.destroy());
  // On its own, before the file. Written together with the first large piece (Node 24 on Windows), about one response in 50
  // reached the browser without its headers: ERR_INVALID_HTTP_RESPONSE. Measured on 29/12/2026: 16 of 843, and 0 of 859 this way.
  res.flushHeaders();
  file.stream.pipe(res);
}

/** Tài liệu của các lộ trình onboarding: tệp tải lên và tải xuống. */
export function createMaterialRouter(materials: OnboardingMaterialUseCases, jwtTokenService: JwtTokenService, projectRoleMiddleware: (action: ProjectAction) => RequestHandler): Router {
  const router = Router();
  const auth = createAuthenticateMiddleware(jwtTokenService);

  /**
   * @swagger
   * /api/projects/{id}/onboarding-materials:
   *   post:
   *     tags: [Onboarding]
   *     summary: Tải lên một tài liệu PDF, DOCX hoặc PPTX (tối đa 10 MB) cho bước "material" của lộ trình
   *     description: Nội dung tệp là thân của request; loại tệp được đọc từ chính nội dung. Tệp không lộ trình nào dùng bị xoá sau một ngày.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: header, name: X-File-Name, required: true, schema: { type: string }, description: Tên tệp, mã hoá URI }
   *     requestBody:
   *       required: true
   *       content: { application/octet-stream: { schema: { type: string, format: binary } } }
   *     responses:
   *       201: { description: "{ material: { source: 'upload', fileId, name, type, size } }" }
   *       400: { description: Tệp rỗng hoặc không phải PDF, DOCX, PPTX }
   *       403: { description: Chỉ quản lý dự án }
   *       409: { description: Tài liệu của dự án đã đủ 200 MB }
   *       413: { description: Tệp lớn hơn 10 MB }
   */
  router.post("/:id/onboarding-materials", auth, projectRoleMiddleware("write"), express.raw({ type: () => true, limit: MAX_MATERIAL_BYTES }), async (req, res, next) => {
    try {
      sendSuccess(res, { material: await materials.upload(req.params.id, req.user!.userId, req.headers["x-file-name"], req.body) }, { statusCode: 201 });
    } catch (error) { next(error); }
  });

  /**
   * @swagger
   * /api/projects/{id}/onboarding-materials/{fileId}:
   *   get:
   *     tags: [Onboarding]
   *     summary: Tải xuống một tài liệu của dự án (thành viên, không phải người xem công khai)
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: fileId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: Nội dung tệp, luôn là tệp đính kèm }
   *       404: { description: Dự án không có tệp này }
   */
  router.get("/:id/onboarding-materials/:fileId", auth, projectRoleMiddleware("propose"), async (req, res, next) => {
    try {
      sendFile(res, next, await materials.open(req.params.id, req.params.fileId), "attachment");
    } catch (error) { next(error); }
  });

  /**
   * @swagger
   * /api/projects/{id}/onboarding-materials/{fileId}/preview:
   *   get:
   *     tags: [Onboarding]
   *     summary: Bản xem trước PDF của một tài liệu (cùng quyền với tải xuống)
   *     description: PDF được trả nguyên bản. DOCX và PPTX được chuyển sang PDF ngay trên máy chủ, đủ mọi trang kể cả slide ẩn. Lần đầu có thể mất hơn một phút với tệp lớn; các lần sau dùng bản đã lưu.
   *     security: [{ BearerAuth: [] }]
   *     parameters:
   *       - { in: path, name: id, required: true, schema: { type: string } }
   *       - { in: path, name: fileId, required: true, schema: { type: string } }
   *     responses:
   *       200: { description: Tệp PDF, content: { application/pdf: { schema: { type: string, format: binary } } } }
   *       404: { description: Dự án không có tệp này }
   *       422: { description: "Tệp có macro, đối tượng nhúng hoặc nội dung liên kết ngoài, bị hỏng hoặc có mật khẩu" }
   *       503: { description: "Máy chủ không có bộ chuyển đổi, đang bận, hoặc chuyển đổi quá lâu" }
   */
  router.get("/:id/onboarding-materials/:fileId/preview", auth, projectRoleMiddleware("propose"), async (req, res, next) => {
    try {
      sendFile(res, next, { mime: "application/pdf", ...(await materials.preview(req.params.id, req.params.fileId)) }, "inline");
    } catch (error) { next(error); }
  });
  return router;
}
