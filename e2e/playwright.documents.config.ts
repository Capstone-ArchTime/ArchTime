import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * Questions about learning documents, from the page to the model and back: the same servers and accounts as
 * playwright.config.ts, with a stand-in for the local model (documents/model.ts). Kept apart because the other tests need
 * a server on which no AI is set up. The server may send documents to that address only.
 *
 *   cd e2e && npm run test:documents
 */
export const MODEL_PORT = Number(process.env.E2E_MODEL_PORT ?? 2727);
const [be, fe] = Array.isArray(base.webServer) ? base.webServer : [];
const host = `127.0.0.1:${MODEL_PORT}`;

export default defineConfig({
  ...base,
  testDir: './documents',
  webServer: [
    { ...be, env: {
      ...be.env, LLM_PROVIDER: 'openai-compatible', LLM_MODEL: 'stand-in', LLM_API_KEY: 'none', LLM_BASE_URL: `http://${host}/v1`,
      MENTOR_DOCUMENT_HOST: host, MENTOR_LOCAL_ONLY: '1', MENTOR_EMBED_MODEL: '', MENTOR_VISION_MODEL_ID: '', ARCHTIME_PREVIEW_WARM: '0',
    } },
    fe,
  ],
});
