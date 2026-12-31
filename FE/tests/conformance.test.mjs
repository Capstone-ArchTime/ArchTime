import test from 'node:test';
import assert from 'node:assert/strict';
import { DECISIONS, FINDING_TYPES, findingTitle, latestCheck } from '../src/features/conformance.ts';

test('a finding is worded by its type, naming the components and the rule', () => {
  assert.equal(findingTitle({ type: 'forbidden-dependency', sourceName: 'Domain', targetName: 'Database', ruleName: 'Domain stays pure' }), 'Domain → Database is forbidden by "Domain stays pure"');
  assert.equal(findingTitle({ type: 'missing-required-dependency', sourceName: 'Web', targetName: 'API', ruleName: null }), 'Web → API is required but missing');
  assert.equal(findingTitle({ type: 'undeclared-dependency', sourceName: 'Web', targetName: 'Domain', ruleName: null }), 'Web → Domain is not in the diagram');
  assert.deepEqual(Object.keys(FINDING_TYPES).sort(), ['convention', 'forbidden-dependency', 'missing-required-dependency', 'undeclared-dependency']);
  // T5: a convention finding is worded by its own sentence.
  assert.equal(findingTitle({ type: 'convention', sourceName: 'Commit message', targetName: 'Commit message', ruleName: 'The subject has no scope: write type(scope): summary.' }), 'The subject has no scope: write type(scope): summary.');
});

test('accept and dismiss ask for a note, fix does not, as the server requires', () => {
  assert.deepEqual(Object.entries(DECISIONS).map(([k, d]) => [k, d.needsNote]), [['fix', false], ['accept', true], ['dismiss', true]]);
});

test('the check shown first is the newest commit checked, whatever order the list came in', () => {
  const check = (snapshotId, commitDate) => ({ snapshotId, commitDate });
  assert.equal(latestCheck([check('a', '2026-11-01T00:00:00Z'), check('c', '2026-11-03T00:00:00Z'), check('b', '2026-11-02T00:00:00Z')]).snapshotId, 'c');
  assert.equal(latestCheck([]), null);
});

test('the "E-mail new findings" result is worded for each case', async () => {
  const { notifyMessage } = await import('../src/features/conformance.ts');
  assert.deepEqual(notifyMessage({ findings: 3, sent: 2, recipients: 2 }), { kind: 'success', text: 'E-mailed 3 new findings to 2 people.' });
  assert.deepEqual(notifyMessage({ findings: 1, sent: 1, recipients: 2 }), { kind: 'warning', text: 'E-mailed 1 new finding to 1 of 2 people. 1 person did not get it. Press again to e-mail only them.' });
  assert.equal(notifyMessage({ findings: 6, problems: 5, sent: 1, recipients: 1 }).text, 'E-mailed 5 new findings to 1 person.', 'counted as the e-mail counts');
  assert.equal(notifyMessage({ findings: 0, sent: 0, recipients: 0 }).kind, 'info');
  assert.match(notifyMessage({ findings: 2, sent: 0, recipients: 0 }).text, /nobody can receive them/);
  assert.match(notifyMessage({ findings: 2, sent: 0, recipients: 3 }).text, /SMTP/);
});

const finding = (extra = {}) => ({
  id: 'f1', snapshotId: 's1', snapshotHash: 'abc1234', commitDate: '2026-12-01T00:00:00Z', key: 'k', type: 'undeclared-dependency', ruleName: null,
  sourceName: 'Web', targetName: 'DB', imports: [{ from: 'web/a.ts', to: 'db/b.ts' }], importCount: 1, decision: null, ...extra,
});
const fix = { kind: 'fix', note: 'Go through the API', by: 'u', at: '2026-12-02T00:00:00Z' };

test('a requested fix is still open work; only a later commit resolves it', async () => {
  const { actionsFor, inView, resolutionOf } = await import('../src/features/conformance.ts');
  const views = f => ['open', 'mine', 'resolved', 'decided', 'all'].filter(v => inView(f, v, 'me'));
  assert.deepEqual(views(finding()), ['open', 'all']);
  assert.deepEqual(views(finding({ resolutionStatus: 'fix_requested', decision: fix })), ['open', 'all']);
  assert.deepEqual(views(finding({ resolutionStatus: 'fix_requested', decision: fix, assigneeId: 'me' })), ['open', 'mine', 'all']);
  assert.deepEqual(views(finding({ resolutionStatus: 'resolved', decision: fix, assigneeId: 'me' })), ['resolved', 'all']);
  assert.deepEqual(views(finding({ resolutionStatus: 'accepted' })), ['decided', 'all']);
  assert.equal(inView(finding({ resolutionStatus: 'fix_requested', assigneeId: null }), 'mine', undefined), false, 'nobody is not me');
  // An older server sends no status: the decision says it.
  assert.equal(resolutionOf(finding({ decision: fix })), 'fix_requested');
  assert.equal(resolutionOf(finding({ resolutionStatus: 'something-new' })), 'open');
  assert.deepEqual(actionsFor('fix_requested'), ['fix', 'accept', 'dismiss', 'reopen']);
  assert.deepEqual(actionsFor('resolved'), ['reopen'], 'only "this commit did not fix it"');
});

test('workspace-wide lists show a problem once, at its newest commit, and keep each time it was resolved', async () => {
  const { latestPerProblem } = await import('../src/features/conformance.ts');
  const list = [finding({ id: 'old' }), finding({ id: 'new', commitDate: '2026-12-05T00:00:00Z' }), finding({ id: 'fixed', resolvedByHash: 'fff' }), finding({ id: 'other', key: 'k2', commitDate: '2026-12-03T00:00:00Z' })];
  assert.deepEqual(latestPerProblem(list).map(f => f.id), ['new', 'other', 'fixed']);
});

test('only plain github.com links are opened', async () => {
  const { githubUrl, pullRequestsUrl } = await import('../src/features/conformance.ts');
  assert.equal(pullRequestsUrl('https://github.com/acme/shop.js/commit/abc'), 'https://github.com/acme/shop.js/pulls');
  for (const bad of ['http://github.com/a/b', 'https://github.com.evil.example/a/b/', 'https://u:p@github.com/a/b/', 'https://github.com:8443/a/b/', 'javascript:alert(1)', '', null, undefined, 3]) {
    assert.equal(githubUrl(bad), null, String(bad));
    assert.equal(pullRequestsUrl(bad), null);
  }
});

test('the text for the pull request names the finding, the commit, the note and the imports', async () => {
  const { fixBrief } = await import('../src/features/conformance.ts');
  assert.equal(fixBrief(finding({ decision: fix, importCount: 25 })),
    'Web → DB is not in the diagram\nFound in commit abc1234\nNote: Go through the API\n\n- web/a.ts -> db/b.ts\n…and 5 more imports');
});

test('an assignee is sent only with a fix, and only when one was chosen', async t => {
  const { mockGlobal } = await import('./mock-global.mjs');
  const { decideFinding } = await import('../src/features/conformance.ts');
  const store = { getItem: k => ({ accessToken: 'token', refreshToken: 'refresh' })[k] ?? null, setItem() {}, removeItem() {} };
  mockGlobal(t, 'sessionStorage', store); mockGlobal(t, 'localStorage', { ...store, getItem: () => null });
  const sent = [];
  mockGlobal(t, 'fetch', async (_url, init) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ data: { finding: {} } }), { status: 200, headers: { 'Content-Type': 'application/json' } }); });
  await decideFinding('p', 'f', 'fix', 'n', 'u2');
  await decideFinding('p', 'f', 'fix', '', null);
  await decideFinding('p', 'f', 'accept', 'ok', 'u2');
  assert.deepEqual(sent, [{ decision: 'fix', note: 'n', assigneeId: 'u2' }, { decision: 'fix', note: '' }, { decision: 'accept', note: 'ok' }]);
});

test('a linked finding is found however old it is, reading no more than needed', async () => {
  const { FINDINGS_LIMIT, locateFinding } = await import('../src/features/conformance.ts');
  const row = (id, day) => ({ id, commitDate: `2026-12-${String(day).padStart(2, '0')}T00:00:00Z` });
  const page = Array.from({ length: FINDINGS_LIMIT }, (_, i) => row(`new${i}`, 20));
  const check = (snapshotId, day, findings = 1) => ({ snapshotId, commitDate: row('', day).commitDate, counts: { findings } });
  const checks = [check('s25', 25), check('s20', 20), ...Array.from({ length: 7 }, (_, i) => check(`s${10 + i}`, 10 + i)), check('empty', 3, 0), check('s2', 2)];
  const run = async (id, { first = page, resolved = [], old = {} } = {}) => {
    const asked = [];
    const read = async q => { asked.push(q.snapshotId ?? q.status ?? 'newest'); return q.snapshotId ? old[q.snapshotId] ?? [] : q.status === 'resolved' ? resolved : q.status === 'decided' ? [] : first; };
    return { found: (await locateFinding(id, read, async () => checks))?.id ?? null, asked };
  };
  assert.deepEqual(await run('new3'), { found: 'new3', asked: ['newest'] });
  assert.deepEqual(await run('x', { first: page.slice(1) }), { found: null, asked: ['newest'] }, 'a short history was read whole');
  assert.deepEqual(await run('r', { resolved: [row('r', 5)] }), { found: 'r', asked: ['newest', 'open', 'resolved', 'decided'] });
  const deep = await run('old', { old: { s2: [row('old', 2)] } });
  assert.equal(deep.found, 'old');
  assert.ok(!deep.asked.includes('s25') && !deep.asked.includes('empty'), 'commits already read, or with nothing found, are not asked for');
  assert.equal((await run('never')).found, null);
});

test('the page opens on the head of the default branch, not on a later side branch', async () => {
  const { startCommit } = await import('../src/features/conformance.ts');
  const checks = [{ snapshotId: 'head', commitDate: '2026-12-01T00:00:00Z' }, { snapshotId: 'side', commitDate: '2026-12-09T00:00:00Z' }];
  assert.equal(startCommit({ checks, head: { snapshotId: 'head', snapshotHash: 'aaa', commitDate: '2026-12-01T00:00:00Z' } }), 'head');
  assert.equal(startCommit({ checks: [checks[1]], head: { snapshotId: 'head', snapshotHash: 'aaa', commitDate: '2026-12-01T00:00:00Z' } }), 'head', 'the list holds the newest checks only');
  assert.equal(startCommit({ checks, head: null }), 'side', 'nothing checked on the default branch');
  assert.equal(startCommit({ checks }), 'side', 'an older server');
  assert.equal(startCommit({ checks: [], head: null }), undefined);
});

test('a finding is called gone from the newest commit only when that is known', async () => {
  const { missingAtHead, problemsOf, FINDINGS_LIMIT } = await import('../src/features/conformance.ts');
  const head = { snapshotId: 'head', snapshotHash: 'aaa', commitDate: '2026-12-01T00:00:00Z' };
  const f = (key, more = {}) => ({ id: key, key, type: 'forbidden-dependency', snapshotId: 'side', decision: null, ...more });
  const atHead = problemsOf([f('still', { snapshotId: 'head' }), f('old', { snapshotId: 'head', outdated: true })]);
  assert.equal(missingAtHead(f('gone'), head, atHead), true);
  assert.equal(missingAtHead(f('old'), head, atHead), true, 'the head no longer has it under the present rules');
  assert.equal(missingAtHead(f('still'), head, atHead), false);
  assert.equal(missingAtHead(f('gone', { decision: { kind: 'fix' } }), head, atHead), true, 'an assigned fix too');
  assert.equal(missingAtHead(f('gone', { resolutionStatus: 'resolved' }), head, atHead), false, 'it already says resolved');
  assert.equal(missingAtHead(f('gone', { type: 'convention' }), head, atHead), false, 'a message belongs to its commit');
  assert.equal(missingAtHead(f('gone'), null, atHead), false);
  assert.equal(missingAtHead(f('gone'), head, null), false);
  assert.equal(problemsOf(Array.from({ length: FINDINGS_LIMIT }, (_, i) => f(String(i)))), null, 'a cut list proves nothing');
});

test('the e-mail link of a finding keeps the finding on its way to the page', async () => {
  const { legacyProjectRedirect } = await import('../src/features/project-routes.ts');
  assert.equal(legacyProjectRedirect('/project-maintainer/conformance', '?project=p1&finding=f1'), '/p/p1/manage/conformance?finding=f1');
  assert.equal(legacyProjectRedirect('/project-maintainer/conformance', '?project=p1&snapshotId=s1'), '/p/p1/manage/conformance?snapshotId=s1');
});

test('new findings are not e-mailed while a check runs or while the newest commit waits to be checked again', async () => {
  const { mailBlocked } = await import('../src/features/conformance.ts');
  const check = (snapshotId, stale) => ({ snapshotId, snapshotHash: `${snapshotId}000000`.slice(0, 7), stale });
  const state = (more = {}) => ({ checks: [check('a', false), check('b', true)], head: { snapshotId: 'a' }, job: null, baselineCommit: null, ...more });
  assert.equal(mailBlocked(state()), null, 'an old commit waiting for a check says nothing about the newest one');
  assert.equal(mailBlocked(state({ job: { status: 'queued' } })), 'checking');
  assert.equal(mailBlocked(state({ job: { status: 'failed' } })), null);
  assert.equal(mailBlocked(state({ head: { snapshotId: 'b' } })), 'diagram');
  for (const waiting of ['newest-commit', 'diagram', null]) assert.equal(mailBlocked(state({ head: { snapshotId: 'b' }, waiting })), waiting, 'the server knows better');
  assert.equal(mailBlocked(state({ head: { snapshotId: 'b' }, baselineCommit: 'b000000ffff' })), null, 'no check would ever clear it');
  assert.equal(mailBlocked(state({ head: null })), null);
});

test('what was held back is said, never as "nothing new" or as a mail that failed', async () => {
  const { notifyMessage } = await import('../src/features/conformance.ts');
  assert.deepEqual(notifyMessage({ findings: 0, sent: 0, recipients: 0, waiting: 'newest-commit' }), { kind: 'info', text: 'Findings about the code were not e-mailed: the newest commit of the default branch is not checked yet. Run the check first.' });
  const some = notifyMessage({ findings: 1, sent: 2, recipients: 2, waiting: 'diagram' });
  assert.equal(some.kind, 'info');
  assert.match(some.text, /^E-mailed 1 new finding to 2 people\. Findings about the code were not e-mailed: the diagram or the rules changed/);
});

test("a commit's findings are only history when it was checked under earlier rules and no check is to come", async () => {
  const { underEarlierRules } = await import('../src/features/conformance.ts');
  const state = more => ({ checks: [{ snapshotId: 'old', stale: true }, { snapshotId: 'new', stale: false }], job: null, waiting: null, ...more });
  assert.equal(underEarlierRules(state(), 'old'), true);
  assert.equal(underEarlierRules(state(), 'new'), false);
  assert.equal(underEarlierRules(state(), 'unknown'), false);
  assert.equal(underEarlierRules(state({ waiting: 'diagram' }), 'old'), false, 'a check will bring it up to date');
  assert.equal(underEarlierRules(state({ job: { status: 'running' } }), 'old'), false);
  assert.equal(underEarlierRules(state({ waiting: undefined }), 'old'), false, 'an older server does not say');
});
