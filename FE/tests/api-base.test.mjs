import test from 'node:test';
import assert from 'node:assert/strict';
import { apiBaseUrl } from '../src/auth/session.ts';
import { mcpUrl } from '../src/features/agent-access.ts';

test('the API is a full address, a path on this site, or the local server when nothing is set', () => {
  assert.equal(apiBaseUrl(undefined), 'http://localhost:4000/api');
  assert.equal(apiBaseUrl('  '), 'http://localhost:4000/api');
  assert.equal(apiBaseUrl('https://api.example.test/api/'), 'https://api.example.test/api');
  assert.equal(apiBaseUrl('/api'), '/api');
  assert.equal(mcpUrl(apiBaseUrl('/api/'), 'https://app.example.test'), 'https://app.example.test/api/agent/mcp');
});
