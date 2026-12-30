import test from 'node:test';
import assert from 'node:assert/strict';
import { fixBrief, importNote, recurrenceText } from '../src/features/conformance.ts';
import { answerFeedback, outcomeOf, outcomeTag, progressText, questionMarkText, scoreText, stepMark, triesText } from '../src/features/onboarding-view.ts';
import { aiPrivacyText } from '../src/features/ai-privacy.ts';

test('a problem that came back is the same rule and pair in a new finding, never "the same line"', () => {
  const back = { recurredAfter: '1ffe2321234', ruleName: 'Billing never reads Orders' };
  const text = recurrenceText({ ...back, recurrence: { after: '1ffe232', place: 'same-files' } });
  assert.match(text, /same rule and the same pair of components as a problem that commit 1ffe232 had fixed/);
  assert.match(text, /new finding; the earlier one stays resolved/);
  assert.match(text, /not necessarily on the same line/);
  assert.match(recurrenceText({ ...back, recurrence: { place: 'other-files' } }), /in other files than before/);
  assert.match(recurrenceText({ ...back, recurrence: { place: 'some-files' } }), /others are new/);
});

test('where it came back is left out when the server does not know', () => {
  const base = { recurredAfter: '1ffe2321234', ruleName: null };
  const plain = recurrenceText(base);
  assert.match(plain, /same kind of problem between the same two components/);
  for (const recurrence of [null, {}, { place: 'unknown' }, { place: 'toString' }]) assert.equal(recurrenceText({ ...base, recurrence }), plain);
  assert.equal(recurrenceText({ recurredAfter: null, ruleName: 'x' }), '');
});

test('an import says how it is written only when it is not a plain one', () => {
  const at = { from: 'a.ts', to: 'b.ts' };
  assert.equal(importNote(at), '');
  assert.equal(importNote({ ...at, typeOnly: true }), 'types only');
  assert.equal(importNote({ ...at, via: ['reexport'], typeOnly: true }), 're-export, types only');
  assert.equal(importNote({ ...at, via: ['require', 'dynamic'] }), 'require, dynamic import');
  assert.equal(importNote({ ...at, via: ['import-type'], typeOnly: true }), 'type import');
  assert.equal(importNote({ ...at, via: ['something-new', 'toString'] }), '');
  const brief = fixBrief({ type: 'undeclared-dependency', sourceName: 'A', targetName: 'B', ruleName: null, snapshotHash: 'abc', decision: null, importCount: 2, imports: [at, { ...at, via: ['reexport'] }] });
  assert.match(brief, /- a\.ts -> b\.ts\n- a\.ts -> b\.ts \(re-export\)$/);
});

test('three questions: a finished question that was wrong is not shown as right', () => {
  const score = (finished, correct) => ({ questions: 3, finished, correct, score: Math.round(correct / 3 * 100), passed: finished < 3 ? null : correct === 3 });
  const finished = { completed: true };
  assert.equal(stepMark({ completed: false }, 'question', score(0, 0)), 'open');
  assert.equal(stepMark(finished, 'material', score(3, 0)), 'done');
  assert.equal(stepMark({ ...finished, correct: false }, 'question', score(3, 2)), 'wrong');
  assert.equal(stepMark({ ...finished, correct: true }, 'question', score(3, 2)), 'right');
  assert.equal(stepMark(finished, 'question', score(3, 3)), 'right');
  assert.equal(stepMark(finished, 'question', score(2, 0)), 'wrong');
  assert.equal(stepMark(finished, 'question', score(3, 2)), 'answered', 'which one was wrong is not known, so it is not guessed');
  assert.equal(stepMark(finished, 'question', undefined), 'answered');
  assert.equal(questionMarkText('right', 1), 'right on the first try');
  assert.equal(questionMarkText('right', 2), 'right after 2 tries');
  assert.equal(questionMarkText('wrong', 2), 'wrong, no tries left');
  assert.equal(questionMarkText('answered', 1), 'finished in 1 try');
  assert.equal(questionMarkText('done', 0), '');
});

test('three questions: tries, progress and outcome as the project manager reads them', () => {
  assert.equal(triesText([1, 2, 1]), 'Tries by question: 1, 2, 1');
  assert.equal(triesText([1, 2, 0]), 'Tries by question: 1, 2, –');
  assert.equal(triesText([0, 0, 0]), '');
  assert.equal(triesText([]), '');
  const all = { done: 4, total: 4 }, passed = { questions: 3, finished: 3, correct: 3, score: 100, passed: true }, failed = { ...passed, correct: 2, score: 67, passed: false };
  assert.equal(progressText(all), '4 of 4 steps');
  assert.equal(outcomeTag(outcomeOf(all, passed)).label, 'completed and passed');
  assert.equal(outcomeTag(outcomeOf(all, failed)).label, 'completed, not passed');
  assert.equal(scoreText(passed), '3 of 3 questions right (100%) · passed');
  assert.equal(answerFeedback({ correct: false, attempts: 1, attemptsLeft: 1 }).text, 'Not quite. 1 try left.');
});

test('where a question to the AI goes is never promised before it is known', () => {
  assert.match(aiPrivacyText(null), /may be an outside service/);
  assert.match(aiPrivacyText({ name: 'm', host: '', external: false }), /may be an outside service/);
  assert.equal(aiPrivacyText({ name: 'claude', host: 'api.anthropic.com', external: true }), 'Model: claude. Your question and data of this workspace are sent to api.anthropic.com, an outside service.');
  assert.match(aiPrivacyText({ name: 'qwen3-vl:2b', host: '127.0.0.1:11434', external: false }), /inside the network of this server/);
});
