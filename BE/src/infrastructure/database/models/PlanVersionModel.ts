import mongoose, { type Model, Schema } from "mongoose";
import type { IAssessmentAttempt, IPlanVersion } from "../../../domain/entities/OnboardingPath.js";
import { AssessmentSchema, StepSchema } from "./OnboardingPathModel.js";

/**
 * F1: the published copies of learning paths. A version is written once, when the path is published with new content,
 * and never changed: the code has no update for it. Deleting the path deletes its versions.
 */
export type IPlanVersionDocument = Omit<IPlanVersion, "id">;

const PlanVersionSchema = new Schema<IPlanVersionDocument>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    pathId: { type: String, required: true, ref: "OnboardingPath" },
    version: { type: Number, required: true },
    title: { type: String, required: true },
    description: { type: String, default: "" },
    steps: { type: [StepSchema], default: [] },
    assessment: { type: AssessmentSchema, required: true },
    publishedBy: { type: String, required: true },
    publishedAt: { type: Date, required: true },
  },
  { collection: "plan_versions" },
);

// One version number per path; two publishes racing for the same number cannot both be stored.
PlanVersionSchema.index({ pathId: 1, version: 1 }, { unique: true });

export const PlanVersionModel: Model<IPlanVersionDocument> = mongoose.model<IPlanVersionDocument>("PlanVersion", PlanVersionSchema);

/** F2: every answer to a check question, so mentors can see each person's attempts. */
const AssessmentAttemptSchema = new Schema<IAssessmentAttempt>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    pathId: { type: String, required: true, ref: "OnboardingPath" },
    version: { type: Number, default: null },
    userId: { type: String, required: true, ref: "User" },
    stepId: { type: String, required: true },
    choice: { type: Number, required: true },
    correct: { type: Boolean, required: true },
    attempt: { type: Number, required: true },
    at: { type: Date, required: true },
  },
  { collection: "assessment_attempts" },
);

AssessmentAttemptSchema.index({ pathId: 1, userId: 1, at: 1 });

export const AssessmentAttemptModel: Model<IAssessmentAttempt> = mongoose.model<IAssessmentAttempt>("AssessmentAttempt", AssessmentAttemptSchema);
