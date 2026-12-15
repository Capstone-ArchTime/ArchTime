import type { IProjectReport } from "../entities/ProjectReport.js";

export interface IProjectReportRepository {
  /** A project's reports, newest first. */
  findByProject(projectId: string): Promise<IProjectReport[]>;
  create(report: Omit<IProjectReport, "id" | "createdAt" | "updatedAt">): Promise<IProjectReport>;
  /** A report, only when it belongs to the project. */
  findInProject(reportId: string, projectId: string): Promise<IProjectReport | null>;
}
