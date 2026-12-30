import test from 'node:test';
import assert from 'node:assert/strict';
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
