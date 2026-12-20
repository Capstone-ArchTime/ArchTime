import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyProjectRedirect, projectHref, projectPageOf } from '../src/features/project-routes.ts';
import { currentProjectId, switchTarget } from '../src/features/project-switcher.ts';

test('N10: workspace pages live under /p/:id, without the projectId in the query', () => {
  assert.equal(projectHref('abc'), '/p/abc');
  assert.equal(projectHref('abc', '/compare', { view: 'c4', target: 'snap', container: '', projectId: 'other' }), '/p/abc/compare?view=c4&target=snap');
  assert.equal(projectHref('a b/c', '/evidence', 'projectId=x&commit=123'), '/p/a%20b%2Fc/evidence?commit=123');
  assert.equal(projectHref('abc', '/project-maintainer/conformance', new URLSearchParams('project=abc&snapshotId=s1')), '/p/abc/manage/conformance?snapshotId=s1');
});

test('N10: a /p/ path says which workspace and which page; anything else is not one', () => {
  assert.deepEqual(projectPageOf('/p/abc'), { projectId: 'abc', page: '/project' });
  assert.deepEqual(projectPageOf('/p/abc/'), { projectId: 'abc', page: '/project' });
  assert.deepEqual(projectPageOf('/p/a%20b/manage/design-decisions'), { projectId: 'a b', page: '/project-maintainer/design-decisions' });
  assert.equal(projectPageOf('/p/abc/unknown'), null);
  assert.equal(projectPageOf('/compare'), null);
  assert.equal(projectPageOf('/p/%E0%A4%A/compare'), null, 'a broken escape is not a workspace');
});

test('N10: old links with ?projectId= (or ?project=) move to the path, keeping the rest and the hash', () => {
  assert.equal(legacyProjectRedirect('/compare', '?projectId=x&view=timeline', '#c'), '/p/x/compare?view=timeline#c');
  assert.equal(legacyProjectRedirect('/project', '?projectId=x'), '/p/x');
  assert.equal(legacyProjectRedirect('/project-maintainer/conformance', '?project=x&snapshotId=s'), '/p/x/manage/conformance?snapshotId=s');
  assert.equal(legacyProjectRedirect('/insights', '?projectId=x&q=How%20does%20it%20work'), '/p/x/insights?q=How+does+it+work');
  assert.equal(legacyProjectRedirect('/compare', ''), null, 'no workspace named: the page lets the person choose');
  assert.equal(legacyProjectRedirect('/dashboard', '?projectId=x'), null);
  assert.equal(legacyProjectRedirect('/project-maintainer/team', '?project=x'), null, 'team spans every managed workspace');
});

test('N10: the switcher reads the workspace from the path and moves to the same page of the next one, nothing else kept', () => {
  assert.equal(currentProjectId('/p/abc/compare', '?view=c4'), 'abc');
  assert.equal(currentProjectId('/p/abc', ''), 'abc');
  assert.equal(switchTarget('/p/abc/evidence', 'next'), '/p/next/evidence');
  assert.equal(switchTarget('/p/abc/manage/conformance', 'next'), '/p/next/manage/conformance');
  assert.equal(switchTarget('/compare', 'next'), '/p/next/compare');
  assert.equal(switchTarget('/project-maintainer/conformance', 'next'), '/p/next/manage/conformance');
  assert.equal(switchTarget('/workspace/abc', 'next'), '/workspace/next');
  assert.equal(switchTarget('/organizations', 'next'), '/workspace/next');
});
