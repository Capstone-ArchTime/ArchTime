import type { IMiningJobQueue } from "../../../domain/interfaces/IMiningJobQueue.js";
import type { IProjectRepository } from "../../../domain/interfaces/IProjectRepository.js";

export class DeleteProjectUseCase {
  constructor(private readonly projectRepository: IProjectRepository, private readonly mining: Pick<IMiningJobQueue, "purgeProject">) {}

  async execute(projectId: string, userId?: string): Promise<boolean> {
    if (!projectId) {
      throw new Error("Missing required parameters: projectId");
    }
    const deleted = await this.projectRepository.delete(projectId, userId);
    if (deleted) await this.mining.purgeProject(projectId);
    return deleted;
  }
}
