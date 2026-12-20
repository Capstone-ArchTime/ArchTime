import { useEffect } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { projectHref } from './project-routes';
import type { ProjectPage } from './project-routes';

/**
 * N10: the workspace a page is about: `/p/:projectId` first, then an old `?projectId=` / `?project=` (pages opened
 * without one let the person choose). Null when none is named.
 */
export function useProjectParam(): string | null {
  const { projectId } = useParams();
  const [params] = useSearchParams();
  return projectId || params.get('projectId') || params.get('project') || null;
}

/** Opens the same page for another workspace: the URL changes, so nothing of the previous one stays (MP-1, MP-7). */
export function useOpenProject(page: ProjectPage): (projectId: string) => void {
  const navigate = useNavigate();
  return projectId => navigate(projectHref(projectId, page));
}

/** Location state set when the workspace in the link could not be shown and another one was opened instead. */
export type MissingWorkspaceState = { missingWorkspace: string };

/**
 * Keeps the URL on the workspace the page really shows. When the link names one the page cannot show (not open to the
 * account, or nothing of it here) and the page fell back to another, the URL moves to that one, so the header switcher
 * and the content agree, and the page can say why (see `missingWorkspaceOf`).
 */
export function useSettledProject(page: ProjectPage, shown: string | null | undefined, ready: boolean) {
  const { projectId } = useParams();
  const navigate = useNavigate();
  useEffect(() => {
    if (!ready || !shown || !projectId || shown === projectId) return;
    navigate(projectHref(shown, page), { replace: true, state: { missingWorkspace: projectId } satisfies MissingWorkspaceState });
  }, [ready, shown, projectId, page, navigate]);
}

/** The workspace a link named that could not be shown, when the page was opened in its place. */
export function useMissingWorkspace(): string | null {
  const { state } = useLocation();
  const missing = (state as Partial<MissingWorkspaceState> | null)?.missingWorkspace;
  return typeof missing === 'string' && missing ? missing : null;
}
