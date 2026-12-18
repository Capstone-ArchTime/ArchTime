import test from 'node:test';
import assert from 'node:assert/strict';
import { projectResponsibilities } from '../src/domain/c4/responsibility.ts';
import { flowRoleOf } from '../src/domain/c4/flow.ts';
import { roleOfFile } from '../src/domain/architecture/naming.ts';
import { buildFlowProgram } from '../src/infrastructure/c4/flowTrace.ts';
import { responsibilitySignals } from '../src/infrastructure/c4/responsibilitySignals.ts';
test('service behaviour is independent of infrastructure folder convention',()=>{
  const file='BE/src/infrastructure/services/MiningService.ts';
  assert.equal(roleOfFile(file),'gateway');
  assert.equal(flowRoleOf(file,'MiningService.startMiningJob',roleOfFile),'service');
});
test('an unknown grouping stays unknown without evidence, cross-family support is explicit and deterministic',()=>{
  const input=responsibilitySignals(buildFlowProgram(new Map([
    ['orders.ts','class CreateOrderUseCase {execute(){ return [1].find(x=>x); }}'],
    ['payments.ts','export function helper() { return 1 }'],
  ])));
  input.signals.push({kind:'route',name:'POST /api/orders',file:'orders.ts',line:4});
  const ctx={owners:new Map([['orders.ts',{id:'one'}],['payments.ts',{id:'two'}]]),links:[],stale:false};
  const results=projectResponsibilities(input,ctx);
  assert.deepEqual(results,projectResponsibilities(input,ctx));
  assert.equal(results[0].support,'corroborated');
  assert.deepEqual(results[0].topics,['order']);
  assert.equal(results[0].totals.read,undefined);
  assert.equal(results[1].basis,'UNKNOWN');
  assert.equal(results[1].topics.length,0);
});
