import test from 'node:test';
import assert from 'node:assert/strict';
import { auditDiffers, canApply, movesToReview, originOf, parseRefinement, parseRefinementDetail, retryHelps } from '../src/features/architecture/refine-proposal.ts';
import { issuesFor } from '../src/features/architecture/issues.ts';
import { refineOutlook } from '../src/features/architecture/refine-mode.ts';
import { outlookText } from '../src/features/architecture/refine-words.ts';
import { localizeServerMessage, setLanguage } from '../src/i18n/index.ts';
import { githubFailure, githubFailureText } from '../src/features/github-sign-in.ts';

const changes = { files: 20, moved: 2, supported: 1, weaker: 0, unsupported: 1, moves: [
  { file: 'b.ts', from: 'M0', to: 'M1', linksFrom: 1, linksTo: 3, support: 'supported' }, { file: 'z.ts', from: 'M0', to: 'M1', linksFrom: 2, linksTo: 0, support: 'unsupported' },
] };
const raw = more => ({
  id: 'r1', status: 'pending', snapshotId: 's1', receipt: { accepted: true, attempts: [] }, audit: changes,
  comparison: { ...changes, current: { generator: 'cluster-only', confirmed: false }, components: [{ id: 'a', name: 'Billing', files: 3, from: [{ id: 'a', name: 'M0', files: 3 }] }], dropped: [], renamed: [] },
  requires: [], blocked: null, ...more,
});

test('a proposal is read as sent, and what the server leaves out is not made up', () => {
  const d = parseRefinementDetail(raw());
  assert.deepEqual([d.id, d.snapshotId, d.comparison.moved, d.comparison.unsupported], ['r1', 's1', 2, 1]);
  assert.deepEqual(movesToReview(d.comparison.moves).map(m => m.file), ['z.ts', 'b.ts'], 'a move without an import comes first');
  assert.deepEqual(originOf(d.comparison.components[0]), [{ name: 'M0', files: 3 }]);
  assert.deepEqual(originOf({ name: 'A', files: 1, from: [{ name: 'A', files: 1 }] }), []);
  assert.equal(parseRefinementDetail(raw({ comparison: { ...raw().comparison, moves: [{ file: 'a.ts', support: 'great' }] } })).comparison.moves[0].support, null);
  assert.equal(auditDiffers(d), false);
  assert.equal(auditDiffers(parseRefinementDetail(raw({ audit: { ...changes, moves: [] } }))), true);
  for (const bad of [null, undefined, {}, [], raw({ status: 'odd' }), raw({ snapshotId: undefined })]) assert.equal(parseRefinementDetail(bad), null);
});

test('it applies only when everything asked for is agreed to and nothing blocks it', () => {
  assert.equal(canApply(parseRefinementDetail(raw()), []), true);
  const manual = parseRefinementDetail(raw({ requires: ['replaces-manual', 'replaces-confirmed'] }));
  assert.equal(canApply(manual, []), false);
  assert.equal(canApply(manual, ['replaces-manual']), false);
  assert.equal(canApply(manual, ['replaces-confirmed', 'replaces-manual']), true);
  assert.equal(canApply(parseRefinementDetail(raw({ blocked: { code: 'GROUPING_CHANGED', message: 'x' } })), []), false);
  assert.equal(canApply(parseRefinementDetail(raw({ status: 'rejected', comparison: null })), []), false);
});

test('trying again is advised after a passing fault only', () => {
  for (const code of ['timeout', 'network', 'rate_limit', 'cancelled']) assert.equal(retryHelps({ fallback: { code, retryable: true } }), true, code);
  for (const code of ['verification', 'auth', 'billing', 'refusal', 'too_large']) assert.equal(retryHelps({ fallback: { code, retryable: true } }), false, code);
  assert.equal(retryHelps({ fallback: { code: 'timeout', retryable: false } }), false);
  assert.equal(retryHelps({}), false);
});

test('a run that was not used says so, and does not advise the same again', () => {
  assert.equal(parseRefinement({ id: 'r', status: 'great' }), null);
  const last = parseRefinement({ id: 'r', status: 'rejected', createdAt: '2026-12-31T00:00:00.000Z', fallback: { code: 'verification', retryable: false }, fallbackReason: null });
  const view = { components: [], edges: [], files: [] };
  const [issue] = issuesFor({ view, quality: null, receipt: { accepted: false, fallback: last.fallback }, kept: true, canEdit: true }).filter(i => i.type === 'ai-fallback');
  assert.match(issue.explanation, /Nothing of that run is in the map/);
  assert.match(issue.suggestion, /another model/);
  assert.doesNotMatch(issue.suggestion, /again later/);
});

test('a snapshot that cannot be regrouped says why, with the numbers', () => {
  const models = { models: [], defaultModelId: null, mode: null };
  const say = modeReason => outlookText(refineOutlook(models, { mode: 'name-only', modeReason }));
  assert.match(say({ kind: 'too-few-files', files: 15, minFiles: 16 }), /only names the components.*15 files.*at least 16/);
  assert.match(say({ kind: 'few-clusters', clusters: 5, minComponents: 8 }), /5 groups.*at least 8/);
  assert.match(say({ kind: 'few-clusters' }), /too few groups/);
  assert.doesNotMatch(outlookText(refineOutlook(models, { mode: 'refine' })), /checked against the dependencies/);
});

test('the ends of a refinement read in Vietnamese; a busy GitHub sign-in has its own words', async () => {
  await setLanguage('vi');
  await setLanguage('en');
  const vi = s => localizeServerMessage(s, undefined, 'vi');
  assert.match(vi('Proposal ready to review: Model X (attempt 2) · 1,200 tokens'), /^Có đề xuất để xem: Model X \(lần 2\)$/);
  assert.match(vi('Kept the current components: No answer passed.'), /giữ nguyên/);
  assert.match(vi('Completed without AI: No answer passed.'), /không dùng AI/);
  assert.match(githubFailureText(githubFailure('busy')).text, /Wait a few minutes/);
});
