// Gives every test the same environment on every machine, so a result never depends on whose .env is on disk.
// Loaded before the tests by the "test" script (node --import ./tests/setup-env.mjs); test files that import code reading
// config/env.ts also import it first, so they still run when started on their own.
import path from "node:path";
import { fileURLToPath } from "node:url";

// dotenv would otherwise read BE/.env: its AI keys, its database address and its mail account. Point it at nothing.
process.env.DOTENV_CONFIG_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "no-dotenv-for-tests");

// The tests create and drop databases: only ever on this computer, whatever address a shell or a CI variable holds.
const testServer = process.env.MONGODB_TEST_URI;
if (testServer && !/^mongodb:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/.test(testServer)) {
  throw new Error("MONGODB_TEST_URI must be a MongoDB on this computer (mongodb://127.0.0.1:27017): the tests drop databases.");
}

// What config/env.ts insists on, with harmless values (the .invalid domain never resolves, so nothing can be sent).
Object.assign(process.env, {
  JWT_SECRET: "test-jwt-secret",
  SMTP_HOST: "smtp.test.invalid",
  SMTP_PORT: "587",
  SMTP_USER: "tests@test.invalid",
  SMTP_PASS: "test-password",
  SMTP_FROM: "ArchTime Tests <tests@test.invalid>",
  // Tests never connect, but if one ever does it must not reach the shared database.
  MONGODB_URI: "mongodb://127.0.0.1:27017/archtime-test",
  CORS_ORIGIN: "http://localhost:5173",
});

// An upload does not start LibreOffice behind a test; the preview tests ask for it themselves.
process.env.ARCHTIME_PREVIEW_WARM = "0";

// No AI model is configured: a test must say so itself if it needs one, never pick up a developer's real key.
for (const name of [
  "LLM_PROVIDER", "LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY", "LLM_SECRET_KEY", "LLM_TIMEOUT_MS", "LLM_EFFORT", "LLM_JSON_MODE",
  "LLM_MAX_REFINE_FILES", "LLM_MAX_MOVE_RATIO", "ANTHROPIC_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_BASE_URL", "GEMINI_BASE_URL",
]) delete process.env[name];
