import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../src/api/client.ts';
import { askMentor } from '../src/features/ask-ai.ts';
import { createMentorStore } from '../src/features/mentor-store.ts';

test('Mentor rejects late answers after project change and forgets drafts at logout', async () => {
  let finish, signal;
  const store = createMentorStore({ask: (_, __, abort) => {signal=abort;return new Promise(r => {finish=r;});}});
  store.setAccount('new');
  store.setRoute('A','/a');
  const pending = store.send('A','private');
  store.setRoute('B','/b');
  assert.ok(signal.aborted);
  finish({answer:'late',conversation:{id:'other'}});
  await pending;
  assert.equal(store.get('A').messages.length,0);
  assert.equal(store.get('B').input,'');
  assert.equal(store.get('B').messages.length,0);
  store.setAccount(null);
  store.setAccount('pm');
  assert.equal(store.get('A').input,'');
});

test('Mentor keeps the selected object in full screen and forgets it on a new snapshot', () => {
  const store=createMentorStore();
  store.setAccount('u');
  store.setRoute('A','/map');
  store.setSnapshot('A','/map','old');
  store.setFocus('A','/map',{kind:'component',id:'billing',name:'Billing'});
  store.setRoute('A','/insights',true);
  assert.equal(store.get('A').focus.value.snapshotId,'old');
  store.setRoute('A','/map');
  store.setSnapshot('A','/map','new');
  assert.equal(store.get('A').focus,null);
  assert.equal(store.get('A').snapshot.id,'new');
});

test('Learning, Jira and finding questions resume one thread and use only the current focus',async () => {
  const bodies=[];
  const store=createMentorStore({ask:async (_,body)=>{bodies.push(body);return {answer:'a',conversation:{id:'chat'}};}});
  store.setAccount('u');
  for(const kind of ['learning','jira','finding']){
    store.setRoute('A','/'+kind);
    assert.equal(store.get('A').focus,null);
    store.setFocus('A','/'+kind,{kind,id:'id',name:kind,...(kind==='learning'?{pathId:'p'}:{})});
    await store.send('A',kind);
  }
  assert.deepEqual(bodies.map(b=>b.focus.kind),['learning','jira','finding']);
  assert.equal(bodies[0].focus.pathId,'p');
  assert.equal(bodies[2].conversationId,'chat');
  assert.equal(bodies[2].messages.length,5);
});

const busy = (status, retryAfter) => Object.assign(new ApiError('busy', status), { retryAfter });
const opened = ask => {
  const store = createMentorStore({ ask });
  store.setAccount('u');
  store.setRoute('A', '/a');
  return store;
};

test('A question the server was too busy for is asked again about the same thing, once', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const bodies = [], answers = [{ answer: 'one', conversation: { id: 'c' } }, busy(503, 9), { answer: 'two', conversation: { id: 'c' } }];
  const store = opened(async (_, body) => { bodies.push(body); const next = answers.shift(); if (next instanceof Error) throw next; return next; });
  await store.send('A', 'first');
  store.setFocus('A', '/a', { kind: 'finding', id: 'f', name: 'F' });
  await store.send('A', 'and that one?');
  assert.equal(store.get('A').messages.at(-1).retryAt, 1_009_000);
  await store.retry('A');
  assert.equal(bodies.length, 2, 'not before the time the server named');
  t.mock.timers.tick(9_000);
  store.setFocus('A', '/a', null);
  await store.retry('A');
  assert.equal(bodies[2].focus.id, 'f');
  assert.equal(bodies[2].conversationId, 'c');
  assert.deepEqual(bodies[2].messages.map(m => m.content), ['first', 'one', 'and that one?']);
  assert.deepEqual(store.get('A').messages.map(m => m.content), ['first', 'one', 'and that one?', 'two']);
  await store.retry('A');
  assert.equal(bodies.length, 3, 'an answered question is not asked again');
});

test('A question that failed is not part of the next one', async () => {
  const bodies = [];
  const store = opened(async (_, body) => { bodies.push(body); if (bodies.length === 1) throw busy(400); return { answer: 'ok', conversation: null }; });
  await store.send('A', 'broken');
  assert.equal(store.get('A').messages.at(-1).retryAt, undefined, 'the same request would be refused again');
  await store.send('A', 'another');
  assert.deepEqual(bodies[1].messages, [{ role: 'user', content: 'another' }]);
});

test('Stop ends the request itself, gives the question back and shows no answer that comes late', async t => {
  globalThis.sessionStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.localStorage ??= globalThis.sessionStorage;
  let sent;
  t.mock.method(globalThis, 'fetch', (_, options) => new Promise((_, reject) => { sent = options.signal; sent.addEventListener('abort', () => reject(sent.reason)); }));
  const store = opened(askMentor);
  const pending = store.send('A', 'long question');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.aborted, false);
  store.cancel('A');
  assert.equal(sent.aborted, true, 'the connection is closed, which is how the server learns of it');
  await pending;
  assert.deepEqual([store.get('A').messages, store.get('A').input, store.get('A').busy], [[], 'long question', false]);
});
