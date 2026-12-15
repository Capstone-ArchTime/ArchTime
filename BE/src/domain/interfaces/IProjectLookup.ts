import type { IProject } from "../entities/Project.js";

/** What use cases need of a project they act on: who may act is decided on the route, before this. */
export type ProjectRef = Pick<IProject, "id" | "name" | "status" | "history">;

export interface IProjectLookup {
  /** The project, or null when there is none with this id. */
  find(projectId: string): Promise<ProjectRef | null>;
}
