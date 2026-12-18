import './setup-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineContext } from '../src/infrastructure/c4/timelineContext.ts';
import { SnapshotModel } from '../src/infrastructure/database/models/SnapshotModel.ts';
import { ProjectModel } from '../src/infrastructure/database/models/ProjectModel.ts';
import { TaskCommitModel } from '../src/infrastructure/database/models/TaskModels.ts';
import { CommitChangeModel } from '../src/infrastructure/database/models/CommitChangeModel.ts';
import { WorkspaceModel } from '../src/infrastructure/database/models/WorkspaceModel.ts';
import { EvidenceModel } from '../src/infrastructure/database/models/EvidenceModel.ts';

const projectId = '66f0000000000000000000c4', id = '66f0000000000000000000a1';
const hash = 'a'.repeat(40), baseHash = 'b'.repeat(40);
const query = data => ({ select() {return this;}, async lean() {return data;} });

test('timeline requires live first-parent membership and exact project, commit and baseline references', async t => {
  t.mock.method(ProjectModel, 'findById', p => {
    assert.equal(p,projectId);
    return query({timeline:{branch:'main',head:hash}});
  });
  t.mock.method(SnapshotModel, 'findOne', filter => {
    assert.deepEqual(filter,{projectId,missingSince:null,timelineIndex:{$type:'number'},_id:id});
    return query({fullHash:hash,baseHash,timelineIndex:3});
  });
  t.mock.method(TaskCommitModel, 'find', filter => {
    assert.deepEqual(filter,{projectId,fullHash:hash});
    return query([{taskKey:'A-1',source:'trailer'}]);
  });
  t.mock.method(EvidenceModel, 'find', filter => {
    assert.deepEqual(filter,{projectId,fullHash:hash});
    return query([{_id:'bad',baseHash:'wrong',sourceFiles:['wrong']},{_id:'ok',baseHash,sourceFiles:['ok.ts']}]);
  });
  t.mock.method(CommitChangeModel,'findOne', filter => {
    assert.deepEqual(filter,{projectId,hash});
    return query({files:['commit-only']});
  });
  t.mock.method(WorkspaceModel,'findOne', filter => {
    assert.deepEqual(filter,{projectId});
    return query({decisions:[['commit',hash],['commit',hash.slice(0,7)],['evidence','bad'],['evidence','ok'],['snapshot',id]]
      .map(([kind,ref],number)=>({number,sources:[{kind,ref}]}))});
  });
  const {data} = await timelineContext(projectId,id);
  assert.deepEqual(data.files,['ok.ts']);
  assert.equal(data.fileScope,'baseline');
  assert.deepEqual(data.decisions.map(d=>d.number),[0,3,4]);
  assert.equal(data.tasks[0].taskKey,'A-1');
});

test('a missing or unrelated snapshot returns no workspace metadata', async t => {
  t.mock.method(ProjectModel,'findById',()=>query({timeline:{branch:'main'}}));
  t.mock.method(SnapshotModel,'findOne',()=>query(null));
  assert.deepEqual(await timelineContext(projectId,id),{status:'unavailable',reason:'off-timeline'});
});
