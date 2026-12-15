import type { ISystemSettingsRepository } from "../../../domain/interfaces/ISystemSettingsRepository.js";
import { NotFoundError } from "../../../shared/errors/AppError.js";
import type { IAuditLogger } from "../../../domain/interfaces/IAuditLogger.js";
import { AuditAction } from "../../../domain/entities/AuditLog.js";

export interface RevokeAdminApiKeyInput {
  keyId: string;
  adminUserId: string;
}

export class RevokeAdminApiKeyUseCase {
  constructor(private readonly audit: IAuditLogger, private readonly settings: ISystemSettingsRepository) {}

  async execute(input: RevokeAdminApiKeyInput): Promise<void> {
    const removed = await this.settings.removeApiKey(input.keyId);
    if (!removed) {
      throw new NotFoundError("API key not found.");
    }

    await this.audit.log({
      action: AuditAction.API_KEY_REVOKE,
      userId: input.adminUserId,
      targetType: "api_key",
      targetId: input.keyId,
      details: { name: removed.name, keyPrefix: removed.keyPrefix },
    });
  }
}
