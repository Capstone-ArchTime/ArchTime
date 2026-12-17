import type { LatestCommitLookup } from "../../domain/interfaces/ILatestCommit.js";
import { defaultSnapshot } from "./snapshotPolicy.js";

/**
 * The commit a confirmation fixes as its baseline: the snapshot the pages show by default (snapshotPolicy.ts, Q-30), the
 * newest mined commit of the default branch, so a confirmed map is not pinned to a feature branch.
 */
export const latestMinedCommit: LatestCommitLookup = async (projectId) => {
  const snap = await defaultSnapshot<{ hash?: string }>(projectId, "hash");
  return snap?.hash ?? null;
};
