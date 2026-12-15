import type { IAuditLog } from "../../domain/entities/AuditLog.js";
import type { AuditLogFilter, IAuditLogRepository } from "../../domain/interfaces/IAuditLogRepository.js";
import { AuditLogModel } from "../database/models/AuditLogModel.js";

export class MongoAuditLogRepository implements IAuditLogRepository {
  async findPage(filter: AuditLogFilter, skip: number, limit: number): Promise<{ items: IAuditLog[]; total: number }> {
    const query: Record<string, unknown> = {};
    if (filter.action) query.action = filter.action;
    if (filter.userId) query.userId = filter.userId;
    if (filter.targetType) query.targetType = filter.targetType;
    if (filter.from || filter.to) {
      const dateFilter: Record<string, Date> = {};
      if (filter.from) dateFilter.$gte = filter.from;
      if (filter.to) dateFilter.$lte = filter.to;
      query.createdAt = dateFilter;
    }
    if (filter.search && filter.search.trim()) {
      const escaped = filter.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { action: { $regex: escaped, $options: "i" } },
        { userEmail: { $regex: escaped, $options: "i" } },
        { targetType: { $regex: escaped, $options: "i" } },
      ];
    }
    const [docs, total] = await Promise.all([
      AuditLogModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      AuditLogModel.countDocuments(query),
    ]);
    const items: IAuditLog[] = docs.map((doc) => ({
      id: String(doc._id),
      action: doc.action,
      userId: doc.userId,
      userEmail: doc.userEmail,
      targetType: doc.targetType,
      targetId: doc.targetId,
      details: doc.details,
      ipAddress: doc.ipAddress,
      userAgent: doc.userAgent,
      createdAt: doc.createdAt,
    }));
    return { items, total };
  }
}
