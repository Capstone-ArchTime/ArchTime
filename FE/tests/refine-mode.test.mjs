import test from 'node:test';
import assert from 'node:assert/strict';
import { refineOutlook } from '../src/features/architecture/refine-mode.ts';
import { outlookText } from '../src/features/architecture/refine-words.ts';

const models = more => ({ models: [], defaultModelId: null, recommendedModelId: null, allowUserModelChoice: true, mode: 'refine', files: 40, serverDefault: null, ...more });

test('the chosen model decides the mode, with the reason in numbers', () => {
  const o = refineOutlook(models(), { mode: 'name-only', modeReason: { kind: 'request-limit', need: 9000, limit: 6000 } });
  assert.deepEqual([o.mode, o.reason, o.blocked], ['name-only', { kind: 'request-limit', need: 9000, limit: 6000 }, false]);
  assert.match(outlookText(o), /only names the components.*9,000 tokens.*6,000 per request/);
  assert.match(outlookText(refineOutlook(models(), undefined)), /move some files/);
});

test('an older server only knows the size of the snapshot; without a mode nothing is said', () => {
  const o = refineOutlook(models({ mode: 'name-only', files: 900 }), undefined);
  assert.deepEqual(o.reason, { kind: 'files', files: 900 });
  assert.match(outlookText(o), /too many files/);
  assert.equal(outlookText(refineOutlook(models({ mode: null }), undefined)), '');
  assert.deepEqual(refineOutlook(null, undefined), { mode: null, reason: null, credit: null, blocked: false });
});

test('used-up credit blocks only where credit is enforced, and an unreadable credit never blocks', () => {
  const credit = { enforced: true, exhausted: true, owner: 'organization', organizationId: 'o1', resetsAt: '2027-01-01T00:00:00.000Z' };
  assert.equal(refineOutlook(models({ credit }), undefined).blocked, true);
  assert.equal(refineOutlook(models({ credit }), undefined).credit.organizationId, 'o1');
  assert.equal(refineOutlook(models({ credit: { ...credit, enforced: false } }), undefined).blocked, false);
  assert.equal(refineOutlook(models({ credit: { exhausted: true } }), undefined).blocked, false);
});
