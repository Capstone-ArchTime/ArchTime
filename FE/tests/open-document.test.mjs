import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { askBody, documentFocus, focusPayload, quickExplain, readFocus, sameFocus, suggestedQuestions } from '../src/features/ask-ai.ts';
import { fromStored, hasDocument, labelCheckNote, lastDocument, readLabelCheck } from '../src/features/chat-history.ts';
import { readAnswerDocument } from '../src/features/document-sources.ts';
import { createMentorStore, documentPending, questionFocus } from '../src/features/mentor-store.ts';
import { createReaderStore, pathDocuments } from '../src/features/reader-store.ts';
import { localizeServerMessage, setLanguage } from '../src/i18n/index.ts';

// Which document a question is about: the one in front of the person, never the workspace in its place.

const A = { fileId: 'fa', name: 'Old policy.pdf', stepId: 's1' }, B = { fileId: 'fb', name: 'New policy.pdf', stepId: 's2' };
const page = '/p/p1/learning/path';
const mentor = (answer = () => ({})) => {
  const bodies = [];
  const store = createMentorStore({
    ask: async (_, body) => { bodies.push(structuredClone(body)); return { answer: 'a', conversation: { id: 'chat' }, ...answer(body) }; },
    load: async () => stored,
  });
  let stored = [];
  store.setAccount('u'); store.setRoute('p1', page);
  return { store, bodies, save: messages => { stored = messages; }, about: () => questionFocus(store.get('p1'))?.fileId ?? null };
};

test('the open document goes with the question; another file, by its tab or by a source, goes with the next one', async () => {
  const { store, bodies } = mentor();
  store.setReading('p1', A, 'ready', 'path'); await store.send('p1', 'days?');
  store.setReading('p1', B, 'ready', 'path'); await store.send('p1', 'and here?');
  assert.deepEqual(bodies.map(b => b.focus), [A, B].map(d => ({ kind: 'learning', id: d.stepId, name: d.name, pathId: 'path', fileId: d.fileId })));
  assert.equal(bodies[1].conversationId, 'chat');
});

test('the open document comes before the step chosen on the page, which is there again when nothing was asked', () => {
  const { store, about } = mentor();
  store.setFocus('p1', page, documentFocus(A, 'path'));
  store.setReading('p1', B, 'ready', 'path');
  assert.equal(about(), 'fb');
  store.setReading('p1', null);
  assert.equal(about(), 'fa');
});

test('nothing is sent while the path of the document is looked up, when it has none, or when that could not be checked', async () => {
  for (const state of ['finding', 'none', 'failed']) {
    const { store, bodies } = mentor();
    store.setReading('p1', A, state);
    store.setInput('p1', 'days?');
    assert.ok(documentPending(store.get('p1')));
    await store.send('p1', 'days?');
    assert.equal(bodies.length, 0, state);
    assert.equal(store.get('p1').input, 'days?', 'the question is still in the box');
    store.dropFocus('p1');
    await store.send('p1', 'general');
    assert.equal(bodies.length, 1, 'the person chose to ask about the workspace');
    assert.equal('focus' in bodies[0], false, 'no document was ever in this conversation');
  }
  const { store } = mentor();
  store.setReading('p1', A, 'ready');
  assert.ok(documentPending(store.get('p1')), 'ready without a path is not ready');
});

test('follow-ups stay on the document after the reader closes and on other pages, until it is taken out', async () => {
  const { store, bodies, about } = mentor();
  store.setReading('p1', A, 'ready', 'path'); await store.send('p1', 'one');
  store.setReading('p1', null); await store.send('p1', 'two');
  store.setRoute('p1', '/p/p1/tasks');
  assert.equal(about(), 'fa');
  await store.send('p1', 'three');
  assert.deepEqual(bodies.map(b => b.focus.fileId), ['fa', 'fa', 'fa']);
  store.dropFocus('p1');
  assert.equal(about(), null);
  await store.send('p1', 'four'); await store.send('p1', 'five');
  assert.deepEqual(bodies.slice(3).map(b => b.focus), [null, null], 'the server is told, or it would go on with the document');
  store.setFocus('p1', '/p/p1/tasks', { kind: 'jira', id: 'AT-1', name: 'Task' });
  await store.send('p1', 'six');
  assert.equal(bodies[5].focus.kind, 'jira');
  store.reset('p1');
  store.setFocus('p1', '/p/p1/tasks', null);
  await store.send('p1', 'new chat');
  assert.equal('focus' in bodies[6], false);
});

test('taken out while it is open, the document stays out until it is asked about again or another one opens', () => {
  const { store, about } = mentor();
  store.setReading('p1', A, 'ready', 'path'); store.dropFocus('p1');
  assert.equal(about(), null);
  assert.equal(documentPending(store.get('p1')), false);
  store.setReading('p1', A, 'ready', 'path', 2);
  assert.equal(about(), null, 'the same document told again');
  store.askReading('p1'); assert.equal(about(), 'fa');
  store.dropFocus('p1'); store.setReading('p1', B, 'ready', 'path'); assert.equal(about(), 'fb');
});

test('the whole path is read only when the person says so, and another file starts with itself again', async () => {
  const { store, bodies } = mentor();
  store.setReading('p1', A, 'ready', 'path', 2); await store.send('p1', 'one');
  store.setWholePath('p1', true); store.setReading('p1', A, 'ready', 'path', 2); await store.send('p1', 'two');
  store.setWholePath('p1', false); await store.send('p1', 'three');
  store.setWholePath('p1', true); store.setReading('p1', B, 'ready', 'path', 2); await store.send('p1', 'four');
  store.setReading('p1', null); store.setWholePath('p1', true); await store.send('p1', 'five');
  assert.deepEqual(bodies.map(b => [b.focus.fileId, b.focus.scope]), [['fa', undefined], ['fa', 'path'], ['fa', undefined], ['fb', undefined], ['fb', 'path']]);
});

test('asking again after a failure keeps the document of that question', async () => {
  let fail = true;
  const bodies = [], store = createMentorStore({ ask: async (_, body) => { bodies.push(body); if (fail) throw new Error('lost'); return { answer: 'a', conversation: null }; } });
  store.setAccount('u'); store.setRoute('p1', page);
  store.setReading('p1', A, 'ready', 'path'); await store.send('p1', 'one');
  store.setReading('p1', B, 'ready', 'path'); fail = false; await store.retry('p1');
  assert.deepEqual(bodies.map(b => b.focus.fileId), ['fa', 'fa']);
});

test('a saved conversation goes on with its last document, under the name the server gives it', async () => {
  const { store, bodies, save, about } = mentor();
  const at = '2027-01-01T08:00:00.000Z', q = (content, focus) => ({ role: 'user', content, createdAt: at, ...(focus ? { focus } : {}) }), a = document => ({ role: 'assistant', content: 'a', createdAt: at, ...(document ? { document } : {}) });
  save([q('1', { kind: 'learning', id: 's1', name: 'Step one', pathId: 'path' }), a({ fileId: 'fa', name: 'Old policy.pdf', scope: 'open' }), q('2', { kind: 'learning', id: '', pathId: 'path', fileId: 'fb', scope: 'path' }), a({ fileId: 'fb', name: 'New policy.pdf', scope: 'path' })]);
  assert.ok(await store.open('p1', 'chat'));
  assert.deepEqual(store.get('p1').messages.filter(m => m.role === 'user').map(m => [m.focus.fileId, m.focus.name]), [['fa', 'Old policy.pdf'], ['fb', 'New policy.pdf']]);
  assert.equal(about(), 'fb');
  await store.send('p1', '3');
  assert.deepEqual(bodies[0].focus, { kind: 'learning', name: 'New policy.pdf', pathId: 'path', fileId: 'fb', scope: 'path' });
  save([q('1', { kind: 'learning', id: 's1', name: 'x', pathId: 'path', fileId: 'fa' }), a(), q('2'), a()]);
  await store.open('p1', 'chat');
  assert.equal(about(), null, 'the last question was about the workspace');
  assert.ok(hasDocument(store.get('p1').messages));
});

test('an account change leaves no document behind', () => {
  const { store } = mentor();
  store.setReading('p1', A, 'ready', 'path'); store.setAccount('other');
  assert.equal(store.get('p1').reading, null);
});

test('what is sent of a document: its file, step and path; `scope` only for the whole path', () => {
  const focus = documentFocus(A, 'path');
  assert.deepEqual(focusPayload({ ...focus, scope: 'path' }), { kind: 'learning', id: 's1', name: 'Old policy.pdf', pathId: 'path', fileId: 'fa', scope: 'path' });
  assert.equal('id' in focusPayload(documentFocus({ fileId: 'f', name: 'n' }, 'path')), false);
  assert.deepEqual(focusPayload({ kind: 'learning', id: 's', name: 'n', pathId: 'path', scope: 'path' }), { kind: 'learning', id: 's', name: 'n', pathId: 'path' });
  assert.equal(readFocus({ kind: 'learning', name: 'n', pathId: 'path' }), null, 'neither a step nor a file');
  assert.equal(readFocus({ kind: 'jira', id: 'A-1', fileId: 'f', scope: 'path' }).fileId, undefined);
  assert.equal(sameFocus(focus, { ...focus, id: 'other', scope: 'path' }), true);
  assert.equal(sameFocus(focus, documentFocus({ ...B, name: A.name }, 'path')), false, 'two files of one name are two documents');
  assert.deepEqual(askBody([], null, null, undefined, true).focus, null);
  for (const lang of ['en', 'vi']) { assert.ok(suggestedQuestions(focus, lang).every(t => t.includes(A.name))); assert.match(quickExplain('start', focus, lang), /Old policy\.pdf/); }
});

test('the scope of an answer is read defensively', () => {
  assert.deepEqual(readAnswerDocument({ fileId: 'f', name: ' n ', scope: 'path' }), { fileId: 'f', name: 'n', scope: 'path' });
  for (const bad of [null, 'x', {}, { fileId: 'f' }, { fileId: 'f', scope: 'all' }, { scope: 'open' }]) assert.equal(readAnswerDocument(bad), null);
  assert.equal(lastDocument(fromStored([{ role: 'assistant', content: 'a', document: { fileId: 'f', scope: 'open' } }], p => p)), null);
});

test('a source opens in the path its question was asked in, with the step it has there', () => {
  const list = pathDocuments([{ id: 's1', material: { source: 'upload', ...A, type: 'pdf' } }, { id: 's2', material: { source: 'upload', ...B, type: 'pdf' } }]);
  assert.deepEqual(list.map(d => d.stepId), ['s1', 's2']);
  const store = createReaderStore(), source = { fileId: 'fb', name: B.name, type: 'pdf', ref: 'trang 1' };
  store.open({ projectId: 'p1', document: list[0], siblings: list, pathId: 'path' });
  store.openSource('p1', source, 'path');
  assert.deepEqual([store.get().document.stepId, store.get().pathId, store.get().siblings, store.get().inPath], ['s2', 'path', list, true]);
  store.openSource('p1', source, 'other');
  assert.deepEqual([store.get().siblings, store.get().pathId], [undefined, 'other'], 'the documents of another path are not its siblings');
  store.openSource('p1', source);
  assert.equal(store.get().inPath, undefined);
  const { turn } = store.get(); store.again(); assert.ok(store.get().turn > turn);
  store.close(); store.again(); assert.equal(store.get(), null);
});

test('the label check says what kept, lowered or lacks a label, in both languages', async () => {
  const check = readLabelCheck({ downgraded: 0, removedCitations: [], inherited: 1, unlabelled: 2, mismatched: 1, general: 2, modelLabels: { FACT: 3 } });
  assert.deepEqual(check, { downgraded: 0, removedCitations: [], inherited: 1, unlabelled: 2, mismatched: 1, general: 2 });
  assert.match(labelCheckNote(readLabelCheck({ downgraded: 0, removedCitations: [], reasons: 1, verified: 2 })), /1 claim marked FACT gave a reason.*ArchTime, not the model, added FACT to 2 points after comparing only numbers and dates.*was not checked/);
  assert.match(labelCheckNote({ downgraded: 0, removedCitations: [], general: 1 }), /1 claim is about the whole history.*not FACT/);
  assert.match(labelCheckNote(check), /1 claim marked FACT does not agree with the commit it cites, or cannot be checked.*2 claims are about the whole history.*1 claim keeps FACT.*2 points have no label/);
  assert.deepEqual(readLabelCheck({ downgraded: 1, removedCitations: [], inherited: -1, unlabelled: 'x' }), { downgraded: 1, removedCitations: [] });
  await setLanguage('vi');
  try {
    assert.match(labelCheckNote(check), /trái với commit.*không đối chiếu được.*toàn bộ lịch sử.*giữ nhãn FACT.*không có nhãn/);
    // FACT the server added to a point says what was compared, never that the point matches the commit.
    const added = labelCheckNote(readLabelCheck({ downgraded: 0, removedCitations: [], verified: 1 }));
    assert.match(added, /ArchTime, không phải mô hình.*chỉ so số và ngày.*chưa được kiểm tra/);
    assert.doesNotMatch(added, /khớp/);
    for (const text of ['No AI model is set up on this server. Ask a system administrator to add one.', 'Failed: The AI model cannot be used right now. Ask a system administrator to check the AI model settings.', 'This document is not in the learning path you were given.'])
      assert.doesNotMatch(localizeServerMessage(text), /Ask a|document/, text);
    assert.match(localizeServerMessage('This model has no price yet, and your personal space has used the 100 runs a month allowed on such models. Ask a system administrator to enter its price, or choose a model that has one.', 'AI_UNPRICED_LIMIT'), /100 lượt.*khai giá/);
    assert.match(localizeServerMessage('Many AI requests are starting at once. Try again in a moment.'), /nhiều yêu cầu AI/);
  } finally { await setLanguage('en'); }
});
