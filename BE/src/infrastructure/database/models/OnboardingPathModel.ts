import mongoose, { type Model, Schema } from "mongoose";
import { MATERIAL_TYPES, ONBOARDING_PATH_STATUSES, ONBOARDING_STEP_KINDS, REVEAL_ANSWERS, type IOnboardingPath } from "../../../domain/entities/OnboardingPath.js";

export type IOnboardingPathDocument = Omit<IOnboardingPath, "id">;

const RevisionSchema = new Schema(
  {
    commit: { type: String, default: null },
    snapshotId: { type: String, default: null },
    workspaceRevision: { type: Number, default: null },
    pinnedAt: { type: Date, required: true },
    // What the step's own component or decision looked like when it was pinned; missing on older steps.
    fingerprint: { type: String },
  },
  { _id: false },
);

const QuestionSchema = new Schema(
  {
    prompt: { type: String, required: true },
    options: { type: [String], required: true },
    correctIndex: { type: Number, required: true },
    explanation: { type: String, default: "" },
  },
  { _id: false },
);

export const StepSchema = new Schema(
  {
    id: { type: String, required: true },
    kind: { type: String, enum: ONBOARDING_STEP_KINDS, required: true },
    title: { type: String, required: true },
    body: { type: String, default: "" },
    tour: { type: new Schema({
      snapshotId: String, level: String, container: String, type: String, id: String, label: String, signature: String,
    }, { _id: false }), default: undefined },
    componentId: { type: String },
    adrId: { type: String },
    commitTitle: { type: String },
    question: { type: QuestionSchema, default: undefined },
    material: { type: new Schema({
      source: String, url: String, fileId: String, name: String, type: { type: String, enum: MATERIAL_TYPES }, size: Number,
    }, { _id: false }), default: undefined },
    revision: { type: RevisionSchema, required: true },
  },
  { _id: false },
);

// F2: how the questions are scored. Paths saved before it have none, which means the defaults (DEFAULT_ASSESSMENT).
export const AssessmentSchema = new Schema(
  {
    passingScore: { type: Number, default: null },
    maxAttempts: { type: Number, default: null },
    revealAnswers: { type: String, enum: REVEAL_ANSWERS, default: "after_correct" },
  },
  { _id: false },
);

const OnboardingPathSchema = new Schema<IOnboardingPathDocument>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "" },
    status: { type: String, enum: ONBOARDING_PATH_STATUSES, default: "draft" },
    steps: { type: [StepSchema], default: [] },
    assessment: { type: AssessmentSchema, default: undefined },
    autoAssign: { type: Boolean, default: false },
    // F1: the latest plan version; null until first published.
    publishedVersion: { type: Number, default: null },
    revision: { type: Number, default: 1 },
    createdBy: { type: String, required: true },
    updatedBy: { type: String, required: true },
    alertedSteps: { type: [String], default: undefined },
  },
  { timestamps: true },
);

// "The paths of this workspace, latest edit first" is the list the mentors' page asks for.
OnboardingPathSchema.index({ projectId: 1, updatedAt: -1 });

export const OnboardingPathModel: Model<IOnboardingPathDocument> = mongoose.model<IOnboardingPathDocument>(
  "OnboardingPath",
  OnboardingPathSchema,
);
