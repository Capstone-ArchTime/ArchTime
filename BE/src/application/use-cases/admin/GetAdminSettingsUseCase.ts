import type { ISystemSettingsRepository } from "../../../domain/interfaces/ISystemSettingsRepository.js";

export class GetAdminSettingsUseCase {
  constructor(private readonly settings: ISystemSettingsRepository) {}

  /** The settings as shown to administrators, created with the defaults the first time. */
  async execute(): Promise<Record<string, unknown>> {
    return this.settings.getOrCreate();
  }
}
