// CF-11 / design 07 §5: the workspace switcher in the header.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentProjectId, groupWorkspaces, newcomerProjects, roleBadge, switchTarget } from '../src/features/project-switcher.ts';

test('the open workspace comes from the route or the query', () => {
  assert.equal(currentProjectId('/workspace/p1', ''), 'p1');
  assert.equal(currentProjectId('/workspace/sample/demo', ''), '', 'a sample is not a workspace');
  assert.equal(currentProjectId('/learning/p2/path9', ''), 'p2');
  assert.equal(currentProjectId('/learning/manage/p3/new', ''), 'p3');
  assert.equal(currentProjectId('/compare', '?projectId=p4&from=a&to=b'), 'p4');
  assert.equal(currentProjectId('/project-maintainer/team', '?project=p5'), 'p5');
  assert.equal(currentProjectId('/dashboard', ''), '');
});

test('switching keeps the kind of page and drops everything of the old workspace (MP-7)', () => {
  assert.equal(switchTarget('/workspace/p1', 'p2'), '/workspace/p2');
  assert.equal(switchTarget('/compare', 'p2'), '/p/p2/compare', 'no from/to of the old workspace');
  assert.equal(switchTarget('/p/p1/compare', 'p2'), '/p/p2/compare');
  assert.equal(switchTarget('/evidence', 'a b'), '/p/a%20b/evidence');
  assert.equal(switchTarget('/project-maintainer/component-diagram', 'p2'), '/p/p2/manage/component-diagram');
  assert.equal(switchTarget('/project-maintainer/team', 'p2'), '/workspace/p2', 'team spans every managed workspace');
  assert.equal(switchTarget('/learning/p1/path', 'p2'), '/workspace/p2', 'a learning path belongs to its workspace');
  assert.equal(switchTarget('/organizations', 'p2'), '/workspace/p2');
  assert.equal(switchTarget('/architecture', 'p2'), '/workspace/p2');
});

test('role badges: PM for owners and maintainers, Member, Viewer', () => {
  assert.equal(roleBadge({ role: 'owner', canMaintain: true }), 'pm');
  assert.equal(roleBadge({ role: 'project-maintainer', canMaintain: false }), 'pm');
  assert.equal(roleBadge({ role: 'developer-analyst', canMaintain: false }), 'member');
  assert.equal(roleBadge({ role: 'developer-analyst', canMaintain: true }), 'pm', 'an organization owner maintains every workspace');
  assert.equal(roleBadge({ role: 'viewer', canMaintain: false }), 'viewer');
});

test('workspaces are grouped: personal first, then organizations by name', () => {
  const w = (id, name, organizationId, role) => ({ id, name, organizationId, role, canMaintain: false });
  const groups = groupWorkspaces([w('b', 'Beta', 'o2', 'developer-analyst'), w('a', 'Alpha', '', 'owner'), w('c', 'Core', 'o1', 'project-maintainer'), w('z', 'Zed', 'o9', 'viewer')],
    new Map([['o1', 'Zeta Corp'], ['o2', 'Acme']]), 'Personal', 'Organization');
  assert.deepEqual(groups.map(g => g.label), ['Personal', 'Acme', 'Organization', 'Zeta Corp']);
  assert.deepEqual(groups[0].items, [{ id: 'a', name: 'Alpha', badge: 'pm' }]);
  assert.deepEqual(groups[1].items, [{ id: 'b', name: 'Beta', badge: 'member' }]);
  assert.equal(groups[2].items[0].badge, 'viewer');
});

// C3: the "Newcomer" badge shows where a published learning path assigned to the account is not finished. GET
// /onboarding/me already drops drafts and workspaces the account left; a finished path has no next step.
test("the newcomer badge marks workspaces with an unfinished learning path, and goes once every path there is finished", () => {
  const path = (projectId, nextStep) => ({ projectId, nextStep });
  const next = { id: "s2", title: "Read Billing", kind: "component", index: 1 };
  assert.deepEqual([...newcomerProjects([path("p1", next), path("p2", null), path("p3", next), path("p3", null)])].sort(), ["p1", "p3"],
    "p2 is finished; p3 still has one unfinished path");
  assert.deepEqual([...newcomerProjects([path("p1", null), path("p1", null)])], [], "every path learnt: no badge");
  assert.deepEqual([...newcomerProjects([])], [], "no assigned path: no badge");
});
