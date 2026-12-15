import type { IMiningJob } from "../../domain/entities/MiningJob.js";
import type { AdminJobFilter, AdminJobRow, IAdminJobQuery } from "../../domain/interfaces/IAdminJobQuery.js";
import { MiningJobModel } from "../database/models/MiningJobModel.js";
import { ProjectModel } from "../database/models/ProjectModel.js";
import { UserModel } from "../database/models/UserModel.js";

export class MongoAdminJobQuery implements IAdminJobQuery {
  async findPage(filter: AdminJobFilter, skip: number, limit: number): Promise<{ rows: AdminJobRow[]; total: number }> {
    const query: Record<string, unknown> = {};
    if (filter.status) query.status = filter.status;
    if (filter.kind) query.kind = filter.kind;
    if (filter.projectId) query.projectId = filter.projectId;

    // A search matches projects by name and requesters by name or e-mail.
    if (filter.search && filter.search.trim()) {
      const escaped = filter.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const [matchedProjects, matchedUsers] = await Promise.all([
        ProjectModel.find({ name: { $regex: escaped, $options: "i" } }).select("_id").lean(),
        UserModel.find({
          $or: [
            { name: { $regex: escaped, $options: "i" } },
            { email: { $regex: escaped, $options: "i" } },
          ],
        }).select("_id").lean(),
      ]);
      query.$or = [
        { projectId: { $in: matchedProjects.map((p) => p._id.toString()) } },
        { requestedBy: { $in: matchedUsers.map((u) => u._id.toString()) } },
      ];
    }

    const [docs, total] = await Promise.all([
      MiningJobModel.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
      MiningJobModel.countDocuments(query),
    ]);

    const projectIds = [...new Set(docs.map((d) => String(d.projectId)).filter(Boolean))];
    const userIds = [...new Set(docs.map((d) => String(d.requestedBy)).filter(Boolean))];
    const [projects, users] = await Promise.all([
      ProjectModel.find({ _id: { $in: projectIds } }).lean(),
      UserModel.find({ _id: { $in: userIds } }).lean(),
    ]);
    const projectMap = new Map(projects.map((p) => [p._id.toString(), p]));
    const userMap = new Map(users.map((u) => [u._id.toString(), u]));

    const rows: AdminJobRow[] = docs.map((doc) => {
      const project = projectMap.get(String(doc.projectId));
      const user = userMap.get(String(doc.requestedBy));
      return {
        job: { ...doc, id: String(doc._id) } as unknown as IMiningJob,
        project: project ? { name: project.name, repoUrl: project.repoUrl } : undefined,
        requester: user ? { id: user._id.toString(), name: user.name, email: user.email } : undefined,
      };
    });
    return { rows, total };
  }
}
