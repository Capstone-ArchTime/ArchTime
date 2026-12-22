import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const {
  answerFeedback, assessmentText, assignmentStateLabel, behindVersion, canPause, canResume, draftFromPath, migrationLines, newDraft,
  payloadFromDraft, scoreText, versionLabel,
} = await import('../src/features/onboarding-view.ts');
const { applyPathDraft, sentenceLabel } = await import('../src/features/onboarding-guide.ts');

// F1 (plan versions, states, moving a learner), F2 (scored questions) and J2 (AI-written drafts) as the pages show them.

test('a limit on answers is told after a wrong one: tries left, then none', () => {
  assert.equal(answerFeedback({ correct: false, attempts: 1, attemptsLeft: 2 }).text, 'Not quite. 2 tries left.');
  assert.equal(answerFeedback({ correct: false, attempts: 2, attemptsLeft: 1 }).text, 'Not quite. 1 try left.');
  assert.equal(answerFeedback({ correct: false, attempts: 3, attemptsLeft: 0, completed: true }).text, 'No tries left on this question. It counts as answered wrong.');
  assert.equal(answerFeedback({ correct: false, attempts: 3, attemptsLeft: null }).text, 'Not quite. Read the step again and try another answer.', 'no limit: as before');
});

test('states, versions and what a mentor may do', () => {
  assert.deepEqual(['assigned', 'in_progress', 'completed', 'paused'].map(assignmentStateLabel), ['not started', 'in progress', 'finished', 'paused']);
  assert.deepEqual(['assigned', 'in_progress', 'completed', 'paused'].map(canPause), [true, true, false, false]);
  assert.deepEqual(['assigned', 'completed', 'paused'].map(canResume), [false, false, true]);
  assert.equal(versionLabel(3), 'v3');
  assert.equal(versionLabel(null), 'before versions');
  assert.equal(behindVersion(1, 2), true);
  assert.equal(behindVersion(null, 1), true, 'given before versions is behind the first version');
  assert.equal(behindVersion(2, 2), false);
  assert.equal(behindVersion(1, null), false);
});

test('scoring settings and a score in words', () => {
  assert.equal(assessmentText(undefined), 'no pass mark · unlimited tries · answer shown once answered right');
  assert.equal(assessmentText({ passingScore: 80, maxAttempts: 1, revealAnswers: 'never' }), 'pass mark 80% · 1 try per question · answer never shown to learners');
  assert.equal(scoreText({ questions: 4, finished: 4, correct: 3, score: 75, passed: false }), '3 of 4 questions right (75%) · not passed');
  assert.equal(scoreText({ questions: 2, finished: 1, correct: 1, score: 50, passed: null }), '1 of 2 questions right (50%)');
  assert.equal(scoreText({ questions: 0, finished: 0, correct: 0, score: null, passed: null }), '');
});

test('a migration preview in lines, leaving out what is empty', () => {
  const lines = migrationLines({
    userId: 'alice', fromVersion: 1, toVersion: 2,
    kept: [{ stepId: 'a', title: 'Billing' }], relearn: [{ stepId: 'b', title: 'Orders' }], added: [], removed: [{ stepId: 'c', title: 'Old step' }],
    progressBefore: { done: 2, total: 3, percent: 67 }, progressAfter: { done: 1, total: 3, percent: 33 },
  });
  assert.deepEqual(lines, ['Stays done: Billing', 'To learn again (changed): Orders', 'No longer in the path: Old step', 'Progress 2 of 3 steps → 1 of 3 steps']);
});

test('the scoring settings travel with the draft: defaults on a new path, the saved ones on an existing path', () => {
  assert.deepEqual(payloadFromDraft(newDraft()).assessment, { passingScore: null, maxAttempts: null, revealAnswers: 'after_correct' });
  const saved = { id: 'p', projectId: 'x', title: 'T', description: '', status: 'published', revision: 2, updatedAt: '', steps: [], assessment: { passingScore: 70, maxAttempts: 2, revealAnswers: 'after_final' } };
  assert.deepEqual(payloadFromDraft(draftFromPath(saved, i => `k${i}`)).assessment, saved.assessment);
});

test('an AI-suggested question becomes a question step; labelled lines are recognised', () => {
  const draft = {
    title: 'T', description: 'D', skippedComponents: [], droppedSteps: 0, unmappedFiles: 0, snapshot: { id: 's', hash: 'h', version: 'v', date: '' },
    steps: [
      { kind: 'component', componentId: 'orders', title: 'Read Orders', body: '[FACT] Orders takes orders.\n[INFERENCE] It may own refunds.' },
      { kind: 'question', title: 'Check: Orders', body: '', question: { prompt: 'Which?', options: ['Billing', 'Users'], correctIndex: 0, explanation: 'Orders calls Billing.' } },
    ],
  };
  const filled = applyPathDraft({ title: '', description: '', status: 'draft', steps: [] }, draft, () => 'k');
  assert.equal(filled.steps[1].kind, 'question');
  assert.deepEqual(filled.steps[1].question, { prompt: 'Which?', options: ['Billing', 'Users'], correctIndex: 0, explanation: 'Orders calls Billing.' });
  assert.deepEqual(filled.steps[0].body.split('\n').map(sentenceLabel), ['FACT', 'INFERENCE']);
  assert.equal(sentenceLabel('No label here.'), null);
});
