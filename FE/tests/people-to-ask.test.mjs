import test from 'node:test';
import assert from 'node:assert/strict';
import { myRoleOf, peopleToAsk } from '../src/features/people-to-ask.ts';

const m = (userId, name, role, status = 'active', email = `${userId}@x.test`) => ({ userId, name, email, role, status });

test('who to ask: the managers who joined, not me, by name, at most four', () => {
  const members = [m('u3', 'Zoe', 'project-maintainer'), m('u1', 'Ann', 'project-maintainer'), m('u2', 'Bob', 'developer-analyst'),
    m('u4', 'Cid', 'project-maintainer', 'invited'), m('me', 'Me', 'project-maintainer'), m('u5', '', 'project-maintainer'),
    m('u6', 'Dan', 'project-maintainer'), m('u7', 'Eve', 'project-maintainer'), m('u1', 'Ann', 'project-maintainer')];
  const { people, more } = peopleToAsk(members, 'me');
  assert.deepEqual(people.map(p => p.name), ['Ann', 'Dan', 'Eve', 'u5@x.test']);
  assert.equal(more, 1);
  assert.deepEqual(peopleToAsk([], 'me'), { people: [], more: 0 });
});

test('my role reads as manager, member or viewer', () => {
  assert.equal(myRoleOf({ role: 'developer-analyst', canMaintain: false }), 'member');
  assert.equal(myRoleOf({ role: 'developer-analyst', canMaintain: true }), 'pm');
  assert.equal(myRoleOf({ role: 'viewer', canMaintain: false }), 'viewer');
});
