import type { IAuditLog } from "../entities/AuditLog.js";

export interface AuditLogFilter {
  action?: string;
  userId?: string;
  targetType?: string;
  /** Only events at or after this time. */
  from?: Date;
  /** Only events at or before this time. */
  to?: Date;
  /** Case-insensitive text found in the action, the user's e-mail or the target type. */
  search?: string;
}

/** Reads the audit trail; events are written through IAuditLogger. */
export interface IAuditLogRepository {
  /** Events matching the filter, newest first, and how many match in all. */
  findPage(filter: AuditLogFilter, skip: number, limit: number): Promise<{ items: IAuditLog[]; total: number }>;
}
