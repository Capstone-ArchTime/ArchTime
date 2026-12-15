import { AuditLogModel } from "../database/models/AuditLogModel.js";
import type { AuditEventInput, IAuditLogger } from "../../domain/interfaces/IAuditLogger.js";

export type LogAuditEventInput = AuditEventInput;

export class AuditService {
  public static async log(input: AuditEventInput): Promise<void> {
    try {
      await AuditLogModel.create({
        action: input.action,
        userId: input.userId,
        userEmail: input.userEmail,
        targetType: input.targetType,
        targetId: input.targetId,
        details: input.details,
        ipAddress: input.ipAddress,
        userAgent: input.userAgent,
      });
    } catch (err) {
      console.warn("[AuditService] Failed to record audit log:", err);
    }
  }
}

/** The audit log as the application layer sees it (IAuditLogger); writes through AuditService.log. */
export const auditLogger: IAuditLogger = { log: (input) => AuditService.log(input) };
