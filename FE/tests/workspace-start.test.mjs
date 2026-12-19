import test from 'node:test';
import assert from 'node:assert/strict';
import { keyDecisions, pathOfWorkspace, peopleToAsk, startHref, workspaceTab } from '../src/features/workspace-start.ts';

const opened = (over = {}) => workspaceTab({ c4: false, tab: null, linked: false, access: 'reader', sample: false, ...over });

test('someone who only reads a workspace opens on "Start here"; a project manager opens on the map', () => {
  assert.equal(opened(), 'start');
  assert.equal(opened({ access: 'maintainer' }), 'map');
  // Until the server has said, nothing is drawn only to be swapped away; if it never says, the map opens as before.
  assert.equal(opened({ access: 'unknown' }), 'pending');
  assert.equal(opened({ access: 'failed' }), 'map');
});

test('a link that names a view opens that view for everyone', () => {
  assert.equal(opened({ c4: true }), 'c4');
  assert.equal(opened({ tab: 'map' }), 'map');
  assert.equal(opened({ access: 'maintainer', tab: 'start' }), 'start');
  assert.equal(opened({ linked: true }), 'map');
  // Samples have no "Start here".
  assert.equal(opened({ sample: true }), 'map');
});

test('"Start here" has an address of its own', () => {
  assert.equal(startHref('p 1'), '/workspace/p%201?tab=start');
});

test('the people to ask are the project managers, then the owner, each once; members are left out', () => {
  const people = peopleToAsk([
    { userId: 'o', name: 'Olga', role: 'owner' },
    { userId: 'm', name: 'Minh', role: 'developer-analyst' },
    { userId: 'b', name: 'Bao', role: 'project-maintainer' },
    { userId: 'a', name: 'An', role: 'project-maintainer' },
    { userId: 'a', name: 'An', role: 'owner' },
  ]);
  assert.deepEqual(people.map(p => p.name), ['An', 'Bao', 'Olga']);
});

test('the decisions to read first are the accepted ones, newest first', () => {
  const list = [
    { id: '1', number: 1, title: 'Use MongoDB', status: 'Accepted' },
    { id: '2', number: 2, title: 'Queue mining', status: 'Proposed' },
    { id: '3', number: 3, title: 'Clean Architecture', status: 'accepted' },
    { id: '4', number: 4, title: '  ', status: 'Accepted' },
  ];
  assert.deepEqual(keyDecisions(list).map(d => d.id), ['3', '1']);
  assert.deepEqual(keyDecisions(list, 1).map(d => d.id), ['3']);
});

test('the path shown is the open one of this workspace touched last, else its latest finished one', () => {
  const path = (pathId, projectId, nextStep, lastActivityAt) => ({ pathId, projectId, nextStep, lastActivityAt });
  const paths = [
    path('a', 'p1', null, '2026-12-10'),
    path('b', 'p1', { id: 's' }, '2026-12-01'),
    path('c', 'p1', { id: 's' }, '2026-12-05'),
    path('d', 'p2', { id: 's' }, '2026-12-18'),
  ];
  assert.equal(pathOfWorkspace(paths, 'p1').pathId, 'c');
  assert.equal(pathOfWorkspace([paths[0]], 'p1').pathId, 'a');
  assert.equal(pathOfWorkspace(paths, 'p3'), null);
});
