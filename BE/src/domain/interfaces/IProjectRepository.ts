import type { IProject, IProjectViewerAccess } from "../entities/Project.js";

export interface AccessibleProjectsFilter {
  projectIds?: string[];
  userId?: string;
  matchAll?: boolean;
  search?: string;
  skip?: number;
  limit?: number;
}

export interface IProjectRepository {
  create(project: Omit<IProject, "id" | "createdAt" | "updatedAt">): Promise<IProject>;
  findById(id: string): Promise<IProject | null>;
  findByUserId(userId: string): Promise<IProject[]>;
  findByUserIdPaginated(
    userId: string,
    skip: number,
    limit: number,
  ): Promise<{ items: IProject[]; total: number }>;
  findAccessibleProjectsPaginated(
    filter: AccessibleProjectsFilter,
  ): Promise<{ items: IProject[]; total: number }>;
  delete(id: string, userId?: string): Promise<boolean>;
  findByOrganizationId(organizationId: string): Promise<IProject[]>;
  /**
   * Moves a personal project of `ownerId` into an organization (RF-11). Null when it is not (any more) a personal project
   * of that owner. Everything else of the project is keyed by its id and moves with it.
   */
  moveToOrganization(id: string, ownerId: string, organizationId: string): Promise<IProject | null>;
  /**
   * Gives an organization project to another owner (BR-ACC-11), in one conditional write: only while it still belongs
   * to the organization and to `fromUserId`. Null when it does not (any more).
   */
  changeOwner(id: string, organizationId: string, fromUserId: string, toUserId: string): Promise<IProject | null>;
  findByIds(ids: string[]): Promise<IProject[]>;
  countByCredentialId(credentialId: string): Promise<number>;
  updateViewerAccess(id: string, access: IProjectViewerAccess): Promise<IProject | null>;
}
