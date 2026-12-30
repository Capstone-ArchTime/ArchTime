import { ApiError } from '@/api/client';
import { hx } from '@/features/helper-messages';
import type { ProjectSummary } from '@/features/project-data';

/** What to tell a project manager whose request failed: a 403 means they no longer maintain that workspace. */
export function describeAccessError(error: unknown, fallback: string) {
  if (error instanceof ApiError && error.status === 403) return hx('notMaintainer');
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The workspace a page opens first: the one in the link when it is listed, else the first the account maintains, else the first. */
export function pickWorkspace(projects: readonly ProjectSummary[], requested?: string | null, managed?: ReadonlySet<string>) {
  return projects.find(p => p.id === requested)?.id ?? projects.find(p => managed?.has(p.id))?.id ?? projects[0]?.id ?? '';
}
