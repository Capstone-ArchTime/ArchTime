import type { LlmDataAccess, ResolvedModel } from "../architecture/llm/models.js";

/** Picks the AI model a project's request may use. */
export interface IAiModelAccess {
  /**
   * The chosen model, else the organization's or the system's default. Fails when the model is unknown, turned off, hidden
   * from users (with `forUser`), not allowed by the project's organization, not allowed to read what `need` asks, or when
   * nothing is configured.
   */
  resolveForProject(projectId: string, modelId?: string | null, options?: { forUser?: boolean; need?: LlmDataAccess }): Promise<ResolvedModel>;
}
