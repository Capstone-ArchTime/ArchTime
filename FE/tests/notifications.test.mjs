import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEventParser, describeNotification, notificationLook, notificationTarget, fetchNotifications, listenForNotifications, markAllNotificationsRead, markNotificationRead,
  parseNotification, reconnectDelay, timeAgo,
} from '../src/features/notifications.ts';
import { mockGlobal } from './mock-global.mjs';

// The bell in the header: notifications come from the server as a kind and its values and are worded here, in the
// reader's language; new ones arrive over a stream of server-sent events, read with the session's token.

function session(t) {
  mockGlobal(t, 'sessionStorage', { getItem: k => ({ accessToken: 'token', refreshToken: 'refresh' })[k] ?? null, setItem() {}, removeItem() {} });
  mockGlobal(t, 'localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
}

const raw = (extra = {}) => ({
  id: 'n1', userId: 'u1', kind: 'conformance.findings', params: { projectId: 'p1', projectName: 'Shop', count: 3 },
  link: '/project-maintainer/conformance?project=p1', createdAt: '2026-11-24T10:00:00.000Z', readAt: null, ...extra,
});

test('a notification is checked for shape; a link outside the app becomes the home page', () => {
  assert.equal(parseNotification(null), null);
  assert.equal(parseNotification({ id: 1 }), null);
  const n = parseNotification(raw());
  assert.equal(n.link, '/project-maintainer/conformance?project=p1');
  assert.equal(parseNotification(raw({ link: 'https://evil.example' })).link, '/');
  assert.equal(parseNotification(raw({ link: '//evil.example' })).link, '/');
  assert.equal(parseNotification(raw({ params: 'x' })).params.projectName, undefined);
});

test('conformance findings read in English and Vietnamese, one or many', () => {
  const many = parseNotification(raw());
  assert.deepEqual(describeNotification(many, 'en'), { title: '3 new conformance findings', body: 'Code in Shop departs from its confirmed component diagram.' });
  assert.equal(describeNotification(parseNotification(raw({ params: { projectName: 'Shop', count: 1 } })), 'en').title, '1 new conformance finding');
  assert.deepEqual(describeNotification(many, 'vi'), { title: '3 phát hiện tuân thủ mới', body: 'Mã nguồn trong Shop lệch khỏi sơ đồ thành phần đã xác nhận.' });
  assert.match(describeNotification(parseNotification(raw({ params: { count: 2 } })), 'en').body, /a workspace/, 'a workspace without a name');
  assert.equal(describeNotification(parseNotification(raw({ kind: 'later.kind' })), 'en').title, 'New activity', 'a kind this app does not know yet');
});

test('times read as "x minutes ago" in the page language', () => {
  const now = Date.parse('2026-11-24T10:05:00.000Z');
  assert.equal(timeAgo('2026-11-24T10:00:00.000Z', now, 'en'), '5 minutes ago');
  assert.equal(timeAgo('2026-11-24T10:04:50.000Z', now, 'en'), 'now');
  assert.equal(timeAgo('2026-11-24T07:05:00.000Z', now, 'en'), '3 hours ago');
  assert.equal(timeAgo('2026-11-22T10:05:00.000Z', now, 'vi'), 'Hôm kia');
  assert.equal(timeAgo('not a date', now, 'en'), '');
});

test('server-sent events are read across chunks; comments and retry lines are skipped', () => {
  const events = [];
  const parse = createEventParser((name, data) => events.push([name, data]));
  parse('retry: 5000\n\n: ping\n\nevent: notification\nda');
  assert.deepEqual(events, []);
  parse('ta: {"id":"n1"}\n\nevent: notification\r\ndata: {"id":"n2"}\r\n\r\ndata: plain\n\n');
  assert.deepEqual(events, [['notification', '{"id":"n1"}'], ['notification', '{"id":"n2"}'], ['message', 'plain']]);
});

test('reconnecting waits longer each time, at most a minute', () => {
  assert.deepEqual([0, 1, 2, 3, 10].map(reconnectDelay), [2000, 4000, 8000, 16000, 60000]);
});

test('the list, read one and read all call the notification routes with the session token', async t => {
  session(t);
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    asked.push({ url: String(url), method: init.method ?? 'GET', auth: new Headers(init.headers).get('Authorization') });
    if (String(url).includes('/read')) return Response.json({ success: true, data: { unread: 0 } });
    return Response.json({ success: true, data: { items: [raw(), { bad: true }], unread: 4 } });
  });
  const list = await fetchNotifications(5);
  assert.equal(list.items.length, 1, 'a malformed item is dropped');
  assert.equal(list.unread, 4);
  assert.equal(await markNotificationRead('n 1'), 0);
  await markAllNotificationsRead();
  assert.deepEqual(asked.map(a => [a.method, a.url.replace(/^.*\/api/, '')]), [
    ['GET', '/notifications?limit=5'], ['POST', '/notifications/n%201/read'], ['POST', '/notifications/read-all'],
  ]);
  assert.ok(asked.every(a => a.auth === 'Bearer token'));
});

test('the stream delivers each notification event and stops for good when the session is refused', async t => {
  session(t);
  const encoder = new TextEncoder();
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    if (calls === 1) {
      const body = new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode(`event: notification\ndata: ${JSON.stringify(raw())}\n\n: ping\n\n`));
          c.enqueue(encoder.encode(`event: notification\ndata: not json\n\n`));
          c.close();
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }
    return Response.json({ success: false }, { status: 403 });
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const heard = [];
  const controller = new AbortController();
  const done = listenForNotifications(n => heard.push(n.id), controller.signal);
  // The first stream ends: the next try comes after the reconnect delay, and is refused.
  for (let i = 0; i < 20 && calls < 2; i++) { await new Promise(r => setImmediate(r)); t.mock.timers.tick(2000); }
  await done;
  assert.deepEqual(heard, ['n1'], 'a malformed event is skipped');
  assert.equal(calls, 2);
});

test('an organization invitation reads in English and Vietnamese, with fallbacks for missing names', () => {
  const invite = parseNotification(raw({ kind: 'organization.invitation', link: '/organizations', params: { organizationId: 'acme', organizationName: 'Acme', invitedByName: 'Alice Owner', role: 'member' } }));
  assert.equal(invite.link, '/organizations');
  assert.deepEqual(describeNotification(invite, 'en'), { title: 'Invitation to Acme', body: 'Alice Owner invited you as a member. Open Organizations to accept or decline.' });
  assert.deepEqual(describeNotification(invite, 'vi'), { title: 'Lời mời tham gia Acme', body: 'Alice Owner mời bạn với vai trò thành viên. Mở trang Tổ chức để chấp nhận hoặc từ chối.' });
  const owner = parseNotification(raw({ kind: 'organization.invitation', params: { organizationName: 'Acme', invitedByName: 'Alice', role: 'owner' } }));
  assert.match(describeNotification(owner, 'en').body, /as an owner/);
  const bare = parseNotification(raw({ kind: 'organization.invitation', params: {} }));
  assert.deepEqual(describeNotification(bare, 'en'), { title: 'Invitation to an organization', body: 'An owner invited you as a member. Open Organizations to accept or decline.' });
});
test('a workspace invitation reads in English and Vietnamese, and leads to the page that answers it', () => {
  const link = '/invitations/accept?token=abc';
  const n = parseNotification(raw({ kind: 'workspace.invitation', link, params: { projectId: 'p1', projectName: 'Shop', invitedByName: 'Mai', role: 'developer-analyst' } }));
  assert.equal(n.link, link);
  assert.deepEqual(describeNotification(n, 'en'), { title: 'Invitation to the workspace Shop', body: 'Mai invited you as a member. Open it to accept or decline.' });
  assert.deepEqual(describeNotification(n, 'vi'), { title: 'Lời mời vào không gian làm việc Shop', body: 'Mai mời bạn với vai trò thành viên. Mở để chấp nhận hoặc từ chối.' });
  const manager = parseNotification(raw({ kind: 'workspace.invitation', params: { projectName: 'Shop', role: 'project-maintainer' } }));
  assert.equal(describeNotification(manager, 'en').body, 'A project manager invited you as a project manager. Open it to accept or decline.');
  assert.equal(notificationLook('workspace.invitation'), 'invitation');
});
test('learning-path notices read in English and Vietnamese, one or many, with fallbacks for missing names', () => {
  const base = { projectId: 'p1', projectName: 'Shop', pathId: 'x1', pathTitle: 'Week 1' };
  const assigned = parseNotification(raw({ kind: 'onboarding.assigned', link: '/learning/p1/x1', params: { ...base, assignedByName: 'Mai', steps: 4 } }));
  assert.equal(assigned.link, '/learning/p1/x1');
  assert.deepEqual(describeNotification(assigned, 'en'), { title: 'New learning path: Week 1', body: 'Mai gave you 4 steps to learn Shop. Open it to start.' });
  assert.deepEqual(describeNotification(assigned, 'vi'), { title: 'Lộ trình học mới: Week 1', body: 'Mai giao cho bạn 4 bước để làm quen với Shop. Mở để bắt đầu.' });
  assert.equal(describeNotification(parseNotification(raw({ kind: 'onboarding.assigned', params: { steps: 1 } })), 'en').body,
    'A mentor gave you 1 step to learn a workspace. Open it to start.');

  const outdated = parseNotification(raw({ kind: 'onboarding.steps-outdated', params: { ...base, count: 2, newly: 1 } }));
  assert.equal(describeNotification(outdated, 'en').title, '2 steps of Week 1 need you');
  assert.equal(describeNotification(parseNotification(raw({ kind: 'onboarding.steps-outdated', params: { ...base, count: 1 } })), 'en').title, '1 step of Week 1 needs you');
  assert.equal(describeNotification(outdated, 'vi').title, '2 bước của Week 1 cần bạn cập nhật');
  assert.match(describeNotification(outdated, 'en').body, /Shop changed since you wrote them/);

  const finished = parseNotification(raw({ kind: 'onboarding.finished', params: { ...base, learnerName: 'Lan' } }));
  assert.deepEqual(describeNotification(finished, 'en'), { title: 'Lan finished Week 1', body: 'Every step of the path in Shop is done. Open Learning to see how it went.' });
  assert.equal(describeNotification(finished, 'vi').title, 'Lan đã học xong Week 1');
  assert.equal(describeNotification(parseNotification(raw({ kind: 'onboarding.finished', params: {} })), 'en').title, 'Someone finished a learning path');

  assert.equal(describeNotification(parseNotification(raw({ kind: 'onboarding.later' })), 'en').title, 'New activity');
  assert.deepEqual(['conformance.findings', 'organization.invitation', 'onboarding.assigned', 'onboarding.steps-outdated', 'onboarding.finished', 'later'].map(notificationLook),
    ['findings', 'invitation', 'learning', 'attention', 'done', 'findings']);
});

test('an organization invitation opens that invitation; other kinds follow their stored link', () => {
  const invite = { kind: 'organization.invitation', params: { organizationId: 'org 1', organizationName: 'Acme' }, link: '/organizations' };
  assert.equal(notificationTarget(invite), '/organizations?invitation=org%201');
  assert.equal(notificationTarget({ ...invite, params: {} }), '/organizations', 'an older notification without the id still leads to the page');
  assert.equal(notificationTarget(raw()), '/project-maintainer/conformance?project=p1');
});

test('a requested fix names the dependency and opens that finding; resolved findings open the resolved list', () => {
  const params = { projectId: 'p1', projectName: 'Shop', findingId: 'f1', sourceName: 'Web', targetName: 'DB', note: 'Use the API.', requestedByName: 'An' };
  const asked = parseNotification(raw({ kind: 'conformance.fix-requested', params }));
  assert.deepEqual(describeNotification(asked, 'en'), { title: 'Fix requested: Web → DB', body: 'An asked you to fix a conformance finding in Shop. Use the API.' });
  assert.equal(describeNotification(asked, 'vi').title, 'Yêu cầu sửa: Web → DB');
  assert.equal(notificationTarget(asked), '/p/p1/manage/conformance?finding=f1');
  assert.equal(notificationTarget(parseNotification(raw({ kind: 'conformance.fix-requested', params: {} }))), raw().link);
  assert.equal(describeNotification(parseNotification(raw({ kind: 'conformance.fix-requested', params: {} })), 'en').title, 'Fix requested: a conformance finding');
  const done = parseNotification(raw({ kind: 'conformance.resolved', params: { projectId: 'p1', projectName: 'Shop', count: 2, hash: 'abcdef1234' } }));
  assert.deepEqual(describeNotification(done, 'en'), { title: '2 findings resolved', body: 'Commit abcdef1 in Shop no longer has them.' });
  assert.equal(notificationTarget(done), '/p/p1/manage/conformance?view=resolved');
  assert.equal(notificationLook('conformance.resolved'), 'done');
});

test('a proposal asks its reviewers, and its author hears the answer with the reason', () => {
  const of = (kind, params) => parseNotification(raw({ kind, params: { projectName: 'Shop', title: 'Split billing', ...params }, link: '/project-maintainer/approvals' }));
  assert.deepEqual(describeNotification(of('approval.requested', { requestedByName: 'An' }), 'en'), { title: 'Proposal to review: Split billing', body: 'An proposed a change to Shop. Open it to approve or reject.' });
  assert.deepEqual(describeNotification(of('approval.decided', { status: 'rejected', reason: 'Too wide.' }), 'en'), { title: 'Rejected: Split billing', body: 'Your proposal in Shop was reviewed. Too wide.' });
  assert.equal(describeNotification(of('approval.decided', { status: 'approved' }), 'vi').title, 'Đã duyệt: Split billing');
  assert.equal(notificationLook('approval.requested'), 'review');
});

test('one resolved finding is told in the singular, several in the plural', () => {
  const body = count => describeNotification({ id: 'n', kind: 'conformance.resolved', params: { projectId: 'p', projectName: 'shop', count, hash: 'abc1234' }, link: '/', createdAt: '', readAt: null }, 'en').body;
  assert.equal(body(1), 'Commit abc1234 in shop no longer has it.');
  assert.equal(body(2), 'Commit abc1234 in shop no longer has them.');
});

test('a workspace nobody can review proposals for asks its organization for a manager; a decision opens the author\'s own proposals', () => {
  const asked = parseNotification(raw({ kind: 'approval.needs-manager', params: { projectId: 'p1', projectName: 'Shop', requestedByName: 'An', organizationId: 'o1' }, link: '/organizations/o1' }));
  assert.equal(describeNotification(asked, 'en').title, 'Shop needs a project manager');
  assert.equal(describeNotification(asked, 'vi').title, 'Shop cần một quản lý dự án');
  assert.equal(notificationTarget(asked), '/organizations/o1?tab=workspaces');
  assert.equal(notificationTarget({ kind: 'approval.decided', params: { projectId: 'p1' }, link: '/project-maintainer/approvals' }), '/p/p1/propose-change');
});
