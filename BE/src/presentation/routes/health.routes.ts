import { Router } from "express";
import { buildInfo } from "../../config/build.js";

const router = Router();
const build = buildInfo();

/**
 * @swagger
 * /api/health:
 *   get:
 *     tags: [Health]
 *     summary: Health check
 *     description: Returns server status and current timestamp.
 *     responses:
 *       200:
 *         description: Server is healthy
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status: { type: string, example: ok }
 *                 timestamp: { type: string, format: date-time }
 *                 version: { type: string, nullable: true }
 *                 commit: { type: string, nullable: true, description: Commit bản đang chạy; null khi nơi triển khai không cho biết }
 */
router.get("/", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString(), version: build.version, commit: build.commit });
});

export default router;
