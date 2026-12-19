import type { Workspace } from './workspace-summary.ts';

// Which dashboard an account gets. The "create, scan, mine" start is for whoever sets workspaces up; someone invited into
// an organization or a workspace has nothing to set up, and is shown where they stand and how to catch up instead.

export type DashboardView =
  /** No workspace yet, but in an organization (or invited to one): a workspace comes from its owners and project managers. */
  | { kind: 'joined'; organizations: { id: string; name: string }[]; invitations: number }
  /** No workspace and no organization: the start for someone setting up their own. */
  | { kind: 'first-steps' }
  /** Workspaces, none of which the account maintains: reading and learning, not mining. */
  | { kind: 'member' }
  /** Maintains at least one workspace: the mining figures and recent runs matter. */
  | { kind: 'maintainer' };

export function dashboardView(
  workspaces: readonly Pick<Workspace, 'canMaintain'>[],
  organizations: readonly { id: string; name: string }[],
  invitations: number,
): DashboardView {
  if (workspaces.length) return workspaces.some(w => w.canMaintain) ? { kind: 'maintainer' } : { kind: 'member' };
  if (organizations.length || invitations > 0) {
    return { kind: 'joined', organizations: [...organizations].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => ({ id, name })), invitations };
  }
  return { kind: 'first-steps' };
}

/** The workspace a newcomer should open first: the most recent one with a mined history, else the most recent one. */
export function firstToOpen<W extends Pick<Workspace, 'id' | 'status'>>(workspaces: readonly W[]): W | null {
  return workspaces.find(w => w.status === 'COMPLETED' || w.status === 'PARTIAL') ?? workspaces[0] ?? null;
}
