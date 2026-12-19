import test from 'node:test';
import assert from 'node:assert/strict';
import { dashboardView, firstToOpen } from '../src/features/dashboard-view.ts';

const org = (id, name) => ({ id, name, myRole: 'member' });

test('someone who maintains a workspace keeps the mining dashboard', () => {
  assert.deepEqual(dashboardView([{ canMaintain: false }, { canMaintain: true }], [], 0), { kind: 'maintainer' });
});

test('someone who only reads their workspaces gets the catching-up dashboard, not the mining figures', () => {
  assert.deepEqual(dashboardView([{ canMaintain: false }, { canMaintain: false }], [org('o1', 'Acme')], 0), { kind: 'member' });
});

test('invited into an organization but given no workspace yet: told to wait, not to create and mine one', () => {
  assert.deepEqual(dashboardView([], [org('o2', 'Beta'), org('o1', 'Acme')], 0),
    { kind: 'joined', organizations: [{ id: 'o1', name: 'Acme' }, { id: 'o2', name: 'Beta' }], invitations: 0 });
  assert.deepEqual(dashboardView([], [], 2), { kind: 'joined', organizations: [], invitations: 2 });
});

test('no workspace and no organization: the start for setting up your own', () => {
  assert.deepEqual(dashboardView([], [], 0), { kind: 'first-steps' });
});

test('the workspace to open first is the most recent one with a mined history', () => {
  const list = [{ id: 'a', status: 'PENDING' }, { id: 'b', status: 'PARTIAL' }, { id: 'c', status: 'COMPLETED' }];
  assert.equal(firstToOpen(list).id, 'b');
  assert.equal(firstToOpen([{ id: 'a', status: 'PENDING' }]).id, 'a');
  assert.equal(firstToOpen([]), null);
});
