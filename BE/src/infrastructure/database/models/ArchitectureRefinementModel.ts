import mongoose, { type Model, Schema } from "mongoose";
import type { MappingComponent } from "../../../domain/architecture/buildView.js";
import type { RefineReceipt } from "../../../domain/architecture/llm/types.js";
import { REFINEMENT_STATUSES, type RefinementStatus } from "../../../domain/architecture/refinement.js";

/** An AI refinement and what became of it (domain/architecture/refinement.ts). The stored components are ArchitectureMapping's. */
export interface IArchitectureRefinement {
  projectId: string;
  snapshotId: string;
  status: RefinementStatus;
  /** The graph the files were grouped from: mined again into another one, the proposal no longer fits. */
  graphHash: string;
  algorithmVersion: string;
  /** When the components it was proposed against were saved: anything saved since would be lost without anybody having seen it. */
  basedOn: Date;
  options: { minComponents: number; maxComponents: number };
  receipt: RefineReceipt;
  /** The proposal, and the grouping the model was given; only when the answer passed verification. */
  components?: MappingComponent[];
  initial?: { id: string; name: string; memberIds: string[] }[];
  createdBy?: string;
  jobId?: string;
  decidedBy?: string | null;
  decidedAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const ArchitectureRefinementSchema = new Schema<IArchitectureRefinement>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    snapshotId: { type: String, required: true, ref: "Snapshot" },
    status: { type: String, enum: [...REFINEMENT_STATUSES], required: true },
    graphHash: { type: String, required: true },
    algorithmVersion: { type: String, required: true },
    basedOn: { type: Date, required: true },
    options: { minComponents: Number, maxComponents: Number },
    receipt: { type: Schema.Types.Mixed, required: true },
    components: { type: Schema.Types.Mixed },
    initial: { type: Schema.Types.Mixed },
    createdBy: { type: String, ref: "User" },
    jobId: { type: String, ref: "MiningJob" },
    decidedBy: { type: String, ref: "User", default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "architecture_refinements" },
);
ArchitectureRefinementSchema.index({ projectId: 1, snapshotId: 1, createdAt: -1 });

export const ArchitectureRefinementModel: Model<IArchitectureRefinement> = mongoose.model<IArchitectureRefinement>("ArchitectureRefinement", ArchitectureRefinementSchema);
