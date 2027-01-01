import { Router } from "express";
import { buildInfo } from "../../config/build.js";
import { databaseUp } from "../../infrastructure/database/readiness.js";

const router = Router();
const build = buildInfo();

/**
 * @swagger
 * /api/health:
 *   get:
 *     tags: [Health]
 *     summary: Health check (the process answers)
 *     security: []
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

/**
 * @swagger
 * /api/health/ready:
 *   get:
 *     tags: [Health]
 *     summary: Readiness check (the database answers too)
 *     description: For monitoring and for the steps after a deployment. It names no host and gives no error text.
 *     security: []
 *     responses:
 *       200: { description: "{ status: ready, checks: { database: up }, version, commit }" }
 *       503: { description: "{ status: not_ready, checks: { database: down }, version, commit }" }
 */
router.get("/ready", async (_req, res) => {
  const up = await databaseUp();
  res.set("Cache-Control", "no-store").status(up ? 200 : 503)
    .json({ status: up ? "ready" : "not_ready", checks: { database: up ? "up" : "down" }, version: build.version, commit: build.commit });
});

export default router;
