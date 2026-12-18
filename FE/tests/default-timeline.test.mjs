// Decision Q-30 (review ARCH-03 / BIZ-02): the Architecture Map shows the newest mined commit of the default branch by
// default, says so in its header (and when the branch's tip is not mined yet), and follows components along that branch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { describeTimeline, parseOverview, parseTimeline } from '../src/features/architecture/overview.ts';
import { lineageNote, parseLineage } from '../src/features/architecture/evolution.ts';

const head = 'c'.repeat(40);

test('the header says which branch is shown, and when its tip is not mined yet', () => {
  assert.deepEqual(describeTimeline(parseTimeline({ basis: 'default-branch', branch: 'main', head, headMined: true })), { kind: 'tip', branch: 'main', head: '' });
  assert.deepEqual(describeTimeline(parseTimeline({ basis: 'default-branch', branch: 'main', head, headMined: false })), { kind: 'behind', branch: 'main', head: 'ccccccc' });
  assert.deepEqual(describeTimeline(parseTimeline({ basis: 'latest-date', branch: null, head: null, headMined: false })), { kind: 'date', branch: '', head: '' });
  assert.equal(describeTimeline(parseTimeline(undefined)), null, 'a snapshot the user picked, or an older server: nothing to say');
  assert.equal(parseTimeline({ basis: 'newest', branch: 'main' }), undefined, 'an answer not understood is left out');
});

test('the overview keeps a well-formed timeline and drops one it does not understand', () => {
  const overview = (timeline) => parseOverview({
    snapshot: { id: 's', hash: 'h', title: 't', date: '2026-10-01' },
    identification: { coverage: { connected: 0, files: 0, ratio: 0 }, scopes: [], thresholds: { weakBelowCoverage: 0.4, strongCoverage: 0.7 } },
    folder: { depth: 1, view: null, validation: null }, suitability: null, ...(timeline ? { timeline } : {}),
  });
  assert.deepEqual(overview({ basis: 'default-branch', branch: 'main', head, headMined: false }).timeline, { basis: 'default-branch', branch: 'main', head, headMined: false });
  assert.equal('timeline' in overview({ basis: 'odd' }), false);
  assert.equal('timeline' in overview(null), false);
});

test('the lineage says which branch it follows and how many groupings sit off it', () => {
  const base = { snapshots: [], lineages: [], byComponent: {}, steps: [] };
  assert.deepEqual(parseLineage({ ...base, timeline: { basis: 'default-branch', branch: 'main', offTimeline: 2 } }).timeline, { basis: 'default-branch', branch: 'main', offTimeline: 2 });
  assert.deepEqual(parseLineage({ ...base, timeline: { basis: 'latest-date', branch: null, offTimeline: -1 } }).timeline, { basis: 'latest-date', branch: null, offTimeline: 0 });
  assert.equal('timeline' in parseLineage(base), false, 'an older server says nothing');
});

// Review PR3-03: the default branch was read but none of its commits is mined; the page says so instead of naming a branch.
test('the header warns when the default branch has no mined commit and the newest snapshot by date is shown', () => {
  const t = parseTimeline({ basis: 'default-branch-unmined', branch: 'main', head, headMined: false });
  assert.deepEqual(t, { basis: 'default-branch-unmined', branch: 'main', head, headMined: false });
  assert.deepEqual(describeTimeline(t), { kind: 'unmined', branch: 'main', head: 'ccccccc' });
});

// Review PR3-01 / PR3-02: off the default branch is what the server says of the snapshot, never "not in the lineage's
// window"; with nothing grouped on the branch, the page says that nothing is followed.
test('the evolution note comes from the snapshot\'s own place on the timeline, not from the lineage window', () => {
  const followed = (snapshots) => ({ snapshots, lineages: [], byComponent: {}, steps: [], timeline: { basis: 'default-branch', branch: 'main', offTimeline: 1 } });
  const window = followed([{ id: 'n1', hash: 'n1', title: '', date: '' }, { id: 'n2', hash: 'n2', title: '', date: '' }]);
  const old = { id: 'old', hash: 'old', title: '', date: '', onTimeline: true };
  assert.equal(lineageNote(window, old, false), null, 'an old commit of main beyond the window is not "off the branch"');
  assert.equal(lineageNote(window, { ...old, onTimeline: false }, false), 'off-timeline');
  assert.equal(lineageNote(followed([]), { ...old, onTimeline: false }, false), 'off-timeline');
  assert.equal(lineageNote(followed([]), { id: 'q', hash: 'q', title: '', date: '' }, false), 'no-line');
  assert.equal(lineageNote(window, { ...old, onTimeline: false }, true), null, 'an evolution is shown instead');
  const byDate = { ...window, timeline: { basis: 'latest-date', branch: null, offTimeline: 0 } };
  assert.equal(lineageNote(byDate, { ...old, onTimeline: false }, false), null, 'nothing to say before mining read the branch');
  assert.equal(lineageNote(null, old, false), null);
});

// Review M-02: the server knows a commit's place on the default branch's first-parent line, not which branches hold it
// (a commit merged in through a second parent is in main's history yet off that line). The page says only the former.
test('timeline messages speak of the first-parent line, never of branch membership, in English and Vietnamese', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/pages/developer-analyst/ArchitectureWorkspace.tsx', import.meta.url), 'utf8');
  const text = key => [...src.matchAll(new RegExp(`\\b${key}: '([^']*)'`, 'g'))].map(m => m[1]);
  for (const key of ['tlTipHelp', 'tlUnminedHelp', 'noLineMapped', 'offTimeline', 'offTimelineCount']) {
    const [en, vi] = text(key);
    assert.ok(en && vi, `${key} has both languages`);
    assert.match(en, /first-parent line/, `${key} (EN)`);
    assert.match(vi, /dòng first-parent/, `${key} (VI)`);
    assert.doesNotMatch(en, /other branch|another branch|not on \{branch\}/, `${key} (EN) claims no branch membership`);
    assert.doesNotMatch(vi, /nhánh khác|thuộc nhánh/, `${key} (VI) claims no branch membership`);
  }
  assert.match(text('offTimeline')[1], /Bạn vẫn có thể mở và so sánh commit này/);
});
