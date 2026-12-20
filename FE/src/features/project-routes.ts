// N10 / handover C2: every page about one workspace has the workspace in its path, `/p/:projectId/...`, so the URL is
// the one place that says which workspace is open (the header switcher reads it, links carry it, a reload keeps it).
// Old links with `?projectId=` (or `?project=` on project manager pages) are redirected to the new path, keeping the
// rest of their query and their hash. The architecture itself stays at /workspace/:id.

/** The pages about one workspace: their old path, and their segment under /p/:projectId ('' is the overview). */
export const PROJECT_PAGES = [
  ['/project', ''],
  ['/compare', 'compare'],
  ['/evidence', 'evidence'],
  ['/tasks', 'tasks'],
  ['/insights', 'insights'],
  ['/propose-change', 'propose-change'],
  ['/project-maintainer/component-diagram', 'manage/component-diagram'],
  ['/project-maintainer/architecture-rules', 'manage/architecture-rules'],
  ['/project-maintainer/conformance', 'manage/conformance'],
  ['/project-maintainer/agent-access', 'manage/agent-access'],
  ['/project-maintainer/design-decisions', 'manage/design-decisions'],
] as const;

export type ProjectPage = (typeof PROJECT_PAGES)[number][0];

const SEGMENT = new Map<string, string>(PROJECT_PAGES);
const PAGE_OF_SEGMENT = new Map<string, ProjectPage>(PROJECT_PAGES.map(([page, segment]) => [segment, page]));

type Query = Record<string, string | undefined | null> | URLSearchParams | string;

function queryString(query?: Query): string {
  if (!query) return '';
  const params = typeof query === 'string' ? new URLSearchParams(query.replace(/^\?/, ''))
    : query instanceof URLSearchParams ? new URLSearchParams(query)
      : new URLSearchParams(Object.entries(query).filter((e): e is [string, string] => typeof e[1] === 'string' && e[1] !== ''));
  params.delete('projectId');
  params.delete('project');
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** The link to a page of a workspace: `/p/:id/<page>` with the rest of the query (never a projectId in it). */
export function projectHref(projectId: string, page: ProjectPage = '/project', query?: Query): string {
  const segment = SEGMENT.get(page) ?? '';
  return `/p/${encodeURIComponent(projectId)}${segment ? `/${segment}` : ''}${queryString(query)}`;
}

/** The workspace and the page of a `/p/:id/...` path; null for any other path or an unknown page. */
export function projectPageOf(pathname: string): { projectId: string; page: ProjectPage } | null {
  const match = /^\/p\/([^/]+)(?:\/(.*?))?\/?$/.exec(pathname);
  if (!match) return null;
  const page = PAGE_OF_SEGMENT.get(match[2] ?? '');
  if (!page) return null;
  let projectId: string;
  try { projectId = decodeURIComponent(match[1]); } catch { return null; }
  return projectId ? { projectId, page } : null;
}

/**
 * Where an old link goes: `/compare?projectId=x&view=c4#h` -> `/p/x/compare?view=c4#h`. Null when the path is not a
 * workspace page or the query names no workspace (the page then lets the person choose one, as before).
 */
export function legacyProjectRedirect(pathname: string, search: string, hash = ''): string | null {
  const path = pathname.replace(/\/+$/, '');
  const page = PROJECT_PAGES.find(([p]) => p === path)?.[0];
  if (!page) return null;
  const params = new URLSearchParams(search);
  const projectId = (params.get('projectId') || params.get('project') || '').trim();
  if (!projectId) return null;
  return projectHref(projectId, page, params) + hash;
}
