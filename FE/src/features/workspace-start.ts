// The "Start here" tab of a workspace, and which view a workspace opens on. Someone who only reads a workspace opens on
// "Start here" (the big picture, the reading order, where the code changes often, the decisions, who to ask); a project
// manager opens on the map, as before. Any link that names a view (a C4 level, a focused component, a snapshot, a source)
// opens that view for everyone.

/** What the account may do in the workspace, once the server has said: unknown while it is asked, failed if it never answered. */
export type WorkspaceAccess = 'maintainer' | 'reader' | 'unknown' | 'failed';
export type WorkspaceTab = 'start' | 'map' | 'c4' | 'pending';

/**
 * `linked`: the address names a view of the map (a focused or detailed component, a route, a snapshot or a source), so the
 * link asks for the map itself.
 */
export function workspaceTab(input: { c4: boolean; tab: string | null; linked: boolean; access: WorkspaceAccess; sample: boolean }): WorkspaceTab {
  if (input.c4) return 'c4';
  if (input.sample) return 'map';
  if (input.tab === 'start') return 'start';
  if (input.tab === 'map' || input.linked) return 'map';
  if (input.access === 'reader') return 'start';
  // Not known yet: wait rather than draw the map and swap it away a moment later.
  if (input.access === 'unknown') return 'pending';
  return 'map';
}

/** The "Start here" tab of a workspace: where an invitation, the dashboard and the switcher send a newcomer. */
export const startHref = (projectId: string) => `/workspace/${encodeURIComponent(projectId)}?tab=start`;

type Member = { userId: string; name: string; role: string };
/** Who a newcomer can ask about the workspace: its project managers, then its owner; each person once. */
export function peopleToAsk<M extends Member>(members: readonly M[]): M[] {
  const rank = (role: string) => (role === 'project-maintainer' ? 0 : role === 'owner' ? 1 : 2);
  const seen = new Set<string>();
  return [...members]
    .filter(m => rank(m.role) < 2)
    .sort((a, b) => rank(a.role) - rank(b.role) || a.name.localeCompare(b.name))
    .filter(m => (seen.has(m.userId) ? false : (seen.add(m.userId), true)));
}

type Decision = { id: string; number: number; title: string; status: string };
/** The decisions worth reading first: accepted ones, newest (highest number) first. */
export function keyDecisions<D extends Decision>(decisions: readonly D[], limit = 3): D[] {
  return decisions
    .filter(d => d.status.toLowerCase() === 'accepted' && d.title.trim())
    .sort((a, b) => b.number - a.number)
    .slice(0, limit);
}

type Path = { projectId: string; nextStep: unknown; lastActivityAt: string };
/** The learning path of this workspace to show: one still open (the most recently touched), else the latest finished one. */
export function pathOfWorkspace<P extends Path>(paths: readonly P[], projectId: string): P | null {
  const here = paths.filter(p => p.projectId === projectId);
  const recent = (a: P, b: P) => (Date.parse(b.lastActivityAt) || 0) - (Date.parse(a.lastActivityAt) || 0);
  return [...here.filter(p => p.nextStep)].sort(recent)[0] ?? [...here].sort(recent)[0] ?? null;
}
