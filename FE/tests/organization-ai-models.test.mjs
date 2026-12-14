import './register-tsx.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const { effectiveDefault, toggleAllowed } = await import('../src/features/organization-ai-models.ts');
import { aiReadingModelFor } from '../src/features/architecture/ai-reading.ts';

test('the default a project gets follows the server: chosen default, else the system default when allowed, else the first allowed', () => {
  assert.equal(effectiveDefault({ allowed: [], defaultModelId: null }, 'sys'), 'sys', 'no choice: the system default');
  assert.equal(effectiveDefault({ allowed: ['a', 'b'], defaultModelId: 'b' }, 'sys'), 'b');
  assert.equal(effectiveDefault({ allowed: ['a', 'sys'], defaultModelId: null }, 'sys'), 'sys');
  assert.equal(effectiveDefault({ allowed: ['a', 'b'], defaultModelId: null }, 'sys'), 'a');
});

test('taking a model out of the choice also drops it as the default', () => {
  const on = toggleAllowed({ allowed: ['a'], defaultModelId: 'a' }, 'b', true);
  assert.deepEqual(on, { allowed: ['a', 'b'], defaultModelId: 'a' });
  assert.deepEqual(toggleAllowed(on, 'a', false), { allowed: ['b'], defaultModelId: null });
  assert.deepEqual(toggleAllowed(on, 'a', true).allowed, ['a', 'b'], 'no duplicates');
});

test('the AI reading prefers a local model among those the organization allows, else uses an allowed cloud one', () => {
  const models = { defaultModelId: 'cloud', allowUserModelChoice: true, models: [{ id: 'cloud', displayName: 'Cloud', external: true }, { id: 'ollama', displayName: 'Ollama', external: false }] };
  assert.deepEqual(aiReadingModelFor(models, undefined, null), { id: 'ollama', name: 'Ollama', external: false });
  assert.deepEqual(aiReadingModelFor({ ...models, models: [models.models[0]] }, undefined, null), { name: 'Cloud', external: true },
    'an organization that allows only cloud models reads with one, after the user agrees');
});
