import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { areasOf, askedBy, boardOf, frameOf, jobOf, labelOf, layBoard, pageMatches, partsOf, ROW, topicsOf } from '../src/hybrid/lib/screens.ts';

let n = 0;
const call = (method, endpoint, more = {}) => ({ id: `c${++n}`, status: 'unique', method, endpoint, steps: [], target: { container: 'api', entry: `e${n}` }, ...more });
const act = (name, calls = [], more = {}) => ({ id: `a${++n}`, file: 'src/x.tsx', line: n, name, event: 'onClick', kind: 'action', labelSource: 'symbol', calls, incomplete: false, ...more });
const effect = (...calls) => act('useEffect', calls, { kind: 'effect', event: 'useEffect' });
const screen = (name, path, actions = [], file = `src/pages/${name}.tsx`) => ({ id: `s${++n}`, file, line: 1, name, path, declaration: { file: 'src/App.tsx', line: 1, name: path }, wrappers: [], actions, confidence: 'resolved', incomplete: false });
const none = new Set();

test('requests are grouped by the words of their path; a lone one stays with the subject above it', () => {
  const p = '/api/projects', t = `${p}/:id/tasks`;
  const parts = partsOf([`GET ${p}`, `GET ${t}`, `DELETE ${t}`, `POST ${t}/link`, `GET ${t}/:key/impact`, `GET ${t}/jira`, `PUT ${t}/jira`, `DELETE ${t}/jira`, `POST ${t}/jira/sync`]);
  assert.deepEqual(Object.fromEntries(parts.map(x => [x.id, x.requests.length])), { projects: 1, 'projects/tasks': 4, 'projects/tasks/jira': 4 });
  assert.deepEqual(parts.map(x => x.name), ['Projects', 'Tasks', 'Jira'], 'a subject stands before what is under it');
  assert.equal(parts.reduce((s, x) => s + x.requests.length, 0), 9, 'every request is in exactly one part');
  assert.deepEqual(partsOf(['GET /api/v2/users', 'GET /api/v2/users/:id']).map(x => [x.name, x.requests.length]), [['Users', 2]]);
  assert.deepEqual(partsOf(['GET /:id']).map(x => x.requests.length), [1], 'a path without a word is still there');
  assert.deepEqual(partsOf([]), []);
  const orgs = '/api/organizations/:id';
  assert.deepEqual(partsOf(['GET /api/projects', `GET ${orgs}`, `PATCH ${orgs}`, `GET ${orgs}/units`, `GET ${orgs}/projects`, `POST ${orgs}/projects`]).map(x => x.name).sort(), ['Organizations', 'Organizations · Projects', 'Projects'], 'two subjects of one word are told apart');
});

test('what every page carries is not the work of one page', () => {
  const bell = act('bell', [call('GET', '/api/notifications')]);
  const view = { screens: ['A', 'B', 'C', 'D', 'E'].map(x => screen(x, `/${x}`, [{ ...bell, id: `bell${x}` }, act(`own${x}`, [call('GET', `/api/${x}`)])])) };
  const frame = frameOf(view);
  assert.equal(frame.size, 1);
  const b = boardOf(view.screens[0], frame);
  assert.deepEqual([b.does.map(j => j.action.name), b.frame.length, b.parts.length], [['ownA'], 1, 1]);
  // One component at five addresses is one page: its own work is not taken for the frame.
  const one = { screens: [1, 2, 3, 4, 5].map(i => screen('Same', `/${i}`, [{ ...act('save'), line: 7 }])) };
  assert.equal(frameOf(one).size, 0);
});

test('a board keeps every own action: with a request, without one, or going elsewhere', () => {
  const s = screen('Tasks', '/tasks', [effect(call('GET', '/api/tasks'), call('GET', '/api/tasks')), act('remove', [call('DELETE', '/api/tasks/:id')]), act('remove', [call('DELETE', '/api/tasks/:id')]), act('toggle'), act('Link', [], { kind: 'navigation' })]);
  const b = boardOf(s, none);
  assert.deepEqual([b.auto.length, b.does.length, b.quiet.length, b.goes.length, b.frame.length], [1, 1, 1, 1, 0]);
  assert.equal(b.auto[0].calls.length, 1, 'the same request twice is said once');
  assert.equal(b.does[0].ids.length, 2, 'two buttons for one thing are one row');
  assert.equal(jobOf(b, b.does[0].ids[1]), b.does[0], 'and the address of either opens it');
  assert.equal(jobOf(b, 'gone'), undefined);
  assert.equal(b.auto.length + b.does.reduce((x, j) => x + j.ids.length, 0) + b.quiet.length + b.goes.length, s.actions.length);
  assert.deepEqual(topicsOf(b), ['tasks']);
});

test('a name is the one in the code; without one there is none', () => {
  const l = (name, labelSource, kind = 'action') => labelOf({ name, labelSource, kind });
  assert.deepEqual([l('Save changes', 'text'), l('common.signOut', 'key'), l('deleteImport', 'symbol'), l('onConfirm', 'symbol'), l('useEffect', 'symbol', 'effect'), l('open', 'symbol')], ['Save changes', 'Sign out', 'Delete import', undefined, undefined, 'Open']);
});

test('what a job asks says the change before the reading, each once', () => {
  assert.deepEqual(askedBy([call('GET', '/api/a'), call('POST', '/api/a/:id/sync'), call('GET', '/api/a')]).map(x => `${x.verb} ${x.what}`), ['send a sync', 'load a']);
});

test('areas follow the folders of the code, or the addresses when the folders say nothing', () => {
  const at = (dir, name, path = `/${name}`) => screen(name, path, [], `src/pages/${dir}${name}.tsx`);
  const byFolder = areasOf({ screens: [at('admin/', 'Users'), at('admin/', 'Jobs'), at('shop/', 'Cart'), at('shop/', 'Pay'), at('', 'Home'), at('solo/', 'Alone')] });
  assert.deepEqual(byFolder.map(a => [a.name, a.pages.length]), [['Admin', 2], ['Shop', 2], ['', 2]], 'an area of one page is no area');
  const flat = areasOf({ screens: [at('', 'Users', '/admin/users'), at('', 'Jobs', '/admin/jobs'), at('', 'Cart', '/shop/cart'), at('', 'Pay', '/shop/pay')] });
  assert.deepEqual(flat.map(a => a.name), ['Admin', 'Shop']);
  assert.deepEqual(areasOf({ screens: [] }), []);
});

test('one component at two addresses is one page, and two of one name are told apart', () => {
  const [area] = areasOf({ screens: [screen('Compare', '/compare', []), screen('Compare', '/p/:id/compare', []), screen('Compare', '/x', [], 'src/pages/Other.tsx')] });
  assert.equal(area.pages.length, 2);
  assert.deepEqual(area.pages.map(p => p.twin), [true, true]);
  assert.equal(area.pages.find(p => p.screens.length === 2).main.path, '/p/:id/compare');
});

test('a page is found by its name, address, job or request, without accents', () => {
  const s = screen('TasksSprints', '/p/:id/tasks', [act('deleteImport', [call('DELETE', '/api/tasks/jira')])]), [{ pages: [p] }] = areasOf({ screens: [s] }), b = boardOf(s, none);
  for (const q of ['tasks sprints', '/p/', 'delete import', 'jira', 'viec cua toi', '']) assert.ok(pageMatches(p, b, q, 'việc của tôi'), q);
  assert.ok(!pageMatches(p, b, 'tasks billing'));
});

test('rows and parts are laid without one over another', () => {
  const does = Array.from({ length: 6 }, (_, i) => ({ id: `j${i}`, kind: 'does', parts: [`p${i % 4}`] })), auto = [{ id: 'x', kind: 'auto', parts: ['p0', 'p1'] }], parts = [0, 1, 2, 3].map(i => ({ id: `p${i}` }));
  for (const [a, d, ps] of [[auto, does, parts], [auto, [], parts], [[], does.slice(0, 1), parts.slice(0, 1)]]) {
    const l = layBoard(a, d, ps), ys = [...l.rows.values()], at = [...l.parts.values()].sort((x, y) => x - y);
    assert.equal(l.rows.size, a.length + d.length); assert.equal(l.parts.size, ps.length);
    for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= ROW);
    for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= l.tall, `parts ${at}`);
    assert.ok(at[0] >= 0 && at.at(-1) + l.tall <= l.height + 0.01 && ys.at(-1) + ROW <= l.height);
  }
});

test('without the trial the page stays as it was, and with it nothing about the usual list is lost', () => {
  const read = p => readFileSync(new URL(p, import.meta.url), 'utf8'), flow = read('../src/components/c4/C4FeatureFlow.tsx'), view = read('../src/components/c4/ScreensView.tsx');
  assert.match(read('../src/hybrid/load.ts'), /loadScreensPilot = typeof __HYBRID_START__ !== 'undefined' && __HYBRID_START__ \? \(\) => import\('\.\/pilot\/ScreensPilot'\) : null/, 'a build without it does not carry it');
  assert.match(view, /screensDrawn = \(\) => !!loadScreensPilot && lookNow\(\) === 'new'/);
  assert.equal([...flow.matchAll(/screensDrawn\(\)/g)].length, 2, 'both ways in ask first');
  assert.equal([...view.matchAll(/<PilotFallback page="[^"]+" instead=\{usual\}>/g)].length, 2, 'a failure shows the usual page');
  const words = read('../src/hybrid/pilot/screen-words.ts'), [en, vi] = words.split('}, {').map(x => [...x.matchAll(/(?:^|[\s,{])([a-zA-Z_0-9]+): '/g)].map(k => k[1]).sort());
  assert.deepEqual(en, vi, 'every word is in both languages');
});
