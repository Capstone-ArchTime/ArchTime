import mongoose from "mongoose";
import type { ProjectAccessPolicy } from "../../application/services/ProjectAccessPolicy.js";
import type { NotifierDirectory, Recipient } from "../../application/use-cases/conformance/FindingNotifier.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { ProjectMemberModel } from "../database/models/ProjectMemberModel.js";
import { UserModel } from "../database/models/UserModel.js";
import { MemberStatus, ProjectMemberRole, explicitProjectRole, type IProjectMember } from "../../domain/entities/ProjectMember.js";
import { normalizeLanguage, UserStatus } from "../../domain/entities/User.js";

/** Account names, by id. */
export async function namesOf(userIds: string[]): Promise<Map<string, string>> {
  const users = await UserModel.find({ _id: { $in: userIds.filter(id => mongoose.isValidObjectId(id)) } }).select("name").lean<{ _id: unknown; name: string }[]>();
  return new Map(users.map(u => [String(u._id), u.name]));
}

/**
 * Whether an account is active and has a role in the project now. A suspended organization still counts its people: what
 * is closed then is closed by the suspension, with its own message.
 */
export async function hasProjectRole(projectId: string, userId: string, access: Pick<ProjectAccessPolicy, "accessTo">): Promise<boolean> {
  if (!mongoose.isValidObjectId(userId)) return false;
  const user = await UserModel.findOne({ _id: userId, status: UserStatus.ACTIVE }).select("role").lean<{ role: string }>();
  const found = user ? await access.accessTo(projectId, { userId, role: user.role }) : null;
  return !!found && (found.access.actions.has("propose") || !!found.access.suspended);
}

/**
 * The people of a project who can work on its code: active accounts that the access rules let propose a change (owner,
 * project managers, members; never a visitor), by name.
 */
export async function activePeople(projectId: string, access: Pick<ProjectAccessPolicy, "accessTo">): Promise<{ userId: string; name: string }[]> {
  const project = await ProjectModel.findById(projectId).select("userId").lean<{ userId?: string }>().catch(() => null);
  if (!project) return [];
  const rows = await ProjectMemberModel.find({ projectId, status: MemberStatus.ACTIVE }).select("userId").lean<{ userId?: string }[]>();
  const ids = [...new Set([project.userId, ...rows.map(r => r.userId)].filter((id): id is string => !!id).map(String))];
  const users = await UserModel.find({ _id: { $in: ids }, status: UserStatus.ACTIVE, isVerified: true }).select("name role").lean<{ _id: unknown; name: string; role: string }[]>();
  const allowed = await Promise.all(users.map(async u => (await access.accessTo(projectId, { userId: String(u._id), role: u.role }))?.access.actions.has("propose")));
  return users.filter((_, i) => allowed[i]).map(u => ({ userId: String(u._id), name: u.name })).sort((a, b) => a.name.localeCompare(b.name));
}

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
