import mongoose, { type Model, Schema } from "mongoose";

/**
 * The files one commit of a workspace changed, recorded whenever its history is read (scan, mine, automatic check), for
 * every commit of the history and not only the mined ones. The onboarding hotspots count changes from these records, so
 * they no longer need the clone, which a restart of the server can remove.
 */
export interface ICommitChange {
  projectId: string;
  /** Full hash. */
  hash: string;
  /** Full hashes of the parents, first parent first; two or more for a merge. */
  parents: string[];
  /** Committer date: the date `git log --since/--until` filters on. */
  date: Date;
  /** Paths changed against the first parent (renames as delete plus add); empty for a merge. */
  files: string[];
  /** True when the commit changed more files than are kept. */
  filesTruncated?: boolean;
}

const CommitChangeSchema = new Schema<ICommitChange>(
  {
    projectId: { type: String, required: true, ref: "Project" },
    hash: { type: String, required: true },
    parents: { type: [String], default: [] },
    date: { type: Date, required: true },
    files: { type: [String], default: [] },
    filesTruncated: { type: Boolean, default: undefined },
  },
  { timestamps: false, versionKey: false },
);

CommitChangeSchema.index({ projectId: 1, hash: 1 }, { unique: true });

export const CommitChangeModel: Model<ICommitChange> = mongoose.model<ICommitChange>("CommitChange", CommitChangeSchema);
