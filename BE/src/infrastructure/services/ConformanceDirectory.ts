import type { NotifierDirectory, Recipient } from "../../application/use-cases/conformance/FindingNotifier.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { ProjectMemberModel } from "../database/models/ProjectMemberModel.js";
import { UserModel } from "../database/models/UserModel.js";
import { MemberStatus, ProjectMemberRole, explicitProjectRole, type IProjectMember } from "../../domain/entities/ProjectMember.js";
import { normalizeLanguage, UserStatus } from "../../domain/entities/User.js";

/** Who hears about conformance findings (BR-34): the project owner, and its active project managers. In an
 * organization's project only the people named project manager: findings are content, which owning does not open (BR-ACC-12). */
export const mongoConformanceDirectory: NotifierDirectory = {
  async projectName(projectId) {
    const project = await ProjectModel.findById(projectId).select("name").lean<{ name: string }>().catch(() => null);
    return project?.name ?? null;
  },
  async recipients(projectId) {
    const project = await ProjectModel.findById(projectId).select("userId organizationId").lean<{ userId?: string; organizationId?: string | null }>().catch(() => null);
    if (!project) return [];
    const rows = await ProjectMemberModel.find({ projectId, role: ProjectMemberRole.MAINTAINER, status: MemberStatus.ACTIVE })
      .select("userId role status invitedBy ownershipGrant roleBeforeOwnership")
      .lean<Pick<IProjectMember, "userId" | "role" | "status" | "invitedBy" | "ownershipGrant" | "roleBeforeOwnership">[]>();
    const owner = { userId: String(project.userId ?? "") };
    const people = project.organizationId
      ? rows.filter(m => explicitProjectRole(m, owner) === ProjectMemberRole.MAINTAINER).map(m => m.userId)
      : [project.userId, ...rows.map(m => m.userId)];
    const ids = [...new Set(people.filter((id): id is string => !!id).map(String))];
    const users = await UserModel.find({ _id: { $in: ids }, status: UserStatus.ACTIVE, isVerified: true }).select("email name language").lean<{ _id: unknown; email: string; name: string; language?: string }[]>();
    const seen = new Set<string>();
    return users.filter(u => u.email && !seen.has(u.email.toLowerCase()) && seen.add(u.email.toLowerCase()))
      .map((u): Recipient => ({ email: u.email, name: u.name, language: normalizeLanguage(u.language), userId: String(u._id) }));
  },
};
