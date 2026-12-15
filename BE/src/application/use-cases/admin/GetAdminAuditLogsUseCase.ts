import type { IAuditLogRepository } from "../../../domain/interfaces/IAuditLogRepository.js";
import { buildPaginationMeta, type PaginationMeta } from "../../../shared/utils/apiResponse.js";
import type { IAuditLog } from "../../../domain/entities/AuditLog.js";

export interface GetAdminAuditLogsInput {
  page?: number;
  limit?: number;
  action?: string;
  userId?: string;
  targetType?: string;
  from?: string;
  to?: string;
}

export interface GetAdminAuditLogsResult {
  logs: IAuditLog[];
  meta: PaginationMeta;
}

export class GetAdminAuditLogsUseCase {
  constructor(private readonly auditLogs: IAuditLogRepository) {}

  async execute(input: GetAdminAuditLogsInput): Promise<GetAdminAuditLogsResult> {
    const page = Math.max(1, input.page ? Number(input.page) : 1);
    const limit = Math.max(1, Math.min(100, input.limit ? Number(input.limit) : 20));
    const skip = (page - 1) * limit;

    const { items: logs, total } = await this.auditLogs.findPage({
      action: input.action || undefined,
      userId: input.userId || undefined,
      targetType: input.targetType || undefined,
      from: input.from ? new Date(input.from) : undefined,
      to: input.to ? new Date(input.to) : undefined,
    }, skip, limit);

    const meta = buildPaginationMeta(total, page, limit);

    return { logs, meta };
  }
}
