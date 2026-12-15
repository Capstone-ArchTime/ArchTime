import type { ISystemSettingsRepository, SystemSettingsChanges } from "../../../domain/interfaces/ISystemSettingsRepository.js";
import { BadRequestError } from "../../../shared/errors/AppError.js";
import type { IAuditLogger } from "../../../domain/interfaces/IAuditLogger.js";
import { AuditAction } from "../../../domain/entities/AuditLog.js";
import { normalizeWeights } from "../../../domain/architecture/llm/metrics.js";
import type { ScoreWeights } from "../../../domain/architecture/llm/metrics.js";

const SCORING_PRESETS = ["balanced", "quality", "budget", "custom"] as const;

export interface UpdateAdminSettingsInput {
  maxConcurrentJobs?: number;
  maxRepoSizeMb?: number;
  miningTimeoutMinutes?: number;
  defaultLlmProvider?: "gemini" | "claude" | "openai" | "none";
  maintenanceMode?: boolean;
  allowPublicRegistration?: boolean;
  allowUserModelChoice?: boolean;
  scoring?: { preset?: string; weights?: Partial<ScoreWeights>; windowDays?: number };
  adminUserId: string;
}

export class UpdateAdminSettingsUseCase {
  constructor(private readonly audit: IAuditLogger, private readonly settings: ISystemSettingsRepository) {}

  async execute(input: UpdateAdminSettingsInput): Promise<Record<string, unknown>> {
    // Checked here so a wrong value is a 400 that names the field, not a database cast error (500).
    for (const field of ["maxConcurrentJobs", "maxRepoSizeMb", "miningTimeoutMinutes"] as const) {
      const value: unknown = input[field];
      if (value !== undefined && !(Number.isInteger(value) && (value as number) > 0)) {
        throw new BadRequestError(`${field} must be a positive integer.`);
      }
    }
    for (const field of ["maintenanceMode", "allowPublicRegistration"] as const) {
      if (input[field] !== undefined && typeof input[field] !== "boolean") {
        throw new BadRequestError(`${field} must be true or false.`);
      }
    }
    if (
      input.defaultLlmProvider !== undefined &&
      !["gemini", "claude", "openai", "none"].includes(input.defaultLlmProvider)
    ) {
      throw new BadRequestError("defaultLlmProvider must be one of: gemini, claude, openai, none.");
    }

    if (input.allowUserModelChoice !== undefined && typeof input.allowUserModelChoice !== "boolean") {
      throw new BadRequestError("allowUserModelChoice must be true or false.");
    }
    const scoring = input.scoring;
    if (scoring !== undefined) {
      if (!scoring || typeof scoring !== "object") throw new BadRequestError("scoring must be an object.");
      if (scoring.preset !== undefined && !SCORING_PRESETS.includes(scoring.preset as never)) {
        throw new BadRequestError(`scoring.preset must be one of: ${SCORING_PRESETS.join(", ")}.`);
      }
      if (scoring.windowDays !== undefined && (!Number.isInteger(scoring.windowDays) || scoring.windowDays < 1 || scoring.windowDays > 365)) {
        throw new BadRequestError("scoring.windowDays must be a whole number from 1 to 365.");
      }
      if (scoring.weights !== undefined) {
        const values = Object.values(scoring.weights ?? {});
        if (!scoring.weights || values.some(v => typeof v !== "number" || !Number.isFinite(v) || v < 0) || values.reduce((a, b) => a + (b as number), 0) <= 0) {
          throw new BadRequestError("scoring.weights must be non-negative numbers that are not all zero.");
        }
      }
    }

    const changes: SystemSettingsChanges = {
      maxConcurrentJobs: input.maxConcurrentJobs,
      maxRepoSizeMb: input.maxRepoSizeMb,
      miningTimeoutMinutes: input.miningTimeoutMinutes,
      defaultLlmProvider: input.defaultLlmProvider,
      maintenanceMode: input.maintenanceMode,
      allowPublicRegistration: input.allowPublicRegistration,
      allowUserModelChoice: input.allowUserModelChoice,
      updatedBy: input.adminUserId,
    };
    if (scoring) {
      const current = (await this.settings.find())?.scoring ?? { preset: "balanced" as const, windowDays: 30 };
      changes.scoring = {
        preset: (scoring.preset as typeof current.preset) ?? current.preset,
        windowDays: scoring.windowDays ?? current.windowDays,
        weights: scoring.weights ? normalizeWeights(scoring.weights) : current.weights,
      };
    }
    const settings = await this.settings.update(changes) as Record<string, unknown> & SystemSettingsChanges;

    await this.audit.log({
      action: AuditAction.SETTINGS_UPDATE,
      userId: input.adminUserId,
      targetType: "settings",
      details: {
        maxConcurrentJobs: settings.maxConcurrentJobs,
        defaultLlmProvider: settings.defaultLlmProvider,
        maintenanceMode: settings.maintenanceMode,
        allowUserModelChoice: settings.allowUserModelChoice,
        scoring: settings.scoring,
      },
    });

    return settings;
  }
}
