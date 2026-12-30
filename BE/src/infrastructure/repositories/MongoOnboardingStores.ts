import mongoose from "mongoose";
import type { AssignmentState, IAssessmentAttempt, IOnboardingAssignment, IOnboardingPath, IPlanVersion, IStepProgress } from "../../domain/entities/OnboardingPath.js";
import { OnboardingPathModel } from "../database/models/OnboardingPathModel.js";
import { OnboardingAssignmentModel } from "../database/models/OnboardingAssignmentModel.js";
import { AssessmentAttemptModel, PlanVersionModel } from "../database/models/PlanVersionModel.js";
import type { AnswerOptions, AnswerResult, AssignmentStore, NewPath, NewPlanVersion, PathContent, PathStore } from "../../application/use-cases/onboarding/OnboardingPorts.js";

const validId = (id: string) => mongoose.isValidObjectId(id);

function toPath(doc: any): IOnboardingPath {
  return {
    id: String(doc._id), projectId: doc.projectId, title: doc.title, description: doc.description ?? "", status: doc.status,
    steps: doc.steps ?? [], revision: doc.revision, createdBy: doc.createdBy, updatedBy: doc.updatedBy,
    createdAt: doc.createdAt, updatedAt: doc.updatedAt, alertedSteps: doc.alertedSteps ?? [],
    ...(doc.assessment ? { assessment: { passingScore: doc.assessment.passingScore ?? null, maxAttempts: doc.assessment.maxAttempts ?? null, revealAnswers: doc.assessment.revealAnswers ?? "after_correct" } } : {}),
    publishedVersion: doc.publishedVersion ?? null, autoAssign: !!doc.autoAssign,
  };
}

function toVersion(doc: any): IPlanVersion {
  return {
    id: String(doc._id), projectId: doc.projectId, pathId: doc.pathId, version: doc.version, title: doc.title,
    description: doc.description ?? "", steps: doc.steps ?? [], assessment: doc.assessment, publishedBy: doc.publishedBy, publishedAt: doc.publishedAt,
  };
}

function toAssignment(doc: any): IOnboardingAssignment {
  return {
    id: String(doc._id), projectId: doc.projectId, pathId: doc.pathId, userId: doc.userId, assignedBy: doc.assignedBy,
    assignedAt: doc.assignedAt, progress: doc.progress ?? {}, updatedAt: doc.updatedAt,
    ...(doc.version != null ? { version: doc.version } : {}),
    ...(doc.state ? { state: doc.state } : {}),
    ...(doc.auto ? { auto: true } : {}),
  };
}

const toAttempt = (doc: any): IAssessmentAttempt => ({
  projectId: doc.projectId, pathId: doc.pathId, version: doc.version ?? null, userId: doc.userId, stepId: doc.stepId,
  choice: doc.choice, correct: doc.correct, attempt: doc.attempt, at: doc.at,
});

export class MongoPathStore implements PathStore {
  async count(projectId: string): Promise<number> {
    return OnboardingPathModel.countDocuments({ projectId });
  }

  async create(path: NewPath): Promise<IOnboardingPath> {
    return toPath((await OnboardingPathModel.create(path)).toObject());
  }

  async list(projectId: string, limit: number): Promise<IOnboardingPath[]> {
    const docs = await OnboardingPathModel.find({ projectId }).sort({ updatedAt: -1 }).limit(limit).lean();
    return docs.map(toPath);
  }

  async find(projectId: string, pathId: string): Promise<IOnboardingPath | null> {
    if (!validId(pathId)) return null;
    const doc = await OnboardingPathModel.findOne({ _id: pathId, projectId }).lean();
    return doc ? toPath(doc) : null;
  }

  async findMany(pathIds: string[]): Promise<IOnboardingPath[]> {
    const ids = pathIds.filter(validId);
    if (!ids.length) return [];
    return (await OnboardingPathModel.find({ _id: { $in: ids } }).lean()).map(toPath);
  }

  async replace(projectId: string, pathId: string, expectedRevision: number, content: PathContent): Promise<IOnboardingPath | null> {
    if (!validId(pathId)) return null;
    // The revision test and the write are one operation, so two saves from the same revision cannot both succeed.
    const doc = await OnboardingPathModel.findOneAndUpdate(
      { _id: pathId, projectId, revision: expectedRevision },
      {
        $set: {
          title: content.title, description: content.description, status: content.status, steps: content.steps, updatedBy: content.updatedBy,
          ...(content.assessment ? { assessment: content.assessment } : {}),
          ...(content.autoAssign !== undefined ? { autoAssign: content.autoAssign } : {}),
        },
        $inc: { revision: 1 },
      },
      { new: true },
    ).lean();
    return doc ? toPath(doc) : null;
  }

  async remove(projectId: string, pathId: string): Promise<boolean> {
    if (!validId(pathId)) return false;
    const removed = (await OnboardingPathModel.deleteOne({ _id: pathId, projectId })).deletedCount > 0;
    if (removed) await PlanVersionModel.deleteMany({ pathId });
    return removed;
  }

  async publishVersion(version: NewPlanVersion): Promise<IPlanVersion> {
    // The unique index on (pathId, version) refuses a second copy with the same number.
    const created = toVersion((await PlanVersionModel.create(version)).toObject());
    await OnboardingPathModel.updateOne(
      { _id: version.pathId, $or: [{ publishedVersion: null }, { publishedVersion: { $lt: version.version } }] },
      { $set: { publishedVersion: version.version } },
    );
    return created;
  }

  async findVersion(pathId: string, version: number): Promise<IPlanVersion | null> {
    const doc = await PlanVersionModel.findOne({ pathId, version }).lean();
    return doc ? toVersion(doc) : null;
  }

  async findVersions(pathIds: string[]): Promise<IPlanVersion[]> {
    if (!pathIds.length) return [];
    return (await PlanVersionModel.find({ pathId: { $in: pathIds } }).lean()).map(toVersion);
  }

  async markAlerted(projectId: string, pathId: string, stepIds: string[]): Promise<void> {
    if (!validId(pathId)) return;
    // Not an edit: the revision and the "last edited" time stay as they are.
    await OnboardingPathModel.updateOne({ _id: pathId, projectId }, { $set: { alertedSteps: stepIds } }, { timestamps: false });
  }
}

/** The filter that matches an assignment whose state is one of `from`; one made before states counts as any of them. */
const stateIn = (from: readonly AssignmentState[]) => ({ $or: [{ state: { $in: [...from] } }, { state: { $exists: false } }] });

export class MongoAssignmentStore implements AssignmentStore {
  async listByPaths(projectId: string, pathIds: string[]): Promise<IOnboardingAssignment[]> {
    if (!pathIds.length) return [];
    return (await OnboardingAssignmentModel.find({ projectId, pathId: { $in: pathIds } }).lean()).map(toAssignment);
  }

  async listByUser(userId: string, limit: number): Promise<IOnboardingAssignment[]> {
    return (await OnboardingAssignmentModel.find({ userId }).sort({ updatedAt: -1 }).limit(limit).lean()).map(toAssignment);
  }

  async find(pathId: string, userId: string): Promise<IOnboardingAssignment | null> {
    const doc = await OnboardingAssignmentModel.findOne({ pathId, userId }).lean();
    return doc ? toAssignment(doc) : null;
  }

  async assign(projectId: string, pathId: string, userId: string, assignedBy: string, version?: number | null, auto = false): Promise<void> {
    try {
      await OnboardingAssignmentModel.updateOne(
        { pathId, userId },
        { $setOnInsert: { projectId, assignedBy, assignedAt: new Date(), progress: {}, ...(auto ? { auto: true } : {}), ...(version != null ? { version, state: "assigned" } : {}) } },
        { upsert: true },
      );
    } catch (error) {
      // Two requests giving the same path to the same person at once: the other one won, which is what was asked for.
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }

  async unassign(pathId: string, userId: string): Promise<boolean> {
    const removed = (await OnboardingAssignmentModel.deleteOne({ pathId, userId })).deletedCount > 0;
    if (removed) await AssessmentAttemptModel.deleteMany({ pathId, userId });
    return removed;
  }

  async removeByPath(pathId: string): Promise<void> {
    await OnboardingAssignmentModel.deleteMany({ pathId });
    await AssessmentAttemptModel.deleteMany({ pathId });
  }

  // `stepId` is always the id of a step of the path (checked by the caller), so it is safe to use as a key.
  async complete(pathId: string, userId: string, stepId: string, at: Date, version?: number | null): Promise<IOnboardingAssignment | null> {
    await OnboardingAssignmentModel.updateOne(
      { pathId, userId, [`progress.${stepId}.completedAt`]: { $exists: false } },
      { $set: { [`progress.${stepId}.completedAt`]: at, ...(version != null ? { [`progress.${stepId}.version`]: version } : {}) } },
    );
    return this.find(pathId, userId);
  }

  async reopen(pathId: string, userId: string, stepId: string): Promise<IOnboardingAssignment | null> {
    await OnboardingAssignmentModel.updateOne(
      { pathId, userId },
      { $unset: { [`progress.${stepId}.completedAt`]: "", [`progress.${stepId}.lastChoice`]: "", [`progress.${stepId}.correct`]: "" } },
    );
    return this.find(pathId, userId);
  }

  async recordAnswer(pathId: string, userId: string, stepId: string, choice: number, correct: boolean, at: Date, options: AnswerOptions = {}): Promise<AnswerResult | null> {
    const attempts = `progress.${stepId}.attempts`;
    const limit = options.maxAttempts;
    // The limit test and the count are one operation, so two answers sent at once cannot both get the last attempt.
    const counted = await OnboardingAssignmentModel.updateOne(
      { pathId, userId, ...(limit != null ? { $or: [{ [attempts]: { $exists: false } }, { [attempts]: { $lt: limit } }] } : {}) },
      { $inc: { [attempts]: 1 }, $set: { [`progress.${stepId}.lastChoice`]: choice, ...(options.version != null ? { [`progress.${stepId}.version`]: options.version } : {}) } },
    );
    const after = await this.find(pathId, userId);
    if (!after) return null;
    if (!counted.modifiedCount) return { ...after, refused: true };
    const used = after.progress[stepId]?.attempts ?? 1;
    if (correct || (limit != null && used >= limit)) {
      await OnboardingAssignmentModel.updateOne(
        { pathId, userId, [`progress.${stepId}.completedAt`]: { $exists: false } },
        { $set: { [`progress.${stepId}.completedAt`]: at, [`progress.${stepId}.correct`]: correct } },
      );
      return this.find(pathId, userId);
    }
    return after;
  }

  async setState(pathId: string, userId: string, state: AssignmentState, from: readonly AssignmentState[]): Promise<IOnboardingAssignment | null> {
    const doc = await OnboardingAssignmentModel.findOneAndUpdate({ pathId, userId, ...stateIn(from) }, { $set: { state } }, { new: true }).lean();
    return doc ? toAssignment(doc) : null;
  }

  async migrate(pathId: string, userId: string, fromVersion: number | null, toVersion: number, progress: Record<string, IStepProgress>, state: AssignmentState): Promise<IOnboardingAssignment | null> {
    const onVersion = fromVersion == null ? { $or: [{ version: { $exists: false } }, { version: null }] } : { version: fromVersion };
    const doc = await OnboardingAssignmentModel.findOneAndUpdate(
      { pathId, userId, ...onVersion },
      { $set: { version: toVersion, progress, state } },
      { new: true },
    ).lean();
    return doc ? toAssignment(doc) : null;
  }

  async recordAttempt(attempt: IAssessmentAttempt): Promise<void> {
    await AssessmentAttemptModel.create(attempt);
  }

  async listAttempts(projectId: string, pathId: string, userId?: string): Promise<IAssessmentAttempt[]> {
    const docs = await AssessmentAttemptModel.find({ projectId, pathId, ...(userId ? { userId } : {}) }).sort({ at: 1, attempt: 1 }).limit(5000).lean();
    return docs.map(toAttempt);
  }
}
