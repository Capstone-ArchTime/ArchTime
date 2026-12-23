// Phase 3.1 and 3.2 of the trial: one checked reading order for the whole of "Start here", one way into Compare, an
// introduction that says what the journey does, and Feature Journey in the new look without a step added or lost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { checkedGuide, guideOf } from '../src/hybrid/lib/guide.ts';
import { answerParts, placeOf, sceneArt, stretches, within } from '../src/hybrid/lib/journey.ts';
import { ART } from '../src/hybrid/assets/registry.ts';
import { playSeconds, SCENE_MS } from '../src/features/c4/story.ts';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const pilot = read('../src/hybrid/pilot/StartPilot.tsx'), order = read('../src/components/onboarding/WhereToStart.tsx'), journey = read('../src/hybrid/pilot/JourneyPilot.tsx');
const stage = read('../src/components/c4/JourneyStage.tsx'), view = read('../src/components/c4/JourneyView.tsx');

const A = { id: 'a', hash: 'aaaaaaa', fullHash: 'a'.repeat(40) }, B = { id: 'b', hash: 'bbbbbbb', fullHash: 'b'.repeat(40) };
const guide = s => ({ snapshot: { id: s.id, hash: s.hash }, steps: [] });
const later = () => { let done, fail; const p = new Promise((a, b) => { done = a; fail = b; }); return { p, done, fail }; };

test('A is on view, B is chosen, B has not answered: A’s reading order is not shown for B', async () => {
  const held = { key: 'w|a|0', value: await checkedGuide(Promise.resolve(guide(A)), A) };
  assert.equal(guideOf('w|a|0', held).status, 'ready');
  assert.deepEqual(guideOf('w|b|0', held), { status: 'loading' });
  assert.deepEqual(guideOf('other|a|0', held), { status: 'loading' }, 'nor another workspace’s');
});

test('B was asked for and the server answers with A: it is not shown, and said', async () => {
  assert.deepEqual(await checkedGuide(Promise.resolve(guide(A)), B), { status: 'none', why: 'other' });
  assert.deepEqual(await checkedGuide(Promise.resolve({ ...guide(B), snapshot: { id: 'b', hash: 'aaaaaaa' } }), B), { status: 'none', why: 'other' }, 'the right name on the wrong commit');
  assert.equal((await checkedGuide(Promise.resolve(guide(B)), B)).status, 'ready');
  const slow = later(), asked = checkedGuide(slow.p, B); slow.fail(new Error('down')); assert.deepEqual(await asked, { status: 'none', why: 'failed' });
});

test('the snapshot is not known yet: nothing is asked for and nothing is shown', () => {
  assert.deepEqual(guideOf('', { key: '', value: { status: 'ready', guide: guide(A) } }), { status: 'none' });
  const hook = read('../src/hybrid/data/useGuide.ts');
  assert.match(hook, /!step \? ''/); assert.ok(hook.indexOf('if (!key) return;') < hook.indexOf('getOnboardingGuide(h.id'), 'the request comes after');
});

test('“Reading order” draws the page’s own checked guide and asks for none', () => {
  assert.doesNotMatch(pilot, /<WhereToStart|getOnboardingGuide/); assert.match(pilot, /\{guide \? <ReadingOrder guide=\{guide\}/); assert.equal(pilot.match(/useGuide\(/g).length, 1);
  const drawn = order.slice(order.indexOf('export function ReadingOrder')); assert.doesNotMatch(drawn, /useEffect|getOnboardingGuide|fetch/);
  assert.match(order, /read\?\.projectId === projectId/, 'the usual page keeps its own with its workspace');
});

test('both ways into Compare name the same snapshot', () => {
  const target = /projectHref\(projectId, '\/compare'[^)]*\)/g; assert.deepEqual(pilot.match(target), ["projectHref(projectId, '/compare', { view: 'timeline', target: compared })"], 'written once');
  assert.equal(pilot.match(/to=\{compareTo\}/g).length, 2);
  // No snapshot known, no way in: neither the card nor the button may open Compare without naming what is compared.
  assert.match(pilot, /const compareTo = compared && projectHref/); assert.match(pilot, /const compared = step\?\.id \?\? \(read\.status === 'loading' \? snapshotId : undefined\);/);
  assert.match(pilot, /\{compareTo \? <Action size="s" to=\{compareTo\} data-compare>.*: <Action size="s" disabled/); assert.match(read('../src/hybrid/parts/StartParts.tsx'), /return to \? <Link to=\{to\}.*: <div className=/s);
});

test('the introduction gives the time of playing it, by the clock the journey plays by, and says it is only then', () => {
  assert.equal(playSeconds(10), 30); assert.equal(playSeconds(10), Math.round(9 * SCENE_MS / 5000) * 5); assert.equal(playSeconds(1), 5);
  assert.match(stage, /goScene\(cur \+ 1\), SCENE_MS\)/); assert.match(read('../src/hybrid/parts/StartParts.tsx'), /playSeconds\(count\)/);
  const words = read('../src/hybrid/words.ts'); assert.match(words, /runs: 'khoảng \{n\} giây khi phát tự động'/); assert.doesNotMatch(words, /tự chạy trong khoảng/);
  assert.match(stage, /\[play\w*, setPlaying\] = useState\(false\)/, "opened standing still"); assert.match(read('../src/hybrid/pilot/words.ts'), /play: 'Phát tự động'/);
});

const LANE = { screen: 'web', trigger: 'web', client: 'web', request: 'server', handler: 'server', 'use-case': 'server', callback: 'server', service: 'server', code: 'server', data: 'data', external: 'data', async: 'server', unresolved: 'server' };
const scenes = (roles, unsure = []) => roles.map((role, index) => ({ index, role, lane: LANE[role], basis: unsure.includes(index) ? 'INFERENCE' : 'FACT', steps: [{ node: { name: role } }] }));

test('every kind of step has a picture of its own, and the file is there', () => {
  const art = Object.keys(LANE).map(role => sceneArt(scenes([role])[0]));
  for (const a of [...art, 'page-open', 'answer']) { assert.ok(ART.includes(a), a); assert.ok(existsSync(new URL(`../src/hybrid/assets/img/${a}.webp`, import.meta.url)), a); }
  assert.equal(new Set(art).size, art.length, 'no two kinds look alike');
  const t = scenes(['trigger'])[0]; assert.equal(sceneArt(t, true), 'page-open', 'nobody presses a page that asks as it opens'); assert.equal(sceneArt(t, false), 'click');
});

test('the places of the journey hold every scene once, in order, and what is outside is not called data', () => {
  const s = scenes(['screen', 'trigger', 'request', 'handler', 'data', 'external', 'service']);
  const p = stretches(s); assert.deepEqual(p.flatMap(x => x.scenes), s.map(x => x.index)); assert.deepEqual(p.map(x => x.place), ['web', 'server', 'data', 'outside', 'server']);
  assert.equal(placeOf(s[5]), 'outside'); assert.deepEqual(stretches([]), []);
});

test('the answer is made of scenes that were told, in their order, and counts what is not sure', () => {
  const s = scenes(['screen', 'trigger', 'client', 'request', 'handler', 'use-case', 'service', 'data'], [2, 3, 7]), a = answerParts(s);
  assert.deepEqual(a, { stops: [1, 3, 6, 7], start: 1, request: 3, end: 7, server: 3, unsure: 3 });
  for (const roles of [['request'], ['request', 'handler'], ['screen', 'trigger', 'request'], ['handler', 'unresolved'], ['screen'], []]) {
    const list = scenes(roles), r = answerParts(list);
    assert.ok(r.stops.every((x, i) => list[x] && (i === 0 || x > r.stops[i - 1])), roles.join()); if (roles.length) assert.ok(r.stops.length, roles.join());
  }
  assert.equal(answerParts(scenes(['request'])).end, undefined, 'one scene is not said twice');
});

test('a headline inside a sentence keeps the names it starts with', () => {
  assert.equal(within('Bạn bấm “PDF”'), 'bạn bấm “PDF”'); assert.equal(within('MongoDB trả lời'), 'MongoDB trả lời'); assert.equal(within('GET /api'), 'GET /api'); assert.equal(within('Đọc dữ liệu'), 'đọc dữ liệu');
});

test('the new journey only draws: scenes, words, evidence and playing stay with JourneyStage, the usual look behind it', () => {
  assert.doesNotMatch(journey, /buildScenes|setInterval|setTimeout|fetch\(|localStorage/); assert.match(stage, /tiles=\{scenes\.map/, 'every scene is handed over');
  assert.match(view, /if \(!loadJourneyPilot \|\| look === 'old'\) return usual;/); assert.match(view, /<PilotFallback page="Feature Journey" instead=\{usual\}>/); assert.match(read('../src/hybrid/look.ts'), /readStartLook\(\)/, 'the same choice as Start here'); assert.match(view, /useState<StartLook>\(lookNow\)/);
  assert.match(read('../src/hybrid/load.ts'), /&& __HYBRID_START__ \? \(\) => import\('\.\/pilot\/JourneyPilot'\) : null/);
  assert.doesNotMatch(journey, /capstone|OnboardingGuide|\/api\//i, 'nothing of one repository is written in it');
});

test('one question from Start here to the answer: both pages take its words from one place', () => {
  assert.match(read('../src/hybrid/parts/StartParts.tsx'), /ask\(m, w, askedOfFeature\(f\)/); assert.match(journey, /ask\(h, w, askedOfStage\(screen, flow\.entry\)/); assert.match(journey, /data-question>\{question\}/);
});
