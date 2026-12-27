export enum ProjectStatus {
  PENDING = "PENDING",
  ANALYZING = "ANALYZING", // a mining job is running; cloning is a stage of that job, not a status of its own
  PARTIAL = "PARTIAL", // some, but not all, commits have been mined
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
}

export enum RepoVisibility {
  PUBLIC = "public",
  PRIVATE = "private",
}

export interface IRepoHistory {
  totalCommits: number;
  firstCommitDate?: Date;
  lastCommitDate?: Date;
  monthly: { month: string; commits: number }[];
  scannedAt: Date;
}

/**
 * What signed-in people outside a public personal workspace may do (BR-17). Viewing is on by default, asking the mentor
 * off; viewers' questions are charged to the owner, so the owner sets a daily limit per viewer.
 */
export interface IProjectViewerAccess {
  publicRead: boolean;
  allowChat: boolean;
  dailyLimit: number;
}

export const DEFAULT_VIEWER_ACCESS: IProjectViewerAccess = { publicRead: true, allowChat: false, dailyLimit: 10 };
export const MAX_VIEWER_DAILY_LIMIT = 200;

export function viewerAccessOf(project: Pick<IProject, "viewerAccess">): IProjectViewerAccess {
  return { ...DEFAULT_VIEWER_ACCESS, ...(project.viewerAccess ?? {}) };
}

/** CF-04 (design 06 §6): what ArchTime can show for the repository and why; set by every scan. */
export type { RepositorySuitability } from "../mining/suitability.js";
import type { RepositorySuitability } from "../mining/suitability.js";
import type { RepositoryOverview } from "../mining/repositoryOverview.js";

export interface IProject {
  id: string;
  name: string;
  description?: string;
  repoUrl: string;
  visibility: RepoVisibility;
  /** A personal access token for a private repository; write-only, never returned by the repository. */
  token?: string;
  status: ProjectStatus;
  history?: IRepoHistory;
  suitability?: RepositorySuitability;
  /** Languages, technologies, licence, contributors and releases; set by every scan. */
  overview?: RepositoryOverview;
  /**
   * The default branch and its tip when mining last read them (decision Q-30, domain/mining/timeline.ts). The pages show
   * the newest mined snapshot of that branch's first-parent line; the tip may not be mined yet. Absent before it was read.
   */
  timeline?: { branch: string; head: string; readAt: Date };
  userId: string;
  /**
   * Who registered the project, kept for the audit trail (BR-ACC-09). Differs from userId when an Organization Admin
   * creates an organization project: the project is then owned by an Org Owner and its creator gets no access from it.
   * Absent on projects registered before this field existed.
   */
  createdBy?: string;
  /** Set when the project belongs to an organization rather than to its owner's personal space. */
  organizationId?: string;
  /** Organization credential used to clone the repository, instead of a personal token. */
  credentialId?: string;
  /** Personal public workspaces only; see IProjectViewerAccess. */
  viewerAccess?: Partial<IProjectViewerAccess>;
  createdAt: Date;
  updatedAt: Date;
}
