import type { IProjectReport } from "../../domain/entities/ProjectReport.js";
import type { IProjectReportRepository } from "../../domain/interfaces/IProjectReportRepository.js";
import { ProjectReportModel } from "../database/models/ProjectReportModel.js";

export class MongoProjectReportRepository implements IProjectReportRepository {
  async findByProject(projectId: string): Promise<IProjectReport[]> {
    const docs = await ProjectReportModel.find({ projectId }).sort({ createdAt: -1 });
    return docs.map((d) => d.toJSON() as IProjectReport);
  }

  async create(report: Omit<IProjectReport, "id" | "createdAt" | "updatedAt">): Promise<IProjectReport> {
    return (await ProjectReportModel.create(report)).toJSON() as IProjectReport;
  }

  async findInProject(reportId: string, projectId: string): Promise<IProjectReport | null> {
    const doc = await ProjectReportModel.findOne({ _id: reportId, projectId });
    return doc ? (doc.toJSON() as IProjectReport) : null;
  }
}
