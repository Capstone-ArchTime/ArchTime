import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, caption } from '../src/features/c4/responsibility.ts';
test('captions favour behaviour over ancillary persistence and distinguish read from write',()=>{
  const p={topics:[],signals:[{kind:'read',name:'Settings'},{kind:'write',name:'Invoice'},{kind:'useCase',name:'CreateOrderUseCase'}]};
  assert.equal(caption(p,true),'Tạo đơn hàng');
  assert.deepEqual(describe(p,false).slice(1),['Reads Settings','Writes Invoice']);
  assert.equal(caption({...p,signals:[]},false),'Insufficient evidence for a responsibility');
});