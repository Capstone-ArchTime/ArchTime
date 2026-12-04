import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { LlmError, redactApiKeys } from '../src/domain/architecture/llm/types.ts';
import { DiscoveryError } from '../src/infrastructure/llm/discover.ts';
import { OpenAiCompatibleClient } from '../src/infrastructure/llm/OpenAiCompatibleClient.ts';

// K15 (Report 5 §4): the error text of an AI provider reached the job stage and the model health unchanged, and with a
// wrong key OpenAI's text names the first 8 and last 4 characters of the key ("sk-inval***tc25"). Members of a
// workspace can read the job, so no part of a key may stay in the message.

const OPENAI_WRONG_KEY = 'Incorrect API key provided: sk-inval***tc25. You can find your API key at https://platform.openai.com/account/api-keys.';

test('K15: a key the provider masked in part leaves no character of it in the message', () => {
  const out = redactApiKeys(OPENAI_WRONG_KEY);
  assert.doesNotMatch(out, /sk-inval|tc25|\*\*\*/);
  assert.match(out, /Incorrect API key provided: \[hidden\]/);
  assert.match(out, /platform\.openai\.com/, 'the rest of the explanation stays');
});

test('K15: whole keys of the usual providers are hidden; text without a key is unchanged', () => {
  for (const key of ['sk-proj-AbCdEf1234567890', 'sk-ant-api03-xyz789XYZabcdef', 'gsk_abcdef1234567890ABCD', 'AIzaSyD-abcdefghijklmnop', 'xai-ABCDEF1234567890abcd']) {
    const out = redactApiKeys(`The key ${key} is not allowed`);
    assert.ok(!out.includes(key.slice(4)), `${key} -> ${out}`);
  }
  const plain = 'The request timed out. Raise LLM_TIMEOUT_MS or lower LLM_EFFORT.';
  assert.equal(redactApiKeys(plain), plain);
  assert.equal(redactApiKeys('Batch 3/12 - task-impact and sk-like words stay'), 'Batch 3/12 - task-impact and sk-like words stay');
});

test('K15: every LlmError and DiscoveryError is redacted when it is made', () => {
  assert.doesNotMatch(new LlmError('auth', `The server rejected the credentials (${OPENAI_WRONG_KEY}).`).message, /sk-inval|tc25/);
  assert.doesNotMatch(new DiscoveryError(`api.example.com answered 401: ${OPENAI_WRONG_KEY}`, 401).message, /sk-inval|tc25/);
});

test('K15: a 401 from an OpenAI-compatible server becomes an auth error that names no part of the key', async () => {
  const srv = http.createServer((req, res) => {
    req.resume();
    res.writeHead(401, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: OPENAI_WRONG_KEY, type: 'invalid_request_error', code: 'invalid_api_key' } }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const client = new OpenAiCompatibleClient({ baseUrl: `http://127.0.0.1:${srv.address().port}/v1`, model: 'm', apiKey: 'sk-invalid-tc25', timeoutMs: 5000, jsonMode: false });
    await assert.rejects(client.complete([{ role: 'user', content: 'hi' }]), (err) => {
      assert.equal(err.kind, 'auth');
      assert.doesNotMatch(err.message, /sk-inval|tc25|\*\*\*/);
      return true;
    });
  } finally {
    srv.closeAllConnections?.();
    await new Promise((r) => srv.close(r));
  }
});
