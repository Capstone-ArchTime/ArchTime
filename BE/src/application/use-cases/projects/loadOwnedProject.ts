import mongoose from "mongoose";
import type { IProjectLookup, ProjectRef } from "../../../domain/interfaces/IProjectLookup.js";
import { BadRequestError, NotFoundError } from "../../../shared/errors/AppError.js";

/**
 * Loads a project by id. Who may act on it is decided before this, by the projectRole middleware on the route
 * (owner, organization owner, project manager, member); this only checks the id and that the project exists.
 */
export async function loadProject(projects: IProjectLookup, projectId: string): Promise<ProjectRef> {
  if (!mongoose.isValidObjectId(projectId)) throw new BadRequestError("Invalid workspace ID");
  const project = await projects.find(projectId);
  if (!project) throw new NotFoundError("Workspace not found");
  return project;
}
