// P2 of the newcomer review: a workspace's overview says who to ask (its project managers, who also write the
// learning paths, so they are the mentors) and what the account itself may do there.

import { roleBadge } from './project-switcher.ts';
import type { RoleBadge } from './project-switcher.ts';

export type Person = { userId: string; name: string; email: string };
type Member = { userId: string; name: string; email: string; role: string; status: string };

/** At most `limit` people who manage the workspace and have joined, the account itself left out; by name. */
export function peopleToAsk(members: readonly Member[], me: string | undefined, limit = 4): { people: Person[]; more: number } {
  const managers = members
    .filter(m => m.role === 'project-maintainer' && m.status === 'active' && m.userId !== me)
    .map(m => ({ userId: m.userId, name: m.name || m.email, email: m.email }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const unique = managers.filter((p, i) => managers.findIndex(q => q.userId === p.userId) === i);
  return { people: unique.slice(0, limit), more: Math.max(0, unique.length - limit) };
}

/** What the account may do in the workspace, in one line, by its badge. */
export function myRoleOf(w: { role: string; canMaintain: boolean }): RoleBadge {
  return roleBadge(w);
}
