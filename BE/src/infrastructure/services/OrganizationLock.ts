import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { SeatLockModel } from "../database/models/BillingModels.js";
import { AppError } from "../../shared/errors/AppError.js";

/**
 * Runs `work` while holding a short lease on `<scope>:<organizationId>`, the same lease document AiCreditService uses for
 * seats. Used to serialize owner changes (review C-03): "at least one owner" is checked and written under the lease, so
 * two owners leaving at the same moment cannot both pass the check. Without a database connection it just runs `work`.
 */
export async function withOrganizationLock<T>(organizationId: string, scope: string, work: () => Promise<T>): Promise<T> {
  if (mongoose.connection.readyState !== 1) return work();
  const key = `${scope}:${organizationId}`;
  const owner = randomUUID();
  const deadline = Date.now() + 5_000;
  for (;;) {
    const now = new Date();
    try {
      const got = await SeatLockModel.findOneAndUpdate(
        { key, lockedUntil: { $lte: now } },
        { $set: { owner, lockedUntil: new Date(now.getTime() + 10_000) } },
        { upsert: true, new: true },
      ).lean<{ owner?: string }>();
      if (got?.owner === owner) break;
    } catch (error) {
      if ((error as { code?: number })?.code !== 11000) throw error; // held by someone else
    }
    if (Date.now() > deadline) throw new AppError(503, "SERVICE_UNAVAILABLE", "The organization is being changed by someone else. Try again in a moment.");
    await new Promise(resolve => setTimeout(resolve, 20 + Math.random() * 60));
  }
  try {
    return await work();
  } finally {
    await SeatLockModel.updateOne({ key, owner }, { $set: { lockedUntil: new Date(0) } });
  }
}
