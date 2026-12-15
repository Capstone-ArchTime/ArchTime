import type { AuditAction } from "../entities/AuditLog.js";

export interface AuditEventInput {
  action: AuditAction | string;
  userId?: string;
  userEmail?: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
}

/** Records an audit event. Never throws: a failed write must not fail the action that is being audited. */
export interface IAuditLogger {
  log(input: AuditEventInput): Promise<void>;
}
