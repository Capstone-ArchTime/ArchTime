import mongoose from "mongoose";
import { JobStatus } from "../../../domain/entities/MiningJob.js";
import type { IMiningJobQueue } from "../../../domain/interfaces/IMiningJobQueue.js";
import type { IMiningJobRepository } from "../../../domain/interfaces/IMiningJobRepository.js";
import { BadRequestError, NotFoundError } from "../../../shared/errors/AppError.js";
import type { IAuditLogger } from "../../../domain/interfaces/IAuditLogger.js";
import { AuditAction } from "../../../domain/entities/AuditLog.js";

export interface CancelAdminJobInput {
  jobId: string;
  adminUserId: string;
}

export class CancelAdminJobUseCase {
  constructor(
    private readonly audit: IAuditLogger,
    private readonly jobs: Pick<IMiningJobRepository, "findById">,
    private readonly mining: Pick<IMiningJobQueue, "cancel">,
  ) {}

  async execute(input: CancelAdminJobInput): Promise<Record<string, unknown>> {
    if (!mongoose.isValidObjectId(input.jobId)) {
      throw new NotFoundError("Mining job not found.");
    }
    const existing = await this.jobs.findById(input.jobId);
    if (!existing) {
      throw new NotFoundError("Mining job not found.");
    }

    if (existing.status === JobStatus.COMPLETED || existing.status === JobStatus.FAILED) {
      throw new BadRequestError(`Cannot cancel a job that is already ${existing.status}.`);
    }

    if (existing.status === JobStatus.CANCELLED) {
      return existing;
    }

    // Through the mining queue, so a running worker actually stops instead of finishing and overwriting the status.
    const job = await this.mining.cancel(input.jobId, { by: input.adminUserId, stage: "Cancelled by administrator" });

    await this.audit.log({
      action: AuditAction.JOB_CANCEL,
      userId: input.adminUserId,
      targetType: "job",
      targetId: input.jobId,
      details: { projectId: job.projectId },
    });

    return job;
  }
}
