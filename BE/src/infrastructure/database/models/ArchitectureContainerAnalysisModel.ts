import mongoose, { Schema } from "mongoose";

// C4 container analyses (C2), one per project, snapshot and analysis version (design C4-F03). Only what was derived is
// kept: the view, the evidence pointers (file, line, a short code excerpt; never a file's content, a manifest or an
// environment value) and which container each source file belongs to. Valid while the snapshot's full hash and graph
// hash are the ones it was computed for. No other collection is changed by it.
const ArchitectureContainerAnalysisSchema = new Schema(
  {
    projectId: { type: String, required: true },
    snapshotId: { type: String, required: true },
    analysisVersion: { type: String, required: true },
    fullHash: { type: String, required: true },
    graphHash: { type: String, default: null },
    status: { type: String, enum: ["ready", "degraded", "empty"], required: true },
    reason: { type: String, default: null },
    view: { type: Schema.Types.Mixed, required: true },
    /** [relationshipId, evidence[]] pairs (relationship ids are not used as keys: they come from folder names). */
    evidence: { type: Schema.Types.Mixed, default: [] },
    /** [relationshipId, items found] of evidence lists shortened so the record fits (MongoDB stores 16 MB at most). */
    evidenceTruncated: { type: Schema.Types.Mixed, default: [] },
    /** [owner, files[]] pairs: a container id, or "none:test" / "none:tooling" / "none:library" / "none:unassigned". */
    owners: { type: Schema.Types.Mixed, default: [] },
    /** [container, files[]] pairs: files of shared libraries each container runs (C3 counts them, never draws them). */
    shared: { type: Schema.Types.Mixed, default: [] },
    /** [path, lines, [target, line, typeOnly 0|1][]] of every file a container owns or runs: what C3 projects from. */
    files: { type: Schema.Types.Mixed, default: [] },
    /** [container, [method, path, file, line, handler | null, offset | null, repeated][]] pairs: the routes each server declares (C3 interfaces). */
    routes: { type: Schema.Types.Mixed, default: [] },
    /** [relationship, [file, line, shared 0|1, method, path, routeFile, routeLine, calls][]] pairs: matched HTTP calls
     * counted over all the evidence before it is shortened (C3 interfaces). */
    calls: { type: Schema.Types.Mixed, default: null },
    stats: { type: Schema.Types.Mixed, default: {} },
    durationMs: { type: Number, default: 0 },
    computedAt: { type: Date, required: true },
  },
  { collection: "architecture_container_analyses", minimize: false },
);
ArchitectureContainerAnalysisSchema.index({ projectId: 1, snapshotId: 1, analysisVersion: 1 }, { unique: true });

export const ArchitectureContainerAnalysisModel = mongoose.model("ArchitectureContainerAnalysis", ArchitectureContainerAnalysisSchema);
