import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { parseRepositoryOverview, languageShares, recentMonths } = await import('../src/features/repository-overview.ts');
const { parseWorkspace } = await import('../src/features/workspace-summary.ts');

const raw = (over = {}) => ({ languages: [{ language: 'TypeScript', bytes: 716, files: 7 }, { language: 'JavaScript', bytes: 277, files: 9 }, { language: 'CSS', bytes: 4, files: 1 }, { language: 'HTML', bytes: 3, files: 1 }], files: 30, bytes: 5000, technologies: [{ name: 'React', kind: 'framework' }], license: 'MIT', about: { text: 'A shop.', from: 'README' }, contributors: { count: 2, top: [{ name: 'Mai', commits: 4 }] }, tags: 1, latestTag: { name: 'v1', date: '2026-01-02T00:00:00Z' }, branch: 'main', ...over });

test('an overview is read defensively; without one the workspace says so with null', () => {
  assert.equal(parseWorkspace({ id: 'p', name: 'Shop' }).overview, null);
  assert.equal(parseWorkspace({ id: 'p', name: 'Shop', overview: raw() }).overview.license, 'MIT');
  const o = parseRepositoryOverview(raw({ technologies: [{ name: 'X', kind: 'unknown' }, null, { name: 'Vite', kind: 'tooling' }], contributors: null, latestTag: { name: 'v1', date: 'not a date' }, files: -3, about: { text: ' ' } }));
  assert.deepEqual(o.technologies, [{ name: 'Vite', kind: 'tooling' }]);
  assert.deepEqual([o.contributors, o.latestTag, o.files, o.about], [{ count: 0, top: [] }, { name: 'v1', date: null }, 0, null]);
  assert.equal(parseRepositoryOverview({ files: 3 }), null);
});

test('the bar names the languages by size and gathers those under 1 %', () => {
  const { by, rows } = languageShares(parseRepositoryOverview(raw()), null);
  assert.equal(by, 'size');
  assert.deepEqual(rows.map(r => [r.language, Number(r.share.toFixed(3)), r.files]), [['TypeScript', 0.716, 7], ['JavaScript', 0.277, 9], [null, 0.007, 2]]);
  assert.ok(Math.abs(rows.reduce((s, r) => s + r.share, 0) - 1) < 1e-9);
});

test('a single small language keeps its name, and no more than six are named', () => {
  const one = languageShares(parseRepositoryOverview(raw({ languages: [{ language: 'Java', bytes: 999, files: 5 }, { language: 'Shell', bytes: 1, files: 1 }] })), null).rows;
  assert.deepEqual(one.map(r => r.language), ['Java', 'Shell']);
  const many = languageShares(parseRepositoryOverview(raw({ languages: Array.from({ length: 9 }, (_, i) => ({ language: `L${i}`, bytes: 100 - i, files: 1 })) })), null).rows;
  assert.equal(many.length, 7);
  assert.equal(many[6].language, null);
});

test('a workspace scanned by an older version is measured by its number of files, never as a size', () => {
  const { by, rows } = languageShares(null, { languages: [{ language: 'Java', files: 3 }, { language: 'Kotlin', files: 1 }] });
  assert.equal(by, 'files');
  assert.deepEqual(rows.map(r => [r.language, r.share]), [['Java', 0.75], ['Kotlin', 0.25]]);
  assert.deepEqual(languageShares(null, null).rows, []);
});

test('the activity shows the last twelve months, quiet ones as zero', () => {
  assert.deepEqual(recentMonths([{ month: '2025-11', commits: 4 }, { month: '2026-02', commits: 1 }]),
    [{ month: '2025-11', commits: 4 }, { month: '2025-12', commits: 0 }, { month: '2026-01', commits: 0 }, { month: '2026-02', commits: 1 }]);
  const long = recentMonths([{ month: '2020-01', commits: 9 }, { month: '2026-02', commits: 1 }]);
  assert.deepEqual([long.length, long[0].month, long[11].month], [12, '2025-03', '2026-02']);
  assert.deepEqual(recentMonths([]), []);
});
