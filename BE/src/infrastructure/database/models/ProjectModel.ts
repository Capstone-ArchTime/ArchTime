import mongoose, { type Document, type Model, Schema } from "mongoose";
import { ProjectStatus, RepoVisibility, type IProject } from "../../../domain/entities/Project.js";
import type { SealedSecret } from "../../llm/secrets.js";

export interface IProjectDocument extends Omit<IProject, "id">, Document {
  tokenSecret?: Omit<SealedSecret, "last4">;
  watchedHeads?: string[];
}

const ProjectSchema = new Schema<IProjectDocument>(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    repoUrl: { type: String, required: true, trim: true },
    visibility: {
      type: String,
      enum: Object.values(RepoVisibility),
      required: true,
    },
    // Personal access token of a private repository, AES-256-GCM (see infrastructure/llm/secrets.ts). Never selected
    // unless asked for; only MongoProjectRepository.resolveToken reads it, to clone.
    tokenSecret: {
      type: new Schema({ ciphertext: String, iv: String, tag: String }, { _id: false }),
      select: false,
    },
    // Plain-text token saved before RF-17. Read only to encrypt it (MongoProjectRepository.encryptLegacyTokens).
    token: { type: String, select: false },
    status: {
      type: String,
      enum: Object.values(ProjectStatus),
      default: ProjectStatus.PENDING,
    },
    history: {
      type: new Schema(
        {
          totalCommits: { type: Number, default: 0 },
          firstCommitDate: { type: Date },
          lastCommitDate: { type: Date },
          monthly: [{ _id: false, month: String, commits: Number }],
          scannedAt: { type: Date },
        },
        { _id: false },
      ),
    },
    /** The tips of the history at the last automatic check, to tell commits that arrived late (domain/mining/miningPlan.ts). */
    watchedHeads: { type: [String], default: undefined, select: false },
    /** CF-04: what ArchTime can show for this repository, read at scan time (domain/mining/suitability.ts). */
    suitability: { type: Schema.Types.Mixed },
    /** The repository at a glance, read at scan time (domain/mining/repositoryOverview.ts). */
    overview: { type: Schema.Types.Mixed },
    /** Q-30: the default branch and its tip when mining last read them (domain/mining/timeline.ts). */
    timeline: {
      type: new Schema({ branch: { type: String }, head: { type: String }, readAt: { type: Date } }, { _id: false }),
      default: undefined,
    },
    userId: { type: String, required: true, ref: "User" },
    createdBy: { type: String, ref: "User" },
    organizationId: { type: String, ref: "Organization", index: true },
    credentialId: { type: String, ref: "OrganizationCredential", index: true },
    viewerAccess: {
      publicRead: { type: Boolean, default: true },
      allowChat: { type: Boolean, default: false },
      dailyLimit: { type: Number, default: 10, min: 1 },
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret: any) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        delete ret.token;
        delete ret.tokenSecret;
      },
    },
  },
);

export const ProjectModel: Model<IProjectDocument> = mongoose.model<IProjectDocument>(
  "Project",
  ProjectSchema,
);
