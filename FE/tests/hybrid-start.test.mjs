// The "Start here" pilot: off unless a build asks for it, always a way back, and nothing of the usual page lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveStartLook } from '../src/features/start-look.ts';
import { offered, shortName, suggestions } from '../src/hybrid/lib/suggest.ts';
import { extraVarsOver, EXTRA } from '../src/hybrid/ds/theme.ts';
import { THEMES } from '../src/theme/registry.ts';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const pilot = read('../src/hybrid/pilot/StartPilot.tsx'), tab = read('../src/components/onboarding/StartTab.tsx');

test('which page opens: the build decides whether there is a choice, then the person, then the build’s default', () => {
  for (const saved of [null, 'new', 'old', 'x']) for (const byDefault of [true, false]) assert.equal(resolveStartLook({ built: false, byDefault, saved }), 'old', 'a build without it has only the usual page');
  assert.equal(resolveStartLook({ built: true, byDefault: false, saved: null }), 'old');
  assert.equal(resolveStartLook({ built: true, byDefault: true, saved: null }), 'new');
  assert.equal(resolveStartLook({ built: true, byDefault: true, saved: 'old' }), 'old', 'going back holds');
  assert.equal(resolveStartLook({ built: true, byDefault: false, saved: 'new' }), 'new');
  assert.equal(resolveStartLook({ built: true, byDefault: false, saved: { look: 'new' } }), 'old', 'a value it does not know is no choice');
});

test('a production build has the pilot only when told so', () => {
  const vite = read('../vite.config.ts'), load = read('../src/hybrid/load.ts');
  assert.match(vite, /command === 'serve' \? 'opt-in' : 'off'/);
  assert.match(load, /&& __HYBRID_START__ \? \(\) => import\('\.\/pilot\/StartPilot'\) : null/, 'the constant is read at the import itself, so the bundler drops it');
  for (const f of ['../src/pages/developer-analyst/ArchitectureWorkspace.tsx', '../src/components/onboarding/StartTab.tsx']) assert.doesNotMatch(read(f), /from '@\/hybrid\/(?!load)/, f);
});

test('the usual page stands behind it: without the pilot, by choice, and when the pilot fails', () => {
  assert.match(tab, /if \(!StartPilot\) return usual;/); assert.match(tab, /look === 'old'/); assert.match(tab, /<PilotFallback page="Start here" instead=/); assert.match(read('../src/components/PilotFallback.tsx'), /getDerivedStateFromError/);
  assert.match(tab, /<WorkspaceStart \{\.\.\.props\} \/>/, 'with everything it was given');
});

test('every way the usual page opens is on the pilot too', () => {
  const usual = read('../src/components/onboarding/WorkspaceStart.tsx');
  for (const view of [usual,pilot]) assert.doesNotMatch(view, /mentorHref\(/, 'Use the shared panel without leaving onboarding');
  for (const call of ['onContainers', 'onMap', 'onChallenge', 'onMine', 'onComponent', 'learningHref(', 'useAskAi()', 'askAi.ask(', "projectHref(projectId, '/compare'", '<WhereToStart', 'featureLink(why)', 'keyDecisions(', 'peopleToAsk', 'pathOfWorkspace(', 'shownStyles(', 'EVOLUTION_MARK', 'projectRoleLabel('])
    // The pilot draws the same list from the guide it has checked (ReadingOrder), instead of asking for one again.
    { assert.ok(usual.includes(call) || call === 'peopleToAsk', `usual: ${call}`); assert.ok(pilot.includes(call === '<WhereToStart' ? '<ReadingOrder' : call), `pilot: ${call}`); }
  // FeatureEntries: a question, another one, every screen, the search.
  for (const way of ["onFlow({ mode: 'screens' })", 'onFlow({ mode: undefined })']) assert.ok(pilot.includes(way), way);
  assert.doesNotMatch(pilot, /ArchTime chọn|archtime\b/i, 'nothing of one repository is written in the page');
});

const feature = (id, over = {}) => ({ id, from: 'screen', trigger: 'action', verb: 'load', resource: id, shared: 1, screen: { id: `s-${id}`, name: id, path: `/${id}`, container: 'web' }, action: { id: 'a', name: 'Save', labelSource: 'text' }, call: { id: 'c', agreement: 'agrees' }, entry: { container: 'api', id: `e-${id}`, method: 'GET', path: `/${id}`, component: 'X' }, ...over });
test('a repository without checked notes is asked about its own features, and none is an empty list', () => {
  const list = ['orders', 'carts', 'users'].map(x => feature(x));
  assert.deepEqual(offered(list, []).map(f => f.id).sort(), suggestions(list, [], 5).map(f => f.id).sort());
  assert.deepEqual(offered([], []), []);
});

test('a folder standing for a part is said shortly in the simple view; a part’s name is left as it is', () => {
  assert.equal(shortName('src/main/java/org/apache/commons/cli'), 'cli');
  for (const name of ['Architecture / LLM', 'Database / Models / Users', 'FE', 'a/b']) assert.equal(shortName(name), name);
});

test('over a theme that is not Hybrid’s, its extra colours come from that theme', () => {
  for (const scheme of ['dark', 'light']) { const vars = extraVarsOver(scheme); assert.deepEqual(Object.keys(vars).sort(), Object.keys(EXTRA[scheme]).map(k => `--hy-${k}`).sort()); for (const [k, v] of Object.entries(vars)) for (const [, t] of v.matchAll(/--at-([\w-]+)/g)) for (const theme of THEMES) assert.ok(theme.tokens[t], `${k}: ${theme.id} has ${t}`); }
});
