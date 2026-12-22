import type { Workspace } from './workspace-summary.ts';
import { PROJECT_PAGES, projectHref, projectPageOf } from './project-routes.ts';
import type { ProjectPage } from './project-routes.ts';

// CF-11 / design 07 §5: one control in the header to see which workspace is open, what the account is in it, and to
// move to another one without carrying anything of the first along (MP-1, MP-7).

/** The account's role in a workspace, as the switcher shows it: manager (owner or project manager), member, or viewer. */
export type RoleBadge = 'pm' | 'member' | 'viewer';

export function roleBadge(w: Pick<Workspace, 'role' | 'canMaintain'>): RoleBadge {
  if (w.canMaintain || w.role === 'owner' || w.role === 'project-maintainer') return 'pm';
  return w.role === 'developer-analyst' ? 'member' : 'viewer';
}

/**
 * C3: the workspaces where the account is still a newcomer, that is, has a learning path assigned there that is not
 * finished. The list comes from GET /onboarding/me, which already keeps only published paths of workspaces the account
 * is still a member of; a finished path has no next step. The badge therefore goes once every path there is learnt.
 */
export function newcomerProjects(paths: readonly { projectId: string; nextStep: unknown }[]): Set<string> {
  return new Set(paths.filter(p => p.nextStep != null).map(p => p.projectId));
}

/**
 * Pages about one workspace (N10): `/p/:id/...` (features/project-routes.ts). Their old paths still open without a
 * workspace, to choose one; with `?projectId=` they redirect to the new path. The architecture lives at /workspace/:id.
 */
const oldPageOf = (pathname: string): ProjectPage | undefined => PROJECT_PAGES.find(([page]) => page === pathname)?.[0];

/** The workspace the page shows, from the route (`/p/:id`, `/workspace/:id`, `/learning/:id/…`) or the query; '' when none. */
export function currentProjectId(pathname: string, search: string): string {
  const page = projectPageOf(pathname);
  if (page) return page.projectId;
  const route = /^\/workspace\/(?!sample\/)([^/]+)/.exec(pathname) ?? /^\/learning\/(?:manage\/)?([^/]+)\/[^/]+/.exec(pathname);
  if (route) return decodeURIComponent(route[1]);
  const query = new URLSearchParams(search);
  return query.get('projectId') ?? query.get('project') ?? '';
}

/**
 * Where to go to open another workspace from the current page. The same kind of page for the new workspace when the
 * page is about one workspace, with nothing else of the old one in the link (no snapshot, version, file or filter:
 * MP-7); the new workspace's architecture otherwise.
 */
export function switchTarget(pathname: string, projectId: string): string {
  const id = encodeURIComponent(projectId);
  const page = projectPageOf(pathname)?.page ?? oldPageOf(pathname);
  if (page) return projectHref(projectId, page);
  return `/workspace/${id}`;
}

/**
 * A page of the navigation, for the workspace open now: the same page of that workspace when it is about one
 * (`/compare` -> `/p/:id/compare`, the Architecture Map -> `/workspace/:id`), the page itself otherwise.
 */
export function pageForWorkspace(path: string, projectId: string): string {
  if (!projectId) return path;
  if (path === '/architecture') return `/workspace/${encodeURIComponent(projectId)}`;
  const page = oldPageOf(path);
  return page ? projectHref(projectId, page) : path;
}

/** The pages a navigation link stands for: `/p/:id/compare` belongs to /compare, `/p/:id` to /project. */
export function navPathOf(pathname: string): string {
  return projectPageOf(pathname)?.page ?? pathname;
}

export type SwitcherGroup = { key: string; label: string; items: { id: string; name: string; badge: RoleBadge }[] };

/** Personal workspaces first, then one group per organization (by name); each sorted by name. */
export function groupWorkspaces(workspaces: readonly Workspace[], organizationNames: ReadonlyMap<string, string>, personalLabel: string, unknownOrganization: string): SwitcherGroup[] {
  const groups = new Map<string, SwitcherGroup>();
  for (const w of workspaces) {
    const key = w.organizationId || '';
    const label = key ? organizationNames.get(key) ?? unknownOrganization : personalLabel;
    if (!groups.has(key)) groups.set(key, { key, label, items: [] });
    groups.get(key)!.items.push({ id: w.id, name: w.name, badge: roleBadge(w) });
  }
  for (const g of groups.values()) g.items.sort((a, b) => a.name.localeCompare(b.name));
  return [...groups.values()].sort((a, b) => (a.key === '' ? -1 : b.key === '' ? 1 : a.label.localeCompare(b.label)));
}

/** The last workspace the account opened (to offer it again); only an id, never anything of the workspace. */
export const lastProjectKey = (userId: string) => `archtime.lastProject.${userId}`;
