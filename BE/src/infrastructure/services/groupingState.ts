import mongoose from "mongoose";
import { staleReasons, type SnapshotGraph } from "../../domain/architecture/buildView.js";
import type { Staleness } from "../../domain/architecture/payloads.js";
import { groupingAlgorithm } from "../../config/method.js";
import { ArchitectureVersionModel } from "../database/models/ArchitectureReviewModels.js";

/**
 * Whether a stored grouping may no longer fit its snapshot, and who confirmed it: one rule for the Architecture Map, the
 * evidence page, Compare and the component view (C3). A manager's confirmation holds while the grouping was not written
 * again and the graph is the one it was made for: a newer grouping algorithm does not undo it, a changed graph does.
 */
export async function groupingState(projectId: string, snapshotId: string, mapping: any, graph: SnapshotGraph): Promise<{ staleness: Staleness; confirmed: { by: string; at: string } | null }> {
  const reasons = staleReasons(mapping, graph, groupingAlgorithm());
  const unconfirmed = { staleness: reasons.length ? { stale: true, staleReasons: reasons } : { stale: false }, confirmed: null };
  const savedAt = mapping.updatedAt ?? mapping.createdAt;
  // Without a database (unit tests, scripts) there is no confirmation to read.
  if (mongoose.connection.readyState !== 1 || !savedAt || reasons.includes("graph-changed")) return unconfirmed;
  const version = await ArchitectureVersionModel.findOne({ projectId, snapshotId, confirmedBy: { $ne: null } }).lean();
  if (!version?.confirmedBy || !version.confirmedAt || new Date(version.confirmedAt) < new Date(savedAt)) return unconfirmed;
  return { staleness: { stale: false }, confirmed: { by: version.confirmedBy, at: new Date(version.confirmedAt).toISOString() } };
}
