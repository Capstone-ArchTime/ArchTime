import test from 'node:test';
import assert from 'node:assert/strict';
import { personName } from '../src/features/person-name.ts';

test('an account reads as its name, then its e-mail, then its id when nobody in the workspace has it', () => {
  const people = [{ userId: 'u1', name: 'An Nguyen', email: 'an@x.test' }, { userId: 'u2', name: ' ', email: 'b@x.test' }];
  assert.equal(personName('u1', people), 'An Nguyen');
  assert.equal(personName('u2', people), 'b@x.test');
  assert.equal(personName('left', people), 'left');
  assert.equal(personName('u1', null), 'u1');
  assert.equal(personName(undefined, people), '');
});
