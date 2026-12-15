import type { IEvidenceRepository } from "../../../domain/interfaces/IEvidenceRepository.js";
import type { PaginatedResult } from "../../../shared/utils/apiResponse.js";

export class GetEvidencesUseCase {
  constructor(private readonly evidences: IEvidenceRepository) {}

  public async execute(
    projectId: string,
    skip: number,
    limit: number,
  ): Promise<PaginatedResult<Record<string, unknown>>> {
    return this.evidences.findPage(projectId, skip, limit);
  }
}
