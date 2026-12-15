import type { IMiningJobQueue } from "../../../domain/interfaces/IMiningJobQueue.js";
import type { IProjectLookup } from "../../../domain/interfaces/IProjectLookup.js";
import { parseMineRequest } from "../../../domain/mining/miningPlan.js";
import { BadRequestError } from "../../../shared/errors/AppError.js";
import { loadProject } from "./loadOwnedProject.js";

export class MineProjectUseCase {
  constructor(private readonly projects: IProjectLookup, private readonly mining: IMiningJobQueue) {}

  /** `body` is `{ mode: "range", since?, until?, force? }` or `{ mode: "remaining" }`; no body mines everything not yet mined. */
  public async execute(projectId: string, userId: string, body?: unknown): Promise<string> {
    await loadProject(this.projects, projectId);
    let request;
    try {
      request = parseMineRequest(body);
    } catch (error: any) {
      throw new BadRequestError(error.message);
    }
    return this.mining.startMining(projectId, userId, request);
  }
}
