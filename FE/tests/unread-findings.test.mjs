import test from 'node:test';
import assert from 'node:assert/strict';
import { NO_UNREAD, markFindingsSeen, onFindingsSeen, parseUnread, refreshUnread, unreadMessage } from '../src/features/unread-findings.ts';

test('MSG26 says how many new findings there are and where', () => {
  assert.equal(unreadMessage(NO_UNREAD), null);
  assert.equal(unreadMessage({ total: 1, projects: [{ projectId: 'a', projectName: 'Shop', count: 1 }] }), 'You have 1 new conformance finding in Shop to review.');
  assert.equal(unreadMessage({ total: 5, projects: [{ projectId: 'a', projectName: 'Shop', count: 3 }, { projectId: 'b', projectName: 'Billing', count: 2 }] }),
    'You have 5 new conformance findings in 2 workspaces to review.');
});

test('the count is taken from the listed workspaces, and anything malformed is dropped', () => {
  assert.deepEqual(parseUnread({ total: 99, projects: [{ projectId: 'a', projectName: 'Shop', count: 2 }, { projectId: 'b', projectName: 'X', count: 0 }, { projectId: 7, count: 3 }, null] }),
    { total: 2, projects: [{ projectId: 'a', projectName: 'Shop', count: 2 }] });
  assert.deepEqual(parseUnread(undefined), NO_UNREAD);
});

test('findings marked as seen while the badge was being read are counted again, and the bell is told', async () => {
  const real = globalThis.fetch, asked = [], told = [];
  const none = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.sessionStorage ??= none; globalThis.localStorage ??= none;
  let answerFirst;
  globalThis.fetch = async url => {
    asked.push(String(url).replace(/^.*\/api/, ''));
    if (asked.length === 1) await new Promise(resolve => { answerFirst = resolve; });
    return new Response(JSON.stringify({ success: true, data: { total: 0, projects: [] } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const stop = onFindingsSeen(id => told.push(id));
  try {
    const first = refreshUnread();
    const seen = markFindingsSeen('p1');
    await new Promise(resolve => setTimeout(resolve, 20));
    answerFirst();
    await Promise.all([first, seen]);
    assert.deepEqual(asked, ['/conformance/unread', '/projects/p1/conformance/seen', '/conformance/unread']);
    assert.deepEqual(told, ['p1']);
  } finally { stop(); globalThis.fetch = real; }
});
