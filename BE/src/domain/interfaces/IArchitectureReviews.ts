import type { ArchitectureVersion } from "../architecture/versions.js";

/** A manager's decision on one detected change between two snapshots. */
export interface ChangeReview {
  changeKey: string;
  status: string;
  note: string;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  /**
   * True when either snapshot was grouped again since the decision (its components may hold other files now, or have
   * other names), false when both groupings are the ones decided on, null for a decision saved before groupings were
   * recorded with it.
   */
  stale: boolean | null;
}

/** CF-07: releases and milestones with the managers' confirmations, and their decisions on detected changes. */
export interface IArchitectureReviews {
  versions(projectId: string): Promise<ArchitectureVersion[]>;
  setVersion(projectId: string, input: { snapshotId: unknown; milestone?: unknown; confirmed?: unknown; note?: unknown }, userId: string): Promise<ArchitectureVersion>;
  reviews(projectId: string, before: unknown, after: unknown): Promise<ChangeReview[]>;
  review(projectId: string, input: { before: unknown; after: unknown; changeKey: unknown; status: unknown; note?: unknown }, userId: string): Promise<ChangeReview>;
}
