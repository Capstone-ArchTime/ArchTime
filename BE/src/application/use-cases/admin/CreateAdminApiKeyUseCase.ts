import { createHash, randomBytes } from "node:crypto";
import type { ISystemSettingsRepository } from "../../../domain/interfaces/ISystemSettingsRepository.js";
import { BadRequestError } from "../../../shared/errors/AppError.js";
import type { IAuditLogger } from "../../../domain/interfaces/IAuditLogger.js";
import { AuditAction } from "../../../domain/entities/AuditLog.js";

export interface CreateAdminApiKeyInput {
  name: string;
  adminUserId: string;
}

export interface CreateAdminApiKeyResult {
  apiKey: string;
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: Date;
}

export class CreateAdminApiKeyUseCase {
  constructor(private readonly audit: IAuditLogger, private readonly settings: ISystemSettingsRepository) {}

  async execute(input: CreateAdminApiKeyInput): Promise<CreateAdminApiKeyResult> {
    const name = input.name?.trim();
    if (!name) {
      throw new BadRequestError("Key name is required.");
    }

    const secret = randomBytes(24).toString("hex");
    const rawKey = `arch_live_${secret}`;
    const keyPrefix = rawKey.slice(0, 14);
    const keyHash = createHash("sha256").update(rawKey).digest("hex");

    const created = await this.settings.addApiKey({
      name,
      keyPrefix,
      keyHash,
      createdBy: input.adminUserId,
      createdAt: new Date(),
    });
    const keyId = created.id;

    await this.audit.log({
      action: AuditAction.API_KEY_CREATE,
      userId: input.adminUserId,
      targetType: "api_key",
      targetId: keyId,
      details: { name, keyPrefix },
    });

    return {
      apiKey: rawKey,
      id: keyId,
      name,
      keyPrefix,
      createdAt: created.createdAt,
    };
  }
}
