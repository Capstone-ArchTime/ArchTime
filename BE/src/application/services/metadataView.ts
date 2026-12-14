/**
 * What someone with only the `metadata` action of a project may see (design 04 §2.1: name, status, mining progress), for
 * an Organization Admin without a project role or a System Administrator (review C-07). Allowlists, so a field added to a
 * project or a job later stays hidden until it is added here on purpose. The owner stays visible (so a System
 * Administrator knows whom to contact); the member count does not (Product Owner decision on C-07).
 */
const PROJECT_FIELDS = [
  "id", "name", "status", "visibility", "organizationId", "userId", "createdBy", "createdAt", "updatedAt",
  "userRole", "isOwner", "isMaintainer",
] as const;
const JOB_FIELDS = ["id", "_id", "status", "progress", "processedCommits", "totalCommits", "createdAt", "startedAt", "finishedAt", "completedAt", "updatedAt"] as const;

function pick<T extends string>(source: unknown, fields: readonly T[]): Record<string, unknown> | null {
  if (!source || typeof source !== "object") return null;
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const value = (source as Record<string, unknown>)[field];
    if (value !== undefined) out[field] = value;
  }
  return out;
}

export function projectMetadataView(project: unknown): Record<string, unknown> | null {
  return pick(project, PROJECT_FIELDS);
}

/** The mining overview reduced to progress: no repository history, commit months, job targets or errors. */
export function miningOverviewMetadataView(overview: {
  project?: unknown; mined?: { count?: unknown }; remaining?: unknown; activeJob?: unknown; lastJob?: unknown;
}): Record<string, unknown> {
  return {
    project: overview.project ?? null,
    mined: { count: overview.mined?.count ?? 0 },
    remaining: overview.remaining ?? null,
    activeJob: pick(overview.activeJob, JOB_FIELDS),
    lastJob: pick(overview.lastJob, JOB_FIELDS),
  };
}
