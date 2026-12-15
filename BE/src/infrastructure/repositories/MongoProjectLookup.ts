import type { IProjectLookup, ProjectRef } from "../../domain/interfaces/IProjectLookup.js";
import { ProjectModel } from "../database/models/ProjectModel.js";

export class MongoProjectLookup implements IProjectLookup {
  async find(projectId: string): Promise<ProjectRef | null> {
    const project = await ProjectModel.findOne({ _id: projectId });
    if (!project) return null;
    // `history` stays as stored: it is serialized as before.
    return { id: String(project._id), name: project.name, status: project.status, history: project.history };
  }
}
