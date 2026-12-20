import test from 'node:test';
import assert from 'node:assert/strict';
import { healthBadge } from '../src/features/c4/health.ts';

test('Unavailable conformance never appears as zero open findings',()=>{
  const components = [{id:'a',errors:0,warnings:0,cycle:-1,change:null}];
  for (const check of ['unchecked','stale']) assert.equal(healthBadge({check,components},'a').text,'?');
  assert.equal(healthBadge({check:'current',components},'a').text,'0');
  assert.equal(healthBadge({check:'current',components},'external'),undefined);
});

test('A component label reports open findings separately from analysis signals',()=>{
  const components = [{id:'b',errors:1,warnings:2,cycle:0,change:{level:'hot'},broad:true}];
  assert.equal(healthBadge({check:'current',components},'b').text,'3 ↻ ≋');
  assert.equal(healthBadge({check:'current',components},'b').heat,'hot');
  assert.equal(healthBadge({check:'current',components},'b').tone,'error');
  assert.equal(healthBadge({check:'current',components:[{id:'c',errors:0,warnings:0,cycle:1,change:null}]},'c').tone,'warning');
  assert.equal(healthBadge({check:'unchecked',components:[{id:'d',errors:0,warnings:0,cycle:-1,change:null}]},'d').tone,'neutral');
});
